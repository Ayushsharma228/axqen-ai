"use client";

import { useState } from "react";
import { Flag, Loader2, X } from "lucide-react";

export const inr = (n: number | null | undefined) => `₹${Math.round(n ?? 0).toLocaleString("en-IN")}`;
export const dt = (s: string | null | undefined) => s ? new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
export const dtm = (s: string | null | undefined) => s ? new Date(s).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";

export function PageHead({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="text-[22px] font-bold text-[#0C1220] tracking-tight">{title}</h1>
        {sub && <p className="text-[13px] text-[#6B7280] mt-0.5 max-w-2xl">{sub}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

const TONES = {
  good: { bg: "#E7F8EE", fg: "#14773F" },
  warn: { bg: "#FFF4E0", fg: "#9A5B00" },
  bad:  { bg: "#FDECEC", fg: "#B42318" },
  info: { bg: "#EEF3FF", fg: "#1D5CFF" },
  mute: { bg: "#F1F4FA", fg: "#4B5563" },
} as const;
export type Tone = keyof typeof TONES;

export function Pill({ tone = "mute", children }: { tone?: Tone; children: React.ReactNode }) {
  const t = TONES[tone];
  return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap" style={{ background: t.bg, color: t.fg }}>{children}</span>;
}

export function Loading() {
  return <div className="flex items-center justify-center py-20 text-[#6B7280]"><Loader2 className="w-5 h-5 animate-spin" /></div>;
}

export function ErrorNote({ msg }: { msg: string }) {
  return <div className="rounded-xl border border-[#FBD5D5] bg-[#FDF2F2] px-4 py-3 text-[13px] text-[#B42318]">{msg}</div>;
}

const KINDS = [
  ["REFUND", "Refund request"], ["WAIVER", "Fee / RTO waiver"], ["WALLET", "Wallet discrepancy"],
  ["REMITTANCE", "Remittance discrepancy"], ["PAYMENT", "Plan payment issue"], ["PLAN", "Plan upgrade / change"],
  ["DISPATCH", "Dispatch issue"], ["OTHER", "Other: needs founder"],
] as const;

/** SOP §9: anything outside Ops authority goes to the founder. Sends an admin notification. */
export function EscalateButton({ kind = "OTHER", seller, sellerId, orderId, label = "Escalate to founder", small }: {
  kind?: string; seller?: string; sellerId?: string; orderId?: string; label?: string; small?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [k, setK] = useState(kind);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");

  async function send() {
    setBusy(true); setErr("");
    const r = await fetch("/api/ops/escalate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: k, message: msg, seller, sellerId, orderId }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't send"); return; }
    setDone(true); setMsg("");
    setTimeout(() => { setOpen(false); setDone(false); }, 1200);
  }

  return (
    <>
      <button onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-[#E8EDF6] bg-white font-semibold text-[#B42318] hover:bg-[#FDF2F2] ${small ? "px-2 py-1 text-[11.5px]" : "px-3 py-2 text-[12.5px]"}`}>
        <Flag className={small ? "w-3 h-3" : "w-3.5 h-3.5"} /> {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => !busy && setOpen(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <p className="text-[15px] font-bold text-[#0C1220]">Escalate to founder</p>
              <button onClick={() => setOpen(false)} aria-label="Close" className="p-1 text-[#6B7280]"><X className="w-4 h-4" /></button>
            </div>
            {seller && <p className="text-[12.5px] text-[#6B7280] mb-3">Seller: <b className="text-[#0C1220]">{seller}</b>{orderId ? ` · Order ${orderId}` : ""}</p>}
            <label htmlFor="esc-kind" className="block text-[12px] font-semibold text-[#4B5563] mb-1">Type</label>
            <select id="esc-kind" value={k} onChange={e => setK(e.target.value)} className="w-full mb-3 rounded-lg border border-[#E8EDF6] px-3 py-2 text-[13px]">
              {KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <label htmlFor="esc-msg" className="block text-[12px] font-semibold text-[#4B5563] mb-1">What happened and what's needed</label>
            <textarea id="esc-msg" value={msg} onChange={e => setMsg(e.target.value)} rows={4} className="w-full rounded-lg border border-[#E8EDF6] px-3 py-2 text-[13px]" />
            {err && <p className="mt-2 text-[12.5px] text-[#B42318]">{err}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setOpen(false)} className="px-3 py-2 rounded-lg text-[13px] font-semibold text-[#4B5563]">Cancel</button>
              <button onClick={send} disabled={busy || !msg.trim() || done}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D5CFF] text-white text-[13px] font-semibold disabled:opacity-50">
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {done ? "Sent" : "Send"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
