import { NextRequest, NextResponse } from "next/server";
import { sellerAccess } from "@/lib/seller-access";
import { prisma } from "@/lib/prisma";
import { getPendingInstall, installAuthorizeUrl, normalizeShopDomain, topLevelRedirectResponse, verifyOAuthHmac } from "@/lib/shopify";

// The AXQEN AI page inside the merchant's Shopify admin (embedded app). Served as plain HTML so the
// App Bridge script is the first script on the page, as Shopify requires.
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// Everything on this page talks to AXQEN with an App Bridge session token (Authorization: Bearer <JWT>).
// No button leaves the admin frame (links out of the frame don't open reliably there).
const LIVE_SCRIPT = `
async function token() {
  if (!window.shopify || !shopify.idToken) throw new Error("Open AXQEN AI from your Shopify admin and try again.");
  return shopify.idToken();
}
async function api(method, body) {
  var r = await fetch("/api/shopify/embedded", {
    method: method,
    headers: Object.assign({ Authorization: "Bearer " + (await token()) }, body ? { "Content-Type": "application/json" } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  var d = await r.json().catch(function () { return {}; });
  if (!r.ok) throw new Error(d.error || "Something went wrong. Try again.");
  return d;
}
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function when(iso) { return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); }

// ── Not linked yet: log in with an AXQEN seller account, right here ──
var form = document.getElementById("link-form");
if (form) form.addEventListener("submit", async function (e) {
  e.preventDefault();
  var btn = document.getElementById("link-submit"), err = document.getElementById("link-error");
  err.hidden = true; btn.disabled = true; btn.textContent = "Connecting…";
  try {
    var r = await fetch("/api/shopify/link", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await token()) },
      body: JSON.stringify({ email: form.email.value, password: form.password.value }),
    });
    var d = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(d.error || "Couldn't connect. Try again.");
    location.reload();
  } catch (x) {
    err.textContent = x.message; err.hidden = false;
    btn.disabled = false; btn.textContent = "Connect to my AXQEN account";
  }
});

// ── Linked: connection, sync, disconnect and recent orders ──
var panel = document.getElementById("connected");
async function load() {
  var d = await api("GET");
  if (!d.connected) { location.reload(); return; }
  var st = document.getElementById("live-status");
  st.replaceChildren(el("p", d.lastSyncError ? "warn" : "ok", d.lastSyncError || ("Orders sync automatically every hour" + (d.lastSyncAt ? ". Last synced " + when(d.lastSyncAt) : "") + ".")));
  var c = d.counts || {}, total = 0; Object.keys(c).forEach(function (k) { if (k !== "HIDDEN") total += c[k]; });
  var stats = document.getElementById("stats"); stats.replaceChildren();
  [["Orders in AXQEN", total], ["Shipped / in transit", (c.SHIPPED || 0) + (c.IN_TRANSIT || 0)], ["Delivered", c.DELIVERED || 0], ["Returned (RTO)", c.RTO || 0]].forEach(function (x) {
    var box = el("div"); box.appendChild(el("span", null, String(x[1]))); box.appendChild(document.createTextNode(x[0])); stats.appendChild(box);
  });
  var wrap = document.getElementById("orders"); wrap.replaceChildren();
  if (!d.orders.length) { wrap.appendChild(el("p", "muted", "No Shopify orders in AXQEN yet. New orders appear here within minutes of being placed.")); return; }
  var t = el("table"), head = el("tr");
  ["Order", "Date", "Amount", "Payment", "Status", "Tracking"].forEach(function (h) { head.appendChild(el("th", null, h)); });
  t.appendChild(head);
  d.orders.forEach(function (o) {
    var tr = el("tr");
    tr.appendChild(el("td", "strong", "#" + o.number));
    tr.appendChild(el("td", null, when(o.date)));
    tr.appendChild(el("td", null, "₹" + Number(o.amount).toLocaleString("en-IN")));
    tr.appendChild(el("td", null, o.payment));
    tr.appendChild(el("td", null, o.status));
    tr.appendChild(el("td", null, o.awb ? (o.courier ? o.courier + " · " : "") + o.awb : "Not shipped yet"));
    t.appendChild(tr);
  });
  wrap.appendChild(t);
}
if (panel) {
  load().catch(function (x) { document.getElementById("orders").replaceChildren(el("p", "err", x.message)); });
  var syncBtn = document.getElementById("sync-btn"), msg = document.getElementById("action-msg");
  syncBtn.addEventListener("click", async function () {
    syncBtn.disabled = true; syncBtn.textContent = "Syncing…"; msg.hidden = true;
    try {
      var r = await api("POST", { action: "sync" });
      msg.className = "ok"; msg.textContent = "Orders synced: " + r.created + " new, " + r.updated + " updated.";
      await load();
    } catch (x) { msg.className = "err"; msg.textContent = x.message; }
    msg.hidden = false; syncBtn.disabled = false; syncBtn.textContent = "Sync orders now";
  });
  var discBtn = document.getElementById("disconnect-btn"), armed = false;
  discBtn.addEventListener("click", async function () {
    if (!armed) { armed = true; discBtn.textContent = "Click again to disconnect"; setTimeout(function () { armed = false; discBtn.textContent = "Disconnect store"; }, 5000); return; }
    discBtn.disabled = true; discBtn.textContent = "Disconnecting…";
    try { await api("POST", { action: "disconnect" }); location.reload(); }
    catch (x) { msg.className = "err"; msg.textContent = x.message; msg.hidden = false; discBtn.disabled = false; discBtn.textContent = "Disconnect store"; }
  });
}

// ── Waiting to be linked: reload once an account is linked (e.g. from the website) ──
if (form) (async function () {
  for (var i = 0; i < 60; i++) {
    await new Promise(function (r) { setTimeout(r, 5000); });
    try { var d = await api("GET"); if (d.connected) { location.reload(); return; } } catch (e) {}
  }
})();
`;

