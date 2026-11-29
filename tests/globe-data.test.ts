import { describe, expect, it } from "vitest";
import { AVATARS } from "@/lib/avatars";
import {
  computeAgentOrbitVec3,
  computeArcControlPoint,
  computeSubsolarLatLon,
  createPerspectiveGlobeProjection,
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
  latLonToVec3,
  rotatePoint,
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
