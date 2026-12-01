import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { db, type Prisma } from "@ojp/db";
import { CalendarDays, Bell, Clock, CheckCircle2 } from "lucide-react";
import { trackerWhere } from "@/lib/tracker";
import { eventWhere, reminderWhere, sourceDeadlineWhere, reminderState, timelineLabel, EVENT_LABELS, EVENT_KINDS, type EventKind } from "@/lib/application-planner";
import { LocalDate, PlannerForm, EventActions, PlannerRefresh, type MatchOption } from "@/components/planner/PlannerControls";
const PAGE=25;
const views=["pending","due","completed","cancelled","all"] as const;
const matchSelect={id:true,status:true,jobListing:{select:{jobTitle:true,companyName:true,deadlineAt:true}}} satisfies Prisma.JobMatchSelect;
export default async function PlannerPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const session=await getServerSession(authOptions);
  if(!session?.user?.id) redirect("/login");
  const userId=session.user.id, params=await searchParams,now=new Date();
  const matchId=typeof params.match==="string"&&params.match.length<=100?params.match:undefined;
  const requested=Number(params.page),page=Number.isSafeInteger(requested)?Math.max(1,Math.min(500,requested)):1;
  const view=views.find(v=>v===params.view)??"pending";
  const selected=matchId?await db.jobMatch.findFirst({where:{...trackerWhere(userId),id:matchId},select:matchSelect}):null;
  if(matchId&&!selected) redirect("/planner");
  const selectedId=selected?.id;
  const filter=selectedId?{jobMatchId:selectedId}:{};
  const base={...eventWhere(userId),...filter};
  const where:Prisma.ApplicationEventWhereInput={...base,...(view==="due"?reminderWhere(userId,now):view==="pending"?{status:"PENDING"}:view==="completed"?{status:"COMPLETED"}:view==="cancelled"?{status:"CANCELLED"}:{})};
  const dueWhere={...reminderWhere(userId,now),...filter};
  const sourceWhere={...sourceDeadlineWhere(userId,now),...(selectedId?{id:selectedId}:{})};
  const [matches,events,total,due,upcoming,completed,sourceDeadlines,sourceCount,activity]=await Promise.all([
    db.jobMatch.findMany({where:trackerWhere(userId),orderBy:[{updatedAt:"desc"},{id:"desc"}],take:200,select:matchSelect}),
    db.applicationEvent.findMany({where,orderBy:view==="completed"||view==="cancelled"?[{updatedAt:"desc"},{id:"desc"}]:[{dueAt:"asc"},{id:"asc"}],skip:(page-1)*PAGE,take:PAGE,
      include:{jobMatch:{select:{id:true,status:true,jobListing:{select:{jobTitle:true,companyName:true}}}}}}),
    db.applicationEvent.count({where}),
    db.applicationEvent.count({where:dueWhere}),
    db.applicationEvent.count({where:{...base,status:"PENDING",dueAt:{gt:now}}}),
    db.applicationEvent.count({where:{...base,status:"COMPLETED"}}),
    db.jobMatch.findMany({where:sourceWhere,orderBy:[{jobListing:{deadlineAt:"asc"}},{id:"asc"}],select:matchSelect,take:10}),
    db.jobMatch.count({where:sourceWhere}),
    db.activityEntry.findMany({where:{jobMatch:{...trackerWhere(userId),...(selectedId?{id:selectedId}:{})}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:20,
      select:{id:true,type:true,payload:true,createdAt:true,jobMatch:{select:{id:true,jobListing:{select:{jobTitle:true,companyName:true}}}}}}),
  ]);
  const options:MatchOption[]=(selected&&!matches.some(m=>m.id===selected.id)?[selected,...matches]:matches).map(m=>({id:m.id,title:m.jobListing.jobTitle,company:m.jobListing.companyName,status:m.status,deadlineAt:m.jobListing.deadlineAt?.toISOString()??null}));
  const lastPage=Math.max(1,Math.min(500,Math.ceil(total/PAGE)));
  const href=(v:string,p=1)=>`/planner?${new URLSearchParams({view:v,page:String(p),...(selectedId?{match:selectedId}:{})})}`;
  if(page>lastPage) redirect(href(view,lastPage));
  const initialKind=EVENT_KINDS.find(k=>k===params.kind)??"INTERVIEW";
  return <main className="max-w-6xl mx-auto space-y-5">
    <PlannerRefresh/>
    <header className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs uppercase tracking-widest font-semibold text-blue-600">Application management</p><h1 className="text-2xl font-bold text-gray-900 mt-1">Application planner</h1><p className="text-sm text-gray-500 mt-1">Schedule interviews, application deadlines and follow-ups. Times display in your device's time zone.</p></div><Link href="/kanban" className="rounded-lg px-4 py-2 bg-blue-50 text-sm font-medium text-blue-700">Job board →</Link></header>
    {selected&&<div className="bg-blue-50 rounded-xl p-3 flex flex-wrap justify-between gap-2 items-center text-sm text-blue-900"><span>Showing {selected.jobListing.jobTitle} · {selected.jobListing.companyName}</span><Link href="/planner" className="font-medium hover:underline">Show all applications</Link></div>}
    <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[{label:"Reminders due",count:due,icon:Bell},{label:"Future events",count:upcoming,icon:Clock},{label:"Source deadlines · 7d",count:sourceCount,icon:CalendarDays},{label:"Completed events",count:completed,icon:CheckCircle2}].map(({label,count,icon:Icon})=><div key={label} className="bg-white border rounded-xl p-4"><Icon size={18} className="text-blue-600"/><p className="text-xs text-gray-500 mt-2">{label}</p><p className="text-2xl font-bold text-gray-900">{count}</p></div>)}</section>
    <div className="grid lg:grid-cols-[1fr_340px] gap-5 items-start">
      <section className="min-w-0 space-y-3">
        <nav aria-label="Event filters" className="flex flex-wrap gap-2">{views.map(v=><Link key={v} href={href(v)} aria-current={view===v?"page":undefined} className={`border rounded-lg px-3 py-2 text-xs font-medium capitalize ${v===view?"bg-blue-600 text-white border-blue-600":"bg-white text-gray-600"}`}>{v==="due"?"Reminders due":v}</Link>)}</nav>
        {events.length===0?<div className="p-10 border border-dashed rounded-xl bg-white text-center"><CalendarDays className="mx-auto text-gray-300 mb-3" size={32}/><h2 className="font-semibold text-gray-900">No events in this view</h2><p className="text-sm text-gray-500 mt-1">Use the planner form to schedule your next step.</p></div>:events.map(event=>{
          const state=reminderState(event,now),urgent=state==="Overdue"||state==="Reminder due";const serialized={id:event.id,jobMatchId:event.jobMatchId,kind:event.kind,title:event.title,dueAt:event.dueAt.toISOString(),durationMinutes:event.durationMinutes,reminderMinutes:event.reminderMinutes,reminderAt:event.reminderAt?.toISOString()??null,status:event.status,notes:event.notes,updatedAt:event.updatedAt.toISOString()};
          return <article key={event.id} className={`bg-white border rounded-xl p-4 space-y-3 ${urgent?"border-amber-300":"border-gray-200"}`}>
            <div className="flex flex-wrap justify-between gap-2"><span className="text-xs font-semibold text-blue-700">{EVENT_LABELS[event.kind]}</span><span className={`rounded-full px-2 py-1 text-xs font-medium ${urgent?"bg-amber-50 text-amber-800":state==="Completed"?"bg-green-50 text-green-700":"bg-gray-100 text-gray-600"}`}>{state}</span></div>
            <h2 className="font-bold text-gray-900 break-words">{event.title}</h2><Link className="text-sm text-gray-600 hover:text-blue-700" href={`/kanban?match=${encodeURIComponent(event.jobMatchId)}`}>{event.jobMatch.jobListing.jobTitle} · {event.jobMatch.jobListing.companyName}</Link>
            <p className="text-sm text-gray-600"><LocalDate iso={event.dueAt.toISOString()}/> · {event.durationMinutes} min</p>
            {event.reminderAt&&event.status==="PENDING"&&<p className="text-xs text-gray-500">Reminder: <LocalDate iso={event.reminderAt.toISOString()}/></p>}
            {event.notes&&<p className="text-sm text-gray-600 whitespace-pre-wrap break-words">{event.notes}</p>}
            <EventActions event={serialized}/>
          </article>;
        })}
        <nav className="flex items-center justify-between text-xs text-gray-500"><span>Page {page} of {lastPage} · {total} events</span><div className="flex gap-3">{page>1&&<Link href={href(view,page-1)} className="text-blue-700">Previous</Link>}{page<lastPage&&<Link href={href(view,page+1)} className="text-blue-700">Next</Link>}</div></nav>
        <section className="rounded-xl bg-white border p-4 space-y-3"><h2 className="font-semibold text-gray-900">Application timeline</h2><p className="text-xs text-gray-500">Latest 20 status, note and scheduling changes.</p>{activity.length===0?<p className="text-sm text-gray-400">No activity yet.</p>:<ol className="border-l border-blue-200 ml-1 pl-4 space-y-3">{activity.map(a=><li key={a.id}><p className="text-sm text-gray-800">{timelineLabel(a.type,a.payload)}</p><Link href={`/planner?match=${encodeURIComponent(a.jobMatch.id)}`} className="text-xs text-blue-700">{a.jobMatch.jobListing.jobTitle} · {a.jobMatch.jobListing.companyName}</Link><p className="text-xs text-gray-500"><LocalDate iso={a.createdAt.toISOString()}/></p></li>)}</ol>}</section>
      </section>
      <aside className="space-y-4 min-w-0">
        <section className="bg-white border rounded-xl p-4 space-y-3"><h2 className="font-semibold text-gray-900">Schedule your next step</h2>{options.length?<PlannerForm key={`${selectedId??"all"}-${initialKind}`} matches={options} selectedId={selectedId} initialKind={initialKind as EventKind} prefill={initialKind==="DEADLINE"?selected?.jobListing.deadlineAt?.toISOString():null}/>:<p className="text-sm text-gray-500">Save a job in Discover to start planning. <Link href="/discover" className="text-blue-700 font-medium">Find jobs →</Link></p>}</section>
        <section className="bg-white border rounded-xl p-4 space-y-3"><h2 className="font-semibold text-gray-900">Upcoming source deadlines</h2><p className="text-xs text-gray-500">Disclosed deadlines for discovered jobs in the next 7 days. Verify on the employer’s site.</p>{sourceDeadlines.length?sourceDeadlines.map(m=><div key={m.id} className="border-t pt-2 space-y-1"><p className="text-sm font-medium text-gray-900">{m.jobListing.jobTitle}</p><p className="text-xs text-gray-600">{m.jobListing.companyName} · <LocalDate iso={m.jobListing.deadlineAt!.toISOString()}/></p><Link href={`/planner?match=${encodeURIComponent(m.id)}&kind=DEADLINE`} className="text-xs text-blue-700">Schedule deadline →</Link></div>):<p className="text-sm text-gray-400">No upcoming disclosed deadlines.</p>}{sourceCount>sourceDeadlines.length&&<p className="text-xs text-gray-500">Showing the first {sourceDeadlines.length} deadlines.</p>}</section>
      </aside>
    </div>
  </main>;
}
