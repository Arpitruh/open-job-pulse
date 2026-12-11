"use client";

import { useEffect, type RefObject } from "react";

/** Optional, one-shot decorative motion. GSAP loads only when this art mounts. */
export function useCrystalTimeline(scope: RefObject<SVGSVGElement | null>, variant: "workspace" | "search" | "brand") {
  useEffect(() => {
    const root = scope.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let disposed = false;
    let revert: (() => void) | undefined;
    void import("gsap").then(({ gsap }) => {
      if (disposed || !root.isConnected) return;
      const media = gsap.matchMedia();
      revert = () => media.revert();
      media.add("(prefers-reduced-motion: no-preference)", () => {
        // Preserve the original SVG transforms; animate inner groups only.
        const main = root.querySelector("[data-crystal-main]");
        const glint = root.querySelector("[data-crystal-glint]");
        const satellite = root.querySelector("[data-crystal-satellite]");
        const timeline = gsap.timeline({ defaults: { ease: "power2.out" } });
        if (main) timeline.fromTo(main, { opacity: .7, y: variant === "brand" ? 1 : 6 }, { opacity: 1, y: 0, duration: .42, clearProps: "transform,opacity" }, 0);
        if (glint) timeline.fromTo(glint, { opacity: .25 }, { opacity: 1, duration: .38, clearProps: "opacity" }, .13);
        if (satellite) timeline.fromTo(satellite, { opacity: .7, y: -4 }, { opacity: 1, y: 0, duration: .48, clearProps: "transform,opacity" }, .06);
        // matchMedia automatically reverts its context on preference changes.
      }, root);
    }).catch(() => { /* Static SVG remains available if the optional chunk fails. */ });
    return () => { disposed = true; revert?.(); };
  }, [scope, variant]);
}
