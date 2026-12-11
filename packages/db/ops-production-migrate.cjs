// One-time, guarded production migration operation. Never log URLs, user data or secrets.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { PrismaClient } = require('@prisma/client');
const names = ['20261103084100_init','20261201060000_job_listing_apply_url_index','20261211090000_stripe_webhook_events','20261211120000_free_tier_scraper_approval_reminders_webhooks','20261211130000_ashby_adapter','20261211140000_api_rate_buckets','20261211150000_discovery'];
const target = 'ep-bold-boat-beh5w7a8.c-9.us-east-2.aws.neon.tech';
function guard() {
  if (process.env.VERCEL_ENV !== 'production') throw Error('Not the production environment');
  for (const key of ['DATABASE_URL','DIRECT_URL']) {
    const u = new URL(process.env[key] || '');
    if (u.hostname.replace('-pooler.','.') !== target || u.pathname !== '/neondb' || (u.searchParams.get('schema') || 'public') !== 'public') throw Error('Production database target did not match');
  }
  const dirs = fs.readdirSync('prisma/migrations',{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort();
  if (JSON.stringify(dirs) !== JSON.stringify(names)) throw Error('Migration list changed');
}
function cli(args) { execFileSync('npx',['--no-install','prisma',...args],{stdio:'inherit'}); }
const norm = x => x.replace(/"/g,'').replace(/\s+/g,' ').trim().toLowerCase();
const typeNorm = x => norm(x).replace(/^timestamp\((\d+)\)$/, 'timestamp($1) without time zone');
const readSql = name => fs.readFileSync(path.join('prisma/migrations',name,'migration.sql'),'utf8').replace(/\r/g,'').replace(/^\s*--[^\n]*$/gm,'');
function expected(sql) {
  const out=[];
  const add=(kind,key,extra={})=>out.push({kind,key,...extra});
  const col=(table,name,def)=>{
    const t=def.replace(/,\s*$/,'').trim();
    add('column',table+'.'+name,{type:typeNorm(t.split(/\s+(?:NOT NULL|DEFAULT)\b/i)[0]),notnull:/\bNOT NULL\b/i.test(t)});
  };
  for(const m of sql.matchAll(/CREATE EXTENSION IF NOT EXISTS "([^"]+)"/g))add('extension',m[1]);
  for(const m of sql.matchAll(/CREATE TYPE "([^"]+)" AS ENUM \(([^)]+)\)/g))add('enum',m[1],{labels:[...m[2].matchAll(/'([^']+)'/g)].map(x=>x[1])});
  for(const m of sql.matchAll(/ALTER TYPE "([^"]+)" ADD VALUE '([^']+)'/g))add('label',m[1]+'.'+m[2],{typeName:m[1],label:m[2]});
  for(const m of sql.matchAll(/CREATE TABLE "([^"]+)" \(([\s\S]*?)\n\);/g)){
    add('table',m[1]);
    for(const l of m[2].split('\n')){
      const c=l.match(/^\s*"([^"]+)"\s+(.+)$/);if(c)col(m[1],c[1],c[2]);
      const k=l.match(/CONSTRAINT "([^"]+)" PRIMARY KEY \(([^)]+)\)/);if(k)add('constraint',m[1]+'.'+k[1],{def:'PRIMARY KEY ('+k[2]+')'});
    }
  }
  for(const m of sql.matchAll(/ALTER TABLE "([^"]+)" ([\s\S]*?);/g)){
    for(const c of m[2].matchAll(/ADD COLUMN\s+"([^"]+)"\s+([^\n,;]+)/g))col(m[1],c[1],c[2]);
    const k=m[2].match(/ADD CONSTRAINT "([^"]+)" (.+)/);if(k)add('constraint',m[1]+'.'+k[1],{def:k[2]});
  }
  for(const m of sql.matchAll(/CREATE (UNIQUE )?INDEX (?:IF NOT EXISTS )?"([^"]+)"\s+ON "([^"]+)"\s*(?:USING (\w+)\s*)?\(([^)]+)\)/g)){
    add('index',m[2],{unique:!!m[1],table:m[3],method:m[4]||'btree',columns:norm(m[5])});
  }
  if(!out.length)throw Error('Unexpected empty migration');
  return out;
}
async function catalog(db) {
  const q=s=>db.$queryRawUnsafe(s);
  const [tables,columns,enums,exts,idx,cons] = await Promise.all([
    q("SELECT tablename AS name FROM pg_tables WHERE schemaname='public'"),
    q("SELECT c.relname AS t,a.attname AS c,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS nn FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped AND c.relkind IN ('r','p')"),
    q("SELECT t.typname AS name,e.enumlabel AS label FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public'"),
    q("SELECT extname AS name FROM pg_extension"),
    q("SELECT i.relname AS name,t.relname AS t,a.amname AS method,x.indisunique AS uniq,x.indisvalid AS valid,x.indisready AS ready,pg_get_indexdef(i.oid) AS def FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_am a ON a.oid=i.relam WHERE n.nspname='public'"),
    q("SELECT c.relname AS t,k.conname AS name,pg_get_constraintdef(k.oid) AS def,k.convalidated AS valid FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'")
  ]);
  return {tables:new Set(tables.map(x=>x.name)),columns:new Map(columns.map(x=>[x.t+'.'+x.c,x])),enums,exts:new Set(exts.map(x=>x.name)),idx:new Map(idx.map(x=>[x.name,x])),cons:new Map(cons.map(x=>[x.t+'.'+x.name,x]))};
}
function state(o,c) {
  if(o.kind==='table')return c.tables.has(o.key)?'ok':'missing';
  if(o.kind==='extension')return c.exts.has(o.key)?'ok':'missing';
  if(o.kind==='column'){const x=c.columns.get(o.key);return !x?'missing':typeNorm(x.type)===o.type&&x.nn===o.notnull?'ok':'mismatch';}
  if(o.kind==='enum'){const labels=c.enums.filter(x=>x.name===o.key).map(x=>x.label);return !labels.length?'missing':o.labels.every(l=>labels.includes(l))?'ok':'mismatch';}
  if(o.kind==='label')return c.enums.some(x=>x.name===o.typeName&&x.label===o.label)?'ok':'missing';
  if(o.kind==='constraint'){const x=c.cons.get(o.key);const clean=s=>norm(s).replace(/\bpublic\./g,'').replace(/\s*,\s*/g,',').replace(/ on update (cascade|set null|set default|restrict|no action) on delete (cascade|set null|set default|restrict|no action)$/,' on delete $2 on update $1');return !x?'missing':x.valid&&clean(x.def)===clean(o.def)?'ok':'mismatch';}
  if(o.kind==='index'){const x=c.idx.get(o.key);if(!x)return'missing';const cols=norm(x.def).match(/\(([^)]+)\)$/)?.[1];return x.valid&&x.ready&&x.t===o.table&&x.method===o.method&&x.uniq===o.unique&&cols?.replace(/\s*,\s*/g,',')===o.columns.replace(/\s*,\s*/g,',')?'ok':'mismatch';}
  throw Error('Unknown object type');
}
async function adminSummary(db) {
  const email=(process.env.ADMIN_EMAIL||'').trim().toLowerCase();
  const [count]=await db.$queryRawUnsafe('SELECT count(*)::int AS users, count(*) FILTER (WHERE role::text = \'ADMIN\')::int AS admins FROM public.users');
  const rows=email?await db.$queryRawUnsafe('SELECT role::text AS role, "passwordHash" IS NOT NULL AS has_password, "linkedinId" IS NOT NULL AS has_linkedin, "linkedinId" = \'admin-seed-linkedin-id\' AS placeholder FROM public.users WHERE lower(email)=$1',email):[];
  console.log('Account check (no email or credential values):',JSON.stringify({users:count.users,admins:count.admins,configuredAdminEmail:!!email,matchingAccounts:rows}));
  return {count,rows};
}
async function main() {
  guard();
  const db=new PrismaClient({datasourceUrl:process.env.DIRECT_URL});
  try{
    const before=await catalog(db);
    const history=before.tables.has('_prisma_migrations')?await db.$queryRawUnsafe('SELECT migration_name,finished_at IS NOT NULL AS finished,rolled_back_at IS NOT NULL AS rolled_back FROM public._prisma_migrations'):[];
    if(history.some(x=>!x.finished&&!x.rolled_back))throw Error('Unfinished migration exists; no changes made');
    const applied=new Set(history.filter(x=>x.finished&&!x.rolled_back).map(x=>x.migration_name));
    if([...applied].some(n=>!names.includes(n)))throw Error('Unknown migration history; no changes made');
    const mark=[], pending=[], missingVectorIndexes=[];
    let blocked=false;
    for(const n of names){
      const objects=expected(readSql(n));
      const missing=objects.filter(x=>state(x,before)==='missing');
      const mismatch=objects.filter(x=>state(x,before)==='mismatch');
      const present=objects.length-missing.length-mismatch.length;
      console.log('Preflight',n,JSON.stringify({applied:applied.has(n),present,total:objects.length,missing:missing.map(x=>x.kind+':'+x.key),mismatch:mismatch.map(x=>x.kind+':'+x.key)}));
      if(mismatch.length){for(const o of mismatch)if(o.kind==='constraint')console.log('Constraint definition:',o.key,JSON.stringify({expected:o.def,actual:before.cons.get(o.key)?.def}));blocked=true;continue;}
      if(applied.has(n)){if(missing.length)blocked=true;continue;}
      if(n===names[0]){const onlyVector=missing.every(o=>o.kind==='index'&&o.method==='hnsw');if(!onlyVector)blocked=true;else{missingVectorIndexes.push(...missing);mark.push(n);}continue;}
      if(!missing.length){if(n===names[6]){blocked=true;console.log('Discovery objects already exist; backfill must be reviewed separately');}else mark.push(n);}
      else if(present===0)pending.push(n);
      else {blocked=true;console.log('Partial migration; no automated reconciliation');}
    }
    if(before.tables.has('users'))await adminSummary(db);
    if(blocked)throw Error('Preflight did not pass; no migrations written');
    // Restore only the four exact, reviewed HNSW indexes missing from the baseline.
    const [sizes]=await db.$queryRawUnsafe('SELECT (SELECT count(*)::int FROM public.user_profiles) AS profiles,(SELECT count(*)::int FROM public.job_listings) AS listings');
    console.log('Index build preflight row counts',JSON.stringify(sizes));
    if(missingVectorIndexes.length && (sizes.profiles>10000 || sizes.listings>25000))throw Error('Vector index creation needs a separate maintenance window');
    const indexSql=readSql(names[0]);
    for(const o of missingVectorIndexes){
      const matches=[...indexSql.matchAll(/CREATE INDEX IF NOT EXISTS "[^"]+"\s+ON "[^"]+" USING hnsw \([^;]+\);/g)];
      const stmt=matches.find(m=>m[0].includes('"'+o.key+'"'))?.[0];
      if(!stmt)throw Error('Expected vector index statement not found');
      console.log('Creating reviewed missing index',o.key);
      await db.$executeRawUnsafe(stmt.replace('CREATE INDEX IF NOT EXISTS','CREATE INDEX CONCURRENTLY IF NOT EXISTS'));
    }
    const reconciled=await catalog(db);
    if(expected(readSql(names[0])).some(o=>state(o,reconciled)!=='ok'))throw Error('Baseline still differs after index reconciliation');
    console.log('Guard passed; baselining/reconciling',JSON.stringify(mark),'deploying',JSON.stringify(pending));
    for(const n of mark)cli(['migrate','resolve','--applied',n]);
    cli(['migrate','deploy']);
    cli(['migrate','status']);
    const after=await catalog(db);
    const unresolved=names.flatMap(n=>expected(readSql(n)).filter(o=>state(o,after)!=='ok').map(o=>n+':'+o.key));
    if(unresolved.length){console.log('Postflight differences',JSON.stringify(unresolved));throw Error('Postflight schema check failed');}
    const summary=await adminSummary(db);
    console.log('OJP_MIGRATION_SUCCESS: all seven migrations verified');
    // Provision only the server-configured admin if there is no admin and no
    // account already bound to that email. No password, fake identity, or
    // session token is generated. The normal reset flow proves mailbox control.
    const email=(process.env.ADMIN_EMAIL||'').trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email==='your-admin@email.com')throw Error('Configured admin email is invalid');
    const crypto=require('node:crypto');
    const emailHash=crypto.createHash('sha256').update(email).digest('hex');
    if(summary.count.admins===0 && summary.rows.length===0){
      await db.$transaction(async tx=>{
        const adminCount=await tx.user.count({where:{role:'ADMIN'}});
        const matches=await tx.user.count({where:{email:{equals:email,mode:'insensitive'}}});
        const blocked=await tx.blockedIdentity.findUnique({where:{emailHash},select:{id:true}});
        if(adminCount!==0||matches!==0||blocked)throw Error('Admin provisioning precondition changed; no account created');
        const admin=await tx.user.create({data:{email,role:'ADMIN',passwordHash:null,profile:{create:{fullName:'Admin',creditBalance:50,creditsLifetime:50}}},select:{id:true}});
        await tx.creditTransaction.create({data:{userId:admin.id,type:'TRIAL_GRANT',amount:50,balance:50,description:'Free account starter credit grant'}});
        const workspace=await tx.workspace.create({data:{name:'Admin Workspace',slug:admin.id+'-workspace'},select:{id:true}});
        await tx.workspaceMember.create({data:{workspaceId:workspace.id,userId:admin.id,role:'owner'}});
      },{isolationLevel:'Serializable'});
      console.log('OJP_ADMIN_PROVISIONED: configured admin created; no password set');
    }else if(summary.count.admins===0 && summary.rows.length===1 && summary.rows[0].role==='USER' && !summary.rows[0].has_linkedin){
      // Owner explicitly designated the exact configured email after confirming
      // the account exists. Preserve all data and the current password hash.
      await db.$transaction(async tx=>{
        const adminCount=await tx.user.count({where:{role:'ADMIN'}});
        const matches=await tx.user.findMany({where:{email:{equals:email,mode:'insensitive'}},select:{id:true,role:true,linkedinId:true}});
        const blocked=await tx.blockedIdentity.findUnique({where:{emailHash},select:{id:true}});
        if(adminCount!==0||matches.length!==1||matches[0].role!=='USER'||matches[0].linkedinId!==null||blocked)throw Error('Admin promotion precondition changed; no account changed');
        const updated=await tx.user.updateMany({where:{id:matches[0].id,role:'USER',linkedinId:null},data:{role:'ADMIN'}});
        if(updated.count!==1)throw Error('Admin promotion did not match one account');
        await tx.adminAuditLog.create({data:{adminId:'system:owner-authorized-recovery',action:'ADMIN_ROLE_GRANTED',targetType:'user',targetId:matches[0].id,metadata:{previousRole:'USER',newRole:'ADMIN',reason:'Owner-designated admin recovery'}}});
      },{isolationLevel:'Serializable'});
      console.log('OJP_ADMIN_PROMOTED: existing configured account promoted; password and data preserved');
    }else if(summary.rows.length!==1||summary.rows[0].role!=='ADMIN'){
      throw Error('Admin account target is ambiguous; no account changes made');
    }else console.log('OJP_ADMIN_EXISTS: configured admin already present; no account changes made');
    const checked=await adminSummary(db);
    if(checked.rows.length!==1||checked.rows[0].role!=='ADMIN')throw Error('Configured admin not verified');
    const origin='https://open-job-pulse.vercel.app';
    const ready=await fetch(origin+'/api/health/ready',{cache:'no-store',signal:AbortSignal.timeout(15000),redirect:'error'});
    console.log('OJP_READY_HTTP:',ready.status);
    if(ready.status!==200)throw Error('Production readiness check failed; no reset email requested');
    const reset=await fetch(origin+'/api/auth/forgot-password',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({email}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(85000)});
    console.log('OJP_RESET_HTTP:',reset.status);
    if(!reset.ok)throw Error('Recovery request failed; inspect production runtime logs');
    console.log('OJP_RESET_REQUEST_ACCEPTED: confirm mail delivery in runtime logs or inbox');
  }finally{await db.$disconnect();}
}
main().catch(e=>{console.error('OJP_OPERATION_STOP:',e instanceof Error && !/postgres(?:ql)?:\/\//i.test(e.message)?e.message.split('\n')[0]:'Operation failed');process.exitCode=1;});
