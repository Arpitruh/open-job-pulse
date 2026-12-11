// One-time owner-authorized recovery. Never print reset URLs or secret values.
const {PrismaClient}=require('@prisma/client');
const crypto=require('node:crypto');
async function main(){
 if(process.env.VERCEL_ENV!=='production')throw Error('Not production');
 for(const k of ['DATABASE_URL','DIRECT_URL']){
  const u=new URL(process.env[k]||'');
  if(u.hostname.replace('-pooler.','.')!=='ep-bold-boat-beh5w7a8.c-9.us-east-2.aws.neon.tech'||u.pathname!=='/neondb'||(u.searchParams.get('schema')||'public')!=='public')throw Error('Wrong database');
 }
 const email=(process.env.ADMIN_EMAIL||'').trim().toLowerCase();
 const secret=process.env.PASSWORD_RESET_SECRET||process.env.NEXTAUTH_SECRET;
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!secret||!process.env.RESEND_API_KEY||!process.env.RESEND_FROM_EMAIL)throw Error('Fallback provider or recovery configuration missing');
 const origin=new URL(process.env.NEXTAUTH_URL||'');
 if(origin.origin!=='https://open-job-pulse.vercel.app')throw Error('Unexpected reset origin');
 const db=new PrismaClient({datasourceUrl:process.env.DIRECT_URL});
 try{
  const admins=await db.user.findMany({where:{role:'ADMIN'},select:{id:true,email:true,passwordHash:true}});
  if(admins.length!==1||admins[0].email.toLowerCase()!==email)throw Error('Admin identity not unique or not configured');
  const user=admins[0];
  if(await db.blockedIdentity.findUnique({where:{emailHash:crypto.createHash('sha256').update(email).digest('hex')},select:{id:true}}))throw Error('Account blocked');
  const payload=Buffer.from(JSON.stringify({userId:user.id,expires:Date.now()+15*60_000})).toString('base64url');
  const signature=crypto.createHmac('sha256',secret).update(payload+'.'+(user.passwordHash||'')).digest('hex');
  const url=new URL('/reset-password',origin);
  url.searchParams.set('token',payload+'.'+signature);
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.RESEND_FROM_EMAIL,to:[user.email],subject:'Reset your Open Job Pulse password',text:'Reset your password using this link (expires in 15 minutes): '+url.toString()+'\nIf you did not request this, ignore this email.'}),redirect:'error',signal:AbortSignal.timeout(20000)});
  console.log('OJP_RESEND_HTTP:',response.status);
  if(!response.ok)throw Error('Fallback email provider rejected the request');
  console.log('OJP_RECOVERY_EMAIL_ACCEPTED: check designated admin mailbox');
 }finally{await db.$disconnect();}
}
main().catch(e=>{console.error('OJP_RECOVERY_STOP:',e instanceof Error && !/postgres(?:ql)?:\/\//i.test(e.message)?e.message.split('\n')[0]:'Recovery failed');process.exitCode=1;});
