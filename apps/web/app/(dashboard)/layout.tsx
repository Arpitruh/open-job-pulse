import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db, FREE_WEEKLY_MATCH_LIMIT, freeTierWindowStart, hasUnlimitedMatching } from "@ojp/db";
import Sidebar from "@/components/dashboard/Sidebar";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import { daysUntil } from "@/lib/utils";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");

  const isAdmin = session.user.role === "ADMIN";

  // Fetch subscription + credit balance for header
  const [subscription, profile] = await Promise.all([
    db.subscription.findUnique({
      where: { userId: session.user.id },
      include: { plan: true },
    }),
    db.userProfile.findUnique({
      where: { userId: session.user.id },
      select: { creditBalance: true, fullName: true },
    }),
  ]);

  // Free tier (no plan, expired trial or lapsed subscription): weekly match cap.
  const freeTier =
    !hasUnlimitedMatching(subscription, session.user.role)
      ? {
          used: await db.jobMatch.count({
            where: { userId: session.user.id, createdAt: { gte: freeTierWindowStart() } },
          }),
          limit: FREE_WEEKLY_MATCH_LIMIT,
        }
      : null;

  const trialDaysLeft =
    subscription?.status === "TRIALING" && subscription.trialEnd ? daysUntil(subscription.trialEnd) : null;

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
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
            status: isAdmin ? "ADMIN" : subscription?.status ?? "FREE",
            planName: subscription?.plan?.name ?? null,
            trialDaysLeft,
          }}
          creditBalance={profile?.creditBalance ?? 0}
          isAdmin={isAdmin}
          freeTier={freeTier}
        />

        {/* Page content */}
        <main className="flex-1 overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  );
}