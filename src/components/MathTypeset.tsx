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
  { text: string; bg: string; underline: string; caption: string }
> = {
  amber: {
    text: "text-[var(--math-ochre)]",
    bg: "bg-[var(--math-ochre-bg)]",
    underline: "decoration-[var(--math-ochre-border)]",
    caption: "border-[var(--math-ochre-border)] bg-[var(--math-ochre-bg)] text-[var(--math-ochre)]",
  },
  sky: {
    text: "text-[var(--math-cerulean)]",
    bg: "bg-[var(--math-cerulean-bg)]",
    underline: "decoration-[var(--math-cerulean-border)]",
    caption:
      "border-[var(--math-cerulean-border)] bg-[var(--math-cerulean-bg)] text-[var(--math-cerulean)]",
  },
  emerald: {
    text: "text-[var(--math-sage)]",
    bg: "bg-[var(--math-sage-bg)]",
    underline: "decoration-[var(--math-sage-border)]",
    caption: "border-[var(--math-sage-border)] bg-[var(--math-sage-bg)] text-[var(--math-sage)]",
  },
  violet: {
    text: "text-[var(--math-plum)]",
    bg: "bg-[var(--math-plum-bg)]",
    underline: "decoration-[var(--math-plum-border)]",
    caption: "border-[var(--math-plum-border)] bg-[var(--math-plum-bg)] text-[var(--math-plum)]",
  },
  rose: {
    text: "text-[var(--math-terracotta)]",
    bg: "bg-[var(--math-terracotta-bg)]",
    underline: "decoration-[var(--math-terracotta-border)]",
    caption:
      "border-[var(--math-terracotta-border)] bg-[var(--math-terracotta-bg)] text-[var(--math-terracotta)]",
  },
  teal: {
    text: "text-[var(--math-sage)]",
    bg: "bg-[var(--math-sage-bg)]",
    underline: "decoration-[var(--math-sage-border)]",
    caption: "border-[var(--math-sage-border)] bg-[var(--math-sage-bg)] text-[var(--math-sage)]",
  },
  orange: {
    text: "text-[var(--math-terracotta)]",
    bg: "bg-[var(--math-terracotta-bg)]",
    underline: "decoration-[var(--math-terracotta-border)]",
    caption:
      "border-[var(--math-terracotta-border)] bg-[var(--math-terracotta-bg)] text-[var(--math-terracotta)]",
  },
  neutral: {
    text: "text-[var(--ink-primary)]",
    bg: "bg-[var(--bg-subtle)]",
    underline: "decoration-current/40",
    caption: "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)]",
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
      className={`overflow-x-auto [scrollbar-width:thin] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/85 ${paddingClass} ${className}`}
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
        className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-semibold ${s.text} ${
          soft ? s.bg : ""
        }`}
      >
        {children}
      </span>
      {caption && (
        <span
          style={{ fontFamily: "system-ui, -apple-system, sans-serif" }}
          className={`mt-1.5 whitespace-nowrap rounded-full border px-2 py-[1px] text-[9.5px] font-medium tracking-tight ${s.caption}`}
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
