"use client";

import { useState, useEffect } from "react";
import { X, Loader2, Truck } from "lucide-react";

/** The order fields the ship / AWB pop-ups need. */
export interface ShipOrder {
  id: string; externalOrderId: string; customerName: string | null; totalAmount: number; paymentMode?: string; awbNumber: string | null;
}

// ── Enter AWB Modal ──────────────────────────────────────────────────────────

const COURIERS = ["Delhivery", "BlueDart", "DTDC", "Ekart", "Xpressbees", "Shadowfax", "Ecom Express", "Amazon Logistics", "Other"] as const;

export function EnterAwbModal({ order, onClose, onSaved }: {
  order: ShipOrder;
  onClose: () => void;
  onSaved: (orderId: string, awb: string, courier: string) => Promise<void>;
}) {
  const [awb, setAwb]       = useState(order.awbNumber ?? "");
  const [courier, setCourier] = useState("Delhivery");
  const [custom, setCustom]   = useState("");
  const [saving, setSaving]   = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const awbTrimmed = awb.trim();
    if (!awbTrimmed) return;
    setSaving(true);
    await onSaved(order.id, awbTrimmed, courier === "Other" ? custom.trim() : courier);
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-gray-900">Enter AWB</h2>
            <p className="text-xs text-gray-400 mt-0.5">Order #{order.externalOrderId} · {order.customerName ?? "—"}</p>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded-lg">
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1.5">Courier Partner</label>
            <select value={courier} onChange={(e) => setCourier(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400">
              {COURIERS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {courier === "Other" && (
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">Courier Name</label>
              <input value={custom} onChange={(e) => setCustom(e.target.value)} required
                placeholder="e.g. Shiprocket"
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400" />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1.5">AWB / Tracking Number</label>
            <input value={awb} onChange={(e) => setAwb(e.target.value)} required
              placeholder="Enter AWB number"
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400" />
          </div>
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose}
              className="flex-1 px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50">
              Cancel
            </button>
            <button type="submit" disabled={saving || !awb.trim()}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-xl disabled:opacity-50"
              style={{ background: "#4338CA" }}>
              {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</> : "Save AWB"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Ship via Shipdaak / Shipway ──────────────────────────────────────────────
// Both aggregators share one pop-up: same API shape at /api/admin/<provider>. The picker shows only
// when Shipway is set up; the last warehouse used is remembered per aggregator.

type Provider = "shipdaak" | "shipway";
const PROVIDER_NAME: Record<Provider, string> = { shipdaak: "Shipdaak", shipway: "Shipway" };
const PROVIDER_ENV: Record<Provider, string> = { shipdaak: "SHIPDAAK_EMAIL and SHIPDAAK_PASSWORD", shipway: "SHIPWAY_USERNAME and SHIPWAY_LICENSE_KEY" };
const PROVIDER_PREF_KEY = "axqen.ship.provider";
const WH_PREF_KEY = "axqen.shipdaak.warehouse";
const whKeyFor = (p: Provider) => (p === "shipdaak" ? WH_PREF_KEY : "axqen.shipway.warehouse");
type Warehouse = { id: number | string; name: string; city?: string; zip?: string };
type Courier = { id: number | string; name: string };

function useAggregator() {
  const [provider, setProviderState] = useState<Provider>("shipdaak");
  const [shipwayOn, setShipwayOn] = useState(false);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [warehouseId, setWarehouseId] = useState("");
  const [courierId, setCourierId] = useState("");

  // Is Shipway set up? Default to it, unless Shipdaak was picked last time.
  useEffect(() => {
    fetch("/api/admin/shipway").then(r => r.json()).then(d => {
      const on = !!d.configured;
      setShipwayOn(on);
      let saved = "";
      try { saved = localStorage.getItem(PROVIDER_PREF_KEY) ?? ""; } catch {}
      // Shipway is the default once it's set up; Shipdaak only if someone picked it last time.
      if (on && saved !== "shipdaak") setProviderState("shipway");
    }).catch(() => {}).finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    const name = PROVIDER_NAME[provider];
    setLoading(true); setError(""); setWarehouses([]); setCouriers([]); setCourierId("");
    fetch(`/api/admin/${provider}`).then(r => r.json()).then(d => {
      if (!d.configured) setError(`${name} isn't set up yet. Add ${PROVIDER_ENV[provider]} in Vercel.`);
      else if (d.error) setError(d.error);
      const whs: Warehouse[] = d.warehouses ?? [];
      setWarehouses(whs);
      setCouriers(d.couriers ?? []);
      let saved = "";
      try { saved = localStorage.getItem(whKeyFor(provider)) ?? ""; } catch {}
      const valid = whs.some(w => String(w.id) === saved);
      setWarehouseId(valid ? saved : whs[0] ? String(whs[0].id) : "");
    }).catch(() => setError(`Couldn't reach ${name}`)).finally(() => setLoading(false));
  }, [provider, ready]);

  const setProvider = (p: Provider) => { setProviderState(p); try { localStorage.setItem(PROVIDER_PREF_KEY, p); } catch {} };
  const rememberWarehouse = () => { try { localStorage.setItem(whKeyFor(provider), warehouseId); } catch {} };

  return { provider, setProvider, shipwayOn, name: PROVIDER_NAME[provider], api: `/api/admin/${provider}`,
    // Shipway is push-only: the order is sent without a courier, the team ships it from the Shipway panel,
    // and AXQEN pulls the AWB back automatically.
    pushing: provider === "shipway",
    loading: loading || !ready, error, setError, warehouses, couriers, warehouseId, setWarehouseId, courierId, setCourierId, rememberWarehouse };
}

function ProviderPicker({ agg, disabled }: { agg: ReturnType<typeof useAggregator>; disabled?: boolean }) {
  if (!agg.shipwayOn) return null;
  return (
    <div className="space-y-2">
      <ProviderTabs agg={agg} disabled={disabled} />
      {agg.provider === "shipway" && (
        <p className="px-3 py-2 rounded-lg bg-blue-50 border border-blue-100 text-[12.5px] text-blue-900">
          The order is sent to your Shipway panel without a courier. Ship it from Shipway; AXQEN picks up the AWB automatically (every hour).
        </p>
      )}
    </div>
  );
}

function ProviderTabs({ agg, disabled }: { agg: ReturnType<typeof useAggregator>; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Shipping aggregator" className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl">
      {(["shipdaak", "shipway"] as Provider[]).map(p => (
        <button key={p} type="button" role="radio" aria-checked={agg.provider === p} disabled={disabled} onClick={() => agg.setProvider(p)}
          className={`py-1.5 text-[13px] font-semibold rounded-lg transition-colors disabled:opacity-50 ${agg.provider === p ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>
          {PROVIDER_NAME[p]}
        </button>
      ))}
    </div>
  );
}

export function ShipdaakModal({ order, onClose, onShipped }: {
  order: ShipOrder;
  onClose: () => void;
  onShipped: () => Promise<void>;
}) {
  const agg = useAggregator();
  const { loading, error, setError, warehouses, couriers, warehouseId, setWarehouseId, courierId, setCourierId } = agg;
  const [weight, setWeight]   = useState("0.5");
  const [length, setLength]   = useState("23");
  const [breadth, setBreadth] = useState("13");
  const [height, setHeight]   = useState("4");
  const [shipping, setShipping] = useState(false);

  async function ship(e: React.FormEvent) {
    e.preventDefault();
    setShipping(true);
    setError("");
    agg.rememberWarehouse();
    const res = await fetch(agg.api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: agg.pushing ? "push" : "ship", orderId: order.id, warehouseId, courierId: courierId || undefined, weightKg: weight, length, breadth, height }),
    });
    const d = await res.json();
    setShipping(false);
    if (!res.ok) { setError(d.error || "Shipment failed"); return; }
    if (d.labelUrl) window.open(d.labelUrl, "_blank", "noopener");
    await onShipped();
  }

  const input = "w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400";

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-gray-900">Ship via {agg.name}</h2>
            <p className="text-xs text-gray-400 mt-0.5">Order #{order.externalOrderId} · {order.customerName ?? "—"} · ₹{order.totalAmount.toLocaleString("en-IN")}{order.paymentMode ? ` · ${order.paymentMode}` : ""}</p>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded-lg"><X className="w-5 h-5 text-gray-500" /></button>
        </div>

        {loading ? (
          <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-gray-300" /></div>
        ) : (
          <form onSubmit={ship} className="p-6 space-y-4">
            <ProviderPicker agg={agg} disabled={shipping} />
            {error && <div className="px-3 py-2.5 rounded-lg text-sm bg-red-50 text-red-600 border border-red-100">{error}</div>}

            {!agg.pushing && <>
            <div>
              <label htmlFor="sd-wh" className="block text-xs font-semibold text-gray-500 mb-1.5">Pickup warehouse</label>
              <select id="sd-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required className={input}>
                {warehouses.length === 0 && <option value="">No warehouses in {agg.name}</option>}
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}{w.city ? ` · ${w.city}` : ""}{w.zip ? ` ${w.zip}` : ""}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor="sd-courier" className="block text-xs font-semibold text-gray-500 mb-1.5">Courier</label>
              <select id="sd-courier" value={courierId} onChange={(e) => setCourierId(e.target.value)} className={input}>
                <option value="">{agg.provider === "shipway" ? "Auto (Shipway recommended courier)" : "Auto (Shipdaak autoship rules)"}</option>
                {couriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            </>}

            <div className="grid grid-cols-4 gap-2">
              {([["Weight (kg)", weight, setWeight, "0.1"], ["L (cm)", length, setLength, "1"], ["B (cm)", breadth, setBreadth, "1"], ["H (cm)", height, setHeight, "1"]] as const).map(([label, val, set, step]) => (
                <div key={label}>
                  <label className="block text-[11px] font-semibold text-gray-500 mb-1">{label}</label>
                  <input type="number" min={step} step={step} value={val} onChange={(e) => set(e.target.value)} className={input} />
                </div>
              ))}
            </div>

            <div className="flex gap-3 pt-1">
              <button type="button" onClick={onClose} className="flex-1 px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50">
                Cancel
              </button>
              <button type="submit" disabled={shipping || (!agg.pushing && !warehouseId)}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-xl disabled:opacity-50"
                style={{ background: "#155EEF" }}>
                {shipping ? <><Loader2 className="w-4 h-4 animate-spin" /> {agg.pushing ? "Sending…" : "Booking…"}</> : agg.pushing ? <><Truck className="w-4 h-4" /> Send to Shipway</> : <><Truck className="w-4 h-4" /> Ship &amp; print label</>}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ── Bulk ship via Shipdaak ───────────────────────────────────────────────────
// Books each selected order one by one through the same "ship" action as a single order (so every check
// applies), shows live progress, then offers one combined label PDF for everything booked.

export interface BulkShipOrder extends ShipOrder {
  status: string;
  customerAddress?: { phone?: string; address?: string; address1?: string; city?: string; state?: string; province?: string; pincode?: string; zip?: string } | null;
}

type RowResult = { state: "waiting" | "booking" | "done" | "failed" | "skipped"; note?: string; awb?: string };

/** Why an order can't be shipped, checked before booking (the server checks again). */
function skipReason(o: BulkShipOrder): string | null {
  if (o.awbNumber) return `Already has AWB ${o.awbNumber}`;
  if (["CANCELLED", "DELIVERED", "RTO", "HIDDEN", "SHIPPED", "IN_TRANSIT"].includes(o.status)) return `Order is ${o.status.toLowerCase().replace("_", " ")}`;
  if (!o.paymentMode || o.paymentMode === "UNKNOWN") return "Payment type (COD or prepaid) unknown";
  const a = o.customerAddress ?? {};
  const pin = String(a.pincode ?? a.zip ?? "").replace(/\D/g, "");
  if (!String(a.phone ?? "").replace(/\D/g, "") || !(a.address ?? a.address1) || !a.city || pin.length !== 6) return "Customer address, phone or pincode missing";
  return null;
}

export function BulkShipdaakModal({ orders, onClose, onDone }: {
  orders: BulkShipOrder[];
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const agg = useAggregator();
  const { loading, error, setError, warehouses, couriers, warehouseId, setWarehouseId, courierId, setCourierId } = agg;
  const [labelLinks, setLabelLinks] = useState<{ order: string; url: string | null }[] | null>(null);
  const [weight, setWeight]   = useState("0.5");
  const [length, setLength]   = useState("23");
  const [breadth, setBreadth] = useState("13");
  const [height, setHeight]   = useState("4");
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [labelBusy, setLabelBusy] = useState(false);
  const [results, setResults] = useState<Record<string, RowResult>>(() =>
    Object.fromEntries(orders.map(o => { const r = skipReason(o); return [o.id, r ? { state: "skipped", note: r } : { state: "waiting" }]; })),
  );

  const toShip = orders.filter(o => results[o.id]?.state === "waiting");
  const booked = orders.filter(o => results[o.id]?.state === "done");
  const failed = orders.filter(o => results[o.id]?.state === "failed");
  const skipped = orders.filter(o => results[o.id]?.state === "skipped");

  async function shipAll(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true); setError("");
    agg.rememberWarehouse();
    let stopped = false;
    for (const o of toShip) {
      setResults(r => ({ ...r, [o.id]: { state: "booking" } }));
      try {
        const res = await fetch(agg.api, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: agg.pushing ? "push" : "ship", orderId: o.id, warehouseId, courierId: courierId || undefined, weightKg: weight, length, breadth, height }),
        });
        const d = await res.json().catch(() => ({}));
        if (/LOW_BALANCE$/.test(String(d.code ?? ""))) {
          // No point booking the rest: put this one back to Ready and stop.
          setResults(r => ({ ...r, [o.id]: { state: "waiting" } }));
          setError(`${agg.name} wallet balance is too low, so shipping stopped. Recharge ${agg.name}, check its panel for the last order (it may be partly saved there), then click Ship again for the remaining orders.`);
          stopped = true;
          break;
        }
        setResults(r => ({ ...r, [o.id]: res.ok ? (d.sent ? { state: "done", note: "In Shipway panel, ship it there" } : { state: "done", awb: d.awb, note: d.courier }) : { state: "failed", note: d.error || "Shipment failed" } }));
      } catch {
        setResults(r => ({ ...r, [o.id]: { state: "failed", note: "Network error" } }));
      }
    }
    setRunning(false);
    if (!stopped) setFinished(true); // stopped on low balance: keep the Ship button for the remaining orders
    await onDone();
  }

  async function printLabels() {
    if (agg.provider === "shipway") {
      // Shipway gives one label per order: list the links instead of opening many tabs.
      const done = orders.filter(o => results[o.id]?.state === "done");
      if (!done.length) return;
      setLabelBusy(true); setError("");
      const res = await fetch(agg.api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "labels", orderIds: done.map(o => o.id) }) });
      const d = await res.json().catch(() => ({}));
      setLabelBusy(false);
      if (!res.ok) { setError(d.error || "Couldn't load the labels."); return; }
      const byId = new Map<string, string | null>((d.labels ?? []).map((l: { orderId: string; labelUrl: string | null }) => [l.orderId, l.labelUrl]));
      setLabelLinks(done.map(o => ({ order: o.externalOrderId.replace(/^#/, ""), url: byId.get(o.id) ?? null })));
      return;
    }
    const awbs = orders.map(o => results[o.id]).filter(r => r?.state === "done" && r.awb).map(r => r!.awb!);
    if (!awbs.length) return;
    setLabelBusy(true); setError("");
    const res = await fetch(agg.api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "labels", awbs }) });
    const d = await res.json().catch(() => ({}));
    setLabelBusy(false);
    if (!res.ok || !d.labelUrl) { setError(d.error || "Couldn't create the labels. Print them one by one from each order."); return; }
    window.open(d.labelUrl, "_blank", "noopener");
  }

  const input = "w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-gray-50";
  const tone: Record<RowResult["state"], string> = { waiting: "text-gray-400", booking: "text-blue-600", done: "text-emerald-700", failed: "text-red-600", skipped: "text-amber-700" };
  const label: Record<RowResult["state"], string> = { waiting: "Ready", booking: agg.pushing ? "Sending…" : "Booking…", done: agg.pushing ? "Sent" : "Shipped", failed: "Failed", skipped: "Skipped" };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-gray-900">Ship {orders.length} orders via {agg.name}</h2>
            <p className="text-xs text-gray-400 mt-0.5">{toShip.length} ready to book{skipped.length ? ` · ${skipped.length} skipped` : ""}{booked.length ? ` · ${booked.length} shipped` : ""}{failed.length ? ` · ${failed.length} failed` : ""}</p>
          </div>
          <button onClick={onClose} disabled={running} className="p-1 hover:bg-gray-100 rounded-lg disabled:opacity-40" aria-label="Close"><X className="w-5 h-5 text-gray-500" /></button>
        </div>

        {loading ? (
          <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-gray-300" /></div>
        ) : (
          <form onSubmit={shipAll} className="p-6 space-y-4 overflow-y-auto">
            <ProviderPicker agg={agg} disabled={running || finished} />
            {error && <div className="px-3 py-2.5 rounded-lg text-sm bg-red-50 text-red-600 border border-red-100">{error}</div>}

            {!agg.pushing && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bsd-wh" className="block text-xs font-semibold text-gray-500 mb-1.5">Pickup warehouse</label>
                <select id="bsd-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required disabled={running || finished} className={input}>
                  {warehouses.length === 0 && <option value="">No warehouses in {agg.name}</option>}
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}{w.city ? ` · ${w.city}` : ""}{w.zip ? ` ${w.zip}` : ""}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="bsd-courier" className="block text-xs font-semibold text-gray-500 mb-1.5">Courier</label>
                <select id="bsd-courier" value={courierId} onChange={(e) => setCourierId(e.target.value)} disabled={running || finished} className={input}>
                  <option value="">{agg.provider === "shipway" ? "Auto (Shipway recommended courier)" : "Auto (Shipdaak autoship rules)"}</option>
                  {couriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>}

            <div>
              <p className="text-xs font-semibold text-gray-500 mb-1.5">Package (used for every order)</p>
              <div className="grid grid-cols-4 gap-2">
                {([["bsd-w", "Weight (kg)", weight, setWeight, "0.1"], ["bsd-l", "L (cm)", length, setLength, "1"], ["bsd-b", "B (cm)", breadth, setBreadth, "1"], ["bsd-h", "H (cm)", height, setHeight, "1"]] as const).map(([id, lbl, val, set, step]) => (
                  <div key={id}>
                    <label htmlFor={id} className="block text-[11px] font-semibold text-gray-500 mb-1">{lbl}</label>
                    <input id={id} type="number" min={step} step={step} value={val} onChange={(e) => set(e.target.value)} disabled={running || finished} className={input} />
                  </div>
                ))}
              </div>
            </div>

            <ul className="border border-gray-100 rounded-xl divide-y divide-gray-100 max-h-[300px] overflow-y-auto">
              {orders.map(o => {
                const r = results[o.id];
                return (
                  <li key={o.id} className="flex items-center gap-3 px-3 py-2 text-[12.5px]">
                    <span className="font-semibold text-gray-800 w-[110px] truncate">#{o.externalOrderId.replace(/^#/, "")}</span>
                    <span className="flex-1 min-w-0 truncate text-gray-500">{o.customerName ?? "—"} · ₹{o.totalAmount.toLocaleString("en-IN")}{o.paymentMode ? ` · ${o.paymentMode}` : ""}</span>
                    <span className={`flex items-center gap-1 font-semibold ${tone[r.state]}`}>
                      {r.state === "booking" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {label[r.state]}
                    </span>
                    <span className="w-[190px] truncate text-right text-[11.5px] text-gray-500" title={r.note ?? r.awb}>{r.state === "done" ? [r.note, r.awb].filter(Boolean).join(" · ") : r.note ?? ""}</span>
                  </li>
                );
              })}
            </ul>

            {labelLinks && (
              <div className="border border-gray-100 rounded-xl p-3">
                <p className="text-xs font-semibold text-gray-500 mb-2">Shipway labels</p>
                <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[12.5px]">
                  {labelLinks.map(l => (
                    <li key={l.order}>
                      {l.url
                        ? <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 font-semibold hover:underline">#{l.order} label</a>
                        : <span className="text-gray-400">#{l.order}: get it in Shipway</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-3 pt-1">
              {!finished ? (
                <>
                  <button type="button" onClick={onClose} disabled={running} className="flex-1 px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50 disabled:opacity-40">Cancel</button>
                  <button type="submit" disabled={running || (!agg.pushing && !warehouseId) || toShip.length === 0}
                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-xl disabled:opacity-50" style={{ background: "#155EEF" }}>
                    {running ? <><Loader2 className="w-4 h-4 animate-spin" /> Booking {booked.length + failed.length + 1} of {orders.length - skipped.length}…</> : <><Truck className="w-4 h-4" /> {agg.pushing ? "Send" : "Ship"} {toShip.length} order{toShip.length === 1 ? "" : "s"}{agg.pushing ? " to Shipway" : ""}</>}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={onClose} className="flex-1 px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50">Close</button>
                  {!agg.pushing && <button type="button" onClick={printLabels} disabled={labelBusy || booked.length === 0}
                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-xl disabled:opacity-50" style={{ background: "#155EEF" }}>
                    {labelBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Print {booked.length} label{booked.length === 1 ? "" : "s"}
                  </button>}
                </>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
