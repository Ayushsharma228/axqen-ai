"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, Search, Minus } from "lucide-react";
import { ErrorNote, EscalateButton, Loading, PageHead, Pill, dt } from "@/components/ops/ui";

type StepKey = "bankVerified" | "shopifyAccess" | "facebookAccess" | "meetScheduled" | "meetDone" | "websiteDone" | "domainAttached" | "adsStarted";
interface Manual { steps: Partial<Record<StepKey, { done: boolean; at: string; by: string }>>; meetDate?: string | null; note?: { text: string; at: string; by: string } | null }
interface Row {
  id: string; seller: string; email: string; phone: string | null; plan: string | null; tier: string | null; joinedAt: string;
  auto: { agreement: boolean; kyc: boolean; kycStatus: string; bankAdded: boolean; shopifyConnected: boolean; storeUrl: string | null; metaConnected: boolean; salesStarted: boolean; firstOrderAt: string | null; orders: number };
  manual: Manual;
}

// SOP order. "auto" columns come from the platform; the rest are ticked here.
const COLS: { key: string; label: string; auto?: (r: Row) => boolean }[] = [
  { key: "kyc",            label: "KYC",            auto: r => r.auto.kyc },
  { key: "bankAdded",      label: "Bank added",     auto: r => r.auto.bankAdded },
  { key: "bankVerified",   label: "Bank verified" },
  { key: "shopifyConn",    label: "Shopify connected", auto: r => r.auto.shopifyConnected },
  { key: "shopifyAccess",  label: "Shopify access" },
  { key: "metaConn",       label: "Meta connected", auto: r => r.auto.metaConnected },
  { key: "facebookAccess", label: "Facebook access" },
  { key: "meetScheduled",  label: "Meet scheduled" },
  { key: "meetDone",       label: "Meet done" },
  { key: "websiteDone",    label: "Website" },
  { key: "domainAttached", label: "Domain" },
  { key: "adsStarted",     label: "Ads started" },
  { key: "sales",          label: "Sales started",  auto: r => r.auto.salesStarted },
];

const isDone = (r: Row, c: typeof COLS[number]) => c.auto ? c.auto(r) : !!r.manual.steps?.[c.key as StepKey]?.done;
const progress = (r: Row) => COLS.filter(c => isDone(r, c)).length;
const DAY = 86400000;

