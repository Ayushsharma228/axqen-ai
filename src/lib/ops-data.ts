// Read-only data for the Operations desk. Queries only; nothing here writes.
import { prisma } from "@/lib/prisma";
import { getBilling } from "@/lib/plan-billing";
import { DISPATCH_EVENTS } from "@/lib/ops";

const sellerLabel = (s: { brandName: string | null; name: string | null; email: string }) => s.brandName || s.name || s.email;

/** Plan payment tracker rows (SOP §6), one per seller who has a plan bill. */
export async function planPaymentRows() {
  const withPeriods = await prisma.planPeriod.findMany({ distinct: ["sellerId"], select: { sellerId: true } });
  const ids = withPeriods.map(p => p.sellerId);
  if (ids.length === 0) return [];
  const sellers = await prisma.user.findMany({
    where: { id: { in: ids }, role: "SELLER" },
    select: { id: true, name: true, brandName: true, email: true, phone: true },
  });
  const rows = await Promise.all(sellers.map(async s => {
    const b = await getBilling(s.id);
    const payments = b.periods.flatMap(p => p.payments).sort((a, z) => z.paidAt.localeCompare(a.paidAt));
    const last = payments[0] ?? null;
    const statuses = b.periods.map(p => p.status);
    const status = b.overdue ? "OVERDUE"
      : b.totals.pending <= 0 ? "PAID"
      : b.totals.paid > 0 ? "PARTLY_PAID"
      : statuses.includes("UPCOMING") && !statuses.includes("UNPAID") ? "UPCOMING" : "UNPAID";
    return {
      sellerId: s.id, seller: sellerLabel(s), phone: s.phone,
      plan: b.plan, tier: b.tier,
      total: b.totals.due, gst: b.periods.reduce((t, p) => t + p.gst, 0),
      paid: b.totals.paid, pending: b.totals.pending,
      lastPaidAt: last?.paidAt ?? null, lastMode: last?.mode ?? null, lastRef: last?.transactionId ?? null,
      nextDueDate: b.nextDueDate, status,
      periods: b.periods.map(p => ({ periodNo: p.periodNo, amountDue: p.amountDue, paid: p.paid, pending: p.pending, dueDate: p.dueDate, status: p.status })),
    };
  }));
  return rows.sort((a, z) => (z.pending > 0 ? 1 : 0) - (a.pending > 0 ? 1 : 0) || (a.nextDueDate ?? "9").localeCompare(z.nextDueDate ?? "9"));
}

/** Remittance status per seller (SOP §5): what's waiting, what's processing, what's settled. */
export async function remittanceRows() {
  const [unremitted, credits] = await Promise.all([
    prisma.order.groupBy({
      by: ["sellerId", "status"],
      where: { remittedAt: null, status: { in: ["DELIVERED", "RTO"] } },
      _count: { _all: true }, _sum: { totalAmount: true },
    }),
    prisma.walletTransaction.findMany({
      where: { type: "CREDIT" },
      select: { sellerId: true, amount: true, bankTxId: true, remittanceDate: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const ids = [...new Set([...unremitted.map(u => u.sellerId), ...credits.map(c => c.sellerId)])];
  const sellers = await prisma.user.findMany({ where: { id: { in: ids }, role: "SELLER" }, select: { id: true, name: true, brandName: true, email: true } });
  return sellers.map(s => {
    const u = unremitted.filter(x => x.sellerId === s.id);
    const delivered = u.find(x => x.status === "DELIVERED");
    const rto = u.find(x => x.status === "RTO");
    const mine = credits.filter(c => c.sellerId === s.id);
    const processing = mine.filter(c => !c.bankTxId);
    const settled = mine.filter(c => c.bankTxId);
    const status = processing.length > 0 && settled.length > 0 ? "PARTIALLY_SETTLED"
      : processing.length > 0 ? "PROCESSING"
      : (delivered?._count._all ?? 0) + (rto?._count._all ?? 0) > 0 ? "PENDING" : "SETTLED";
    return {
      sellerId: s.id, seller: sellerLabel(s),
      deliveredWaiting: delivered?._count._all ?? 0, deliveredValue: delivered?._sum.totalAmount ?? 0,
      rtoWaiting: rto?._count._all ?? 0,
      processingCount: processing.length, processingAmount: processing.reduce((t, c) => t + c.amount, 0),
      lastSettled: settled[0] ? { amount: settled[0].amount, at: (settled[0].remittanceDate ?? settled[0].createdAt).toISOString(), ref: settled[0].bankTxId } : null,
      status,
    };
  }).sort((a, z) => (z.deliveredWaiting + z.rtoWaiting + z.processingCount) - (a.deliveredWaiting + a.rtoWaiting + a.processingCount));
}

/** Orders with an AWB from the last N days and their dispatch markers (SOP §4). */
export async function dispatchRows(days = 7) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const orders = await prisma.order.findMany({
    where: { awbNumber: { not: null }, status: { notIn: ["HIDDEN", "CANCELLED"] }, OR: [{ dispatchedAt: { gte: since } }, { updatedAt: { gte: since } }] },
    select: {
      id: true, externalOrderId: true, awbNumber: true, courier: true, status: true, paymentMode: true, totalAmount: true,
      customerName: true, customerAddress: true, updatedAt: true, createdAt: true,
      seller: { select: { name: true, brandName: true, email: true } },
      items: { select: { name: true, quantity: true } },
      timeline: { where: { eventType: { in: Object.values(DISPATCH_EVENTS) } }, select: { eventType: true, createdAt: true }, orderBy: { createdAt: "asc" } },
    },
    orderBy: { updatedAt: "desc" },
    take: 500,
  });
  return orders.map(o => {
    const at = (t: string) => o.timeline.find(x => x.eventType === t)?.createdAt.toISOString() ?? null;
    const addr = (o.customerAddress ?? {}) as Record<string, string | undefined>;
    return {
      id: o.id, externalOrderId: o.externalOrderId, awbNumber: o.awbNumber, courier: o.courier, status: o.status,
      paymentMode: o.paymentMode, totalAmount: o.totalAmount, customerName: o.customerName,
      city: addr.city ?? null, pincode: addr.pincode ?? addr.zip ?? null,
      seller: sellerLabel(o.seller), items: o.items, updatedAt: o.updatedAt.toISOString(),
      labelSharedAt: at(DISPATCH_EVENTS.LABEL_SHARED),
      dispatchConfirmedAt: at(DISPATCH_EVENTS.DISPATCH_CONFIRMED),
      aggregatorUpdatedAt: at(DISPATCH_EVENTS.AGGREGATOR_UPDATED),
    };
  });
}
