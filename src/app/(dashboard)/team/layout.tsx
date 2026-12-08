import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { TeamSidebar } from "@/components/layout/team-sidebar";

// Order team dashboard: COD confirmation, NDR calls and shipping. Admins can open it too.
export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (session.user.role !== "OPS" && session.user.role !== "ADMIN") redirect("/login");

  return (
    <div className="app-ui flex min-h-screen" style={{ background: "var(--bg-page)" }}>
      <TeamSidebar userName={session.user.name ?? session.user.email ?? ""} />
      <main className="flex-1 min-w-0 min-h-screen pt-24 md:pt-0 md:ml-[232px]">{children}</main>
    </div>
  );
}
