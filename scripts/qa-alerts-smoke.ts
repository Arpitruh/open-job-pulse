/** Apply additive alert schema only in isolated QA; rollback all fixtures and use
 * a fake provider (never call notification service, Telegram, or Redis). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

async function main() {
  const host = process.env.OJP_QA_DB_HOST;
  const direct = new URL(process.env.DIRECT_URL || "");
  const expectedDirectHost = host?.replace(/-pooler\./, ".");
  if (process.env.OJP_QA_ALERTS_SMOKE !== "1" || process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !== "phase3/worker-operations" || process.env.QUEUE_PREFIX !== "ojp-phase3-qa" ||
    !host || !expectedDirectHost || ![host,expectedDirectHost].includes(direct.hostname) ||
    new URL(process.env.DATABASE_URL || "").hostname !== host) throw new Error("QA alert guard rejected environment");
  direct.hostname = expectedDirectHost;
  direct.searchParams.delete("pgbouncer");
  const { PrismaClient } = await import("@prisma/client");
  const directDb = new PrismaClient({ datasources: { db: { url: direct.href } } });
  try {
    const [state] = await directDb.$queryRaw<{alerts: string | null; batches: string | null}[]>`
      SELECT to_regclass('public.job_alerts')::text AS alerts, to_regclass('public.email_digest_batches')::text AS batches
    `;
    if (!state.alerts && !state.batches) {
      const statements = readFileSync("packages/db/prisma/migrations/20261201114000_job_alerts/migration.sql", "utf8").split(";").map(s=>s.trim()).filter(Boolean);
      await directDb.$transaction(async tx => { for (const stmt of statements) await tx.$executeRawUnsafe(stmt); }, { timeout: 60000 });
      console.log("[QA Alerts] Additive migration applied to QA");
    } else assert.ok(state.alerts && state.batches,"Partial migration");
  } finally { await directDb.$disconnect(); }
  const { db } = await import("@ojp/db");
  const { scanSavedSearch, scanProfileAlerts } = await import("../apps/worker/src/lib/job-alerts");
  const { deliverEmailDigest } = await import("../apps/worker/src/lib/email-digest");
  const { readFilters } = await import("../packages/queue/src/discovery-filters");
  const { inboxWhere, enabledSearchReset } = await import("../packages/queue/src/alerts");
  const { prepareFitProfile, scoreJobFit } = await import("../packages/queue/src/job-fit");
  const token = randomUUID(), email = `alert-qa-${token}@example.test`;
  const now = new Date(), since = new Date(now.getTime()-10000), newer = new Date(now.getTime()-5000);
  const rollback = new Error("rollback alert fixtures");
  let report: object | undefined;
  try {
    const real = await db.jobListing.count({ where: { ownerUserId: null } });
    try {
      await db.$transaction(async tx => {
        const workspace = await tx.workspace.findUniqueOrThrow({ where: { slug: "qa-preview-discovery-check" } });
        const user = await tx.user.create({ data: {email,profileAlertSince:since} });
        const other = await tx.user.create({ data: { email: "other-"+email } });
        const title = "QA alert engineer "+token;
        const company = "QA employer "+token;
        const profile = await tx.userProfile.create({ data: { userId:user.id, fullName:"QA alerts", targetTitles:[title], preferredMode:"REMOTE", emailDigest:"daily" } });
        const make = (label: string, extra: object = {}) => tx.jobListing.create({data:{
          contentHash: token+label, companyName:company,companyKey:company.toLowerCase(),jobTitle:title,locationRaw:"Noida, India",sourcePortal:"QA fixture",
          descriptionRaw:"Test alert only",applyUrl:`https://example.org/${token}/${label}`,workMode:"REMOTE",discoveredAt:newer,lastSeenAt:now,currency:null,...extra,
        }});
        const good=await make("good"), profileOnly=await make("profile",{companyName:"Other QA",companyKey:"other qa"});
        await make("old",{discoveredAt:new Date(since.getTime()-1000)});
        await make("private",{ownerUserId:other.id});
        await make("flagged",{isFlagged:true});
        await make("expired",{deadlineAt:new Date(now.getTime()-1)});
        await make("stale",{lastSeenAt:new Date(now.getTime()-40*86400000)});
        const filters=readFilters({ title, company,region:"NCR",stale:"1" });
        const a=await tx.savedSearch.create({data:{name:"First QA search",userId:user.id,filters,...enabledSearchReset(true,since)}});
        const b=await tx.savedSearch.create({data:{name:"Overlapping QA search",userId:user.id,filters,...enabledSearchReset(true,since)}});
        assert.equal(await scanSavedSearch(tx,a.id,now),1);
        assert.equal(await scanSavedSearch(tx,a.id,now),0);
        assert.equal(await scanSavedSearch(tx,b.id,now),0);
        assert.equal(await scanProfileAlerts(tx,user.id,now),1);
        assert.equal(await scanProfileAlerts(tx,user.id,now),0);
        assert.equal(await tx.jobAlert.count({where:inboxWhere(user.id)}),2);
        assert.equal(await tx.jobAlert.count({where:inboxWhere(other.id)}),0);
        const first=await tx.jobAlert.findFirstOrThrow({where:{userId:user.id,jobListingId:good.id}});
        assert.equal((await tx.jobAlert.updateMany({where:{...inboxWhere(other.id),id:first.id,readAt:null},data:{readAt:now}})).count,0);
        assert.equal((await tx.jobAlert.updateMany({where:{...inboxWhere(user.id),id:first.id,readAt:null},data:{readAt:now}})).count,1);
        await tx.savedSearch.update({where:{id:a.id},data:enabledSearchReset(false,now)});
        assert.equal(await scanSavedSearch(tx,a.id,now),0);
        await tx.user.update({where:{id:user.id},data:{profileAlertSince:null}});
        assert.equal(await scanProfileAlerts(tx,user.id,now),0);

        for (const job of [good,profileOnly]) {
          const fit=scoreJobFit(prepareFitProfile(profile),job);
          await tx.jobMatch.create({data:{workspaceId:workspace.id,userId:user.id,jobListingId:job.id,similarityScore:fit.score!,scoreBreakdown:fit.breakdown,
            createdAt:newer,activityLog:{create:{type:"status_change",payload:{autoMatched:true}}}}});
        }
        const requests:Array<{idempotencyKey:string;payloadData:object}>=[];
        const fake = async (request: {idempotencyKey:string;payloadData:Record<string,string|number>;recipient:string;templateId:string}) => {
          requests.push({idempotencyKey:request.idempotencyKey,payloadData:request.payloadData});
          if (requests.length===1) throw new Error("simulated ambiguous timeout");
          return {notificationId:"fake-only",status:"queued"};
        };
        const data={userId:user.id,digestType:"daily" as const};
        await assert.rejects(deliverEmailDigest(tx,data,fake,now),/simulated ambiguous timeout/);
        assert.equal(await tx.emailDigestBatch.count({where:{userId:user.id,status:"pending"}}),1);
        assert.equal(await deliverEmailDigest(tx,data,fake,now),"accepted");
        assert.equal(requests.length,2);
        assert.deepEqual(requests[0],requests[1],"Retry must reuse immutable payload and key");
        assert.equal(await deliverEmailDigest(tx,data,fake,now),"empty");
        assert.equal(requests.length,2);
        assert.equal(await tx.notificationLog.count({where:{userId:user.id,delivered:false,channel:"email"}}),1);
        assert.equal(await tx.emailDigestBatch.count({where:{userId:user.id,status:"accepted"}}),1);
        await tx.userProfile.update({where:{userId:user.id},data:{emailDigest:"none"}});
        assert.equal(await deliverEmailDigest(tx,data,fake,now),"empty");
        assert.equal(requests.length,2);
        report={realListings:real,uniqueAlerts:2,overlapDuplicates:0,privateStaleFlaggedExpiredExcluded:true,readOwnerScope:true,pausedAlerts:true,
          fakeProviderCalls:2,retrySamePayloadAndKey:true,acceptedDigestLogs:1,optOutRespected:true,externalMessages:0,fixturesRolledBack:true};
        throw rollback;
      },{timeout:90000,maxWait:10000});
      assert.fail("Rollback expected");
    } catch(error){if(error!==rollback) throw error;}
    assert.equal(await db.user.count({where:{email:{in:[email,"other-"+email]}}}),0);
    assert.equal(await db.jobListing.count({where:{ownerUserId:null}}),real);
    console.log("[QA Alerts] PASS",JSON.stringify(report));
  } finally { await db.$disconnect(); }
}
void main().catch(error=>{console.error("[QA Alerts] Failed:",error instanceof Error?error.message:"Unknown");process.exitCode=1;});
