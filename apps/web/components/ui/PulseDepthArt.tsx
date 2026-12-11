/** Decorative, static inline isometric artwork. No runtime, images or animation. */
export default function PulseDepthArt({ variant = "workspace" }: { variant?: "workspace" | "search" }) {
  return (
    <svg className={`pulse-depth-art pulse-depth-${variant}`} viewBox="0 0 320 192" fill="none" aria-hidden="true" focusable="false">
      <g stroke="var(--depth-grid)" strokeWidth="1">
        <path d="m22 126 140-76 137 76-140 74Z" strokeDasharray="3 5"/>
        <path d="m66 103 137 76M103 82l137 76M140 62l137 76M59 146l140-76M97 167l140-76M134 187l140-76" opacity=".6"/>
      </g>
      <path d="m55 126 104-58 108 58-108 61Z" fill="var(--depth-shadow)" opacity=".45"/>
      <path d="m53 108 106 59 108-59v13l-108 60-106-60Z" fill="var(--depth-side)" stroke="var(--depth-stroke)" strokeLinejoin="round"/>
      <path d="m159 49 108 59-108 59-106-59Z" fill="var(--depth-top)" stroke="var(--depth-stroke)" strokeLinejoin="round"/>
      <path d="M159 167v14" stroke="var(--depth-stroke)"/>
      {variant === "workspace" ? <>
        <g stroke="var(--depth-stroke)" strokeLinejoin="round">
          <path d="m93 104 24 13 22-12V87l-24-13-22 12Z" fill="var(--depth-side)"/>
          <path d="m93 86 24 13 22-12-24-13Z" fill="var(--depth-top)"/>
          <path d="M117 99v18"/>
          <path d="m135 98 26 14 24-13V61l-26-14-24 13Z" fill="var(--depth-middle)"/>
          <path d="m135 60 26 14 24-13-26-14Z" fill="var(--depth-top)"/>
          <path d="M161 74v38"/>
          <path d="m178 87 27 15 25-14V36l-27-15-25 14Z" fill="var(--depth-accent)"/>
          <path d="m178 35 27 15 25-14-27-15Z" fill="var(--depth-light)"/>
          <path d="M205 50v52"/>
        </g>
        <path d="m78 70 23-13 17 3 29-20 13 1 22-15" stroke="var(--depth-accent)" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 5"/>
        <path d="m176 25 9-1-3 8" stroke="var(--depth-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        <g transform="translate(223 109)"><path d="M0 0 18-10 36 0 18 10Z" fill="var(--depth-light)" stroke="var(--depth-stroke)"/><path d="M0 0v10l18 10 18-10V0L18 10Z" fill="var(--depth-middle)" stroke="var(--depth-stroke)"/><path d="M18 10v10" stroke="var(--depth-stroke)"/></g>
      </> : <>
        <path d="m105 94 68-38 61 34-68 39Z" fill="var(--depth-middle)" stroke="var(--depth-stroke)" strokeLinejoin="round"/>
        <path d="m105 81 68-38 61 34-68 39Z" fill="var(--depth-top)" stroke="var(--depth-stroke)" strokeLinejoin="round"/>
        <path d="m105 81 61 35v13l-61-35Zm61 35 68-39v13l-68 39Z" fill="var(--depth-side)" stroke="var(--depth-stroke)" strokeLinejoin="round"/>
        <path d="m123 83 41-23m-27 31 25-14m-10 23 19-11" stroke="var(--depth-accent)" strokeWidth="2" strokeLinecap="round"/>
        <path d="m195 99 30 19" stroke="var(--depth-stroke)" strokeWidth="10" strokeLinecap="round"/>
        <path d="m195 96 30 19" stroke="var(--depth-accent)" strokeWidth="6" strokeLinecap="round"/>
        <ellipse cx="179" cy="85" rx="27" ry="18" fill="var(--depth-light)" stroke="var(--depth-stroke)" strokeWidth="2"/>
        <ellipse cx="179" cy="82" rx="25" ry="16" fill="var(--depth-top)" stroke="var(--depth-accent)" strokeWidth="3"/>
      </>}
    </svg>
  );
}
