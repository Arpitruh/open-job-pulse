"use client";

import { useEffect, useRef } from "react";

const WORDS = ["Open", "Job", "Pulse"] as const;
export const MARK_PULSE = "M6 36h12l4-8 6 15 6-19 5 12h19";

export function LogoMark() {
  return <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true" focusable="false">
    <rect data-logo-tile width="64" height="64" rx="16" fill="#2563EB"/>
    <rect data-logo-draw x="11" y="21" width="42" height="29" rx="7" fill="none" stroke="#fff" strokeWidth="4" pathLength="1"/>
    <path data-logo-draw d="M22 21v-3a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v3" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" pathLength="1"/>
    <path data-logo-pulse d={MARK_PULSE} fill="none" stroke="#2563EB" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" pathLength="1"/>
    <path data-logo-pulse d={MARK_PULSE} fill="none" stroke="#34D399" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" pathLength="1"/>
  </svg>;
}

/** User-supplied briefcase/walker/heartbeat concept, adapted to the existing GSAP engine.
 * Static finished markup is the no-JS, reduced-motion and load-error fallback.
 */
export function AnimatedLogo({ size = 48, duration = 3.8, animate = true, onComplete }: { size?: number; duration?: number; animate?: boolean; onComplete?: () => void }) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const completeRef = useRef(onComplete);
  useEffect(() => { completeRef.current = onComplete; }, [onComplete]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { completeRef.current?.(); return; }
    let cancelled = false;
    let finished = false;
    let cleanup: (() => void) | undefined;
    const finish = () => { if (!cancelled && !finished) { finished = true; completeRef.current?.(); } };
    const safety = window.setTimeout(finish, (duration + 1.5) * 1000);
    void Promise.all([import("gsap"), Promise.race([document.fonts.ready, new Promise<void>(resolve => window.setTimeout(resolve, 650))])]).then(([{ gsap }]) => {
      if (cancelled || finished || !root.isConnected) return;
      const name = root.querySelector<HTMLElement>("[data-logo-name]");
      const pulse = root.querySelector<HTMLElement>("[data-logo-word-pulse]");
      const line = root.querySelector<SVGSVGElement>("[data-logo-line]");
      const path = root.querySelector<SVGPathElement>("[data-logo-line-path]");
      const clip = root.querySelector<HTMLElement>("[data-logo-line-clip]");
      const walker = root.querySelector<HTMLElement>("[data-logo-walker]");
      const dot = root.querySelector<HTMLElement>("[data-logo-dot]");
      const letters = Array.from(root.querySelectorAll<HTMLElement>("[data-logo-letter]"));
      if (!name || !pulse || !line || !path || !clip || !walker || !dot || !letters.length) { finish(); return; }
      const bounds = name.getBoundingClientRect();
      const fs = parseFloat(getComputedStyle(root).fontSize);
      const width = bounds.width;
      if (!width || !fs) { finish(); return; }
      const centre = (el: Element) => { const r = el.getBoundingClientRect(); return r.left - bounds.left + r.width / 2; };
      const spike = centre(pulse), h = .56 * fs, base = .32 * fs;
      const letterCentres = letters.map(centre);
      line.style.width = width + "px";
      line.setAttribute("viewBox", "0 0 " + width + " " + h);
      path.setAttribute("d", "M0 " + base + " H" + (spike-.3*fs) + " L" + (spike-.2*fs) + " " + (base-.14*fs) + " L" + (spike-.08*fs) + " " + (base+.18*fs) + " L" + (spike+.06*fs) + " " + (base-.28*fs) + " L" + (spike+.18*fs) + " " + base + " H" + width);
      path.setAttribute("stroke-width", String(.065 * fs));
      const ctx = gsap.context(() => {
        const start = duration * .31, walkTime = duration * .61;
        const travel = { x: 0 };
        const timeline = gsap.timeline({ onComplete: () => { walker.removeAttribute("data-walking"); finish(); } });
        timeline.fromTo(root.querySelector("[data-logo-tile]"), { scale:.78, rotation:-12, transformOrigin:"50% 50%" }, { scale:1,rotation:0,duration:duration*.16,ease:"back.out(1.8)" }, 0);
        timeline.fromTo(root.querySelectorAll("[data-logo-draw]"), { strokeDasharray:"1 1",strokeDashoffset:1 }, { strokeDashoffset:0,duration:duration*.15,stagger:duration*.06,ease:"power2.out" }, duration*.06);
        timeline.fromTo(root.querySelectorAll("[data-logo-pulse]"), { strokeDasharray:"1 1",strokeDashoffset:1 }, { strokeDashoffset:0,duration:duration*.15,ease:"power2.inOut" }, duration*.18);
        timeline.set(letters, { opacity:0,y:fs*.4,rotation:12 },0);
        timeline.set(clip,{width:0},0);
        timeline.set(dot,{opacity:0,scale:0},0);
        timeline.set(walker,{opacity:0,scale:.2,x:0,y:0},0);
        timeline.to(walker,{opacity:1,scale:1,y:-fs*.38,duration:duration*.055,ease:"power2.out"},duration*.2);
        timeline.to(walker,{y:0,duration:duration*.055,ease:"power2.in"},duration*.255);
        timeline.call(()=>walker.setAttribute("data-walking",""),[],start);
        timeline.to(travel,{x:width,duration:walkTime,ease:"none",onUpdate:()=>{
          const x = travel.x, left=spike-.55*fs, right=spike+.5*fs;
          const jump=x>left&&x<right ? -Math.sin(Math.PI*(x-left)/(right-left))*.8*fs : 0;
          gsap.set(clip,{width:x});
          gsap.set(walker,{x,y:jump});
        }},start);
        letters.forEach((letter, index) => {
          const at = start + Math.max(0,Math.min(1,((letterCentres[index] ?? 0)-.15*fs)/width))*walkTime;
          timeline.to(letter,{opacity:1,y:0,rotation:0,duration:Math.min(.28,duration*.1),ease:"back.out(1.7)"},at);
        });
        timeline.call(()=>walker.removeAttribute("data-walking"),[],start+walkTime);
        timeline.to(walker,{opacity:0,scale:.2,duration:.18,ease:"power2.in"},start+walkTime);
        timeline.to(dot,{opacity:1,scale:1,duration:.22,ease:"back.out(2)"},start+walkTime);
      },root);
      const restore = () => { ctx.revert(); walker.removeAttribute("data-walking"); clip.removeAttribute("style"); walker.removeAttribute("style"); line.style.removeProperty("width"); };
      const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
      const stop = () => { if (preference.matches) { restore(); finish(); } };
      preference.addEventListener("change",stop);
      // Finish safely if the user rotates/resizes the viewport during the intro.
      const resize = () => { if (Math.abs(name.getBoundingClientRect().width-width)>1) { restore(); finish(); } };
      window.addEventListener("resize",resize);
      cleanup = () => { preference.removeEventListener("change",stop); window.removeEventListener("resize",resize); restore(); };
    }).catch(finish);
    return () => { cancelled=true; window.clearTimeout(safety); cleanup?.(); };
  },[animate,duration,size]);
  return <span ref={rootRef} role="img" aria-label="Open Job Pulse" className="pulse-animated-logo" style={{fontSize:`clamp(18px, 6.7vw, ${size}px)`}}>
    <span className="pulse-animated-mark" aria-hidden="true"><LogoMark/></span>
    <span className="pulse-logo-wordblock" aria-hidden="true">
      <span className="pulse-logo-name" data-logo-name>
        {WORDS.map(word=><span key={word} className={word==="Pulse"?"pulse-logo-accent":undefined} data-logo-word-pulse={word==="Pulse"?true:undefined}>{Array.from(word).map((letter,i)=><span key={i} data-logo-letter>{letter}</span>)}</span>)}
      </span>
      <span className="pulse-logo-line-clip" data-logo-line-clip>
        <svg data-logo-line viewBox="0 0 360 32" preserveAspectRatio="none" aria-hidden="true"><path data-logo-line-path d="M0 18H267l6-8 7 17 8-24 7 15H360" fill="none" stroke="#34D399" strokeWidth="3.7" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </span>
      <span className="pulse-logo-dot" data-logo-dot/>
      <span className="pulse-logo-walker" data-logo-walker><Walker/></span>
    </span>
  </span>;
}

function Walker() {
  return <svg viewBox="0 0 24 36" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
    <line className="pulse-walker-arm" x1="12.5" y1="11.5" x2="12.5" y2="19"/>
    <line className="pulse-walker-leg pulse-walker-leg-a" x1="11.5" y1="21" x2="11.5" y2="34"/>
    <line className="pulse-walker-leg pulse-walker-leg-b" x1="11.5" y1="21" x2="11.5" y2="34"/>
    <line x1="12.8" y1="9.5" x2="11.5" y2="21"/><circle cx="13.5" cy="5" r="3.6" fill="currentColor" stroke="none"/>
    <g className="pulse-walker-briefcase"><line x1="12.5" y1="11.5" x2="12.5" y2="19"/><path d="M11 19.2v-1.4h4v1.4" stroke="#34D399" strokeWidth="1.4"/><rect x="9" y="19.2" width="9" height="7" rx="1.6" fill="#34D399" stroke="none"/></g>
  </svg>;
}
