"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { MentionTarget } from "@/lib/mentions";
import {
  buildMorphFrameRuns,
  computeMorphDuration,
  splitMorphParagraphs,
  stripMarkdownForMorph,
  toChars,
  type MorphRun,
} from "@/lib/text-morph";
import { renderTextWithMentions } from "./MentionText";

/**
 * Renders a single frame of MorphRun[] (static text with optional colored mentions +
 * Linotype baseline-rise active frontier chunks).
 */
export function MorphRunsInline({
  runs,
  mentions,
}: {
  runs: readonly MorphRun[];
  mentions?: readonly MentionTarget[];
}) {
  return (
    <>
      {runs.map((run, idx) => {
        if (run.kind === "active") {
          const p = run.localP ?? 0.5;
          const inv = 1 - p;
          const ty = Math.round(inv * 55);
          const op = Number((0.35 + p * 0.65).toFixed(2));
          return (
            <span key={idx} className="tm-clip" aria-hidden="true">
              <span
                className="tm-rise"
                style={{
                  transform: `translate3d(0, ${ty}%, 0)`,
                  opacity: op,
                }}
              >
                {run.text}
              </span>
            </span>
          );
        }

        return (
          <React.Fragment key={idx}>
            {renderTextWithMentions(run.text, mentions, `tm-${idx}`)}
          </React.Fragment>
        );
      })}
    </>
  );
}

/**
 * Wraps static rich content (`children`, e.g. `<RedlineText />` or `<SimpleMarkdown />`)
 * and plays a Linotype baseline-rise glyph morph animation whenever:
 * - it mounts with `animateOnMount={true}` (e.g. a newly arriving post, Blind Mode reveal,
 *   or freshly generated AI summary), or
 * - `text` changes while mounted (e.g. a live remote edit or updated pinned summary).
 *
 * Once settled (or under `prefers-reduced-motion`), renders `children` directly with zero
 * extra DOM overhead.
 */
export function MorphText({
  text,
  mentions,
  animateOnMount = false,
  className = "",
  children,
}: {
  text: string;
  mentions?: readonly MentionTarget[];
  animateOnMount?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const cleanText = useMemo(() => stripMarkdownForMorph(text), [text]);
  const targetChars = useMemo(() => toChars(cleanText), [cleanText]);

  const initialAnimateRef = useRef(animateOnMount);
  const [morphRuns, setMorphRuns] = useState<MorphRun[] | null>(() =>
    animateOnMount && cleanText.length > 0 ? [] : null
  );
  const currentCharsRef = useRef<string[]>(
    animateOnMount && cleanText.length > 0 ? [] : targetChars
  );
  const prevCleanTextRef = useRef<string | null>(
    animateOnMount ? null : cleanText
  );
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const isInitialMorph = prevCleanTextRef.current === null && initialAnimateRef.current;
    const textChanged = prevCleanTextRef.current !== null && prevCleanTextRef.current !== cleanText;

    if (!isInitialMorph && !textChanged) {
      currentCharsRef.current = targetChars;
      prevCleanTextRef.current = cleanText;
      setMorphRuns(null);
      return;
    }

    const fromChars = isInitialMorph ? [] : currentCharsRef.current;
    prevCleanTextRef.current = cleanText;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reduced || targetChars.length === 0) {
      currentCharsRef.current = targetChars;
      setMorphRuns(null);
      return;
    }

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const duration = computeMorphDuration(fromChars.length, targetChars.length);
    let t0 = performance.now();
    let hiddenAt: number | null = null;
    let lastRenderKey = "";

    const tick = (now: number) => {
      if (document.visibilityState === "hidden") {
        rafRef.current = null;
        return;
      }

      const elapsed = now - t0;
      const progress = Math.min(1, elapsed / duration);

      if (progress >= 1) {
        rafRef.current = null;
        currentCharsRef.current = targetChars;
        setMorphRuns(null);
        return;
      }

      const tickBucket = Math.floor(elapsed / 44);
      const pBucket = Math.floor(progress * 36);
      const renderKey = `${pBucket}:${tickBucket}`;

      if (renderKey !== lastRenderKey) {
        lastRenderKey = renderKey;
        const nextRuns = buildMorphFrameRuns(
          fromChars,
          targetChars,
          progress,
          tickBucket
        );
        currentCharsRef.current = nextRuns.flatMap((r) => toChars(r.text));
        setMorphRuns(nextRuns);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = performance.now();
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      } else if (hiddenAt !== null) {
        t0 += performance.now() - hiddenAt;
        hiddenAt = null;
        if (rafRef.current === null) {
          rafRef.current = requestAnimationFrame(tick);
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (document.visibilityState !== "hidden") {
      rafRef.current = requestAnimationFrame(tick);
    } else {
      hiddenAt = t0;
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cleanText, targetChars]);

  if (morphRuns === null) {
    return <>{children}</>;
  }

  const paragraphs = splitMorphParagraphs(morphRuns);

  return (
    <div
      className={`text-[var(--ink-primary)] break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 ${className}`}
      aria-label={cleanText}
    >
      {paragraphs.map((paraRuns, pIdx) => (
        <p key={pIdx} className="my-1.5 whitespace-pre-wrap text-sm leading-relaxed">
          <MorphRunsInline runs={paraRuns} mentions={mentions} />
        </p>
      ))}
    </div>
  );
}
