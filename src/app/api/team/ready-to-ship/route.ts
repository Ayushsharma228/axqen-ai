import { NextRequest, NextResponse } from "next/server";
import { getRouteSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { canDoOrderOps } from "@/lib/staff";

// Confirmed orders that still need shipping (no AWB yet), for the Order team's "Ready to ship" page.
// GET ?search=&sellerId=
export async function GET(req: NextRequest) {
  const session = await getRouteSession(req);
  if (!session || !canDoOrderOps(session.user.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const search = (sp.get("search") ?? "").trim();
  const sellerId = sp.get("sellerId") ?? "";

  const orders = await prisma.order.findMany({
    where: {
      status: "PROCESSING",
      awbNumber: null,
      ...(sellerId ? { sellerId } : {}),
      ...(search ? { OR: [
        { externalOrderId: { contains: search, mode: "insensitive" as const } },
        { customerName: { contains: search, mode: "insensitive" as const } },
      ] } : {}),
    },
    orderBy: { createdAt: "asc" }, // oldest first: ship in order
    take: 300,
    select: {
      id: true, externalOrderId: true, status: true, paymentMode: true, totalAmount: true, awbNumber: true,
      customerName: true, customerAddress: true, createdAt: true,
      seller: { select: { brandName: true, name: true } },
      items: { select: { name: true, quantity: true } },
      timeline: { where: { eventType: "SHIPWAY_PUSHED" }, select: { createdAt: true }, take: 1 },
    },
  });

  return NextResponse.json({
    orders: orders.map(({ timeline, ...o }) => ({
      ...o, createdAt: o.createdAt.toISOString(), seller: o.seller.brandName || o.seller.name || "Seller",
      // Pushed to Shipway: waiting to be shipped from the Shipway panel (AWB comes back automatically).
      sentToShipwayAt: timeline[0]?.createdAt.toISOString() ?? null,
    })),
  });
}
