export interface Point2D {
  x: number;
  y: number;
}

export interface BirdSkeleton {
  id: "upper" | "lead" | "lower";
  tipL: Point2D;
  c1L: Point2D;
  c2L: Point2D;
  notch: Point2D;
  c1R: Point2D;
  c2R: Point2D;
  tipR: Point2D;
  c3R: Point2D;
  c4R: Point2D;
  belly: Point2D;
  c3L: Point2D;
  c4L: Point2D;
  /** Shoulder hinge point around which both wings articulate */
  pivot: Point2D;
  /** Unit dorsal-up vector perpendicular to the wingspan */
  upNormal: Point2D;
}

/**
 * Exact BrandMark bird coordinates decomposed into articulated 4-cubic-Bézier
 * wing skeletons. At flap = 0, buildArticulatedBirdPath() reproduces the exact
 * BrandMark SVG paths.
 */
export const BIRD_SKELETONS: Record<BirdSkeleton["id"], BirdSkeleton> = {
  lead: {
    id: "lead",
    tipL: { x: 15.5, y: 44.5 },
    c1L: { x: 22.5, y: 31 },
    c2L: { x: 33.5, y: 28.5 },
    notch: { x: 38.5, y: 35 },
    c1R: { x: 41, y: 23 },
    c2R: { x: 48.5, y: 15.5 },
    tipR: { x: 57, y: 16.5 },
    c3R: { x: 48.5, y: 22 },
    c4R: { x: 43, y: 31 },
    belly: { x: 38.5, y: 42 },
    c3L: { x: 32, y: 36.5 },
    c4L: { x: 23.5, y: 39 },
    pivot: { x: 38.5, y: 38.5 },
    upNormal: { x: -0.559, y: -0.829 },
  },
  upper: {
    id: "upper",
    tipL: { x: 10.5, y: 31.5 },
    c1L: { x: 15.5, y: 21 },
    c2L: { x: 23.5, y: 19.5 },
    notch: { x: 27, y: 25 },
    c1R: { x: 29, y: 17.5 },
    c2R: { x: 35.5, y: 13 },
    tipR: { x: 42, y: 15 },
    c3R: { x: 35.5, y: 18.5 },
    c4R: { x: 31, y: 24 },
    belly: { x: 27.5, y: 31 },
    c3L: { x: 22.8, y: 26.5 },
    c4L: { x: 16.5, y: 28 },
    pivot: { x: 27.25, y: 28 },
    upNormal: { x: -0.464, y: -0.886 },
  },
  lower: {
    id: "lower",
    tipL: { x: 27.5, y: 51 },
    c1L: { x: 31.5, y: 43 },
    c2L: { x: 38.5, y: 41.5 },
    notch: { x: 42, y: 45.5 },
    c1R: { x: 43.5, y: 39.5 },
    c2R: { x: 49.5, y: 36 },
    tipR: { x: 55, y: 38 },
    c3R: { x: 49.5, y: 40.8 },
    c4R: { x: 45.2, y: 45.2 },
    belly: { x: 42.5, y: 51 },
    c3L: { x: 38.5, y: 47.5 },
    c4L: { x: 33, y: 48.2 },
    pivot: { x: 42.25, y: 48.25 },
    upNormal: { x: -0.427, y: -0.904 },
  },
};

function rotateAround(p: Point2D, origin: Point2D, rad: number): Point2D {
  if (rad === 0) return p;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
  };
}

function shift(p: Point2D, dx: number, dy: number): Point2D {
  return { x: p.x + dx, y: p.y + dy };
}

