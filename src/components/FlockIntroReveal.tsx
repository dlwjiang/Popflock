"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  BIRD_SKELETONS,
  buildArticulatedBirdPath,
  computeBlurLayerWeights,
  drawArticulatedBirdOnCanvas,
  easeOutCubic,
  generateScatterFlock,
  sampleCubicBezier,
  sampleScatterBird,
  type BirdSkeleton,
  type Point2D,
  type ScatterBirdColorRole,
} from "@/lib/flock-flight";
import { LEAD_WING_PATH, LOWER_WING_PATH, UPPER_WING_PATH } from "./BrandMark";

type IntroPhase = "flying" | "forming" | "gliding" | "done";

export const INTRO_PLAYED_SESSION_KEY = "popflock:intro-played";

const AUTOMATED_CRAWLER_UA_RE =
  /bot|crawler|spider|slurp|lighthouse|pagespeed|chrome-lighthouse|headless|oai-searchbot|perplexitybot|claudebot|claude-searchbot|gptbot|chatgpt-user/i;

export function isAutomatedClientOrReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return true;
  }
  const nav = window.navigator;
  if (nav?.webdriver) return true;
  if (AUTOMATED_CRAWLER_UA_RE.test(nav?.userAgent || "")) {
    return true;
  }
  return false;
}

export function shouldSkipFlockIntro(): boolean {
  if (isAutomatedClientOrReducedMotion()) return true;
  try {
    if (window.sessionStorage.getItem(INTRO_PLAYED_SESSION_KEY) === "1") {
      return true;
    }
  } catch {
    // ignore storage errors in restricted browsing contexts
  }
  return false;
}

export function markFlockIntroPlayed(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(INTRO_PLAYED_SESSION_KEY, "1");
  } catch {
    // ignore storage errors in restricted browsing contexts
  }
}

interface FlightTransform {
  dx: number;
  dy: number;
  scale: number;
}

interface BirdFlightSpec {
  id: BirdSkeleton["id"];
  restPath: string;
  delayMs: number;
  durationMs: number;
  flapHz: number;
  phaseOffset: number;
  /** Cubic Bézier control points in SVG viewBox offset coordinates, ending at (0,0) */
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  /** Initial distance scale inside the startled cluster */
  startScale: number;
  /** Max bank/tilt degrees derived from flight tangent */
  maxBankDeg: number;
}

const STAGE_SIZE = 108;
// Extra SVG viewBox bleed around the 64x64 tile (8 units/side -> 80x80 viewBox = exact 135px)
// so rounded corners and inner stroke are never clipped by SVG/compositor bounds during bloom or glide.
const BADGE_BLEED = 8;
const BADGE_VIEWBOX_SIZE = 64 + BADGE_BLEED * 2;
const BADGE_SVG_SIZE = (STAGE_SIZE * BADGE_VIEWBOX_SIZE) / 64;

/**
 * 4 GPU-composited optical depth-of-field blur planes.
 * Static CSS blur per layer avoids expensive per-bird Canvas 2D software filters;
 * each rushing bird crossfades smoothly across adjacent planes as it approaches the camera.
 */
const BLUR_LAYERS = [
  { blurPx: 0, resScale: 1, padPx: 0 },
  { blurPx: 3, resScale: 0.5, padPx: 16 },
  { blurPx: 8, resScale: 0.35, padPx: 36 },
  { blurPx: 17, resScale: 0.25, padPx: 64 },
] as const;

const LAYER_BLUR_RADII = BLUR_LAYERS.map((layer) => layer.blurPx);

const SCATTER_FLOCK = generateScatterFlock(36);

/**
 * The 3 remaining birds start nestled in the center cluster alongside the larger
 * flock, recoil slightly as the rest of the birds scatter past the viewer, then
 * wheel gracefully back inward to lock into the exact BrandMark formation.
 */
