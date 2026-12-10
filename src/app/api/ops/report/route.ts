import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOpsSession, istDayRange, istToday, isDay, notifyAdmins, parseJson, reportKey, UNREACHABLE_OUTCOMES, DISPATCH_EVENTS } from "@/lib/ops";

export interface ManualReport {
  complaints: string;        // A: important complaints / escalations
  onboardingPending: string; // B: pending onboarding tasks
  issues: { seller: string; issue: string; status: string; owner: string }[]; // G: pending issues
  founder: string;           // H: needs founder intervention
  notes: string;
  submittedAt?: string; submittedBy?: string;
}
const EMPTY: ManualReport = { complaints: "", onboardingPending: "", issues: [], founder: "", notes: "" };

// Figures the platform already knows for one IST day (SOP §8 A–F). Counts only.
async function autoCounts(day: string) {
  const { start, end } = istDayRange(day);
  const inDay = { gte: start, lt: end };
  const [
    ticketsOpened, ticketsResolved, ticketsOpen, ticketsUrgent,
    signups, kycVerified, storesConnected,
    ordersIn, codIn, attempts, finals, awaitingConfirm,
    awbBooked, awaitingAwb, dispatchMarks,
    remitCreated, remitPaid, planPayments,
  ] = await Promise.all([
    prisma.supportTicket.count({ where: { createdAt: inDay } }),
    prisma.supportTicket.count({ where: { OR: [{ resolvedAt: inDay }, { closedAt: inDay }] } }),
    prisma.supportTicket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_ON_SELLER"] } } }),
    prisma.supportTicket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_ON_SELLER"] }, priority: { in: ["HIGH", "URGENT"] } } }),
    prisma.user.count({ where: { role: "SELLER", createdAt: inDay } }),
    prisma.user.count({ where: { role: "SELLER", kycVerifiedAt: inDay } }),
    prisma.shopifyStore.count({ where: { createdAt: inDay } }),
    prisma.order.count({ where: { createdAt: inDay, status: { not: "HIDDEN" } } }),
    prisma.order.count({ where: { createdAt: inDay, status: { not: "HIDDEN" }, paymentMode: "COD" } }),
    prisma.orderTimeline.findMany({ where: { eventType: "CONFIRMATION_ATTEMPT", createdAt: inDay }, select: { metadata: true } }),
    prisma.orderTimeline.findMany({ where: { eventType: "CONFIRMATION_FINAL", createdAt: inDay }, select: { metadata: true } }),
    prisma.order.count({ where: { status: "NEW" } }),
    prisma.order.count({ where: { dispatchedAt: inDay, awbNumber: { not: null } } }),
    prisma.order.count({ where: { status: "PROCESSING", awbNumber: null } }),
    prisma.orderTimeline.groupBy({ by: ["eventType"], where: { eventType: { in: Object.values(DISPATCH_EVENTS) }, createdAt: inDay }, _count: { _all: true } }),
    prisma.walletTransaction.findMany({ where: { type: "CREDIT", createdAt: inDay }, select: { amount: true } }),
    prisma.walletTransaction.findMany({ where: { type: "CREDIT", bankTxId: { not: null }, remittanceDate: inDay }, select: { amount: true } }),
    prisma.planPayment.findMany({ where: { paidAt: inDay }, select: { amount: true } }),
  ]);
  const outcome = (m: unknown) => String((m as Record<string, unknown> | null)?.outcome ?? "");
  const finalOf = (m: unknown) => String((m as Record<string, unknown> | null)?.value ?? (m as Record<string, unknown> | null)?.status ?? "");
  const outs = attempts.map(a => outcome(a.metadata));
  const fin = finals.map(f => finalOf(f.metadata));
  const mark = (t: string) => dispatchMarks.find(d => d.eventType === t)?._count._all ?? 0;
  const sum = (xs: { amount: number }[]) => Math.round(xs.reduce((t, x) => t + x.amount, 0));
  return {
    support: { opened: ticketsOpened, resolved: ticketsResolved, openNow: ticketsOpen, urgentOpen: ticketsUrgent },
    onboarding: { signups, kycVerified, storesConnected },
    confirmation: {
      ordersIn, codIn, calls: outs.length,
      confirmed: outs.filter(o => o === "ORDER_CONFIRM").length,
      cancelled: outs.filter(o => o === "CANCEL_ORDER").length,
      unreachable: outs.filter(o => UNREACHABLE_OUTCOMES.has(o)).length,
      callBack: outs.filter(o => o === "CALL_BACK" || o === "CALL_PENDING").length,
      languageBarrier: outs.filter(o => o === "LANGUAGE_BARRIER").length,
      finalPlaced: fin.filter(f => f === "ORDER_PLACE" || f === "ORDER_DISPATCH").length,
      finalCancelled: fin.filter(f => f === "CANCELLED").length,
      awaitingNow: awaitingConfirm,
    },
    shipping: {
      awbBooked, awaitingAwb,
      labelsShared: mark(DISPATCH_EVENTS.LABEL_SHARED),
      dispatchConfirmed: mark(DISPATCH_EVENTS.DISPATCH_CONFIRMED),
      aggregatorUpdated: mark(DISPATCH_EVENTS.AGGREGATOR_UPDATED),
    },
    remittance: { created: remitCreated.length, createdAmount: sum(remitCreated), settled: remitPaid.length, settledAmount: sum(remitPaid) },
    payments: { received: planPayments.length, amount: sum(planPayments) },
  };
}

