import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import WorkspaceShell from "@/components/ui/WorkspaceShell";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  return <WorkspaceShell isAdmin adminMode name={session.user.email} header={<span className="pulse-admin-label"><span/>Admin console</span>}>{children}</WorkspaceShell>;
}
