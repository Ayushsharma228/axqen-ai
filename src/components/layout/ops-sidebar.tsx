"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { Sun, LifeBuoy, UserCheck, PhoneCall, PackageX, Truck, PackageCheck, Wallet, Receipt, FileText, LogOut } from "lucide-react";

// Navigation for the Operations & Seller Success desk (/ops), in SOP order.
const NAV = [
  { href: "/ops",              label: "Today",             icon: Sun },
  { href: "/ops/support",      label: "Support tickets",   icon: LifeBuoy },
  { href: "/ops/onboarding",   label: "Onboarding",        icon: UserCheck },
  { href: "/ops/confirmation", label: "Order confirmation", icon: PhoneCall },
  { href: "/ops/ndr",          label: "NDR calls",         icon: PackageX },
  { href: "/ops/ship",         label: "Ready to ship",     icon: Truck },
  { href: "/ops/dispatch",     label: "Dispatch",          icon: PackageCheck },
  { href: "/ops/remittance",   label: "Remittance",        icon: Wallet },
  { href: "/ops/payments",     label: "Plan payments",     icon: Receipt },
  { href: "/ops/report",       label: "Daily report",      icon: FileText },
];

export function OpsSidebar({ userName }: { userName: string }) {
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || (href !== "/ops" && pathname.startsWith(href + "/"));

  return (
    <>
      {/* Desktop */}
      <aside className="hidden md:flex fixed inset-y-0 left-0 w-[232px] flex-col bg-white border-r border-[#E8EDF6] z-30">
        <div className="flex items-center gap-2.5 px-5 h-16 border-b border-[#F1F4FA]">
          <img src="/axqen-icon.png" alt="" className="w-8 h-8 rounded-lg object-cover" />
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-[#0C1220] leading-tight">AXQEN</p>
            <p className="text-[11px] font-semibold text-[#1D5CFF] leading-tight">Operations</p>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Operations">
          {NAV.map(n => (
            <Link key={n.href} href={n.href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold transition-colors ${isActive(n.href) ? "bg-[#EEF3FF] text-[#1D5CFF]" : "text-[#4B5563] hover:bg-[#F5F7FC]"}`}>
              <n.icon className="w-[18px] h-[18px]" /> {n.label}
            </Link>
          ))}
        </nav>
        <div className="p-3 border-t border-[#F1F4FA]">
          <p className="px-3 pb-2 text-[12px] text-[#6B7280] truncate">{userName}</p>
          <button onClick={() => signOut({ callbackUrl: "/admin/login" })}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold text-[#4B5563] hover:bg-[#F5F7FC]">
            <LogOut className="w-[18px] h-[18px]" /> Log out
          </button>
        </div>
      </aside>

      {/* Mobile */}
      <header className="md:hidden fixed top-0 inset-x-0 z-30 bg-white border-b border-[#E8EDF6]">
        <div className="flex items-center justify-between px-4 h-12">
          <p className="text-[14px] font-bold text-[#0C1220]">AXQEN <span className="text-[#1D5CFF]">Operations</span></p>
          <button onClick={() => signOut({ callbackUrl: "/admin/login" })} aria-label="Log out" className="p-2 text-[#4B5563]"><LogOut className="w-4 h-4" /></button>
        </div>
        <nav className="flex overflow-x-auto px-2 pb-2 gap-1" aria-label="Operations">
          {NAV.map(n => (
            <Link key={n.href} href={n.href}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold whitespace-nowrap ${isActive(n.href) ? "bg-[#EEF3FF] text-[#1D5CFF]" : "text-[#4B5563]"}`}>
              <n.icon className="w-4 h-4" /> {n.label}
            </Link>
          ))}
        </nav>
      </header>
    </>
  );
}
