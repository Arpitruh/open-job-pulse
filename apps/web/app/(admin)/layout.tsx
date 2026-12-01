import { getPageSession } from "@/lib/server-session";
import { redirect } from "next/navigation";
import AdminSidebar from "@/components/admin/AdminSidebar";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getPageSession();

  if (!session?.user?.id) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  return (
    <div className="flex h-dvh bg-gray-50 overflow-hidden">
      <AdminSidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Admin header bar */}
        <header className="bg-white border-b border-gray-200 px-3 sm:px-6 py-3.5 flex items-center gap-3 flex-shrink-0">
          <div className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
          <span className="text-sm font-semibold text-gray-700">
            Admin Console
          </span>
          <span className="text-xs text-gray-400 ml-auto truncate min-w-0">
            {session.user.email}
          </span>
        </header>
        <main className="flex-1 overflow-y-auto p-3 sm:p-6">{children}</main>
      </div>
    </div>
  );
}