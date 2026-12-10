"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2, Send, Save } from "lucide-react";
import { ErrorNote, Loading, PageHead, Pill, inr } from "@/components/ops/ui";

interface Auto {
  support: { opened: number; resolved: number; openNow: number; urgentOpen: number };
  onboarding: { signups: number; kycVerified: number; storesConnected: number };
  confirmation: { ordersIn: number; codIn: number; calls: number; confirmed: number; cancelled: number; unreachable: number; callBack: number; languageBarrier: number; finalPlaced: number; finalCancelled: number; awaitingNow: number };
  shipping: { awbBooked: number; awaitingAwb: number; labelsShared: number; dispatchConfirmed: number; aggregatorUpdated: number };
  remittance: { created: number; createdAmount: number; settled: number; settledAmount: number };
  payments: { received: number; amount: number };
}
interface Issue { seller: string; issue: string; status: string; owner: string }
interface Manual { complaints: string; onboardingPending: string; issues: Issue[]; founder: string; notes: string; submittedAt?: string; submittedBy?: string }

const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#E8EDF6] bg-white p-4">
      <h2 className="text-[13.5px] font-bold text-[#0C1220] mb-3"><span className="text-[#1D5CFF] mr-1.5">{id}.</span>{title}</h2>
      {children}
    </section>
  );
}
function Nums({ items }: { items: [string, number | string][] }) {
  return (
    <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {items.map(([l, v]) => <div key={l}><dd className="text-[18px] font-bold tabular-nums text-[#0C1220] leading-none">{v}</dd><dt className="text-[11.5px] text-[#6B7280] mt-1">{l}</dt></div>)}
    </dl>
  );
}
function Area({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="mt-3">
      <label htmlFor={id} className="block text-[12px] font-semibold text-[#4B5563] mb-1">{label}</label>
      <textarea id={id} rows={3} value={value} onChange={e => onChange(e.target.value)} className="w-full rounded-lg border border-[#E8EDF6] px-3 py-2 text-[13px]" />
    </div>
  );
}

