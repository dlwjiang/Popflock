"use client";

import React, { useEffect, useRef } from "react";
import {
  BIRD_SKELETONS,
  buildArticulatedBirdPath,
  flapGlideEnvelope,
  type BirdSkeleton,
} from "@/lib/flock-flight";
import { useLocale } from "@/lib/i18n";
import { LEAD_WING_PATH, LOWER_WING_PATH, UPPER_WING_PATH } from "./BrandMark";

interface FlockLoaderProps {
  size?: number;
  label?: string;
  labelZh?: string;
  className?: string;
}

const LOADER_BIRDS: readonly {
  id: BirdSkeleton["id"];
  flapHz: number;
  cycleSeconds: number;
  envelopeOffset: number;
  phaseOffset: number;
  driftX: number;
  driftY: number;
  driftFreqX: number;
  driftFreqY: number;
  bankDeg: number;
}[] = [
  {
    id: "upper",
    flapHz: 3.15,
    cycleSeconds: 2.7,
    envelopeOffset: 0.0,
    phaseOffset: 0.3,
    driftX: 2.8,
    driftY: 3.0,
    driftFreqX: 1.5,
    driftFreqY: 2.1,
    bankDeg: 5.5,
  },
  {
    id: "lead",
    flapHz: 2.6,
    cycleSeconds: 3.0,
    envelopeOffset: 0.95,
    phaseOffset: 1.6,
    driftX: 2.2,
    driftY: 2.6,
    driftFreqX: 1.25,
    driftFreqY: 1.75,
    bankDeg: 4.2,
  },
  {
    id: "lower",
    flapHz: 3.45,
    cycleSeconds: 2.55,
    envelopeOffset: 1.8,
    phaseOffset: 2.8,
    driftX: 3.0,
    driftY: 2.9,
    driftFreqX: 1.65,
    driftFreqY: 2.25,
    bankDeg: 6.0,
  },
];

/**
 * Animated 3-bird Popflock loading mark: the three flock silhouettes flap and
 * glide in a staggered thermal rhythm above a quiet drafting halo.
 */
export function FlockLoader({
  size = 64,
  label,
  labelZh,
  className = "",
}: FlockLoaderProps) {
  const { isZh } = useLocale();
  const displayLabel = isZh ? (labelZh ?? label) : label;

  const groupRefs = useRef<Record<BirdSkeleton["id"], SVGGElement | null>>({
    upper: null,
    lead: null,
    lower: null,
  });
  const pathRefs = useRef<Record<BirdSkeleton["id"], SVGPathElement | null>>({
    upper: null,
    lead: null,
    lower: null,
  });

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let rafId = 0;
    const startTs = performance.now();

    const tick = (now: number) => {
      rafId = 0;
      if (document.visibilityState === "hidden") return;
      const sec = (now - startTs) / 1000;

      for (const spec of LOADER_BIRDS) {
        const skeleton = BIRD_SKELETONS[spec.id];
        const env = flapGlideEnvelope(sec, spec.cycleSeconds, spec.envelopeOffset);
        const phase = sec * spec.flapHz * Math.PI * 2 + spec.phaseOffset;

        // Slight positive glide dihedral during coasting intervals
        const glideFlare = (1 - env) * 0.28;
        const d = buildArticulatedBirdPath(skeleton, phase, env * 0.78, glideFlare);

        const pathEl = pathRefs.current[spec.id];
        if (pathEl) pathEl.setAttribute("d", d);

        const gEl = groupRefs.current[spec.id];
        if (gEl) {
          const dx = Math.sin(sec * spec.driftFreqX + spec.phaseOffset) * spec.driftX;
          const dy = Math.cos(sec * spec.driftFreqY + spec.phaseOffset * 0.7) * spec.driftY;
          const bank = Math.cos(sec * spec.driftFreqX + spec.phaseOffset) * spec.bankDeg;
          const px = skeleton.pivot.x;
          const py = skeleton.pivot.y;
          gEl.setAttribute(
            "transform",
            `translate(${dx.toFixed(2)} ${dy.toFixed(2)}) translate(${px} ${py}) rotate(${bank.toFixed(2)}) translate(${-px} ${-py})`
          );
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const startIfVisible = () => {
      if (document.visibilityState !== "hidden" && rafId === 0) {
        rafId = window.requestAnimationFrame(tick);
      } else if (document.visibilityState === "hidden" && rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    document.addEventListener("visibilitychange", startIfVisible);
    startIfVisible();
    return () => {
      document.removeEventListener("visibilitychange", startIfVisible);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={displayLabel ?? (isZh ? "加载中" : "Loading")}
      className={`inline-flex flex-col items-center justify-center gap-3.5 ${className}`}
    >
      <div className="relative flex items-center justify-center">
        {/* Soft drafting halo behind the flapping flock */}
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          fill="none"
          overflow="visible"
          aria-hidden="true"
          className="shrink-0"
        >
          <circle
            cx="32"
            cy="32"
            r="28"
            stroke="var(--border-strong)"
            strokeWidth="1.2"
            strokeDasharray="3 5"
            className="animate-flock-halo"
          />

          {/* Upper emerald wing */}
          <g
            ref={(el) => {
              groupRefs.current.upper = el;
            }}
          >
            <path
              ref={(el) => {
                pathRefs.current.upper = el;
              }}
              d={UPPER_WING_PATH}
              fill="#18B48B"
            />
          </g>

          {/* Lower coral wing */}
          <g
            ref={(el) => {
              groupRefs.current.lower = el;
            }}
          >
            <path
              ref={(el) => {
                pathRefs.current.lower = el;
              }}
              d={LOWER_WING_PATH}
              fill="#E0673D"
            />
          </g>

          {/* Lead ink/ivory wing */}
          <g
            ref={(el) => {
              groupRefs.current.lead = el;
            }}
          >
            <path
              ref={(el) => {
                pathRefs.current.lead = el;
              }}
              d={LEAD_WING_PATH}
              fill="var(--ink-primary)"
            />
          </g>
        </svg>
      </div>

      {displayLabel && (
        <p className="font-mono-code text-xs tracking-tight text-[var(--ink-muted)] sm:text-sm">
          {displayLabel}
        </p>
      )}
    </div>
  );
}
