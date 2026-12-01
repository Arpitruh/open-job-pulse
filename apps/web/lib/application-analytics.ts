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
