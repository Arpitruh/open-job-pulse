function icalText(value: string) {
  return value.replace(/\\/g,"\\\\").replace(/\r\n|\r|\n/g,"\\n").replace(/[,;]/g,char=>"\\"+char).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"");
}
function stamp(value: Date) { return value.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z"); }
function fold(line:string) {
  let result="", size=0;
  for (const ch of line) {
    const bytes=Buffer.byteLength(ch,"utf8");
    if (size+bytes>75) { result+="\r\n "; size=1; }
    result+=ch; size+=bytes;
  }
  return result;
}
export type CalendarEvent = { id:string; title:string; dueAt:Date; updatedAt:Date; durationMinutes:number; reminderMinutes:number|null; notes:string|null; jobMatch:{jobListing:{jobTitle:string;companyName:string}} };
export function buildCalendar(event: CalendarEvent) {
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Open Job Pulse//Application Planner//EN","CALSCALE:GREGORIAN","BEGIN:VEVENT",
    `UID:${icalText(event.id)}@openjobpulse.com`, `DTSTAMP:${stamp(event.updatedAt)}`,`DTSTART:${stamp(event.dueAt)}`,
    `DTEND:${stamp(new Date(event.dueAt.getTime()+event.durationMinutes*60000))}`,
    `SUMMARY:${icalText(event.title+" · "+event.jobMatch.jobListing.companyName)}`,
    `DESCRIPTION:${icalText([event.jobMatch.jobListing.jobTitle,event.notes].filter(Boolean).join("\n"))}`, "STATUS:CONFIRMED"];
  if (event.reminderMinutes !== null) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `TRIGGER:${event.reminderMinutes===0?"PT0M":"-PT"+event.reminderMinutes+"M"}`,`DESCRIPTION:${icalText(event.title)}`,"END:VALARM");
  lines.push("END:VEVENT","END:VCALENDAR");
  return lines.map(fold).join("\r\n")+"\r\n";
}
