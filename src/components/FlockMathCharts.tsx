"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FlockPaceParams } from "@/lib/flock-mode";
import {
  buildAreaUnderPath,
  buildMonotoneSplinePath,
  computeTooltipAnchor,
  createLinearScale,
  type Point2D,
} from "@/lib/chart-geometry";

export interface EnergyRacePoint {
  t: number;
  quiet: number;
  popular: number;
  revived: number;
}

/**
 * Observes a chart container's exact pixel width so SVG viewBoxes render in
 * 1:1 CSS pixels — zero stroke stretching, zero oval dots, exact tick alignment.
 */
export function useChartWidth(fallbackWidth = 560) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(fallbackWidth);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 40) {
        setWidth((prev) => (prev === next ? prev : next));
      }
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return { ref, width };
}

/**
 * Interactive 120-minute 3-thread Energy Race chart.
 * Pixel-accurate SVG with Fritsch-Carlson monotone splines, sharp 60m revival
 * step, non-colliding Y-axis Ember horizon marker, and floating glass tooltip.
 */
export function EnergyRaceChart({
  points,
  maxE,
  paceLabel,
  isZh,
}: {
  points: readonly EnergyRacePoint[];
  maxE: number;
  paceLabel: string;
  isZh: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const { ref: containerRef, width } = useChartWidth(680);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const height = 276;
  const pad = { top: 26, right: 20, bottom: 32, left: 44 };
  const plotLeft = pad.left;
  const plotRight = Math.max(plotLeft + 40, width - pad.right);
  const plotTop = pad.top;
  const plotBottom = height - pad.bottom;

  // Round Y ceiling slightly up so top curve has breathing room
  const yCeiling = useMemo(() => {
    const nice = Math.ceil((maxE * 1.08) / 2) * 2;
    return Math.max(10, nice);
  }, [maxE]);

  const xScale = useMemo(
    () => createLinearScale([0, 120], [plotLeft, plotRight]),
    [plotLeft, plotRight]
  );
  const yScale = useMemo(
    () => createLinearScale([0, yCeiling], [plotBottom, plotTop]),
    [yCeiling, plotBottom, plotTop]
  );

  const geometry = useMemo(() => {
    const quietPts: Point2D[] = [];
    const popPts: Point2D[] = [];
    const revPts: Point2D[] = [];

    for (const p of points) {
      const x = xScale.map(p.t);
      quietPts.push({ x, y: yScale.clampMap(p.quiet) });
      popPts.push({ x, y: yScale.clampMap(p.popular) });
      revPts.push({ x, y: yScale.clampMap(p.revived) });
    }

    const quietLine = buildMonotoneSplinePath(quietPts);
    const popLine = buildMonotoneSplinePath(popPts);
    const revLine = buildMonotoneSplinePath(revPts, { stepBreakDx: 1.5 });

    const firstX = quietPts[0]?.x ?? plotLeft;
    const lastX = quietPts[quietPts.length - 1]?.x ?? plotRight;

    const revIdx = points.findIndex((p) => p.t === 60 && p.revived > 2.5);
    const safeRevIdx = revIdx >= 0 ? revIdx : Math.floor(points.length / 2);
    const revPeakPt = revPts[safeRevIdx] ?? { x: xScale.map(60), y: plotTop + 40 };

    return {
      quietLine,
      popLine,
      popArea: buildAreaUnderPath(popLine, firstX, lastX, plotBottom),
      revLine,
      revArea: buildAreaUnderPath(revLine, firstX, lastX, plotBottom),
      revIdx: safeRevIdx,
      revPeakPt,
    };
  }, [points, xScale, yScale, plotLeft, plotRight, plotBottom, plotTop]);

  const isHovering = hoverIdx !== null;
  const activeIdx = hoverIdx ?? geometry.revIdx;
  const activePt = points[activeIdx] ?? points[0];

  const activeX = activePt ? xScale.map(activePt.t) : xScale.map(60);
  const activeQuietY = activePt ? yScale.clampMap(activePt.quiet) : plotBottom;
  const activePopY = activePt ? yScale.clampMap(activePt.popular) : plotBottom;
  const activeRevY = activePt ? yScale.clampMap(activePt.revived) : plotBottom;

  const emberY = yScale.clampMap(1.3);
  const yTicks = useMemo(() => {
    const mid = Math.round(yCeiling / 2);
    return [0, mid, yCeiling];
  }, [yCeiling]);
  const xTicks = [0, 30, 60, 90, 120] as const;

  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || points.length === 0) return;
    const localX = e.clientX - rect.left;
    const targetT = Math.max(0, Math.min(120, xScale.invert(localX)));
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = Math.abs(points[i].t - targetT);
      if (d < bestDist || (d === bestDist && points[i].revived > points[bestIdx].revived)) {
        bestDist = d;
        bestIdx = i;
      }
    }
    setHoverIdx(bestIdx);
  };

  const tooltipWidth = 178;
  const tooltipPos = computeTooltipAnchor(activeX, width, tooltipWidth, 14);
  const showRevivalCallout = !isHovering || Math.abs((activePt?.t ?? 60) - 60) > 14;

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-3.5">
      {/* Header + Inline Legend */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[var(--ink-primary)]">
            {isZh
              ? `120 分钟能量曲线（${paceLabel} 节奏）`
              : `120-Minute Energy Race (${paceLabel} tempo)`}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {isZh
              ? "在图上移动指针或拖动，逐分钟对比三种帖子的衰减与 60m 老帖复活瞬间。"
              : "Hover or drag anywhere across the plot to compare all three trajectories minute by minute."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] font-medium text-[var(--ink-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 border-t-2 border-dashed border-[var(--math-slate)]" />
            {isZh ? "安静新帖" : "Quiet"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--math-ochre-stroke)]" />
            {isZh ? "高人气热帖" : "Popular"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--math-sage-stroke)]" />
            {isZh ? "60m 复活" : "Revived"}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[var(--math-plum)]">
            <span className="h-0.5 w-3.5 border-t border-dashed border-[var(--math-plum-stroke)]" />
            {isZh ? "余烬线 1.3" : "Ember 1.3"}
          </span>
        </div>
      </div>

      {/* Pixel-Accurate Interactive SVG Plot */}
      <div
        ref={containerRef}
        onPointerMove={handlePointer}
        onPointerDown={handlePointer}
        onPointerLeave={() => setHoverIdx(null)}
        className="relative w-full cursor-crosshair select-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 touch-none"
        style={{ height }}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block overflow-visible"
          role="img"
          aria-label={isZh ? "双时间尺度衰减曲线图" : "Dual-timescale decay comparison chart"}
        >
          <defs>
            <linearGradient id={`${uid}-pop`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--math-ochre-stroke)" stopOpacity="0.14" />
              <stop offset="100%" stopColor="var(--math-ochre-stroke)" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id={`${uid}-rev`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--math-sage-stroke)" stopOpacity="0.15" />
              <stop offset="100%" stopColor="var(--math-sage-stroke)" stopOpacity="0.01" />
            </linearGradient>
            <clipPath id={`${uid}-clip`}>
              <rect
                x={plotLeft}
                y={plotTop - 4}
                width={plotRight - plotLeft}
                height={plotBottom - plotTop + 8}
              />
            </clipPath>
          </defs>

          {/* Horizontal gridlines + exact Y-axis labels */}
          {yTicks.map((val) => {
            const y = yScale.map(val);
            return (
              <g key={val}>
                <line
                  x1={plotLeft}
                  x2={plotRight}
                  y1={y}
                  y2={y}
                  stroke="var(--border-hairline)"
                  strokeWidth={1}
                />
                <text
                  x={plotLeft - 10}
                  y={y}
                  textAnchor="end"
                  dominantBaseline="central"
                  fill="var(--ink-muted)"
                  fontSize="10.5"
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Vertical subtle gridlines + exact X-axis labels */}
          {xTicks.map((t) => {
            const x = xScale.map(t);
            const isReviveTick = t === 60;
            return (
              <g key={t}>
                {t > 0 && t < 120 && (
                  <line
                    x1={x}
                    x2={x}
                    y1={plotTop}
                    y2={plotBottom}
                    stroke={isReviveTick ? "var(--math-sage-stroke)" : "var(--border-hairline)"}
                    strokeOpacity={isReviveTick ? 0.28 : 1}
                    strokeDasharray={isReviveTick ? "3 3" : undefined}
                    strokeWidth={1}
                  />
                )}
                <text
                  x={x}
                  y={plotBottom + 18}
                  textAnchor="middle"
                  fill={isReviveTick ? "var(--math-sage)" : "var(--ink-muted)"}
                  fontWeight={isReviveTick ? 700 : 500}
                  fontSize="10.5"
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                >
                  {isReviveTick ? "60m ⚡" : `${t}m`}
                </text>
              </g>
            );
          })}

          {/* Shaded Ember Zone below E = 1.3 + dedicated Y-axis 1.3 pill (zero curve overlap) */}
          <rect
            x={plotLeft}
            y={emberY}
            width={plotRight - plotLeft}
            height={Math.max(0, plotBottom - emberY)}
            fill="var(--math-plum-stroke)"
            fillOpacity={0.055}
          />
          <line
            x1={plotLeft}
            x2={plotRight}
            y1={emberY}
            y2={emberY}
            stroke="var(--math-plum-stroke)"
            strokeOpacity={0.5}
            strokeWidth={1.25}
            strokeDasharray="4 4"
          />
          <g transform={`translate(${plotLeft - 6}, ${emberY})`}>
            <rect
              x={-30}
              y={-8.5}
              width={28}
              height={17}
              rx={5}
              fill="var(--math-plum-bg)"
              stroke="var(--math-plum-border)"
              strokeWidth={1}
            />
            <text
              x={-16}
              y={0.5}
              textAnchor="middle"
              dominantBaseline="central"
              fill="var(--math-plum)"
              fontSize="9.5"
              fontWeight={700}
              fontFamily="var(--font-mono, ui-monospace, monospace)"
            >
              1.3
            </text>
          </g>

          {/* Smooth Data Curves & Area Fills */}
          <g clipPath={`url(#${uid}-clip)`}>
            <path d={geometry.popArea} fill={`url(#${uid}-pop)`} />
            <path d={geometry.revArea} fill={`url(#${uid}-rev)`} />
            <path
              d={geometry.quietLine}
              fill="none"
              stroke="var(--math-slate)"
              strokeWidth={1.65}
              strokeDasharray="4 4"
              strokeLinecap="round"
            />
            <path
              d={geometry.popLine}
              fill="none"
              stroke="var(--math-ochre-stroke)"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={geometry.revLine}
              fill="none"
              stroke="var(--math-sage-stroke)"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Static Revival Callout Pill when cursor is away */}
          {showRevivalCallout && (
            <g transform={`translate(${geometry.revPeakPt.x}, ${Math.max(plotTop + 4, geometry.revPeakPt.y)})`}>
              <circle r={4.5} fill="var(--math-sage-stroke)" stroke="var(--bg-card)" strokeWidth={2} />
              <line
                x1={0}
                y1={-6}
                x2={10}
                y2={-16}
                stroke="var(--math-sage-stroke)"
                strokeOpacity={0.5}
                strokeWidth={1.2}
              />
              <g transform="translate(12, -26)">
                <rect
                  x={0}
                  y={0}
                  width={isZh ? 76 : 74}
                  height={20}
                  rx={10}
                  fill="var(--bg-card)"
                  stroke="var(--math-sage-border)"
                  strokeWidth={1}
                />
                <text
                  x={(isZh ? 76 : 74) / 2}
                  y={10.5}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="var(--math-sage)"
                  fontSize="10"
                  fontWeight={700}
                >
                  {isZh ? "⚡ 老帖复活" : "⚡ Revived"}
                </text>
              </g>
            </g>
          )}

          {/* Active Crosshair + Perfectly Circular Markers */}
          <line
            x1={activeX}
            x2={activeX}
            y1={plotTop}
            y2={plotBottom}
            stroke="var(--ink-primary)"
            strokeOpacity={isHovering ? 0.25 : 0.12}
            strokeWidth={1}
            strokeDasharray={isHovering ? undefined : "3 3"}
          />
          <circle
            cx={activeX}
            cy={activeQuietY}
            r={3.5}
            fill="var(--math-slate)"
            stroke="var(--bg-card)"
            strokeWidth={2}
          />
          <circle
            cx={activeX}
            cy={activePopY}
            r={4.5}
            fill="var(--math-ochre-stroke)"
            stroke="var(--bg-card)"
            strokeWidth={2}
          />
          <circle
            cx={activeX}
            cy={activeRevY}
            r={5}
            fill="var(--math-sage-stroke)"
            stroke="var(--bg-card)"
            strokeWidth={2}
          />
        </svg>

        {/* Floating Glass Tooltip (auto-flips before edges, never collides with labels) */}
        {activePt && (
          <div
            style={{
              left: tooltipPos.left,
              top: 12,
              width: tooltipWidth,
            }}
            className="pointer-events-none absolute rounded-xl border border-[var(--border-strong)]/80 bg-[var(--bg-card)]/92 px-3 py-2 text-[11px] shadow-md backdrop-blur-md transition-[left] duration-75"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-1 mb-1.5">
              <span className="font-mono-code font-bold tabular-nums text-[var(--ink-primary)]">
                t = {Math.round(activePt.t)}m
              </span>
              {Math.round(activePt.t) === 60 && activePt.revived > 2.5 ? (
                <span className="rounded-full bg-[var(--math-sage-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--math-sage)]">
                  ⚡ {isZh ? "复活" : "Spike"}
                </span>
              ) : (
                <span className="text-[10px] text-[var(--ink-muted)]">
                  {isHovering ? (isZh ? "实时读数" : "Live") : isZh ? "移动查看" : "Hover plot"}
                </span>
              )}
            </div>
            <div className="space-y-1 font-mono-code tabular-nums">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--math-ochre-stroke)]" />
                  {isZh ? "热门" : "Popular"}
                </span>
                <strong className="text-[var(--math-ochre)]">
                  {activePt.popular.toFixed(2)}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--math-sage-stroke)]" />
                  {isZh ? "复活" : "Revived"}
                </span>
                <strong className="text-[var(--math-sage)]">
                  {activePt.revived.toFixed(2)}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--math-slate)]" />
                  {isZh ? "安静" : "Quiet"}
                </span>
                <strong className="text-[var(--ink-primary)]">{activePt.quiet.toFixed(2)}</strong>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Interactive 8-step Anti-Spam Damping Combo Chart (true proportional bars + smooth 1/√n envelope).
 */
