import type { Prisma } from "@ojp/db";
import type { MatchStatus } from "./tracker";
import { fitLabel } from "@ojp/queue/src/job-fit";
import { trackerSelection, trackerWhere } from "./tracker";

export interface BoardMatch {
  id: string;
  status: MatchStatus;
  similarityScore: number;
  fit: string;
  hasNotes: boolean;
  hasCoverLetter: boolean;
  createdAt: string;
  updatedAt: string;
  jobListing: {
    companyName: string; jobTitle: string; locationRaw: string; workMode: string;
    baseSalaryMin: number | null; baseSalaryMax: number | null; currency: string | null; applyUrl: string;
  };
}
type Row = Omit<BoardMatch, "fit" | "createdAt" | "updatedAt" | "jobListing"> & BoardMatch["jobListing"] & {
  createdAt: Date; updatedAt: Date; scoreFlags: unknown;
};

/** One compact, owner-scoped list query; do not transfer job bodies, notes or activity history. */
export async function loadBoardMatches(database: Pick<Prisma.TransactionClient, "$queryRaw">, userId: string): Promise<BoardMatch[]> {
  const rows = await database.$queryRaw<Row[]>`
    SELECT m.id, m.status::text AS status, m."similarityScore", m."createdAt", m."updatedAt",
      coalesce(m.notes,'') <> '' AS "hasNotes",
      EXISTS (SELECT 1 FROM cover_letters c WHERE c."jobMatchId"=m.id AND c."userId"=${userId}) AS "hasCoverLetter",
      jsonb_build_object('version',m."scoreBreakdown"->'version','blocked',m."scoreBreakdown"->'blocked','unscored',m."scoreBreakdown"->'unscored') AS "scoreFlags",
      j."companyName",j."jobTitle",j."locationRaw",j."workMode"::text AS "workMode",j."baseSalaryMin",j."baseSalaryMax",j.currency,j."applyUrl"
    FROM job_matches m JOIN job_listings j ON j.id=m."jobListingId"
    WHERE m."userId"=${userId} AND (j."ownerUserId" IS NULL OR j."ownerUserId"=${userId})
    ORDER BY m."updatedAt" DESC, m.id DESC
  `;
  return rows.map(r => ({
    id:r.id,status:r.status,similarityScore:r.similarityScore,fit:fitLabel(r.similarityScore,r.scoreFlags),
    hasNotes:r.hasNotes,hasCoverLetter:r.hasCoverLetter,createdAt:r.createdAt.toISOString(),updatedAt:r.updatedAt.toISOString(),
    jobListing:{companyName:r.companyName,jobTitle:r.jobTitle,locationRaw:r.locationRaw,workMode:r.workMode,
      baseSalaryMin:r.baseSalaryMin,baseSalaryMax:r.baseSalaryMax,currency:r.currency,applyUrl:r.applyUrl},
  }));
}

export async function loadBoardDetail(database: Pick<Prisma.TransactionClient, "jobMatch">, userId: string, id: string) {
  return database.jobMatch.findFirst({where:{...trackerWhere(userId),id},select:{...trackerSelection,coverLetters:{...trackerSelection.coverLetters,where:{userId}}}});
}
