import { getPageSession } from "@/lib/server-session";
import { db } from "@ojp/db";
import { redirect } from "next/navigation";
import ProfileSettings from "@/components/settings/ProfileSettings";

export default async function ProfilePage() {
  const session = await getPageSession();
  if (!session?.user?.id) redirect("/login");

  const profile = await db.userProfile.findUnique({
    where: { userId: session.user.id },
    select: {
      fullName: true,
      headline: true,
      parsedSkills: true,
      targetTitles: true,
      excludedTerms: true,
      minimumSalary: true,
      minimumSalaryCurrency: true,
      preferredLocations: true,
      preferredMode: true,
      rawResumeText: true,
    },
  });

  return (
    <ProfileSettings
      userId={session.user.id}
      email={session.user.email}
      profile={profile ?? null}
    />
  );
}