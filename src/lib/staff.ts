// Who may use the order-operations screens: admins, and the Order team (role OPS) on their /team dashboard.
// The Order team gets COD confirmation, NDR and shipping only: no money, KYC, config or seller bank data.

export const ORDER_TEAM_ROLES = new Set(["ADMIN", "OPS"]);

export function canDoOrderOps(role: string | null | undefined): boolean {
  return ORDER_TEAM_ROLES.has(String(role ?? ""));
}
