"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Space_Grotesk } from "next/font/google";
import {
  animate as animateValue,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from "framer-motion";
import { cn } from "@/lib/utils";

const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], weight: ["700"] });

const BLUE = "#2563EB";
const GREEN = "#34D399";
const GLOW = "#ECFDF5";
export const MARK_PULSE = "M6 36h12l4-8 6 15 6-19 5 12h19";

const WORDS = ["Open", "Job", "Pulse"] as const;

/** Intro timing at its natural speed, in seconds. `duration` rescales it. */
const HOP_AT = 1.0;
const WALK_AT = 1.45;
const WALK_FOR = 3.0;
const NATURAL = WALK_AT + WALK_FOR;
/** Heartbeat loop after the intro. */
const LOOP_CYCLE = 2.4;
const SWEEP = 1.6;

/** The static briefcase mark (brand icon, nav, favicon-sized uses). */
export function LogoMark() {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="16" fill={BLUE} />
      <rect x="11" y="21" width="42" height="29" rx="7" fill="none" stroke="#fff" strokeWidth="4" />
      <path d="M22 21v-3a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v3" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
      <path d={MARK_PULSE} fill="none" stroke={BLUE} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d={MARK_PULSE} fill="none" stroke={GREEN} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type Props = {
  /** Largest font size of the name in px; it shrinks on narrow screens. Everything else scales from it. */
  size?: number;
  /** Length of the intro in seconds (mark, walk and letters). Omit for the natural ~4.5s. */
  duration?: number;
  /** false shows the finished logo without playing the intro. */
  animate?: boolean;
  /** Keep the heartbeat loop running after the intro. */
  loop?: boolean;
  /** Fixed light colours for a dark backdrop. Omit to follow the app theme. */
  dark?: boolean;
  className?: string;
  /** Called when the intro ends, or at once when it doesn't play. */
  onComplete?: () => void;
};

const noopSubscribe = () => () => {};
/** false during server render and hydration, true after: the server always sends the finished logo. */
function useHydrated() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * Open Job Pulse animated logo (Motion).
 *
 * The briefcase mark draws in, then a small figure carrying a briefcase hops
 * out and walks along the name. The pulse line is drawn behind their feet,
 * each letter springs up as they pass it, and they jump the heartbeat spike
 * under "Pulse". At the end of the line they turn into a live green dot that
 * keeps beating. Without JavaScript, with reduced motion, or with
 * `animate={false}` the finished logo is shown. Replay by changing `key`.
 */
export function AnimatedLogo({ size = 48, duration, animate = true, loop = true, dark, className, onComplete }: Props) {
  const reduce = useReducedMotion();
  const hydrated = useHydrated();
  const play = animate && hydrated && !reduce;

  const completeRef = useRef(onComplete);
  useEffect(() => {
    completeRef.current = onComplete;
  }, [onComplete]);
  useEffect(() => {
    if (hydrated && (!animate || reduce)) completeRef.current?.();
  }, [hydrated, animate, reduce]);

  // Remount when playback starts so every motion element begins from its hidden state.
  return (
    <LogoBody
      key={play ? "play" : "still"}
      play={play}
      size={size}
      speed={duration ? duration / NATURAL : 1}
      loop={loop}
      dark={dark}
      className={className}
      completeRef={completeRef}
    />
  );
}

type Geometry = {
  /** Rendered font size in px. */
  fs: number;
  /** Width of the name in px; the pulse line is this long. */
  width: number;
  /** Top of the pulse line strip, from the top of the name block. */
  lineTop: number;
  /** x of each letter's centre, in reading order. */
  letterX: number[];
  /** x of the heartbeat spike (centre of "Pulse"). */
  spikeX: number;
};

type Phase = "intro" | "walk" | "done";

function LogoBody({
  play,
  size,
  speed,
  loop,
  dark,
  className,
  completeRef,
}: {
  play: boolean;
  size: number;
  speed: number;
  loop: boolean;
  dark?: boolean;
  className?: string;
  completeRef: React.RefObject<(() => void) | undefined>;
}) {
  const t = (s: number) => s * speed;

  const rootRef = useRef<HTMLSpanElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
  const letterRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const pulseRef = useRef<HTMLSpanElement>(null);
  const mountedAt = useRef(0);
  const doneRef = useRef(!play);

  const [geo, setGeo] = useState<Geometry | null>(null);
  const [phase, setPhase] = useState<Phase>(play ? "intro" : "done");
  const [revealedCount, setRevealed] = useState(play ? 0 : Infinity);

  // The walker's position drives everything else: line, letters and jump.
  const walkerX = useMotionValue(0);
  const hopY = useMotionValue(0);
  const walkerScale = useMotionValue(0);
  const walkerOpacity = useMotionValue(play ? 1 : 0);
  const lineClip = useTransform(walkerX, (x) => Math.max(0, x));

  const jumpY = useTransform(walkerX, (x) => {
    if (!geo) return 0;
    const from = geo.spikeX - 0.55 * geo.fs;
    const to = geo.spikeX + 0.5 * geo.fs;
    if (x <= from || x >= to) return 0;
    return -Math.sin(Math.PI * ((x - from) / (to - from))) * 0.8 * geo.fs;
  });
  const walkerY = useTransform(() => jumpY.get() + hopY.get());

  useMotionValueEvent(walkerX, "change", (x) => {
    if (!geo || doneRef.current) return;
    const count = geo.letterX.filter((cx) => cx < x + 0.15 * geo.fs).length;
    if (count !== revealedCount) setRevealed(count);
  });

  // Measure once the font has loaded; re-measure on resize. A resize mid-intro
  // jumps to the finished logo, as the walk's path no longer matches the name.
  useLayoutEffect(() => {
    mountedAt.current = performance.now();
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    let lastWidth = 0;
    const measure = () => {
      const root = rootRef.current;
      const word = wordRef.current;
      const pulse = pulseRef.current;
      if (!root || !word || !pulse || cancelled) return;
      const left = word.getBoundingClientRect().left;
      const centre = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.left - left + r.width / 2;
      };
      const fs = parseFloat(getComputedStyle(root).fontSize);
      lastWidth = word.offsetWidth;
      setGeo({
        fs,
        width: word.offsetWidth,
        lineTop: word.offsetHeight + 0.04 * fs,
        letterX: letterRefs.current.filter(Boolean).map((el) => centre(el!)),
        spikeX: centre(pulse),
      });
    };
    // Don't wait forever for a font that fails to load.
    Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 650))]).then(() => {
      if (cancelled) return;
      measure();
      if (!wordRef.current) return;
      observer = new ResizeObserver(() => {
        if (!wordRef.current || Math.abs(wordRef.current.offsetWidth - lastWidth) < 1) return;
        if (!doneRef.current) {
          doneRef.current = true;
          setPhase("done");
          setRevealed(Infinity);
          walkerOpacity.set(0);
          completeRef.current?.();
        }
        measure();
      });
      observer.observe(wordRef.current);
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [completeRef, walkerOpacity]);

  // The intro timeline.
  useEffect(() => {
    if (!geo) return;
    if (doneRef.current) {
      walkerX.set(geo.width);
      return;
    }
    const controls: AnimationPlaybackControls[] = [];
    let cancelled = false;
    const elapsed = (performance.now() - mountedAt.current) / 1000;
    const after = (s: number) => Math.max(0, t(s) - elapsed);

    controls.push(animateValue(walkerScale, 1, { delay: after(HOP_AT), type: "spring", stiffness: 520, damping: 18 }));
    controls.push(animateValue(hopY, [0, -0.38 * geo.fs, 0], { delay: after(HOP_AT), duration: t(0.45), ease: "easeOut" }));
    const walk = animateValue(walkerX, geo.width, { delay: after(WALK_AT), duration: t(WALK_FOR), ease: "linear" });
    controls.push(walk);
    const timer = setTimeout(() => setPhase("walk"), after(WALK_AT) * 1000);

    walk.then(() => {
      if (cancelled || doneRef.current) return;
      doneRef.current = true;
      setPhase("done");
      controls.push(animateValue(walkerScale, 0.2, { duration: 0.3, ease: "easeIn" }));
      controls.push(animateValue(walkerOpacity, 0, { duration: 0.3, ease: "easeIn" }));
      completeRef.current?.();
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controls.forEach((c) => c.stop());
    };
    // `t` only rescales by `speed`, which is fixed for this mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, walkerX, hopY, walkerScale, walkerOpacity, completeRef]);

  const walking = phase === "walk";
  const looping = phase === "done" && loop && play;
  const revealed = revealedCount;

  // Pulse-line geometry, in px inside the line strip.
  const fs = geo?.fs ?? size;
  const lineH = 0.56 * fs;
  const base = 0.32 * fs;
  const stroke = 0.065 * fs;
  const linePath = geo
    ? `M0 ${base} H${geo.spikeX - 0.3 * fs} L${geo.spikeX - 0.2 * fs} ${base - 0.14 * fs} L${geo.spikeX - 0.08 * fs} ${base + 0.18 * fs} L${geo.spikeX + 0.06 * fs} ${base - 0.28 * fs} L${geo.spikeX + 0.18 * fs} ${base} H${geo.width}`
    : "";
  const spikeShare = geo ? geo.spikeX / geo.width : 0.8;
  const figW = 0.6 * fs;
  const figH = 0.9 * fs;
  const dotR = 0.1 * fs;

  let letterIndex = 0;

  return (
    <span
      ref={rootRef}
      role="img"
      aria-label="Open Job Pulse"
      className={cn("pulse-animated-logo", spaceGrotesk.className, className)}
      style={{ fontSize: `clamp(18px, 6.7vw, ${size}px)`, ...(dark ? { color: "#F8FAFC" } : {}) }}
    >
      {/* Mark */}
      <svg viewBox="0 0 64 64" aria-hidden="true" style={{ width: "1.7em", height: "1.7em", overflow: "visible", flexShrink: 0 }}>
        <motion.rect
          width="64"
          height="64"
          rx="16"
          fill={BLUE}
          initial={play ? { scale: 0, rotate: -15 } : false}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 16 }}
        />
        <motion.rect
          x="11" y="21" width="42" height="29" rx="7" fill="none" stroke="#FFFFFF" strokeWidth="4"
          initial={play ? { pathLength: 0 } : false}
          animate={{ pathLength: 1 }}
          transition={{ delay: t(0.3), duration: t(0.5), ease: "easeOut" }}
        />
        <motion.path
          d="M22 21v-3a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v3" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round"
          initial={play ? { pathLength: 0 } : false}
          animate={{ pathLength: 1 }}
          transition={{ delay: t(0.55), duration: t(0.3), ease: "easeOut" }}
        />
        {[{ c: BLUE, w: 10 }, { c: GREEN, w: 4 }].map(({ c, w }) => (
          <motion.path
            key={c}
            d={MARK_PULSE} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"
            initial={play ? { pathLength: 0 } : false}
            animate={{ pathLength: 1 }}
            transition={{ delay: t(0.7), duration: t(0.5), ease: "easeInOut" }}
          />
        ))}
        {looping && (
          <motion.path
            d={MARK_PULSE} fill="none" stroke={GLOW} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"
            initial={{ pathLength: 0.2, pathOffset: 0, opacity: 0 }}
            animate={{ pathOffset: [0, 0.85], opacity: [0, 1, 1, 0] }}
            transition={{ duration: 0.6, ease: "easeIn", repeat: Infinity, repeatDelay: LOOP_CYCLE - 0.6 }}
          />
        )}
      </svg>

      {/* Name, pulse line and walker */}
      <span aria-hidden="true" style={{ position: "relative", display: "inline-block", paddingBottom: "0.56em" }}>
        <span ref={wordRef} style={{ display: "flex", whiteSpace: "nowrap", fontWeight: 700, letterSpacing: "-0.035em", lineHeight: 1.05 }}>
          {WORDS.map((word, w) => {
            const isPulse = word === "Pulse";
            const letters = word.split("").map((ch) => {
              const i = letterIndex++;
              return (
                <motion.span
                  key={i}
                  ref={(el) => {
                    letterRefs.current[i] = el;
                  }}
                  style={{ display: "inline-block" }}
                  initial={play ? { opacity: 0, y: "0.5em", rotate: 12, filter: "blur(6px)" } : false}
                  animate={i < revealed ? { opacity: 1, y: 0, rotate: 0, filter: "blur(0px)" } : undefined}
                  transition={{ type: "spring", stiffness: 520, damping: 17 }}
                >
                  {ch}
                </motion.span>
              );
            });
            return (
              <span key={word} style={{ display: "inline-flex", marginLeft: w ? "0.26em" : 0 }}>
                {isPulse ? (
                  <motion.span
                    ref={pulseRef}
                    className={dark ? undefined : "pulse-logo-accent"}
                    style={{ display: "inline-flex", originX: 0.3, originY: 0.7, ...(dark ? { color: "#60A5FA" } : {}) }}
                    animate={looping ? { scale: [1, 1.08, 0.98, 1] } : { scale: 1 }}
                    transition={
                      looping
                        ? { duration: 0.5, repeat: Infinity, repeatDelay: LOOP_CYCLE - 0.5, delay: 0.5 + SWEEP * spikeShare }
                        : { duration: 0.2 }
                    }
                  >
                    {letters}
                  </motion.span>
                ) : (
                  letters
                )}
              </span>
            );
          })}
        </span>

        {!geo && !play && (
          // Server-rendered / no-JS finish: a flat line and the live dot, until the name is measured.
          <>
            <span style={{ position: "absolute", left: 0, right: 0, top: "1.3575em", height: "0.065em", borderRadius: "1em", background: GREEN }} />
            <span style={{ position: "absolute", right: "-0.1em", top: "1.31em", width: "0.2em", height: "0.2em", borderRadius: "50%", background: GREEN }} />
          </>
        )}

        {geo && (
          <>
            {/* The line is revealed up to the walker's feet. */}
            <motion.span
              style={{ position: "absolute", left: 0, top: geo.lineTop, height: lineH, width: lineClip, overflow: "hidden" }}
            >
              <svg width={geo.width} height={lineH} style={{ display: "block", overflow: "visible" }}>
                <path d={linePath} fill="none" stroke={GREEN} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </motion.span>

            {looping && (
              <svg
                width={geo.width}
                height={lineH}
                style={{ position: "absolute", left: 0, top: geo.lineTop, overflow: "visible", pointerEvents: "none" }}
              >
                <motion.path
                  d={linePath} fill="none" stroke={GLOW} strokeWidth={stroke * 1.1} strokeLinecap="round" strokeLinejoin="round"
                  initial={{ pathLength: 0.12, pathOffset: 0, opacity: 0 }}
                  animate={{ pathOffset: [0, 0.88], opacity: [0, 1, 1, 0] }}
                  transition={{ duration: SWEEP, ease: "easeInOut", repeat: Infinity, repeatDelay: LOOP_CYCLE - SWEEP, delay: 0.5 }}
                />
              </svg>
            )}

            {/* Live dot at the end of the line. */}
            {phase === "done" && (
              <span
                style={{
                  position: "absolute",
                  left: geo.width - dotR,
                  top: geo.lineTop + base - dotR,
                  width: dotR * 2,
                  height: dotR * 2,
                }}
              >
                {looping && (
                  <motion.span
                    style={{ position: "absolute", inset: 0, borderRadius: "50%", background: GREEN }}
                    initial={{ scale: 1, opacity: 0 }}
                    animate={{ scale: [1, 3.2], opacity: [0.6, 0] }}
                    transition={{ duration: 0.9, ease: "easeOut", repeat: Infinity, repeatDelay: LOOP_CYCLE - 0.9, delay: 0.5 + SWEEP * 0.95 }}
                  />
                )}
                <motion.span
                  style={{ position: "absolute", inset: 0, borderRadius: "50%", background: GREEN }}
                  initial={play ? { scale: 0 } : false}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 600, damping: 14, delay: 0.1 }}
                />
              </span>
            )}

            {/* The walker */}
            {play && (
              <motion.span
                style={{
                  position: "absolute",
                  left: -figW / 2,
                  top: geo.lineTop + base - figH + stroke / 2,
                  width: figW,
                  height: figH,
                  x: walkerX,
                  y: walkerY,
                  scale: walkerScale,
                  opacity: walkerOpacity,
                  originX: 0.5,
                  originY: 1,
                  pointerEvents: "none",
                }}
              >
                <Walker walking={walking} />
              </motion.span>
            )}
          </>
        )}
      </span>
    </span>
  );
}

