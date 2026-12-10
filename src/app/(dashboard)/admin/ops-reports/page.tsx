"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import { ErrorNote, Loading, PageHead, Pill, dtm } from "@/components/ops/ui";

interface Report {
  day: string;
  manual?: { complaints: string; onboardingPending: string; issues: { seller: string; issue: string; status: string; owner: string }[]; founder: string; notes: string; submittedAt?: string; submittedBy?: string };
  auto?: { support?: { openNow: number }; confirmation?: { calls: number; confirmed: number; cancelled: number }; shipping?: { awbBooked: number; dispatchConfirmed: number } };
}

// Admin: daily reports submitted from the Operations desk.
export default function AdminOpsReports() {
  const [rows, setRows] = useState<Report[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/ops/report?list=1").then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setRows(d.reports); }).catch(e => setErr(e.message || "Couldn't load"));
  }, []);

  return (
    <div className="p-4 md:p-8 max-w-5xl">
      <PageHead title="Ops daily reports" sub="Reports from the Operations & Seller Success desk. Items under 'Needs you' are waiting on your decision."
        right={<Link href="/ops" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#1D5CFF]">Open Ops desk <ExternalLink className="w-3.5 h-3.5" /></Link>} />
      {err && <ErrorNote msg={err} />}
      {!rows && !err && <Loading />}
      {rows && rows.length === 0 && <p className="text-[13px] text-[#6B7280]">No reports yet.</p>}
      <div className="space-y-2">
        {rows?.map(r => {
          const m = r.manual; const a = r.auto; const isOpen = open === r.day;
          return (
            <div key={r.day} className="rounded-2xl border border-[#E8EDF6] bg-white">
              <button onClick={() => setOpen(isOpen ? null : r.day)} className="w-full flex flex-wrap items-center gap-3 px-4 py-3 text-left">
                {isOpen ? <ChevronDown className="w-4 h-4 text-[#6B7280]" /> : <ChevronRight className="w-4 h-4 text-[#6B7280]" />}
                <span className="font-bold text-[#0C1220] text-[14px]">{r.day}</span>
                {m?.submittedAt ? <Pill tone="good">Submitted {dtm(m.submittedAt)}</Pill> : <Pill tone="warn">Draft</Pill>}
                {m?.founder?.trim() && <Pill tone="bad">Needs you</Pill>}
                <span className="ml-auto text-[12px] text-[#6B7280] tabular-nums">
                  {a?.confirmation?.calls ?? 0} calls · {a?.shipping?.awbBooked ?? 0} AWBs · {a?.support?.openNow ?? 0} open tickets
                </span>
              </button>
              {isOpen && m && (
                <div className="px-5 pb-4 grid gap-3 text-[13px] text-[#374151]">
                  {m.founder?.trim() && <Block title="Needs founder intervention" text={m.founder} strong />}
                  <Block title="Important complaints" text={m.complaints} />
                  <Block title="Pending onboarding tasks" text={m.onboardingPending} />
                  {m.issues?.length > 0 && (
                    <div>
                      <p className="text-[11px] uppercase tracking-wide font-semibold text-[#6B7280] mb-1">Pending issues</p>
                      <ul className="space-y-1">{m.issues.map((i, k) => <li key={k}><b>{i.seller}</b>: {i.issue} <span className="text-[#6B7280]">({i.status}{i.owner ? `, ${i.owner}` : ""})</span></li>)}</ul>
                    </div>
                  )}
                  <Block title="Notes" text={m.notes} />
                  <p className="text-[11.5px] text-[#6B7280]">By {m.submittedBy ?? "—"} · {a?.confirmation?.confirmed ?? 0} confirmed, {a?.confirmation?.cancelled ?? 0} cancelled on call · {a?.shipping?.dispatchConfirmed ?? 0} dispatch confirmed</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Block({ title, text, strong }: { title: string; text?: string; strong?: boolean }) {
  if (!text?.trim()) return null;
  return (
    <div className={strong ? "rounded-xl bg-[#FDF2F2] border border-[#FBD5D5] p-3" : ""}>
      <p className="text-[11px] uppercase tracking-wide font-semibold text-[#6B7280] mb-1">{title}</p>
      <p className="whitespace-pre-wrap">{text}</p>
    </div>
  );
}
