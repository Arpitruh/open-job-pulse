"use client";

import { useEffect, useState } from "react";
import type { BoardMatch } from "@/lib/board-data";
import type { JobMatch, MatchStatus } from "@/hooks/useKanban";
import JobDetailPanel from "./JobDetailPanel";
import { Loader2, X } from "lucide-react";

interface Props {
  summary: BoardMatch; refreshVersion: number; busy: boolean;
  onClose: () => void; onStatusChange: (id:string,status:MatchStatus)=>void; onNotesSave:(id:string,notes:string)=>void;
  hasAiKey: boolean; creditBalance: number;
}

export default function JobDetailsLoader({summary,refreshVersion,busy,onClose,onStatusChange,onNotesSave,hasAiKey,creditBalance}:Props) {
  const [detail,setDetail]=useState<JobMatch|null>(null);
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  const id=summary.id;
  useEffect(()=>{
    const controller=new AbortController();
    setError(false);
    (async()=>{
      try {
        const res=await fetch("/api/matches?match="+encodeURIComponent(id),{cache:"no-store",signal:controller.signal});
        if(!res.ok){if([401,403,404].includes(res.status)&&!controller.signal.aborted)setDetail(null);throw new Error("Could not load details");}
        const {match}=await res.json() as {match:JobMatch};
        if(!controller.signal.aborted && match.id===id) setDetail(old=>old && old.updatedAt>match.updatedAt ? old : match);
      }catch {if(!controller.signal.aborted)setError(true);}
    })();
    return()=>controller.abort();
  },[id,summary.updatedAt,refreshVersion,retry]);
  if(detail) return <JobDetailPanel match={detail.updatedAt < summary.updatedAt ? {...detail,status:summary.status} : detail}
    refreshError={error} onRetry={()=>setRetry(n=>n+1)} busy={busy} onClose={onClose} onStatusChange={onStatusChange} onNotesSave={onNotesSave} hasAiKey={hasAiKey} creditBalance={creditBalance}/>;
  return <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-label="Job details" className="h-dvh w-full max-w-xl bg-white shadow-xl flex flex-col" onClick={e=>e.stopPropagation()}>
      <header className="flex items-start justify-between gap-3 border-b px-5 py-4"><div className="min-w-0"><h2 className="font-semibold text-gray-900 break-words">{summary.jobListing.jobTitle}</h2><p className="text-sm text-gray-500">{summary.jobListing.companyName}</p></div><button aria-label="Close details" type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-gray-100"><X size={20}/></button></header>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-5 text-sm text-gray-600" role="status">{error ? <><p>Could not load job details.</p><button type="button" onClick={()=>setRetry(n=>n+1)} className="rounded-lg border px-4 py-2 text-blue-700">Try again</button></> : <><Loader2 className="animate-spin text-blue-600" size={24}/><p>Loading job details…</p></>}</div>
    </section>
  </div>;
}