export function AntiSpamStaircase({ isZh }: { isZh: boolean }) {
  const uid = useId().replace(/:/g, "");
  const { ref: containerRef, width } = useChartWidth(440);
  const [selectedStep, setSelectedStep] = useState(4);

  const steps = [1, 2, 3, 4, 5, 6, 7, 8] as const;
  const height = 188;
  const pad = { top: 24, right: 16, bottom: 28, left: 38 };
  const plotLeft = pad.left;
  const plotRight = Math.max(plotLeft + 40, width - pad.right);
  const plotTop = pad.top;
  const plotBottom = height - pad.bottom;
  const plotWidth = plotRight - plotLeft;

  const yScale = useMemo(
    () => createLinearScale([0, 1], [plotBottom, plotTop]),
    [plotBottom, plotTop]
  );

  const slotW = plotWidth / steps.length;
  const barW = Math.min(34, Math.max(14, slotW * 0.56));

  const envelopePath = useMemo(() => {
    const pts: Point2D[] = [];
    for (let i = 0; i <= 40; i++) {
      const nVal = 1 + (i / 40) * 7;
      const x = plotLeft + (nVal - 0.5) * slotW;
      const y = yScale.map(1 / Math.sqrt(nVal));
      pts.push({ x, y });
    }
    return buildMonotoneSplinePath(pts);
  }, [plotLeft, slotW, yScale]);

  const activeWeight = 1 / Math.sqrt(selectedStep);
  const cumulativeWeight = useMemo(() => {
    let sum = 0;
    for (let i = 1; i <= selectedStep; i++) sum += 1 / Math.sqrt(i);
    return sum;
  }, [selectedStep]);

  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const idx = Math.floor((localX - plotLeft) / slotW) + 1;
    setSelectedStep(Math.max(1, Math.min(8, idx)));
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[var(--ink-secondary)]">
          {isZh ? `同人第 ${selectedStep} 次互动` : `Action #${selectedStep} by same person`}
        </span>
        <div className="flex items-center gap-2 font-mono-code text-[11px] tabular-nums">
          <span className="rounded-md border border-[var(--math-terracotta-border)] bg-[var(--math-terracotta-bg)] px-2 py-0.5 font-bold text-[var(--math-terracotta)]">
            {Math.round(activeWeight * 100)}% {isZh ? "本次" : "marginal"}
          </span>
          <span className="text-[var(--ink-muted)]">
            Σ = {cumulativeWeight.toFixed(2)}× / {selectedStep}.0×
          </span>
        </div>
      </div>

      <div
        ref={containerRef}
        onPointerMove={handlePointer}
        onPointerDown={handlePointer}
        className="relative w-full cursor-pointer select-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 touch-none"
        style={{ height }}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block"
          role="img"
          aria-label={isZh ? "同人刷屏递减曲线图" : "Per-author inverse square-root damping chart"}
        >
          <defs>
            <linearGradient id={`${uid}-active`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--math-terracotta-stroke)" stopOpacity="0.92" />
              <stop offset="100%" stopColor="var(--math-terracotta-stroke)" stopOpacity="0.68" />
            </linearGradient>
            <linearGradient id={`${uid}-idle`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--math-terracotta-stroke)" stopOpacity="0.32" />
              <stop offset="100%" stopColor="var(--math-terracotta-stroke)" stopOpacity="0.16" />
            </linearGradient>
          </defs>

          {/* Percentage gridlines */}
          {[0, 0.5, 1].map((tick) => {
            const y = yScale.map(tick);
            return (
              <g key={tick}>
                <line
                  x1={plotLeft}
                  x2={plotRight}
                  y1={y}
                  y2={y}
                  stroke="var(--border-hairline)"
                  strokeDasharray={tick === 0.5 ? "3 3" : undefined}
                  strokeWidth={1}
                />
                <text
                  x={plotLeft - 8}
                  y={y}
                  textAnchor="end"
                  dominantBaseline="central"
                  fill="var(--ink-muted)"
                  fontSize="10"
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                >
                  {Math.round(tick * 100)}%
                </text>
              </g>
            );
          })}

          {/* Exact proportional bars */}
          {steps.map((n) => {
            const val = 1 / Math.sqrt(n);
            const cx = plotLeft + (n - 0.5) * slotW;
            const topY = yScale.map(val);
            const barH = Math.max(2, plotBottom - topY);
            const isActive = n === selectedStep;
            return (
              <g key={n}>
                <rect
                  x={cx - barW / 2}
                  y={topY}
                  width={barW}
                  height={barH}
                  rx={6}
                  fill={`url(#${uid}-${isActive ? "active" : "idle"})`}
                />
                <text
                  x={cx}
                  y={topY - 7}
                  textAnchor="middle"
                  fill={isActive ? "var(--math-terracotta)" : "var(--ink-muted)"}
                  fontSize={isActive ? "10.5" : "9.5"}
                  fontWeight={isActive ? 700 : 500}
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                >
                  {Math.round(val * 100)}%
                </text>
                <text
                  x={cx}
                  y={plotBottom + 16}
                  textAnchor="middle"
                  fill={isActive ? "var(--ink-primary)" : "var(--ink-muted)"}
                  fontSize="10"
                  fontWeight={isActive ? 700 : 500}
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                >
                  #{n}
                </text>
              </g>
            );
          })}

          {/* Smooth 1/√n envelope curve tracing the exact decay */}
          <path
            d={envelopePath}
            fill="none"
            stroke="var(--math-terracotta-stroke)"
            strokeOpacity={0.65}
            strokeWidth={1.75}
            strokeDasharray="4 3"
            strokeLinecap="round"
          />

          {/* Active bar top indicator dot */}
          <circle
            cx={plotLeft + (selectedStep - 0.5) * slotW}
            cy={yScale.map(activeWeight)}
            r={4}
            fill="var(--math-terracotta-stroke)"
            stroke="var(--bg-card)"
            strokeWidth={2}
          />
        </svg>
      </div>
    </div>
  );
}

