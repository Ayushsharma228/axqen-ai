import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { prisma } from "@/lib/prisma";
import { planAmountPaise } from "@/lib/plan-pricing";
import { applyVerifiedReceipt } from "@/lib/plan-billing";

// Only reconcile orders issued by the original server checkout. This path cannot create orders.
export async function reconcileLegacyPayment(sellerId: string, orderId: string, paymentId: string, signature: string) {
  const seller = await prisma.user.findUnique({ where: { id: sellerId }, select: { planTier: true } });
  if (!seller || seller.planTier === "FREE") return 403;
  if (![orderId, paymentId, signature].every(v => typeof v === "string") ||
      !/^order_[a-zA-Z0-9]+$/.test(orderId) || !/^pay_[a-zA-Z0-9]+$/.test(paymentId) ||
      !/^[a-f0-9]{64}$/i.test(signature)) return 400;
  const key_id = process.env.RAZORPAY_KEY_ID;
  const key_secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key_id || !key_secret) return 503;
  const expected = createHmac("sha256", key_secret).update(`${orderId}|${paymentId}`).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return 400;

  try {
    const gateway = new Razorpay({ key_id, key_secret });
    const [order, payment] = await Promise.all([gateway.orders.fetch(orderId), gateway.payments.fetch(paymentId)]);
    const prefix = `axiqen_${sellerId.slice(-8)}_`;
    if (order.id !== orderId || payment.id !== paymentId || payment.order_id !== orderId ||
        order.notes?.sellerId !== sellerId || order.notes.purpose || !order.receipt?.startsWith(prefix) ||
        !/^\d{13}$/.test(order.receipt.slice(prefix.length)) ||
        order.status !== "paid" || payment.status !== "captured" || !payment.captured ||
        Number(payment.amount_refunded) !== 0 || order.currency !== "INR" || payment.currency !== "INR" ||
        Number(order.amount_paid) !== Number(order.amount) || Number(payment.amount) !== Number(order.amount)) return 400;

    return await prisma.$transaction(async tx => {
      const current = await tx.user.findUnique({ where: { id: sellerId } });
      if (!current || current.role !== "SELLER" || !current.plan || current.planTier === "FREE") return 403;
      const tier = current.planTier ?? "Launch";
      if (order.notes?.planTier !== tier || !["STARTER", "GROWTH", "SCALE", "LAUNCH"].includes(tier.toUpperCase()) ||
          Number(payment.amount) !== planAmountPaise(current.plan, tier)) return 409;
      const id = "razorpay:" + paymentId;
      const previous = await tx.auditLog.findUnique({ where: { id } });
      if (previous) return previous.sellerId === sellerId ? 200 : 409;
      if ((current.paymentReference && current.paymentReference !== paymentId) ||
          (current.paymentConfirmed && current.paymentReference !== paymentId)) return 409;
      const period = await tx.planPeriod.findFirst({ where: { sellerId, periodNo: 1 } });
      const existing = await tx.planPayment.findFirst({ where: { transactionId: paymentId } });
      if (existing && (existing.sellerId !== sellerId || existing.periodId !== period?.id ||
          Math.round(existing.amount * 100) !== Number(payment.amount))) return 409;
      const details = { orderId, paymentId, plan: current.plan, tier: current.planTier,
        amount: Number(payment.amount) / 100, paidAt: new Date(Number(payment.created_at) * 1000).toISOString() };
      if (period && !existing && !(await applyVerifiedReceipt(tx, period, details))) return 409;
      await tx.auditLog.create({ data: { id, sellerId, actorId: sellerId, method: "POST",
        path: "/api/payments/verify", area: "PLAN_PAYMENT", details } });
      await tx.user.update({ where: { id: sellerId }, data: { paymentConfirmed: true, paymentReference: paymentId } });
      const admin = await tx.user.findFirst({ where: { role: "ADMIN" } });
      if (admin) await tx.notification.create({ data: { userId: admin.id, type: "GENERAL", title: "Verified plan payment",
        message: `Razorpay payment ${paymentId} verified. ${period ? "Review the remaining plan balance." : "Credit pending plan activation."}`,
        data: { sellerId, paymentId, orderId } } });
      return 200;
    }, { isolationLevel: "Serializable" });
  } catch {
    // Includes simultaneous deliveries. A retry reads the durable receipt.
    return 503;
  }
}
