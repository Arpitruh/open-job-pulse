import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@ojp/db";
import Link from "next/link";

export default async function AdminAuditPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.role !== "ADMIN") redirect("/dashboard");
  const logs = await db.adminAuditLog.findMany({ take: 100, orderBy: { createdAt: "desc" }, select: { id: true, adminId: true, action: true, targetType: true, targetId: true, createdAt: true } });
  return <div className="max-w-7xl mx-auto space-y-5"><div><h1 className="text-xl font-bold text-gray-900">Audit log</h1><p className="text-sm text-gray-500 mt-1">Latest 100 administrative actions</p></div><div className="overflow-x-auto rounded-xl border border-gray-200 bg-white"><table className="w-full text-left text-sm"><thead className="bg-gray-50 text-gray-500"><tr><th className="p-3">Date</th><th className="p-3">Action</th><th className="p-3">Actor</th><th className="p-3">Target</th></tr></thead><tbody>{logs.map(row => <tr key={row.id} className="border-t border-gray-100"><td className="p-3 whitespace-nowrap">{row.createdAt.toLocaleString()}</td><td className="p-3 font-medium">{row.action}</td><td className="p-3">{row.adminId}</td><td className="p-3">{row.targetType === "user" ? <Link className="text-purple-700 hover:underline" href={"/admin/users/" + row.targetId}>{row.targetId}</Link> : row.targetType + ": " + row.targetId}</td></tr>)}</tbody></table>{logs.length === 0 && <p className="p-5 text-gray-500 text-sm">No audit entries yet.</p>}</div></div>;
}