/**
 * Interactive Multi-Voice Crowd Breadth Chart B(v) = 1 + 0.22 * ln(1 + v).
 * Mathematically aligned X ticks (1, 5, 10, 15, 20) + smooth monotone spline + floating tooltip.
 */
export function CrowdBreadthChart({ isZh }: { isZh: boolean }) {
  const uid = useId().replace(/:/g, "");
  const { ref: containerRef, width } = useChartWidth(440);
  const [voices, setVoices] = useState(8);

  const maxV = 20;
  const minB = 1.0;
  const maxB = 1.75;

  const height = 188;
  const pad = { top: 20, right: 18, bottom: 28, left: 42 };
  const plotLeft = pad.left;
  const plotRight = Math.max(plotLeft + 40, width - pad.right);
  const plotTop = pad.top;
  const plotBottom = height - pad.bottom;

  const xScale = useMemo(
    () => createLinearScale([1, maxV], [plotLeft, plotRight]),
    [plotLeft, plotRight]
  );
  const yScale = useMemo(
    () => createLinearScale([minB, maxB], [plotBottom, plotTop]),
    [plotBottom, plotTop]
  );

  const { line, area } = useMemo(() => {
    const pts: Point2D[] = [];
    for (let v = 1; v <= maxV; v++) {
      const b = 1 + 0.22 * Math.log(1 + v);
      pts.push({ x: xScale.map(v), y: yScale.map(b) });
    }
    const l = buildMonotoneSplinePath(pts);
    return {
      line: l,
      area: buildAreaUnderPath(l, pts[0].x, pts[pts.length - 1].x, plotBottom),
    };
  }, [xScale, yScale, plotBottom]);

  const currentB = 1 + 0.22 * Math.log(1 + voices);
  const dotX = xScale.map(voices);
  const dotY = yScale.map(currentB);
  const tooltipPos = computeTooltipAnchor(dotX, width, 134, 12);

  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const v = Math.round(xScale.invert(localX));
    setVoices(Math.max(1, Math.min(maxV, v)));
  };

  const xTicks = [1, 5, 10, 15, 20] as const;
  const yTicks = [1.0, 1.25, 1.5, 1.75] as const;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[var(--ink-secondary)]">
          {isZh ? `${voices} 位不同参与者` : `${voices} distinct ${voices === 1 ? "voice" : "voices"}`}
        </span>
        <span className="font-mono-code rounded-md border border-[var(--math-sage-border)] bg-[var(--math-sage-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--math-sage)]">
          B = {currentB.toFixed(2)}×
        </span>
      </div>

      <div
        ref={containerRef}
        onPointerMove={handlePointer}
        onPointerDown={handlePointer}
        className="relative w-full cursor-crosshair select-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 touch-none"
        style={{ height }}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block"
          role="img"
          aria-label="Multi-voice breadth multiplier curve"
        >
          <defs>
            <linearGradient id={`${uid}-grad`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--math-sage-stroke)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--math-sage-stroke)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Y gridlines & ticks */}
          {yTicks.map((val) => {
            const y = yScale.map(val);
            return (
              <g key={val}>
                <line
                  x1={plotLeft}
                  x2={plotRight}
                  y1={y}
                  y2={y}
                  stroke="var(--border-hairline)"
                  strokeDasharray={val === 1.0 ? undefined : "3 3"}
                  strokeWidth={1}
                />
                <text
                  x={plotLeft - 8}
                  y={y}
                  textAnchor="end"
                  dominantBaseline="central"
                  fill="var(--ink-muted)"
                  fontSize="10"
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                >
                  {val.toFixed(2)}×
                </text>
              </g>
            );
          })}

          {/* Exact X ticks */}
          {xTicks.map((v) => {
            const x = xScale.map(v);
            return (
              <g key={v}>
                <line
                  x1={x}
                  x2={x}
                  y1={plotBottom}
                  y2={plotBottom + 4}
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={plotBottom + 17}
                  textAnchor="middle"
                  fill="var(--ink-muted)"
                  fontSize="10"
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                >
                  {v}p
                </text>
              </g>
            );
          })}

          <path d={area} fill={`url(#${uid}-grad)`} />
          <path
            d={line}
            fill="none"
            stroke="var(--math-sage-stroke)"
            strokeWidth={2.5}
            strokeLinecap="round"
          />

          {/* Crosshair + circular glow dot */}
          <line
            x1={dotX}
            x2={dotX}
            y1={plotTop}
            y2={plotBottom}
            stroke="var(--math-sage-stroke)"
            strokeOpacity={0.32}
            strokeDasharray="3 3"
            strokeWidth={1}
          />
          <circle cx={dotX} cy={dotY} r={8} fill="var(--math-sage-stroke)" fillOpacity={0.14} />
          <circle
            cx={dotX}
            cy={dotY}
            r={4.5}
            fill="var(--math-sage-stroke)"
            stroke="var(--bg-card)"
            strokeWidth={2}
          />
        </svg>

        {/* Compact Floating Tooltip */}
        <div
          style={{ left: tooltipPos.left, top: 10, width: 134 }}
          className="pointer-events-none absolute rounded-lg border border-[var(--border-strong)]/70 bg-[var(--bg-card)]/92 px-2.5 py-1.5 font-mono-code text-[10.5px] shadow-sm backdrop-blur-md transition-[left] duration-75"
        >
          <div className="flex items-center justify-between">
            <span className="text-[var(--ink-muted)]">{isZh ? "人数" : "Voices"}</span>
            <strong className="text-[var(--ink-primary)]">{voices}</strong>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--ink-muted)]">{isZh ? "增益" : "Boost"}</span>
            <strong className="text-[var(--math-sage)]">
              {currentB.toFixed(2)}×
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Interactive Staying Half-Life Stretching Chart tau_stay(M).
 * Clearly shows the M <= 3 flat plateau followed by logarithmic stretching.
 */
