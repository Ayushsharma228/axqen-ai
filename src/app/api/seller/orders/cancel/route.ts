import { NextRequest, NextResponse } from "next/server";
import { getRouteSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { CANCEL_REASON_REQUIRED, readCancelReason } from "@/lib/cancel-reason";

export async function POST(req: NextRequest) {
  const session = await getRouteSession(req);
  if (!session || session.user.role !== "SELLER") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { orderId, reason } = await req.json();
  const cancelReason = readCancelReason(reason);
  if (!cancelReason) return NextResponse.json({ error: CANCEL_REASON_REQUIRED }, { status: 400 });
  if (!orderId) {
    return NextResponse.json({ error: "Order ID required" }, { status: 400 });
  }

  const order = await prisma.order.findFirst({
    where: { id: orderId, sellerId: session.user.id },
  });

  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  if (order.status === "CANCELLED") {
    return NextResponse.json({ error: "Order already cancelled" }, { status: 400 });
  }

  // Shopify is a read-only order source (read_orders only), so cancellation happens in AXQEN only.
  // CANCELLED is a locked status, so later Shopify syncs won't reopen the order.
  await prisma.$transaction([
    prisma.order.update({ where: { id: orderId }, data: { status: "CANCELLED", cancelReason, cancelledAt: new Date() } }),
    prisma.orderTimeline.create({
      data: { orderId, actorRole: "SELLER", actorId: session.user.id, event: "STATUS_CHANGED_TO_CANCELLED", details: `Cancelled by seller. Reason: ${cancelReason}` },
    }),
  ]);

  return NextResponse.json({ success: true });
}
