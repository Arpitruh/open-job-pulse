import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { redirect } from "next/navigation";
import ProfileSettings from "@/components/settings/ProfileSettings";
import DataPrivacySettings from "@/components/settings/DataPrivacySettings";

export default async function ProfilePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");

  const account = await db.user.findUnique({
    where: { id: session.user.id },
    select: { email: true, passwordHash: true },
  });

  const profile = await db.userProfile.findUnique({
    where: { userId: session.user.id },
    select: {
      fullName: true,
      headline: true,
      parsedSkills: true,
      targetTitles: true,
      excludedTerms: true,
      minimumSalary: true,
      preferredMode: true,
      rawResumeText: true,
    },
  });

  return (
    <div className="space-y-6">
      <ProfileSettings
        userId={session.user.id}
        email={session.user.email}
        profile={profile ?? null}
      />
      <div className="max-w-2xl mx-auto">
        <DataPrivacySettings email={account?.email ?? session.user.email} hasPassword={!!account?.passwordHash} />
      </div>
    </div>
  );
}