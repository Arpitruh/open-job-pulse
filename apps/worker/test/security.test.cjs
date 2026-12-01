const {test}=require("node:test");
const assert=require("node:assert/strict");
const {bucketKey,sessionIsCurrent,envelopeError,apiPolicy,clientSubject,requestOrigin}=require("../../web/lib/api-security.ts");
const origin="https://qa.example.test";
test("request envelope rejects cross-origin writes and oversized or invalid bodies",()=>{
 const check=(headers,path="/api/planner",method="POST")=>envelopeError(method,path,origin,new Headers(headers));
 assert.equal(check({origin}),null);
 assert.equal(check({origin:"https://other.example.test"}),403);
 assert.equal(check({"sec-fetch-site":"same-site"}),403);
 assert.equal(check({origin:"null"}),403);
 assert.equal(check({"content-length":"102401"}),413);
 assert.equal(check({"content-length":"-1"}),413);
 assert.equal(check({"content-type":"multipart/form-data","content-length":"2000000"}),null);
 assert.equal(check({origin:"https://stripe.com"},"/api/webhooks/stripe"),null);
 assert.equal(check({origin:"https://other.example.test"},"/api/health/live","GET"),null);
});
test("rate limit routes separate costly and public operations",()=>{
 assert.equal(apiPolicy("/api/auth/register","POST").public,true);
 assert.equal(apiPolicy("/api/auth/callback/credentials","POST"),null);
 assert.equal(apiPolicy("/api/auth/phone/verify-otp","POST").limit,10);
 assert.equal(apiPolicy("/api/admin/credits/grant","POST").scope,"admin");
 assert.equal(apiPolicy("/api/profile/resume","POST").limit,5);
 assert.equal(apiPolicy("/api/health/ready","GET"),null);
 assert.equal(apiPolicy("/api/webhooks/stripe","POST"),null);
});
test("HMAC keys hide identities and scope each subject",()=>{
 const key=bucketKey("login","person@example.test","test-only");
 assert.match(key,/^[0-9a-f]{64}$/);
 assert.notEqual(key,bucketKey("recovery","person@example.test","test-only"));
 assert.notEqual(key,bucketKey("login","person2@example.test","test-only"));
 assert.notEqual(key,bucketKey("login","person@example.test","different-secret"));
});
test("expired and pre-migration sessions do not pass version checks",()=>{
 assert.equal(sessionIsCurrent(undefined,0),false);
 assert.equal(sessionIsCurrent("0",0),false);
 assert.equal(sessionIsCurrent(0,0),true);
 assert.equal(sessionIsCurrent(0,1),false);
});
test("untrusted forwarded IP is ignored",()=>{
 const old=process.env.VERCEL;
 try{delete process.env.VERCEL; assert.equal(clientSubject(new Headers({"x-forwarded-for":"1.2.3.4","x-vercel-forwarded-for":"1.2.3.4"})),"unknown");
 process.env.VERCEL="1";assert.equal(clientSubject(new Headers({"x-vercel-forwarded-for":"1.2.3.4"})),"1.2.3.4");
 assert.equal(clientSubject(new Headers({"x-vercel-forwarded-for":"1.2.3.4, 5.6.7.8"})),"unknown");
 }finally{if(old===undefined)delete process.env.VERCEL;else process.env.VERCEL=old;}
});

test("same-origin browser writes follow the request Host, not the internal Next URL",()=>{
 const headers=new Headers({host:"127.0.0.1:3782",origin:"http://127.0.0.1:3782"});
 const target=requestOrigin(new URL("http://localhost:3782"),headers);
 assert.equal(target,"http://127.0.0.1:3782");
 assert.equal(envelopeError("POST","/api/auth/register",target,headers),null);
});
