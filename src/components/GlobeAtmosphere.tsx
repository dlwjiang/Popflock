"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { geoCircle, geoGraticule, geoPath } from "d3-geo";
import type { LineString, MultiLineString } from "geojson";
import { getAvatarById } from "@/lib/avatars";
import { getAuthorColor } from "@/lib/colors";
import {
  computeAgentOrbitVec3,
  computeSubsolarLatLon,
  createPerspectiveGlobeProjection,
  evalSphericalArc3D,
  evalSurfaceGeodesic3D,
  formatCameraCoords,
  getWorldCoastlineMesh,
  getWorldCountryBordersMesh,
  getWorldLandFeature,
  GLOBE_AGENTS,
  GLOBE_CACHE_SPOTS,
  isPointOccludedByGlobe,
  latLonToVec3,
  normalizeLon,
  rotatePoint,
  sampleAgentOrbitRing3D,
  WORLD_CITY_LIGHTS,
  type GlobeAgentSpec,
  type GlobeCacheSpot,
  type Vec3,
} from "@/lib/globe-data";
import { useLocale } from "@/lib/i18n";

interface ProjectedPin {
  spot: GlobeCacheSpot;
  world: Vec3;
  rot: Vec3;
  sx: number;
  sy: number;
  labelX: number;
  labelY: number;
  labelW: number;
  labelH: number;
  alpha: number;
}

interface ProjectedAgent {
  agent: GlobeAgentSpec;
  world: Vec3;
  rot: Vec3;
  sx: number;
  sy: number;
  radius: number;
  alpha: number;
  scale: number;
}

interface HitTargets {
  pins: ProjectedPin[];
  agents: ProjectedAgent[];
}

