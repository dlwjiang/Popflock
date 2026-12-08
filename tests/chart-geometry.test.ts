import { describe, expect, it } from "vitest";
import {
  buildAreaUnderPath,
  buildMonotoneSplinePath,
  buildPolylinePath,
  computeTooltipAnchor,
  createLinearScale,
} from "@/lib/chart-geometry";

describe("chart-geometry", () => {
  it("maps, clamps, and inverts linear scales accurately including inverted Y axes", () => {
    const x = createLinearScale([1, 20], [40, 420]);
    expect(x.map(1)).toBeCloseTo(40);
    expect(x.map(20)).toBeCloseTo(420);
    expect(x.map(5)).toBeCloseTo(40 + (4 / 19) * 380);
    expect(x.invert(x.map(12))).toBeCloseTo(12);
    expect(x.clampMap(100)).toBeCloseTo(420);
    expect(x.clampMap(-5)).toBeCloseTo(40);

    const y = createLinearScale([0, 100], [220, 20]);
    expect(y.map(0)).toBeCloseTo(220);
    expect(y.map(100)).toBeCloseTo(20);
    expect(y.map(50)).toBeCloseTo(120);
    expect(y.invert(120)).toBeCloseTo(50);
  });

  it("produces monotone cubic Hermite splines with zero overshoot on flat plateaus", () => {
    const pts = [
      { x: 0, y: 100 },
      { x: 20, y: 100 },
      { x: 40, y: 100 },
      { x: 60, y: 70 },
      { x: 80, y: 30 },
    ];
    const path = buildMonotoneSplinePath(pts);
    expect(path.startsWith("M0.00,100.00")).toBe(true);
    expect(path).toContain("C");

    // Extract all Y coordinates from cubic control points & endpoints — none may overshoot > 100 or < 30
    const coords = [...path.matchAll(/[-+]?\d+\.\d+,([-+]?\d+\.\d+)/g)].map((m) =>
      Number(m[1])
    );
    expect(coords.length).toBeGreaterThan(4);
    for (const y of coords) {
      expect(y).toBeLessThanOrEqual(100.01);
      expect(y).toBeGreaterThanOrEqual(29.99);
    }
  });

  it("splits sharp vertical discontinuities cleanly when dx <= stepBreakDx", () => {
    const pts = [
      { x: 0, y: 180 },
      { x: 50, y: 190 },
      { x: 100, y: 195 },
      { x: 100.2, y: 60 }, // sharp vertical jump (revival spike)
      { x: 150, y: 110 },
      { x: 200, y: 150 },
    ];
    const path = buildMonotoneSplinePath(pts, { stepBreakDx: 1.5 });
    expect(path).toContain("L100.20,60.00");
    expect(path).toContain("C");
  });

  it("builds polyline and area paths cleanly", () => {
    const line = buildPolylinePath([
      { x: 10, y: 50 },
      { x: 20, y: 30 },
      { x: 30, y: 70 },
    ]);
    expect(line).toBe("M10.00,50.00 L20.00,30.00 L30.00,70.00");
    expect(buildAreaUnderPath(line, 10, 30, 100)).toBe(
      "M10.00,50.00 L20.00,30.00 L30.00,70.00 L30.00,100.00 L10.00,100.00 Z"
    );
  });

  it("flips floating tooltip anchor left before colliding with right chart edge", () => {
    const rightSide = computeTooltipAnchor(120, 600, 160, 12);
    expect(rightSide.side).toBe("right");
    expect(rightSide.left).toBe(132);

    const leftSide = computeTooltipAnchor(520, 600, 160, 12);
    expect(leftSide.side).toBe("left");
    expect(leftSide.left).toBe(348);
    expect(leftSide.left + 160).toBeLessThanOrEqual(592);
  });
});
