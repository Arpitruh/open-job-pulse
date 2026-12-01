/** Isolated QA-only additive indexes and rollback fixtures. No providers contacted. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
async function main() {
  const host=process.env.OJP_QA_DB_HOST,direct=new URL(process.env.DIRECT_URL||""),expected=host?.replace(/-pooler\./,".");
  if(process.env.OJP_QA_PERFORMANCE_SMOKE!=="1"||process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="phase3/worker-operations"||
    process.env.QUEUE_PREFIX!=="ojp-phase3-qa"||!host||!expected||![host,expected].includes(direct.hostname)||new URL(process.env.DATABASE_URL||"").hostname!==host)
    throw new Error("QA performance guard rejected environment");
  direct.hostname=expected;direct.searchParams.delete("pgbouncer");
  const {PrismaClient}=await import("@prisma/client"), directDb=new PrismaClient({datasources:{db:{url:direct.href}}});
  const indexes=["job_matches_userId_updatedAt_id_idx","job_matches_userId_createdAt_id_idx","activity_entries_jobMatchId_type_createdAt_idx","activity_entries_jobMatchId_createdAt_idx"];
  try{
    const state=await directDb.$queryRaw<{name:string}[]>`SELECT indexname AS name FROM pg_indexes WHERE schemaname='public'`;
    const present=indexes.filter(name=>state.some(row=>row.name===name));
    if(present.length===0){
      const statements=readFileSync("packages/db/prisma/migrations/20261201121000_performance_ux/migration.sql","utf8").split(";").map(x=>x.trim()).filter(Boolean);
      await directDb.$transaction(async tx=>{for(const statement of statements)await tx.$executeRawUnsafe(statement);},{timeout:60000});
      console.log("[QA Performance] Four additive indexes applied to QA");
    }else assert.equal(present.length,indexes.length,"Partial existing migration");
    const check=await directDb.$queryRaw<{name:string}[]>`SELECT indexname AS name FROM pg_indexes WHERE schemaname='public'`;
    assert.ok(indexes.every(name=>check.some(row=>row.name===name)));
  }finally{await directDb.$disconnect();}
  const {db}=await import("@ojp/db");
  const {loadBoardMatches,loadBoardDetail}=await import("../apps/web/lib/board-data");
  const {loadPipelineSummary,historicalStageWhere}=await import("../apps/web/lib/application-analytics");
  const {trackerSelection,trackerWhere}=await import("../apps/web/lib/tracker");
  const {visibleCards,CARD_BATCH}=await import("../apps/web/lib/board-state");
  const marker=randomUUID(),email="performance-qa-"+marker+"@example.test",otherEmail="other-"+email;
  const rollback=new Error("rollback"), now=new Date(),since=new Date(now.getTime()-30*86400000);
  const real=await db.jobListing.count({where:{ownerUserId:null}});
  let report:object|undefined;
  try{
    assert.ok(real>0);
    try{
      await db.$transaction(async tx=>{
        const workspace=await tx.workspace.findUniqueOrThrow({where:{slug:"qa-preview-discovery-check"}});
        const owner=await tx.user.create({data:{email}}),other=await tx.user.create({data:{email:otherEmail}});
        const statuses=["DISCOVERED","APPLIED","INTERVIEWING","OFFER_RECEIVED","REJECTED","ARCHIVED"] as const;
        const descriptions="Frontend engineering role, React, TypeScript and backend API integrations. ".repeat(140);
        const ids=Array.from({length:33},(_,i)=>marker+"-listing-"+i);
        await tx.jobListing.createMany({data:ids.map((id,i)=>({
          id, contentHash:id,companyName:"QA Fixture",jobTitle:"Frontend Engineer "+i,locationRaw:"Noida",workMode:"HYBRID",
          sourcePortal:"Manual",descriptionRaw:descriptions,applyUrl:"https://example.test/"+id,ownerUserId:i===32?other.id:owner.id,
        }))});
        const matchIds=ids.map((_,i)=>marker+"-match-"+i);
        await tx.jobMatch.createMany({data:ids.map((id,i)=>({id:matchIds[i],workspaceId:workspace.id,userId:owner.id,jobListingId:id,
          similarityScore:0.7,status:i<24?"DISCOVERED":statuses[(i-24)%statuses.length],
          notes:"Private QA notes ".repeat(120),scoreBreakdown:i===31?{unscored:true}:{version:2,matched:["React","TypeScript"],penalised:[]},
          appliedAt:i===27?now:null,createdAt:new Date(now.getTime()-i*1000),updatedAt:new Date(now.getTime()-i*1000),
        }))});
        const history=matchIds.slice(24,32).flatMap((id,i)=>[
          {jobMatchId:id,type:"status_change",payload:{to:"APPLIED",changedAt:now.toISOString()}},
          ...(i%2===0?[{jobMatchId:id,type:"status_change",payload:{to:"INTERVIEWING"}},{jobMatchId:id,type:"status_change",payload:{to:"INTERVIEWING"}}]:[]),
          ...(i%3===0?[{jobMatchId:id,type:"status_change",payload:{to:"OFFER_RECEIVED"}}]:[]),
        ]);
        await tx.activityEntry.createMany({data:history});
        await tx.coverLetter.create({data:{userId:owner.id,jobMatchId:matchIds[0],tone:"professional",length:"medium",openingStyle:"achievement",content:"QA only",aiModel:"fixture",creditsCharged:0}});
        const old=await tx.jobMatch.findMany({where:trackerWhere(owner.id),orderBy:[{updatedAt:"desc"},{id:"desc"}],select:trackerSelection});
        const compact=await loadBoardMatches(tx,owner.id);
        assert.equal(compact.length,32);assert.deepEqual(compact.map(x=>x.id),old.map(x=>x.id));
        assert.equal(compact[0].hasNotes,true);assert.equal(compact[0].hasCoverLetter,true);
        assert.equal(await loadBoardDetail(tx,other.id,matchIds[0]),null);
        assert.equal(await loadBoardDetail(tx,owner.id,matchIds[32]),null);
        assert.equal((await loadBoardMatches(tx,other.id)).length,0);
        const detail=await loadBoardDetail(tx,owner.id,matchIds[0]);assert.equal(detail?.jobListing.descriptionRaw,descriptions);
        assert.ok(detail?.notes&&detail.coverLetters.length===1);
        assert.equal(visibleCards(compact.filter(x=>x.status==="DISCOVERED"),CARD_BATCH).length,20);
        const baselineBytes=Buffer.byteLength(JSON.stringify(old)),summaryBytes=Buffer.byteLength(JSON.stringify(compact));
        assert.ok(summaryBytes<baselineBytes/4,"Expected at least 75% reduction on fixture");
        const aggregate=await loadPipelineSummary(tx,owner.id,since,now);
        const expectedCounts=Object.fromEntries((await tx.jobMatch.groupBy({by:["status"],where:trackerWhere(owner.id),_count:{_all:true}})).map(x=>[x.status,x._count._all]));
        assert.equal(aggregate.total,32);assert.deepEqual(aggregate.counts,expectedCounts);
        assert.equal(aggregate.recentCount,await tx.jobMatch.count({where:{...trackerWhere(owner.id),createdAt:{gte:since}}}));
        for (const [key,stages] of [
          ["applied",["APPLIED"]],["interviewed",["INTERVIEWING"]],["offered",["OFFER_RECEIVED"]],
          ["interviewsAmongApplied",["APPLIED","INTERVIEWING"]],["offersAmongInterviews",["INTERVIEWING","OFFER_RECEIVED"]],
        ] as const) assert.equal(aggregate[key],await tx.jobMatch.count({where:historicalStageWhere(owner.id,...stages)}),key);
        assert.equal(aggregate.recentlyApplied,await tx.jobMatch.count({where:{...trackerWhere(owner.id),appliedAt:{gte:since,lte:now}}}));
        assert.ok(Math.abs((aggregate.average??0)-0.7)<1e-9);
        const empty=await loadPipelineSummary(tx,other.id,since,now);assert.deepEqual(empty.counts,{});assert.equal(empty.total,0);assert.equal(empty.average,null);
        report={realListings:real,fixtureMatches:compact.length,baselineBytes,summaryBytes,reductionPercent:Math.round((1-summaryBytes/baselineBytes)*100),initialCardsPerStage:20,ownerIsolation:true,detailAvailable:true,analyticsParity:true,indexes:indexes.length,fixturesRolledBack:true,providersContacted:0};
        throw rollback;
      },{timeout:100000,maxWait:10000});
      assert.fail("Expected rollback");
    }catch(error){if(error!==rollback)throw error;}
    assert.equal(await db.user.count({where:{email:{in:[email,otherEmail]}}}),0);
    assert.equal(await db.jobListing.count({where:{id:{startsWith:marker}}}),0);
    assert.equal(await db.jobListing.count({where:{ownerUserId:null}}),real);
    console.log("[QA Performance] PASS",JSON.stringify(report));
  }finally{await db.$disconnect();}
}
void main().catch(error=>{console.error("[QA Performance] Failed:",error instanceof Error?error.message:"Unknown");process.exitCode=1;});
