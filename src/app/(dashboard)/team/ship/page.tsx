"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Search, Truck, Pencil, PackageCheck } from "lucide-react";
import { BulkShipdaakModal, ShipdaakModal } from "@/components/admin/order-ship-modals";
import { EditAddressModal } from "@/components/admin/edit-address-modal";

type Addr = { phone?: string; address?: string; address1?: string; city?: string; state?: string; province?: string; pincode?: string; zip?: string } | null;
interface Row {
  id: string; externalOrderId: string; status: string; paymentMode: string; totalAmount: number; awbNumber: string | null;
  customerName: string | null; customerAddress: Addr; createdAt: string; seller: string; items: { name: string; quantity: number }[];
  sentToShipwayAt?: string | null;
}
interface Seller { id: string; name: string | null; brandName: string | null; email?: string }

const fmt = (s: string) => new Date(s).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// Order team: confirmed orders waiting for an AWB. Ship one, or select several and ship in bulk.
export default function ReadyToShipPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [sellerId, setSellerId] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [shipOne, setShipOne] = useState<Row | null>(null);
  const [shipMany, setShipMany] = useState<Row[] | null>(null);
  const [editAddr, setEditAddr] = useState<Row | null>(null);

  const load = useCallback(async () => {
    const p = new URLSearchParams({ ...(search ? { search } : {}), ...(sellerId ? { sellerId } : {}) });
    const d = await fetch(`/api/team/ready-to-ship?${p}`).then(r => r.json()).catch(() => ({ orders: [] }));
    setRows(d.orders ?? []);
    setSelected(new Set());
  }, [search, sellerId]);

  useEffect(() => { setRows(null); load(); }, [load]);
  useEffect(() => { fetch("/api/admin/sellers").then(r => r.json()).then(d => setSellers(d.sellers ?? [])).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => setSearch(q.trim()), 300); return () => clearTimeout(t); }, [q]);

  const all = rows ?? [];
  const shippable = all.filter(r => !r.sentToShipwayAt);
  const allSelected = shippable.length > 0 && selected.size === shippable.length;
  const toggle = (id: string) => setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const totals = useMemo(() => ({ cod: all.filter(r => r.paymentMode === "COD").length, prepaid: all.filter(r => r.paymentMode === "PREPAID").length }), [all]);

  return (
    <div className="px-4 py-5 md:p-8 space-y-5">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-[22px] font-black text-[#0C1220]">Ready to ship</h1>
          <p className="text-[12.5px] text-[#6B7280] mt-1">Confirmed orders without an AWB, oldest first. Ship one, or select several and ship together.</p>
        </div>
        {rows && <p className="text-[12.5px] text-[#4B5563]"><b>{all.length}</b> waiting · {totals.cod} COD · {totals.prepaid} prepaid</p>}
      </div>

      <div className="bg-white rounded-xl border border-[#E8EDF6] overflow-hidden">
        <div className="flex items-center gap-2 flex-wrap px-4 py-3 bg-[#FAFBFF] border-b border-[#F3F4F6]">
          <div className="relative w-full sm:w-[260px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#9CA3AF]" />
            <label htmlFor="rts-search" className="sr-only">Search orders</label>
            <input id="rts-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Order number or customer" className="pl-8 pr-3 py-1.5 text-[13px] rounded-lg border border-[#E8EDF6] bg-white outline-none focus:border-[#1D5CFF] w-full" />
          </div>
          <label htmlFor="rts-seller" className="sr-only">Seller</label>
          <select id="rts-seller" value={sellerId} onChange={e => setSellerId(e.target.value)} className="px-2.5 py-1.5 text-[13px] rounded-lg border border-[#E8EDF6] bg-white outline-none focus:border-[#1D5CFF]">
            <option value="">All sellers</option>
            {sellers.map(s => <option key={s.id} value={s.id}>{s.brandName || s.name || s.email}</option>)}
          </select>
          {selected.size > 0 && (
            <button onClick={() => setShipMany(all.filter(r => selected.has(r.id)))} className="sm:ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-bold text-white bg-[#155EEF]">
              <Truck className="w-3.5 h-3.5" /> Ship selected ({selected.size})
            </button>
          )}
        </div>

        {!rows ? (
          <div className="py-16 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#9CA3AF]" /></div>
        ) : all.length === 0 ? (
          <div className="py-16 flex flex-col items-center gap-2 text-[13px] text-[#9CA3AF]"><PackageCheck className="w-8 h-8 text-[#A7F3D0]" /> Nothing waiting. Every confirmed order has an AWB.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-[#9CA3AF] bg-[#FAFBFF]">
                  <th className="pl-4 pr-2 py-2.5"><input type="checkbox" aria-label="Select all" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(shippable.map(r => r.id)))} className="accent-[#1D5CFF]" /></th>
                  <th className="px-3 py-2.5">Order</th>
                  <th className="px-3 py-2.5">Seller</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Products</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {all.map(r => {
                  const a = r.customerAddress ?? {};
                  return (
                    <tr key={r.id} className={selected.has(r.id) ? "bg-[#F5F7FF]" : "hover:bg-[#FAFBFF]"}>
                      <td className="pl-4 pr-2 py-2.5"><input type="checkbox" aria-label={`Select ${r.externalOrderId}`} checked={selected.has(r.id)} disabled={!!r.sentToShipwayAt} onChange={() => toggle(r.id)} className="accent-[#1D5CFF] disabled:opacity-30" /></td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="block font-semibold text-[#0C1220]">#{r.externalOrderId.replace(/^#/, "")}</span>
                        <span className="block text-[11px] text-[#9CA3AF]">{fmt(r.createdAt)}</span>
                      </td>
                      <td className="px-3 py-2.5 text-[#374151] whitespace-nowrap">{r.seller}</td>
                      <td className="px-3 py-2.5">
                        <span className="flex items-center gap-1">
                          <span className="text-[#0C1220] truncate max-w-[150px]">{r.customerName || "—"}</span>
                          <button onClick={() => setEditAddr(r)} aria-label={`Change address for ${r.externalOrderId}`} title="Change delivery address" className="p-0.5 rounded text-[#9CA3AF] hover:text-[#1D5CFF]"><Pencil className="w-3 h-3" /></button>
                        </span>
                        <span className="block text-[11px] text-[#9CA3AF] truncate max-w-[180px]">{[a.city, a.pincode ?? a.zip].filter(Boolean).join(" · ")}</span>
                      </td>
                      <td className="px-3 py-2.5 text-[#4B5563] max-w-[200px]"><span className="block truncate">{r.items.map(i => `${i.name} ×${i.quantity}`).join(", ") || "—"}</span></td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <span className="block font-semibold tabular-nums text-[#0C1220]">₹{r.totalAmount.toLocaleString("en-IN")}</span>
                        <span className={`text-[10.5px] font-bold ${r.paymentMode === "COD" ? "text-[#B45309]" : "text-[#047857]"}`}>{r.paymentMode === "COD" ? "COD" : r.paymentMode === "PREPAID" ? "Prepaid" : "Payment unknown"}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {r.sentToShipwayAt
                          ? <span title="Ship it from the Shipway panel. The AWB comes back here automatically." className="inline-flex items-center px-2.5 py-1.5 rounded-lg text-[12px] font-semibold bg-[#FFF4E0] text-[#9A5B00] whitespace-nowrap">In Shipway · ship there</span>
                          : <button onClick={() => setShipOne(r)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-semibold bg-[#EEF3FF] text-[#1D5CFF]"><Truck className="w-3.5 h-3.5" /> Ship</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {shipOne && <ShipdaakModal order={shipOne} onClose={() => setShipOne(null)} onShipped={async () => { setShipOne(null); await load(); }} />}
      {shipMany && <BulkShipdaakModal orders={shipMany} onClose={() => setShipMany(null)} onDone={load} />}
      {editAddr && <EditAddressModal order={editAddr} onClose={() => setEditAddr(null)} onSaved={async () => { setEditAddr(null); await load(); }} />}
    </div>
  );
}