const FLIGHT_SPECS: readonly BirdFlightSpec[] = [
  {
    id: "upper",
    restPath: UPPER_WING_PATH,
    delayMs: 0,
    durationMs: 1120,
    flapHz: 3.9,
    phaseOffset: 0.4,
    p0: { x: -18, y: 14 },
    p1: { x: -66, y: -26 },
    p2: { x: -20, y: -36 },
    startScale: 0.84,
    maxBankDeg: 22,
  },
  {
    id: "lead",
    restPath: LEAD_WING_PATH,
    delayMs: 35,
    durationMs: 1185,
    flapHz: 3.2,
    phaseOffset: 1.7,
    p0: { x: -6, y: 20 },
    p1: { x: -48, y: 48 },
    p2: { x: -18, y: -16 },
    startScale: 0.9,
    maxBankDeg: 20,
  },
  {
    id: "lower",
    restPath: LOWER_WING_PATH,
    delayMs: 70,
    durationMs: 1140,
    flapHz: 4.1,
    phaseOffset: 2.9,
    p0: { x: 22, y: 12 },
    p1: { x: 72, y: 28 },
    p2: { x: 26, y: 38 },
    startScale: 0.82,
    maxBankDeg: 24,
  },
];

const LANDING_TARGET: Point2D = { x: 0, y: 0 };

