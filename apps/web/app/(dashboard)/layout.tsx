import { getPageSession } from "@/lib/server-session";
import { redirect } from "next/navigation";
import { getDashboardContext } from "@/lib/dashboard-context";
import Sidebar from "@/components/dashboard/Sidebar";
import DashboardHeader from "@/components/dashboard/DashboardHeader";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getPageSession();
  if (!session?.user?.id) redirect("/login");

  // Fetch subscription + credit balance for header
  const { subscription, profile } = await getDashboardContext(session.user.id);

  const trialDaysLeft =
    subscription?.status === "TRIALING" && subscription.trialEnd
      ? Math.max(
          0,
          Math.ceil(
            (subscription.trialEnd.getTime() - Date.now()) /
              (1000 * 60 * 60 * 24)
          )
        )
      : null;

  return (
    <div className="flex flex-col-reverse sm:flex-row h-dvh bg-gray-50 overflow-hidden">
      {/* Sidebar */}
      <Sidebar userRole={session.user.role} />

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <DashboardHeader
          user={{
            name: profile?.fullName ?? session.user.email,
            email: session.user.email,
          }}
          subscription={{
            status: subscription?.status ?? "FREE",
            planName: subscription?.plan?.name ?? null,
            trialDaysLeft,
          }}
          creditBalance={profile?.creditBalance ?? 0}
        />

        {/* Page content */}
        <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6">{children}</main>
      </div>
    </div>
  );
}