export function StayingHalfLifeChart({
  paceParams,
  paceLabel,
  isZh,
}: {
  paceParams: FlockPaceParams;
  paceLabel: string;
  isZh: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const { ref: containerRef, width } = useChartWidth(640);
  const [mass, setMass] = useState(14);

  const maxM = 45;
  const tauBase = paceParams.tauBaseMin;
  const alpha = paceParams.alpha;
  const maxTau = useMemo(() => {
    const raw = tauBase * (1 + alpha * Math.log(1 + (maxM - 3))) * 1.12;
    return Math.ceil(raw / 10) * 10;
  }, [tauBase, alpha]);

  const height = 212;
  const pad = { top: 22, right: 20, bottom: 30, left: 48 };
  const plotLeft = pad.left;
  const plotRight = Math.max(plotLeft + 40, width - pad.right);
  const plotTop = pad.top;
  const plotBottom = height - pad.bottom;

  const xScale = useMemo(
    () => createLinearScale([0, maxM], [plotLeft, plotRight]),
    [plotLeft, plotRight]
  );
  const yScale = useMemo(
    () => createLinearScale([0, maxTau], [plotBottom, plotTop]),
    [maxTau, plotBottom, plotTop]
  );

  const { line, area } = useMemo(() => {
    const pts: Point2D[] = [];
    for (let m = 0; m <= maxM; m++) {
      const eng = Math.max(0, m - 3);
      const tau = tauBase * (1 + alpha * Math.log(1 + eng));
      pts.push({ x: xScale.map(m), y: yScale.map(tau) });
    }
    const l = buildMonotoneSplinePath(pts);
    return {
      line: l,
      area: buildAreaUnderPath(l, pts[0].x, pts[pts.length - 1].x, plotBottom),
    };
  }, [tauBase, alpha, xScale, yScale, plotBottom]);

  const currentTauExact = tauBase * (1 + alpha * Math.log(1 + Math.max(0, mass - 3)));
  const currentTau = Math.round(currentTauExact);
  const dotX = xScale.map(mass);
  const dotY = yScale.map(currentTauExact);
  const kneeX = xScale.map(3);
  const baseY = yScale.map(tauBase);

  const milestones = [
    { m: 3, label: isZh ? "零互动 (M=3)" : "Quiet (M=3)" },
    { m: 14, label: isZh ? "升温帖 (M=14)" : "Warm (M=14)" },
    { m: 32, label: isZh ? "热门帖 (M=32)" : "Popular (M=32)" },
  ];

  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    setMass(Math.max(0, Math.min(maxM, Math.round(xScale.invert(localX)))));
  };

  const tooltipPos = computeTooltipAnchor(dotX, width, 166, 12);

  return (
    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-[var(--ink-primary)]">
          {isZh
            ? `有效半衰期 τ_stay 随互动质量 M 拉伸（${paceLabel} 节奏）`
            : `How Staying Half-Life Stretches with Engagement (${paceLabel} pace)`}
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          {milestones.map((mk) => (
            <button
              key={mk.m}
              type="button"
              onClick={() => setMass(mk.m)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                mass === mk.m
                  ? "border-[var(--math-cerulean-border)] bg-[var(--math-cerulean-bg)] text-[var(--math-cerulean)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
              }`}
            >
              {mk.label}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={containerRef}
        onPointerMove={handlePointer}
        onPointerDown={handlePointer}
        className="relative w-full cursor-crosshair select-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/85 touch-none"
        style={{ height }}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block"
          role="img"
          aria-label="Logarithmic half-life stretching curve"
        >
          <defs>
            <linearGradient id={`${uid}-grad`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--math-cerulean-stroke)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--math-cerulean-stroke)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Y gridlines */}
          {[0, Math.round(maxTau / 2), maxTau].map((val) => {
            const y = yScale.map(val);
            return (
              <g key={val}>
                <line
                  x1={plotLeft}
                  x2={plotRight}
                  y1={y}
                  y2={y}
                  stroke="var(--border-hairline)"
                  strokeWidth={1}
                />
                <text
                  x={plotLeft - 8}
                  y={y}
                  textAnchor="end"
                  dominantBaseline="central"
                  fill="var(--ink-muted)"
                  fontSize="10"
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                >
                  {val}m
                </text>
              </g>
            );
          })}

          {/* Baseline tau_base dashed reference */}
          <line
            x1={plotLeft}
            x2={plotRight}
            y1={baseY}
            y2={baseY}
            stroke="var(--math-cerulean-stroke)"
            strokeOpacity={0.28}
            strokeDasharray="3 3"
            strokeWidth={1}
          />

          {/* Knee marker at M = 3 where stretching begins */}
          <line
            x1={kneeX}
            x2={kneeX}
            y1={plotTop}
            y2={plotBottom}
            stroke="var(--border-strong)"
            strokeOpacity={0.6}
            strokeDasharray="3 3"
            strokeWidth={1}
          />

          {/* Exact X ticks */}
          {[0, 3, 15, 30, 45].map((mVal) => {
            const x = xScale.map(mVal);
            return (
              <g key={mVal}>
                <line
                  x1={x}
                  x2={x}
                  y1={plotBottom}
                  y2={plotBottom + 4}
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={plotBottom + 17}
                  textAnchor="middle"
                  fill={mVal === 3 ? "var(--math-cerulean)" : "var(--ink-muted)"}
                  fontWeight={mVal === 3 ? 700 : 500}
                  fontSize="10"
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                >
                  {mVal === 3 ? "M=3" : mVal}
                </text>
              </g>
            );
          })}

          <path d={area} fill={`url(#${uid}-grad)`} />
          <path
            d={line}
            fill="none"
            stroke="var(--math-cerulean-stroke)"
            strokeWidth={2.5}
            strokeLinecap="round"
          />

          {/* Crosshair + glowing dot */}
          <line
            x1={dotX}
            x2={dotX}
            y1={plotTop}
            y2={plotBottom}
            stroke="var(--math-cerulean-stroke)"
            strokeOpacity={0.32}
            strokeDasharray="3 3"
            strokeWidth={1}
          />
          <circle cx={dotX} cy={dotY} r={8.5} fill="var(--math-cerulean-stroke)" fillOpacity={0.14} />
          <circle
            cx={dotX}
            cy={dotY}
            r={4.5}
            fill="var(--math-cerulean-stroke)"
            stroke="var(--bg-card)"
            strokeWidth={2}
          />
        </svg>

        {/* Floating Glass Tooltip */}
        <div
          style={{ left: tooltipPos.left, top: 10, width: 166 }}
          className="pointer-events-none absolute rounded-lg border border-[var(--border-strong)]/75 bg-[var(--bg-card)]/92 px-2.5 py-1.5 font-mono-code text-[10.5px] shadow-sm backdrop-blur-md transition-[left] duration-75"
        >
          <div className="flex items-center justify-between">
            <span className="text-[var(--ink-muted)]">{isZh ? "质量 M" : "Mass M"}</span>
            <strong className="text-[var(--ink-primary)]">{mass}</strong>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--ink-muted)]">τ_stay</span>
            <strong className="text-[var(--math-cerulean)]">
              {currentTau}m ({(currentTauExact / Math.max(1, tauBase)).toFixed(1)}×)
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Interactive Auto-Pace Clamped Transfer Curve: tau_fast = clamp(6, 3.2 * medianGap, 90).
 * Replaces a flat color bar with the actual clamped piecewise curve + colored tempo zones.
 */
export function AutoPaceCurveChart({
  medianGapMin,
  onChangeGap,
  isZh,
}: {
  medianGapMin: number;
  onChangeGap: (gap: number) => void;
  isZh: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const { ref: containerRef, width } = useChartWidth(640);

  const minGap = 1;
  const maxGap = 32;
  const height = 176;
  const pad = { top: 20, right: 20, bottom: 30, left: 46 };
  const plotLeft = pad.left;
  const plotRight = Math.max(plotLeft + 40, width - pad.right);
  const plotTop = pad.top;
  const plotBottom = height - pad.bottom;

  const xScale = useMemo(
    () => createLinearScale([minGap, maxGap], [plotLeft, plotRight]),
    [plotLeft, plotRight]
  );
  const yScale = useMemo(
    () => createLinearScale([0, 100], [plotBottom, plotTop]),
    [plotBottom, plotTop]
  );

  // Exact piecewise linear curve with clamp knees at gap = 6/3.2 = 1.875 and 90/3.2 = 28.125
  const curvePath = useMemo(() => {
    const pts: Point2D[] = [
      { x: xScale.map(1), y: yScale.map(6) },
      { x: xScale.map(6 / 3.2), y: yScale.map(6) },
      { x: xScale.map(90 / 3.2), y: yScale.map(90) },
      { x: xScale.map(maxGap), y: yScale.map(90) },
    ];
    return pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
  }, [xScale, yScale]);

  const areaPath = useMemo(
    () => buildAreaUnderPath(curvePath, xScale.map(1), xScale.map(maxGap), plotBottom),
    [curvePath, xScale, plotBottom]
  );

  const computedTauFast = Math.min(90, Math.max(6, Math.round(3.2 * medianGapMin)));
  const dotX = xScale.clampMap(medianGapMin);
  const dotY = yScale.map(computedTauFast);

  // Zone x boundaries: Live (tau <= 12 -> gap <= 3.75), Normal (tau <= 32 -> gap <= 10), Slow (> 10)
  const liveEndX = xScale.map(3.75);
  const normalEndX = xScale.map(10);

  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const raw = xScale.invert(localX);
    const snapped = Math.round(Math.max(minGap, Math.min(maxGap, raw)) * 2) / 2;
    onChangeGap(snapped);
  };

  const dotColor =
    computedTauFast <= 12
      ? "var(--math-terracotta-stroke)"
      : computedTauFast <= 32
        ? "var(--math-cerulean-stroke)"
        : "var(--math-sage-stroke)";

  return (
    <div
      ref={containerRef}
      onPointerMove={(e) => {
        if (e.buttons === 1 || e.pointerType === "mouse") handlePointer(e);
      }}
      onPointerDown={handlePointer}
      className="relative w-full cursor-crosshair select-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/85 touch-none"
      style={{ height }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block"
        role="img"
        aria-label={isZh ? "房间自适应节奏曲线" : "Auto-pace clamped transfer curve"}
      >
        <defs>
          <linearGradient id={`${uid}-grad`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--math-terracotta-stroke)" stopOpacity="0.11" />
            <stop offset="30%" stopColor="var(--math-cerulean-stroke)" stopOpacity="0.12" />
            <stop offset="100%" stopColor="var(--math-sage-stroke)" stopOpacity="0.12" />
          </linearGradient>
        </defs>

        {/* Subtle tempo zone tints */}
        <rect
          x={plotLeft}
          y={plotTop}
          width={Math.max(0, liveEndX - plotLeft)}
          height={plotBottom - plotTop}
          fill="var(--math-terracotta-stroke)"
          fillOpacity={0.045}
        />
        <rect
          x={liveEndX}
          y={plotTop}
          width={Math.max(0, normalEndX - liveEndX)}
          height={plotBottom - plotTop}
          fill="var(--math-cerulean-stroke)"
          fillOpacity={0.04}
        />
        <rect
          x={normalEndX}
          y={plotTop}
          width={Math.max(0, plotRight - normalEndX)}
          height={plotBottom - plotTop}
          fill="var(--math-sage-stroke)"
          fillOpacity={0.04}
        />

        {/* Y gridlines at 6m (floor), 45m, 90m (cap) */}
        {[6, 45, 90].map((val) => {
          const y = yScale.map(val);
          const isClamp = val === 6 || val === 90;
          return (
            <g key={val}>
              <line
                x1={plotLeft}
                x2={plotRight}
                y1={y}
                y2={y}
                stroke={isClamp ? "var(--border-strong)" : "var(--border-hairline)"}
                strokeDasharray={isClamp ? "4 3" : undefined}
                strokeWidth={1}
              />
              <text
                x={plotLeft - 8}
                y={y}
                textAnchor="end"
                dominantBaseline="central"
                fill="var(--ink-muted)"
                fontSize="10"
                fontFamily="var(--font-mono, ui-monospace, monospace)"
              >
                {val}m
              </text>
            </g>
          );
        })}

        {/* X ticks */}
        {[1, 5, 10, 20, 30].map((gVal) => {
          const x = xScale.map(gVal);
          return (
            <g key={gVal}>
              <line
                x1={x}
                x2={x}
                y1={plotBottom}
                y2={plotBottom + 4}
                stroke="var(--border-strong)"
                strokeWidth={1}
              />
              <text
                x={x}
                y={plotBottom + 17}
                textAnchor="middle"
                fill="var(--ink-muted)"
                fontSize="10"
                fontFamily="var(--font-mono, ui-monospace, monospace)"
              >
                {gVal}m
              </text>
            </g>
          );
        })}

        {/* Zone micro-labels tucked cleanly along top edge */}
        <text
          x={plotLeft + 6}
          y={plotTop + 12}
          fill="var(--math-terracotta)"
          fontSize="9.5"
          fontWeight={700}
        >
          ⚡ Live
        </text>
        <text
          x={liveEndX + 8}
          y={plotTop + 12}
          fill="var(--math-cerulean)"
          fontSize="9.5"
          fontWeight={700}
        >
          ☕ Normal
        </text>
        <text
          x={normalEndX + 10}
          y={plotTop + 12}
          fill="var(--math-sage)"
          fontSize="9.5"
          fontWeight={700}
        >
          🌙 Slow
        </text>

        <path d={areaPath} fill={`url(#${uid}-grad)`} />
        <path
          d={curvePath}
          fill="none"
          stroke={dotColor}
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Active crosshair + dot */}
        <line
          x1={dotX}
          x2={dotX}
          y1={plotTop}
          y2={plotBottom}
          stroke={dotColor}
          strokeOpacity={0.35}
          strokeDasharray="3 3"
          strokeWidth={1}
        />
        <circle cx={dotX} cy={dotY} r={8.5} fill={dotColor} fillOpacity={0.18} />
        <circle cx={dotX} cy={dotY} r={4.5} fill={dotColor} stroke="var(--bg-card)" strokeWidth={2} />
      </svg>
    </div>
  );
}

/**
 * Mathematically scale-accurate Crown Moat gauge (domain 6.0 -> 14.0).
 * Hero (10.0) sits at exact 50% and Moat (11.8) sits at exact 72.5% with aligned ticks.
 */
export function CrownMoatGauge({
  challengerEnergy,
  onChange,
  isZh,
}: {
  challengerEnergy: number;
  onChange: (val: number) => void;
  isZh: boolean;
}) {
  const { ref: containerRef, width } = useChartWidth(440);
  const minE = 6;
  const maxE = 14;
  const heroE = 10.0;
  const moatE = 11.8;
  const dethrones = challengerEnergy > moatE;

  const height = 92;
  const padLeft = 14;
  const padRight = 14;
  const xScale = useMemo(
    () => createLinearScale([minE, maxE], [padLeft, Math.max(padLeft + 40, width - padRight)]),
    [width]
  );

  const trackY = 34;
  const trackH = 18;
  const heroX = xScale.map(heroE);
  const moatX = xScale.map(moatE);
  const chalX = xScale.clampMap(challengerEnergy);

  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const raw = xScale.invert(localX);
    const snapped = Math.round(Math.max(8, Math.min(14, raw)) * 10) / 10;
    onChange(snapped);
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointer}
      onPointerMove={(e) => {
        if (e.buttons === 1) handlePointer(e);
      }}
      className="relative w-full cursor-ew-resize select-none touch-none"
      style={{ height }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block overflow-visible"
        role="img"
        aria-label={isZh ? "18% 焦点护城河刻度图" : "18% crown moat threshold gauge"}
      >
        {/* Full track */}
        <rect
          x={padLeft}
          y={trackY}
          width={Math.max(40, width - padLeft - padRight)}
          height={trackH}
          rx={9}
          fill="var(--bg-subtle)"
        />

        {/* Hero 10.0 baseline tint */}
        <rect
          x={padLeft}
          y={trackY}
          width={Math.max(0, heroX - padLeft)}
          height={trackH}
          rx={9}
          fill="var(--math-ochre-stroke)"
          fillOpacity={0.13}
        />

        {/* +18% Moat shaded zone (exact 10.0 -> 11.8) */}
        <rect
          x={heroX}
          y={trackY}
          width={Math.max(0, moatX - heroX)}
          height={trackH}
          fill="var(--math-terracotta-stroke)"
          fillOpacity={0.16}
        />

        {/* Challenger progress fill */}
        <rect
          x={padLeft}
          y={trackY + 3}
          width={Math.max(6, chalX - padLeft)}
          height={trackH - 6}
          rx={6}
          fill={dethrones ? "var(--math-sage-stroke)" : "var(--math-cerulean-stroke)"}
        />

        {/* Exact tick lines at Hero = 10.0 and Moat = 11.8 */}
        <line
          x1={heroX}
          x2={heroX}
          y1={trackY - 7}
          y2={trackY + trackH + 10}
          stroke="var(--math-ochre-stroke)"
          strokeWidth={1.75}
        />
        <line
          x1={moatX}
          x2={moatX}
          y1={trackY - 7}
          y2={trackY + trackH + 10}
          stroke="var(--math-terracotta-stroke)"
          strokeDasharray="3 2"
          strokeWidth={1.75}
        />

        {/* Moat zone overhead caption centered exactly between 10.0 and 11.8 */}
        <text
          x={(heroX + moatX) / 2}
          y={17}
          textAnchor="middle"
          fill="var(--math-terracotta)"
          fontSize="10"
          fontWeight={700}
          fontFamily="var(--font-mono, ui-monospace, monospace)"
        >
          +18%
        </text>

        {/* Active Challenger Handle */}
        <circle
          cx={chalX}
          cy={trackY + trackH / 2}
          r={7}
          fill={dethrones ? "var(--math-sage-stroke)" : "var(--math-cerulean-stroke)"}
          stroke="var(--bg-card)"
          strokeWidth={2.5}
        />

        {/* Exact aligned axis labels */}
        <text
          x={padLeft}
          y={trackY + trackH + 24}
          textAnchor="start"
          fill="var(--ink-muted)"
          fontSize="10"
          fontFamily="var(--font-mono, ui-monospace, monospace)"
        >
          6.0
        </text>
        <text
          x={heroX}
          y={trackY + trackH + 24}
          textAnchor="middle"
          fill="var(--math-ochre)"
          fontSize="10"
          fontWeight={700}
          fontFamily="var(--font-mono, ui-monospace, monospace)"
        >
          {isZh ? "焦点 10.0" : "Hero 10.0"}
        </text>
        <text
          x={moatX}
          y={trackY + trackH + 24}
          textAnchor="middle"
          fill="var(--math-terracotta)"
          fontSize="10"
          fontWeight={700}
          fontFamily="var(--font-mono, ui-monospace, monospace)"
        >
          {isZh ? "门槛 11.8" : "Moat 11.8"}
        </text>
        <text
          x={width - padRight}
          y={trackY + trackH + 24}
          textAnchor="end"
          fill="var(--ink-muted)"
          fontSize="10"
          fontFamily="var(--font-mono, ui-monospace, monospace)"
        >
          14.0
        </text>
      </svg>
    </div>
  );
}
