import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";
import "./pulse.css";
import { PulseMotionProvider } from "@/components/ui/PulseMotion";
import StartupLogo from "@/components/ui/StartupLogo";
import { CrystalThemeSync } from "@/components/ui/CrystalTheme";

const inter = Inter({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "OpenJobPulse — AI-Powered Job Intelligence",
  description:
    "Automate your job search with semantic matching, AI cover letters, and real-time alerts.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={inter.className}>
        <noscript><style>{".pulse-startup-dialog{display:none!important}"}</style></noscript>
        <CrystalThemeSync/>
        <PulseMotionProvider>{children}<StartupLogo/></PulseMotionProvider>
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}