function fmt(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/**
 * Asymmetric avian wingbeat waveform in roughly [-1, +1]:
 * brisk power downstroke, slightly loftier recovery upstroke.
 */
export function avianStrokeWave(phaseRad: number): number {
  return Math.sin(phaseRad) + 0.22 * Math.sin(2 * phaseRad - 0.35);
}

export interface ArticulatedBirdGeometry {
  tipL: Point2D;
  c1L: Point2D;
  c2L: Point2D;
  notch: Point2D;
  c1R: Point2D;
  c2R: Point2D;
  tipR: Point2D;
  c3R: Point2D;
  c4R: Point2D;
  belly: Point2D;
  c3L: Point2D;
  c4L: Point2D;
}

/**
 * Computes the 12 articulated Bézier vertices for one of the 3 Popflock birds.
 * Shared by both SVG path generation and zero-allocation Canvas 2D rendering.
 */
export function computeArticulatedBirdGeometry(
  skeleton: BirdSkeleton,
  phaseRad: number,
  amplitude: number,
  flare = 0
): ArticulatedBirdGeometry {
  const amp = Math.max(0, Math.min(1.35, amplitude));
  const innerStroke = avianStrokeWave(phaseRad) * amp + flare * 0.32;
  const outerStroke = avianStrokeWave(phaseRad - 0.62) * amp * 1.18 + flare * 0.42;

  // Max angular sweep in radians (~24 deg inner shoulder, ~34 deg outer wingtip)
  const innerRad = innerStroke * 0.42;
  const outerRad = outerStroke * 0.56;

  // Conservation-of-momentum body recoil: wings push down -> body lifts along upNormal
  const recoil = -innerStroke * 2.1;
  const bx = skeleton.upNormal.x * recoil;
  const by = skeleton.upNormal.y * recoil;

  const p = skeleton.pivot;

  // Left wing: +rad rotates upward (clockwise around pivot because tipL is left of pivot)
  const tipL = shift(rotateAround(skeleton.tipL, p, outerRad), bx, by);
  const c1L = shift(rotateAround(skeleton.c1L, p, (innerRad + outerRad) * 0.52), bx, by);
  const c2L = shift(rotateAround(skeleton.c2L, p, innerRad * 0.72), bx, by);
  const c3L = shift(rotateAround(skeleton.c3L, p, innerRad * 0.68), bx, by);
  const c4L = shift(rotateAround(skeleton.c4L, p, (innerRad + outerRad) * 0.54), bx, by);

  // Right wing: -rad rotates upward (counter-clockwise around pivot)
  const tipR = shift(rotateAround(skeleton.tipR, p, -outerRad), bx, by);
  const c1R = shift(rotateAround(skeleton.c1R, p, -innerRad * 0.72), bx, by);
  const c2R = shift(rotateAround(skeleton.c2R, p, -(innerRad + outerRad) * 0.52), bx, by);
  const c3R = shift(rotateAround(skeleton.c3R, p, -(innerRad + outerRad) * 0.54), bx, by);
  const c4R = shift(rotateAround(skeleton.c4R, p, -innerRad * 0.68), bx, by);

  // Body keel
  const notch = shift(skeleton.notch, bx, by);
  const belly = shift(skeleton.belly, bx, by);

  return { tipL, c1L, c2L, notch, c1R, c2R, tipR, c3R, c4R, belly, c3L, c4L };
}

/**
 * Builds an articulated SVG path for one of the 3 Popflock birds.
 *
 * - `phaseRad`: continuous wingbeat phase in radians
 * - `amplitude`: 0 (exact resting BrandMark silhouette) .. 1 (full active flapping)
 * - `flare`: optional -1..+1 static dihedral offset (e.g. slight upward brake flare)
 *
 * Uses polar shoulder rotation + outer-tip phase lag so wings maintain true
 * span length and ripple organically from shoulder to wingtip like feathers.
 */
export function buildArticulatedBirdPath(
  skeleton: BirdSkeleton,
  phaseRad: number,
  amplitude: number,
  flare = 0
): string {
  const { tipL, c1L, c2L, notch, c1R, c2R, tipR, c3R, c4R, belly, c3L, c4L } =
    computeArticulatedBirdGeometry(skeleton, phaseRad, amplitude, flare);

  return (
    `M ${fmt(tipL.x)} ${fmt(tipL.y)} ` +
    `C ${fmt(c1L.x)} ${fmt(c1L.y)}, ${fmt(c2L.x)} ${fmt(c2L.y)}, ${fmt(notch.x)} ${fmt(notch.y)} ` +
    `C ${fmt(c1R.x)} ${fmt(c1R.y)}, ${fmt(c2R.x)} ${fmt(c2R.y)}, ${fmt(tipR.x)} ${fmt(tipR.y)} ` +
    `C ${fmt(c3R.x)} ${fmt(c3R.y)}, ${fmt(c4R.x)} ${fmt(c4R.y)}, ${fmt(belly.x)} ${fmt(belly.y)} ` +
    `C ${fmt(c3L.x)} ${fmt(c3L.y)}, ${fmt(c4L.x)} ${fmt(c4L.y)}, ${fmt(tipL.x)} ${fmt(tipL.y)} Z`
  );
}

/**
 * Draws an articulated bird directly onto a Canvas 2D context, centered on its
 * shoulder pivot (0, 0) in 64x64 viewBox units so callers can cleanly translate,
 * mirror, bank, and scale around the body center with zero string allocation.
 */
export function drawArticulatedBirdOnCanvas(
  ctx: CanvasRenderingContext2D,
  skeleton: BirdSkeleton,
  phaseRad: number,
  amplitude: number,
  flare = 0
): void {
  const g = computeArticulatedBirdGeometry(skeleton, phaseRad, amplitude, flare);
  const px = skeleton.pivot.x;
  const py = skeleton.pivot.y;

  ctx.beginPath();
  ctx.moveTo(g.tipL.x - px, g.tipL.y - py);
  ctx.bezierCurveTo(
    g.c1L.x - px,
    g.c1L.y - py,
    g.c2L.x - px,
    g.c2L.y - py,
    g.notch.x - px,
    g.notch.y - py
  );
  ctx.bezierCurveTo(
    g.c1R.x - px,
    g.c1R.y - py,
    g.c2R.x - px,
    g.c2R.y - py,
    g.tipR.x - px,
    g.tipR.y - py
  );
  ctx.bezierCurveTo(
    g.c3R.x - px,
    g.c3R.y - py,
    g.c4R.x - px,
    g.c4R.y - py,
    g.belly.x - px,
    g.belly.y - py
  );
  ctx.bezierCurveTo(
    g.c3L.x - px,
    g.c3L.y - py,
    g.c4L.x - px,
    g.c4L.y - py,
    g.tipL.x - px,
    g.tipL.y - py
  );
  ctx.closePath();
  ctx.fill();
}

/**
 * Evaluates a cubic Bézier curve and its first derivative (tangent velocity) at t in [0, 1].
 */
export function sampleCubicBezier(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number
): { point: Point2D; tangent: Point2D } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;

  const point: Point2D = {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };

  const tangent: Point2D = {
    x: 3 * uu * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * tt * (p3.x - p2.x),
    y: 3 * uu * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * tt * (p3.y - p2.y),
  };

  return { point, tangent };
}

