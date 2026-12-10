"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Loader2, Printer, Check } from "lucide-react";
import { ErrorNote, EscalateButton, Loading, PageHead, Pill, dtm, inr } from "@/components/ops/ui";

interface Row {
  id: string; externalOrderId: string; awbNumber: string; courier: string | null; status: string; paymentMode: string; totalAmount: number;
  customerName: string | null; city: string | null; pincode: string | null; seller: string; items: { name: string; quantity: number }[]; updatedAt: string;
  labelSharedAt: string | null; dispatchConfirmedAt: string | null; aggregatorUpdatedAt: string | null;
}
type Step = "LABEL_SHARED" | "DISPATCH_CONFIRMED" | "AGGREGATOR_UPDATED";
const TABS = [
  { key: "label",  label: "Label not shared",         test: (r: Row) => !r.labelSharedAt },
  { key: "disp",   label: "Awaiting physical dispatch", test: (r: Row) => !!r.labelSharedAt && !r.dispatchConfirmedAt },
  { key: "agg",    label: "Aggregator not updated",   test: (r: Row) => !!r.dispatchConfirmedAt && !r.aggregatorUpdatedAt },
  { key: "done",   label: "Done",                     test: (r: Row) => !!r.aggregatorUpdatedAt },
  { key: "all",    label: "All",                      test: () => true },
] as const;

