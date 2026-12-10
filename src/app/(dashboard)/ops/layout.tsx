import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { OpsSidebar } from "@/components/layout/ops-sidebar";

// Operations & Seller Success desk: support, onboarding, order confirmation, shipping, dispatch,
// read-only remittance and plan payments, and the daily report. Admins can open it too.
export default async function OpsLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/admin/login");
  if (session.user.role !== "OPERATIONS" && session.user.role !== "ADMIN") redirect("/login");

  return (
    <div className="app-ui flex min-h-screen" style={{ background: "var(--bg-page)" }}>
      <OpsSidebar userName={session.user.name ?? session.user.email ?? ""} />
      <main className="flex-1 min-w-0 min-h-screen pt-24 md:pt-0 md:ml-[232px]">{children}</main>
    </div>
  );
}
