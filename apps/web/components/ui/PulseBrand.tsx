import Link from "next/link";
import PulseBrandMark from "./PulseBrandMark";

export default function PulseBrand({ href = "/", light = false, compact = false, animate = false }: { href?: string; light?: boolean; compact?: boolean; animate?: boolean }) {
  return <Link href={href} className={`pulse-brand ${light ? "pulse-brand-light" : ""}`} aria-label="OpenJobPulse home">
    <span className="pulse-brand-mark" aria-hidden="true"><PulseBrandMark animate={animate}/></span>
    {!compact && <span className="pulse-brand-text">openjob<span>pulse</span><small>CAREER INTELLIGENCE</small></span>}
  </Link>;
}