// SOP §4: share labels with the founder → confirm the parcel physically left → update the aggregator.
export default function DispatchBoard() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<typeof TABS[number]["key"]>("label");
  const [days, setDays] = useState(7);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<Step | null>(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(() => {
    setRows(null);
    fetch(`/api/ops/dispatch?days=${days}`).then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setRows(d.orders); }).catch(e => setErr(e.message || "Couldn't load"));
  }, [days]);
  useEffect(load, [load]);

  const t = TABS.find(x => x.key === tab)!;
  const shown = useMemo(() => (rows ?? []).filter(t.test), [rows, t]);
  const counts = useMemo(() => Object.fromEntries(TABS.map(x => [x.key, (rows ?? []).filter(x.test).length])), [rows]);
  const picked = shown.filter(r => sel.has(r.id));

  async function mark(step: Step) {
    if (picked.length === 0) return;
    setBusy(step); setErr(""); setMsg("");
    const r = await fetch("/api/ops/dispatch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, orderIds: picked.map(p => p.id) }) });
    const d = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) { setErr(d.error ?? "Couldn't update"); return; }
    setMsg(`Updated ${d.updated} order(s)${d.skipped ? `, ${d.skipped} already marked` : ""}.`);
    setSel(new Set());
    load();
  }

  function copyList() {
    const text = picked.map(r => `${r.seller} | #${r.externalOrderId} | AWB ${r.awbNumber} | ${r.courier ?? ""} | ${r.paymentMode} ${inr(r.totalAmount)} | ${r.items.map(i => `${i.name} x${i.quantity}`).join(", ")}`).join("\n");
    navigator.clipboard.writeText(`Dispatch list (${picked.length})\n${text}`).then(() => setMsg("Copied. Paste it to the founder with the labels."));
  }

  return (
    <div className="p-4 md:p-8">
      <PageHead title="Dispatch"
        sub="Orders with an AWB. Never tell a seller an order has shipped until physical dispatch is confirmed here. These marks don't change order status."
        right={<>
          <label htmlFor="dispatch-days" className="text-[12.5px] text-[#6B7280]">Last</label>
          <select id="dispatch-days" value={days} onChange={e => setDays(Number(e.target.value))} className="rounded-lg border border-[#E8EDF6] bg-white px-2 py-1.5 text-[12.5px]">
            {[3, 7, 14, 30].map(d => <option key={d} value={d}>{d} days</option>)}
          </select>
          <EscalateButton kind="DISPATCH" />
        </>} />
      {err && <div className="mb-3"><ErrorNote msg={err} /></div>}
      {msg && <div className="mb-3 rounded-xl border border-[#C7EBCB] bg-[#F0FBF2] px-4 py-2.5 text-[13px] text-[#14532D]">{msg}</div>}

      <div className="flex flex-wrap gap-2 mb-3 print:hidden">
        {TABS.map(x => (
          <button key={x.key} onClick={() => { setTab(x.key); setSel(new Set()); }}
            className={`px-3 py-1.5 rounded-lg text-[12.5px] font-semibold ${tab === x.key ? "bg-[#1D5CFF] text-white" : "bg-white border border-[#E8EDF6] text-[#4B5563]"}`}>
            {x.label} <span className="opacity-70 tabular-nums">{counts[x.key] ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3 print:hidden">
        <span className="text-[12.5px] text-[#6B7280]">{picked.length} selected</span>
        <button disabled={!picked.length} onClick={copyList} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8EDF6] bg-white text-[12.5px] font-semibold text-[#4B5563] disabled:opacity-40"><Copy className="w-3.5 h-3.5" /> Copy list</button>
        <button disabled={!shown.length} onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8EDF6] bg-white text-[12.5px] font-semibold text-[#4B5563] disabled:opacity-40"><Printer className="w-3.5 h-3.5" /> Print</button>
        {([["LABEL_SHARED", "Mark labels shared"], ["DISPATCH_CONFIRMED", "Confirm physical dispatch"], ["AGGREGATOR_UPDATED", "Mark aggregator updated"]] as const).map(([s, l]) => (
          <button key={s} disabled={!picked.length || !!busy} onClick={() => mark(s)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D5CFF] text-white text-[12.5px] font-semibold disabled:opacity-40">
            {busy === s ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} {l}
          </button>
        ))}
      </div>

      {!rows && !err && <Loading />}
      {rows && (
        <div className="rounded-2xl border border-[#E8EDF6] bg-white overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-[#6B7280] border-b border-[#F1F4FA]">
                <th className="px-3 py-2.5 print:hidden">
                  <input type="checkbox" id="dispatch-all" aria-label="Select all" checked={shown.length > 0 && picked.length === shown.length}
                    onChange={e => setSel(e.target.checked ? new Set(shown.map(r => r.id)) : new Set())} className="w-4 h-4 accent-[#1D5CFF]" />
                </th>
                <th className="px-3 py-2.5">Order</th><th className="px-3 py-2.5">Seller</th><th className="px-3 py-2.5">AWB / courier</th>
                <th className="px-3 py-2.5">Items</th><th className="px-3 py-2.5">Customer</th><th className="px-3 py-2.5 text-right">Amount</th>
                <th className="px-3 py-2.5">Progress</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-[#6B7280]">Nothing here.</td></tr>}
              {shown.map(r => (
                <tr key={r.id} className="border-b border-[#F5F7FC] align-top">
                  <td className="px-3 py-2 print:hidden">
                    <input type="checkbox" id={`d-${r.id}`} aria-label={`Select ${r.externalOrderId}`} checked={sel.has(r.id)}
                      onChange={e => setSel(s => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} className="w-4 h-4 accent-[#1D5CFF]" />
                  </td>
                  <td className="px-3 py-2 font-semibold text-[#0C1220] whitespace-nowrap">#{r.externalOrderId}<div className="text-[11px] font-normal text-[#6B7280]">{r.status.replace(/_/g, " ")}</div></td>
                  <td className="px-3 py-2">{r.seller}</td>
                  <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap">{r.awbNumber}<div className="font-sans text-[11px] text-[#6B7280]">{r.courier ?? "—"}</div></td>
                  <td className="px-3 py-2 max-w-[240px]">{r.items.map(i => `${i.name} ×${i.quantity}`).join(", ")}</td>
                  <td className="px-3 py-2">{r.customerName ?? "—"}<div className="text-[11px] text-[#6B7280]">{[r.city, r.pincode].filter(Boolean).join(" ")}</div></td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{inr(r.totalAmount)}<div className="text-[11px] text-[#6B7280]">{r.paymentMode}</div></td>
                  <td className="px-3 py-2 space-y-1 min-w-[170px]">
                    <Step on={r.labelSharedAt} label="Label shared" />
                    <Step on={r.dispatchConfirmedAt} label="Dispatched" />
                    <Step on={r.aggregatorUpdatedAt} label="Aggregator" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Step({ on, label }: { on: string | null; label: string }) {
  return <div className="flex items-center gap-1.5"><Pill tone={on ? "good" : "mute"}>{on ? "✓" : "·"} {label}</Pill>{on && <span className="text-[10.5px] text-[#6B7280]">{dtm(on)}</span>}</div>;
}
