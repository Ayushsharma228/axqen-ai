import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOpsSession, MANUAL_KEYS, onboardingKey, parseJson, type ManualTracker } from "@/lib/ops";

// Onboarding tracker (SOP §2). Platform steps are read live; the rest are ticked by the Ops team.
export async function GET(req: NextRequest) {
  const session = await getOpsSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sellers = await prisma.user.findMany({
    where: { role: "SELLER", accountStatus: { not: "SUSPENDED" } },
    select: {
      id: true, name: true, brandName: true, email: true, phone: true, plan: true, planTier: true, createdAt: true,
      onboardingDone: true, agreementAccepted: true, kycStatus: true, kycMethod: true,
      bankAccount: true, bankIfsc: true, metaAccessToken: true,
      shopifyStore: { select: { storeUrl: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const ids = sellers.map(s => s.id);
  const [firstOrders, configs] = await Promise.all([
    prisma.order.groupBy({ by: ["sellerId"], where: { sellerId: { in: ids }, status: { not: "HIDDEN" } }, _min: { createdAt: true }, _count: { _all: true } }),
    prisma.platformConfig.findMany({ where: { key: { in: ids.map(onboardingKey) } }, select: { key: true, value: true } }),
  ]);
  const cfg = new Map(configs.map(c => [c.key, c.value]));

  const rows = sellers.map(s => {
    const fo = firstOrders.find(f => f.sellerId === s.id);
    const manual = parseJson<ManualTracker>(cfg.get(onboardingKey(s.id)), { steps: {} });
    return {
      id: s.id, seller: s.brandName || s.name || s.email, email: s.email, phone: s.phone,
      plan: s.plan, tier: s.planTier, joinedAt: s.createdAt.toISOString(),
      auto: {
        agreement: s.agreementAccepted,
        kyc: s.kycStatus === "APPROVED" || s.kycMethod === "DIGILOCKER",
        kycStatus: s.kycMethod === "DIGILOCKER" ? "DIGILOCKER" : s.kycStatus,
        bankAdded: !!(s.bankAccount && s.bankIfsc),
        shopifyConnected: !!s.shopifyStore,
        storeUrl: s.shopifyStore?.storeUrl ?? null,
        metaConnected: !!s.metaAccessToken,
        salesStarted: !!fo,
        firstOrderAt: fo?._min.createdAt?.toISOString() ?? null,
        orders: fo?._count._all ?? 0,
      },
      manual,
    };
  });
  return NextResponse.json({ sellers: rows });
}

// Tick/untick a manual step, set the Meet date, or save a note. Only the tracker entry changes.
export async function PATCH(req: NextRequest) {
  const session = await getOpsSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const sellerId = String(body.sellerId ?? "");
  const seller = sellerId ? await prisma.user.findFirst({ where: { id: sellerId, role: "SELLER" }, select: { id: true } }) : null;
  if (!seller) return NextResponse.json({ error: "Seller not found" }, { status: 404 });

  const key = onboardingKey(sellerId);
  const row = await prisma.platformConfig.findUnique({ where: { key } });
  const t = parseJson<ManualTracker>(row?.value, { steps: {} });
  t.steps ??= {};
  const by = session.user.name || session.user.email || session.user.id;
  const at = new Date().toISOString();

  if (typeof body.step === "string") {
    if (!MANUAL_KEYS.has(body.step)) return NextResponse.json({ error: "Unknown step" }, { status: 400 });
    if (body.done) t.steps[body.step as keyof ManualTracker["steps"]] = { done: true, at, by };
    else delete t.steps[body.step as keyof ManualTracker["steps"]];
  }
  if ("meetDate" in body) {
    const d = body.meetDate ? String(body.meetDate) : null;
    if (d && Number.isNaN(Date.parse(d))) return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    t.meetDate = d;
  }
  if ("note" in body) {
    const text = String(body.note ?? "").trim().slice(0, 2000);
    t.note = text ? { text, at, by } : null;
  }

  await prisma.platformConfig.upsert({
    where: { key },
    create: { key, value: JSON.stringify(t), label: "Ops onboarding tracker" },
    update: { value: JSON.stringify(t) },
  });
  return NextResponse.json({ manual: t });
}
