import type { Prisma } from "@ojp/db";
import { trackerWhere } from "./tracker";
type Stage = "APPLIED" | "INTERVIEWING" | "OFFER_RECEIVED";
/** Count recorded historical stage evidence, not inferred progression. */
export function stageEvidence(stage: Stage): Prisma.JobMatchWhereInput {
  return { OR: [
    { status: stage },
    ...(stage==="APPLIED" ? [{ appliedAt: { not:null } }] : []),
    { activityLog:{some:{type:"status_change",payload:{path:["to"],equals:stage}}} },
  ] };
}
export function historicalStageWhere(userId: string, ...stages: Stage[]): Prisma.JobMatchWhereInput {
  return { AND: [trackerWhere(userId),...stages.map(stageEvidence)] };
}
export function ratio(part: number, total: number) { return total>0 ? Math.round(part/total*100) : null; }

export type PipelineSummary = {
  total:number; recentCount:number; average:number|null; counts:Partial<Record<import("./tracker").MatchStatus,number>>;
  applied:number; interviewed:number; offered:number; interviewsAmongApplied:number; offersAmongInterviews:number; recentlyApplied:number;
};

/** A single owner-scoped scan with aggregated historical evidence and stage counts. */
export async function loadPipelineSummary(database: Pick<Prisma.TransactionClient,"$queryRaw">, userId:string, since:Date, now:Date):Promise<PipelineSummary> {
  const [result] = await database.$queryRaw<PipelineSummary[]>`
    WITH scoped AS (
      SELECT m.id,m.status,m."createdAt",m."appliedAt",m."similarityScore",m."scoreBreakdown"
      FROM job_matches m JOIN job_listings j ON j.id=m."jobListingId"
      WHERE m."userId"=${userId} AND (j."ownerUserId" IS NULL OR j."ownerUserId"=${userId})
    ), history AS (
      SELECT h."jobMatchId", bool_or(h.payload->>'to'='APPLIED') AS applied,
        bool_or(h.payload->>'to'='INTERVIEWING') AS interviewed, bool_or(h.payload->>'to'='OFFER_RECEIVED') AS offered
      FROM activity_entries h JOIN scoped s ON s.id=h."jobMatchId"
      WHERE h.type='status_change' GROUP BY h."jobMatchId"
    ), evidence AS (
      SELECT s.*, (s.status='APPLIED' OR s."appliedAt" IS NOT NULL OR coalesce(h.applied,false)) AS applied,
        (s.status='INTERVIEWING' OR coalesce(h.interviewed,false)) AS interviewed,
        (s.status='OFFER_RECEIVED' OR coalesce(h.offered,false)) AS offered
      FROM scoped s LEFT JOIN history h ON h."jobMatchId"=s.id
    ), grouped AS (
      SELECT status,count(*)::int AS n FROM scoped GROUP BY status
    )
    SELECT count(*)::int AS total,
      (count(*) FILTER (WHERE "createdAt">=${since}))::int AS "recentCount",
      (avg("similarityScore") FILTER (WHERE coalesce("scoreBreakdown"->>'unscored','false')<>'true'
        AND coalesce("scoreBreakdown"->>'blocked','false')<>'true'))::double precision AS average,
      coalesce((SELECT jsonb_object_agg(status::text,n) FROM grouped),'{}'::jsonb) AS counts,
      (count(*) FILTER (WHERE applied))::int AS applied,
      (count(*) FILTER (WHERE interviewed))::int AS interviewed,
      (count(*) FILTER (WHERE offered))::int AS offered,
      (count(*) FILTER (WHERE applied AND interviewed))::int AS "interviewsAmongApplied",
      (count(*) FILTER (WHERE interviewed AND offered))::int AS "offersAmongInterviews",
      (count(*) FILTER (WHERE "appliedAt">=${since} AND "appliedAt"<=${now}))::int AS "recentlyApplied"
    FROM evidence
  `;
  if(!result) throw new Error("Pipeline aggregate unavailable");
  return result;
}
