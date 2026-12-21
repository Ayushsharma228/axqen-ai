import { sellerAccess } from "@/lib/seller-access";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { SellerActionError, verifySessionToken } from "@/lib/shopify";
import { syncShopifyOrders } from "@/app/api/seller/shopify/sync-orders/route";

// The AXQEN app inside the Shopify admin. Every call carries an App Bridge session token
// (Authorization: Bearer <JWT>), which proves which store is asking. Links that leave the admin frame
// don't open reliably, so the core features work right here.
//
// GET                         → connection + recent orders for this store
// POST { action: "sync" }     → pull orders from Shopify now
// POST { action: "disconnect" } → unlink this store from its AXQEN account (the app stays installed)

async function storeFor(req: NextRequest) {
  const shop = verifySessionToken(req.headers.get("authorization"));
  if (!shop) return { shop: null, store: null };
  const store = await prisma.shopifyStore.findFirst({
    where: { storeUrl: shop },
    select: { id: true, sellerId: true, storeName: true, lastSyncAt: true, lastSyncError: true, seller: { select: { brandName: true, name: true } } },
  });
  if (store && !(await sellerAccess(store.sellerId)).basic) return { shop: null, store: null };
  return { shop, store };
}

const STATUS_LABEL: Record<string, string> = {
  NEW: "New", PROCESSING: "Confirmed", SHIPPED: "Shipped", IN_TRANSIT: "In transit", DELIVERED: "Delivered",
  RTO: "Returned (RTO)", CANCELLED: "Cancelled", HIDDEN: "Hidden",
};

export async function GET(req: NextRequest) {
  const { shop, store } = await storeFor(req);
  if (!shop) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!store) return NextResponse.json({ connected: false });

  const [orders, counts] = await Promise.all([
    prisma.order.findMany({
      where: { sellerId: store.sellerId, source: "SHOPIFY", status: { not: "HIDDEN" } },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { externalOrderId: true, createdAt: true, totalAmount: true, paymentMode: true, status: true, awbNumber: true, courier: true },
    }),
    prisma.order.groupBy({ by: ["status"], where: { sellerId: store.sellerId, source: "SHOPIFY" }, _count: { _all: true } }),
  ]);

  return NextResponse.json({
    connected: true,
    storeName: store.storeName,
    account: store.seller.brandName || store.seller.name,
    lastSyncAt: store.lastSyncAt?.toISOString() ?? null,
    lastSyncError: store.lastSyncError,
    counts: Object.fromEntries(counts.map(c => [c.status, c._count._all])),
    orders: orders.map(o => ({
      number: o.externalOrderId.replace(/^#/, ""),
      date: o.createdAt.toISOString(),
      amount: o.totalAmount,
      payment: o.paymentMode === "COD" ? "COD" : o.paymentMode === "PREPAID" ? "Prepaid" : "—",
      status: STATUS_LABEL[o.status] ?? o.status,
      awb: o.awbNumber,
      courier: o.courier?.replace(/^Shipdaak · /, "") ?? null,
    })),
  });
}

export async function POST(req: NextRequest) {
  const { shop, store } = await storeFor(req);
  if (!shop) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!store) return NextResponse.json({ error: "This store isn't connected to an AXQEN account yet." }, { status: 400 });
  const { action } = await req.json().catch(() => ({})) as { action?: string };

  if (action === "sync") {
    try {
      const r = await syncShopifyOrders(store.sellerId);
      return NextResponse.json({ ok: true, created: r.created, updated: r.updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sync failed";
      return NextResponse.json({ error: err instanceof SellerActionError ? msg : `Sync failed: ${msg}` }, { status: 502 });
    }
  }

  if (action === "disconnect") {
    // Orders already in AXQEN stay; only the link is removed. The store's access is kept as a held install
    // (same as right after approval), so the page shows the login form to link an account again.
    const row = await prisma.shopifyStore.findUnique({ where: { id: store.id }, select: { storeName: true, accessToken: true, refreshToken: true, accessTokenExpiresAt: true, refreshTokenExpiresAt: true, clientId: true } });
    if (row && !row.clientId && row.accessToken) {
      const value = JSON.stringify({ storeName: row.storeName, at: Date.now(), accessToken: row.accessToken, refreshToken: row.refreshToken, accessTokenExpiresAt: row.accessTokenExpiresAt, refreshTokenExpiresAt: row.refreshTokenExpiresAt });
      const key = `SHOPIFY_PENDING:${shop}`;
      await prisma.platformConfig.upsert({ where: { key }, create: { key, value, label: "Shopify install waiting for an AXQEN seller" }, update: { value } });
    }
    await prisma.shopifyStore.deleteMany({ where: { id: store.id } });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