/**
 * Smooth cubic-out ease with gentle arrival deceleration.
 */
export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Natural flap-flap-glide cadence envelope for continuous soaring loaders:
 * alternates lively wingbeats with brief coasting glides so the flock feels alive.
 */
export function flapGlideEnvelope(seconds: number, cycleSeconds = 2.8, offset = 0): number {
  const phase = ((seconds + offset) % cycleSeconds + cycleSeconds) % cycleSeconds;
  const u = phase / cycleSeconds;
  // Active flapping during [0 .. 0.68], gentle glide during [0.68 .. 1.0]
  if (u < 0.14) {
    return 0.22 + 0.78 * (u / 0.14);
  }
  if (u < 0.56) {
    return 1;
  }
  if (u < 0.74) {
    return 0.22 + 0.78 * (1 - (u - 0.56) / 0.18);
  }
  return 0.22;
}

export type ScatterBirdColorRole = "ink" | "emerald" | "terracotta" | "muted";

export interface ScatterBirdSpec {
  id: number;
  skeletonId: BirdSkeleton["id"];
  colorRole: ScatterBirdColorRole;
  /** Initial position relative to flock center in CSS px at focal depth z = 1 */
  x0: number;
  y0: number;
  /** Initial depth in camera units (1.0 = focal plane, < 1 = closer to user) */
  z0: number;
  /** Radial burst velocity in world px / sec */
  vx: number;
  vy: number;
  /** Forward velocity toward the camera (positive = decreasing z toward viewer) */
  vz: number;
  /** Upward avian climb acceleration (world px / s^2, negative = upward) */
  liftAcc: number;
  /** Lateral wing-carve acceleration for curved flight paths */
  swerveAcc: number;
  /** Staggered startle reaction delay in ms */
  delayMs: number;
  /** Base visual size multiplier relative to the 108px BrandMark scale */
  baseSize: number;
  /** Rapid startled wingbeat frequency in Hz */
  flapHz: number;
  phaseOffset: number;
  /** Peak opacity when in view */
  maxOpacity: number;
}

