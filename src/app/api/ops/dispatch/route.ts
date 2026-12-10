import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { DISPATCH_EVENTS, DISPATCH_LABELS, getOpsSession, type DispatchStep } from "@/lib/ops";
import { dispatchRows } from "@/lib/ops-data";

// Dispatch coordination (SOP §4): labels shared → physical dispatch confirmed → aggregator updated.
export async function GET(req: NextRequest) {
  if (!(await getOpsSession(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const days = Math.min(30, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 7));
  return NextResponse.json({ orders: await dispatchRows(days) });
}

// Mark a step for one or more orders. Adds a timeline row per order; order status is not touched.
export async function POST(req: NextRequest) {
  const session = await getOpsSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const step = String(body.step) as DispatchStep;
  if (!(step in DISPATCH_EVENTS)) return NextResponse.json({ error: "Unknown step" }, { status: 400 });
  const ids: string[] = Array.isArray(body.orderIds) ? body.orderIds.map(String).slice(0, 500) : [];
  if (ids.length === 0) return NextResponse.json({ error: "Select orders first" }, { status: 400 });

  const eventType = DISPATCH_EVENTS[step];
  const orders = await prisma.order.findMany({
    where: { id: { in: ids }, awbNumber: { not: null } },
    select: { id: true, timeline: { where: { eventType }, select: { id: true }, take: 1 } },
  });
  // A step can't be confirmed out of order: aggregator update needs physical dispatch first.
  if (step === "AGGREGATOR_UPDATED") {
    const confirmed = await prisma.orderTimeline.findMany({
      where: { orderId: { in: orders.map(o => o.id) }, eventType: DISPATCH_EVENTS.DISPATCH_CONFIRMED },
      select: { orderId: true },
    });
    const ok = new Set(confirmed.map(c => c.orderId));
    const missing = orders.filter(o => !ok.has(o.id)).length;
    if (missing > 0) return NextResponse.json({ error: `${missing} selected order(s) aren't dispatch-confirmed yet.` }, { status: 400 });
  }
  const todo = orders.filter(o => o.timeline.length === 0);
  if (todo.length > 0) {
    await prisma.orderTimeline.createMany({
      data: todo.map(o => ({
        orderId: o.id, actorId: session.user.id, actorRole: session.user.role,
        event: DISPATCH_LABELS[step], eventType,
        details: body.note ? String(body.note).slice(0, 500) : null,
      })),
    });
  }
  return NextResponse.json({ updated: todo.length, skipped: ids.length - todo.length });
}
