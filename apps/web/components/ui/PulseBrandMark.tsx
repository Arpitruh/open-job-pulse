"use client";

import { useRef } from "react";
import { useCrystalTimeline } from "./useCrystalTimeline";

export default function PulseBrandMark({ animate = false }: { animate?: boolean }) {
  return animate ? <AnimatedMark/> : <Mark/>;
}
function Mark() {
  return <svg viewBox="0 0 40 40" fill="none"><path d="M5 21h7l5-12 7 22 5-10h6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/><circle cx="35" cy="21" r="2" fill="currentColor"/></svg>;
}
function AnimatedMark() {
  const ref = useRef<SVGSVGElement>(null);
  useCrystalTimeline(ref, "brand");
  return <svg ref={ref} viewBox="0 0 40 40" fill="none"><g data-crystal-main><path d="M5 21h7l5-12 7 22 5-10h6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/><circle data-crystal-glint cx="35" cy="21" r="2" fill="currentColor"/></g></svg>;
}
