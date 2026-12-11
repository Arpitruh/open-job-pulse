"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import * as Dialog from "@radix-ui/react-dialog";
import { LayoutDashboard, Search, Kanban, BrainCircuit, BarChart3, Settings, Shield, LogOut, ArrowLeft, Menu, X, PanelLeftClose, PanelLeftOpen, Users, Radio, FileText, Zap, ChevronRight, ArrowUpRight, Command, Moon, Sun, Bell, KeyRound, UserRound, CreditCard, ClipboardList } from "lucide-react";
import PulseBrand from "./PulseBrand";
import PulseColorField from "./PulseColorField";
import { PulsePageMotion } from "./PulseMotion";

const primary = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, group: "Workspace" },
  { href: "/discover", label: "Discover jobs", icon: Search, group: "Workspace" },
  { href: "/kanban", label: "Application board", icon: Kanban, group: "Workspace" },
  { href: "/skills-gap", label: "Skills intelligence", icon: BrainCircuit, group: "Intelligence" },
  { href: "/analytics", label: "Analytics", icon: BarChart3, group: "Intelligence" },
  { href: "/settings/profile", label: "Settings", icon: Settings, group: "Preferences" },
];
const admin = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, group: "Operations" },
  { href: "/admin/users", label: "Users", icon: Users, group: "Operations" },
  { href: "/admin/scrapers", label: "Job sources", icon: Radio, group: "Operations" },
  { href: "/admin/listings", label: "Listings", icon: FileText, group: "Operations" },
  { href: "/admin/credits", label: "Credits", icon: Zap, group: "Business" },
  { href: "/admin/revenue", label: "Revenue", icon: BarChart3, group: "Business" },
  { href: "/admin/audit", label: "Audit log", icon: ClipboardList, group: "Business" },
];
const settings = [
  { href: "/settings/profile", label: "Profile", icon: UserRound, group: "Settings" },
  { href: "/settings/ai-keys", label: "AI keys", icon: KeyRound, group: "Settings" },
  { href: "/settings/notifications", label: "Notifications", icon: Bell, group: "Settings" },
  { href: "/settings/scrapers", label: "Job sources", icon: Radio, group: "Settings" },
  { href: "/settings/billing", label: "Billing", icon: CreditCard, group: "Settings" },
];
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("pulse-preferences", callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener("pulse-preferences", callback); };
}
function readPref(key: string) { try { return localStorage.getItem(key) === "1"; } catch { return false; } }
function writePref(key: string, value: boolean) { try { localStorage.setItem(key, value ? "1" : "0"); window.dispatchEvent(new Event("pulse-preferences")); } catch { /* storage unavailable */ } }
function usePreference(key: string) { return useSyncExternalStore(subscribe, () => readPref(key), () => false); }
function activeRoute(pathname: string, href: string) {
  if (href === "/admin" || href === "/dashboard") return pathname === href;
  if (href === "/settings/profile") return pathname.startsWith("/settings");
  return pathname === href || pathname.startsWith(href + "/");
}

