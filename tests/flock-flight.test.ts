import { describe, expect, it } from "vitest";
import { LEAD_WING_PATH, LOWER_WING_PATH, UPPER_WING_PATH } from "@/components/BrandMark";
import {
  BIRD_SKELETONS,
  buildArticulatedBirdPath,
  computeBlurLayerWeights,
  computeDepthBlurPx,
  flapGlideEnvelope,
  generateScatterFlock,
  sampleCubicBezier,
  sampleScatterBird,
} from "@/lib/flock-flight";

describe("flock avian wing-flapping geometry", () => {
  it("reproduces the exact BrandMark paths at rest (amplitude = 0, flare = 0)", () => {
    expect(buildArticulatedBirdPath(BIRD_SKELETONS.lead, 1.23, 0, 0)).toBe(LEAD_WING_PATH);
    expect(buildArticulatedBirdPath(BIRD_SKELETONS.upper, 4.56, 0, 0)).toBe(UPPER_WING_PATH);
    expect(buildArticulatedBirdPath(BIRD_SKELETONS.lower, 7.89, 0, 0)).toBe(LOWER_WING_PATH);
  });

  it("articulates wings distinctly on upstroke vs downstroke while keeping valid SVG syntax", () => {
    const up = buildArticulatedBirdPath(BIRD_SKELETONS.lead, Math.PI / 2, 1, 0);
    const down = buildArticulatedBirdPath(BIRD_SKELETONS.lead, (3 * Math.PI) / 2, 1, 0);

    expect(up).not.toBe(LEAD_WING_PATH);
    expect(down).not.toBe(LEAD_WING_PATH);
    expect(up).not.toBe(down);
    expect(up).toMatch(/^M [\d.-]+ [\d.-]+ C .+ Z$/);
    expect(down).toMatch(/^M [\d.-]+ [\d.-]+ C .+ Z$/);
  });

  it("samples cubic flight arcs from start to landing target and cycles flap-glide envelope smoothly", () => {
    const start = sampleCubicBezier(
      { x: -150, y: 70 },
      { x: -80, y: 40 },
      { x: -20, y: -20 },
      { x: 0, y: 0 },
      0
    );
    const end = sampleCubicBezier(
      { x: -150, y: 70 },
      { x: -80, y: 40 },
      { x: -20, y: -20 },
      { x: 0, y: 0 },
      1
    );
    expect(start.point).toEqual({ x: -150, y: 70 });
    expect(end.point).toEqual({ x: 0, y: 0 });

    const active = flapGlideEnvelope(1.0, 3.0, 0);
    const glide = flapGlideEnvelope(2.6, 3.0, 0);
    expect(active).toBe(1);
    expect(glide).toBeLessThan(0.3);
  });

  it("generates a deterministic 3D scatter flock that flies outward toward the camera, blurs, and clears before logo formation", () => {
    const flockA = generateScatterFlock(36);
    const flockB = generateScatterFlock(36);
    expect(flockA).toHaveLength(36);
    expect(flockA).toEqual(flockB);

    // Optical depth-of-field blur is 0 at focal plane and grows steeply as birds approach the lens
    expect(computeDepthBlurPx(0.88, 0.88)).toBe(0);
    expect(computeDepthBlurPx(0.45, 0.88)).toBeGreaterThan(computeDepthBlurPx(0.75, 0.88));
    expect(computeDepthBlurPx(0.2, 0.88)).toBeGreaterThan(10);

    // Smooth crossfade weights sum cleanly to 1 across discrete blur planes
    const midWeights = computeBlurLayerWeights(5.5, [0, 3, 8, 17]);
    expect(midWeights.lowerIdx).toBe(1);
    expect(midWeights.upperIdx).toBe(2);
    expect(midWeights.lowerWeight + midWeights.upperWeight).toBeCloseTo(1, 6);

    // Lens-passer bird starts near center, then scales up, blurs heavily, and moves radially outward
    const passer = flockA[0];
    const early = sampleScatterBird(passer, 120, 1440, 900);
    const mid = sampleScatterBird(passer, 480, 1440, 900);
    expect(early.visible).toBe(true);
    expect(mid.z).toBeLessThan(early.z);
    expect(mid.pxPerUnit).toBeGreaterThan(early.pxPerUnit);
    expect(mid.blurPx).toBeGreaterThan(early.blurPx);

    const earlyDist = Math.hypot(early.screenX - 720, early.screenY - 900 * 0.46);
    const midDist = Math.hypot(mid.screenX - 720, mid.screenY - 900 * 0.46);
    expect(midDist).toBeGreaterThan(earlyDist);

    // All scatter birds finish sweeping past the viewer before the 3 remaining birds lock into the logo
    const lingering = flockA.filter((bird) => sampleScatterBird(bird, 1250, 1440, 900).visible);
    expect(lingering).toHaveLength(0);
  });
});
