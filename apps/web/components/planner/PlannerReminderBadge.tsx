"use client";
import {useEffect,useState} from "react";
import {usePathname} from "next/navigation";
import Link from "next/link";
import {Bell} from "lucide-react";
export function PlannerReminderBadge(){
 const [count,setCount]=useState<number|null>(null);
 const path=usePathname();
 useEffect(()=>{
   let alive=true,active:AbortController|undefined;
   async function refresh(){
     if(document.visibilityState!=="visible"||active)return;
     const ctrl=new AbortController();active=ctrl;
     try{
       const res=await fetch("/api/planner",{cache:"no-store",signal:ctrl.signal});
       if(!res.ok)return;
       const data=await res.json();
       if(alive&&Number.isSafeInteger(data.due)&&data.due>=0)setCount(data.due);
     }catch{}finally{if(active===ctrl)active=undefined;}
   }
   void refresh();
   const timer=window.setInterval(refresh,60000);
   window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);
   window.addEventListener("ojp-planner-changed",refresh);
   return()=>{alive=false;active?.abort();window.clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("ojp-planner-changed",refresh);};
 },[path]);
 return <Link href="/planner?view=due" aria-label={count===null?"Application reminders":`${count} application reminders due`} title="Application reminders" className="relative p-2 rounded-lg text-gray-600 hover:bg-gray-100 shrink-0"><Bell size={19}/>{count!==null&&count>0&&<span aria-hidden="true" className="absolute -top-1 -right-1 rounded-full bg-amber-600 min-w-4 px-1 text-[10px] text-white text-center">{count>99?"99+":count}</span>}</Link>;
}
