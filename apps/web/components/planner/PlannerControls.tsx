"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus, Check, X, Pencil } from "lucide-react";
import { EVENT_KINDS, EVENT_LABELS, type EventKind } from "@/lib/application-planner-shared";

export type MatchOption={id:string;title:string;company:string;status:string;deadlineAt:string|null};
export type PlannerEvent={id:string;jobMatchId:string;kind:EventKind;title:string;dueAt:string;durationMinutes:number;reminderMinutes:number|null;reminderAt:string|null;status:string;notes:string|null;updatedAt:string};
const field="w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";
const label="block text-xs font-medium text-gray-700 space-y-1";
function localValue(iso:string|null|undefined) {
  if (!iso) return "";
  const d=new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const pad=(n:number)=>String(n).padStart(2,"0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function LocalDate({iso}:{iso:string}) {
  const [display,setDisplay]=useState("");
  useEffect(()=>{const date=new Date(iso);setDisplay(new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(date));},[iso]);
  return <time dateTime={iso}>{display || iso.slice(0,16).replace("T"," ")+" UTC"}</time>;
}
export function PlannerRefresh() {
  const router=useRouter();
  useEffect(()=>{
    const refresh=()=>{if(document.visibilityState==="visible") router.refresh();};
    const timer=window.setInterval(refresh,60000);
    window.addEventListener("focus",refresh);
    return()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[router]);
  return null;
}
async function request(body:Record<string,unknown>) {
  const response=await fetch("/api/planner",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const result=await response.json();
  if(!response.ok) throw new Error(result.error||"Unable to save event");
  return result;
}
export function PlannerForm({matches,selectedId,initialKind="INTERVIEW",prefill,event,onClose}:{matches:MatchOption[];selectedId?:string;initialKind?:EventKind;prefill?:string|null;event?:PlannerEvent;onClose?:()=>void}) {
  const router=useRouter();
  const [kind,setKind]=useState<EventKind>(event?.kind??initialKind);
  const [matchId,setMatchId]=useState(event?.jobMatchId??selectedId??matches[0]?.id??"");
  const [due,setDue]=useState("");
  const [busy,setBusy]=useState(false);
  const key=useRef<string|null>(null), pending=useRef(false);
  useEffect(()=>{setDue(localValue(event?.dueAt??prefill));},[event?.dueAt,prefill]);
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(pending.current) return;
    const form=e.currentTarget, data=new FormData(form), date=new Date(due);
    if(!Number.isFinite(date.getTime())||localValue(date.toISOString())!==due) {toast.error("Choose a valid local date and time.");return;}
    pending.current=true;setBusy(true);
    try {
      key.current??=crypto.randomUUID();
      const fields={kind,title:String(data.get("title")||"").trim()||EVENT_LABELS[kind],dueAt:date.toISOString(),
        durationMinutes:Number(data.get("duration")),reminderMinutes:data.get("reminder")==="none"?null:Number(data.get("reminder")),notes:String(data.get("notes")||"")};
      await request(event?{action:"reschedule",id:event.id,revision:event.updatedAt,...fields}:{action:"create",matchId,requestId:key.current,...fields});
      window.dispatchEvent(new Event("ojp-planner-changed"));
      toast.success(event?"Event updated":"Event scheduled");key.current=null;
      if(!event){form.reset();setDue("");}onClose?.();router.refresh();
    } catch(error){toast.error(error instanceof Error?error.message:"Unable to save event");}
    finally{pending.current=false;setBusy(false);}
  }
  return <form onSubmit={submit} className="space-y-3">
    {!event && <label className={label}>Tracked job<select required aria-label="Tracked job" className={field} value={matchId} onChange={e=>setMatchId(e.target.value)}><option value="" disabled>Select a tracked job</option>{matches.map(m=><option key={m.id} value={m.id}>{m.title} · {m.company}</option>)}</select></label>}
    <div className="grid sm:grid-cols-2 gap-3">
      <label className={label}>Event type<select className={field} value={kind} onChange={e=>setKind(e.target.value as EventKind)}>{EVENT_KINDS.map(k=><option value={k} key={k}>{EVENT_LABELS[k]}</option>)}</select></label>
      <label className={label}>Title (optional)<input name="title" className={field} maxLength={120} defaultValue={event?.title??""} placeholder={EVENT_LABELS[kind]}/></label>
    </div>
    <label className={label}>Date and time · your device's local time<input required className={field} type="datetime-local" value={due} onChange={e=>setDue(e.target.value)}/></label>
    <div className="grid grid-cols-2 gap-3">
      <label className={label}>Duration<select name="duration" className={field} defaultValue={event?.durationMinutes??30}>{[15,30,45,60,90,120,180,240,480].map(n=><option value={n} key={n}>{n} minutes</option>)}</select></label>
      <label className={label}>Remind me<select name="reminder" className={field} defaultValue={event ? event.reminderMinutes??"none" : 60}><option value="none">No advance reminder</option><option value="0">At event time</option><option value="15">15 min before</option><option value="60">1 hour before</option><option value="1440">1 day before</option><option value="2880">2 days before</option><option value="10080">1 week before</option></select></label>
    </div>
    <label className={label}>Notes / meeting details (optional)<textarea className={field} name="notes" rows={3} maxLength={2000} defaultValue={event?.notes??""} placeholder="Interview round, meeting link, what to follow up on…"/></label>
    <div className="flex gap-2"><button type="submit" disabled={busy||(!event&&!matchId)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-sm font-semibold text-white"><CalendarPlus size={16}/>{busy?"Saving…":event?"Save changes":"Schedule event"}</button>{onClose&&<button type="button" onClick={onClose} disabled={busy} className="px-3 py-2 border rounded-lg text-sm">Cancel edit</button>}</div>
    {!event&&<p className="text-xs text-gray-500">In-app reminders appear while using Open Job Pulse. Download an .ics file for your calendar's own alerts.</p>}
  </form>;
}
export function EventActions({event}:{event:PlannerEvent}) {
  const [editing,setEditing]=useState(false);
  const [busy,setBusy]=useState(false);
  const router=useRouter();
  async function act(action:"complete"|"cancel") {
    if(busy)return;setBusy(true);
    try {await request({action,id:event.id,revision:event.updatedAt});window.dispatchEvent(new Event("ojp-planner-changed"));toast.success(action==="complete"?"Event completed":"Event cancelled");router.refresh();}
    catch(error){toast.error(error instanceof Error?error.message:"Could not update event");router.refresh();}
    finally{setBusy(false);}
  }
  if(event.status!=="PENDING")return null;
  if(editing)return <div className="mt-3 p-3 border rounded-lg"><PlannerForm event={event} matches={[]} onClose={()=>setEditing(false)}/></div>;
  return <div className="flex flex-wrap gap-2 items-center">
    <button disabled={busy} onClick={()=>void act("complete")} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-green-50 text-green-700 text-xs font-medium disabled:opacity-50"><Check size={14}/> Complete</button>
    <button disabled={busy} onClick={()=>setEditing(true)} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border text-xs font-medium"><Pencil size={14}/> Edit</button>
    <button disabled={busy} onClick={()=>void act("cancel")} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border text-xs text-gray-600"><X size={14}/> Cancel event</button>
    <a href={`/api/planner/calendar?id=${encodeURIComponent(event.id)}`} className="px-3 py-2 rounded-lg border text-xs font-medium text-blue-700">Download .ics</a>
  </div>;
}
