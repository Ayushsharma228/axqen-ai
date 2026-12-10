"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, AlertTriangle } from "lucide-react";
import { ErrorNote, EscalateButton, Loading, PageHead, inr } from "@/components/ops/ui";

interface Summary {
  day: string;
  support: { open: number; urgent: number; waitingOnSeller: number };
  onboarding: { kycPending: number; noStore: number; liveNoSales: number };
  confirmation: { toConfirm: number; callsToday: number };
  shipping: { awaitingAwb: number; ndrOpen: number; notDispatched: number };
  remittance: { sellersWaiting: number; processing: number };
  payments: { overdue: number; dueSoon: number; pendingAmount: number };
  reportSubmitted: boolean;
}

type Stat = { label: string; value: number | string; alert?: boolean };

function Block({ title, href, cta, stats }: { title: string; href: string; cta: string; stats: Stat[] }) {
  const needs = stats.some(s => s.alert && Number(s.value) > 0);
  return (
    <section className="rounded-2xl border border-[#E8EDF6] bg-white p-4 flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[14px] font-bold text-[#0C1220]">{title}</h2>
        {needs ? <AlertTriangle className="w-4 h-4 text-[#D97706]" aria-label="Needs attention" /> : <CheckCircle2 className="w-4 h-4 text-[#16A34A]" aria-label="Clear" />}
      </div>
      <dl className="grid grid-cols-3 gap-2 flex-1">
        {stats.map(s => (
          <div key={s.label}>
            <dd className={`text-[22px] font-bold tabular-nums leading-none ${s.alert && Number(s.value) > 0 ? "text-[#B42318]" : "text-[#0C1220]"}`}>{s.value}</dd>
            <dt className="text-[11.5px] text-[#6B7280] mt-1 leading-tight">{s.label}</dt>
          </div>
        ))}
      </dl>
      <Link href={href} className="mt-4 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#1D5CFF] hover:underline">{cta} <ArrowRight className="w-3.5 h-3.5" /></Link>
    </section>
  );
}

// Ops home: one card per SOP duty with what's waiting right now.
export default function OpsToday() {
  const [s, setS] = useState<Summary | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch("/api/ops/summary").then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setS(d); }).catch(e => setErr(e.message || "Couldn't load"));
  }, []);

  return (
    <div className="p-4 md:p-8 max-w-6xl">
      <PageHead title="Today" sub="What's waiting across support, onboarding, orders, dispatch and money. Refunds, waivers, wallet changes and plan changes go to the founder."
        right={<EscalateButton />} />
      {err && <ErrorNote msg={err} />}
      {!s && !err && <Loading />}
      {s && (
        <>
          {!s.reportSubmitted && (
            <Link href="/ops/report" className="mb-4 flex items-center justify-between rounded-xl border border-[#FDE7B0] bg-[#FFF9EB] px-4 py-3 text-[13px] text-[#7A4B00]">
              <span>Today&apos;s operations report ({s.day}) hasn&apos;t been submitted yet.</span>
              <span className="font-semibold inline-flex items-center gap-1">Open report <ArrowRight className="w-3.5 h-3.5" /></span>
            </Link>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Block title="Customer support" href="/ops/support" cta="Open tickets" stats={[
              { label: "Open", value: s.support.open, alert: true },
              { label: "High / urgent", value: s.support.urgent, alert: true },
              { label: "Waiting on seller", value: s.support.waitingOnSeller },
            ]} />
            <Block title="Order confirmation" href="/ops/confirmation" cta="Start calling" stats={[
              { label: "To confirm", value: s.confirmation.toConfirm, alert: true },
              { label: "Calls logged today", value: s.confirmation.callsToday },
              { label: "NDR open", value: s.shipping.ndrOpen, alert: true },
            ]} />
            <Block title="Shipping & dispatch" href="/ops/dispatch" cta="Dispatch board" stats={[
              { label: "Confirmed, no AWB", value: s.shipping.awaitingAwb, alert: true },
              { label: "AWB booked, dispatch not confirmed", value: s.shipping.notDispatched, alert: true },
              { label: "NDR open", value: s.shipping.ndrOpen },
            ]} />
            <Block title="Seller onboarding" href="/ops/onboarding" cta="Onboarding tracker" stats={[
              { label: "KYC pending", value: s.onboarding.kycPending, alert: true },
              { label: "No Shopify store", value: s.onboarding.noStore },
              { label: "Store live, no sales", value: s.onboarding.liveNoSales, alert: true },
            ]} />
            <Block title="Remittance" href="/ops/remittance" cta="Remittance status" stats={[
              { label: "Sellers with orders waiting", value: s.remittance.sellersWaiting },
              { label: "Sellers processing", value: s.remittance.processing },
              { label: "", value: "" },
            ]} />
            <Block title="Plan payments" href="/ops/payments" cta="Payment tracker" stats={[
              { label: "Overdue", value: s.payments.overdue, alert: true },
              { label: "Due in 7 days", value: s.payments.dueSoon, alert: true },
              { label: "Pending total", value: inr(s.payments.pendingAmount) },
            ]} />
          </div>
        </>
      )}
    </div>
  );
}
