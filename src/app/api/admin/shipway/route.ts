import { sellerAccess, approvalRequired } from "@/lib/seller-access";
import { NextRequest, NextResponse } from "next/server";
import { getRouteSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { canDoOrderOps } from "@/lib/staff";
import { getCarrierTrackingUrl } from "@/lib/shipping-adapters";
import { BLOCKED_MESSAGE, ordersBlockedFor } from "@/lib/plan-billing";
import { SHIPWAY_COURIER_PREFIX, createShipment, getCarriers, getWarehouses, pushOrder, shipwayConfigured } from "@/lib/shipway";
import { SHIPWAY_PUSHED } from "@/lib/shipdaak-sync";

async function requireOps(req: NextRequest) {
  const session = await getRouteSession(req);
  return canDoOrderOps(session?.user.role) ? session : null;
}

const NOT_SET_UP = "Shipway is not set up. Add SHIPWAY_USERNAME and SHIPWAY_LICENSE_KEY in Vercel.";

// GET: warehouses + couriers for the Ship modal (same shape as /api/admin/shipdaak).
export async function GET(req: NextRequest) {
  if (!(await requireOps(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!shipwayConfigured()) return NextResponse.json({ configured: false, warehouses: [], couriers: [] });
  try {
    const [warehouses, couriers] = await Promise.all([getWarehouses(), getCarriers()]);
    return NextResponse.json({ configured: true, warehouses, couriers });
  } catch (err) {
    return NextResponse.json({ configured: true, error: err instanceof Error ? err.message : "Shipway error", warehouses: [], couriers: [] }, { status: 502 });
  }
}

/** Label URL Shipway returned when the order was booked (kept on the DISPATCHED timeline entry). */
async function savedLabel(orderId: string): Promise<string | null> {
  const rows = await prisma.orderTimeline.findMany({
    where: { orderId, event: "DISPATCHED" }, orderBy: { createdAt: "desc" }, take: 5, select: { metadata: true },
  });
  for (const r of rows) {
    const m = (r.metadata ?? {}) as Record<string, unknown>;
    if (m.provider === "SHIPWAY" && typeof m.labelUrl === "string" && m.labelUrl) return m.labelUrl;
  }
  return null;
}

// POST { action: "push", orderId, weightKg, length, breadth, height } → send the order to Shipway without a courier.
//      The team ships it from the Shipway panel; the hourly track-shipway job pulls the AWB back.
//      (Booking an AWB from AXQEN — action "ship" — is switched off: Shipway orders are shipped from Shipway.)
// POST { action: "label", orderId }
// POST { action: "labels", orderIds: string[] } → each order's label link (Shipway has no combined label call)
export async function POST(req: NextRequest) {
  const session = await requireOps(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!shipwayConfigured()) return NextResponse.json({ error: NOT_SET_UP }, { status: 400 });

  const body = await req.json();

  if (body.action === "labels") {
    const ids = (Array.isArray(body.orderIds) ? body.orderIds : []).map(String).filter(Boolean).slice(0, 100);
    const labels = await Promise.all(ids.map(async (id: string) => ({ orderId: id, labelUrl: await savedLabel(id) })));
    return NextResponse.json({ labels });
  }

  const order = await prisma.order.findUnique({ where: { id: body.orderId }, include: { items: true } });
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

  if (body.action === "label") {
    if (!order.awbNumber || !order.courier?.startsWith(SHIPWAY_COURIER_PREFIX)) {
      return NextResponse.json({ error: "This order wasn't shipped through Shipway" }, { status: 400 });
    }
    const url = await savedLabel(order.id);
    if (!url) return NextResponse.json({ error: "Shipway didn't send a label for this order. Download it from the Shipway panel." }, { status: 404 });
    return NextResponse.json({ labelUrl: url });
  }

  if (body.action === "ship") return NextResponse.json({ error: "Shipway orders are pushed to Shipway and shipped from the Shipway panel. Use Send to Shipway." }, { status: 400 });
  if (body.action !== "push") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  if (!(await sellerAccess(order.sellerId)).managed) return NextResponse.json({ error: approvalRequired }, { status: 403 });
  if (await ordersBlockedFor(order.sellerId)) return NextResponse.json({ error: BLOCKED_MESSAGE }, { status: 409 });
  if (order.awbNumber) return NextResponse.json({ error: `Order already has AWB ${order.awbNumber}` }, { status: 400 });
  if (["CANCELLED", "DELIVERED", "RTO", "HIDDEN"].includes(order.status)) {
    return NextResponse.json({ error: `Order is ${order.status.toLowerCase()} and can't be shipped` }, { status: 400 });
  }
  if (order.paymentMode === "UNKNOWN") {
    return NextResponse.json({ error: "Payment mode (COD or prepaid) is unknown for this order. Set it before shipping." }, { status: 400 });
  }

  const warehouseId = String(body.warehouseId ?? "").trim();
  if (body.action === "ship" && !warehouseId) return NextResponse.json({ error: "Choose a pickup warehouse" }, { status: 400 });
  if (body.action === "push") {
    const sent = await prisma.orderTimeline.findFirst({ where: { orderId: order.id, eventType: SHIPWAY_PUSHED }, select: { id: true } });
    if (sent) return NextResponse.json({ error: "Already sent to Shipway. Ship it from the Shipway panel; the AWB comes back here automatically." }, { status: 400 });
  }

  const addr = (order.customerAddress ?? {}) as Record<string, string>;
  const phone   = (addr.phone ?? "").replace(/\D/g, "").slice(-10);
  const city    = addr.city ?? "";
  const state   = addr.state ?? addr.province ?? "";
  const pincode = (addr.pincode ?? addr.zip ?? "").replace(/\D/g, "");
  const address1 = addr.address ?? addr.address1 ?? "";
  const missing = [!phone && "phone", !address1 && "address", !city && "city", !state && "state", pincode.length !== 6 && "6-digit pincode"].filter(Boolean);
  if (missing.length) return NextResponse.json({ error: `Customer ${missing.join(", ")} missing or invalid on this order` }, { status: 400 });

  const num = (v: unknown, d: number) => (Number(v) > 0 ? Number(v) : d);

  if (body.action === "push") {
    try {
      await pushOrder({
        orderNo:     order.externalOrderId.replace(/^#/, ""),
        orderDate:   order.createdAt,
        payType:     order.paymentMode === "COD" ? "cod" : "prepaid",
        totalAmount: order.totalAmount,
        weightKg:    num(body.weightKg, 0.5),
        length:      num(body.length, 23),
        breadth:     num(body.breadth, 13),
        height:      num(body.height, 4),
        email:       addr.email ?? null,
        consignee:   { name: order.customerName ?? "Customer", address1, address2: addr.address2 ?? "", city, state, pincode, phone },
        items:       order.items.length
          ? order.items.map((i) => ({ name: i.name, quantity: i.quantity, price: i.price, sku: i.sku }))
          : [{ name: "Product", quantity: 1, price: order.totalAmount }],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "couldn't send the order";
      // Already in Shipway (e.g. sent earlier from the panel or a previous attempt): just start tracking it.
      if (!/already\s+(exist|present|added)|duplicate/i.test(msg)) {
        return NextResponse.json({ error: `Shipway: ${msg}` }, { status: 502 });
      }
    }
    await prisma.orderTimeline.create({
      data: {
        orderId: order.id, actorId: session.user.id, actorRole: session.user.role,
        event: "Sent to Shipway", eventType: SHIPWAY_PUSHED,
        details: "Sent to the Shipway panel without a courier. AXQEN picks up the AWB once it's shipped from Shipway.",
        metadata: { provider: "SHIPWAY", orderNo: order.externalOrderId.replace(/^#/, "") },
      },
    });
    return NextResponse.json({ success: true, sent: true });
  }

  let shipment;
  try {
    shipment = await createShipment({
      orderNo:     order.externalOrderId.replace(/^#/, ""),
      orderDate:   order.createdAt,
      payType:     order.paymentMode === "COD" ? "cod" : "prepaid",
      totalAmount: order.totalAmount,
      weightKg:    num(body.weightKg, 0.5),
      length:      num(body.length, 23),
      breadth:     num(body.breadth, 13),
      height:      num(body.height, 4),
      warehouseId,
      carrierId:   String(body.courierId ?? "").trim() || undefined,
      email:       addr.email ?? null,
      consignee:   { name: order.customerName ?? "Customer", address1, address2: addr.address2 ?? "", city, state, pincode, phone },
      items:       order.items.length
        ? order.items.map((i) => ({ name: i.name, quantity: i.quantity, price: i.price, sku: i.sku }))
        : [{ name: "Product", quantity: 1, price: order.totalAmount }],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "shipment failed";
    if (/insufficient|low balance|recharge|wallet/i.test(msg) && !msg.startsWith("Shipway saved the order")) {
      return NextResponse.json({
        error: "Shipway wallet balance is too low. Recharge Shipway, then ship again. Check the Shipway panel for this order first: it may have been partly saved there.",
        code: "SHIPWAY_LOW_BALANCE",
      }, { status: 402 });
    }
    return NextResponse.json({ error: `Shipway: ${msg}` }, { status: 502 });
  }

  const courier = `${SHIPWAY_COURIER_PREFIX}${shipment.carrierName}`;
  await prisma.$transaction([
    prisma.order.update({
      where: { id: order.id },
      data: {
        awbNumber:    shipment.awb,
        courier,
        trackingUrl:  getCarrierTrackingUrl(shipment.carrierName, shipment.awb) || null,
        status:       "SHIPPED",
        dispatchedAt: new Date(),
      },
    }),
    prisma.orderTimeline.create({
      data: {
        orderId:   order.id,
        actorId:   session.user.id,
        actorRole: session.user.role,
        event:     "DISPATCHED",
        details:   `Shipped via Shipway (${shipment.carrierName}) from AXQEN warehouse`,
        metadata:  { awb: shipment.awb, courier: shipment.carrierName, carrierId: shipment.carrierId, provider: "SHIPWAY", labelUrl: shipment.labelUrl, warehouseId },
      },
    }),
  ]);

  return NextResponse.json({ success: true, awb: shipment.awb, courier: shipment.carrierName, labelUrl: shipment.labelUrl });
}
