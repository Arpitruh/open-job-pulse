"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatedLogo } from "./AnimatedLogo";
import PulseColorField from "./PulseColorField";

/** Root layout persists during client navigation. Replay only on a fresh document. */
export default function StartupLogo() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible, setVisible] = useState(true);
  const [ready, setReady] = useState(false);
  const close = useCallback(() => { dialog.current?.close(); setVisible(false); }, []);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame: number;
    if (preference.matches) {
      frame = requestAnimationFrame(close);
      return () => cancelAnimationFrame(frame);
    }
    // The server-rendered dialog is already visible. Upgrade to a modal before
    // mounting the measured animation, so its width cannot be zero.
    try {
      if (el.open) el.close();
      el.showModal();
    } catch {
      // A fixed non-modal dialog is still a usable visual fallback.
      el.setAttribute("open", "");
    }
    frame = requestAnimationFrame(() => setReady(true));
    const timeout = window.setTimeout(close, 6800);
    const onPreferenceChange = () => { if (preference.matches) close(); };
    preference.addEventListener("change", onPreferenceChange);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
      preference.removeEventListener("change", onPreferenceChange);
      if (el.open) el.close();
    };
  }, [close]);
  if (!visible) return null;
  return <dialog open ref={dialog} className="pulse-startup-dialog" aria-label="OpenJobPulse introduction" onCancel={event => { event.preventDefault(); close(); }}>
    <PulseColorField/>
    <div className="pulse-startup-center">
      <AnimatedLogo key={ready ? "playing" : "initial"} size={56} duration={3.9} animate={ready} onComplete={ready ? close : undefined}/>
      <p>Career intelligence, with clarity.</p>
    </div>
    <button autoFocus type="button" className="pulse-startup-skip" onClick={close}>Skip intro <span aria-hidden="true">↗</span></button>
  </dialog>;
}
