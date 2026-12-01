"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  LayoutDashboard,
  Search,
  Bell,
  CalendarDays,
  Kanban,
  BrainCircuit,
  BarChart3,
  Settings,
  BriefcaseBusiness,
  LogOut,
  Shield,
} from "lucide-react";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/discover", label: "Discover Jobs", icon: Search },
  { href: "/alerts", label: "Job Alerts", icon: Bell },
  { href: "/kanban", label: "Job Board", icon: Kanban },
  { href: "/planner", label: "Application Planner", icon: CalendarDays },
  { href: "/skills-gap", label: "Skills Gap", icon: BrainCircuit },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/settings/profile", label: "Settings", icon: Settings },
];

export default function Sidebar({ userRole }: { userRole: string }) {
  const pathname = usePathname();

  return (
    <aside className="w-14 sm:w-60 bg-white border-r border-gray-200 flex flex-col h-full flex-shrink-0">
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-3 sm:px-5 py-5 border-b border-gray-100">
        <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center flex-shrink-0">
          <BriefcaseBusiness className="w-4 h-4 text-white" />
        </div>
        <span className="hidden sm:inline font-bold text-gray-900 text-sm">OpenJobPulse</span>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-1 sm:px-3 py-4 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const active =
            item.href === "/dashboard"
              ? pathname === "/dashboard"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              title={item.label}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                active
                  ? "bg-blue-50 text-blue-700"
                  : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              )}
            >
              <item.icon className={cn("w-4 h-4", active ? "text-blue-600" : "text-gray-400")} />
              <span className="hidden sm:inline">{item.label}</span>
            </Link>
          );
        })}

        {/* Admin link — only for admins */}
        {userRole === "ADMIN" && (
          <Link
            href="/admin" aria-label="Admin" title="Admin"
            className={cn(
              "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors mt-2",
              pathname.startsWith("/admin")
                ? "bg-purple-50 text-purple-700"
                : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
            )}
          >
            <Shield className={cn("w-4 h-4", pathname.startsWith("/admin") ? "text-purple-600" : "text-gray-400")} />
            <span className="hidden sm:inline">Admin</span>
          </Link>
        )}
      </nav>

      {/* Sign out */}
      <div className="px-1 sm:px-3 py-4 border-t border-gray-100">
        <button
          aria-label="Sign out" title="Sign out"
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-700 w-full transition-colors"
        >
          <LogOut className="w-4 h-4 text-gray-400" />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </div>
    </aside>
  );
}