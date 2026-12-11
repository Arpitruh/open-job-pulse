import Link from "next/link";
import PulseBrandMark from "./PulseBrandMark";

export default function PulseBrand({ href = "/", light = false, compact = false }: { href?: string; light?: boolean; compact?: boolean }) {
  return <Link href={href} className={`pulse-brand ${light ? "pulse-brand-light" : ""}`} aria-label="OpenJobPulse home">
    <span className="pulse-brand-mark" aria-hidden="true"><PulseBrandMark/></span>
    {!compact && <span className="pulse-brand-text">Open Job <span>Pulse</span><small>CAREER INTELLIGENCE</small></span>}
  </Link>;
}
