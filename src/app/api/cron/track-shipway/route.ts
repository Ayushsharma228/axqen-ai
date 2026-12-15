/**
 * Cron: track-shipway (every hour, see vercel.json)
 * Also pulls AWBs for orders pushed to Shipway once the team ships them from the Shipway panel.
 * Polls shipments booked through Shipway from AXQEN: saves courier scans, moves order status forward,
 * raises NDR. Each run is recorded (PlatformConfig TRACK_SHIPWAY_LAST_RUN).
 */
import { NextRequest, NextResponse } from "next/server";
import { pickUpShipwayBookings, runShipwayTracking } from "@/lib/shipdaak-sync";

export const maxDuration = 300;

export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runShipwayTracking({ record: true });
  if (!result.configured) return NextResponse.json({ skipped: "Shipway not configured" });
  const bookings = await pickUpShipwayBookings();
  return NextResponse.json({ ...result, bookings });
}
