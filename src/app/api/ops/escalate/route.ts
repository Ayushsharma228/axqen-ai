import { NextRequest, NextResponse } from "next/server";
import { getOpsSession, notifyAdmins } from "@/lib/ops";

const KINDS: Record<string, string> = {
  REFUND: "Refund request",
  WAIVER: "Fee / RTO waiver request",
  WALLET: "Wallet discrepancy",
  REMITTANCE: "Remittance discrepancy",
  PAYMENT: "Plan payment issue",
  PLAN: "Plan upgrade / change",
  DISPATCH: "Dispatch issue",
  OTHER: "Needs founder decision",
};

// SOP §9: anything outside the Ops team's authority goes to the founder as an admin notification.
export async function POST(req: NextRequest) {
  const session = await getOpsSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const kind = KINDS[String(body.kind)] ? String(body.kind) : "OTHER";
  const message = String(body.message ?? "").trim().slice(0, 2000);
  if (!message) return NextResponse.json({ error: "Write what needs a decision." }, { status: 400 });
  const seller = String(body.seller ?? "").slice(0, 200);
  const by = session.user.name || session.user.email || "Ops";
  await notifyAdmins(`Ops escalation: ${KINDS[kind]}`, `${seller ? `${seller}: ` : ""}${message} (from ${by})`, {
    source: "OPS", kind, sellerId: body.sellerId ?? null, orderId: body.orderId ?? null, by: session.user.id,
  });
  return NextResponse.json({ ok: true });
}
