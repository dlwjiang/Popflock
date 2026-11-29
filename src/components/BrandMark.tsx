import React from "react";

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="64" height="64" rx="16" fill="var(--accent-ink)" />
      <rect x="13" y="15" width="38" height="10" rx="4" fill="var(--accent-contrast)" />
      <rect x="13" y="15" width="7" height="10" rx="3" fill="#C85A32" />
      <rect
        x="13"
        y="29"
        width="38"
        height="10"
        rx="4"
        fill="var(--accent-contrast)"
        fillOpacity="0.9"
      />
      <rect x="13" y="29" width="7" height="10" rx="3" fill="#0F8B6D" />
      <rect
        x="13"
        y="43"
        width="26"
        height="10"
        rx="4"
        fill="var(--accent-contrast)"
        fillOpacity="0.82"
      />
      <rect x="13" y="43" width="7" height="10" rx="3" fill="#2563EB" />
    </svg>
  );
}
