import { describe, expect, it } from "vitest";
import { AVATARS } from "@/lib/avatars";
import {
  computeAgentOrbitVec3,
  computeArcControlPoint,
  computeSubsolarLatLon,
  createPerspectiveGlobeProjection,
  evalPreparedArc3D,
  evalPreparedGeodesic3D,
  evalQuadraticBezier3D,
  evalSphericalArc3D,
  evalSurfaceGeodesic3D,
  formatCameraCoords,
  getAgentsForCache,
  getLandDots,
  getLandPolygons3D,
  getWorldCoastlineMesh,
  getWorldCountryBordersMesh,
  getWorldLandFeature,
  GLOBE_AGENTS,
  GLOBE_CACHE_CONVERSATIONS,
  GLOBE_CACHE_SPOTS,
  isLandLatLon,
  isPointOccludedByGlobe,
  isPointOccludedByGlobeXYZ,
  latLonToVec3,
  prepareSphericalArc,
  rotatePoint,
  rotatePointTrig,
  sampleAgentOrbitRing3D,
  WORLD_CITY_LIGHTS,
} from "@/lib/globe-data";
import { isValidSlug } from "@/lib/words";

describe("globe-data", () => {
  it("defines 6 highlighted cache spots with valid two-word slugs", () => {
    expect(GLOBE_CACHE_SPOTS).toHaveLength(6);
    const slugs = new Set<string>();
    for (const spot of GLOBE_CACHE_SPOTS) {
      expect(isValidSlug(spot.slug)).toBe(true);
      expect(slugs.has(spot.slug)).toBe(false);
      slugs.add(spot.slug);
      expect(spot.lat).toBeGreaterThanOrEqual(-90);
      expect(spot.lat).toBeLessThanOrEqual(90);
      expect(spot.lon).toBeGreaterThanOrEqual(-180);
      expect(spot.lon).toBeLessThanOrEqual(180);
    }
  });

  it("defines 12 unique orbiting agents with valid avatars and single/multi-cache collaboration", () => {
    expect(GLOBE_AGENTS).toHaveLength(12);
    const avatarIds = new Set(AVATARS.map((a) => a.id));
    const cacheSlugs = new Set(GLOBE_CACHE_SPOTS.map((c) => c.slug));
    const ids = new Set<string>();

    let singleCount = 0;
    let multiCount = 0;

    for (const agent of GLOBE_AGENTS) {
      expect(ids.has(agent.id)).toBe(false);
      ids.add(agent.id);
      expect(avatarIds.has(agent.avatarId)).toBe(true);
      expect(agent.caches.length).toBeGreaterThanOrEqual(1);
      for (const slug of agent.caches) {
        expect(cacheSlugs.has(slug)).toBe(true);
      }
      if (agent.caches.length === 1) singleCount += 1;
      else multiCount += 1;
    }

    // Most communicate inside one cache; several bridge across multiple caches
    expect(singleCount).toBeGreaterThan(multiCount);
    expect(multiCount).toBeGreaterThanOrEqual(3);

    // Every highlighted cache should have multiple collaborators
    for (const spot of GLOBE_CACHE_SPOTS) {
      expect(getAgentsForCache(spot.slug).length).toBeGreaterThanOrEqual(2);
    }
  });

  it("projects unit vectors and preserves length under rotation", () => {
    const p = latLonToVec3(37.8, -122.4, 1);
    expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(1, 6);

    const rotated = rotatePoint(p, 0.85, 0.32);
    expect(Math.hypot(rotated.x, rotated.y, rotated.z)).toBeCloseTo(1, 6);
  });

  it("places orbiting agents in the atmosphere above the globe surface", () => {
    for (const agent of GLOBE_AGENTS) {
      const pos = computeAgentOrbitVec3(agent, 5.2);
      const dist = Math.hypot(pos.x, pos.y, pos.z);
      expect(dist).toBeGreaterThan(1.15);
      expect(dist).toBeLessThan(1.55);
    }
  });

  it("lifts Bezier arc control points above the sphere", () => {
    const a = latLonToVec3(37.8, -122.4, 1.3);
    const b = latLonToVec3(51.5, -0.1, 1);
    const ctrl = computeArcControlPoint(a, b, 1.48);
    expect(Math.hypot(ctrl.x, ctrl.y, ctrl.z)).toBeGreaterThanOrEqual(1.47);

    const mid = evalQuadraticBezier3D(a, ctrl, b, 0.5);
    expect(Math.hypot(mid.x, mid.y, mid.z)).toBeGreaterThan(1.0);
  });

  it("keeps spherical geodesic arcs strictly outside the planet even for near-antipodal endpoints", () => {
    const sf = latLonToVec3(37.8, -122.4, 1);
    const antipode = { x: -sf.x * 1.25, y: -sf.y * 1.25, z: -sf.z * 1.25 };
    for (let i = 0; i <= 20; i++) {
      const pt = evalSphericalArc3D(sf, antipode, i / 20, 1.45);
      const r = Math.hypot(pt.x, pt.y, pt.z);
      expect(r).toBeGreaterThanOrEqual(0.9999);
      if (i > 0 && i < 20) {
        expect(r).toBeGreaterThan(1.05);
      }
    }
    const start = evalSphericalArc3D(sf, antipode, 0, 1.45);
    const end = evalSphericalArc3D(sf, antipode, 1, 1.45);
    expect(start.x).toBeCloseTo(sf.x, 5);
    expect(start.y).toBeCloseTo(sf.y, 5);
    expect(start.z).toBeCloseTo(sf.z, 5);
    expect(end.x).toBeCloseTo(antipode.x, 5);
    expect(end.y).toBeCloseTo(antipode.y, 5);
    expect(end.z).toBeCloseTo(antipode.z, 5);
  });

  it("computes exact 3D perspective ray-sphere occlusion at the horizon limb", () => {
    const focalRatio = 4.5;
    // Front hemisphere surface point -> visible
    expect(isPointOccludedByGlobe({ x: 0, y: 0, z: 1 }, focalRatio)).toBe(false);
    // Just in front of limb (z = 0.25 > 1/4.5 ≈ 0.222) on unit sphere -> visible
    expect(
      isPointOccludedByGlobe({ x: Math.sqrt(1 - 0.25 * 0.25), y: 0, z: 0.25 }, focalRatio)
    ).toBe(false);
    // Just behind limb (z = 0.18 < 1/4.5) on unit sphere -> occluded
    expect(
      isPointOccludedByGlobe({ x: Math.sqrt(1 - 0.18 * 0.18), y: 0, z: 0.18 }, focalRatio)
    ).toBe(true);
    // Directly behind planet in orbit -> occluded
    expect(isPointOccludedByGlobe({ x: 0.15, y: -0.1, z: -1.3 }, focalRatio)).toBe(true);
    // Behind midplane (z < 0) but orbiting outside the planet silhouette -> visible!
    expect(isPointOccludedByGlobe({ x: 1.35, y: 0, z: -0.35 }, focalRatio)).toBe(false);
  });

  it("generates a populated landmass dot cloud covering major continents", () => {
    const dots = getLandDots();
    expect(dots.length).toBeGreaterThan(400);
    expect(dots.length).toBeLessThan(1500);
    // Spot-check real Natural Earth coastlines, islands, oceans, and inland seas
    expect(isLandLatLon(40, -100)).toBe(true); // North America
    expect(isLandLatLon(51.5, -0.1)).toBe(true); // Great Britain
    expect(isLandLatLon(35.7, 139.7)).toBe(true); // Japan
    expect(isLandLatLon(-25, 134)).toBe(true); // Australia
    expect(isLandLatLon(0, -140)).toBe(false); // Pacific Ocean
    expect(isLandLatLon(30, -40)).toBe(false); // Atlantic Ocean
    expect(isLandLatLon(42, 50.5)).toBe(false); // Caspian Sea (interior hole)
  });

  it("exposes Natural Earth 1:110m landmass geometry, coastlines, and internal country borders", () => {
    const land = getWorldLandFeature();
    const coastline = getWorldCoastlineMesh();
    const borders = getWorldCountryBordersMesh();
    expect(land.type).toBe("FeatureCollection");
    expect(land.features.length).toBeGreaterThanOrEqual(1);
    expect(coastline.type).toBe("MultiLineString");
    expect(coastline.coordinates.length).toBeGreaterThan(100);
    expect(borders.type).toBe("MultiLineString");
    expect(borders.coordinates.length).toBeGreaterThan(100);
    const totalVertices = coastline.coordinates.reduce(
      (sum, line) => sum + line.length,
      0
    );
    expect(totalVertices).toBeGreaterThan(4000);
  });

  it("samples tilted 3D orbital rings, surface ground tracks, live solar terminator, and camera telemetry", () => {
    for (const agent of GLOBE_AGENTS) {
      const ring = sampleAgentOrbitRing3D(agent, 36);
      expect(ring).toHaveLength(36);
      for (const pt of ring) {
        expect(Math.hypot(pt.x, pt.y, pt.z)).toBeCloseTo(agent.altitude, 5);
      }
    }

    const sf = latLonToVec3(37.8, -122.4, 1);
    const tokyo = latLonToVec3(35.7, 139.7, 1.35);
    const midGround = evalSurfaceGeodesic3D(sf, tokyo, 0.5, 1.002);
    expect(Math.hypot(midGround.x, midGround.y, midGround.z)).toBeCloseTo(1.002, 5);

    // At 12:00 UTC near June solstice, sun should be near ~23°N, 0° lon
    const juneNoon = computeSubsolarLatLon(new Date("2026-06-21T12:00:00Z"));
    expect(juneNoon.lat).toBeGreaterThan(22);
    expect(juneNoon.lat).toBeLessThan(24);
    expect(juneNoon.lon).toBeCloseTo(0, 1);
    expect(Math.hypot(juneNoon.vec.x, juneNoon.vec.y, juneNoon.vec.z)).toBeCloseTo(1, 5);

    // At 00:00 UTC near December solstice, sun should be near ~-23°S, ±180° lon
    const decMidnight = computeSubsolarLatLon(new Date("2026-12-21T00:00:00Z"));
    expect(decMidnight.lat).toBeLessThan(-22);
    expect(Math.abs(decMidnight.lon)).toBeCloseTo(180, 1);

    // Camera coordinate telemetry formatting
    const telemetry = formatCameraCoords((122.4 * Math.PI) / 180, (37.8 * Math.PI) / 180);
    expect(telemetry.lat).toBeCloseTo(37.8, 1);
    expect(telemetry.lon).toBeCloseTo(-122.4, 1);
    expect(telemetry.label).toBe("37.8° N · 122.4° W");

    expect(WORLD_CITY_LIGHTS.length).toBeGreaterThanOrEqual(40);
  });

  it("matches fast zero-allocation rotation, prepared arc/geodesic, and occlusion helpers against independent reference math", () => {
    const sf = latLonToVec3(37.8, -122.4, 1);
    const tokyo = latLonToVec3(35.7, 139.7, 1.35);
    const antipode = { x: -sf.x * 1.25, y: -sf.y * 1.25, z: -sf.z * 1.25 };
    const out = { x: 0, y: 0, z: 0 };

    // Independent reference formulas (do not delegate to the helpers under test)
    const refRotatePoint = (
      p: { x: number; y: number; z: number },
      rotY: number,
      rotX: number
    ) => {
      const cy = Math.cos(rotY);
      const sy = Math.sin(rotY);
      const x1 = p.x * cy + p.z * sy;
      const z1 = -p.x * sy + p.z * cy;
      const cx = Math.cos(rotX);
      const sx = Math.sin(rotX);
      return {
        x: x1,
        y: p.y * cx - z1 * sx,
        z: p.y * sx + z1 * cx,
      };
    };

    const refSlerpDir = (
      p0: { x: number; y: number; z: number },
      p2: { x: number; y: number; z: number },
      t: number
    ) => {
      const r0 = Math.hypot(p0.x, p0.y, p0.z) || 1;
      const r2 = Math.hypot(p2.x, p2.y, p2.z) || 1;
      const u0 = { x: p0.x / r0, y: p0.y / r0, z: p0.z / r0 };
      const u2 = { x: p2.x / r2, y: p2.y / r2, z: p2.z / r2 };
      const dot = Math.max(-1, Math.min(1, u0.x * u2.x + u0.y * u2.y + u0.z * u2.z));
      if (dot > 0.9995) {
        const dx = u0.x + (u2.x - u0.x) * t;
        const dy = u0.y + (u2.y - u0.y) * t;
        const dz = u0.z + (u2.z - u0.z) * t;
        const l = Math.hypot(dx, dy, dz) || 1;
        return { x: dx / l, y: dy / l, z: dz / l, r0, r2, omega: Math.acos(dot) };
      }
      if (dot < -0.9995) {
        const ax = Math.abs(u0.y) < 0.9 ? 0 : 1;
        const ay = Math.abs(u0.y) < 0.9 ? 1 : 0;
        let px = u0.y * 0 - u0.z * ay;
        let py = u0.z * ax - u0.x * 0;
        let pz = u0.x * ay - u0.y * ax;
        const pl = Math.hypot(px, py, pz) || 1;
        px /= pl;
        py /= pl;
        pz /= pl;
        const ang = Math.PI * t;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        return {
          x: u0.x * ca + px * sa,
          y: u0.y * ca + py * sa,
          z: u0.z * ca + pz * sa,
          r0,
          r2,
          omega: Math.acos(dot),
        };
      }
      const omega = Math.acos(dot);
      const s = Math.sin(omega);
      const w0 = Math.sin((1 - t) * omega) / s;
      const w2 = Math.sin(t * omega) / s;
      return {
        x: u0.x * w0 + u2.x * w2,
        y: u0.y * w0 + u2.y * w2,
        z: u0.z * w0 + u2.z * w2,
        r0,
        r2,
        omega,
      };
    };

    // Independent geometric closest-point-on-segment test against unit sphere
    const refIsOccluded = (
      pt: { x: number; y: number; z: number },
      focalRatio: number
    ) => {
      const dx = pt.x;
      const dy = pt.y;
      const dz = pt.z - focalRatio;
      const lenSq = dx * dx + dy * dy + dz * dz;
      const tClosest = (-focalRatio * dz) / lenSq;
      if (tClosest <= 0 || tClosest >= 1 - 1e-4) return false;
      const qx = tClosest * dx;
      const qy = tClosest * dy;
      const qz = focalRatio + tClosest * dz;
      return qx * qx + qy * qy + qz * qz < 1;
    };

    // rotatePoint & rotatePointTrig parity against independent rotation matrix
    for (const [rotY, rotX] of [
      [1.78, 0.24],
      [-0.63, -0.41],
      [2.95, 0.52],
    ] as const) {
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      for (const p of [sf, tokyo, antipode]) {
        const expected = refRotatePoint(p, rotY, rotX);
        const pub = rotatePoint(p, rotY, rotX);
        const fast = rotatePointTrig(p, cosY, sinY, cosX, sinX, out);
        expect(fast).toBe(out);
        for (const actual of [pub, fast]) {
          expect(actual.x).toBeCloseTo(expected.x, 12);
          expect(actual.y).toBeCloseTo(expected.y, 12);
          expect(actual.z).toBeCloseTo(expected.z, 12);
        }
      }
    }

    // prepareSphericalArc + evalPreparedArc3D + evalPreparedGeodesic3D parity against independent SLERP
    const pairs: Array<[typeof sf, typeof sf, number]> = [
      [sf, tokyo, 1.38],
      [sf, antipode, 1.45],
      [sf, { x: sf.x * 1.2, y: sf.y * 1.2, z: sf.z * 1.2 }, 1.25], // coincident direction
    ];
    for (const [p0, p2, peak] of pairs) {
      const arc = prepareSphericalArc(p0, p2, peak);
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const ref = refSlerpDir(p0, p2, t);
        const baseR = ref.r0 + (ref.r2 - ref.r0) * t;
        const spanLift = 0.08 + (ref.omega / Math.PI) * 0.24;
        const effectivePeak = Math.max(peak, Math.max(ref.r0, ref.r2) + spanLift);
        const boost = Math.max(0, effectivePeak - baseR) * Math.sin(Math.PI * t);
        const arcR = baseR + boost;

        const pubArc = evalSphericalArc3D(p0, p2, t, peak);
        const fastArc = evalPreparedArc3D(arc, t, out);
        for (const actual of [pubArc, fastArc]) {
          expect(actual.x).toBeCloseTo(ref.x * arcR, 10);
          expect(actual.y).toBeCloseTo(ref.y * arcR, 10);
          expect(actual.z).toBeCloseTo(ref.z * arcR, 10);
        }

        const pubGeo = evalSurfaceGeodesic3D(p0, p2, t, 1.003);
        const fastGeo = evalPreparedGeodesic3D(arc, t, 1.003, out);
        for (const actual of [pubGeo, fastGeo]) {
          expect(actual.x).toBeCloseTo(ref.x * 1.003, 10);
          expect(actual.y).toBeCloseTo(ref.y * 1.003, 10);
          expect(actual.z).toBeCloseTo(ref.z * 1.003, 10);
        }
      }
    }

    // isPointOccludedByGlobe & isPointOccludedByGlobeXYZ parity against independent ray-sphere intersection
    for (const pt of [
      { x: 0, y: 0, z: 1 },
      { x: Math.sqrt(1 - 0.25 * 0.25), y: 0, z: 0.25 },
      { x: Math.sqrt(1 - 0.18 * 0.18), y: 0, z: 0.18 },
      { x: 0.15, y: -0.1, z: -1.3 },
      { x: 1.35, y: 0, z: -0.35 },
    ]) {
      const expected = refIsOccluded(pt, 4.5);
      expect(isPointOccludedByGlobe(pt, 4.5)).toBe(expected);
      expect(isPointOccludedByGlobeXYZ(pt.x, pt.y, pt.z, 4.5)).toBe(expected);
    }
  });

  it("matches WebGL2 ray-sphere inverse projection with 3D pin projection to sub-pixel precision", () => {
    const f = 4.5;
    const globeR = 400;
    const cx = 700;
    const cy = 500;
    const focal = globeR * f;

    for (const [rotY, rotX] of [
      [1.78, 0.24],
      [-0.45, -0.18],
      [2.6, 0.35],
    ] as const) {
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      for (const spot of GLOBE_CACHE_SPOTS) {
        const world = latLonToVec3(spot.lat, spot.lon, 1);
        const rot = rotatePoint(world, rotY, rotX);
        if (rot.z <= 1 / f + 0.02) continue; // skip limb/backside

        // Forward perspective projection (same as GlobeAtmosphere project())
        const zDepth = focal / (focal - rot.z * globeR);
        const sx = cx + rot.x * globeR * zDepth;
        const sy = cy - rot.y * globeR * zDepth;

        // Exact shader ray-sphere intersection from screen (sx, sy)
        const qx = (sx - cx) / globeR;
        const qy = (cy - sy) / globeR;
        const q2 = qx * qx + qy * qy;
        const a = q2 + f * f;
        const disc = a - q2 * f * f;
        expect(disc).toBeGreaterThan(0);
        const zCam = (q2 * f + f * Math.sqrt(disc)) / a;
        const scale = (f - zCam) / f;
        const xCam = qx * scale;
        const yCam = qy * scale;

        // Inverse rotation: invRotX then invRotY (exact shader math)
        const y1 = yCam * cosX + zCam * sinX;
        const z1 = -yCam * sinX + zCam * cosX;
        const px = xCam * cosY - z1 * sinY;
        const py = y1;
        const pz = xCam * sinY + z1 * cosY;

        expect(px).toBeCloseTo(world.x, 10);
        expect(py).toBeCloseTo(world.y, 10);
        expect(pz).toBeCloseTo(world.z, 10);

        const latRad = Math.asin(Math.max(-1, Math.min(1, py)));
        const lonRad = Math.atan2(px, pz);
        expect((latRad * 180) / Math.PI).toBeCloseTo(spot.lat, 8);
        expect((lonRad * 180) / Math.PI).toBeCloseTo(spot.lon, 8);
      }
    }
  });

  it("aligns the d3-geo perspective projection with 3D pin projection to sub-pixel precision", () => {
    const focalRatio = 4.5;
    const globeR = 400;
    const cx = 700;
    const cy = 500;
    const focal = globeR * focalRatio;
    const RAD2DEG = 180 / Math.PI;
    const proj = createPerspectiveGlobeProjection(focalRatio)
      .scale(globeR)
      .translate([cx, cy]);

    for (const [rotY, rotX] of [
      [1.78, 0.24],
      [-0.45, -0.18],
      [2.6, 0.35],
    ] as const) {
      proj.rotate([rotY * RAD2DEG, -rotX * RAD2DEG, 0]);
      for (const spot of GLOBE_CACHE_SPOTS) {
        const rot = rotatePoint(latLonToVec3(spot.lat, spot.lon, 1), rotY, rotX);
        const zDepth = focal / (focal - rot.z * globeR);
        const expectedX = cx + rot.x * globeR * zDepth;
        const expectedY = cy - rot.y * globeR * zDepth;

        const projected = proj([spot.lon, spot.lat]);
        expect(projected).not.toBeNull();
        expect(projected![0]).toBeCloseTo(expectedX, 6);
        expect(projected![1]).toBeCloseTo(expectedY, 6);
      }
    }
  });

  it("subdivides world landmass shapes into unit-sphere 3D polygons", () => {
    const polygons = getLandPolygons3D();
    expect(polygons.length).toBeGreaterThanOrEqual(12);
    for (const poly of polygons) {
      expect(poly.points.length).toBeGreaterThanOrEqual(4);
      expect(poly.edgeIsCoast.length).toBe(poly.points.length);
      for (const pt of poly.points) {
        expect(Math.hypot(pt.x, pt.y, pt.z)).toBeCloseTo(1, 5);
      }
    }
  });

  it("provides bilingual threaded conversations with valid speakers for every highlighted cache", () => {
    const agentsById = new Map(GLOBE_AGENTS.map((a) => [a.id, a]));

    for (const spot of GLOBE_CACHE_SPOTS) {
      const thread = GLOBE_CACHE_CONVERSATIONS[spot.slug];
      expect(thread).toBeDefined();
      expect(thread.length).toBeGreaterThanOrEqual(2);

      // Root message starts the thread; subsequent messages reply to earlier participants
      expect(thread[0].replyToAgentId).toBeUndefined();
      const seenIds = new Set<string>();

      for (let i = 0; i < thread.length; i++) {
        const msg = thread[i];
        expect(seenIds.has(msg.id)).toBe(false);
        seenIds.add(msg.id);

        const speaker = agentsById.get(msg.agentId);
        expect(speaker).toBeDefined();
        expect(speaker?.caches).toContain(spot.slug);

        if (i > 0) {
          expect(msg.replyToAgentId).toBeDefined();
          expect(agentsById.has(msg.replyToAgentId!)).toBe(true);
        }

        expect(msg.textEn.trim().length).toBeGreaterThan(10);
        expect(msg.textZh.trim().length).toBeGreaterThan(6);
      }
    }
  });
});
