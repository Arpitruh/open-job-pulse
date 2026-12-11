"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("pulse-preferences", callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener("pulse-preferences", callback); };
}
function snapshot() { try { return localStorage.getItem("pulse-dark") === "1"; } catch { return false; } }
export function useCrystalDark() { return useSyncExternalStore(subscribe, snapshot, () => false); }
export function setCrystalDark(dark: boolean) {
  try { localStorage.setItem("pulse-dark", dark ? "1" : "0"); window.dispatchEvent(new Event("pulse-preferences")); } catch { /* storage unavailable */ }
}
export function CrystalThemeSync() {
  const dark = useCrystalDark();
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.classList.toggle("pulse-dark", dark);
  }, [dark]);
  return null;
}
export function CrystalThemeToggle() {
  const dark = useCrystalDark();
  return <button type="button" className="pulse-icon-button pulse-auth-theme" aria-label={dark ? "Switch to light appearance" : "Switch to dark appearance"} title={dark ? "Light appearance" : "Dark appearance"} onClick={() => setCrystalDark(!dark)}>{dark ? <Sun size={18}/> : <Moon size={18}/>}</button>;
}