export async function GET(req: NextRequest) {
  const session = await getOpsSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = new URL(req.url).searchParams;

  // List of submitted reports (admin view + history).
  if (sp.get("list")) {
    const rows = await prisma.platformConfig.findMany({ where: { key: { startsWith: "OPS_REPORT:" } }, orderBy: { key: "desc" }, take: 60 });
    return NextResponse.json({
      reports: rows.map(r => ({ day: r.key.slice("OPS_REPORT:".length), ...parseJson<{ manual?: ManualReport; auto?: unknown }>(r.value, {}) })),
    });
  }

  const day = isDay(sp.get("date")) ? sp.get("date")! : istToday();
  const saved = await prisma.platformConfig.findUnique({ where: { key: reportKey(day) } });
  const stored = parseJson<{ manual?: ManualReport; auto?: unknown }>(saved?.value, {});
  return NextResponse.json({ day, auto: await autoCounts(day), manual: { ...EMPTY, ...(stored.manual ?? {}) }, submitted: !!stored.manual?.submittedAt });
}

// Save (and optionally submit) the day's report. Submitting snapshots the counts and tells the admins.
export async function POST(req: NextRequest) {
  const session = await getOpsSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const day = isDay(body.date) ? body.date : istToday();
  const s = (v: unknown, n = 4000) => String(v ?? "").slice(0, n);
  const manual: ManualReport = {
    complaints: s(body.manual?.complaints), onboardingPending: s(body.manual?.onboardingPending),
    founder: s(body.manual?.founder), notes: s(body.manual?.notes),
    issues: (Array.isArray(body.manual?.issues) ? body.manual.issues : []).slice(0, 50).map((i: Record<string, unknown>) => ({
      seller: s(i.seller, 200), issue: s(i.issue, 1000), status: s(i.status, 100), owner: s(i.owner, 100),
    })).filter((i: { seller: string; issue: string }) => i.seller || i.issue),
  };
  const submit = !!body.submit;
  if (submit) { manual.submittedAt = new Date().toISOString(); manual.submittedBy = session.user.name || session.user.email || session.user.id; }
  const auto = await autoCounts(day);
  const key = reportKey(day);
  const value = JSON.stringify({ manual, auto });
  await prisma.platformConfig.upsert({ where: { key }, create: { key, value, label: "Ops daily report" }, update: { value } });
  if (submit) {
    await notifyAdmins(`Ops daily report: ${day}`,
      `${auto.confirmation.calls} confirmation calls, ${auto.shipping.awbBooked} AWBs, ${auto.support.openNow} open tickets.${manual.founder ? ` Needs you: ${manual.founder.slice(0, 200)}` : ""}`,
      { source: "OPS", kind: "DAILY_REPORT", day });
  }
  return NextResponse.json({ ok: true, day, auto, manual });
}
