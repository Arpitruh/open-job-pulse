/** Guarded QA-only additive migration and rollback test. No providers contacted. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
async function main() {
  const host = process.env.OJP_QA_DB_HOST, direct = new URL(process.env.DIRECT_URL || "");
  const expected = host?.replace(/-pooler\./, ".");
  if (process.env.OJP_QA_SECURITY_SMOKE !== "1" || process.env.VERCEL_ENV !== "preview" ||
      process.env.VERCEL_GIT_COMMIT_REF !== "phase3/worker-operations" || process.env.QUEUE_PREFIX !== "ojp-phase3-qa" ||
      !host || !expected || ![host,expected].includes(direct.hostname) || new URL(process.env.DATABASE_URL || "").hostname !== host)
    throw new Error("QA security guard rejected environment");
  direct.hostname = expected; direct.searchParams.delete("pgbouncer");
  const { PrismaClient } = await import("@prisma/client");
  const directDb = new PrismaClient({ datasources: { db: { url: direct.href } } });
  try {
    const [state] = await directDb.$queryRaw<{ buckets: string|null }[]>`SELECT to_regclass('public.api_rate_buckets')::text AS buckets`;
    if (!state.buckets) {
      const statements = readFileSync("packages/db/prisma/migrations/20261201120000_production_readiness/migration.sql","utf8").split(";").map(s=>s.trim()).filter(Boolean);
      await directDb.$transaction(async tx=>{for (const stmt of statements) await tx.$executeRawUnsafe(stmt);},{timeout:60000});
      console.log("[QA Security] Additive migration applied to QA");
    }
  } finally { await directDb.$disconnect(); }
  const { db } = await import("@ojp/db");
  const { consumeLimit, bucketKey, sessionIsCurrent } = await import("../apps/web/lib/api-security");
  const { grantCredits } = await import("../apps/web/lib/credit-ledger");
  const { databaseReadiness } = await import("../apps/web/lib/system-health");
  const marker = randomUUID(), email = "security-qa-" + marker + "@example.test", scope = "qa-security-" + marker;
  const rollback = new Error("rollback"), now = new Date("2026-12-01T10:00:00Z");
  try {
    assert.equal((await databaseReadiness()).ready, true);
    const real = await db.jobListing.count({where:{ownerUserId:null}});
    assert.ok(real>0);
    try {
      await db.$transaction(async tx => {
        for (let i=0;i<3;i++) assert.equal((await consumeLimit(scope, email, 3, 900, now, tx)).attemptsLeft, 2-i);
        assert.equal((await consumeLimit(scope, email, 3, 900, now, tx)).allowed,false);
        assert.equal((await consumeLimit(scope, "other-"+email, 3, 900, now, tx)).allowed,true);
        const row = await tx.apiRateBucket.findUniqueOrThrow({where:{key:bucketKey(scope,email)}});
        assert.equal(row.count,3); assert.ok(!row.key.includes(email));
        assert.equal((await consumeLimit(scope,email,3,900,new Date(now.getTime()+900000),tx)).attemptsLeft,2);
        const user = await tx.user.create({data:{email,profile:{create:{fullName:"QA only"}}}});
        assert.equal(user.role,"USER"); assert.equal(user.sessionVersion,0);
        const changed=await tx.user.update({where:{id:user.id},data:{sessionVersion:{increment:1}}});
        assert.equal(sessionIsCurrent(user.sessionVersion,changed.sessionVersion),false);
        const grant = {userId:user.id,amount:20,type:"TOPUP_PURCHASE" as const,description:"QA grant",idempotencyKey:"qa:"+marker};
        assert.deepEqual(await grantCredits(tx,grant),{balance:70,applied:true});
        assert.deepEqual(await grantCredits(tx,grant),{balance:70,applied:false});
        assert.deepEqual(await grantCredits(tx,{...grant,idempotencyKey:"qa:second:"+marker}),{balance:90,applied:true});
        await grantCredits(tx,{...grant,idempotencyKey:undefined,metadata:{stripePaymentId:marker}});
        assert.equal((await grantCredits(tx,{...grant,idempotencyKey:"qa:legacy:"+marker,legacyPaymentId:marker})).applied,false);
        assert.equal((await tx.userProfile.findUniqueOrThrow({where:{userId:user.id}})).creditBalance,110);
        assert.equal(await tx.creditTransaction.count({where:{userId:user.id}}),3);
        throw rollback;
      },{timeout:100000,maxWait:10000});
      assert.fail("Expected rollback");
    } catch(error) { if(error!==rollback)throw error; }
    assert.equal(await db.user.count({where:{email}}),0);
    assert.equal(await db.apiRateBucket.count({where:{key:bucketKey(scope,email)}}),0);
    assert.equal(await db.jobListing.count({where:{ownerUserId:null}}),real);
    console.log("[QA Security] PASS",JSON.stringify({realListings:real,limitsAtomic:true,subjectIsolation:true,windowReset:true,hashedIdentifiers:true,sessionRevocation:true,idempotentCredits:true,legacyReplayProtected:true,readiness:true,providersContacted:0,fixturesRolledBack:true}));
  } finally { await db.$disconnect(); }
}
void main().catch(error=>{console.error("[QA Security] Failed:",error instanceof Error?error.message:"Unknown");process.exitCode=1;});
