"use client";

import { useEffect, useState } from "react";
import { ErrorNote, EscalateButton, Loading, PageHead, Pill, dt, inr, type Tone } from "@/components/ops/ui";

interface Row {
  sellerId: string; seller: string; deliveredWaiting: number; deliveredValue: number; rtoWaiting: number;
  processingCount: number; processingAmount: number; lastSettled: { amount: number; at: string; ref: string | null } | null;
  status: "PENDING" | "PROCESSING" | "PARTIALLY_SETTLED" | "SETTLED";
}
const STATUS: Record<Row["status"], { label: string; tone: Tone }> = {
  PENDING: { label: "Pending", tone: "warn" },
  PROCESSING: { label: "Processing", tone: "info" },
  PARTIALLY_SETTLED: { label: "Partially settled", tone: "info" },
  SETTLED: { label: "Settled", tone: "good" },
};

// SOP §5: tell sellers the status as the system shows it. No estimates; discrepancies go to the founder.
export default function OpsRemittance() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch("/api/ops/remittance").then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setRows(d.sellers); }).catch(e => setErr(e.message || "Couldn't load"));
  }, []);

  return (
    <div className="p-4 md:p-8">
      <PageHead title="Remittance status" sub="View only. Share the status shown here, never an estimated date or amount. Remittances are created and paid by Admin." />
      {err && <ErrorNote msg={err} />}
      {!rows && !err && <Loading />}
      {rows && (
        <div className="rounded-2xl border border-[#E8EDF6] bg-white overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-[#6B7280] border-b border-[#F1F4FA]">
                <th className="px-3 py-2.5">Seller</th><th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Delivered, not remitted</th><th className="px-3 py-2.5 text-right">RTO, not adjusted</th>
                <th className="px-3 py-2.5 text-right">Processing</th><th className="px-3 py-2.5">Last settled</th><th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={7} className="px-4 py-10 text-center text-[#6B7280]">No remittance activity yet.</td></tr>}
              {rows.map(r => (
                <tr key={r.sellerId} className="border-b border-[#F5F7FC]">
                  <td className="px-3 py-2 font-semibold text-[#0C1220]">{r.seller}</td>
                  <td className="px-3 py-2"><Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill></td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.deliveredWaiting} orders</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.rtoWaiting}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.processingCount ? `${r.processingCount} · ${inr(r.processingAmount)}` : "—"}</td>
                  <td className="px-3 py-2">{r.lastSettled ? <>{inr(r.lastSettled.amount)} on {dt(r.lastSettled.at)}{r.lastSettled.ref && <div className="text-[11px] text-[#6B7280] font-mono">{r.lastSettled.ref}</div>}</> : "—"}</td>
                  <td className="px-3 py-2 text-right"><EscalateButton small kind="REMITTANCE" seller={r.seller} sellerId={r.sellerId} label="Report discrepancy" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
