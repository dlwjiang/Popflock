"use client";

import React from "react";

export type MathColor =
  | "amber"
  | "sky"
  | "emerald"
  | "violet"
  | "rose"
  | "teal"
  | "orange"
  | "neutral";

const COLOR_STYLES: Record<
  MathColor,
  { text: string; bg: string; underline: string; pill: string }
> = {
  amber: {
    text: "text-amber-700 dark:text-amber-300",
    bg: "bg-amber-500/12 dark:bg-amber-400/15",
    underline: "decoration-amber-500/60",
    pill: "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  },
  sky: {
    text: "text-sky-700 dark:text-sky-300",
    bg: "bg-sky-500/12 dark:bg-sky-400/15",
    underline: "decoration-sky-500/60",
    pill: "border-sky-500/25 bg-sky-500/10 text-sky-800 dark:text-sky-200",
  },
  emerald: {
    text: "text-emerald-700 dark:text-emerald-300",
    bg: "bg-emerald-500/12 dark:bg-emerald-400/15",
    underline: "decoration-emerald-500/60",
    pill: "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
  },
  violet: {
    text: "text-violet-700 dark:text-violet-300",
    bg: "bg-violet-500/12 dark:bg-violet-400/15",
    underline: "decoration-violet-500/60",
    pill: "border-violet-500/25 bg-violet-500/10 text-violet-800 dark:text-violet-200",
  },
  rose: {
    text: "text-rose-700 dark:text-rose-300",
    bg: "bg-rose-500/12 dark:bg-rose-400/15",
    underline: "decoration-rose-500/60",
    pill: "border-rose-500/25 bg-rose-500/10 text-rose-800 dark:text-rose-200",
  },
  teal: {
    text: "text-teal-700 dark:text-teal-300",
    bg: "bg-teal-500/12 dark:bg-teal-400/15",
    underline: "decoration-teal-500/60",
    pill: "border-teal-500/25 bg-teal-500/10 text-teal-800 dark:text-teal-200",
  },
  orange: {
    text: "text-orange-700 dark:text-orange-300",
    bg: "bg-orange-500/12 dark:bg-orange-400/15",
    underline: "decoration-orange-500/60",
    pill: "border-orange-500/25 bg-orange-500/10 text-orange-800 dark:text-orange-200",
  },
  neutral: {
    text: "text-[var(--ink-primary)]",
    bg: "bg-[var(--bg-subtle)]",
    underline: "decoration-current/40",
    pill: "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]",
  },
};

const MATH_FONT: React.CSSProperties = {
  fontFamily:
    '"Cambria Math", "STIX Two Math", "Latin Modern Math", Georgia, "Times New Roman", serif',
};

export function MathDisplay({
  children,
  size = "lg",
  className = "",
}: {
  children: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const sizeClass =
    size === "xl"
      ? "text-xl sm:text-2xl"
      : size === "lg"
        ? "text-base sm:text-xl"
        : size === "md"
          ? "text-sm sm:text-base"
          : "text-[13px] sm:text-[14.5px] xl:text-[15.5px]";

  const paddingClass =
    size === "sm"
      ? "px-3 py-3.5 sm:px-4 sm:py-4"
      : "px-4 py-4 sm:px-6 sm:py-5";

  return (
    <div
      style={MATH_FONT}
      className={`overflow-x-auto [scrollbar-width:thin] rounded-2xl border border-[var(--border-hairline)] bg-gradient-to-b from-[var(--bg-subtle)]/75 to-[var(--bg-canvas)]/70 ${paddingClass} ${className}`}
    >
      <div
        className={`mx-auto flex w-fit max-w-none items-center gap-y-2 whitespace-nowrap leading-none text-[var(--ink-primary)] ${sizeClass}`}
      >
        {children}
      </div>
    </div>
  );
}

/** Color-coded mathematical variable or sub-expression with optional friendly micro-caption underneath. */
export function MTerm({
  color = "neutral",
  caption,
  children,
  soft = false,
}: {
  color?: MathColor;
  caption?: string;
  children: React.ReactNode;
  soft?: boolean;
}) {
  const s = COLOR_STYLES[color];
  return (
    <span className="inline-flex flex-col items-center align-middle">
      <span
        className={`inline-flex items-center rounded-lg px-1.5 py-0.5 font-semibold ${s.text} ${
          soft ? s.bg : ""
        }`}
      >
        {children}
      </span>
      {caption && (
        <span
          style={{ fontFamily: "system-ui, -apple-system, sans-serif" }}
          className={`mt-1 whitespace-nowrap rounded-full border px-1.5 py-[1px] text-[9.5px] font-semibold tracking-tight ${s.pill}`}
        >
          {caption}
        </span>
      )}
    </span>
  );
}

/** Italic math variable with optional subscript. */
export function MVar({
  children,
  sub,
  italic = true,
}: {
  children: React.ReactNode;
  sub?: React.ReactNode;
  italic?: boolean;
}) {
  return (
    <span className="inline-flex items-baseline">
      <span className={italic ? "italic" : "not-italic"}>{children}</span>
      {sub !== undefined && (
        <sub className="ml-[1px] text-[0.62em] font-semibold not-italic leading-none opacity-85">
          {sub}
        </sub>
      )}
    </span>
  );
}

/** Upright mathematical function name like ln, min, max, clamp, round. */
export function MFn({ children }: { children: React.ReactNode }) {
  return <span className="not-italic font-normal tracking-tight opacity-90">{children}</span>;
}

/** Spaced math operator (=, +, −, ×, ·, >, ≥). */
export function MOp({ children }: { children: React.ReactNode }) {
  return <span className="mx-1.5 inline-block not-italic opacity-75">{children}</span>;
}

/** True stacked mathematical fraction with horizontal vinculum bar. */
export function MFrac({
  num,
  den,
  compact = false,
}: {
  num: React.ReactNode;
  den: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <span
      className={`mx-1 inline-flex flex-col items-center justify-center align-middle leading-tight ${
        compact ? "text-[0.78em]" : "text-[0.86em]"
      }`}
    >
      <span className="px-1 pb-[2px]">{num}</span>
      <span className="h-[1.5px] w-full rounded-full bg-current opacity-65" />
      <span className="px-1 pt-[2px]">{den}</span>
    </span>
  );
}

/** Base with raised mathematical exponent (supports stacked fractions inside the exponent!). */
export function MPow({
  base,
  exp,
}: {
  base: React.ReactNode;
  exp: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-start leading-none">
      <span className="self-end">{base}</span>
      <sup className="-mt-[0.35em] ml-[1.5px] inline-flex items-center text-[0.68em] leading-none">
        {exp}
      </sup>
    </span>
  );
}

/** Big summation sigma ∑ with lower and upper limits. */
export function MSum({
  lower,
  upper,
}: {
  lower?: React.ReactNode;
  upper?: React.ReactNode;
}) {
  return (
    <span className="mx-1 inline-flex flex-col items-center justify-center align-middle leading-none">
      {upper && <span className="mb-[1px] text-[0.52em] opacity-80">{upper}</span>}
      <span className="text-[1.45em] font-normal leading-[0.9] not-italic">∑</span>
      {lower && <span className="mt-[1px] text-[0.52em] opacity-80">{lower}</span>}
    </span>
  );
}

/** Square-root radical with seamless SVG checkmark + horizontal overbar. */
export function MSqrt({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-stretch align-middle leading-none">
      <svg
        viewBox="0 0 12 20"
        aria-hidden="true"
        className="-mr-[0.5px] h-[1.18em] w-[0.65em] shrink-0 overflow-visible"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M1 12.2 L3.4 11.4 L6.4 18.4 L11.8 1.2" />
      </svg>
      <span className="border-t-[1.5px] border-current px-[3px] pt-[1.5px] leading-none">
        {children}
      </span>
    </span>
  );
}

/** Tall delimiters (parentheses or brackets) that scale cleanly around stacked expressions. */
export function MGroup({
  left = "(",
  right = ")",
  tall = false,
  children,
}: {
  left?: string;
  right?: string;
  tall?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center align-middle">
      <span
        className={`not-italic font-light opacity-70 ${
          tall ? "mx-1 inline-block scale-x-[0.88] scale-y-[1.35] text-[1.18em]" : "mx-[1px]"
        }`}
      >
        {left}
      </span>
      <span className="inline-flex items-center">{children}</span>
      <span
        className={`not-italic font-light opacity-70 ${
          tall ? "mx-1 inline-block scale-x-[0.88] scale-y-[1.35] text-[1.18em]" : "mx-[1px]"
        }`}
      >
        {right}
      </span>
    </span>
  );
}