export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  const shop = normalizeShopDomain(sp.get("shop"));
  const secret = process.env.SHOPIFY_API_SECRET ?? "";
  if (!shop || !secret || !verifyOAuthHmac(sp, secret)) {
    return new NextResponse("Open AXQEN AI from your Shopify admin.", { status: 400 });
  }

  const store = await prisma.shopifyStore.findFirst({
    where: { storeUrl: shop },
    select: { sellerId: true, storeName: true, lastSyncAt: true, lastSyncError: true, clientId: true, accessTokenExpiresAt: true, seller: { select: { brandName: true, name: true, email: true } } },
  });
  // Not connected through the AXQEN AI app (or uninstalled and reopened): authenticate first.
  const pending = store ? null : await getPendingInstall(shop);
  if (!store && !pending) return topLevelRedirectResponse(shop, installAuthorizeUrl(shop));

  let body: string;
  if (store) {
    const access = await sellerAccess(store.sellerId);
    if (!access.basic) return new NextResponse("Verify your AXQEN account before opening the dashboard.", { status: 403 });
    const who = store.seller.brandName || store.seller.name || store.seller.email;
    const orders = await prisma.order.count({ where: { source: "SHOPIFY", seller: { shopifyStore: { storeUrl: shop } } } }).catch(() => 0);
    const status = store.lastSyncError
      ? `<p class="warn">${esc(store.lastSyncError)}</p>`
      : `<p class="ok">Orders sync automatically every hour${store.lastSyncAt ? `. Last synced ${esc(when(store.lastSyncAt))}` : ""}.</p>`;
    body = `
      <div id="connected" class="stack">
        <p class="eyebrow">Connected</p>
        <h1>${esc(store.storeName)} is connected to AXQEN</h1>
        <p>AXQEN account: <b>${esc(who)}</b></p>
        <div id="live-status">${status}</div>
        <div class="row">
          <button id="sync-btn" class="btn" type="button">Sync orders now</button>
          <button id="disconnect-btn" class="btn ghost" type="button">Disconnect store</button>
        </div>
        <p id="action-msg" role="status" hidden></p>
        <div id="stats" class="stats"><div><span id="live-orders">${orders}</span>Orders in AXQEN</div></div>
        <h2>Recent orders</h2>
        <div id="orders" class="table-wrap"><p class="muted">Loading orders…</p></div>
        <p class="muted">${access.managed ? "The AXQEN team confirms COD orders by phone, books shipments, follows up failed deliveries and handles returns." : "Order sync is free. Managed fulfilment and payouts require verification and approval."} Payouts, NDR and profit reports are in your full AXQEN dashboard at www.axqen.app (log in with your AXQEN account).</p>
      </div>`;
  } else {
    body = `
      <p class="eyebrow">One more step</p>
      <h1>Finish connecting ${esc(pending!.storeName)} to AXQEN</h1>
      <p>Shopify has approved AXQEN AI for your store. Log in with your AXQEN seller account to link this store to it.</p>
      <form id="link-form" class="form" autocomplete="on">
        <label for="link-email">AXQEN email</label>
        <input id="link-email" name="email" type="email" autocomplete="username" required>
        <label for="link-password">Password</label>
        <input id="link-password" name="password" type="password" autocomplete="current-password" required>
        <p id="link-error" class="err" role="alert" hidden></p>
        <button id="link-submit" class="btn" type="submit">Connect to my AXQEN account</button>
      </form>
      <p class="muted">New to AXQEN? Create an account at <b>www.axqen.app/signup</b>, then come back here and log in.</p>
      <p class="muted">Need help? Write to connect@vrinandyaventures.in</p>`;
  }

  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="shopify-api-key" content="${esc(process.env.SHOPIFY_API_KEY ?? "")}">
