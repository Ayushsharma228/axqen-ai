// Delivery addresses corrected by the AXQEN team (on a confirmation call, or from the Orders page) are marked
// inside the order's customerAddress JSON, so Shopify sync and order webhooks don't overwrite them.

export const AXQEN_EDIT_MARK = "editedByAxqen";

export function isAxqenEditedAddress(addr: unknown): boolean {
  return !!addr && typeof addr === "object" && !!(addr as Record<string, unknown>)[AXQEN_EDIT_MARK];
}
