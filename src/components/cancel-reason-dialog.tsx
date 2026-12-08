"use client";

import { useState } from "react";
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";
import { CANCEL_REASONS } from "@/lib/cancel-reason";

/**
 * Asks why an order is being cancelled. Resolves with the reason, or null if the person backs out.
 * Every manual cancel calls this first; the server also refuses a cancel without a reason.
 *
 *   const reason = await askCancelReason({ count: 3 });
 *   if (!reason) return;
 */
export function askCancelReason(opts: { count?: number; orderLabel?: string } = {}): Promise<string | null> {
  return new Promise(resolve => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: string | null) => { root.unmount(); host.remove(); resolve(v); };
    root.render(<CancelReasonDialog {...opts} onDone={done} />);
  });
}

function CancelReasonDialog({ count, orderLabel, onDone }: { count?: number; orderLabel?: string; onDone: (v: string | null) => void }) {
  const [choice, setChoice] = useState("");
  const [other, setOther] = useState("");
  const reason = choice === "__other" ? other.trim() : choice;
  const ok = reason.length >= 3;
  const what = count && count > 1 ? `${count} orders` : orderLabel ? `order ${orderLabel}` : "this order";

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4" onClick={() => onDone(null)}>
      <div role="dialog" aria-modal="true" aria-labelledby="cr-title" className="bg-white rounded-2xl w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 id="cr-title" className="font-bold text-gray-900">Why are you cancelling?</h2>
            <p className="text-xs text-gray-400 mt-0.5">A reason is needed to cancel {what}. It&apos;s saved on the order.</p>
          </div>
          <button onClick={() => onDone(null)} className="p-1 hover:bg-gray-100 rounded-lg" aria-label="Close"><X className="w-5 h-5 text-gray-500" /></button>
        </div>
        <form className="p-6 space-y-3" onSubmit={e => { e.preventDefault(); if (ok) onDone(reason); }}>
          <fieldset className="space-y-1.5">
            <legend className="sr-only">Cancellation reason</legend>
            {[...CANCEL_REASONS, "__other"].map(r => (
              <label key={r} className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-[13px] cursor-pointer ${choice === r ? "border-[#1D5CFF] bg-[#EEF3FF] text-[#0C1220]" : "border-gray-200 text-gray-700 hover:bg-gray-50"}`}>
                <input type="radio" name="cancel-reason" value={r} checked={choice === r} onChange={() => setChoice(r)} className="accent-[#1D5CFF]" />
                {r === "__other" ? "Other reason" : r}
              </label>
            ))}
          </fieldset>
          {choice === "__other" && (
            <div>
              <label htmlFor="cr-other" className="block text-xs font-semibold text-gray-500 mb-1.5">Write the reason</label>
              <textarea id="cr-other" autoFocus rows={2} maxLength={300} value={other} onChange={e => setOther(e.target.value)} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-300" />
            </div>
          )}
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={() => onDone(null)} className="flex-1 px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50">Keep the order</button>
            <button type="submit" disabled={!ok} className="flex-1 px-4 py-2 text-sm font-semibold text-white rounded-xl bg-[#DC2626] disabled:opacity-40">Cancel {count && count > 1 ? `${count} orders` : "order"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