<script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
<title>AXQEN AI</title>
<style>
  :root { --ink:#0F1729; --muted:#4A5568; --blue:#1D5CFF; --line:#E3E8F2; --bg:#F4F6FB; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font-family:Inter,-apple-system,"Segoe UI",Arial,sans-serif; padding:24px 16px; }
  main { max-width:880px; margin:0 auto; background:#FBFCFF; border:1px solid var(--line); border-radius:16px; padding:28px; display:flex; flex-direction:column; gap:12px; }
  .eyebrow { font-size:12px; font-weight:700; letter-spacing:2px; text-transform:uppercase; color:var(--blue); margin:0; }
  h1 { font-size:22px; line-height:1.25; margin:0; text-wrap:balance; }
  p { font-size:14px; line-height:1.55; color:var(--muted); margin:0; }
  .ok { color:#047857; } .warn { color:#B45309; background:#FFFBEB; padding:10px 12px; border-radius:10px; }
  .muted { font-size:12px; color:#8A94A8; }
  .form { display:flex; flex-direction:column; gap:6px; margin-top:4px; }
  .form label { font-size:13px; font-weight:600; color:var(--ink); margin-top:6px; }
  .form input { font:inherit; font-size:14px; padding:10px 12px; border:1px solid var(--line); border-radius:10px; background:#fff; color:var(--ink); }
  .form input:focus-visible { outline:2px solid var(--blue); outline-offset:1px; border-color:var(--blue); }
  .form button { border:0; cursor:pointer; margin-top:10px; }
  .form button:disabled { opacity:.6; cursor:default; }
  .err { color:#B91C1C; background:#FEF2F2; padding:10px 12px; border-radius:10px; font-size:13px; }
  .stats div { display:inline-flex; flex-direction:column; font-size:12px; color:var(--muted); background:#F0F4FF; border-radius:10px; padding:10px 14px; }
  .stats span { font-size:22px; font-weight:800; color:var(--ink); }
  .btn { display:inline-block; align-self:flex-start; background:var(--blue); color:#fff; font-weight:700; font-size:14px; text-decoration:none; padding:11px 18px; border-radius:10px; margin-top:6px; }
  .btn:focus-visible, .link:focus-visible { outline:2px solid var(--blue); outline-offset:2px; }
  .link { font-size:13px; color:var(--blue); font-weight:600; }
  h2 { font-size:16px; margin:10px 0 0; }
  .stack { display:flex; flex-direction:column; gap:12px; }
  .row { display:flex; gap:10px; flex-wrap:wrap; }
  .row .btn { margin-top:0; }
  button.btn { border:0; cursor:pointer; font:inherit; font-weight:700; font-size:14px; }
  button.btn:disabled { opacity:.6; cursor:default; }
  .btn.ghost { background:#fff; color:#B91C1C; border:1px solid var(--line); }
  .stats { display:flex; gap:10px; flex-wrap:wrap; }
  .table-wrap { overflow-x:auto; border:1px solid var(--line); border-radius:12px; background:#fff; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th { text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:1px; color:#8A94A8; padding:10px 12px; background:#F7F9FD; }
  td { padding:10px 12px; border-top:1px solid var(--line); color:var(--ink); white-space:nowrap; }
  td.strong { font-weight:700; }
  .copy { display:block; margin-top:4px; padding:8px 10px; background:#EEF2FB; border-radius:8px; font-family:ui-monospace,Consolas,monospace; font-size:11px; color:#0F1729; word-break:break-all; user-select:all; }
</style>
</head><body><main>${body}</main>
<script>${LIVE_SCRIPT}</script>
</body></html>`;

  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `frame-ancestors https://${shop} https://admin.shopify.com;`,
    },
  });
}
