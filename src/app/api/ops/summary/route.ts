import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { DISPATCH_EVENTS, getOpsSession, istDayRange, istToday, reportKey } from "@/lib/ops";
import { planPaymentRows, remittanceRows } from "@/lib/ops-data";

// Today screen: what's waiting in each part of the SOP, as live counts.
export async function GET(req: NextRequest) {
  const session = await getOpsSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const day = istToday();
  const { start } = istDayRange(day);
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [ticketsOpen, ticketsUrgent, ticketsWaiting, kycPending, noStore, liveNoSales, toConfirm, confirmCallsToday, awaitingAwb, ndrOpen, notDispatched, report, payments, remit] = await Promise.all([
    prisma.supportTicket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] } } }),
    prisma.supportTicket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] }, priority: { in: ["HIGH", "URGENT"] } } }),
    prisma.supportTicket.count({ where: { status: "WAITING_ON_SELLER" } }),
    prisma.user.count({ where: { role: "SELLER", accountStatus: { not: "SUSPENDED" }, kycStatus: { not: "APPROVED" }, kycMethod: null } }),
    prisma.user.count({ where: { role: "SELLER", accountStatus: { not: "SUSPENDED" }, shopifyStore: null } }),
    prisma.user.count({ where: { role: "SELLER", accountStatus: { not: "SUSPENDED" }, shopifyStore: { isNot: null }, orders: { none: {} } } }),
    prisma.order.count({ where: { status: "NEW" } }),
    prisma.orderTimeline.count({ where: { eventType: "CONFIRMATION_ATTEMPT", createdAt: { gte: start } } }),
    prisma.order.count({ where: { status: "PROCESSING", awbNumber: null } }),
    prisma.order.count({ where: { ndrStatus: { not: null }, status: { in: ["SHIPPED", "IN_TRANSIT"] } } }),
    prisma.order.count({
      where: { awbNumber: { not: null }, status: "SHIPPED", dispatchedAt: { gte: weekAgo }, timeline: { none: { eventType: DISPATCH_EVENTS.DISPATCH_CONFIRMED } } },
    }),
    prisma.platformConfig.findUnique({ where: { key: reportKey(day) }, select: { value: true } }),
    planPaymentRows(),
    remittanceRows(),
  ]);
  const soon = Date.now() + 7 * 24 * 60 * 60 * 1000;
  return NextResponse.json({
    day,
    support: { open: ticketsOpen, urgent: ticketsUrgent, waitingOnSeller: ticketsWaiting },
    onboarding: { kycPending, noStore, liveNoSales },
    confirmation: { toConfirm, callsToday: confirmCallsToday },
    shipping: { awaitingAwb, ndrOpen, notDispatched },
    remittance: {
      sellersWaiting: remit.filter(r => r.deliveredWaiting + r.rtoWaiting > 0).length,
      processing: remit.filter(r => r.processingCount > 0).length,
    },
    payments: {
      overdue: payments.filter(p => p.status === "OVERDUE").length,
      dueSoon: payments.filter(p => p.pending > 0 && p.nextDueDate && Date.parse(p.nextDueDate) <= soon && p.status !== "OVERDUE").length,
      pendingAmount: Math.round(payments.reduce((t, p) => t + p.pending, 0)),
    },
    reportSubmitted: !!report && report.value.includes("\"submittedAt\""),
  });
}