// SOP §8: daily operations report. Counts fill in from the platform; the team adds what only they know.
export default function OpsReport() {
  const [day, setDay] = useState(istToday());
  const [auto, setAuto] = useState<Auto | null>(null);
  const [m, setM] = useState<Manual | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<"save" | "submit" | null>(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(() => {
    setAuto(null); setM(null); setErr(""); setMsg("");
    fetch(`/api/ops/report?date=${day}`).then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setAuto(d.auto); setM(d.manual); }).catch(e => setErr(e.message || "Couldn't load"));
  }, [day]);
  useEffect(load, [load]);

  async function save(submit: boolean) {
    if (!m) return;
    setBusy(submit ? "submit" : "save"); setErr(""); setMsg("");
    const r = await fetch("/api/ops/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: day, manual: m, submit }) });
    const d = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) { setErr(d.error ?? "Couldn't save"); return; }
    setAuto(d.auto); setM(d.manual);
    setMsg(submit ? "Report submitted to the founder." : "Draft saved.");
  }

  const set = <K extends keyof Manual>(k: K, v: Manual[K]) => setM(x => x ? { ...x, [k]: v } : x);
  const setIssue = (i: number, k: keyof Issue, v: string) => setM(x => x ? { ...x, issues: x.issues.map((it, j) => j === i ? { ...it, [k]: v } : it) } : x);

  return (
    <div className="p-4 md:p-8 max-w-5xl">
      <PageHead title="Daily operations report"
        sub="Numbers come from the platform for the selected day (IST). Add complaints, pending work and anything that needs the founder, then submit."
        right={<>
          <label htmlFor="report-day" className="sr-only">Day</label>
          <input id="report-day" type="date" value={day} max={istToday()} onChange={e => e.target.value && setDay(e.target.value)} className="rounded-lg border border-[#E8EDF6] bg-white px-2 py-1.5 text-[12.5px]" />
          {m?.submittedAt && <Pill tone="good">Submitted by {m.submittedBy}</Pill>}
        </>} />
      {err && <div className="mb-3"><ErrorNote msg={err} /></div>}
      {msg && <div className="mb-3 rounded-xl border border-[#C7EBCB] bg-[#F0FBF2] px-4 py-2.5 text-[13px] text-[#14532D]">{msg}</div>}
      {(!auto || !m) && !err && <Loading />}
      {auto && m && (
        <div className="space-y-4">
          <Section id="A" title="Customer support">
            <Nums items={[["Tickets opened", auto.support.opened], ["Resolved / closed", auto.support.resolved], ["Open now", auto.support.openNow], ["High / urgent open", auto.support.urgentOpen]]} />
            <Area id="r-complaints" label="Important complaints and escalations" value={m.complaints} onChange={v => set("complaints", v)} />
          </Section>
          <Section id="B" title="Seller onboarding">
            <Nums items={[["New signups", auto.onboarding.signups], ["KYC verified", auto.onboarding.kycVerified], ["Stores connected", auto.onboarding.storesConnected]]} />
            <Area id="r-onb" label="Pending onboarding tasks (seller: what's left)" value={m.onboardingPending} onChange={v => set("onboardingPending", v)} />
          </Section>
          <Section id="C" title="Order confirmation">
            <Nums items={[
              ["Orders received", auto.confirmation.ordersIn], ["COD orders", auto.confirmation.codIn], ["Calls logged", auto.confirmation.calls], ["Confirmed on call", auto.confirmation.confirmed],
              ["Cancelled on call", auto.confirmation.cancelled], ["Unreachable", auto.confirmation.unreachable], ["Call back / pending", auto.confirmation.callBack], ["Language barrier", auto.confirmation.languageBarrier],
              ["Final: placed", auto.confirmation.finalPlaced], ["Final: cancelled", auto.confirmation.finalCancelled], ["Still to confirm", auto.confirmation.awaitingNow],
            ]} />
          </Section>
          <Section id="D" title="Shipping & dispatch">
            <Nums items={[["AWBs booked", auto.shipping.awbBooked], ["Confirmed, no AWB", auto.shipping.awaitingAwb], ["Labels shared", auto.shipping.labelsShared], ["Dispatch confirmed", auto.shipping.dispatchConfirmed], ["Aggregator updated", auto.shipping.aggregatorUpdated]]} />
          </Section>
          <Section id="E" title="Remittance & wallet">
            <Nums items={[["Remittances created", auto.remittance.created], ["Amount created", inr(auto.remittance.createdAmount)], ["Settled to bank", auto.remittance.settled], ["Amount settled", inr(auto.remittance.settledAmount)]]} />
          </Section>
          <Section id="F" title="Plan payments">
            <Nums items={[["Payments recorded", auto.payments.received], ["Amount received", inr(auto.payments.amount)]]} />
          </Section>
          <Section id="G" title="Pending issues">
            <div className="space-y-2">
              {m.issues.length === 0 && <p className="text-[12.5px] text-[#6B7280]">No pending issues added.</p>}
              {m.issues.map((it, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_1fr_1fr_auto] items-start">
                  {(["seller", "issue", "status", "owner"] as const).map(k => (
                    <input key={k} id={`issue-${i}-${k}`} aria-label={k} placeholder={k[0].toUpperCase() + k.slice(1)} value={it[k]} onChange={e => setIssue(i, k, e.target.value)}
                      className="rounded-lg border border-[#E8EDF6] px-2.5 py-1.5 text-[12.5px]" />
                  ))}
                  <button onClick={() => set("issues", m.issues.filter((_, j) => j !== i))} aria-label="Remove row" className="p-2 text-[#9CA3AF] hover:text-[#B42318]"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
              <button onClick={() => set("issues", [...m.issues, { seller: "", issue: "", status: "", owner: "" }])} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#1D5CFF]"><Plus className="w-3.5 h-3.5" /> Add issue</button>
            </div>
          </Section>
          <Section id="H" title="Needs founder intervention">
            <Area id="r-founder" label="Refunds, waivers, wallet adjustments, plan changes, policy exceptions" value={m.founder} onChange={v => set("founder", v)} />
            <Area id="r-notes" label="Other notes" value={m.notes} onChange={v => set("notes", v)} />
          </Section>
          <div className="flex justify-end gap-2 pb-6">
            <button onClick={() => save(false)} disabled={!!busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#E8EDF6] bg-white text-[13px] font-semibold text-[#4B5563] disabled:opacity-50">
              {busy === "save" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save draft
            </button>
            <button onClick={() => save(true)} disabled={!!busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D5CFF] text-white text-[13px] font-semibold disabled:opacity-50">
              {busy === "submit" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} {m.submittedAt ? "Resubmit" : "Submit report"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
