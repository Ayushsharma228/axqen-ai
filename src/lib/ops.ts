// Operations & Seller Success desk (/ops). Shared helpers for the /api/ops routes.
// Nothing here changes orders, money or plans: manual tracker fields and daily reports live in PlatformConfig.
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRouteSession } from "@/lib/session";
import { canUseOpsDesk } from "@/lib/staff";

export async function getOpsSession(req: NextRequest) {
  const session = await getRouteSession(req);
  return session && canUseOpsDesk(session.user.role) ? session : null;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

/** yyyy-mm-dd for "today" in India. */
export function istToday(): string {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC start/end for an IST calendar day (yyyy-mm-dd). */
export function istDayRange(day: string): { start: Date; end: Date } {
  const start = new Date(new Date(`${day}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

export const isDay = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

// ── Onboarding tracker (SOP §2) ─────────────────────────────────────────────
// Steps the platform can't see are ticked by the Ops team and kept per seller.
export const MANUAL_STEPS = [
  { key: "bankVerified",   label: "Bank verified" },
  { key: "shopifyAccess",  label: "Shopify access" },
  { key: "facebookAccess", label: "Facebook access" },
  { key: "meetScheduled",  label: "Google Meet scheduled" },
  { key: "meetDone",       label: "Google Meet done" },
  { key: "websiteDone",    label: "Website developed" },
  { key: "domainAttached", label: "Domain attached" },
  { key: "adsStarted",     label: "Ads started" },
] as const;
export type ManualStepKey = typeof MANUAL_STEPS[number]["key"];
export const MANUAL_KEYS = new Set<string>(MANUAL_STEPS.map(s => s.key));

export interface ManualTracker {
  steps: Partial<Record<ManualStepKey, { done: boolean; at: string; by: string }>>;
  meetDate?: string | null;
  note?: { text: string; at: string; by: string } | null;
}

export const onboardingKey = (sellerId: string) => `OPS_ONBOARDING:${sellerId}`;
export const reportKey = (day: string) => `OPS_REPORT:${day}`;

export function parseJson<T>(v: string | null | undefined, fallback: T): T {
  if (!v) return fallback;
  try { return JSON.parse(v) as T; } catch { return fallback; }
}

/** Tell every admin something the Ops desk raised (escalations, reports, discrepancies). */
export async function notifyAdmins(title: string, message: string, data?: Record<string, unknown>) {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
  if (admins.length === 0) return;
  await prisma.notification.createMany({
    data: admins.map(a => ({ userId: a.id, type: "GENERAL" as const, title, message, data: (data ?? {}) as object })),
  });
}

// Call outcomes that mean the buyer couldn't be reached (report section C).
export const UNREACHABLE_OUTCOMES = new Set(["NUMBER_NOT_EXIST", "INCOMING_OFF", "SWITCH_OFF", "WRONG_NUMBER", "INVALID_NO"]);

// Dispatch markers (SOP §4). Stored as OrderTimeline rows; they never change order status.
export const DISPATCH_EVENTS = {
  LABEL_SHARED:       "OPS_LABEL_SHARED",
  DISPATCH_CONFIRMED: "OPS_DISPATCH_CONFIRMED",
  AGGREGATOR_UPDATED: "OPS_AGGREGATOR_UPDATED",
} as const;
export type DispatchStep = keyof typeof DISPATCH_EVENTS;
export const DISPATCH_LABELS: Record<DispatchStep, string> = {
  LABEL_SHARED: "Label shared with founder",
  DISPATCH_CONFIRMED: "Physical dispatch confirmed",
  AGGREGATOR_UPDATED: "Aggregator updated",
};
