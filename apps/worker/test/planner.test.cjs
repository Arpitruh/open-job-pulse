const {test}=require("node:test");
const assert=require("node:assert/strict");
const {eventData,eventWhere,reminderWhere,sourceDeadlineWhere,reminderState,plannerAction,timelineLabel}=require("../../web/lib/application-planner.ts");
const {buildCalendar}=require("../../web/lib/calendar-export.ts");
const {historicalStageWhere,ratio}=require("../../web/lib/application-analytics.ts");
const now=new Date("2026-12-01T10:00:00Z");
test("planner computes real UTC reminder and validates date bounds",()=>{
 const fields={kind:"INTERVIEW",title:"Round 2",dueAt:"2026-12-01T17:30:00+05:30",durationMinutes:60,reminderMinutes:60,notes:""};
 const parsed=plannerAction.parse({action:"create",matchId:"m",requestId:"9788fb46-99f1-42ba-b1e4-54b5dd6592cb",...fields});
 const data=eventData(parsed,now);
 assert.equal(data.dueAt.toISOString(),"2026-12-01T12:00:00.000Z");
 assert.equal(data.reminderAt.toISOString(),"2026-12-01T11:00:00.000Z");
 assert.equal(eventData({...fields,reminderMinutes:null},now).reminderAt,null);
 assert.throws(()=>eventData({...fields,dueAt:"1900-01-01T00:00:00.000Z"},now));
 assert.equal(plannerAction.safeParse({...parsed,reminderMinutes:30}).success,false);
});
test("reminder states and query are owner scoped and completed events are suppressed",()=>{
 assert.equal(eventWhere("one").jobMatch.userId,"one");
 assert.equal(reminderWhere("one",now).status,"PENDING");
 const event={status:"PENDING",dueAt:"2026-12-01T12:00:00Z",reminderAt:"2026-12-01T09:00:00Z"};
 assert.equal(reminderState(event,now),"Reminder due");
 assert.equal(reminderState({...event,status:"COMPLETED"},now),"Completed");
 assert.equal(reminderState({...event,status:"CANCELLED"},now),"Cancelled");
 assert.equal(reminderState({...event,dueAt:"2026-12-01T09:00:00Z"},now),"Overdue");
 assert.equal(sourceDeadlineWhere("one",now).status,"DISCOVERED");
 assert.equal(sourceDeadlineWhere("one",now).jobListing.OR[0].ownerUserId,"one");
});
test("calendar export preserves UTC, alarm lead, escaping and UTF-8 line folding",()=>{
 const ics=buildCalendar({id:"ev",title:"Interview, round; 2\nATTENDEE:injected",dueAt:new Date("2026-12-01T12:00:00Z"),updatedAt:now,durationMinutes:45,reminderMinutes:1440,
  notes:"हिन्दी".repeat(80),jobMatch:{jobListing:{jobTitle:"Engineer",companyName:"ACME"}}});
 assert.match(ics,/DTSTART:20261201T120000Z\r\nDTEND:20261201T124500Z/);
 assert.match(ics,/TRIGGER:-PT1440M/);
 assert.ok(ics.includes("Interview\\, round\\; 2\\nATTENDEE:injected"));
 assert.ok(!ics.includes("\r\nATTENDEE:injected"));
 assert.ok(ics.split("\r\n").every(line=>Buffer.byteLength(line,"utf8")<=75));
});
test("timeline and historical analytics don't assume skipped stages",()=>{
 assert.equal(timelineLabel("status_change",{from:null,to:"DISCOVERED"}),"Added to tracker · Discovered");
 assert.equal(timelineLabel("planner_completed",{title:"HR round"}),"Completed · HR round");
 assert.equal(timelineLabel("random",null),"Application activity");
 const where=historicalStageWhere("owner","APPLIED","INTERVIEWING");
 assert.equal(where.AND[0].userId,"owner");
 assert.equal(where.AND.length,3);
 assert.equal(where.AND[2].OR[1].activityLog.some.payload.equals,"INTERVIEWING");
 assert.equal(ratio(0,0),null);
 assert.equal(ratio(1,4),25);
});
