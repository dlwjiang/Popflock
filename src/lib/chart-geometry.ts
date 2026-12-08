export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface ChartMargins {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface LinearScale {
  readonly map: (value: number) => number;
  readonly clampMap: (value: number) => number;
  readonly invert: (pixel: number) => number;
}

/**
 * Pure linear scale mapping a numeric domain [d0, d1] to a pixel range [r0, r1].
 */
export function createLinearScale(
  domain: readonly [number, number],
  range: readonly [number, number]
): LinearScale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const dSpan = d1 - d0;
  const rSpan = r1 - r0;

  const map = (value: number): number => {
    if (dSpan === 0) return r0;
    return r0 + ((value - d0) / dSpan) * rSpan;
  };

  const minD = Math.min(d0, d1);
  const maxD = Math.max(d0, d1);

  const clampMap = (value: number): number => {
    const clamped = Math.min(maxD, Math.max(minD, value));
    return map(clamped);
  };

  const invert = (pixel: number): number => {
    if (rSpan === 0) return d0;
    return d0 + ((pixel - r0) / rSpan) * dSpan;
  };

  return { map, clampMap, invert };
}

function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : "0";
}

/**
 * Builds a Fritsch-Carlson monotone cubic Hermite spline SVG path through
 * X-ordered points. Unlike Catmull-Rom, monotone cubic splines never overshoot
 * flat plateaus or monotonic decay/growth curves.
 *
 * When a pair of adjacent points represents a vertical step discontinuity
 * (dx <= stepBreakDx), the step is drawn as a crisp straight line and smooth
 * tangents restart cleanly on each side.
 */
export function buildMonotoneSplinePath(
  points: readonly Point2D[],
  options?: { stepBreakDx?: number }
): string {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) return `M${fmt(points[0].x)},${fmt(points[0].y)}`;
  if (n === 2) {
    return `M${fmt(points[0].x)},${fmt(points[0].y)} L${fmt(points[1].x)},${fmt(points[1].y)}`;
  }

  const stepBreakDx = options?.stepBreakDx ?? 0.5;

  // Partition into continuous monotone runs separated by sharp vertical jumps
  const segments: Point2D[][] = [];
  let current: Point2D[] = [points[0]];

  for (let i = 1; i < n; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (Math.abs(curr.x - prev.x) <= stepBreakDx) {
      segments.push(current);
      current = [curr];
    } else {
      current.push(curr);
    }
  }
  segments.push(current);

  const commands: string[] = [];

  for (let segIdx = 0; segIdx < segments.length; segIdx++) {
    const seg = segments[segIdx];
    const m = seg.length;
    if (m === 0) continue;

    if (segIdx === 0) {
      commands.push(`M${fmt(seg[0].x)},${fmt(seg[0].y)}`);
    } else {
      // Crisp straight jump connecting across the discontinuity
      commands.push(`L${fmt(seg[0].x)},${fmt(seg[0].y)}`);
    }

    if (m === 1) continue;
    if (m === 2) {
      commands.push(`L${fmt(seg[1].x)},${fmt(seg[1].y)}`);
      continue;
    }

    const dx: number[] = new Array(m - 1);
    const dy: number[] = new Array(m - 1);
    const slope: number[] = new Array(m - 1);

    for (let i = 0; i < m - 1; i++) {
      dx[i] = seg[i + 1].x - seg[i].x;
      dy[i] = seg[i + 1].y - seg[i].y;
      slope[i] = dx[i] === 0 ? 0 : dy[i] / dx[i];
    }

    const tangent: number[] = new Array(m);
    tangent[0] = slope[0];
    tangent[m - 1] = slope[m - 2];

    for (let i = 1; i < m - 1; i++) {
      const sPrev = slope[i - 1];
      const sNext = slope[i];
      if (sPrev * sNext <= 0) {
        tangent[i] = 0;
      } else {
        const w1 = 2 * dx[i] + dx[i - 1];
        const w2 = dx[i] + 2 * dx[i - 1];
        tangent[i] = (w1 + w2) / (w1 / sPrev + w2 / sNext);
      }
    }

    // Clamp endpoint tangents to prevent overshoot near sharp knees
    if (slope[0] === 0) {
      tangent[0] = 0;
    } else if (Math.abs(tangent[0]) > 3 * Math.abs(slope[0])) {
      tangent[0] = 3 * slope[0];
    }
    if (slope[m - 2] === 0) {
      tangent[m - 1] = 0;
    } else if (Math.abs(tangent[m - 1]) > 3 * Math.abs(slope[m - 2])) {
      tangent[m - 1] = 3 * slope[m - 2];
    }

    for (let i = 0; i < m - 1; i++) {
      const p0 = seg[i];
      const p1 = seg[i + 1];
      const h = dx[i] / 3;
      const cp1x = p0.x + h;
      const cp1y = p0.y + tangent[i] * h;
      const cp2x = p1.x - h;
      const cp2y = p1.y - tangent[i + 1] * h;
      commands.push(
        `C${fmt(cp1x)},${fmt(cp1y)} ${fmt(cp2x)},${fmt(cp2y)} ${fmt(p1.x)},${fmt(p1.y)}`
      );
    }
  }

  return commands.join(" ");
}

/**
 * Simple crisp polyline path for dense analytic curves (e.g., sine waves).
 */
export function buildPolylinePath(points: readonly Point2D[]): string {
  if (points.length === 0) return "";
  return points
    .map((p, i) => `${i === 0 ? "M" : "L"}${fmt(p.x)},${fmt(p.y)}`)
    .join(" ");
}

/**
 * Closes an existing open curve path down to a horizontal baselineY to create
 * a gradient area fill.
 */
export function buildAreaUnderPath(
  linePath: string,
  firstX: number,
  lastX: number,
  baselineY: number
): string {
  if (!linePath) return "";
  return `${linePath} L${fmt(lastX)},${fmt(baselineY)} L${fmt(firstX)},${fmt(baselineY)} Z`;
}

/**
 * Computes a clean floating tooltip X anchor that flips to the left of the
 * active crosshair before colliding with the right edge of the chart.
 */
export function computeTooltipAnchor(
  cursorX: number,
  containerWidth: number,
  tooltipWidth: number,
  gap = 12
): { left: number; side: "right" | "left" } {
  const maxLeft = Math.max(8, containerWidth - tooltipWidth - 8);
  if (cursorX + gap + tooltipWidth <= containerWidth - 8) {
    return { left: Math.max(8, cursorX + gap), side: "right" };
  }
  return {
    left: Math.min(maxLeft, Math.max(8, cursorX - gap - tooltipWidth)),
    side: "left",
  };
}