export default function OnboardingTracker() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [view, setView] = useState<"progress" | "stuck" | "live" | "all">("progress");
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/ops/onboarding").then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setRows(d.sellers); }).catch(e => setErr(e.message || "Couldn't load"));
  }, []);
  useEffect(load, [load]);

  async function patch(id: string, body: Record<string, unknown>) {
    setSaving(id + JSON.stringify(body));
    const r = await fetch("/api/ops/onboarding", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sellerId: id, ...body }) });
    const d = await r.json().catch(() => ({}));
    setSaving(null);
    if (!r.ok) { setErr(d.error ?? "Couldn't save"); return; }
    setRows(rs => rs?.map(x => x.id === id ? { ...x, manual: d.manual } : x) ?? rs);
  }

  const shown = useMemo(() => {
    if (!rows) return [];
    const s = q.trim().toLowerCase();
    return rows.filter(r => {
      if (s && !`${r.seller} ${r.email} ${r.phone ?? ""}`.toLowerCase().includes(s)) return false;
      const done = progress(r) === COLS.length;
      const stuck = !r.auto.salesStarted && Date.now() - Date.parse(r.joinedAt) > 7 * DAY;
      if (view === "progress") return !done;
      if (view === "stuck") return stuck;
      if (view === "live") return r.auto.salesStarted;
      return true;
    });
  }, [rows, q, view]);

  return (
    <div className="p-4 md:p-8">
      <PageHead title="Onboarding tracker" sub="KYC, bank, Shopify, Meta and first sale update on their own. Tick the rest as you finish them; each tick records who and when." />
      {err && <div className="mb-4"><ErrorNote msg={err} /></div>}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
          <input id="ob-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search seller, email, phone"
            className="pl-9 pr-3 py-2 rounded-lg border border-[#E8EDF6] bg-white text-[13px] w-64" />
        </div>
        {([["progress", "In progress"], ["stuck", "Stuck 7+ days, no sales"], ["live", "Selling"], ["all", "All"]] as const).map(([v, l]) => (
          <button key={v} onClick={() => setView(v)}
            className={`px-3 py-1.5 rounded-lg text-[12.5px] font-semibold ${view === v ? "bg-[#1D5CFF] text-white" : "bg-white border border-[#E8EDF6] text-[#4B5563]"}`}>{l}</button>
        ))}
      </div>

      {!rows && !err && <Loading />}
      {rows && (
        <div className="rounded-2xl border border-[#E8EDF6] bg-white overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-[#6B7280] border-b border-[#F1F4FA]">
                <th className="px-3 py-2.5 font-semibold min-w-[200px]">Seller</th>
                {COLS.map(c => <th key={c.key} className="px-1.5 py-2.5 font-semibold text-center whitespace-nowrap">{c.label}{c.auto ? "" : " ✎"}</th>)}
                <th className="px-3 py-2.5 font-semibold text-right">Done</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={COLS.length + 2} className="px-4 py-10 text-center text-[#6B7280]">No sellers in this view.</td></tr>}
              {shown.map(r => {
                const p = progress(r);
                const isOpen = open === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr className="border-b border-[#F5F7FC] hover:bg-[#FAFBFE]">
                      <td className="px-3 py-2">
                        <button onClick={() => setOpen(isOpen ? null : r.id)} className="flex items-start gap-1.5 text-left">
                          {isOpen ? <ChevronDown className="w-4 h-4 mt-0.5 text-[#6B7280]" /> : <ChevronRight className="w-4 h-4 mt-0.5 text-[#6B7280]" />}
                          <span>
                            <span className="font-semibold text-[#0C1220] block">{r.seller}</span>
                            <span className="text-[11.5px] text-[#6B7280]">{r.plan ? `${r.plan}${r.tier ? ` · ${r.tier}` : ""}` : "No plan"} · joined {dt(r.joinedAt)}</span>
                          </span>
                        </button>
                      </td>
                      {COLS.map(c => {
                        const done = isDone(r, c);
                        if (c.auto) return (
                          <td key={c.key} className="px-1.5 py-2 text-center">
                            {done ? <Check className="w-4 h-4 mx-auto text-[#16A34A]" aria-label="Done" /> : <Minus className="w-4 h-4 mx-auto text-[#D1D5DB]" aria-label="Not yet" />}
                          </td>
                        );
                        const busy = saving?.startsWith(r.id) ?? false;
                        return (
                          <td key={c.key} className="px-1.5 py-2 text-center">
                            <input type="checkbox" id={`ob-${r.id}-${c.key}`} checked={done} disabled={busy}
                              title={done ? `${r.manual.steps?.[c.key as StepKey]?.by ?? ""} · ${dt(r.manual.steps?.[c.key as StepKey]?.at)}` : c.label}
                              onChange={e => patch(r.id, { step: c.key, done: e.target.checked })}
                              className="w-4 h-4 accent-[#1D5CFF] cursor-pointer" />
                          </td>
                        );
                      })}
                      <td className="px-3 py-2 text-right">
                        <Pill tone={p === COLS.length ? "good" : p >= COLS.length / 2 ? "info" : "warn"}>{p}/{COLS.length}</Pill>
                      </td>
                    </tr>
                    {isOpen && <DetailRow r={r} cols={COLS.length + 2} onSave={b => patch(r.id, b)} />}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DetailRow({ r, cols, onSave }: { r: Row; cols: number; onSave: (b: Record<string, unknown>) => void }) {
  const [meet, setMeet] = useState(r.manual.meetDate?.slice(0, 16) ?? "");
  const [note, setNote] = useState(r.manual.note?.text ?? "");
  return (
    <tr className="bg-[#FAFBFE] border-b border-[#F1F4FA]">
      <td colSpan={cols} className="px-4 py-4">
        <div className="grid gap-4 md:grid-cols-3 text-[12.5px]">
          <div className="space-y-1 text-[#4B5563]">
            <p><b className="text-[#0C1220]">Email:</b> {r.email}</p>
            <p><b className="text-[#0C1220]">Phone:</b> {r.phone ?? "—"}</p>
            <p><b className="text-[#0C1220]">KYC:</b> {r.auto.kycStatus === "DIGILOCKER" ? "Verified via DigiLocker" : r.auto.kycStatus.replace(/_/g, " ").toLowerCase()}</p>
            <p><b className="text-[#0C1220]">Store:</b> {r.auto.storeUrl ?? "Not connected"}</p>
            <p><b className="text-[#0C1220]">Orders:</b> {r.auto.orders}{r.auto.firstOrderAt ? ` · first on ${dt(r.auto.firstOrderAt)}` : ""}</p>
            <p><b className="text-[#0C1220]">Agreement:</b> {r.auto.agreement ? "Accepted" : "Not accepted"}</p>
          </div>
          <div>
            <label htmlFor={`meet-${r.id}`} className="block font-semibold text-[#4B5563] mb-1">Google Meet date &amp; time</label>
            <div className="flex gap-2">
              <input id={`meet-${r.id}`} type="datetime-local" value={meet} onChange={e => setMeet(e.target.value)} className="rounded-lg border border-[#E8EDF6] px-2 py-1.5 bg-white" />
              <button onClick={() => onSave({ meetDate: meet || null, ...(meet ? { step: "meetScheduled", done: true } : {}) })} className="px-3 py-1.5 rounded-lg bg-[#1D5CFF] text-white font-semibold">Save</button>
            </div>
            <p className="mt-3 text-[11.5px] text-[#6B7280]">Ticked steps:</p>
            <ul className="mt-1 space-y-0.5 text-[11.5px] text-[#4B5563]">
              {Object.entries(r.manual.steps ?? {}).map(([k, v]) => v && <li key={k}>{k.replace(/([A-Z])/g, " $1").toLowerCase()}: {v.by}, {dt(v.at)}</li>)}
              {Object.keys(r.manual.steps ?? {}).length === 0 && <li>None yet</li>}
            </ul>
          </div>
          <div>
            <label htmlFor={`note-${r.id}`} className="block font-semibold text-[#4B5563] mb-1">Post-launch notes / blockers</label>
            <textarea id={`note-${r.id}`} rows={3} value={note} onChange={e => setNote(e.target.value)} className="w-full rounded-lg border border-[#E8EDF6] px-2 py-1.5 bg-white" />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#6B7280]">{r.manual.note ? `${r.manual.note.by}, ${dt(r.manual.note.at)}` : ""}</span>
              <div className="flex gap-2">
                <EscalateButton small seller={r.seller} sellerId={r.id} kind="PLAN" label="Escalate" />
                <button onClick={() => onSave({ note })} className="px-3 py-1.5 rounded-lg bg-[#1D5CFF] text-white font-semibold">Save note</button>
              </div>
            </div>
          </div>
        </div>
      </td>
    </tr>
  );
}
