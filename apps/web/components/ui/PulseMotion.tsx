"use client";

import { LazyMotion, domAnimation, MotionConfig, m, useReducedMotion } from "framer-motion";

const ease = [0.22, 1, 0.36, 1] as const;

export function PulseMotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user" transition={{ duration: 0.24, ease }}><LazyMotion features={domAnimation}>{children}</LazyMotion></MotionConfig>;
}

/** Only fade whole pages: transforms on ancestors can break fixed job panels. */
export function PulsePageMotion({ children, className }: { children: React.ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  return <m.div className={className} initial={reduced ? false : { opacity: 0.86 }} animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : 0.2, ease }}>{children}</m.div>;
}

/** Animate selected summary groups, not dense tables or interactive drag handles. */
export function PulseReveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const reduced = useReducedMotion();
  return <m.div className={className} initial={reduced ? false : { opacity: 0.8, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : 0.28, delay: reduced ? 0 : delay, ease }}>{children}</m.div>;
}

export function PulsePress({ children, className }: { children: React.ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  return <m.div className={className} whileHover={reduced ? undefined : { y: -2 }} whileTap={reduced ? undefined : { scale: 0.985 }} transition={{ type: "spring", stiffness: 420, damping: 35 }}>{children}</m.div>;
}
