import type { ReactNode } from "react";
import PulseColorField from "@/components/ui/PulseColorField";
import PulseBrand from "@/components/ui/PulseBrand";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <div className="pulse-auth-scene"><PulseColorField/><div className="pulse-auth-identity"><PulseBrand/></div><div className="pulse-auth-content">{children}</div><div className="pulse-auth-caption">Designed for your next move.</div></div>;
}
