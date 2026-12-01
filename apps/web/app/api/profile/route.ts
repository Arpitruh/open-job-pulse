import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { z } from "zod";
import { SALARY_CURRENCIES } from "@ojp/queue/src/job-fit";
import { queueProfileRematch } from "@/lib/discovery-queue";

const UpdateSchema = z.object({
  fullName: z.string().min(1).max(100),
  headline: z.string().max(200).optional(),
  minimumSalary: z.number().int().min(0).max(2147483647).optional().nullable(),
  minimumSalaryCurrency: z.enum(SALARY_CURRENCIES).optional(),
  preferredLocations: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  preferredMode: z.enum(["REMOTE", "HYBRID", "ON_SITE"]),
  parsedSkills: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
  targetTitles: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
  excludedTerms: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
});

export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: z.infer<typeof UpdateSchema>;
  try {
    body = UpdateSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const profile = await db.$transaction(async tx => {
    const saved = await tx.userProfile.upsert({
      where: { userId: session.user.id },
      update: {
        fullName: body.fullName,
        headline: body.headline,
        minimumSalary: body.minimumSalary,
        minimumSalaryCurrency: body.minimumSalaryCurrency,
        preferredLocations: body.preferredLocations,
        preferredMode: body.preferredMode,
        parsedSkills: body.parsedSkills,
        targetTitles: body.targetTitles,
        excludedTerms: body.excludedTerms,
      },
      create: {
        userId: session.user.id,
        fullName: body.fullName,
        headline: body.headline,
        minimumSalary: body.minimumSalary,
        minimumSalaryCurrency: body.minimumSalaryCurrency,
        preferredLocations: body.preferredLocations,
        preferredMode: body.preferredMode,
        parsedSkills: body.parsedSkills,
        targetTitles: body.targetTitles,
        excludedTerms: body.excludedTerms,
      },
    });

    await tx.$executeRaw`UPDATE user_profiles SET "profileVector384" = NULL, "profileVector1536" = NULL WHERE "userId" = ${session.user.id}`;
    return saved;
  });
  const matchingQueued = await queueProfileRematch(session.user.id, profile.updatedAt);
  return NextResponse.json({ success: true, matchingQueued });
}