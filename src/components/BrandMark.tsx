import React, { useId } from "react";

export const LEAD_WING_PATH =
  "M 15.5 44.5 C 22.5 31, 33.5 28.5, 38.5 35 C 41 23, 48.5 15.5, 57 16.5 C 48.5 22, 43 31, 38.5 42 C 32 36.5, 23.5 39, 15.5 44.5 Z";
export const UPPER_WING_PATH =
  "M 10.5 31.5 C 15.5 21, 23.5 19.5, 27 25 C 29 17.5, 35.5 13, 42 15 C 35.5 18.5, 31 24, 27.5 31 C 22.8 26.5, 16.5 28, 10.5 31.5 Z";
export const LOWER_WING_PATH =
  "M 27.5 51 C 31.5 43, 38.5 41.5, 42 45.5 C 43.5 39.5, 49.5 36, 55 38 C 49.5 40.8, 45.2 45.2, 42.5 51 C 38.5 47.5, 33 48.2, 27.5 51 Z";

export function BrandMark({ size = 28 }: { size?: number }) {
  const uid = useId();
  const sheenId = `brand-sheen-${uid}`;
  const maskId = `brand-knockout-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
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
        <mask id={maskId}>
          <rect width="64" height="64" fill="#FFFFFF" />
          <path
            d={LEAD_WING_PATH}
            fill="#000000"
            stroke="#000000"
            strokeWidth="3.6"
            strokeLinejoin="round"
          />
        </mask>
      </defs>

      <rect width="64" height="64" rx="16" fill="var(--accent-ink)" />
      <rect width="64" height="64" rx="16" fill={`url(#${sheenId})`} />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="15.25"
        stroke="var(--accent-contrast)"
        strokeOpacity="0.14"
        strokeWidth="1.5"
      />

      {/* Flanking flock wings with crisp knockout separation behind the hero lead wing */}
      <g mask={`url(#${maskId})`}>
        <path d={UPPER_WING_PATH} fill="#18B48B" />
        <path d={LOWER_WING_PATH} fill="#E0673D" />
      </g>

      {/* Hero soaring lead wing */}
      <path d={LEAD_WING_PATH} fill="var(--accent-contrast)" />
    </svg>
  );
}
