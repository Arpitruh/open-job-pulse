/** Decorative static architecture, inherited light/dark palette. */
export default function PulseColorField({ className = "" }: { className?: string }) {
  return <svg aria-hidden="true" focusable="false" className={`pulse-color-field ${className}`} viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
    <path fill="var(--pulse-art-base)" d="M0 0h1440v900H0z"/>
    <path d="M-150 680C125 285 368 674 720 343S1210 243 1560-90" fill="none" stroke="var(--pulse-art-shape)" strokeWidth="235" opacity=".32"/>
    <path d="M-100 795C250 521 400 831 830 503S1270 455 1540 132" fill="none" stroke="var(--pulse-art-light)" strokeWidth="150" opacity=".3"/>
    <path d="M-90 190C245 4 538 285 800 71S1320 13 1500-160" fill="none" stroke="var(--pulse-art-light)" strokeWidth="110" opacity=".24"/>
  </svg>;
}
