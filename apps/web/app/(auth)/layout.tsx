import PulseColorField from "@/components/ui/PulseColorField";
import PulseBrand from "@/components/ui/PulseBrand";
import { PulseReveal } from "@/components/ui/PulseMotion";
import { CrystalThemeToggle } from "@/components/ui/CrystalTheme";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <div className="pulse-auth-scene"><PulseColorField/><CrystalThemeToggle/><div className="pulse-auth-identity"><PulseBrand animate/></div><PulseReveal className="pulse-auth-content">{children}</PulseReveal><div className="pulse-auth-caption">Designed for your next move.</div></div>;
}