export interface ScatterBirdSample {
  visible: boolean;
  /** Projected viewport coordinates in CSS px */
  screenX: number;
  screenY: number;
  /** Camera depth (smaller = closer to viewer) */
  z: number;
  /** Visual scale relative to the 64x64 BrandMark coordinate space (in CSS px per viewBox unit) */
  pxPerUnit: number;
  /** Optical depth-of-field blur radius in CSS px */
  blurPx: number;
  /** Opacity in [0, 1] */
  opacity: number;
  /** +1 facing right, -1 mirrored facing left */
  flipX: 1 | -1;
  /** Bank/pitch rotation in radians */
  rotationRad: number;
  /** Wingbeat phase in radians */
  flapPhase: number;
  /** Wingbeat amplitude */
  flapAmp: number;
  /** Subtle radial speed-stretch along flight axis as the bird rushes past the lens */
  stretch: number;
}

export interface BlurLayerWeights {
  lowerIdx: number;
  upperIdx: number;
  lowerWeight: number;
  upperWeight: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a deterministic, compositionally balanced flock of startled birds
 * arranged across 3 depth rings so that on load they burst outward and rush
 * toward the viewer (mimicking stepping into a flock of birds).
 */
export function generateScatterFlock(count = 28, seed = 202604): ScatterBirdSpec[] {
  const rand = mulberry32(seed);
  const skeletons: readonly BirdSkeleton["id"][] = ["lead", "upper", "lower"];
  const specs: ScatterBirdSpec[] = [];

  const lensCount = Math.max(4, Math.round(count * 0.25));
  const midCount = Math.max(6, Math.round(count * 0.46));
  const farCount = Math.max(0, count - lensCount - midCount);

  const pickColorRole = (index: number): ScatterBirdColorRole => {
    const r = (index * 0.37 + rand() * 0.25) % 1;
    if (r < 0.42) return "ink";
    if (r < 0.68) return "emerald";
    if (r < 0.92) return "terracotta";
    return "muted";
  };

  let id = 0;

  // Ring 0: Close lens-passers — start near center, burst immediately & rush straight past the viewer's face
  for (let i = 0; i < lensCount; i++) {
    const baseAngle = ((i + 0.35) / lensCount) * Math.PI * 2 - Math.PI * 0.15;
    const angle = baseAngle + (rand() - 0.5) * 0.34;
    const r0 = 8 + rand() * 48;
    const x0 = Math.cos(angle) * r0;
    const y0 = Math.sin(angle) * r0 * 0.72 + (rand() - 0.35) * 14;
    const speed = 255 + rand() * 195;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed * 0.82 - (45 + rand() * 85);

    specs.push({
      id: id++,
      skeletonId: skeletons[i % skeletons.length],
      colorRole: pickColorRole(id),
      x0,
      y0,
      z0: 0.84 + rand() * 0.16,
      vx,
      vy,
      vz: 1.25 + rand() * 0.52,
      liftAcc: -(120 + rand() * 160),
      swerveAcc: (rand() - 0.5) * 180,
      delayMs: Math.round(rand() * 60),
      baseSize: 0.94 + rand() * 0.38,
      flapHz: 6.2 + rand() * 2.4,
      phaseOffset: rand() * Math.PI * 2,
      maxOpacity: 0.96,
    });
  }

  // Ring 1: Mid-field burst — dense cloud expanding radially in all directions & toward camera
  for (let i = 0; i < midCount; i++) {
    const baseAngle = ((i + 0.5) / midCount) * Math.PI * 2 + 0.22;
    const angle = baseAngle + (rand() - 0.5) * 0.32;
    const r0 = 12 + rand() * 94;
    const x0 = Math.cos(angle) * r0;
    const y0 = Math.sin(angle) * r0 * 0.68 + (rand() - 0.3) * 20;
    const speed = 270 + rand() * 210;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed * 0.8 - (70 + rand() * 120);

    specs.push({
      id: id++,
      skeletonId: skeletons[(i + 1) % skeletons.length],
      colorRole: pickColorRole(id),
      x0,
      y0,
      z0: 0.94 + rand() * 0.28,
      vx,
      vy,
      vz: 0.92 + rand() * 0.44,
      liftAcc: -(160 + rand() * 200),
      swerveAcc: (rand() - 0.5) * 220,
      delayMs: Math.round(25 + rand() * 115),
      baseSize: 0.78 + rand() * 0.38,
      flapHz: 5.5 + rand() * 2.5,
      phaseOffset: rand() * Math.PI * 2,
      maxOpacity: 0.92,
    });
  }

  // Ring 2: Trailing/far-plane wave — starts slightly behind the 3 logo birds, surges through focus & blurs past
  for (let i = 0; i < farCount; i++) {
    const baseAngle = ((i + 0.2) / Math.max(1, farCount)) * Math.PI * 2 - 0.45;
    const angle = baseAngle + (rand() - 0.5) * 0.4;
    const r0 = 26 + rand() * 100;
    const x0 = Math.cos(angle) * r0;
    const y0 = Math.sin(angle) * r0 * 0.65 + (rand() - 0.25) * 24;
    const speed = 225 + rand() * 175;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed * 0.78 - (95 + rand() * 130);

    specs.push({
      id: id++,
      skeletonId: skeletons[(i + 2) % skeletons.length],
      colorRole: pickColorRole(id),
      x0,
      y0,
      z0: 1.15 + rand() * 0.3,
      vx,
      vy,
      vz: 1.05 + rand() * 0.36,
      liftAcc: -(180 + rand() * 210),
      swerveAcc: (rand() - 0.5) * 200,
      delayMs: Math.round(55 + rand() * 100),
      baseSize: 0.68 + rand() * 0.32,
      flapHz: 5.0 + rand() * 2.2,
      phaseOffset: rand() * Math.PI * 2,
      maxOpacity: 0.84,
    });
  }

  return specs;
}

/**
 * Physical thin-lens circle-of-confusion blur in CSS px.
 * Birds at `focusZ` are razor sharp; birds behind it have subtle distance haze;
 * birds rushing closer than `focusZ` toward the viewer bloom smoothly into deep bokeh.
 */
export function computeDepthBlurPx(z: number, focusZ = 0.88): number {
  if (z >= focusZ) {
    return Math.min(2.2, (z - focusZ) * 3.0);
  }
  const safeZ = Math.max(0.08, z);
  const coc = 1 / safeZ - 1 / focusZ;
  return Math.min(18, coc * 3.5);
}

/**
 * Maps a continuous blur radius onto two adjacent discrete blur canvas layers
 * with smoothstep crossfading so birds transition from sharp to deep bokeh with zero pop.
 */
export function computeBlurLayerWeights(
  blurPx: number,
  layerBlurs: readonly number[]
): BlurLayerWeights {
  const last = layerBlurs.length - 1;
  if (blurPx <= layerBlurs[0]) {
    return { lowerIdx: 0, upperIdx: 0, lowerWeight: 1, upperWeight: 0 };
  }
  if (blurPx >= layerBlurs[last]) {
    return { lowerIdx: last, upperIdx: last, lowerWeight: 1, upperWeight: 0 };
  }
  for (let i = 0; i < last; i++) {
    if (blurPx <= layerBlurs[i + 1]) {
      const t = smoothstep(layerBlurs[i], layerBlurs[i + 1], blurPx);
      return {
        lowerIdx: i,
        upperIdx: i + 1,
        lowerWeight: 1 - t,
        upperWeight: t,
      };
    }
  }
  return { lowerIdx: last, upperIdx: last, lowerWeight: 1, upperWeight: 0 };
}

/**
 * Evaluates a scatter bird's 3D perspective projection, banking, optical blur,
 * and opacity at `elapsedMs`.
 */
export function sampleScatterBird(
  spec: ScatterBirdSpec,
  elapsedMs: number,
  viewportW: number,
  viewportH: number,
  stagePx = 108
): ScatterBirdSample {
  const spread = Math.min(1, viewportW / 900) * 0.38 + 0.62;
  const centerX = viewportW * 0.5;
  const centerY = viewportH * 0.46;
  const dt = Math.max(0, (elapsedMs - spec.delayMs) / 1000);

  // Smooth startled launch -> accelerating rush toward the camera
  const zProgress = 0.28 * dt + 1.05 * dt * dt;
  const z = spec.z0 - spec.vz * zProgress;

  if (z <= 0.085) {
    return {
      visible: false,
      screenX: centerX,
      screenY: centerY,
      z,
      pxPerUnit: 0,
      blurPx: 18,
      opacity: 0,
      flipX: 1,
      rotationRad: 0,
      flapPhase: 0,
      flapAmp: 0,
      stretch: 1,
    };
  }

  const moveT = 0.32 * dt + 0.85 * dt * dt;
  const wx = spec.x0 * spread + (spec.vx * moveT + 0.5 * spec.swerveAcc * dt * dt) * spread;
  const wy = spec.y0 * spread + (spec.vy * moveT + 0.5 * spec.liftAcc * dt * dt) * spread;

  const invZ = 1 / z;
  const screenX = centerX + wx * invZ;
  const screenY = centerY + wy * invZ;

  // Base viewBox-to-CSS scale at z = 1 matches the BrandMark stage (108 / 64 = 1.6875)
  const entryScale = 0.86 + 0.14 * Math.min(1, elapsedMs / 85);
  const pxPerUnit = (stagePx / 64) * spec.baseSize * invZ * entryScale;

  // Cull birds completely past the viewport (accounting for large foreground wing radius + blur halo)
  const cullMargin = pxPerUnit * 46 + 96;
  if (
    screenX < -cullMargin ||
    screenX > viewportW + cullMargin ||
    screenY < -cullMargin ||
    screenY > viewportH + cullMargin
  ) {
    return {
      visible: false,
      screenX,
      screenY,
      z,
      pxPerUnit,
      blurPx: computeDepthBlurPx(z),
      opacity: 0,
      flipX: 1,
      rotationRad: 0,
      flapPhase: 0,
      flapAmp: 0,
      stretch: 1,
    };
  }

  // Instantaneous projected 2D velocity via quotient rule d(w/z)/dt for authentic banking
  const dMoveDt = 0.32 + 1.7 * dt;
  const dwxDt = (spec.vx * dMoveDt + spec.swerveAcc * dt) * spread;
  const dwyDt = (spec.vy * dMoveDt + spec.liftAcc * dt) * spread;
  const dzDt = -spec.vz * (0.28 + 2.1 * dt);
  const svx = (dwxDt * z - wx * dzDt) * invZ * invZ;
  const svy = (dwyDt * z - wy * dzDt) * invZ * invZ;

  // BrandMark silhouettes naturally face up-right (+x, -y); mirror when flying left
  const headingX = dt > 0.01 ? svx : spec.vx;
  const flipX: 1 | -1 = headingX < 0 ? -1 : 1;
  const absVx = Math.max(90, Math.abs(dt > 0.01 ? svx : spec.vx));
  const rawPitch = Math.atan2(dt > 0.01 ? svy : spec.vy, absVx);
  // Subtle baseline compensation since the rest wing already climbs ~-24 deg up-right
  const clampedPitch = Math.max(-0.55, Math.min(0.65, rawPitch + 0.28));
  const rotationRad = flipX === 1 ? clampedPitch : -clampedPitch;

  // Quick fade-in on frame 0 + smooth dissolve as the bird passes right through the lens plane
  const fadeIn = Math.min(1, elapsedMs / 75);
  const lensFadeOut = smoothstep(0.085, 0.25, z);
  const opacity = spec.maxOpacity * fadeIn * lensFadeOut;

  // Vigorous startled wingbeats during burst; brisk ready-to-launch twitch before delayMs
  const flapAmp = dt > 0 ? 1.18 + Math.min(0.17, (1 - Math.min(1, z)) * 0.24) : 0.72;
  const flapPhase = (elapsedMs / 1000) * spec.flapHz * Math.PI * 2 + spec.phaseOffset;

  // Gentle aerodynamic speed-stretch as the bird rockets right past the camera
  const stretch = 1 + Math.max(0, (0.55 - z) / 0.45) * 0.16;

  return {
    visible: opacity > 0.01,
    screenX,
    screenY,
    z,
    pxPerUnit,
    blurPx: computeDepthBlurPx(z),
    opacity,
    flipX,
    rotationRad,
    flapPhase,
    flapAmp,
    stretch,
  };
}
