"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatedLogo } from "./AnimatedLogo";
import PulseColorField from "./PulseColorField";

const KEY = "ojp-brand-intro-v1";
export default function StartupLogo() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible,setVisible] = useState(false);
  const close = useCallback(() => { dialog.current?.close(); setVisible(false); },[]);
  useEffect(()=>{
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    try { if (sessionStorage.getItem(KEY)) return; sessionStorage.setItem(KEY,"1"); } catch { return; }
    const frame = requestAnimationFrame(()=>setVisible(true));
    const timeout = window.setTimeout(close,5500);
    return ()=>{cancelAnimationFrame(frame);window.clearTimeout(timeout);};
  },[close]);
  useEffect(()=>{
    if (!visible) return;
    const el=dialog.current;
    if (!el) return;
    let frame: number | undefined;
    try { el.showModal(); } catch { frame = requestAnimationFrame(close); }
    return ()=>{ if(frame !== undefined) cancelAnimationFrame(frame); if(el.open) el.close(); };
  },[visible,close]);
  if (!visible) return null;
  return <dialog ref={dialog} className="pulse-startup-dialog" aria-label="OpenJobPulse introduction" onCancel={event=>{event.preventDefault();close();}}>
    <PulseColorField/>
    <div className="pulse-startup-center"><AnimatedLogo size={56} duration={3.9} onComplete={close}/><p>Career intelligence, with clarity.</p></div>
    <button autoFocus type="button" className="pulse-startup-skip" onClick={close}>Skip intro <span aria-hidden="true">↗</span></button>
  </dialog>;
}
