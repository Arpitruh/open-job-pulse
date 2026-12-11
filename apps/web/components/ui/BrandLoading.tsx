import { AnimatedLogo } from "./AnimatedLogo";

export default function BrandLoading() {
  return <div className="pulse-brand-loading" role="status" aria-live="polite"><AnimatedLogo size={30} duration={1.6}/><span className="pulse-loading-track" aria-hidden="true"><span/></span><p>Loading your workspace…</p></div>;
}
