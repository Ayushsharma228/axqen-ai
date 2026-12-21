// Single source for setup-plan prices (₹, before GST). Signup UI, Razorpay order creation and invoices all read this.
// Build-time switch shared by the public UI and server routes. Default to free only.
export const PAID_PLANS_ENABLED = process.env.NEXT_PUBLIC_PAID_PLANS_ENABLED === "true";
export const FREE_FEATURES = [
  "AXQEN Seller Dashboard", "Shopify Store Integration", "Product Catalogue Access",
  "Automatic Order Synchronisation", "Shipment Tracking", "Order Management",
  "Sales and Order Analytics", "Help & Support",
];
export const FREE_COSTS = "No setup, monthly or per-order AXQEN platform or operations fee. Optional fulfilment costs include supplier price + applicable GST + ₹10 per product and courier cost + ₹10 for forward shipping. Packing and return shipping may apply. Third-party advertising is separate and optional.";

export type Service = "DROPSHIPPING" | "MARKETPLACE";
export type Tier = "STARTER" | "GROWTH" | "SCALE";

export const PLAN_PRICES_INR: Record<Service, Record<Tier, number>> = {
  DROPSHIPPING: { STARTER: 9999, GROWTH: 19999, SCALE: 39999 },
  // Marketplace is a single Amazon Management plan (₹8,999 for 3 months); every tier maps to it so older selections still price correctly.
  MARKETPLACE:  { STARTER: 8999, GROWTH: 8999, SCALE: 8999 },
};

// TEMPORARY ₹1 plan for testing the live payment flow end to end. Remove TEST_TIER and its checks once testing is done.
export const TEST_TIER = "TEST";
export const TEST_PRICE_INR = 1;
// Flip to true to re-enable the ₹1 test plan (/signup?plan=test).
export const TEST_PLAN_ENABLED = false;

/** Amount in paise for Razorpay. Unknown service/tier falls back to Dropshipping Starter. */
export function planAmountPaise(service?: string | null, tier?: string | null): number {
  if (tier === "FREE") return 0;
  if ((tier ?? "").toUpperCase() === TEST_TIER) return TEST_PRICE_INR * 100;
  const s = (service ?? "DROPSHIPPING").toUpperCase() as Service;
  const t = (tier ?? "STARTER").toUpperCase() as Tier;
  const inr = PLAN_PRICES_INR[s]?.[t] ?? PLAN_PRICES_INR.DROPSHIPPING.STARTER;
  return inr * 100;
}