/** A small figure carrying a briefcase, facing right. Drawn in the text colour. */
function Walker({ walking }: { walking: boolean }) {
  const step = 0.5;
  const swing = (deg: number) =>
    walking
      ? { animate: { rotate: [deg, -deg, deg] }, transition: { duration: step, repeat: Infinity, ease: "easeInOut" as const } }
      : { animate: { rotate: 0 }, transition: { duration: 0.2 } };

  return (
    <svg viewBox="0 0 24 36" width="100%" height="100%" style={{ overflow: "visible", display: "block" }}>
      <motion.g
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        animate={walking ? { y: [0, -1.2, 0] } : { y: 0 }}
        transition={walking ? { duration: step / 2, repeat: Infinity, ease: "easeInOut" } : { duration: 0.2 }}
      >
        {/* back arm */}
        <motion.line x1="12.5" y1="11.5" x2="12.5" y2="19" style={{ originX: 0.5, originY: 0 }} {...swing(32)} />
        {/* legs */}
        <motion.line x1="11.5" y1="21" x2="11.5" y2="34" style={{ originX: 0.5, originY: 0 }} {...swing(28)} />
        <motion.line x1="11.5" y1="21" x2="11.5" y2="34" style={{ originX: 0.5, originY: 0 }} {...swing(-28)} />
        {/* body and head */}
        <line x1="12.8" y1="9.5" x2="11.5" y2="21" />
        <circle cx="13.5" cy="5" r="3.6" fill="currentColor" stroke="none" />
        {/* front arm with briefcase */}
        <motion.g style={{ originX: 0.33, originY: 0 }} {...swing(-18)}>
          <line x1="12.5" y1="11.5" x2="12.5" y2="19" />
          <path d="M11 19.2v-1.4h4v1.4" fill="none" stroke={GREEN} strokeWidth="1.4" />
          <rect x="9" y="19.2" width="9" height="7" rx="1.6" fill={GREEN} stroke="none" />
        </motion.g>
      </motion.g>
    </svg>
  );
}
