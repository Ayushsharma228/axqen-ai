import { NextRequest, NextResponse } from "next/server";
import { getRouteSession } from "@/lib/session";
import { pickUpShipwayBookings, runShipdaakTracking, runShipwayTracking } from "@/lib/shipdaak-sync";

export const maxDuration = 120;

// Seller "Refresh tracking" for Shipdaak and Shipway shipments (Delhivery-direct ones use /api/seller/deliveries/refresh-tracking).
export async function POST(req: NextRequest) {
  const session = await getRouteSession(req);
  if (!session || session.user.role !== "SELLER") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  await pickUpShipwayBookings({ sellerId: session.user.id, limit: 30 }).catch(() => null);
  const [r, w] = await Promise.all([
    runShipdaakTracking({ sellerId: session.user.id, limit: 60 }),
    runShipwayTracking({ sellerId: session.user.id, limit: 40 }),
  ]);
  return NextResponse.json({ updated: r.updated + w.updated, checked: r.checked + w.checked });
}