export default function WorkspaceShell({ children, header, isAdmin, adminMode = false, name }: { children: React.ReactNode; header?: React.ReactNode; isAdmin: boolean; adminMode?: boolean; name: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const compact = usePreference("pulse-sidebar-compact");
  const dark = usePreference("pulse-dark");
  const [mobile, setMobile] = useState(false);
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState("");
  const items = adminMode ? admin : primary;
  const commands = [...primary.filter(item => item.href !== "/settings/profile"), ...settings, ...(isAdmin ? admin.map(item => ({ ...item, label: "Admin · " + item.label, group: "Administration" })) : [])];
  const results = commands.filter(item => (item.label + " " + item.group).toLowerCase().includes(query.trim().toLowerCase()));
  const active = items.find(item => activeRoute(pathname, item.href));
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !event.repeat) {
        event.preventDefault(); setQuery(""); setPalette(open => !open);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  function openPalette() { setQuery(""); setPalette(true); }
  function navigate(href: string) { setPalette(false); setMobile(false); router.push(href); }
  function navContent(small: boolean) {
    return <>
      <div className="pulse-nav-brand"><PulseBrand href={adminMode ? "/admin" : "/dashboard"} light compact={small}/></div>
      <button className="pulse-nav-search" onClick={() => { setMobile(false); openPalette(); }} title="Search navigation (Ctrl or Command K)" aria-label="Search navigation"><Search size={17}/>{!small && <><span>Quick search</span><kbd>⌘ K</kbd></>}</button>
      <nav aria-label={adminMode ? "Administration" : "Main navigation"} className="pulse-nav-links">
        {Array.from(new Set(items.map(item => item.group))).map(group => <div key={group} className="pulse-nav-group">
          {!small && <p>{group}</p>}
          {items.filter(item => item.group === group).map(item => {
            const selected = activeRoute(pathname, item.href);
            return <Link href={item.href} key={item.href} aria-current={selected ? "page" : undefined} aria-label={item.label} title={small ? item.label : undefined} onClick={() => setMobile(false)} className={`pulse-nav-link ${selected ? "is-active" : ""}`}><item.icon size={18}/>{!small && <span>{item.label}</span>}{!small && selected && <ChevronRight size={14} className="ml-auto"/>}</Link>;
          })}
        </div>)}
        {isAdmin && <div className="pulse-nav-group">{!small && <p>Switch workspace</p>}<Link href={adminMode ? "/dashboard" : "/admin"} onClick={() => setMobile(false)} className="pulse-nav-link pulse-nav-admin" aria-label={adminMode ? "Personal workspace" : "Admin console"} title={adminMode ? "Personal workspace" : "Admin console"}>{adminMode ? <ArrowLeft size={18}/> : <Shield size={18}/>} {!small && <><span>{adminMode ? "Personal workspace" : "Admin console"}</span><ArrowUpRight size={13} className="ml-auto"/></>}</Link></div>}
      </nav>
      <div className="pulse-nav-footer">
        {!small && <div className="pulse-nav-account"><span className="pulse-avatar">{name.trim().charAt(0).toUpperCase() || "U"}</span><div className="min-w-0"><strong>{name}</strong><small>{adminMode ? "Administration" : isAdmin ? "Administrator" : "Personal workspace"}</small></div></div>}
        <button className="pulse-nav-link" onClick={() => signOut({ callbackUrl: "/login" })} title="Sign out" aria-label="Sign out"><LogOut size={18}/>{!small && <span>Sign out</span>}</button>
      </div>
    </>;
  }
  return <div className={`pulse-workspace ${dark ? "dark pulse-dark" : ""} ${adminMode ? "pulse-admin" : ""}`}>
    <PulseColorField/>
    <a href="#pulse-main" className="pulse-skip">Skip to content</a>
    <aside className={`pulse-sidebar ${compact ? "is-compact" : ""}`}>{navContent(compact)}</aside>
    <div className="pulse-workspace-body">
      <div className="pulse-topbar">
        <Dialog.Root open={mobile} onOpenChange={setMobile}><Dialog.Trigger asChild><button className="pulse-icon-button pulse-mobile-trigger" aria-label="Open navigation"><Menu size={20}/></button></Dialog.Trigger><Dialog.Portal><Dialog.Overlay className="pulse-overlay"/><Dialog.Content className="pulse-mobile-drawer"><Dialog.Title className="sr-only">Navigation</Dialog.Title><Dialog.Description className="sr-only">Choose a workspace page.</Dialog.Description><Dialog.Close asChild><button aria-label="Close navigation" className="pulse-drawer-close"><X size={20}/></button></Dialog.Close>{navContent(false)}</Dialog.Content></Dialog.Portal></Dialog.Root>
        <button className="pulse-icon-button pulse-desktop-trigger" aria-label={compact ? "Expand sidebar" : "Collapse sidebar"} title={compact ? "Expand sidebar" : "Collapse sidebar"} onClick={() => writePref("pulse-sidebar-compact", !compact)}>{compact ? <PanelLeftOpen size={19}/> : <PanelLeftClose size={19}/>}</button>
        <div className="pulse-breadcrumb"><span>{adminMode ? "Administration" : "Workspace"}</span><ChevronRight size={14}/><strong>{active?.label ?? "Settings"}</strong></div>
        <div className="pulse-header-slot">{header}</div>
        <button className="pulse-icon-button" title="Search navigation" aria-label="Search navigation" onClick={openPalette}><Search size={18}/></button>
        <button className="pulse-icon-button" title={dark ? "Light appearance" : "Dark appearance"} aria-label={dark ? "Switch to light appearance" : "Switch to dark appearance"} onClick={() => writePref("pulse-dark", !dark)}>{dark ? <Sun size={18}/> : <Moon size={18}/>}</button>
      </div>
      {pathname.startsWith("/settings") && <nav aria-label="Settings navigation" className="pulse-settings-tabs">{settings.map(item => <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined} className={pathname === item.href ? "is-active" : ""}><item.icon size={15}/>{item.label}</Link>)}</nav>}
      <main className="pulse-main" id="pulse-main" tabIndex={-1}><PulsePageMotion key={pathname} className="pulse-page-motion">{children}</PulsePageMotion></main>
    </div>
    <Dialog.Root open={palette} onOpenChange={setPalette}><Dialog.Portal><Dialog.Overlay className="pulse-overlay"/><Dialog.Content className={`pulse-command ${dark ? "pulse-command-dark" : ""}`}>
      <Dialog.Title className="sr-only">Quick navigation</Dialog.Title><Dialog.Description className="sr-only">Search pages and settings. Press Escape to close.</Dialog.Description>
      <form className="pulse-command-input" onSubmit={event => { event.preventDefault(); const first = results[0]; if (first) navigate(first.href); }}><Search size={21}/><input autoFocus aria-label="Search pages" placeholder="Search pages, settings, actions…" value={query} onChange={event => setQuery(event.target.value)}/><Dialog.Close asChild><button type="button" className="pulse-icon-button" aria-label="Close search"><X size={18}/></button></Dialog.Close></form>
      <div className="pulse-command-results">{results.length ? results.map(item => <button key={item.href} onClick={() => navigate(item.href)}><item.icon size={18}/><span>{item.label}<small>{item.group}</small></span><ArrowUpRight size={15}/></button>) : <p>No matching pages.</p>}</div>
      <footer><span><Command size={13}/> K to open</span><span>Enter to open first result · Esc to close</span></footer>
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </div>;
}
