// Every manual order cancellation needs a reason (shown on the order and its timeline).

export const CANCEL_REASONS = [
  "Customer refused on confirmation call",
  "Customer not reachable after 3 attempts",
  "Fake or test order",
  "Duplicate order",
  "Wrong address or pincode not serviceable",
  "Product out of stock",
  "Customer changed their mind",
  "Seller asked to cancel",
] as const;

/** Clean reason text from a request body, or null if missing or too short. */
export function readCancelReason(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  return s.length >= 3 ? s.slice(0, 300) : null;
}

export const CANCEL_REASON_REQUIRED = "Add a reason for cancelling this order.";