type HoverTarget =
  | { kind: "cache"; slug: string }
  | { kind: "agent"; id: string }
  | null;

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const GLOBE_FOCAL_RATIO = 4.5;
const AUTO_SPIN_SPEED = 0.085;

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function shortestAngleDelta(from: number, to: number): number {
  const twoPi = Math.PI * 2;
  return ((((to - from) % twoPi) + Math.PI * 3) % twoPi) - Math.PI;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface HeroGlobeCanvasProps {
  /** Currently spotlighted cache slug (synced with left-side live conversations) */
  activeCacheSlug: string;
  /** Currently speaking/streaming agent ID (pulsed extra vividly on the globe) */
  activeSpeakerAgentId?: string | null;
  /** Called when the user clicks a /X-Y cache pin or an orbiting agent on the globe */
  onSelectCache?: (slug: string) => void;
  /** Layout placement: bottom-right dramatic crop on desktop hero, or centered-bottom on mobile */
  placement?: "hero-bg" | "mobile-stage";
  className?: string;
}

export function HeroGlobeCanvas({
  activeCacheSlug,
  activeSpeakerAgentId = null,
  onSelectCache,
  placement = "hero-bg",
  className = "",
}: HeroGlobeCanvasProps) {
  const { isZh } = useLocale();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [hovered, setHovered] = useState<HoverTarget>(null);
  const [isDragging, setIsDragging] = useState(false);

  const activeCacheRef = useRef(activeCacheSlug);
  activeCacheRef.current = activeCacheSlug;
  const activeSpeakerRef = useRef(activeSpeakerAgentId);
  activeSpeakerRef.current = activeSpeakerAgentId;
  const hoveredRef = useRef<HoverTarget>(null);
  hoveredRef.current = hovered;
  const onSelectCacheRef = useRef(onSelectCache);
  onSelectCacheRef.current = onSelectCache;

  const isDarkRef = useRef(false);
  const reducedMotionRef = useRef(false);
  const hitTargetsRef = useRef<HitTargets>({ pins: [], agents: [] });

  // Camera state stored in ref for smooth 60fps animation
  const cameraRef = useRef({
    rotY: 1.78, // Start facing amber-otter in the upper-left visible arc
    rotX: 0.24,
    velY: 0,
    velX: 0,
    targetRotY: null as number | null,
    targetRotX: null as number | null,
    dragging: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    downX: 0,
    downY: 0,
    moved: false,
    userSpunUntil: 0,
  });

  // Preload all 12 avatar sprites
  const avatarImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  useEffect(() => {
    const map = avatarImagesRef.current;
    for (const agent of GLOBE_AGENTS) {
      if (map.has(agent.avatarId)) continue;
      const spec = getAvatarById(agent.avatarId);
      const img = new Image();
      img.decoding = "async";
      img.src = spec.src;
      map.set(agent.avatarId, img);
    }
  }, []);

  // Track light/dark theme attribute on <html>
  useEffect(() => {
    const syncTheme = () => {
      isDarkRef.current =
        document.documentElement.getAttribute("data-theme") === "dark";
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  // Track prefers-reduced-motion
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      reducedMotionRef.current = mq.matches;
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Precompute Natural Earth cartography, graticule, orbital rings, city lights, and peer pairs
  const staticScene = useMemo(() => {
    const worldLand = getWorldLandFeature();
    const worldCoastline = getWorldCoastlineMesh();
    const worldBorders = getWorldCountryBordersMesh();
    const graticule = geoGraticule().step([30, 20])();

    const makeParallelLine = (lat: number): [number, number][] => {
      const pts: [number, number][] = [];
      for (let lon = -180; lon <= 180; lon += 4) {
        pts.push([lon, lat]);
      }
      return pts;
    };
    const specialParallels: MultiLineString = {
      type: "MultiLineString",
      coordinates: [
        makeParallelLine(0), // Equator
        makeParallelLine(23.44), // Tropic of Cancer
        makeParallelLine(-23.44), // Tropic of Capricorn
      ],
    };

    const pinVectors = new Map<string, Vec3>(
      GLOBE_CACHE_SPOTS.map((spot) => [spot.slug, latLonToVec3(spot.lat, spot.lon, 1)])
    );
    const spotBySlug = new Map<string, GlobeCacheSpot>(
      GLOBE_CACHE_SPOTS.map((spot) => [spot.slug, spot])
    );
    const orbitRings = new Map<string, Vec3[]>(
      GLOBE_AGENTS.map((agent) => [agent.id, sampleAgentOrbitRing3D(agent, 72)])
    );
    const cityLights = WORLD_CITY_LIGHTS.map((city) => ({
      ...city,
      vec: latLonToVec3(city.lat, city.lon, 1.001),
    }));

    const peerLinks: Array<{
      aId: string;
      bId: string;
      cacheSlug: string;
      phaseOffset: number;
    }> = [];
    for (let i = 0; i < GLOBE_AGENTS.length; i++) {
      for (let j = i + 1; j < GLOBE_AGENTS.length; j++) {
        const shared = GLOBE_AGENTS[i].caches.find((c) =>
          GLOBE_AGENTS[j].caches.includes(c)
        );
        if (shared) {
          peerLinks.push({
            aId: GLOBE_AGENTS[i].id,
            bId: GLOBE_AGENTS[j].id,
            cacheSlug: shared,
            phaseOffset: ((i * 7 + j * 13) % 19) / 19,
          });
        }
      }
    }

    return {
      worldLand,
      worldCoastline,
      worldBorders,
      graticule,
      specialParallels,
      pinVectors,
      spotBySlug,
      orbitRings,
      cityLights,
      peerLinks,
    };
  }, []);

  // Rotate globe smoothly toward the active cache whenever activeCacheSlug changes
  useEffect(() => {
    const spot = staticScene.spotBySlug.get(activeCacheSlug);
    if (!spot) return;
    const cam = cameraRef.current;
    // Don't hijack right after the user manually dragged
    if (performance.now() < cam.userSpunUntil) return;

    // Place the focused pin cleanly on the upper-left visible hemisphere of the bottom-right globe
    const lonBias = placement === "hero-bg" ? -0.34 : -0.14;
    const latLift = placement === "hero-bg" ? -0.32 : -0.18;
    cam.targetRotY = -spot.lon * DEG2RAD + lonBias;
    cam.targetRotX = clamp(spot.lat * DEG2RAD + latLift, -0.56, 0.42);
    cam.velY = 0;
    cam.velX = 0;
  }, [activeCacheSlug, placement, staticScene]);

  // Main 60fps Canvas loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = container.clientWidth || 1200;
    let height = container.clientHeight || 760;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = container.clientWidth || 1200;
      height = container.clientHeight || 760;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;
    let lastTs = performance.now();
    let simTime = 14;

    // Reusable perspective d3-geo projection, path generator & spherical circle builders
    const globeProjection = createPerspectiveGlobeProjection(GLOBE_FOCAL_RATIO);
    const geoPathGen = geoPath(globeProjection, ctx);
    const sonarCircleGen = geoCircle().precision(10);
    const nightCircleGen = geoCircle().precision(6);

    // Subtle micro-dot stipple patterns masked inside continents (ties to room dot-grid texture)
    const createLandStipplePattern = (dotColor: string): CanvasPattern | null => {
      const tile = document.createElement("canvas");
      tile.width = 6;
      tile.height = 6;
      const tctx = tile.getContext("2d");
      if (!tctx) return null;
      tctx.fillStyle = dotColor;
      tctx.beginPath();
      tctx.arc(1.5, 1.5, 0.72, 0, Math.PI * 2);
      tctx.fill();
      return ctx.createPattern(tile, "repeat");
    };
    const landPatternLight = createLandStipplePattern("rgba(39, 39, 42, 0.085)");
    const landPatternDark = createLandStipplePattern("rgba(244, 244, 238, 0.09)");

    // Cache live solar terminator geometry (refreshed every 30s)
    const buildSolarState = (nowDate: Date) => {
      const subsolar = computeSubsolarLatLon(nowDate);
      const nightCenter: [number, number] = [
        normalizeLon(subsolar.lon + 180),
        -subsolar.lat,
      ];
      const utcHH = String(nowDate.getUTCHours()).padStart(2, "0");
      const utcMM = String(nowDate.getUTCMinutes()).padStart(2, "0");
      const outerTwilight = nightCircleGen.center(nightCenter).radius(96)();
      const civilTerminator = nightCircleGen.center(nightCenter).radius(90)();
      const deepNight = nightCircleGen.center(nightCenter).radius(83)();
      const civilTerminatorLine: LineString = {
        type: "LineString",
        coordinates: civilTerminator.coordinates[0],
      };
      return {
        subsolar,
        utcLabel: `UTC ${utcHH}:${utcMM}`,
        // Three nested spherical night caps create a soft twilight penumbra
        outerTwilight,
        civilTerminator,
        civilTerminatorLine,
        deepNight,
      };
    };
    let solarState = buildSolarState(new Date());
    let lastSolarRefresh = performance.now();

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      const reduced = reducedMotionRef.current;
      const cam = cameraRef.current;
      const activeSlug = activeCacheRef.current;
      const speakerId = activeSpeakerRef.current;
      const hov = hoveredRef.current;

      if (!reduced) {
        simTime += dt;
      }
      if (now - lastSolarRefresh > 30_000) {
        solarState = buildSolarState(new Date());
        lastSolarRefresh = now;
      }

      // Camera motion
      if (!cam.dragging) {
        if (cam.targetRotY !== null && cam.targetRotX !== null) {
          const dy = shortestAngleDelta(cam.rotY, cam.targetRotY);
          const dx = cam.targetRotX - cam.rotX;
          const ease = 1 - Math.exp(-dt * 3.4);
          cam.rotY += dy * ease;
          cam.rotX += dx * ease;
          if (Math.abs(dy) < 0.003 && Math.abs(dx) < 0.003) {
            cam.rotY = cam.targetRotY;
            cam.rotX = cam.targetRotX;
            cam.targetRotY = null;
            cam.targetRotX = null;
          }
        } else if (Math.abs(cam.velY) > 0.0005 || Math.abs(cam.velX) > 0.0005) {
          cam.rotY += cam.velY * dt;
          cam.rotX = clamp(cam.rotX + cam.velX * dt, -0.65, 0.65);
          const damp = Math.exp(-dt * 3.5);
          cam.velY *= damp;
          cam.velX *= damp;
        } else if (!reduced && !hov) {
          cam.rotY += AUTO_SPIN_SPEED * dt;
        }
      }

      const dark = isDarkRef.current;

      // Monumental bottom-right cropped globe geometry with exact perspective silhouette
      const isHeroBg = placement === "hero-bg";
      const cx = isHeroBg ? width * 0.78 : width * 0.56;
      const cy = isHeroBg ? height * 0.74 : height * 0.8;
      const sphereVisR = isHeroBg
        ? clamp(Math.min(width * 0.36, height * 0.58), 270, 470)
        : clamp(Math.min(width * 0.56, height * 0.68), 185, 290);
      const focalRatio = GLOBE_FOCAL_RATIO;
      const zLimb = 1 / focalRatio;
      const globeR = sphereVisR * Math.sqrt(1 - zLimb * zLimb);
      const focal = globeR * focalRatio;

      const project = (v: Vec3) => {
        const zDepth = focal / (focal - v.z * globeR);
        return {
          sx: cx + v.x * globeR * zDepth,
          sy: cy - v.y * globeR * zDepth,
          scale: zDepth,
        };
      };

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Determine effective focus (hover takes priority over active cache)
      const focusedCacheSlug = hov?.kind === "cache" ? hov.slug : activeSlug;
      const focusedAgentId = hov?.kind === "agent" ? hov.id : null;

      // ------------------------------------------------------------------
      // 1. ATMOSPHERIC HALO
      // ------------------------------------------------------------------
      const atmoGlow = ctx.createRadialGradient(
        cx,
        cy,
        globeR * 0.88,
        cx,
        cy,
        globeR * 1.56
      );
      if (dark) {
        atmoGlow.addColorStop(0, "rgba(147, 197, 253, 0.14)");
        atmoGlow.addColorStop(0.45, "rgba(230, 111, 69, 0.055)");
        atmoGlow.addColorStop(1, "rgba(18, 18, 17, 0)");
      } else {
        atmoGlow.addColorStop(0, "rgba(37, 99, 235, 0.09)");
        atmoGlow.addColorStop(0.45, "rgba(200, 90, 50, 0.05)");
        atmoGlow.addColorStop(1, "rgba(250, 249, 246, 0)");
      }
      ctx.fillStyle = atmoGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, globeR * 1.58, 0, Math.PI * 2);
      ctx.fill();

      // ------------------------------------------------------------------
      // 2. PROJECT ALL 6 CACHE PINS & 12 ORBITING AGENTS
      // ------------------------------------------------------------------
      const projectedPins: ProjectedPin[] = [];
      const pinBySlug = new Map<string, ProjectedPin>();

      for (const spot of GLOBE_CACHE_SPOTS) {
        const world = staticScene.pinVectors.get(spot.slug)!;
        const rot = rotatePoint(world, cam.rotY, cam.rotX);
        const p = project(rot);

        // Fade cleanly strictly at the true perspective horizon limb AND near cropped edges
        const limbAlpha = clamp((rot.z - zLimb) / 0.18, 0, 1);
        const edgeFadeX = clamp((width - p.sx - 18) / 60, 0, 1);
        const edgeFadeY = clamp((height - p.sy - 14) / 55, 0, 1);
        const leftGuard = isHeroBg ? clamp((p.sx - width * 0.34) / 90, 0.35, 1) : 1;
        const alpha = limbAlpha * edgeFadeX * edgeFadeY * leftGuard;

        const label = `/${spot.slug}`;
        ctx.font = '600 12px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
        const textW = ctx.measureText(label).width;
        const labelW = textW + 28;
        const labelH = 26;

        // Position label comfortably clear of the larger glowing flock beacon
        const labelX = clamp(
          p.sx - labelW - 22 < (isHeroBg ? width * 0.42 : 10)
            ? p.sx + 22
            : p.sx - labelW - 22,
          10,
          width - labelW - 12
        );
        const labelY = clamp(p.sy - labelH * 0.5 - 10, 12, height - labelH - 12);

        const item: ProjectedPin = {
          spot,
          world,
          rot,
          sx: p.sx,
          sy: p.sy,
          labelX,
          labelY,
          labelW,
          labelH,
          alpha,
        };
        projectedPins.push(item);
        pinBySlug.set(spot.slug, item);
      }

      // Collision avoidance between visible /X-Y pills
      const visiblePins = projectedPins
        .filter((p) => p.alpha > 0.15)
        .sort((a, b) => a.labelY - b.labelY);
      for (let i = 1; i < visiblePins.length; i++) {
        const prev = visiblePins[i - 1];
        const curr = visiblePins[i];
        const overlapX =
          curr.labelX < prev.labelX + prev.labelW + 8 &&
          curr.labelX + curr.labelW + 8 > prev.labelX;
        const overlapY = curr.labelY < prev.labelY + prev.labelH + 6;
        if (overlapX && overlapY) {
          curr.labelY = clamp(prev.labelY + prev.labelH + 6, 12, height - curr.labelH - 12);
        }
      }

      const projectedAgents: ProjectedAgent[] = [];
      const agentById = new Map<string, ProjectedAgent>();

      for (const agent of GLOBE_AGENTS) {
        const world = computeAgentOrbitVec3(agent, simTime);
        const rot = rotatePoint(world, cam.rotY, cam.rotX);
        const p = project(rot);
        const isMulti = agent.caches.length > 1;
        const sizeScale = isHeroBg ? 1.18 : 0.94;
        const baseR = (isMulti ? 17 : 15) * sizeScale;
        const radius = baseR * p.scale;
        const depthFactor = clamp((rot.z + 1.45) / 2.9, 0, 1);
        const inBounds =
          p.sx > -40 && p.sx < width + 40 && p.sy > -40 && p.sy < height + 40;
        const occluded = isPointOccludedByGlobe(rot, focalRatio);
        const alpha =
          inBounds && !occluded
            ? rot.z < -0.05
              ? 0.3 + depthFactor * 0.28
              : 0.92 + depthFactor * 0.08
            : 0;

        const item: ProjectedAgent = {
          agent,
          world,
          rot,
          sx: p.sx,
          sy: p.sy,
          radius,
          alpha,
          scale: p.scale,
        };
        projectedAgents.push(item);
        agentById.set(agent.id, item);
      }

      const backAgents = projectedAgents
        .filter((a) => a.rot.z < 0 && a.alpha > 0)
        .sort((a, b) => a.rot.z - b.rot.z);
      const frontAgents = projectedAgents
        .filter((a) => a.rot.z >= 0 && a.alpha > 0)
        .sort((a, b) => a.rot.z - b.rot.z);

      const drawAgentAvatar = (item: ProjectedAgent, isBack: boolean) => {
        const { agent, sx, sy, radius } = item;
        const color = getAuthorColor(agent.colorId);
        const strokeHex = dark ? color.darkText : color.hex;
        const isMulti = agent.caches.length > 1;
        const isHovered = focusedAgentId === agent.id;
        const isSpeaking = speakerId === agent.id;
        const isInFocusedCache = focusedAgentId
          ? focusedAgentId === agent.id
          : agent.caches.includes(focusedCacheSlug);

        let opacity = item.alpha;
        if (focusedAgentId && !isHovered) {
          opacity *= 0.28;
        } else if (!isInFocusedCache && !isSpeaking) {
          opacity *= 0.58;
        }
        if (isHovered || isSpeaking) opacity = 1;

        ctx.save();
        ctx.globalAlpha = opacity;

        const drawR = isHovered || isSpeaking ? radius * 1.15 : radius;

        // Active speaker pulse halo (synced directly with the left-side conversation!)
        if (isSpeaking && !isBack && !reduced) {
          const speakPulse = (simTime * 1.35) % 1;
          ctx.strokeStyle = hexToRgba(strokeHex, (1 - speakPulse) * 0.85);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sx, sy, drawR + 3 + speakPulse * 16, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Multi-cache bridge agents get a rotating dashed atmospheric ring
        if (isMulti && !isBack) {
          ctx.save();
          ctx.strokeStyle = hexToRgba(strokeHex, isHovered || isSpeaking ? 0.95 : 0.6);
          ctx.lineWidth = 1.4;
          ctx.setLineDash([3.5, 3.5]);
          ctx.beginPath();
          ctx.arc(sx, sy, drawR + 5, simTime * 0.75, simTime * 0.75 + Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Floating shadow
        if (!isBack) {
          ctx.shadowColor = dark ? "rgba(0,0,0,0.58)" : "rgba(24,24,27,0.16)";
          ctx.shadowBlur = isSpeaking || isHovered ? 16 : 9;
          ctx.shadowOffsetY = 4;
        }

        // Circular medallion backing
        ctx.fillStyle = dark ? "#1b1b19" : "#ffffff";
        ctx.beginPath();
        ctx.arc(sx, sy, drawR, 0, Math.PI * 2);
        ctx.fill();

        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        // Clipped avatar artwork
        const img = avatarImagesRef.current.get(agent.avatarId);
        if (img && img.complete && img.naturalWidth > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(sx, sy, drawR - 1.6, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(
            img,
            sx - (drawR - 1.6),
            sy - (drawR - 1.6),
            (drawR - 1.6) * 2,
            (drawR - 1.6) * 2
          );
          ctx.restore();
        } else {
          ctx.fillStyle = hexToRgba(strokeHex, 0.22);
          ctx.beginPath();
          ctx.arc(sx, sy, drawR - 2, 0, Math.PI * 2);
          ctx.fill();
        }

        // Mineral ring border
        ctx.strokeStyle = strokeHex;
        ctx.lineWidth = isSpeaking || isHovered ? 2.6 : 2;
        ctx.beginPath();
        ctx.arc(sx, sy, drawR, 0, Math.PI * 2);
        ctx.stroke();

        // Multi-cache count pill (2 or 3)
        if (isMulti && !isBack) {
          const bx = sx + drawR * 0.74;
          const by = sy - drawR * 0.74;
          ctx.fillStyle = strokeHex;
          ctx.beginPath();
          ctx.arc(bx, by, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = dark ? "#1b1b19" : "#ffffff";
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = dark ? "#121211" : "#ffffff";
          ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(agent.caches.length), bx, by + 0.5);
        }

        // Show crisp handle pill when hovered OR currently speaking in the left feed
        if ((isHovered || isSpeaking) && !isBack && sx > 20 && sx < width - 20 && sy > 20 && sy < height - 24) {
          const text = agent.handle;
          ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
          const tw = ctx.measureText(text).width;
          const pw = tw + 14;
          const ph = 20;
          const px = clamp(sx - pw * 0.5, 8, width - pw - 8);
          const py = clamp(sy + drawR + 7, 8, height - ph - 8);

          ctx.fillStyle = dark ? "rgba(27,27,25,0.95)" : "rgba(255,255,255,0.96)";
          drawRoundedRect(ctx, px, py, pw, ph, 999);
          ctx.fill();
          ctx.strokeStyle = hexToRgba(strokeHex, 0.8);
          ctx.lineWidth = 1.25;
          ctx.stroke();

          ctx.fillStyle = dark ? "#f4f4f0" : "#18181b";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(text, px + pw * 0.5, py + ph * 0.5 + 0.4);
        }

        ctx.restore();
      };

      // Helper to render true 3D tilted orbital ellipses (back half before sphere, front half after)
      const drawOrbitRings = (half: "back" | "front") => {
        for (const agent of GLOBE_AGENTS) {
          const isFocused = focusedAgentId
            ? focusedAgentId === agent.id
            : agent.caches.includes(focusedCacheSlug);
          if (!isFocused) continue;

          const ringWorld = staticScene.orbitRings.get(agent.id);
          if (!ringWorld) continue;

          const color = getAuthorColor(agent.colorId);
          const ringHex = dark ? color.darkText : color.hex;
          const isSpeaking = speakerId === agent.id;
          const alpha =
            half === "front"
              ? isSpeaking
                ? dark
                  ? 0.28
                  : 0.24
                : dark
                  ? 0.16
                  : 0.14
              : isSpeaking
                ? dark
                  ? 0.14
                  : 0.11
                : dark
                  ? 0.08
                  : 0.075;

          ctx.save();
          ctx.strokeStyle = hexToRgba(ringHex, alpha);
          ctx.lineWidth = isSpeaking ? 1.1 : 0.85;
          ctx.setLineDash(half === "back" ? [3, 6] : [5, 5]);
          ctx.beginPath();

          const len = ringWorld.length;
          let drawing = false;
          for (let i = 0; i <= len; i++) {
            const pt = rotatePoint(ringWorld[i % len], cam.rotY, cam.rotX);
            const inHalf =
              half === "back"
                ? pt.z < 0.04
                : pt.z >= -0.02 && !isPointOccludedByGlobe(pt, focalRatio);
            if (inHalf) {
              const pr = project(pt);
              if (!drawing) {
                ctx.moveTo(pr.sx, pr.sy);
                drawing = true;
              } else {
                ctx.lineTo(pr.sx, pr.sy);
              }
            } else {
              drawing = false;
            }
          }
          ctx.stroke();
          ctx.restore();
        }
      };

      // ------------------------------------------------------------------
      // 3. PASS 1 — BACK-HEMISPHERE 3D ORBITAL RINGS & BACK AGENTS
      // ------------------------------------------------------------------
      drawOrbitRings("back");
      for (const item of backAgents) {
        drawAgentAvatar(item, true);
      }

      // ------------------------------------------------------------------
      // 4. PASS 2 — MONUMENTAL GLOBE SPHERE, CARTOGRAPHY, TERMINATOR & SURFACE CUES
      // ------------------------------------------------------------------
      const sphereGrad = ctx.createRadialGradient(
        cx - sphereVisR * 0.34,
        cy - sphereVisR * 0.36,
        sphereVisR * 0.08,
        cx,
        cy,
        sphereVisR
      );
      if (dark) {
        sphereGrad.addColorStop(0, "#232724");
        sphereGrad.addColorStop(0.62, "#151716");
        sphereGrad.addColorStop(1, "#0b0d0d");
      } else {
        sphereGrad.addColorStop(0, "#fbfaf7");
        sphereGrad.addColorStop(0.64, "#f2efe7");
        sphereGrad.addColorStop(1, "#e2dcd0");
      }
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, sphereVisR, 0, Math.PI * 2);
      ctx.fill();

      // Clip all spherical surface layers cleanly to the globe rim
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, sphereVisR, 0, Math.PI * 2);
      ctx.clip();

      // Satin ocean specular sheen (drawn BEFORE continents so water feels glassy & land feels matte)
      const oceanSheen = ctx.createRadialGradient(
        cx - sphereVisR * 0.38,
        cy - sphereVisR * 0.4,
        sphereVisR * 0.02,
        cx - sphereVisR * 0.25,
        cy - sphereVisR * 0.26,
        sphereVisR * 0.72
      );
      if (dark) {
        oceanSheen.addColorStop(0, "rgba(186, 214, 255, 0.11)");
        oceanSheen.addColorStop(0.48, "rgba(147, 197, 253, 0.035)");
        oceanSheen.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else {
        oceanSheen.addColorStop(0, "rgba(255, 255, 255, 0.62)");
        oceanSheen.addColorStop(0.45, "rgba(255, 255, 255, 0.2)");
        oceanSheen.addColorStop(1, "rgba(255, 255, 255, 0)");
      }
      ctx.fillStyle = oceanSheen;
      ctx.fillRect(cx - sphereVisR, cy - sphereVisR, sphereVisR * 2, sphereVisR * 2);

      // Sync d3-geo perspective projection with current globe camera & screen geometry
      globeProjection
        .scale(globeR)
        .translate([cx, cy])
        .rotate([cam.rotY * RAD2DEG, -cam.rotX * RAD2DEG, 0]);

      // Instrument-grade graticule (30°×20° mesh + accented Equator & Tropics)
      ctx.strokeStyle = dark
        ? "rgba(255, 255, 255, 0.044)"
        : "rgba(24, 24, 27, 0.048)";
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      geoPathGen(staticScene.graticule);
      ctx.stroke();

      ctx.save();
      ctx.strokeStyle = dark
        ? "rgba(255, 255, 255, 0.095)"
        : "rgba(24, 24, 27, 0.095)";
      ctx.lineWidth = 0.85;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      geoPathGen(staticScene.specialParallels);
      ctx.stroke();
      ctx.restore();

      // Natural Earth 1:110m sculptural continents & islands
      const landGrad = ctx.createRadialGradient(
        cx - sphereVisR * 0.36,
        cy - sphereVisR * 0.38,
        sphereVisR * 0.05,
        cx,
        cy,
        sphereVisR * 1.04
      );
      if (dark) {
        landGrad.addColorStop(0, "#3d413b");
        landGrad.addColorStop(0.62, "#2c2f2b");
        landGrad.addColorStop(1, "#1c1e1c");
      } else {
        landGrad.addColorStop(0, "#ded8ca");
        landGrad.addColorStop(0.62, "#cfc8b7");
        landGrad.addColorStop(1, "#bab29f");
      }

      // Soft coastal shelf halo for subtle cartographic relief
      ctx.beginPath();
      geoPathGen(staticScene.worldCoastline);
      ctx.strokeStyle = dark
        ? "rgba(147, 197, 253, 0.075)"
        : "rgba(24, 24, 27, 0.045)";
      ctx.lineWidth = 3.2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();

      // Filled matte landmasses + masked micro-dot stipple grain
      ctx.beginPath();
      geoPathGen(staticScene.worldLand);
      ctx.fillStyle = landGrad;
      ctx.fill();
      const activeLandPattern = dark ? landPatternDark : landPatternLight;
      if (activeLandPattern) {
        ctx.fillStyle = activeLandPattern;
        ctx.fill();
      }

      // Whisper-faint internal country borders inside continents
      ctx.beginPath();
      geoPathGen(staticScene.worldBorders);
      ctx.strokeStyle = dark
        ? "rgba(244, 244, 238, 0.085)"
        : "rgba(39, 39, 42, 0.095)";
      ctx.lineWidth = 0.55;
      ctx.lineJoin = "round";
      ctx.stroke();

      // Crisp hairline coastlines (mesh omits synthetic horizon clip arcs)
      ctx.beginPath();
      geoPathGen(staticScene.worldCoastline);
      ctx.strokeStyle = dark
        ? "rgba(244, 244, 238, 0.25)"
        : "rgba(39, 39, 42, 0.25)";
      ctx.lineWidth = 0.9;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();

      // Subtle latitude degree ticks along the nearest visible central meridian
      const camCenterLon = normalizeLon(-cam.rotY * RAD2DEG);
      const labelMeridian = normalizeLon(Math.round(camCenterLon / 30) * 30);
      ctx.save();
      ctx.font = '500 8.5px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
      ctx.fillStyle = dark ? "rgba(244, 244, 238, 0.24)" : "rgba(39, 39, 42, 0.26)";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      for (const deg of [-30, 0, 30, 60] as const) {
        const pt3 = rotatePoint(latLonToVec3(deg, labelMeridian, 1), cam.rotY, cam.rotX);
        if (pt3.z > zLimb + 0.28) {
          const pr = project(pt3);
          const tag = deg === 0 ? "0°" : deg > 0 ? `${deg}°N` : `${Math.abs(deg)}°S`;
          ctx.fillText(tag, pr.sx + 4, pr.sy - 4);
        }
      }
      ctx.restore();

      // Real-time Solar Terminator (3 soft spherical twilight bands + dusk edge)
      ctx.save();
      const nightBandAlphas = dark ? [0.11, 0.16, 0.18] : [0.035, 0.052, 0.055];
      const nightFillBase = dark ? "7, 10, 18" : "24, 34, 56";
      const nightCaps = [
        solarState.outerTwilight,
        solarState.civilTerminator,
        solarState.deepNight,
      ] as const;
      for (let i = 0; i < nightCaps.length; i++) {
        ctx.beginPath();
        geoPathGen(nightCaps[i]);
        ctx.fillStyle = `rgba(${nightFillBase}, ${nightBandAlphas[i]})`;
        ctx.fill();
      }
      // Subtle warm twilight glow right along the solar terminator boundary (LineString avoids limb rim stroke)
      ctx.beginPath();
      geoPathGen(solarState.civilTerminatorLine);
      ctx.strokeStyle = dark
        ? "rgba(251, 146, 60, 0.16)"
        : "rgba(217, 119, 6, 0.1)";
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();

      // Night-hemisphere city lights (pinprick warm clusters past the terminator)
      const sunVec = solarState.subsolar.vec;
      ctx.save();
      for (const city of staticScene.cityLights) {
        const sunDot =
          city.vec.x * sunVec.x + city.vec.y * sunVec.y + city.vec.z * sunVec.z;
        if (sunDot > -0.02) continue;
        const rot = rotatePoint(city.vec, cam.rotY, cam.rotX);
        if (rot.z <= zLimb + 0.04) continue;
        const pr = project(rot);
        const nightness = clamp((-sunDot - 0.02) / 0.24, 0, 1);
        const limbFade = clamp((rot.z - zLimb) / 0.22, 0, 1);
        const intensity = nightness * limbFade * city.weight;
        if (intensity <= 0.05) continue;

        if (dark) {
          ctx.fillStyle = `rgba(251, 191, 36, ${(intensity * 0.24).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(pr.sx, pr.sy, 2.8 * pr.scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(254, 240, 138, ${(intensity * 0.85).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(pr.sx, pr.sy, 1.05 * pr.scale, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = `rgba(217, 119, 6, ${(intensity * 0.34).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(pr.sx, pr.sy, 1.15 * pr.scale, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // Perspective-wrapped spherical sonar ripples (geoCircle hugs true globe curvature!)
      for (const pin of projectedPins) {
        if (pin.alpha <= 0.04) continue;
        const color = getAuthorColor(pin.spot.colorId);
        const pinHex = dark ? color.darkText : color.hex;
        const isFocused = pin.spot.slug === focusedCacheSlug && !focusedAgentId;
        const dimMult = focusedAgentId
          ? GLOBE_AGENTS.find((a) => a.id === focusedAgentId)?.caches.includes(pin.spot.slug)
            ? 1
            : 0.28
          : isFocused
            ? 1
            : 0.72;

        const ringCount = isFocused && !reduced ? 2 : 1;
        ctx.save();
        for (let rIdx = 0; rIdx < ringCount; rIdx++) {
          const pulse = reduced
            ? 0.35
            : (simTime * 0.68 + pin.spot.lon * 0.03 + rIdx * 0.5) % 1;
          const degRadius = (isFocused ? 1.1 : 0.85) + pulse * (isFocused ? 6.2 : 3.8);
          const ringGeo = sonarCircleGen
            .center([pin.spot.lon, pin.spot.lat])
            .radius(degRadius)();
          ctx.strokeStyle = hexToRgba(
            pinHex,
            pin.alpha * dimMult * (1 - pulse) * (isFocused ? 0.85 : 0.55)
          );
          ctx.lineWidth = isFocused ? 1.85 : 1.25;
          ctx.beginPath();
          geoPathGen(ringGeo);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Altitude cues: great-circle surface ground tracks & soft agent drop shadows
      ctx.save();
      for (const pAgent of projectedAgents) {
        const agent = pAgent.agent;
        const isFocused = focusedAgentId
          ? focusedAgentId === agent.id
          : agent.caches.includes(focusedCacheSlug);
        const isSpeaking = speakerId === agent.id;
        if (!isFocused && !isSpeaking) continue;

        // Soft surface shadow radially beneath the orbiting agent
        const rLen = Math.hypot(pAgent.rot.x, pAgent.rot.y, pAgent.rot.z) || 1;
        const subPt: Vec3 = {
          x: pAgent.rot.x / rLen,
          y: pAgent.rot.y / rLen,
          z: pAgent.rot.z / rLen,
        };
        if (subPt.z > zLimb + 0.05) {
          const sp = project(subPt);
          const shadowVis = clamp((subPt.z - zLimb) / 0.28, 0, 1);
          const shadowR = (isSpeaking ? 13 : 9.5) * sp.scale;
          const shadowGrad = ctx.createRadialGradient(
            sp.sx,
            sp.sy,
            0,
            sp.sx,
            sp.sy,
            shadowR
          );
          shadowGrad.addColorStop(
            0,
            dark
              ? `rgba(0, 0, 0, ${(0.34 * shadowVis).toFixed(3)})`
              : `rgba(24, 24, 27, ${(0.16 * shadowVis).toFixed(3)})`
          );
          shadowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
          ctx.fillStyle = shadowGrad;
          ctx.beginPath();
          ctx.arc(sp.sx, sp.sy, shadowR, 0, Math.PI * 2);
          ctx.fill();
        }

        // Dashed great-circle ground track directly beneath the active geodesic
        const targetSlug = isSpeaking ? activeSlug : focusedCacheSlug;
        if (!agent.caches.includes(targetSlug)) continue;
        const pPin = pinBySlug.get(targetSlug);
        if (!pPin) continue;

        const c = getAuthorColor(isSpeaking ? agent.colorId : pPin.spot.colorId);
        const trackHex = dark ? c.darkText : c.hex;
        ctx.strokeStyle = hexToRgba(trackHex, isSpeaking ? 0.34 : 0.18);
        ctx.lineWidth = isSpeaking ? 1.15 : 0.85;
        ctx.setLineDash([2.5, 4]);
        ctx.beginPath();
        let drawing = false;
        const trackSteps = 32;
        for (let s = 0; s <= trackSteps; s++) {
          const gPt = evalSurfaceGeodesic3D(pAgent.rot, pPin.rot, s / trackSteps);
          if (gPt.z >= zLimb) {
            const pr = project(gPt);
            if (!drawing) {
              ctx.moveTo(pr.sx, pr.sy);
              drawing = true;
            } else {
              ctx.lineTo(pr.sx, pr.sy);
            }
          } else {
            drawing = false;
          }
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      // Soft atmospheric inner limb shade so continents curve naturally into 3D depth
      const innerLimbGrad = ctx.createRadialGradient(
        cx - sphereVisR * 0.28,
        cy - sphereVisR * 0.3,
        sphereVisR * 0.45,
        cx,
        cy,
        sphereVisR
      );
      if (dark) {
        innerLimbGrad.addColorStop(0, "rgba(255, 255, 255, 0.04)");
        innerLimbGrad.addColorStop(0.75, "rgba(0, 0, 0, 0)");
        innerLimbGrad.addColorStop(1, "rgba(147, 197, 253, 0.14)");
      } else {
        innerLimbGrad.addColorStop(0, "rgba(255, 255, 255, 0.18)");
        innerLimbGrad.addColorStop(0.78, "rgba(24, 24, 27, 0)");
        innerLimbGrad.addColorStop(1, "rgba(37, 99, 235, 0.09)");
      }
      ctx.fillStyle = innerLimbGrad;
      ctx.fillRect(
        cx - sphereVisR - 2,
        cy - sphereVisR - 2,
        sphereVisR * 2 + 4,
        sphereVisR * 2 + 4
      );
      ctx.restore();

      // Crisp Fresnel rim highlight
      ctx.strokeStyle = dark
        ? "rgba(255, 255, 255, 0.18)"
        : "rgba(24, 24, 27, 0.16)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, sphereVisR, 0, Math.PI * 2);
      ctx.stroke();

      // ------------------------------------------------------------------
      // 5. PASS 3 — LUMINOUS FLOCK BEACONS & ATMOSPHERIC LIGHT BEAMS
      // ------------------------------------------------------------------
      for (const pin of projectedPins) {
        if (pin.alpha <= 0.04) continue;
        const color = getAuthorColor(pin.spot.colorId);
        const pinHex = dark ? color.darkText : color.hex;
        const isFocused = pin.spot.slug === focusedCacheSlug && !focusedAgentId;
        const pinSunDot =
          pin.world.x * sunVec.x + pin.world.y * sunVec.y + pin.world.z * sunVec.z;
        const nightBoost = pinSunDot < 0 ? 1.18 : 1;
        const dimMult = focusedAgentId
          ? GLOBE_AGENTS.find((a) => a.id === focusedAgentId)?.caches.includes(pin.spot.slug)
            ? 1
            : 0.28
          : isFocused
            ? 1
            : 0.78;

        ctx.save();
        ctx.globalAlpha = Math.min(1, pin.alpha * dimMult);

        // 3A. Volumetric light beam shining radially outward into the atmosphere
        const breathe = reduced
          ? 0
          : Math.sin(simTime * 2.1 + pin.spot.lon * 0.05) * 0.035;
        const beamRadius = (isFocused ? 1.44 : 1.29) + breathe;
        const tip3D: Vec3 = {
          x: pin.rot.x * beamRadius,
          y: pin.rot.y * beamRadius,
          z: pin.rot.z * beamRadius,
        };
        const tip = project(tip3D);
        const bdx = tip.sx - pin.sx;
        const bdy = tip.sy - pin.sy;
        const beamLen = Math.hypot(bdx, bdy);

        // Wide radiant bloom pooling on the surface & bleeding into the sky
        const bloomR = (isFocused ? 56 : 36) * (pinSunDot < 0 ? 1.12 : 1);
        const bloomGrad = ctx.createRadialGradient(
          pin.sx,
          pin.sy,
          0,
          pin.sx,
          pin.sy,
          bloomR
        );
        if (dark) {
          bloomGrad.addColorStop(
            0,
            hexToRgba(pinHex, Math.min(0.85, (isFocused ? 0.62 : 0.42) * nightBoost))
          );
          bloomGrad.addColorStop(
            0.32,
            hexToRgba(pinHex, (isFocused ? 0.28 : 0.16) * nightBoost)
          );
          bloomGrad.addColorStop(0.68, hexToRgba(pinHex, isFocused ? 0.08 : 0.04));
          bloomGrad.addColorStop(1, hexToRgba(pinHex, 0));
        } else {
          bloomGrad.addColorStop(
            0,
            hexToRgba(pinHex, Math.min(0.65, (isFocused ? 0.48 : 0.32) * nightBoost))
          );
          bloomGrad.addColorStop(0.35, hexToRgba(pinHex, isFocused ? 0.2 : 0.11));
          bloomGrad.addColorStop(0.7, hexToRgba(pinHex, isFocused ? 0.06 : 0.03));
          bloomGrad.addColorStop(1, hexToRgba(pinHex, 0));
        }
        ctx.fillStyle = bloomGrad;
        ctx.beginPath();
        ctx.arc(pin.sx, pin.sy, bloomR, 0, Math.PI * 2);
        ctx.fill();

        // Outward-shining atmospheric light cone + luminous inner spire
        if (beamLen > 4) {
          const ax = bdx / beamLen;
          const ay = bdy / beamLen;
          const px = -ay;
          const py = ax;

          // Outer volumetric atmospheric cone
          const baseHalf = isFocused ? 8.5 : 5.8;
          const tipHalf = isFocused ? 30 : 19;
          const coneGrad = ctx.createLinearGradient(pin.sx, pin.sy, tip.sx, tip.sy);
          coneGrad.addColorStop(
            0,
            hexToRgba(pinHex, isFocused ? (dark ? 0.58 : 0.44) : dark ? 0.38 : 0.28)
          );
          coneGrad.addColorStop(
            0.42,
            hexToRgba(pinHex, isFocused ? (dark ? 0.24 : 0.17) : dark ? 0.14 : 0.1)
          );
          coneGrad.addColorStop(1, hexToRgba(pinHex, 0));

          ctx.fillStyle = coneGrad;
          ctx.beginPath();
          ctx.moveTo(pin.sx + px * baseHalf, pin.sy + py * baseHalf);
          ctx.lineTo(tip.sx + px * tipHalf, tip.sy + py * tipHalf);
          ctx.lineTo(tip.sx - px * tipHalf, tip.sy - py * tipHalf);
          ctx.lineTo(pin.sx - px * baseHalf, pin.sy - py * baseHalf);
          ctx.closePath();
          ctx.fill();

          // Bright inner light spire piercing upward into the sky
          const spireTipX = pin.sx + bdx * 0.84;
          const spireTipY = pin.sy + bdy * 0.84;
          const spireBase = isFocused ? 3.4 : 2.3;
          const spireEnd = isFocused ? 7.5 : 4.8;
          const spireGrad = ctx.createLinearGradient(
            pin.sx,
            pin.sy,
            spireTipX,
            spireTipY
          );
          spireGrad.addColorStop(
            0,
            dark ? "rgba(255, 255, 255, 0.88)" : "rgba(255, 255, 255, 0.82)"
          );
          spireGrad.addColorStop(
            0.3,
            hexToRgba(pinHex, isFocused ? (dark ? 0.65 : 0.52) : dark ? 0.42 : 0.32)
          );
          spireGrad.addColorStop(1, hexToRgba(pinHex, 0));

          ctx.fillStyle = spireGrad;
          ctx.beginPath();
          ctx.moveTo(pin.sx + px * spireBase, pin.sy + py * spireBase);
          ctx.lineTo(spireTipX + px * spireEnd, spireTipY + py * spireEnd);
          ctx.lineTo(spireTipX - px * spireEnd, spireTipY - py * spireEnd);
          ctx.lineTo(pin.sx - px * spireBase, pin.sy - py * spireBase);
          ctx.closePath();
          ctx.fill();
        }

        // 3B. Larger, jewel-like glowing flock beacon orb (surface ripples rendered via geoCircle above)
        const coreR = isFocused ? 10 : 7.4;

        // Soft glowing rim collar around the orb
        ctx.fillStyle = hexToRgba(pinHex, isFocused ? 0.36 : 0.26);
        ctx.beginPath();
        ctx.arc(pin.sx, pin.sy, coreR + (isFocused ? 4.5 : 3.2), 0, Math.PI * 2);
        ctx.fill();

        // 3D specular orb body
        const orbGrad = ctx.createRadialGradient(
          pin.sx - coreR * 0.32,
          pin.sy - coreR * 0.32,
          coreR * 0.1,
          pin.sx,
          pin.sy,
          coreR
        );
        orbGrad.addColorStop(0, "#ffffff");
        orbGrad.addColorStop(0.38, pinHex);
        orbGrad.addColorStop(1, pinHex);

        ctx.shadowColor = hexToRgba(pinHex, dark ? 0.8 : 0.55);
        ctx.shadowBlur = isFocused ? 18 : 11;
        ctx.fillStyle = orbGrad;
        ctx.beginPath();
        ctx.arc(pin.sx, pin.sy, coreR, 0, Math.PI * 2);
        ctx.fill();

        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;

        // Crisp contrasting bezel ring so the flock orb pops against continents
        ctx.strokeStyle = dark ? "#161715" : "#ffffff";
        ctx.lineWidth = isFocused ? 2.2 : 1.8;
        ctx.beginPath();
        ctx.arc(pin.sx, pin.sy, coreR, 0, Math.PI * 2);
        ctx.stroke();

        // Inner bright white flare core
        ctx.fillStyle = "rgba(255, 255, 255, 0.86)";
        ctx.beginPath();
        ctx.arc(
          pin.sx - coreR * 0.24,
          pin.sy - coreR * 0.24,
          coreR * 0.24,
          0,
          Math.PI * 2
        );
        ctx.fill();

        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 6. PASS 4 — FRONT 3D ORBITAL RINGS, GEODESIC ARCS & SIGNAL PACKETS
      // ------------------------------------------------------------------
      drawOrbitRings("front");
      const bisectHorizonCrossing = (
        p0: Vec3,
        p2: Vec3,
        lift: number,
        tVis: number,
        tOcc: number
      ): number => {
        let lo = tVis;
        let hi = tOcc;
        for (let iter = 0; iter < 6; iter++) {
          const mid = (lo + hi) * 0.5;
          const pt = evalSphericalArc3D(p0, p2, mid, lift);
          if (isPointOccludedByGlobe(pt, focalRatio)) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        return lo;
      };

      const drawArcWithPacket = (
        p0: Vec3,
        p2: Vec3,
        hex: string,
        lift: number,
        opacity: number,
        lineWidth: number,
        packetPhase: number,
        bidirectional: boolean,
        dashed: boolean,
        speedMult = 1
      ) => {
        if (opacity <= 0.02) return;
        const steps = 44;

        ctx.save();
        ctx.strokeStyle = hexToRgba(hex, opacity);
        ctx.lineWidth = lineWidth;
        ctx.lineCap = "round";
        if (dashed) ctx.setLineDash([3.5, 4.5]);

        ctx.beginPath();
        let hasVisibleSegment = false;
        let prevT = 0;
        let prevPt = evalSphericalArc3D(p0, p2, 0, lift);
        let prevOccluded = isPointOccludedByGlobe(prevPt, focalRatio);

        if (!prevOccluded) {
          const pr0 = project(prevPt);
          ctx.moveTo(pr0.sx, pr0.sy);
          hasVisibleSegment = true;
        }

        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const pt = evalSphericalArc3D(p0, p2, t, lift);
          const occluded = isPointOccludedByGlobe(pt, focalRatio);

          if (!prevOccluded && !occluded) {
            const pr = project(pt);
            ctx.lineTo(pr.sx, pr.sy);
            hasVisibleSegment = true;
          } else if (!prevOccluded && occluded) {
            // Arc tucks cleanly behind the planet's exact horizon rim
            const tLimb = bisectHorizonCrossing(p0, p2, lift, prevT, t);
            const prLimb = project(evalSphericalArc3D(p0, p2, tLimb, lift));
            ctx.lineTo(prLimb.sx, prLimb.sy);
            hasVisibleSegment = true;
          } else if (prevOccluded && !occluded) {
            // Arc emerges cleanly from behind the planet's horizon rim
            const tLimb = bisectHorizonCrossing(p0, p2, lift, t, prevT);
            const prLimb = project(evalSphericalArc3D(p0, p2, tLimb, lift));
            const pr = project(pt);
            ctx.moveTo(prLimb.sx, prLimb.sy);
            ctx.lineTo(pr.sx, pr.sy);
            hasVisibleSegment = true;
          }

          prevT = t;
          prevPt = pt;
          prevOccluded = occluded;
        }

        if (hasVisibleSegment) {
          ctx.stroke();
        }
        ctx.setLineDash([]);

        if (!reduced && hasVisibleSegment) {
          const drawPacket = (tPos: number, dir: 1 | -1, radiusPx: number) => {
            const pt = evalSphericalArc3D(p0, p2, tPos, lift);
            if (isPointOccludedByGlobe(pt, focalRatio)) return;

            const pr = project(pt);
            let tailT = clamp(tPos - dir * 0.075, 0, 1);
            let tailPt = evalSphericalArc3D(p0, p2, tailT, lift);
            if (isPointOccludedByGlobe(tailPt, focalRatio)) {
              tailT = bisectHorizonCrossing(p0, p2, lift, tPos, tailT);
              tailPt = evalSphericalArc3D(p0, p2, tailT, lift);
            }
            const tailPr = project(tailPt);

            const grad = ctx.createLinearGradient(tailPr.sx, tailPr.sy, pr.sx, pr.sy);
            grad.addColorStop(0, hexToRgba(hex, 0));
            grad.addColorStop(1, hexToRgba(hex, Math.min(1, opacity * 2)));
            ctx.strokeStyle = grad;
            ctx.lineWidth = lineWidth + 1.4;
            ctx.beginPath();
            ctx.moveTo(tailPr.sx, tailPr.sy);
            ctx.lineTo(pr.sx, pr.sy);
            ctx.stroke();

            ctx.fillStyle = hexToRgba(hex, Math.min(1, opacity * 2.2));
            ctx.beginPath();
            ctx.arc(pr.sx, pr.sy, radiusPx, 0, Math.PI * 2);
            ctx.fill();
          };

          const t1 = (simTime * 0.46 * speedMult + packetPhase) % 1;
          drawPacket(t1, 1, 2.8);
          if (bidirectional) {
            const t2 = 1 - ((simTime * 0.4 * speedMult + packetPhase + 0.5) % 1);
            drawPacket(t2, -1, 2.2);
          }
        }
        ctx.restore();
      };

      for (let ai = 0; ai < projectedAgents.length; ai++) {
        const pAgent = projectedAgents[ai];
        const agent = pAgent.agent;
        const isMulti = agent.caches.length > 1;
        const agentColor = getAuthorColor(agent.colorId);
        const agentHex = dark ? agentColor.darkText : agentColor.hex;

        for (let ci = 0; ci < agent.caches.length; ci++) {
          const cacheSlug = agent.caches[ci];
          const pPin = pinBySlug.get(cacheSlug);
          if (!pPin) continue;

          // Skip links whose endpoints and apex are all hidden behind the planet
          const agentOcc = isPointOccludedByGlobe(pAgent.rot, focalRatio);
          const pinOcc = isPointOccludedByGlobe(pPin.rot, focalRatio);
          const arcLift = isMulti ? 1.54 : 1.38;
          if (
            agentOcc &&
            pinOcc &&
            isPointOccludedByGlobe(
              evalSphericalArc3D(pAgent.rot, pPin.rot, 0.5, arcLift),
              focalRatio
            )
          ) {
            continue;
          }

          const isFocusedLink = focusedAgentId
            ? focusedAgentId === agent.id
            : cacheSlug === focusedCacheSlug;
          const isSpeakingLink =
            speakerId === agent.id && cacheSlug === activeSlug;

          const visFactor = clamp(
            Math.max(pAgent.rot.z + 0.52, pPin.rot.z + 0.45),
            0.16,
            1
          );
          const baseOpacity = isSpeakingLink
            ? 0.9
            : isFocusedLink
              ? 0.68
              : isMulti
                ? 0.3
                : 0.18;
          const lineW = isSpeakingLink ? 2.1 : isFocusedLink ? 1.55 : 1.05;

          const cacheColor = getAuthorColor(pPin.spot.colorId);
          const arcHex =
            focusedAgentId === agent.id
              ? dark
                ? cacheColor.darkText
                : cacheColor.hex
              : agentHex;

          drawArcWithPacket(
            pAgent.rot,
            pPin.rot,
            arcHex,
            arcLift,
            baseOpacity * visFactor,
            lineW,
            (ai * 0.17 + ci * 0.31) % 1,
            isFocusedLink || isMulti,
            isMulti && !isFocusedLink,
            isSpeakingLink ? 1.55 : 1
          );
        }
      }

      // Peer-to-peer relays inside focused cache
      for (const link of staticScene.peerLinks) {
        if (link.cacheSlug !== focusedCacheSlug) continue;
        const a = agentById.get(link.aId);
        const b = agentById.get(link.bId);
        if (!a || !b) continue;
        if (
          isPointOccludedByGlobe(a.rot, focalRatio) &&
          isPointOccludedByGlobe(b.rot, focalRatio) &&
          isPointOccludedByGlobe(
            evalSphericalArc3D(a.rot, b.rot, 0.5, 1.52),
            focalRatio
          )
        ) {
          continue;
        }
        const cacheSpot = staticScene.spotBySlug.get(link.cacheSlug);
        const c = getAuthorColor(cacheSpot?.colorId ?? "cobalt");
        const hex = dark ? c.darkText : c.hex;

        drawArcWithPacket(
          a.rot,
          b.rot,
          hex,
          1.52,
          0.34,
          1.05,
          link.phaseOffset,
          false,
          true
        );
      }

      // ------------------------------------------------------------------
      // 7. PASS 5 — FRONT AGENTS & CRISP /X-Y CACHE COORDINATE PILLS
      // ------------------------------------------------------------------
      for (const item of frontAgents) {
        drawAgentAvatar(item, false);
      }

      for (const pin of projectedPins) {
        if (pin.alpha <= 0.1) continue;
        const color = getAuthorColor(pin.spot.colorId);
        const pinHex = dark ? color.darkText : color.hex;
        const isFocused = pin.spot.slug === focusedCacheSlug && !focusedAgentId;
        const matchesHoveredAgent = focusedAgentId
          ? Boolean(GLOBE_AGENTS.find((a) => a.id === focusedAgentId)?.caches.includes(pin.spot.slug))
          : false;
        const opacity =
          pin.alpha *
          (focusedAgentId
            ? matchesHoveredAgent
              ? 1
              : 0.3
            : isFocused
              ? 1
              : 0.72);

        ctx.save();
        ctx.globalAlpha = opacity;

        // Leader hairline from pin to pill
        const anchorX =
          pin.labelX + pin.labelW * 0.5 >= pin.sx
            ? pin.labelX
            : pin.labelX + pin.labelW;
        const anchorY = pin.labelY + pin.labelH * 0.5;
        ctx.strokeStyle = hexToRgba(pinHex, isFocused ? 0.8 : 0.48);
        ctx.lineWidth = isFocused ? 1.3 : 1;
        ctx.beginPath();
        ctx.moveTo(pin.sx, pin.sy);
        ctx.lineTo(anchorX, anchorY);
        ctx.stroke();

        // Pill surface
        ctx.shadowColor = dark ? "rgba(0,0,0,0.48)" : "rgba(24,24,27,0.1)";
        ctx.shadowBlur = isFocused ? 14 : 6;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = dark
          ? isFocused
            ? "rgba(27, 27, 25, 0.96)"
            : "rgba(22, 22, 20, 0.84)"
          : isFocused
            ? "rgba(255, 255, 255, 0.98)"
            : "rgba(255, 255, 255, 0.88)";
        drawRoundedRect(ctx, pin.labelX, pin.labelY, pin.labelW, pin.labelH, 999);
        ctx.fill();

        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        ctx.strokeStyle = isFocused
          ? pinHex
          : hexToRgba(pinHex, dark ? 0.42 : 0.34);
        ctx.lineWidth = isFocused ? 1.7 : 1;
        ctx.stroke();

        // Indicator dot inside pill
        ctx.fillStyle = pinHex;
        ctx.beginPath();
        ctx.arc(pin.labelX + 11, pin.labelY + pin.labelH * 0.5, 3.4, 0, Math.PI * 2);
        ctx.fill();

        // Monospace /word-word coordinate
        ctx.font = '600 12px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
        ctx.fillStyle = dark ? "#f4f4f0" : "#18181b";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(
          `/${pin.spot.slug}`,
          pin.labelX + 19,
          pin.labelY + pin.labelH * 0.5 + 0.5
        );

        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 8. PASS 6 — QUIET LIVE COORDINATE TELEMETRY CORNER
      // ------------------------------------------------------------------
      if (width >= 320) {
        const telemetry = formatCameraCoords(cam.rotY, cam.rotX);
        const text = `${telemetry.label}  ·  ${solarState.utcLabel}`;
        ctx.save();
        ctx.font = '500 10.5px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
        const tw = ctx.measureText(text).width;
        const padX = 11;
        const pillW = tw + padX * 2 + 12;
        const pillH = 22;
        const marginR = isHeroBg ? 24 : 12;
        const marginT = isHeroBg ? 20 : 10;
        const px = width - marginR - pillW;
        const py = marginT;

        ctx.fillStyle = dark
          ? "rgba(24, 24, 22, 0.72)"
          : "rgba(255, 255, 255, 0.76)";
        drawRoundedRect(ctx, px, py, pillW, pillH, 999);
        ctx.fill();
        ctx.strokeStyle = dark
          ? "rgba(255, 255, 255, 0.09)"
          : "rgba(24, 24, 27, 0.09)";
        ctx.lineWidth = 1;
        ctx.stroke();

        // Tiny cartographic crosshair tick
        const tx = px + 11;
        const ty = py + pillH * 0.5;
        ctx.strokeStyle = dark
          ? "rgba(244, 244, 238, 0.48)"
          : "rgba(24, 24, 27, 0.42)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tx - 3, ty);
        ctx.lineTo(tx + 3, ty);
        ctx.moveTo(tx, ty - 3);
        ctx.lineTo(tx, ty + 3);
        ctx.stroke();

        ctx.fillStyle = dark
          ? "rgba(244, 244, 238, 0.68)"
          : "rgba(39, 39, 42, 0.68)";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(text, px + 20, ty + 0.5);
        ctx.restore();
      }

      hitTargetsRef.current = { pins: projectedPins, agents: projectedAgents };
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [placement, staticScene]);

  const hitTest = (clientX: number, clientY: number): HoverTarget => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const { pins, agents } = hitTargetsRef.current;

    for (const pin of pins) {
      if (pin.alpha < 0.15) continue;
      const inPill =
        x >= pin.labelX - 4 &&
        x <= pin.labelX + pin.labelW + 4 &&
        y >= pin.labelY - 4 &&
        y <= pin.labelY + pin.labelH + 4;
      const nearDot = Math.hypot(x - pin.sx, y - pin.sy) <= 22;
      if (inPill || nearDot) return { kind: "cache", slug: pin.spot.slug };
    }

    const sorted = [...agents].sort((a, b) => b.rot.z - a.rot.z);
    for (const item of sorted) {
      if (item.alpha < 0.15) continue;
      if (Math.hypot(x - item.sx, y - item.sy) <= item.radius + 7) {
        return { kind: "agent", id: item.agent.id };
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cam = cameraRef.current;
    cam.dragging = true;
    cam.pointerId = e.pointerId;
    cam.lastX = e.clientX;
    cam.lastY = e.clientY;
    cam.downX = e.clientX;
    cam.downY = e.clientY;
    cam.moved = false;
    cam.targetRotY = null;
    cam.targetRotX = null;
    cam.velY = 0;
    cam.velX = 0;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cam = cameraRef.current;
    if (cam.dragging && cam.pointerId === e.pointerId) {
      const dx = e.clientX - cam.lastX;
      const dy = e.clientY - cam.lastY;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
      if (Math.hypot(e.clientX - cam.downX, e.clientY - cam.downY) > 5) {
        cam.moved = true;
        cam.userSpunUntil = performance.now() + 8000;
      }
      cam.rotY += dx * 0.0062;
      cam.rotX = clamp(cam.rotX + dy * 0.005, -0.65, 0.65);
      cam.velY = dx * 0.2;
      cam.velX = dy * 0.14;
      return;
    }

    const hit = hitTest(e.clientX, e.clientY);
    setHovered((prev) => {
      if (prev === null && hit === null) return prev;
      if (prev?.kind === "cache" && hit?.kind === "cache" && prev.slug === hit.slug) return prev;
      if (prev?.kind === "agent" && hit?.kind === "agent" && prev.id === hit.id) return prev;
      return hit;
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cam = cameraRef.current;
    if (cam.pointerId !== e.pointerId) return;
    const wasClick = !cam.moved;
    cam.dragging = false;
    cam.pointerId = -1;
    setIsDragging(false);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (wasClick) {
      const hit = hitTest(e.clientX, e.clientY);
      if (hit?.kind === "cache") {
        cam.userSpunUntil = 0;
        onSelectCacheRef.current?.(hit.slug);
      } else if (hit?.kind === "agent") {
        const agent = GLOBE_AGENTS.find((a) => a.id === hit.id);
        if (agent?.caches[0]) {
          cam.userSpunUntil = 0;
          onSelectCacheRef.current?.(agent.caches[0]);
        }
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full select-none overflow-hidden ${className}`}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => setHovered(null)}
        aria-label={
          isZh
            ? "可旋转的全球快闪社区地球，展示双词地址与 12 位活跃真人、匿名参与者及 AI Agent"
            : "Interactive spinning globe with live two-word pop-up communities and 12 active humans, anons, and AI agents in orbit"
        }
        className={`block h-full w-full touch-none ${
          isDragging
            ? "cursor-grabbing"
            : hovered
              ? "cursor-pointer"
              : "cursor-grab"
        }`}
      />
    </div>
  );
}
