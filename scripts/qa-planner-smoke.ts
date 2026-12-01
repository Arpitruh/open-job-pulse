/** QA-only migration and rollback test. No external calendar or messaging. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
async function main(){
 const host=process.env.OJP_QA_DB_HOST,direct=new URL(process.env.DIRECT_URL||"");
 const expected=host?.replace(/-pooler\./,".");
 if(process.env.OJP_QA_PLANNER_SMOKE!=="1"||process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="phase3/worker-operations"||
 process.env.QUEUE_PREFIX!=="ojp-phase3-qa"||!host||!expected||![host,expected].includes(direct.hostname)||new URL(process.env.DATABASE_URL||"").hostname!==host)throw new Error("QA planner guard rejected environment");
 direct.hostname=expected;direct.searchParams.delete("pgbouncer");
 const {PrismaClient}=await import("@prisma/client");
 const directDb=new PrismaClient({datasources:{db:{url:direct.href}}});
 try{
   const [state]=await directDb.$queryRaw<{events:string|null}[]>`SELECT to_regclass('public.application_events')::text AS events`;
   if(!state.events){
     const stmts=readFileSync("packages/db/prisma/migrations/20261201115000_application_planner/migration.sql","utf8").split(";").map(s=>s.trim()).filter(Boolean);
     await directDb.$transaction(async tx=>{for(const stmt of stmts)await tx.$executeRawUnsafe(stmt);},{timeout:60000});
     console.log("[QA Planner] Additive migration applied to QA");
   }
 }finally{await directDb.$disconnect();}
 const {db}=await import("@ojp/db");
 const {mutatePlanner,plannerAction,eventWhere,reminderWhere,sourceDeadlineWhere,reminderState,timelineLabel}=await import("../apps/web/lib/application-planner");
 const {historicalStageWhere}=await import("../apps/web/lib/application-analytics");
 const {buildCalendar}=await import("../apps/web/lib/calendar-export");
 const {changeTrackerStatus}=await import("../apps/web/lib/tracker");
 const token=randomUUID(),email=`planner-qa-${token}@example.test`,now=new Date(),rollback=new Error("rollback");
 let report:object|undefined;
 try{
   const real=await db.jobListing.count({where:{ownerUserId:null}});
   assert.ok(real>0);
   try{
     await db.$transaction(async tx=>{
       const workspace=await tx.workspace.findUniqueOrThrow({where:{slug:"qa-preview-discovery-check"}});
       const owner=await tx.user.create({data:{email}}),other=await tx.user.create({data:{email:"other-"+email}});
       const listing=await tx.jobListing.findFirstOrThrow({where:{ownerUserId:null,isFlagged:false,deadlineAt:null}});
       const match=await tx.jobMatch.create({data:{workspaceId:workspace.id,userId:owner.id,jobListingId:listing.id,similarityScore:0,status:"DISCOVERED"}});
       const deadline=new Date(now.getTime()+2*86400000);
       const manual=await tx.jobListing.create({data:{contentHash:token,companyName:"QA Fixture",jobTitle:"Deadline",locationRaw:"Noida",sourcePortal:"Manual",descriptionRaw:"QA only",workMode:"UNKNOWN",applyUrl:"https://example.org/qa/"+token,ownerUserId:owner.id,deadlineAt:deadline}});
       const manualMatch=await tx.jobMatch.create({data:{workspaceId:workspace.id,userId:owner.id,jobListingId:manual.id,similarityScore:0,status:"DISCOVERED"}});
       assert.equal(await tx.jobMatch.count({where:sourceDeadlineWhere(owner.id,now)}),1);
       assert.equal(await tx.jobMatch.count({where:sourceDeadlineWhere(other.id,now)}),0);
       const input=plannerAction.parse({action:"create",matchId:match.id,requestId:randomUUID(),kind:"INTERVIEW",title:"Technical Round",dueAt:new Date(now.getTime()+30*60000).toISOString(),durationMinutes:60,reminderMinutes:60,notes:"QA event only"});
       assert.equal((await mutatePlanner(tx,other.id,input,now)).status,"missing");
       const created=await mutatePlanner(tx,owner.id,input,now);
       assert.ok(created.status==="ok"&&created.changed);
       const repeated=await mutatePlanner(tx,owner.id,input,now);
       assert.ok(repeated.status==="ok"&&!repeated.changed&&repeated.event.id===created.event.id);
       assert.equal(await tx.applicationEvent.count({where:eventWhere(owner.id)}),1);
       assert.equal(await tx.applicationEvent.count({where:eventWhere(other.id)}),0);
       assert.equal(await tx.applicationEvent.count({where:reminderWhere(owner.id,now)}),1);
       assert.equal(reminderState(created.event,now),"Reminder due");
       const ics=buildCalendar({...created.event,jobMatch:{jobListing:listing}});
       assert.ok(ics.includes("BEGIN:VEVENT")&&ics.includes("TRIGGER:-PT60M"));
       const change=plannerAction.parse({...input,action:"reschedule",id:created.event.id,revision:created.event.updatedAt.toISOString(),dueAt:new Date(now.getTime()+3*3600000).toISOString()});
       assert.equal((await mutatePlanner(tx,other.id,change,now)).status,"missing");
       const updated=await mutatePlanner(tx,owner.id,change,now);
       assert.ok(updated.status==="ok"&&updated.changed);
       assert.equal(await tx.applicationEvent.count({where:reminderWhere(owner.id,now)}),0);
       assert.equal((await mutatePlanner(tx,owner.id,change,now)).status,"conflict");
       const complete=plannerAction.parse({action:"complete",id:updated.event.id,revision:updated.event.updatedAt.toISOString()});
       const completed=await mutatePlanner(tx,owner.id,complete,now);
       assert.ok(completed.status==="ok"&&completed.event.status==="COMPLETED");
       assert.equal((await mutatePlanner(tx,owner.id,complete,now)).status,"conflict");
       const follow=plannerAction.parse({...input,action:"create",requestId:randomUUID(),matchId:manualMatch.id,kind:"FOLLOW_UP"});
       const followResult=await mutatePlanner(tx,owner.id,follow,now);
       assert.ok(followResult.status==="ok");
       const cancel=plannerAction.parse({action:"cancel",id:followResult.event.id,revision:followResult.event.updatedAt.toISOString()});
       const cancelled=await mutatePlanner(tx,owner.id,cancel,now);
       assert.ok(cancelled.status==="ok"&&cancelled.event.status==="CANCELLED");
       assert.equal(await tx.applicationEvent.count({where:reminderWhere(owner.id,now)}),0);
       await changeTrackerStatus(tx,owner.id,match.id,"APPLIED",now);
       await changeTrackerStatus(tx,owner.id,match.id,"INTERVIEWING",now);
       await changeTrackerStatus(tx,owner.id,match.id,"REJECTED",now);
       assert.equal(await tx.jobMatch.count({where:historicalStageWhere(owner.id,"APPLIED","INTERVIEWING")}),1);
       assert.equal(await tx.jobMatch.count({where:historicalStageWhere(owner.id,"INTERVIEWING","OFFER_RECEIVED")}),0);
       const timeline=await tx.activityEntry.findMany({where:{jobMatchId:match.id}});
       assert.equal(timeline.filter(a=>a.type.startsWith("planner_")).length,3);
       assert.ok(timeline.some(a=>timelineLabel(a.type,a.payload)==="Completed · Technical Round"));
       report={realListings:real,createdEvents:2,idempotentReplay:true,crossUserDenied:true,sourceDeadlineVerified:true,reminderLifecycle:true,staleRevisionRejected:true,calendarExport:true,historyAfterRejection:true,timelineEntries:timeline.length,externalMessages:0,fixturesRolledBack:true};
       throw rollback;
     },{timeout:100000,maxWait:10000});
     assert.fail("Expected rollback");
   }catch(error){if(error!==rollback)throw error;}
   assert.equal(await db.user.count({where:{email:{in:[email,"other-"+email]}}}),0);
   assert.equal(await db.jobListing.count({where:{ownerUserId:null}}),real);
   console.log("[QA Planner] PASS",JSON.stringify(report));
 }finally{await db.$disconnect();}
}
void main().catch(error=>{console.error("[QA Planner] Failed:",error instanceof Error?error.message:"Unknown");process.exitCode=1;});
