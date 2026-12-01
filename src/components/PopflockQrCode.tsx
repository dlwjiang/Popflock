"use client";

import React, { useId, useMemo } from "react";
import { LEAD_WING_PATH, LOWER_WING_PATH, UPPER_WING_PATH } from "./BrandMark";
import { getSlugAccentColor } from "@/lib/colors";
import { buildPopflockQrLayout } from "@/lib/qr-svg";

function mixHexWithInk(hex: string, weight: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#18181B";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) return "#18181B";
  const inkR = 20;
  const inkG = 20;
  const inkB = 23;
  const mix = (a: number, c: number) => Math.round(a * weight + c * (1 - weight));
  const toHex = (v: number) => v.toString(16).padStart(2, "0");
  return `#${toHex(mix(r, inkR))}${toHex(mix(g, inkG))}${toHex(mix(b, inkB))}`;
}

export function PopflockQrCode({
  value,
  slug,
  accentHex,
  label,
  portalActive = false,
  className = "h-full w-full",
}: {
  value: string;
  slug: string;
  accentHex?: string;
  label: string;
  /** Pulses the center Popflock portal when a newcomer pops in */
  portalActive?: boolean;
  className?: string;
}) {
  const uid = useId();
  const dataGradId = `pf-qr-grad-${uid}`;
  const badgeMaskId = `pf-qr-ko-${uid}`;
  const portalBgId = `pf-qr-portal-${uid}`;

  const resolvedAccent = accentHex ?? getSlugAccentColor(slug).hex;
  const deepAccentInk = useMemo(() => mixHexWithInk(resolvedAccent, 0.28), [resolvedAccent]);
  const layout = useMemo(() => buildPopflockQrLayout(value), [value]);

  const { viewBoxSize, dataPath, finders, badge } = layout;
  const portalRadius = badge.span / 2 - 0.85;
  const iconBoxSize = portalRadius * 1.44;
  const iconScale = iconBoxSize / 64;

  return (
    <svg
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      role="img"
      aria-label={label}
      className={className}
      shapeRendering="geometricPrecision"
    >
      <defs>
        <linearGradient
          id={dataGradId}
          x1="0"
          y1="0"
          x2={viewBoxSize}
          y2={viewBoxSize}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#18181B" />
          <stop offset="100%" stopColor={deepAccentInk} />
        </linearGradient>

        <radialGradient id={portalBgId} cx="46%" cy="38%" r="62%">
          <stop offset="0%" stopColor={portalActive ? "#1F3B36" : "#2A2A33"} />
          <stop offset="68%" stopColor="#17171E" />
          <stop offset="100%" stopColor="#0E0E13" />
        </radialGradient>

        <mask id={badgeMaskId}>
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

      {/* Crisp white quiet zone */}
      <rect width={viewBoxSize} height={viewBoxSize} rx="2" fill="#FFFFFF" />

      {/* Windstream horizontal pill data modules */}
      <path d={dataPath} fill={`url(#${dataGradId})`} />

      {/* Stylized 3-corner leaf/teardrop finder eyes pointing toward the center portal */}
      {finders.map((eye, idx) => (
        <g key={idx}>
          <path
            d={eye.outerPath}
            fill="none"
            stroke="#18181B"
            strokeWidth={1}
            strokeLinejoin="round"
          />
          <path d={eye.innerPath} fill={resolvedAccent} />
        </g>
      ))}

      {/* Center Popflock Portal inside safe ECC-H circular halo */}
      <circle
        cx={badge.cx}
        cy={badge.cy}
        r={badge.span / 2 + 0.12}
        fill="#FFFFFF"
      />
      {/* Subtle outer portal aura ring */}
      <circle
        cx={badge.cx}
        cy={badge.cy}
        r={badge.span / 2 - 0.32}
        fill="none"
        stroke={portalActive ? "#24C99E" : resolvedAccent}
        strokeOpacity={portalActive ? "0.55" : "0.24"}
        strokeWidth={portalActive ? "0.48" : "0.32"}
        className={portalActive ? "qr-portal-aura-active" : undefined}
      />
      {/* Dark portal core */}
      <circle
        cx={badge.cx}
        cy={badge.cy}
        r={portalRadius}
        fill={`url(#${portalBgId})`}
        stroke={portalActive ? "#24C99E" : resolvedAccent}
        strokeOpacity={portalActive ? "0.85" : "0.42"}
        strokeWidth="0.28"
      />
      {/* Inner dashed orbital ring */}
      <circle
        cx={badge.cx}
        cy={badge.cy}
        r={portalRadius - 0.55}
        fill="none"
        stroke="#FAF9F6"
        strokeOpacity={portalActive ? "0.42" : "0.18"}
        strokeWidth="0.18"
        strokeDasharray="1.15 0.85"
        className={portalActive ? "qr-portal-orbit-spin" : undefined}
        style={{ transformOrigin: `${badge.cx}px ${badge.cy}px` }}
      />
      {/* Popflock 3-wing emblem inside portal */}
      <g
        transform={`translate(${badge.cx - iconBoxSize / 2}, ${badge.cy - iconBoxSize / 2}) scale(${iconScale})`}
      >
        <g mask={`url(#${badgeMaskId})`}>
          <path d={UPPER_WING_PATH} fill="#24C99E" />
          <path d={LOWER_WING_PATH} fill="#EB744A" />
        </g>
        <path d={LEAD_WING_PATH} fill="#FAF9F6" />
      </g>
    </svg>
  );
}