function buildTrailPath(points: readonly Point2D[]): string {
  if (points.length < 2) return "";
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)}`;
  }
  return d;
}

function resolveFlockPalette(): Record<ScatterBirdColorRole, string> {
  if (typeof window === "undefined") {
    return {
      ink: "#161411",
      emerald: "#18B48B",
      terracotta: "#E0673D",
      muted: "#5E574F",
    };
  }
  const styles = window.getComputedStyle(document.documentElement);
  const ink = styles.getPropertyValue("--ink-primary").trim() || "#161411";
  const muted = styles.getPropertyValue("--ink-secondary").trim() || "#5E574F";
  return {
    ink,
    emerald: "#18B48B",
    terracotta: "#E0673D",
    muted,
  };
}

/**
 * Landing-page opening sequence:
 * 1. Walking into a flock: ~28 startled birds burst outward and rush toward the
 *    viewer in 3D perspective, swelling and blooming into smooth optical
 *    depth-of-field blur as they sweep past the edges of the screen.
 * 2. The 3 remaining Popflock birds wheel gracefully back into sharp center
 *    focus with live articulated wingbeats and air-brake flare into formation.
 * 3. The Popflock rounded badge blooms behind them to crystallize the exact
 *    BrandMark icon, then glides smoothly into the upper-left header logo.
 */
export function FlockIntroReveal({
  targetRef,
  onRevealStart,
  onComplete,
}: {
  targetRef: React.RefObject<HTMLElement | null>;
  onRevealStart?: () => void;
  onComplete: () => void;
}) {
  const uid = useId();
  const sheenId = `intro-sheen-${uid}`;
  const maskId = `intro-knockout-${uid}`;

  const [phase, setPhase] = useState<IntroPhase>("flying");
  const [flight, setFlight] = useState<FlightTransform>({ dx: 0, dy: 0, scale: 1 });
  const revealStartedRef = useRef(false);

  const notifyRevealStart = () => {
    if (revealStartedRef.current) return;
    revealStartedRef.current = true;
    onRevealStart?.();
  };

  const scatterCanvasRefs = useRef<Array<HTMLCanvasElement | null>>([null, null, null, null]);

  const birdGroupRefs = useRef<Record<BirdSkeleton["id"], SVGGElement | null>>({
    upper: null,
    lead: null,
    lower: null,
  });
  const birdPathRefs = useRef<Record<BirdSkeleton["id"], SVGPathElement | null>>({
    upper: null,
    lead: null,
    lower: null,
  });
  const trailPathRefs = useRef<Record<BirdSkeleton["id"], SVGPathElement | null>>({
    upper: null,
    lead: null,
    lower: null,
  });

  useEffect(() => {
    if (isAutomatedClientOrReducedMotion()) {
      if (!revealStartedRef.current) {
        revealStartedRef.current = true;
        onRevealStart?.();
      }
      setPhase("done");
      onComplete();
      return;
    }

    let rafId = 0;
    const startTs = performance.now();
    const palette = resolveFlockPalette();

    const trails: Record<BirdSkeleton["id"], Point2D[]> = {
      upper: [],
      lead: [],
      lower: [],
    };
    let lastTrailSampleMs = -999;
    let settled = false;

    // Initialize the 4 optical blur canvas buffers
    let viewportW = window.innerWidth;
    let viewportH = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    const layerCtxs: Array<CanvasRenderingContext2D | null> = [null, null, null, null];
    const layerPixelScales: number[] = [1, 0.5, 0.35, 0.25];
    const layerDirty: boolean[] = [false, false, false, false];

    const syncCanvasSizes = () => {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      for (let i = 0; i < BLUR_LAYERS.length; i++) {
        const canvas = scatterCanvasRefs.current[i];
        if (!canvas) continue;
        const layer = BLUR_LAYERS[i];
        const cssW = viewportW + layer.padPx * 2;
        const cssH = viewportH + layer.padPx * 2;
        const pixelScale = i === 0 ? dpr : layer.resScale;
        layerPixelScales[i] = pixelScale;

        canvas.width = Math.max(1, Math.round(cssW * pixelScale));
        canvas.height = Math.max(1, Math.round(cssH * pixelScale));
        layerCtxs[i] = canvas.getContext("2d");
        layerDirty[i] = false;
      }
    };

    syncCanvasSizes();
    window.addEventListener("resize", syncCanvasSizes);

    const drawScatterBirdIntoLayer = (
      layerIdx: number,
      skeleton: BirdSkeleton,
      color: string,
      screenX: number,
      screenY: number,
      pxPerUnit: number,
      flipX: 1 | -1,
      rotationRad: number,
      stretch: number,
      flapPhase: number,
      flapAmp: number,
      alpha: number
    ) => {
      if (alpha <= 0.01) return;
      const ctx = layerCtxs[layerIdx];
      if (!ctx) return;
      const layer = BLUR_LAYERS[layerIdx];
      const scale = layerPixelScales[layerIdx];

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.translate((screenX + layer.padPx) * scale, (screenY + layer.padPx) * scale);
      ctx.rotate(rotationRad);
      ctx.scale(flipX * pxPerUnit * stretch * scale, pxPerUnit * scale);
      drawArticulatedBirdOnCanvas(ctx, skeleton, flapPhase, flapAmp, 0);
      ctx.restore();
      layerDirty[layerIdx] = true;
    };

    const tick = (now: number) => {
      const elapsed = now - startTs;
      const shouldSampleTrail = elapsed - lastTrailSampleMs >= 26;
      if (shouldSampleTrail) lastTrailSampleMs = elapsed;

      // 1. Clear dirty scatter blur planes
      for (let i = 0; i < BLUR_LAYERS.length; i++) {
        if (layerDirty[i]) {
          const ctx = layerCtxs[i];
          const canvas = scatterCanvasRefs.current[i];
          if (ctx && canvas) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          }
          layerDirty[i] = false;
        }
      }

      // 2. Render the ~28 scattering birds rushing outward & toward the camera
      const visibleScatter: Array<{
        spec: (typeof SCATTER_FLOCK)[number];
        sample: ReturnType<typeof sampleScatterBird>;
      }> = [];

      for (const spec of SCATTER_FLOCK) {
        const sample = sampleScatterBird(spec, elapsed, viewportW, viewportH, STAGE_SIZE);
        if (sample.visible) {
          visibleScatter.push({ spec, sample });
        }
      }

      // Painter's order: draw farther birds first so closer bokeh wings pass in front
      visibleScatter.sort((a, b) => b.sample.z - a.sample.z);

      for (const { spec, sample } of visibleScatter) {
        const skeleton = BIRD_SKELETONS[spec.skeletonId];
        const color = palette[spec.colorRole];
        const weights = computeBlurLayerWeights(sample.blurPx, LAYER_BLUR_RADII);

        drawScatterBirdIntoLayer(
          weights.lowerIdx,
          skeleton,
          color,
          sample.screenX,
          sample.screenY,
          sample.pxPerUnit,
          sample.flipX,
          sample.rotationRad,
          sample.stretch,
          sample.flapPhase,
          sample.flapAmp,
          sample.opacity * weights.lowerWeight
        );

        if (weights.upperWeight > 0.01 && weights.upperIdx !== weights.lowerIdx) {
          drawScatterBirdIntoLayer(
            weights.upperIdx,
            skeleton,
            color,
            sample.screenX,
            sample.screenY,
            sample.pxPerUnit,
            sample.flipX,
            sample.rotationRad,
            sample.stretch,
            sample.flapPhase,
            sample.flapAmp,
            sample.opacity * weights.upperWeight
          );
        }
      }

      // 3. Animate the 3 remaining Popflock birds wheeling back into the logo formation
      let allLanded = true;

      for (const spec of FLIGHT_SPECS) {
        const gEl = birdGroupRefs.current[spec.id];
        const pathEl = birdPathRefs.current[spec.id];
        const trailEl = trailPathRefs.current[spec.id];
        const skeleton = BIRD_SKELETONS[spec.id];

        const localMs = Math.max(0, elapsed - spec.delayMs);
        const rawT = Math.min(1, localMs / spec.durationMs);
        if (rawT < 1) allLanded = false;

        const easedT = easeOutCubic(rawT);
        const { point, tangent } = sampleCubicBezier(
          spec.p0,
          spec.p1,
          spec.p2,
          LANDING_TARGET,
          easedT
        );

        // Quick unified entry fade-in at frame 0 so the 3 hero birds belong to the initial flock
        const opacity = Math.min(1, elapsed / 75);

        // Subtle startled swell on recoil, then settle smoothly to 1.0
        const swoopSwell = Math.sin(rawT * Math.PI) * 0.07;
        const scale = spec.startScale + (1 - spec.startScale) * easedT + swoopSwell;

        // Subtle banking rotation derived from vertical climb/dive velocity, decaying smoothly to 0 deg
        const speed = Math.hypot(tangent.x, tangent.y) || 1;
        const climbRatio = tangent.y / speed;
        const bankDecay = Math.pow(1 - rawT, 1.35);
        const headingSign = tangent.x < 0 ? -1 : 1;
        const bankDeg =
          Math.max(
            -spec.maxBankDeg,
            Math.min(spec.maxBankDeg, climbRatio * spec.maxBankDeg * 1.15 * headingSign)
          ) * bankDecay;

        // Living wingbeat: lively beats as they wheel back in, smooth air-brake flare on arrival
        const flapAmp =
          rawT < 0.72
            ? 1.08
            : rawT < 1
              ? 1.08 * (1 - (rawT - 0.72) / 0.28)
              : 0;
        const flare =
          rawT > 0.75 && rawT < 1
            ? Math.sin(((rawT - 0.75) / 0.25) * Math.PI) * 0.48
            : 0;
        const flapPhase = (elapsed / 1000) * spec.flapHz * Math.PI * 2 + spec.phaseOffset;

        const d =
          rawT >= 1
            ? spec.restPath
            : buildArticulatedBirdPath(skeleton, flapPhase, flapAmp, flare);

        if (pathEl) pathEl.setAttribute("d", d);

        if (gEl) {
          gEl.style.opacity = String(opacity);
          if (rawT >= 1) {
            gEl.removeAttribute("transform");
          } else {
            const px = skeleton.pivot.x;
            const py = skeleton.pivot.y;
            gEl.setAttribute(
              "transform",
              `translate(${point.x.toFixed(2)} ${point.y.toFixed(2)}) translate(${px} ${py}) rotate(${bankDeg.toFixed(2)}) scale(${scale.toFixed(3)}) translate(${-px} ${-py})`
            );
          }
        }

        // Delicate aerodynamic slipstream wake once the birds begin carving back inward
        if (trailEl) {
          const pts = trails[spec.id];
          if (shouldSampleTrail && rawT > 0.18 && rawT < 0.96) {
            pts.push({
              x: skeleton.pivot.x + point.x,
              y: skeleton.pivot.y + point.y,
            });
            if (pts.length > 9) pts.shift();
          } else if (rawT >= 0.92 && shouldSampleTrail && pts.length > 0) {
            pts.shift();
          }
          const trailFade =
            rawT < 0.24
              ? Math.max(0, (rawT - 0.16) / 0.08)
              : rawT > 0.74
                ? Math.max(0, 1 - (rawT - 0.74) / 0.24)
                : 1;
          trailEl.setAttribute("d", buildTrailPath(pts));
          trailEl.style.opacity = String((0.26 * trailFade).toFixed(3));
        }
      }

      if (!allLanded || visibleScatter.length > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else if (!settled) {
        settled = true;
        setPhase("forming");
      }
    };

    rafId = window.requestAnimationFrame(tick);

    const formFallback = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        for (const spec of FLIGHT_SPECS) {
          const pathEl = birdPathRefs.current[spec.id];
          const gEl = birdGroupRefs.current[spec.id];
          const trailEl = trailPathRefs.current[spec.id];
          if (pathEl) pathEl.setAttribute("d", spec.restPath);
          if (gEl) {
            gEl.style.opacity = "1";
            gEl.removeAttribute("transform");
          }
          if (trailEl) trailEl.style.opacity = "0";
        }
        setPhase("forming");
      }
    }, 1340);

    const glideTimer = window.setTimeout(() => {
      const targetEl = targetRef.current;
      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        const startX = window.innerWidth / 2;
        const startY = window.innerHeight * 0.46;
        const targetX = rect.left + rect.width / 2;
        const targetY = rect.top + rect.height / 2;
        setFlight({
          dx: targetX - startX,
          dy: targetY - startY,
          scale: rect.width / STAGE_SIZE,
        });
      }
      setPhase("gliding");
      if (!revealStartedRef.current) {
        revealStartedRef.current = true;
        onRevealStart?.();
      }
    }, 1720);

    const doneTimer = window.setTimeout(() => {
      setPhase("done");
      onComplete();
    }, 2360);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!revealStartedRef.current) {
          revealStartedRef.current = true;
          onRevealStart?.();
        }
        setPhase("done");
        onComplete();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(formFallback);
      window.clearTimeout(glideTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", syncCanvasSizes);
    };
  }, [onComplete, onRevealStart, targetRef]);

  if (phase === "done") return null;

  const isFormed = phase === "forming" || phase === "gliding";
  const isGliding = phase === "gliding";

  return (
    <div
      aria-hidden="true"
      onClick={() => {
        notifyRevealStart();
        setPhase("done");
        onComplete();
      }}
      className={`fixed inset-0 z-50 select-none ${
        isGliding ? "pointer-events-none" : "cursor-pointer"
      }`}
    >
      {/* Canvas veil that softly dissolves as the logo glides into the header */}
      <div
        className="absolute inset-0 bg-[var(--bg-canvas)] transition-opacity duration-500 ease-out"
        style={{ opacity: isGliding ? 0 : 1 }}
      />

      {/* Centered logo stage -> 3 remaining birds lock in, then glide to upper-left header BrandMark */}
      <div
        className="fixed left-1/2 top-[46%] z-10 flex items-center justify-center overflow-visible will-change-transform"
        style={{
          width: STAGE_SIZE,
          height: STAGE_SIZE,
          marginLeft: -STAGE_SIZE / 2,
          marginTop: -STAGE_SIZE / 2,
          transform: isGliding
            ? `translate3d(${flight.dx}px, ${flight.dy}px, 0) scale(${flight.scale})`
            : "translate3d(0, 0, 0) scale(1)",
          transition: isGliding
            ? "transform 620ms cubic-bezier(0.22, 1, 0.36, 1)"
            : undefined,
        }}
      >
        {/* Concentric formation ripple ring (27px badge radius + 5px outset = 32px) */}
        {phase === "forming" && (
          <span className="animate-intro-ripple pointer-events-none absolute inset-[-5px] z-0 rounded-[32px] border border-[var(--border-strong)]" />
        )}

        {/* Rounded logo tile in its own HTML-animated, bleed-padded SVG so bloom overshoot never clips corners */}
        {isFormed && (
          <div className="animate-intro-badge-bloom pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-visible">
            <svg
              width={BADGE_SVG_SIZE}
              height={BADGE_SVG_SIZE}
              viewBox={`${-BADGE_BLEED} ${-BADGE_BLEED} ${BADGE_VIEWBOX_SIZE} ${BADGE_VIEWBOX_SIZE}`}
              fill="none"
              overflow="visible"
              shapeRendering="geometricPrecision"
              className="shrink-0 overflow-visible"
            >
              <defs>
                <linearGradient
                  id={sheenId}
                  x1="0"
                  y1="0"
                  x2="64"
                  y2="64"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.11" />
                  <stop offset="100%" stopColor="#000000" stopOpacity="0.1" />
                </linearGradient>
              </defs>
              <rect width="64" height="64" rx="16" ry="16" fill="var(--accent-ink)" />
              <rect width="64" height="64" rx="16" ry="16" fill={`url(#${sheenId})`} />
              <rect
                x="0.75"
                y="0.75"
                width="62.5"
                height="62.5"
                rx="15.25"
                ry="15.25"
                stroke="var(--accent-contrast)"
                strokeOpacity="0.14"
                strokeWidth="1.5"
              />
            </svg>
          </div>
        )}

        <svg
          width={STAGE_SIZE}
          height={STAGE_SIZE}
          viewBox="0 0 64 64"
          fill="none"
          overflow="visible"
          className="relative z-10 shrink-0 overflow-visible"
        >
          <defs>
            <mask id={maskId}>
              <rect x="-260" y="-260" width="584" height="584" fill="#FFFFFF" />
              {isFormed && (
                <path
                  d={LEAD_WING_PATH}
                  fill="#000000"
                  stroke="#000000"
                  strokeWidth="3.6"
                  strokeLinejoin="round"
                />
              )}
            </mask>
          </defs>

          {/* Subtle aerodynamic slipstream trails during formation curve */}
          <path
            ref={(el) => {
              trailPathRefs.current.upper = el;
            }}
            stroke="#18B48B"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="2 3.5"
            style={{ opacity: 0 }}
          />
          <path
            ref={(el) => {
              trailPathRefs.current.lead = el;
            }}
            stroke="var(--ink-primary)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="2.5 4"
            style={{ opacity: 0 }}
          />
          <path
            ref={(el) => {
              trailPathRefs.current.lower = el;
            }}
            stroke="#E0673D"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="2 3.5"
            style={{ opacity: 0 }}
          />

          {/* Flanking flock wings */}
          <g mask={isFormed ? `url(#${maskId})` : undefined}>
            <g
              ref={(el) => {
                birdGroupRefs.current.upper = el;
              }}
              style={{ opacity: 0 }}
            >
              <path
                ref={(el) => {
                  birdPathRefs.current.upper = el;
                }}
                d={UPPER_WING_PATH}
                fill="#18B48B"
              />
            </g>
            <g
              ref={(el) => {
                birdGroupRefs.current.lower = el;
              }}
              style={{ opacity: 0 }}
            >
              <path
                ref={(el) => {
                  birdPathRefs.current.lower = el;
                }}
                d={LOWER_WING_PATH}
                fill="#E0673D"
              />
            </g>
          </g>

          {/* Hero lead wing: crisp ink in open sky -> accent-contrast once badge forms */}
          <g
            ref={(el) => {
              birdGroupRefs.current.lead = el;
            }}
            style={{ opacity: 0 }}
          >
            <path
              ref={(el) => {
                birdPathRefs.current.lead = el;
              }}
              d={LEAD_WING_PATH}
              fill={isFormed ? "var(--accent-contrast)" : "var(--ink-primary)"}
              className="transition-[fill] duration-200 ease-out"
            />
          </g>
        </svg>
      </div>

      {/* Multi-plane depth-of-field scatter canvases (rendered in front of the 3 remaining birds so rushing birds pass right past the viewer) */}
      {phase === "flying" && (
        <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
          {BLUR_LAYERS.map((layer, index) => (
            <canvas
              key={layer.blurPx}
              ref={(el) => {
                scatterCanvasRefs.current[index] = el;
              }}
              className="pointer-events-none absolute will-change-transform"
              style={{
                left: -layer.padPx,
                top: -layer.padPx,
                width: `calc(100% + ${layer.padPx * 2}px)`,
                height: `calc(100% + ${layer.padPx * 2}px)`,
                filter: layer.blurPx > 0 ? `blur(${layer.blurPx}px)` : undefined,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
