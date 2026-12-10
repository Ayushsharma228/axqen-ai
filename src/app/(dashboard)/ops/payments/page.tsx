"use client";

import { useEffect, useMemo, useState } from "react";
import { MessageCircle } from "lucide-react";
import { ErrorNote, EscalateButton, Loading, PageHead, Pill, dt, inr, type Tone } from "@/components/ops/ui";

interface Row {
  sellerId: string; seller: string; phone: string | null; plan: string | null; tier: string | null;
  total: number; gst: number; paid: number; pending: number;
  lastPaidAt: string | null; lastMode: string | null; lastRef: string | null; nextDueDate: string | null;
  status: "PAID" | "PARTLY_PAID" | "UNPAID" | "OVERDUE" | "UPCOMING";
}
const STATUS: Record<Row["status"], { label: string; tone: Tone }> = {
  PAID: { label: "Paid", tone: "good" }, PARTLY_PAID: { label: "Partly paid", tone: "info" },
  UNPAID: { label: "Unpaid", tone: "warn" }, OVERDUE: { label: "Overdue", tone: "bad" }, UPCOMING: { label: "Upcoming", tone: "mute" },
};

function waLink(r: Row) {
  const digits = (r.phone ?? "").replace(/\D/g, "");
  const num = digits.length === 10 ? `91${digits}` : digits;
  const text = `Hi ${r.seller}, a gentle reminder from AXQEN: ${inr(r.pending)} (incl. GST) is pending on your ${r.plan ?? ""} plan${r.nextDueDate ? `, due ${dt(r.nextDueDate)}` : ""}. Please share the payment reference once done. Thank you!`;
  return num ? `https://wa.me/${num}?text=${encodeURIComponent(text)}` : null;
}

// SOP §6: plan payment tracker. View only; payments, discounts and due dates are recorded by Admin.
export default function OpsPayments() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [only, setOnly] = useState(true);
  useEffect(() => {
    fetch("/api/ops/payments").then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setRows(d.sellers); }).catch(e => setErr(e.message || "Couldn't load"));
  }, []);
  const shown = useMemo(() => (rows ?? []).filter(r => !only || r.pending > 0), [rows, only]);

  return (
    <div className="p-4 md:p-8">
      <PageHead title="Plan payments" sub="View only. Amounts include 18% GST. Payment terms, prices and discounts can't be changed from here. Escalate any request."
        right={<label className="inline-flex items-center gap-2 text-[12.5px] text-[#4B5563]"><input id="pay-only" type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} className="w-4 h-4 accent-[#1D5CFF]" /> Only pending</label>} />
      {err && <ErrorNote msg={err} />}
      {!rows && !err && <Loading />}
      {rows && (
        <div className="rounded-2xl border border-[#E8EDF6] bg-white overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-[#6B7280] border-b border-[#F1F4FA]">
                <th className="px-3 py-2.5">Seller</th><th className="px-3 py-2.5">Plan</th>
                <th className="px-3 py-2.5 text-right">Total (GST)</th><th className="px-3 py-2.5 text-right">Received</th><th className="px-3 py-2.5 text-right">Remaining</th>
                <th className="px-3 py-2.5">Last payment</th><th className="px-3 py-2.5">Next due</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={9} className="px-4 py-10 text-center text-[#6B7280]">Nothing pending.</td></tr>}
              {shown.map(r => {
                const wa = r.pending > 0 ? waLink(r) : null;
                return (
                  <tr key={r.sellerId} className="border-b border-[#F5F7FC]">
                    <td className="px-3 py-2 font-semibold text-[#0C1220]">{r.seller}<div className="text-[11px] font-normal text-[#6B7280]">{r.phone ?? "No phone"}</div></td>
                    <td className="px-3 py-2">{r.plan ?? "—"}{r.tier ? ` · ${r.tier}` : ""}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{inr(r.total)}<div className="text-[11px] text-[#6B7280]">GST {inr(r.gst)}</div></td>
                    <td className="px-3 py-2 text-right tabular-nums">{inr(r.paid)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">{inr(r.pending)}</td>
                    <td className="px-3 py-2">{r.lastPaidAt ? <>{dt(r.lastPaidAt)} · {r.lastMode}{r.lastRef && <div className="text-[11px] text-[#6B7280] font-mono">{r.lastRef}</div>}</> : "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{dt(r.nextDueDate)}</td>
                    <td className="px-3 py-2"><Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill></td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1.5">
                        {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E8EDF6] text-[11.5px] font-semibold text-[#15803D] hover:bg-[#F0FBF2]"><MessageCircle className="w-3 h-3" /> Remind</a>}
                        <EscalateButton small kind="PAYMENT" seller={r.seller} sellerId={r.sellerId} label="Escalate" />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
