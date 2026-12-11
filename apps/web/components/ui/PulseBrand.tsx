import Link from "next/link";

export default function PulseBrand({ href = "/", light = false, compact = false }: { href?: string; light?: boolean; compact?: boolean }) {
  return <Link href={href} className={`pulse-brand ${light ? "pulse-brand-light" : ""}`} aria-label="OpenJobPulse home">
    <span className="pulse-brand-mark" aria-hidden="true"><svg viewBox="0 0 40 40" fill="none"><path d="M5 21h7l5-12 7 22 5-10h6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/><circle cx="35" cy="21" r="2" fill="currentColor"/></svg></span>
    {!compact && <span className="pulse-brand-text">openjob<span>pulse</span><small>CAREER INTELLIGENCE</small></span>}
  </Link>;
}
