// One-time owner-authorized recovery, no credential or hash output.
const {PrismaClient}=require('@prisma/client');
const {hash,verify}=require('argon2');
const crypto=require('node:crypto');
async function main(){
 if(process.env.VERCEL_ENV!=='production')throw Error('Not production');
 for(const k of ['DATABASE_URL','DIRECT_URL']){
  const u=new URL(process.env[k]||'');
  if(u.hostname.replace('-pooler.','.')!=='ep-bold-boat-beh5w7a8.c-9.us-east-2.aws.neon.tech'||u.pathname!=='/neondb'||(u.searchParams.get('schema')||'public')!=='public')throw Error('Wrong database');
 }
 const email=(process.env.ADMIN_EMAIL||'').trim().toLowerCase();
 const password=process.env.ADMIN_RECOVERY_PASSWORD;
 delete process.env.ADMIN_RECOVERY_PASSWORD;
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Invalid configured admin');
 if(typeof password!=='string'||password.length<8||password.length>128||password==='RECOVERY_DISABLED')throw Error('Recovery password missing or invalid');
 const db=new PrismaClient({datasourceUrl:process.env.DIRECT_URL});
 try{
  const result=await db.$transaction(async tx=>{
   const admins=await tx.user.findMany({where:{role:'ADMIN'},select:{id:true,email:true,passwordHash:true}});
   if(admins.length!==1||admins[0].email!==email)throw Error('Admin identity mismatch');
   const user=admins[0];
   const blocked=await tx.blockedIdentity.findUnique({where:{emailHash:crypto.createHash('sha256').update(email).digest('hex')},select:{id:true}});
   if(blocked)throw Error('Account blocked');
   const passwordHash=await hash(password,{memoryCost:65536,timeCost:3,parallelism:4});
   if(!await verify(passwordHash,password))throw Error('Hash validation failed');
   const updated=await tx.user.updateMany({where:{id:user.id,role:'ADMIN',email,passwordHash:user.passwordHash},data:{passwordHash}});
   if(updated.count!==1)throw Error('Account changed concurrently');
   await tx.adminAuditLog.create({data:{adminId:'system:owner-authorized-recovery',action:'ADMIN_PASSWORD_RESET',targetType:'user',targetId:user.id,metadata:{reason:'Owner-authorized one-time recovery'}}});
   const check=await tx.user.findUnique({where:{id:user.id},select:{role:true,passwordHash:true}});
   if(!check||check.role!=='ADMIN'||!await verify(check.passwordHash,password))throw Error('Verification failed');
   return user.id;
  },{isolationLevel:'Serializable',timeout:15000});
  const persisted=await db.user.findUnique({where:{id:result},select:{role:true,passwordHash:true}});
  if(!persisted||persisted.role!=='ADMIN'||!await verify(persisted.passwordHash,password))throw Error('Persisted verification failed');
  console.log('OJP_ADMIN_PASSWORD_RESET_SUCCESS: one admin updated; persisted password hash verified');
 }finally{await db.$disconnect();}
}
main().catch(()=>{console.error('OJP_ADMIN_PASSWORD_RESET_STOP: recovery failed; inspect configuration and retry only after verifying account state');process.exitCode=1;});
