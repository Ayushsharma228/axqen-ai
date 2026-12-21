import { sellerAccess, approvalRequired } from "@/lib/seller-access";
import { NextRequest, NextResponse } from "next/server";
import { getRouteSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { CANCEL_REASON_REQUIRED, readCancelReason } from "@/lib/cancel-reason";
import { generateSettlement } from "@/lib/settlement-service";
import { reverseSettlement } from "@/lib/rto-service";
import {
  emailOrderShipped, emailOrderDelivered,
  emailOrderRto, emailOrderCancelled,
  emailSettlementProcessed,
} from "@/lib/email";

const VALID_STATUSES = ["NEW", "PROCESSING", "SHIPPED", "IN_TRANSIT", "DELIVERED", "CANCELLED", "RTO"];

export async function POST(req: NextRequest) {
  const session = await getRouteSession(req);
  if (!session || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { orderId, status, orderDate, reason } = await req.json();
  const cancelReason = status === "CANCELLED" ? readCancelReason(reason) : null;
  if (status === "CANCELLED" && !cancelReason) return NextResponse.json({ error: CANCEL_REASON_REQUIRED }, { status: 400 });
  if (!orderId || !status) {
    return NextResponse.json({ error: "orderId and status required" }, { status: 400 });
  }
  if (!VALID_STATUSES.includes(status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  if (["PROCESSING", "SHIPPED", "IN_TRANSIT", "DELIVERED"].includes(status)) {
    const owners = await prisma.order.findMany({ where: { id: { in: [orderId] } }, distinct: ["sellerId"], select: { sellerId: true } });
    for (const owner of owners) {
      if (!(await sellerAccess(owner.sellerId)).managed) return NextResponse.json({ error: approvalRequired }, { status: 403 });
    }
  }
  await prisma.order.update({
    where: { id: orderId },
    data: {
      status: status as never,
      ...(orderDate ? { createdAt: new Date(orderDate) } : {}),
      ...(cancelReason ? { cancelReason, cancelledAt: new Date() } : {}),
    },
  });

  // Record status change in timeline
  await prisma.orderTimeline.create({
    data: {
      orderId,
      actorRole: "ADMIN",
      actorId:   session.user.id,
      event:     `STATUS_CHANGED_TO_${status}`,
      details:   cancelReason ? `Cancelled by admin. Reason: ${cancelReason}` : `Status updated to ${status} by admin`,
    },
  });

  // Fetch order + seller for downstream hooks
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      externalOrderId: true, totalAmount: true, awbNumber: true, courier: true,
      seller: { select: { name: true, email: true } },
    },
  });

  if (status === "DELIVERED") {
    let settlementId: string | null = null;
    try {
      const result = await generateSettlement(orderId);
      settlementId = result?.settlementId ?? null;
    } catch (err) {
      console.error(`Settlement generation failed for ${orderId}:`, err);
    }
    if (order?.seller.email) {
      emailOrderDelivered({
        to: order.seller.email,
        name: order.seller.name ?? "Seller",
        externalOrderId: order.externalOrderId,
        amount: order.totalAmount,
      }).catch(() => {});
    }
    if (settlementId && order?.seller.email) {
      const settlement = await prisma.settlement.findUnique({
        where: { id: settlementId },
        select: { netPayable: true, status: true },
      });
      if (settlement) {
        emailSettlementProcessed({
          to: order.seller.email,
          name: order.seller.name ?? "Seller",
          externalOrderId: order.externalOrderId,
          netPayable: settlement.netPayable,
          status: settlement.status,
        }).catch(() => {});
      }
    }
  }

  if (status === "RTO") {
    try {
      await reverseSettlement(orderId);
    } catch (err) {
      console.error(`RTO reversal failed for ${orderId}:`, err);
    }
    if (order?.seller.email) {
      emailOrderRto({
        to: order.seller.email,
        name: order.seller.name ?? "Seller",
        externalOrderId: order.externalOrderId,
      }).catch(() => {});
    }
  }

  if (status === "SHIPPED" && order?.seller.email) {
    emailOrderShipped({
      to: order.seller.email,
      name: order.seller.name ?? "Seller",
      externalOrderId: order.externalOrderId,
      awb: order.awbNumber,
      courier: order.courier,
    }).catch(() => {});
  }

  if (status === "CANCELLED" && order?.seller.email) {
    emailOrderCancelled({
      to: order.seller.email,
      name: order.seller.name ?? "Seller",
      externalOrderId: order.externalOrderId,
    }).catch(() => {});
  }

  return NextResponse.json({ success: true });
}
