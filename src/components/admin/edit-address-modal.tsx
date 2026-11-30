"use client";

import { useState } from "react";
import { X, Loader2, MapPin } from "lucide-react";

type Addr = { phone?: string; address?: string; address1?: string; address2?: string; city?: string; state?: string; province?: string; pincode?: string; zip?: string } | null;

/**
 * Change an order's delivery address before it ships (for example after the buyer gives a new one on the
 * confirmation call). Saved through the confirmation API, which records before/after on the order's timeline
 * and marks the address so Shopify sync doesn't overwrite it.
 */
export function EditAddressModal({ order, onClose, onSaved }: {
  order: { id: string; externalOrderId: string; customerName: string | null; customerAddress: Addr };
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const a = order.customerAddress ?? {};
  const [f, setF] = useState({
    address: [a.address ?? a.address1 ?? "", a.address && a.address2 ? "" : a.address2 ?? ""].filter(Boolean).join(", "),
    city: a.city ?? "",
    state: a.state ?? a.province ?? "",
    pincode: a.pincode ?? a.zip ?? "",
    phone: (a.phone ?? "").replace(/^\+?91/, ""),
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setErr("");
    const res = await fetch("/api/admin/order-confirmation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: order.id, action: "address", source: "orders", ...f }),
    });
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setErr(d.error ?? "Couldn't save the address"); return; }
    await onSaved();
  }

  const input = "w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400";
  const field = (id: keyof typeof f, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`ea-${id}`} className="block text-xs font-semibold text-gray-500 mb-1.5">{label}</label>
      <input id={`ea-${id}`} value={f[id]} onChange={e => setF({ ...f, [id]: e.target.value })} required className={input} {...extra} />
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-gray-900 flex items-center gap-2"><MapPin className="w-4 h-4 text-[#155EEF]" /> Change delivery address</h2>
            <p className="text-xs text-gray-400 mt-0.5">Order #{order.externalOrderId.replace(/^#/, "")} · {order.customerName ?? "—"}</p>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded-lg" aria-label="Close"><X className="w-5 h-5 text-gray-500" /></button>
        </div>
        <form onSubmit={save} className="p-6 space-y-3">
          {err && <div className="px-3 py-2.5 rounded-lg text-sm bg-red-50 text-red-600 border border-red-100">{err}</div>}
          {field("address", "Address (house, street, area)")}
          <div className="grid grid-cols-2 gap-3">
            {field("city", "City")}
            {field("state", "State")}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field("pincode", "Pincode", { inputMode: "numeric", maxLength: 6, pattern: "\\d{6}" })}
            {field("phone", "Phone", { inputMode: "tel", maxLength: 13 })}
          </div>
          <p className="text-[11.5px] text-gray-400">The change is saved on the order's timeline and kept even when Shopify syncs the order again. It can't be changed after the order is shipped.</p>
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className="flex-1 px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-xl disabled:opacity-50" style={{ background: "#155EEF" }}>
              {saving && <Loader2 className="w-4 h-4 animate-spin" />} Save address
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
