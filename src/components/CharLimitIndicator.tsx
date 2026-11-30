"use client";

import React from "react";
import { useLocale } from "@/lib/i18n";
import { MAX_POST_LENGTH } from "@/lib/types";

const WARNING_THRESHOLD = 80;
const RADIUS = 8;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface CharLimitIndicatorProps {
  length: number;
  max?: number;
}

export function CharLimitIndicator({
  length,
  max = MAX_POST_LENGTH,
}: CharLimitIndicatorProps) {
  const { isZh } = useLocale();
  if (length <= 0) return null;

  const remaining = max - length;
  const isOver = remaining < 0;
  const isWarning = !isOver && remaining <= WARNING_THRESHOLD;
  const progress = Math.min(1, length / max);
  const dashOffset = CIRCUMFERENCE * (1 - progress);

  const ringColorClass = isOver
    ? "text-rose-600 dark:text-rose-400"
    : isWarning
      ? "text-amber-600 dark:text-amber-400"
      : "text-[var(--ink-primary)]/75";

  const label = isOver
    ? isZh
      ? `超出 ${Math.abs(remaining)} 字（上限 ${max} 字）`
      : `${Math.abs(remaining)} characters over the ${max}-character limit`
    : isZh
      ? `还可输入 ${remaining} 字（${length} / ${max}）`
      : `${remaining} characters remaining (${length} / ${max})`;

  return (
    <div
      className="inline-flex shrink-0 items-center gap-1.5 select-none"
      title={label}
      aria-live={isWarning || isOver ? "polite" : "off"}
      aria-label={label}
    >
      {(isWarning || isOver) && (
        <span
          className={`font-mono-code text-[11px] tabular-nums leading-none ${
            isOver
              ? "font-bold text-rose-600 dark:text-rose-400"
              : "font-semibold text-amber-600 dark:text-amber-400"
          }`}
        >
          {remaining}
        </span>
      )}
      <svg
        width="20"
        height="20"
        viewBox="0 0 20 20"
        aria-hidden="true"
        className="-rotate-90"
      >
        <circle
          cx="10"
          cy="10"
          r={RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="text-[var(--border-strong)]/60"
        />
        <circle
          cx="10"
          cy="10"
          r={RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth={isOver || isWarning ? "2.25" : "2"}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          className={`transition-[stroke-dashoffset,color] duration-150 ${ringColorClass}`}
        />
      </svg>
    </div>
  );
}
