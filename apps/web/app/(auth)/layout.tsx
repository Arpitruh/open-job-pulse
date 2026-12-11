import type { ReactNode } from "react";
import PulseColorField from "@/components/ui/PulseColorField";
import PulseBrand from "@/components/ui/PulseBrand";
import { CrystalThemeToggle } from "@/components/ui/CrystalTheme";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <div className="pulse-auth-scene"><PulseColorField/><CrystalThemeToggle/><div className="pulse-auth-identity"><PulseBrand/></div><div className="pulse-auth-content">{children}</div><div className="pulse-auth-caption">Designed for your next move.</div></div>;
}
