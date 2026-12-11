import { useId } from "react";

/** Restrained decorative crystal geometry; no animation, assets or WebGL. */
export default function PulseDepthArt({ variant = "workspace" }: { variant?: "workspace" | "search" }) {
  const id = useId();
  const orb = id + "-orb", edge = id + "-edge";
  return <svg className={`pulse-depth-art pulse-depth-${variant}`} viewBox="0 0 260 190" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id={orb} cx=".25" cy=".2" r=".85">
        <stop offset="0" stopColor="var(--pulse-crystal-light)"/>
        <stop offset=".48" stopColor="var(--pulse-crystal-mid)"/>
        <stop offset=".81" stopColor="var(--pulse-crystal-mid)"/>
        <stop offset="1" stopColor="var(--pulse-crystal-light)"/>
      </radialGradient>
      <linearGradient id={edge} x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="var(--pulse-crystal-light)"/><stop offset=".55" stopColor="var(--pulse-crystal-edge)" stopOpacity=".3"/><stop offset="1" stopColor="var(--pulse-crystal-light)"/>
      </linearGradient>
    </defs>
    <ellipse cx="130" cy="170" rx="82" ry="9" fill="var(--pulse-crystal-edge)" opacity=".13"/>
    {variant === "workspace" ? <g transform="translate(130 92)">
      <circle r="66" fill={`url(#${orb})`} stroke={`url(#${edge})`} strokeWidth="2"/>
      <ellipse rx="98" ry="27" transform="rotate(-32)" stroke={`url(#${edge})`} strokeWidth="12" fill="none"/>
      <ellipse rx="98" ry="27" transform="rotate(-32)" stroke="var(--pulse-crystal-light)" strokeWidth="1.5" fill="none"/>
      <path d="M-48-24Q-35-52-8-55" fill="none" stroke="var(--pulse-crystal-light)" strokeWidth="5" strokeLinecap="round"/>
      <circle cx="83" cy="-62" r="17" fill={`url(#${orb})`} stroke="var(--pulse-crystal-light)"/>
    </g> : <g transform="translate(130 85)"><circle r="57" fill={`url(#${orb})`} stroke={`url(#${edge})`} strokeWidth="5"/><path d="m41 42 48 48" stroke={`url(#${edge})`} strokeWidth="18" strokeLinecap="round"/><path d="M-39-22Q-28-42-6-45" fill="none" stroke="var(--pulse-crystal-light)" strokeWidth="5" strokeLinecap="round"/></g>}
  </svg>;
}
