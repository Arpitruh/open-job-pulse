const {test}=require("node:test");
const assert=require("node:assert/strict");
const {visibleCards,CARD_BATCH,applyBoardSnapshot,mergeBoardMatches}=require("../../web/lib/board-state.ts");
const {loadBoardMatches,loadBoardDetail}=require("../../web/lib/board-data.ts");
const {loadPipelineSummary}=require("../../web/lib/application-analytics.ts");
function card(id,updatedAt="2026-12-01T12:00:00.000Z",notes=false) {
 return {id,updatedAt,createdAt:updatedAt,status:"DISCOVERED",similarityScore:0.7,fit:"70% estimated fit",hasNotes:notes,hasCoverLetter:false,
 jobListing:{companyName:"Fixture",jobTitle:"Engineer",locationRaw:"Noida",workMode:"HYBRID",baseSalaryMin:null,baseSalaryMax:null,currency:null,applyUrl:"https://example.org/job"}};
}
test("initial rendering is bounded while a deep-linked card remains accessible",()=>{
 const cards=Array.from({length:130},(_,i)=>card(String(i)));
 assert.equal(visibleCards(cards,CARD_BATCH).length,20);
 assert.equal(visibleCards(cards,CARD_BATCH,"100").at(-1).id,"100");
 assert.equal(visibleCards(cards,40).length,40);
 assert.equal(cards.length,130);
});
test("stale refresh and mutations preserve current status and note indicator",()=>{
 const a=card("a"), current=applyBoardSnapshot(a,{id:"a",status:"APPLIED",updatedAt:"2026-12-01T12:01:00.000Z",notes:"note"});
 assert.equal(current.hasNotes,true);assert.equal(current.status,"APPLIED");
 assert.strictEqual(mergeBoardMatches([current],[a])[0],current);
 assert.strictEqual(applyBoardSnapshot(current,{id:"a",status:"REJECTED",updatedAt:a.updatedAt,notes:null}),current);
 const stable=[current];assert.strictEqual(mergeBoardMatches(stable,[{...current}]),stable);
 const newCover={...current,hasCoverLetter:true};assert.strictEqual(mergeBoardMatches(stable,[newCover])[0],newCover);
});
test("board summary SQL scopes to owner and excludes detail payload fields",async()=>{
 const date=new Date("2026-12-01T12:00:00Z");
 const row={...card("test"),...card("test").jobListing,createdAt:date,updatedAt:date,scoreFlags:{version:2},secret:"never serialise"};
 let query;
 const result=await loadBoardMatches({$queryRaw:async(strings,...values)=>{query=strings.join("?");assert.ok(values.every(v=>v==="owner"));return [row];}},"owner");
 assert.match(query,/m\."userId"=\?/);assert.match(query,/j\."ownerUserId" IS NULL OR j\."ownerUserId"=\?/);
 assert.ok(!query.includes("descriptionRaw"));assert.equal(result[0].fit,"70% estimated fit");
 assert.ok(!("secret" in result[0]) && !("notes" in result[0]) && !("scoreBreakdown" in result[0]));
});
test("detail query enforces owner and match id",async()=>{
 let args;await loadBoardDetail({jobMatch:{findFirst:async a=>{args=a;return null;}}},"owner","match");
 assert.equal(args.where.userId,"owner");assert.equal(args.where.id,"match");assert.equal(args.where.jobListing.OR[1].ownerUserId,"owner");assert.equal(args.select.coverLetters.where.userId,"owner");
});
test("pipeline aggregate uses a single owner-scoped query and distinct matched-stage evidence",async()=>{
 const expected={total:0,counts:{},recentCount:0,average:null,applied:0,interviewed:0,offered:0,interviewsAmongApplied:0,offersAmongInterviews:0,recentlyApplied:0};
 let calls=0;
 const actual=await loadPipelineSummary({$queryRaw:async(strings,...values)=>{calls++;const query=strings.join("?");assert.match(query,/GROUP BY h\."jobMatchId"/);assert.match(query,/WHERE m\."userId"=\?/);assert.equal(values[0],"owner");return [expected];}},"owner",new Date(),new Date());
 assert.equal(calls,1);assert.deepEqual(actual,expected);
});
