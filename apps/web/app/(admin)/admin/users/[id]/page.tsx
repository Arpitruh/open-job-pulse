import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { createHash } from "node:crypto";
import AdminUserActions from "@/components/admin/AdminUserActions";

export default async function AdminUserDetails({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.role !== "ADMIN") redirect("/dashboard");
  const { id } = await params;
  const account = await db.user.findUnique({ where: { id }, select: {
    id: true, email: true, role: true, createdAt: true, phoneVerified: true, linkedinId: true,
    profile: { select: { fullName: true, creditBalance: true, creditsLifetime: true } },
    subscription: { select: { status: true, plan: { select: { name: true } } } },
    _count: { select: { matches: true, coverLetters: true, optimizationRuns: true, skillsGapReports: true } },
  } });
  if (!account) notFound();
  const emailHash = createHash("sha256").update(account.email.toLowerCase()).digest("hex");
  const [blocked, ledger, audit] = await Promise.all([
    db.blockedIdentity.findUnique({ where: { emailHash }, select: { blockedBy: true } }),
    db.creditTransaction.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, type: true, amount: true, balance: true, createdAt: true } }),
    db.adminAuditLog.findMany({ where: { targetType: "user", targetId: id }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, action: true, createdAt: true } }),
  ]);
  const admin = account.role === "ADMIN";
  const items = [
    ["Role", account.role], ["Sign-in status", blocked ? "Blocked" : "Enabled"], ["Joined", account.createdAt.toLocaleDateString()],
    ["Phone verified", account.phoneVerified ? "Yes" : "No"], ["LinkedIn connected", account.linkedinId ? "Yes" : "No"],
    ["Plan", admin ? "Administrator" : account.subscription?.plan?.name ?? "Free"], ["Subscription", account.subscription?.status ?? "None"],
    ["Credits", admin ? "Unlimited" : String(account.profile?.creditBalance ?? 0)], ["Lifetime credits", String(account.profile?.creditsLifetime ?? 0)],
    ["Job matches", String(account._count.matches)], ["Cover letters", String(account._count.coverLetters)],
    ["Resume runs", String(account._count.optimizationRuns)], ["Skills gap reports", String(account._count.skillsGapReports)],
  ];
  return <div className="max-w-6xl mx-auto space-y-6">
    <Link href="/admin/users" className="text-sm text-purple-700 hover:underline">← Back to users</Link>
    <div><h1 className="text-xl font-bold text-gray-900">{account.profile?.fullName ?? account.email}</h1><p className="text-sm text-gray-500">{account.email}</p></div>
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{items.map(([label,value]) => <div key={label} className="bg-white rounded-xl border border-gray-200 p-4"><p className="text-xs text-gray-500">{label}</p><p className="mt-1 font-semibold text-gray-900">{value}</p></div>)}</div>
    <AdminUserActions userId={account.id} email={account.email} name={account.profile?.fullName ?? ""} isAdmin={admin} canEdit={!!account.profile && (!admin || account.id === session.user.id)} canUnban={!!blocked?.blockedBy && !admin} />
    <section className="rounded-xl border border-gray-200 bg-white p-5"><h2 className="font-semibold mb-3">Recent credit activity</h2><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr><th className="p-2">Date</th><th className="p-2">Type</th><th className="p-2">Change</th><th className="p-2">Balance</th></tr></thead><tbody>{ledger.map(row => <tr key={row.id} className="border-t border-gray-100"><td className="p-2">{row.createdAt.toLocaleString()}</td><td className="p-2">{row.type}</td><td className="p-2">{row.amount}</td><td className="p-2">{row.balance}</td></tr>)}</tbody></table></div>{ledger.length === 0 && <p className="text-sm text-gray-500 mt-3">No credit activity.</p>}</section>
    <section className="rounded-xl border border-gray-200 bg-white p-5"><h2 className="font-semibold mb-3">Recent administrative actions</h2>{audit.map(row => <div key={row.id} className="flex justify-between gap-3 border-t border-gray-100 py-2 text-sm"><span>{row.action}</span><span className="text-gray-500">{row.createdAt.toLocaleString()}</span></div>)}{audit.length === 0 && <p className="text-sm text-gray-500">No recorded administrative actions.</p>}</section>
  </div>;
}
