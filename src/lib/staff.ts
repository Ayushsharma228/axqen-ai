// Who may use the order-operations screens: admins, and the Order team (role OPS) on their /team dashboard.
// The Order team gets COD confirmation, NDR and shipping only: no money, KYC, config or seller bank data.

export const ORDER_TEAM_ROLES = new Set(["ADMIN", "OPS", "OPERATIONS"]);

export function canDoOrderOps(role: string | null | undefined): boolean {
  return ORDER_TEAM_ROLES.has(String(role ?? ""));
}

// Operations & Seller Success (role OPERATIONS, the /ops dashboard): seller support, onboarding tracker,
// order confirmation and shipping, dispatch follow-up, and READ-ONLY remittance and plan payments.
// Wallet entries, plan prices, discounts, refunds and fee waivers stay with admins (SOP section 9).
export const OPS_DESK_ROLES = new Set(["ADMIN", "OPERATIONS"]);

export function canUseOpsDesk(role: string | null | undefined): boolean {
  return OPS_DESK_ROLES.has(String(role ?? ""));
}

/** Seller support tickets: admins and Operations. */
export const canHandleSupport = canUseOpsDesk;
