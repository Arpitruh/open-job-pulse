"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  LayoutDashboard,
  Users,
  BarChart3,
  Radio,
  FileText,
  Zap,
  LogOut,
  ArrowLeft,
  Shield,
  Activity,
} from "lucide-react";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/revenue", label: "Revenue", icon: BarChart3 },
  { href: "/admin/system", label: "System health", icon: Activity },
  { href: "/admin/scrapers", label: "Scrapers", icon: Radio },
  { href: "/admin/listings", label: "Listings", icon: FileText },
  { href: "/admin/credits", label: "Credits", icon: Zap },
];

export default function AdminSidebar() {
  const pathname = usePathname();

  return (
    <aside className="w-14 sm:w-56 bg-white border-r border-gray-200 flex flex-col h-full flex-shrink-0">
      <div className="flex items-center gap-2 px-3 sm:px-4 py-5 border-b border-gray-100">
        <div className="w-8 h-8 bg-purple-600 rounded-lg flex items-center justify-center">
          <Shield className="w-4 h-4 text-white" />
        </div>
        <span className="hidden sm:inline font-bold text-gray-900 text-sm">Admin</span>
      </div>

      <nav className="flex-1 px-1 sm:px-3 py-4 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const isActive =
            item.href === "/admin"
              ? pathname === "/admin"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive?"page":undefined} aria-label={item.label} title={item.label}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                isActive
                  ? "bg-purple-50 text-purple-700"
                  : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              )}
            >
              <item.icon
                className={cn(
                  "w-4 h-4",
                  isActive ? "text-purple-600" : "text-gray-400"
                )}
              />
              <span className="hidden sm:inline">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="px-1 sm:px-3 py-4 border-t border-gray-100 space-y-1">
        <Link
          href="/dashboard" aria-label="Back to app" title="Back to app"
          className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-500 hover:bg-gray-100 w-full transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-gray-400" />
          <span className="hidden sm:inline">Back to App</span>
        </Link>
        <button
          aria-label="Sign out" title="Sign out"
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-500 hover:bg-gray-100 w-full transition-colors"
        >
          <LogOut className="w-4 h-4 text-gray-400" />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </div>
    </aside>
  );
}