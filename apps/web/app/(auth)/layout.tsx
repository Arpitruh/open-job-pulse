import PulseColorField from "@/components/ui/PulseColorField";
import { AnimatedLogo } from "@/components/ui/AnimatedLogo";
import { PulseReveal } from "@/components/ui/PulseMotion";
import { CrystalThemeToggle } from "@/components/ui/CrystalTheme";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <div className="pulse-auth-scene"><PulseColorField/><CrystalThemeToggle/><div className="pulse-auth-identity"><AnimatedLogo size={30} duration={2.4}/></div><PulseReveal className="pulse-auth-content">{children}</PulseReveal><div className="pulse-auth-caption">Designed for your next move.</div></div>;
}
