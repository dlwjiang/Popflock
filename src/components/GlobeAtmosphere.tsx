"use client";

import React, { memo, useEffect, useRef, useState } from "react";
import { geoCircle, geoGraticule, geoPath, type GeoContext } from "d3-geo";
import type { LineString, MultiLineString } from "geojson";
import { getAvatarById } from "@/lib/avatars";
import { getAuthorColor } from "@/lib/colors";
import {
  computeAgentOrbitVec3,
  computeSubsolarLatLon,
  createPerspectiveGlobeProjection,
  evalPreparedArc3D,
  evalPreparedGeodesic3D,
  formatCameraCoords,
  getWorldCoastlineMesh,
  getWorldCountryBordersMesh,
  getWorldLandFeature,
  GLOBE_AGENTS,
  GLOBE_CACHE_SPOTS,
  isPointOccludedByGlobe,
  isPointOccludedByGlobeXYZ,
  latLonToVec3,
  normalizeLon,
  prepareSphericalArc,
  rotatePointTrig,
  sampleAgentOrbitRing3D,
  WORLD_CITY_LIGHTS,
  type GlobeAgentSpec,
  type GlobeCacheSpot,
  type PreparedSphericalArc,
  type Vec3,
} from "@/lib/globe-data";
import {
  createWebGLGlobeSphereRenderer,
  MAX_WEBGL_PINS,
  type WebGLGlobeSphereRenderer,
  type WebGLPinSurfaceUniform,
} from "@/lib/globe-webgl";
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

const HEX_RGB_CACHE = new Map<string, string>();
const HEX_RGB01_CACHE = new Map<string, readonly [number, number, number]>();

function hexToRgba(hex: string, alpha: number): string {
  let rgb = HEX_RGB_CACHE.get(hex);
  if (!rgb) {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    rgb = `${r}, ${g}, ${b}`;
    HEX_RGB_CACHE.set(hex, rgb);
  }
  return `rgba(${rgb}, ${alpha})`;
}

function hexToRgb01(hex: string): readonly [number, number, number] {
  let cached = HEX_RGB01_CACHE.get(hex);
  if (!cached) {
    const clean = hex.replace("#", "");
    cached = [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
    ];
    HEX_RGB01_CACHE.set(hex, cached);
  }
  return cached;
}

interface StaticGlobeScene {
  worldLand: ReturnType<typeof getWorldLandFeature>;
  worldCoastline: ReturnType<typeof getWorldCoastlineMesh>;
  worldBorders: ReturnType<typeof getWorldCountryBordersMesh>;
  graticule: ReturnType<ReturnType<typeof geoGraticule>>;
  specialParallels: MultiLineString;
  pinVectors: Map<string, Vec3>;
  spotBySlug: Map<string, GlobeCacheSpot>;
  orbitRings: Map<string, Vec3[]>;
  cityLights: Array<(typeof WORLD_CITY_LIGHTS)[number] & { vec: Vec3 }>;
  peerLinks: Array<{
    aId: string;
    bId: string;
    cacheSlug: string;
    phaseOffset: number;
  }>;
}

let cachedStaticScene: StaticGlobeScene | null = null;

function getStaticGlobeScene(): StaticGlobeScene {
  if (cachedStaticScene) return cachedStaticScene;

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

  const peerLinks: StaticGlobeScene["peerLinks"] = [];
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

  cachedStaticScene = {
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
  return cachedStaticScene;
}

const SHARED_AVATAR_IMAGES = new Map<string, HTMLImageElement>();
const SHARED_CIRCULAR_AVATARS = new Map<string, HTMLCanvasElement>();
const SHARED_BLOOM_SPRITES = new Map<string, HTMLCanvasElement>();
const SHARED_ORB_SPRITES = new Map<string, HTMLCanvasElement>();
const SHARED_BEAM_SPRITES = new Map<string, HTMLCanvasElement>();
let SHARED_GLINT_SPRITE: HTMLCanvasElement | null = null;
const SHARED_SHADOW_SPRITES = new Map<boolean, HTMLCanvasElement>();

function getCircularAvatarSprite(avatarId: string): HTMLCanvasElement | null {
  const cached = SHARED_CIRCULAR_AVATARS.get(avatarId);
  if (cached) return cached;
  if (typeof document === "undefined") return null;
  const img = SHARED_AVATAR_IMAGES.get(avatarId);
  if (!img || !img.complete || img.naturalWidth <= 0) return null;

  const size = 96;
  const half = size / 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const sctx = canvas.getContext("2d");
  if (!sctx) return null;
  sctx.beginPath();
  sctx.arc(half, half, half, 0, Math.PI * 2);
  sctx.clip();
  sctx.drawImage(img, 0, 0, size, size);
  SHARED_CIRCULAR_AVATARS.set(avatarId, canvas);
  return canvas;
}

function getOrbSprite(hex: string): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const cached = SHARED_ORB_SPRITES.get(hex);
  if (cached) return cached;
  const size = 48;
  const half = size / 2;
  const r = half - 1;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const sctx = canvas.getContext("2d");
  if (!sctx) return null;
  const grad = sctx.createRadialGradient(
    half - r * 0.26,
    half - r * 0.26,
    r * 0.06,
    half,
    half,
    r
  );
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.32, "rgba(255, 255, 255, 0.72)");
  grad.addColorStop(0.52, hex);
  grad.addColorStop(1, hex);
  sctx.fillStyle = grad;
  sctx.beginPath();
  sctx.arc(half, half, r, 0, Math.PI * 2);
  sctx.fill();
  SHARED_ORB_SPRITES.set(hex, canvas);
  return canvas;
}

function getGlintSprite(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (SHARED_GLINT_SPRITE) return SHARED_GLINT_SPRITE;
  const w = 128;
  const h = 96;
  const cx = w / 2;
  const cy = h / 2;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const sctx = canvas.getContext("2d");
  if (!sctx) return null;
  sctx.lineCap = "round";

  const hGrad = sctx.createLinearGradient(4, cy, w - 4, cy);
  hGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
  hGrad.addColorStop(0.5, "rgba(255, 255, 255, 1)");
  hGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  sctx.strokeStyle = hGrad;
  sctx.lineWidth = 2.6;
  sctx.beginPath();
  sctx.moveTo(4, cy);
  sctx.lineTo(w - 4, cy);
  sctx.stroke();

  const vGrad = sctx.createLinearGradient(cx, 6, cx, h - 6);
  vGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
  vGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.88)");
  vGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  sctx.strokeStyle = vGrad;
  sctx.lineWidth = 2.4;
  sctx.beginPath();
  sctx.moveTo(cx, 6);
  sctx.lineTo(cx, h - 6);
  sctx.stroke();

  SHARED_GLINT_SPRITE = canvas;
  return canvas;
}

/**
 * Pre-baked coaxial 3-layer Gaussian light filament oriented along +X
 * from origin `(padX, h/2)` to `(w - padX, h/2)`, replacing 3 per-frame linear gradients.
 */
function getBeamSprite(hex: string, dark: boolean): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const key = `${hex}:${dark ? 1 : 0}`;
  const cached = SHARED_BEAM_SPRITES.get(key);
  if (cached) return cached;
  const w = 160;
  const h = 44;
  const padX = 12;
  const x0 = padX;
  const x1 = w - padX;
  const cy = h / 2;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const sctx = canvas.getContext("2d");
  if (!sctx) return null;
  sctx.lineCap = "round";

  // Layer 1: Wide atmospheric scatter veil
  const veilGrad = sctx.createLinearGradient(x0, cy, x1, cy);
  veilGrad.addColorStop(0, hexToRgba(hex, dark ? 0.24 : 0.16));
  veilGrad.addColorStop(0.45, hexToRgba(hex, dark ? 0.1 : 0.065));
  veilGrad.addColorStop(1, hexToRgba(hex, 0));
  sctx.strokeStyle = veilGrad;
  sctx.lineWidth = 18;
  sctx.beginPath();
  sctx.moveTo(x0, cy);
  sctx.lineTo(x1, cy);
  sctx.stroke();

  // Layer 2: Mid chromatic beam
  const midX1 = x0 + (x1 - x0) * 0.92;
  const midGrad = sctx.createLinearGradient(x0, cy, midX1, cy);
  midGrad.addColorStop(0, hexToRgba(hex, dark ? 0.56 : 0.42));
  midGrad.addColorStop(0.38, hexToRgba(hex, dark ? 0.25 : 0.17));
  midGrad.addColorStop(1, hexToRgba(hex, 0));
  sctx.strokeStyle = midGrad;
  sctx.lineWidth = 6.5;
  sctx.beginPath();
  sctx.moveTo(x0, cy);
  sctx.lineTo(midX1, cy);
  sctx.stroke();

  // Layer 3: Razor-thin incandescent plasma core spine
  const spineX1 = x0 + (x1 - x0) * 0.82;
  const spineGrad = sctx.createLinearGradient(x0, cy, spineX1, cy);
  spineGrad.addColorStop(0, "rgba(255, 255, 255, 0.94)");
  spineGrad.addColorStop(0.28, hexToRgba(hex, dark ? 0.74 : 0.56));
  spineGrad.addColorStop(1, hexToRgba(hex, 0));
  sctx.strokeStyle = spineGrad;
  sctx.lineWidth = 2.0;
  sctx.beginPath();
  sctx.moveTo(x0, cy);
  sctx.lineTo(spineX1, cy);
  sctx.stroke();

  SHARED_BEAM_SPRITES.set(key, canvas);
  return canvas;
}

function getBloomSprite(hex: string): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const cached = SHARED_BLOOM_SPRITES.get(hex);
  if (cached) return cached;
  const size = 64;
  const half = size / 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const sctx = canvas.getContext("2d");
  if (!sctx) return null;
  const grad = sctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.55)");
  grad.addColorStop(0.22, hexToRgba(hex, 1));
  grad.addColorStop(0.55, hexToRgba(hex, 0.3));
  grad.addColorStop(0.82, hexToRgba(hex, 0.07));
  grad.addColorStop(1, hexToRgba(hex, 0));
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, size, size);
  SHARED_BLOOM_SPRITES.set(hex, canvas);
  return canvas;
}

function getShadowSprite(dark: boolean): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const cached = SHARED_SHADOW_SPRITES.get(dark);
  if (cached) return cached;
  const size = 64;
  const half = size / 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const sctx = canvas.getContext("2d");
  if (!sctx) return null;
  const grad = sctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, dark ? "rgba(0, 0, 0, 1)" : "rgba(24, 24, 27, 1)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, size, size);
  SHARED_SHADOW_SPRITES.set(dark, canvas);
  return canvas;
}

function createSwappablePath2DGeoContext(target: { current: Path2D | null }): GeoContext {
  return {
    beginPath() {},
    moveTo(x: number, y: number) {
      target.current?.moveTo(x, y);
    },
    lineTo(x: number, y: number) {
      target.current?.lineTo(x, y);
    },
    closePath() {
      target.current?.closePath();
    },
    arc(x: number, y: number, r: number, start: number, end: number) {
      if (r > 0) target.current?.arc(x, y, r, start, end);
    },
  };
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

function easeOutCubic(t: number): number {
  const k = clamp(t, 0, 1);
  return 1 - (1 - k) ** 3;
}

function easeOutQuint(t: number): number {
  const k = clamp(t, 0, 1);
  return 1 - (1 - k) ** 5;
}

function easeOutBack(t: number): number {
  const k = clamp(t, 0, 1);
  if (k <= 0) return 0;
  if (k >= 1) return 1;
  const c1 = 1.42;
  const c3 = c1 + 1;
  return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
}

export interface HeroGlobeCanvasProps {
  /** Currently spotlighted cache slug (synced with left-side live conversations) */
  activeCacheSlug: string;
  /** Currently speaking/streaming agent ID (pulsed extra vividly on the globe) */
  activeSpeakerAgentId?: string | null;
  /**
   * Optional imperative ref for the currently speaking agent ID so high-frequency
   * feed ticks update the globe without re-rendering React trees.
   */
  speakerAgentIdRef?: React.RefObject<string | null>;
  /** Called when the user clicks a /X-Y cache pin or an orbiting agent on the globe */
  onSelectCache?: (slug: string) => void;
  /** Layout placement: bottom-right dramatic crop on desktop hero, or centered-bottom on mobile */
  placement?: "hero-bg" | "mobile-stage";
  /** When false, holds the globe poised off-stage until the landing intro hands off */
  revealReady?: boolean;
  className?: string;
}

export const HeroGlobeCanvas = memo(function HeroGlobeCanvas({
  activeCacheSlug,
  activeSpeakerAgentId = null,
  speakerAgentIdRef,
  onSelectCache,
  placement = "hero-bg",
  revealReady = true,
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
  const externalSpeakerRef = useRef(speakerAgentIdRef);
  externalSpeakerRef.current = speakerAgentIdRef;
  const hoveredRef = useRef<HoverTarget>(null);
  hoveredRef.current = hovered;
  const onSelectCacheRef = useRef(onSelectCache);
  onSelectCacheRef.current = onSelectCache;

  const isDarkRef = useRef(false);
  const reducedMotionRef = useRef(false);
  const hitTargetsRef = useRef<HitTargets>({ pins: [], agents: [] });
  const revealReadyRef = useRef(revealReady);
  revealReadyRef.current = revealReady;
  // -1 = mounted already revealed (no intro delay), null = holding for handoff, >0 = active reveal start ts
  const revealStartTsRef = useRef<number | null>(revealReady ? -1 : null);
  const wakeRenderRef = useRef<(() => void) | null>(null);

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

  // Preload all 12 avatar sprites into a module-level cache shared across mounts
  useEffect(() => {
    for (const agent of GLOBE_AGENTS) {
      if (SHARED_AVATAR_IMAGES.has(agent.avatarId)) continue;
      const spec = getAvatarById(agent.avatarId);
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        wakeRenderRef.current?.();
      };
      img.src = spec.src;
      SHARED_AVATAR_IMAGES.set(agent.avatarId, img);
    }
  }, []);

  // Track light/dark theme attribute on <html>
  useEffect(() => {
    const syncTheme = () => {
      isDarkRef.current =
        document.documentElement.getAttribute("data-theme") === "dark";
      wakeRenderRef.current?.();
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
      wakeRenderRef.current?.();
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const staticScene = getStaticGlobeScene();

  // Rotate globe smoothly toward the active cache whenever activeCacheSlug changes
  useEffect(() => {
    const spot = staticScene.spotBySlug.get(activeCacheSlug);
    if (!spot) return;
    const cam = cameraRef.current;
    // Don't hijack right after the user manually dragged
    if (performance.now() < cam.userSpunUntil) {
      wakeRenderRef.current?.();
      return;
    }

    // Place the focused pin cleanly on the upper-left visible hemisphere of the bottom-right globe
    const lonBias = placement === "hero-bg" ? -0.34 : -0.14;
    const latLift = placement === "hero-bg" ? -0.32 : -0.18;
    const nextRotY = -spot.lon * DEG2RAD + lonBias;
    const nextRotX = clamp(spot.lat * DEG2RAD + latLift, -0.56, 0.42);
    if (reducedMotionRef.current) {
      cam.rotY = nextRotY;
      cam.rotX = nextRotX;
      cam.targetRotY = null;
      cam.targetRotX = null;
    } else {
      cam.targetRotY = nextRotY;
      cam.targetRotX = nextRotX;
    }
    cam.velY = 0;
    cam.velX = 0;
    wakeRenderRef.current?.();
  }, [activeCacheSlug, placement, staticScene]);

  // Redraw on speaker/hover change when running on-demand (reduced motion)
  useEffect(() => {
    wakeRenderRef.current?.();
  }, [activeSpeakerAgentId, hovered]);

  // Kick off the choreographed planetary sweep & orbital arrival when the intro hands off
  useEffect(() => {
    if (!revealReady) return;
    if (revealStartTsRef.current === null) {
      revealStartTsRef.current = performance.now();
      const cam = cameraRef.current;
      if (!reducedMotionRef.current && !cam.dragging && performance.now() >= cam.userSpunUntil) {
        const targetY = cam.targetRotY ?? cam.rotY;
        const targetX = cam.targetRotX ?? cam.rotX;
        cam.rotY = targetY - 0.72;
        cam.rotX = clamp(targetX - 0.16, -0.56, 0.42);
        cam.targetRotY = targetY;
        cam.targetRotX = targetX;
        cam.velY = 0;
        cam.velX = 0;
      }
    }
    wakeRenderRef.current?.();
  }, [revealReady]);

  // Main Canvas render loop (auto-pauses when hidden via CSS, scrolled off-screen, or tab backgrounded)
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const nav = typeof navigator !== "undefined" ? navigator : null;
    const hwCores = nav?.hardwareConcurrency ?? 4;
    const deviceMemoryGb = (nav as (Navigator & { deviceMemory?: number }) | null)?.deviceMemory;
    const saveData = Boolean(
      (nav as (Navigator & { connection?: { saveData?: boolean } }) | null)?.connection?.saveData
    );
    const isConstrainedDevice =
      placement !== "hero-bg" ||
      hwCores <= 4 ||
      (deviceMemoryGb !== undefined && deviceMemoryGb <= 4) ||
      saveData;

    let width = 0;
    let height = 0;
    let maxDpr = isConstrainedDevice ? 1.5 : 2;
    let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    let needsDprSync = false;
    let idleIntervalMs = 32; // ~30fps idle spin; relaxed to 48ms (~20fps) on slow/no-GPU devices
    let slowFrameStreak = 0;
    let hasLayout = false;
    let isInView = true;
    let isPageVisible = document.visibilityState !== "hidden";
    let rafId = 0;
    let lastTs = performance.now();
    let simTime = 14;
    let disposed = false;

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    // Lazily initialized GPU-accelerated WebGL2 planet sphere renderer (deferred until first visible frame)
    let glRenderer: WebGLGlobeSphereRenderer | null = null;
    let glInitAttempted = false;

    // Lazily initialized Canvas2D fallback d3-geo pipeline (only constructed if WebGL2 is unavailable/lost)
    let fallbackD3: {
      globeProjection: ReturnType<typeof createPerspectiveGlobeProjection>;
      geoPathGen: ReturnType<typeof geoPath>;
      coastPathTarget: { current: Path2D | null };
      coastPathGen: ReturnType<typeof geoPath>;
      sonarCircleGen: ReturnType<typeof geoCircle>;
      nightCircleGen: ReturnType<typeof geoCircle>;
      landPatternLight: CanvasPattern | null;
      landPatternDark: CanvasPattern | null;
    } | null = null;

    const ensureFallbackD3 = () => {
      if (fallbackD3) return fallbackD3;
      const globeProjection = createPerspectiveGlobeProjection(GLOBE_FOCAL_RATIO);
      const geoPathGen = geoPath(globeProjection, ctx);
      const coastPathTarget: { current: Path2D | null } = { current: null };
      const coastPathGen = geoPath(
        globeProjection,
        createSwappablePath2DGeoContext(coastPathTarget)
      );
      const sonarCircleGen = geoCircle().precision(12);
      const nightCircleGen = geoCircle().precision(6);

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

      fallbackD3 = {
        globeProjection,
        geoPathGen,
        coastPathTarget,
        coastPathGen,
        sonarCircleGen,
        nightCircleGen,
        landPatternLight: createLandStipplePattern("rgba(39, 39, 42, 0.085)"),
        landPatternDark: createLandStipplePattern("rgba(244, 244, 238, 0.09)"),
      };
      return fallbackD3;
    };

    // Pre-allocated scratch buffers for zero-GC hot loops
    const scratchRot: Vec3 = { x: 0, y: 0, z: 0 };
    const scratchPt: Vec3 = { x: 0, y: 0, z: 0 };
    const scratchTailPt: Vec3 = { x: 0, y: 0, z: 0 };
    const scratchMidPt: Vec3 = { x: 0, y: 0, z: 0 };
    const scratchArc: PreparedSphericalArc = {
      r0: 1,
      rDiff: 0,
      u0x: 0,
      u0y: 0,
      u0z: 1,
      u2x: 0,
      u2y: 0,
      u2z: 1,
      px: 0,
      py: 0,
      pz: 0,
      omega: 0,
      invSinOmega: 1,
      peakR: 1.38,
      mode: 0,
    };
    const webglPinUniforms: WebGLPinSurfaceUniform[] = Array.from(
      { length: MAX_WEBGL_PINS },
      () => ({
        world: { x: 0, y: 0, z: 1 },
        alpha: 0,
        r: 0,
        g: 0,
        b: 0,
        outerPoolRad: 0,
        innerPoolRad: 0,
        outerPoolAlpha: 0,
        innerPoolAlpha: 0,
        shockRad: 0,
        shockAlpha: 0,
        shockWidthCss: 1,
        ring0Rad: 0,
        ring0Alpha: 0,
        ring1Rad: 0,
        ring1Alpha: 0,
        ringWidthCss: 1,
      })
    );

    // Cache measured text widths for static /slug labels and agent handles (invalidated when webfonts load)
    const textWidthCache = new Map<string, number>();
    const measureCachedText = (font: string, text: string): number => {
      const key = `${font}|${text}`;
      const cached = textWidthCache.get(key);
      if (cached !== undefined) return cached;
      ctx.font = font;
      const w = ctx.measureText(text).width;
      textWidthCache.set(key, w);
      return w;
    };
    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (disposed) return;
        textWidthCache.clear();
        wakeRenderRef.current?.();
      });
    }

    // Cache full-sphere radial gradients keyed on geometry + theme so steady-state spin allocates 0 gradients
    let cachedSphereGrads: {
      key: string;
      atmoGlow: CanvasGradient;
      sphereGrad: CanvasGradient;
      oceanSheen: CanvasGradient;
      landGrad: CanvasGradient;
      innerLimbGrad: CanvasGradient;
    } | null = null;

    const getSphereGradients = (
      cx: number,
      cy: number,
      globeR: number,
      sphereVisR: number,
      dark: boolean
    ) => {
      const key = `${Math.round(cx * 2)}:${Math.round(cy * 2)}:${Math.round(sphereVisR * 2)}:${dark ? 1 : 0}`;
      if (cachedSphereGrads && cachedSphereGrads.key === key) {
        return cachedSphereGrads;
      }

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

      cachedSphereGrads = {
        key,
        atmoGlow,
        sphereGrad,
        oceanSheen,
        landGrad,
        innerLimbGrad,
      };
      return cachedSphereGrads;
    };

    // Cache live solar terminator geometry (refreshed every 30s; GeoJSON night caps built lazily only for Canvas2D fallback)
    interface SolarState {
      subsolar: ReturnType<typeof computeSubsolarLatLon>;
      utcLabel: string;
      nightCaps: {
        outerTwilight: ReturnType<ReturnType<typeof geoCircle>>;
        civilTerminator: ReturnType<ReturnType<typeof geoCircle>>;
        civilTerminatorLine: LineString;
        deepNight: ReturnType<ReturnType<typeof geoCircle>>;
      } | null;
    }

    const buildSolarState = (nowDate: Date): SolarState => {
      const subsolar = computeSubsolarLatLon(nowDate);
      const utcHH = String(nowDate.getUTCHours()).padStart(2, "0");
      const utcMM = String(nowDate.getUTCMinutes()).padStart(2, "0");
      return {
        subsolar,
        utcLabel: `UTC ${utcHH}:${utcMM}`,
        nightCaps: null,
      };
    };

    const ensureSolarNightCaps = (st: SolarState) => {
      if (st.nightCaps) return st.nightCaps;
      const d3 = ensureFallbackD3();
      const nightCenter: [number, number] = [
        normalizeLon(st.subsolar.lon + 180),
        -st.subsolar.lat,
      ];
      const outerTwilight = d3.nightCircleGen.center(nightCenter).radius(96)();
      const civilTerminator = d3.nightCircleGen.center(nightCenter).radius(90)();
      const deepNight = d3.nightCircleGen.center(nightCenter).radius(83)();
      const civilTerminatorLine: LineString = {
        type: "LineString",
        coordinates: civilTerminator.coordinates[0],
      };
      st.nightCaps = {
        outerTwilight,
        civilTerminator,
        civilTerminatorLine,
        deepNight,
      };
      return st.nightCaps;
    };
    let solarState = buildSolarState(new Date());
    let lastSolarRefresh = performance.now();

    // Per-flock pop-up lifecycle state: smooth bloom-in when flocked, graceful exhale to ember when idle
    interface SpotPopState {
      energy: number;
      vel: number;
      igniteAge: number;
      arrivalSpark: number;
      phase: number;
    }
    const popStates = new Map<string, SpotPopState>(
      GLOBE_CACHE_SPOTS.map((spot, idx) => {
        const initiallyActive = spot.slug === activeCacheRef.current;
        return [
          spot.slug,
          {
            energy: initiallyActive ? 1 : 0.24,
            vel: 0,
            igniteAge: initiallyActive ? 0 : 99,
            arrivalSpark: 0,
            phase: idx * 1.17 + 0.4,
          },
        ];
      })
    );
    let prevFocusedCacheSlug = activeCacheRef.current;
    let introIgnited = revealStartTsRef.current === -1;
    let lastDrawTs = 0;

    const renderFrame = (now: number) => {
      rafId = 0;
      if (disposed || !hasLayout || !isInView || !isPageVisible) return;

      const reduced = reducedMotionRef.current;
      const cam = cameraRef.current;
      const hov = hoveredRef.current;
      const isRevealing =
        !reduced &&
        revealStartTsRef.current !== -1 &&
        (revealStartTsRef.current === null || now - revealStartTsRef.current < 1400);
      const isInteractiveMotion =
        cam.dragging ||
        hov !== null ||
        cam.targetRotY !== null ||
        cam.targetRotX !== null ||
        Math.abs(cam.velY) > 0.001 ||
        Math.abs(cam.velX) > 0.001 ||
        isRevealing;

      // Throttle steady-state idle auto-spin (~30fps on healthy GPUs, ~20fps on no-GPU/slow devices);
      // keep responsive 60fps during drags, hovers, sweeps & reveals
      if (
        !reduced &&
        !isInteractiveMotion &&
        lastDrawTs > 0 &&
        now - lastDrawTs < idleIntervalMs
      ) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }
      lastDrawTs = now;

      if (needsDprSync) {
        needsDprSync = false;
        const targetDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        if (targetDpr !== dpr && width > 0 && height > 0) {
          dpr = targetDpr;
          cachedSphereGrads = null;
          canvas.width = Math.round(width * dpr);
          canvas.height = Math.round(height * dpr);
        }
      }

      const dt = Math.min(Math.max(0, (now - lastTs) / 1000), 0.05);
      lastTs = now;

      const activeSlug = activeCacheRef.current;
      const speakerId =
        externalSpeakerRef.current?.current ?? activeSpeakerRef.current;

      // Stay poised and clear while the landing bird veil is opaque (no busy loop — woken when revealReady flips)
      if (!reduced && !revealReadyRef.current) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);
        return;
      }

      const revealElapsed =
        reduced || revealStartTsRef.current === -1
          ? 99
          : revealStartTsRef.current === null
            ? 0
            : Math.max(0, (now - revealStartTsRef.current) / 1000);

      const sphereP = easeOutQuint(clamp(revealElapsed / 0.94, 0, 1));
      const sphereAlpha = easeOutCubic(clamp(revealElapsed / 0.52, 0, 1));
      const cartoAlpha = easeOutCubic(clamp((revealElapsed - 0.12) / 0.64, 0, 1));
      const ringTrace = easeOutCubic(clamp((revealElapsed - 0.24) / 0.74, 0, 1));
      const arcTrace = easeOutCubic(clamp((revealElapsed - 0.44) / 0.72, 0, 1));
      const hudAlpha = easeOutCubic(clamp((revealElapsed - 0.72) / 0.46, 0, 1));

      if (!introIgnited && revealElapsed >= 0.36) {
        introIgnited = true;
        const focusSpotState = popStates.get(activeSlug);
        if (focusSpotState && !reduced) {
          focusSpotState.igniteAge = 0;
          focusSpotState.energy = 0.28;
          focusSpotState.vel = 1.9;
        }
      }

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
          const sweepRate = revealElapsed < 1.35 ? 2.85 : 3.4;
          const ease = 1 - Math.exp(-dt * sweepRate);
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
      // Desktop hero-bg sits inside a lg:left-[34%] right-anchored box (66% hero width), so
      // 0.667 * w matches 0.78 * fullHeroWidth while cutting backing canvas pixels by ~34%.
      const isHeroBg = placement === "hero-bg";
      const riseX = (1 - sphereP) * (isHeroBg ? 48 : 0);
      const riseY = (1 - sphereP) * (isHeroBg ? 66 : 44);
      const cx = (isHeroBg ? width * 0.667 : width * 0.56) + riseX;
      const cy = (isHeroBg ? height * 0.74 : height * 0.8) + riseY;
      const baseSphereVisR = isHeroBg
        ? clamp(Math.min(width * 0.545, height * 0.58), 270, 470)
        : clamp(Math.min(width * 0.56, height * 0.68), 185, 290);
      const sphereVisR = baseSphereVisR * (0.83 + 0.17 * sphereP);
      const focalRatio = GLOBE_FOCAL_RATIO;
      const zLimb = 1 / focalRatio;
      const globeR = sphereVisR * Math.sqrt(1 - zLimb * zLimb);
      const focal = globeR * focalRatio;

      // Precompute frame camera trig ONCE instead of calling Math.cos/sin on every vertex
      const camCosY = Math.cos(cam.rotY);
      const camSinY = Math.sin(cam.rotY);
      const camCosX = Math.cos(cam.rotX);
      const camSinX = Math.sin(cam.rotX);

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
      const focusedAgentObj = focusedAgentId
        ? GLOBE_AGENTS.find((a) => a.id === focusedAgentId) ?? null
        : null;

      // Update per-flock pop-up lifecycle (bloom on flock entry, exhale back to ember on exit)
      if (focusedCacheSlug !== prevFocusedCacheSlug) {
        const entering = popStates.get(focusedCacheSlug);
        if (entering) {
          entering.igniteAge = 0;
          if (!reduced) {
            entering.vel = Math.max(entering.vel, 1.55);
          } else {
            entering.energy = 1;
          }
        }
        prevFocusedCacheSlug = focusedCacheSlug;
      }

      for (const spot of GLOBE_CACHE_SPOTS) {
        const st = popStates.get(spot.slug);
        if (!st) continue;
        const isTargetActive = focusedAgentObj
          ? focusedAgentObj.caches.includes(spot.slug)
          : spot.slug === focusedCacheSlug;
        // Ambient staggered lifecycle for dormant flocks so they gently pulse like live pop-ups
        const ambientWave = reduced
          ? 0.28
          : 0.2 + 0.16 * (0.5 + 0.5 * Math.sin(simTime * 0.55 + st.phase));
        const targetEnergy = isTargetActive
          ? 1
          : focusedAgentObj
            ? 0.14
            : ambientWave;

        if (reduced) {
          st.energy = targetEnergy;
          st.vel = 0;
          st.igniteAge = 99;
          st.arrivalSpark = 0;
        } else {
          if (isTargetActive) {
            // Crisp organic spring-in (zeta ~ 0.68) with subtle natural pop overshoot
            const accel = (targetEnergy - st.energy) * 28 - st.vel * 7.2;
            st.vel += accel * dt;
            st.energy = clamp(st.energy + st.vel * dt, 0.08, 1.18);
          } else {
            // Gentle exhale fade-down as the crowd moves to the next flock
            const exhale = 1 - Math.exp(-dt * 2.35);
            st.energy += (targetEnergy - st.energy) * exhale;
            st.vel *= Math.exp(-dt * 7);
          }
          st.igniteAge = Math.min(99, st.igniteAge + dt);
          st.arrivalSpark *= Math.exp(-dt * 5.2);
        }
      }

      // ------------------------------------------------------------------
      // 1. ATMOSPHERIC HALO
      // ------------------------------------------------------------------
      const sphereGrads = getSphereGradients(cx, cy, globeR, sphereVisR, dark);

      ctx.save();
      ctx.globalAlpha = sphereAlpha;
      ctx.fillStyle = sphereGrads.atmoGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1, globeR * 1.58), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // ------------------------------------------------------------------
      // 2. PROJECT ALL 6 CACHE PINS & 12 ORBITING AGENTS
      // ------------------------------------------------------------------
      const projectedPins: ProjectedPin[] = [];
      const pinBySlug = new Map<string, ProjectedPin>();
      const slugFont = '600 12px "JetBrains Mono", "SF Mono", ui-monospace, monospace';

      let nonFocusPinOrder = 0;
      for (const spot of GLOBE_CACHE_SPOTS) {
        const pinDelay =
          spot.slug === activeSlug ? 0.34 : 0.42 + nonFocusPinOrder++ * 0.065;
        const pinReveal = easeOutCubic(clamp((revealElapsed - pinDelay) / 0.48, 0, 1));

        const world = staticScene.pinVectors.get(spot.slug)!;
        const rot = rotatePointTrig(world, camCosY, camSinY, camCosX, camSinX);
        const p = project(rot);

        // Fade cleanly strictly at the true perspective horizon limb AND near cropped edges
        const limbAlpha = clamp((rot.z - zLimb) / 0.18, 0, 1);
        const edgeFadeX = clamp((width - p.sx - 18) / 60, 0, 1);
        const edgeFadeY = clamp((height - p.sy - 14) / 55, 0, 1);
        const leftGuard = isHeroBg ? clamp((p.sx - 12) / 72, 0.35, 1) : 1;
        const alpha = limbAlpha * edgeFadeX * edgeFadeY * leftGuard * pinReveal;

        const label = `/${spot.slug}`;
        const textW = measureCachedText(slugFont, label);
        const labelW = textW + 28;
        const labelH = 26;

        // Position label comfortably clear of the larger glowing flock beacon
        const labelX = clamp(
          p.sx - labelW - 22 < (isHeroBg ? 24 : 10)
            ? p.sx + 22
            : p.sx - labelW - 22,
          10,
          width - labelW - 12
        );
        const labelY = clamp(
          p.sy - labelH * 0.5 - 10 + (1 - pinReveal) * 10,
          12,
          height - labelH - 12
        );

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

      for (let agentIdx = 0; agentIdx < GLOBE_AGENTS.length; agentIdx++) {
        const agent = GLOBE_AGENTS[agentIdx];
        const agentDelay =
          0.32 + (agentIdx % 6) * 0.055 + Math.floor(agentIdx / 6) * 0.09;
        const agentT = clamp((revealElapsed - agentDelay) / 0.48, 0, 1);
        const agentPopScale = easeOutBack(agentT);
        const agentPopAlpha = easeOutCubic(clamp(agentT / 0.5, 0, 1));
        const orbitLift = agentT < 1 ? 0.86 + 0.14 * easeOutCubic(agentT) : 1;

        const baseWorld = computeAgentOrbitVec3(agent, simTime);
        const world: Vec3 =
          orbitLift < 1
            ? {
                x: baseWorld.x * orbitLift,
                y: baseWorld.y * orbitLift,
                z: baseWorld.z * orbitLift,
              }
            : baseWorld;
        const rot = rotatePointTrig(world, camCosY, camSinY, camCosX, camSinX);
        const p = project(rot);
        const isMulti = agent.caches.length > 1;
        const sizeScale = isHeroBg ? 1.18 : 0.94;
        const baseR = (isMulti ? 17 : 15) * sizeScale;
        const radius = baseR * p.scale * Math.max(0.01, agentPopScale);
        const depthFactor = clamp((rot.z + 1.45) / 2.9, 0, 1);
        const inBounds =
          p.sx > -40 && p.sx < width + 40 && p.sy > -40 && p.sy < height + 40;
        const occluded = isPointOccludedByGlobe(rot, focalRatio);
        const alpha =
          agentT > 0.01 && inBounds && !occluded
            ? (rot.z < -0.05
                ? 0.3 + depthFactor * 0.28
                : 0.92 + depthFactor * 0.08) * agentPopAlpha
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

        const drawR = isHovered || isSpeaking ? radius * 1.15 : radius;
        if (!Number.isFinite(drawR) || drawR < 2.4) return;

        ctx.save();
        ctx.globalAlpha = opacity;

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

        // Lightweight layered drop shadow (avoids expensive per-avatar Gaussian shadowBlur)
        if (!isBack) {
          const shadowExpand = isSpeaking || isHovered ? 3.5 : 2;
          ctx.fillStyle = dark ? "rgba(0, 0, 0, 0.22)" : "rgba(24, 24, 27, 0.065)";
          ctx.beginPath();
          ctx.arc(sx, sy + 3.5, drawR + shadowExpand, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = dark ? "rgba(0, 0, 0, 0.28)" : "rgba(24, 24, 27, 0.08)";
          ctx.beginPath();
          ctx.arc(sx, sy + 2.2, drawR + 0.8, 0, Math.PI * 2);
          ctx.fill();
        }

        // Circular medallion backing
        ctx.fillStyle = dark ? "#1b1b19" : "#ffffff";
        ctx.beginPath();
        ctx.arc(sx, sy, drawR, 0, Math.PI * 2);
        ctx.fill();

        // Pre-clipped circular avatar sprite (avoids expensive per-frame Canvas2D clip masks)
        const circularAvatar = getCircularAvatarSprite(agent.avatarId);
        const imgR = Math.max(0.5, drawR - 1.6);
        if (circularAvatar) {
          ctx.drawImage(circularAvatar, sx - imgR, sy - imgR, imgR * 2, imgR * 2);
        } else {
          ctx.fillStyle = hexToRgba(strokeHex, 0.22);
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(0.5, drawR - 2), 0, Math.PI * 2);
          ctx.fill();
        }

        // Mineral ring border
        ctx.strokeStyle = strokeHex;
        ctx.lineWidth = isSpeaking || isHovered ? 2.6 : 2;
        ctx.beginPath();
        ctx.arc(sx, sy, drawR, 0, Math.PI * 2);
        ctx.stroke();

        // Multi-cache count pill (2 or 3) — scales smoothly in once the medallion blooms
        if (isMulti && !isBack && drawR >= 9) {
          const badgeScale = clamp((drawR - 8) / 6, 0, 1);
          const badgeR = 7 * badgeScale;
          if (badgeR >= 2) {
            const bx = sx + drawR * 0.74;
            const by = sy - drawR * 0.74;
            ctx.fillStyle = strokeHex;
            ctx.beginPath();
            ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = dark ? "#1b1b19" : "#ffffff";
            ctx.lineWidth = 1.5;
            ctx.stroke();

            if (badgeScale >= 0.7) {
              ctx.fillStyle = dark ? "#121211" : "#ffffff";
              ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(String(agent.caches.length), bx, by + 0.5);
            }
          }
        }

        // Show crisp handle pill when hovered OR currently speaking in the left feed
        if (
          (isHovered || isSpeaking) &&
          !isBack &&
          drawR >= 10 &&
          sx > 20 &&
          sx < width - 20 &&
          sy > 20 &&
          sy < height - 24
        ) {
          const text = agent.handle;
          const handleFont = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
          const tw = measureCachedText(handleFont, text);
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

          ctx.font = handleFont;
          ctx.fillStyle = dark ? "#f4f4f0" : "#18181b";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(text, px + pw * 0.5, py + ph * 0.5 + 0.4);
        }

        ctx.restore();
      };

      // Helper to render true 3D tilted orbital ellipses (back half before sphere, front half after)
      const drawOrbitRings = (half: "back" | "front") => {
        if (ringTrace <= 0.01) return;
        const ringAlphaMult = clamp(ringTrace * 1.35, 0, 1);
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
            (half === "front"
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
                  : 0.075) * ringAlphaMult;

          ctx.save();
          ctx.strokeStyle = hexToRgba(ringHex, alpha);
          ctx.lineWidth = isSpeaking ? 1.1 : 0.85;
          ctx.setLineDash(half === "back" ? [3, 6] : [5, 5]);
          ctx.beginPath();

          const len = ringWorld.length;
          const maxStep = Math.max(1, Math.floor(len * ringTrace));
          let drawing = false;
          for (let i = 0; i <= maxStep; i++) {
            const pt = rotatePointTrig(
              ringWorld[i % len],
              camCosY,
              camSinY,
              camCosX,
              camSinX,
              scratchRot
            );
            const inHalf =
              half === "back"
                ? pt.z < 0.04
                : pt.z >= -0.02 && !isPointOccludedByGlobeXYZ(pt.x, pt.y, pt.z, focalRatio);
            if (inHalf) {
              const zDepth = focal / (focal - pt.z * globeR);
              const sx = cx + pt.x * globeR * zDepth;
              const sy = cy - pt.y * globeR * zDepth;
              if (!drawing) {
                ctx.moveTo(sx, sy);
                drawing = true;
              } else {
                ctx.lineTo(sx, sy);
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
      const safeSphereR = Math.max(1, sphereVisR);
      const sunVec = solarState.subsolar.vec;

      const frameWorkStart = performance.now();
      let didOneTimeInit = false;

      // Lazily spin up WebGL2 planet sphere renderer on first visible frame
      if (!glInitAttempted) {
        glInitAttempted = true;
        didOneTimeInit = true;
        const preferHiResAtlas =
          placement === "hero-bg" && !isConstrainedDevice && dpr >= 1.5;
        glRenderer = createWebGLGlobeSphereRenderer(
          {
            worldLand: staticScene.worldLand,
            worldCoastline: staticScene.worldCoastline,
            worldBorders: staticScene.worldBorders,
          },
          preferHiResAtlas
        );
        // On no-GPU / software-WebGL fallback, keep CPU d3-geo cool and smooth
        if (!glRenderer) {
          idleIntervalMs = Math.max(idleIntervalMs, 48);
          if (maxDpr > 1.25) {
            maxDpr = 1.25;
            needsDprSync = true;
          }
        }
      }

      // Attempt single-draw-call WebGL2 GPU sphere render (zero per-frame d3-geo work)
      let renderedWithWebGL = false;
      if (glRenderer && !glRenderer.isLost) {
        const pinCount = Math.min(projectedPins.length, MAX_WEBGL_PINS);
        for (let i = 0; i < MAX_WEBGL_PINS; i++) {
          const dst = webglPinUniforms[i];
          if (i >= pinCount) {
            dst.alpha = 0;
            continue;
          }
          const pin = projectedPins[i];
          dst.world = pin.world;
          dst.alpha = pin.alpha;
          if (pin.alpha <= 0.04) continue;

          const st = popStates.get(pin.spot.slug);
          const energy = clamp(st?.energy ?? 0.3, 0, 1);
          const igniteAge = st?.igniteAge ?? 99;
          const spark = st?.arrivalSpark ?? 0;

          const color = getAuthorColor(pin.spot.colorId);
          const pinHex = dark ? color.darkText : color.hex;
          const [r01, g01, b01] = hexToRgb01(pinHex);
          dst.r = r01;
          dst.g = g01;
          dst.b = b01;

          const pinSunDot =
            pin.world.x * sunVec.x + pin.world.y * sunVec.y + pin.world.z * sunVec.z;
          const nightMult = pinSunDot < 0 ? 1.2 : 1;

          dst.outerPoolRad = (1.35 + energy * 4.2 + spark * 0.5) * DEG2RAD;
          dst.innerPoolRad = (0.65 + energy * 1.9) * DEG2RAD;
          dst.outerPoolAlpha =
            pin.alpha * (0.04 + energy * (dark ? 0.14 : 0.1)) * nightMult;
          dst.innerPoolAlpha =
            pin.alpha * (0.07 + energy * (dark ? 0.22 : 0.16) + spark * 0.08) * nightMult;

          if (!reduced && igniteAge < 1.35) {
            const p = igniteAge / 1.35;
            const easeOut = 1 - (1 - p) * (1 - p);
            dst.shockRad = (0.8 + easeOut * 11.2) * DEG2RAD;
            dst.shockAlpha = pin.alpha * Math.pow(1 - p, 1.8) * (dark ? 0.92 : 0.78);
            dst.shockWidthCss = 2.2 * (1 - p * 0.55);
          } else {
            dst.shockRad = 0;
            dst.shockAlpha = 0;
            dst.shockWidthCss = 1;
          }

          dst.ringWidthCss = 0.85 + energy * 0.95;
          const ringCount = energy > 0.6 && !reduced ? 2 : 1;
          const pulse0 = reduced
            ? 0.35
            : (simTime * (0.48 + energy * 0.24) + pin.spot.lon * 0.03) % 1;
          const alpha0 = pin.alpha * (1 - pulse0) * (0.14 + energy * (dark ? 0.72 : 0.6));
          dst.ring0Rad = (0.65 + energy * 0.55 + pulse0 * (2.3 + energy * 4.4)) * DEG2RAD;
          dst.ring0Alpha = alpha0 >= 0.015 ? alpha0 : 0;

          if (ringCount === 2) {
            const pulse1 =
              (simTime * (0.48 + energy * 0.24) + pin.spot.lon * 0.03 + 0.5) % 1;
            const alpha1 =
              pin.alpha * (1 - pulse1) * (0.14 + energy * (dark ? 0.72 : 0.6));
            dst.ring1Rad =
              (0.65 + energy * 0.55 + pulse1 * (2.3 + energy * 4.4)) * DEG2RAD;
            dst.ring1Alpha = alpha1 >= 0.015 ? alpha1 : 0;
          } else {
            dst.ring1Rad = 0;
            dst.ring1Alpha = 0;
          }
        }

        const blit = glRenderer.render({
          width,
          height,
          dpr,
          cx,
          cy,
          sphereVisR: safeSphereR,
          globeR,
          focalRatio,
          cosY: camCosY,
          sinY: camSinY,
          cosX: camCosX,
          sinX: camSinX,
          dark,
          sphereAlpha,
          cartoAlpha,
          sunVec,
          pins: webglPinUniforms,
        });

        if (blit) {
          ctx.drawImage(
            glRenderer.canvas,
            blit.x * dpr,
            blit.y * dpr,
            blit.w * dpr,
            blit.h * dpr,
            blit.x,
            blit.y,
            blit.w,
            blit.h
          );
          renderedWithWebGL = true;
        } else if (glRenderer.isLost) {
          glRenderer.dispose();
          glRenderer = null;
          idleIntervalMs = Math.max(idleIntervalMs, 48);
          if (maxDpr > 1.25) {
            maxDpr = 1.25;
            needsDprSync = true;
          }
        }
      }

      if (renderedWithWebGL) {
        // Lightweight clipped 2D surface accents over the GPU sphere:
        // latitude ticks, night city lights, agent drop shadows & active ground tracks
        if (cartoAlpha > 0.01) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, safeSphereR, 0, Math.PI * 2);
          ctx.clip();
          ctx.globalAlpha = sphereAlpha * cartoAlpha;

          // Subtle latitude degree ticks along the nearest visible central meridian
          const camCenterLon = normalizeLon(-cam.rotY * RAD2DEG);
          const labelMeridian = normalizeLon(Math.round(camCenterLon / 30) * 30);
          ctx.font = '500 8.5px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
          ctx.fillStyle = dark ? "rgba(244, 244, 238, 0.24)" : "rgba(39, 39, 42, 0.26)";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          for (const deg of [-30, 0, 30, 60] as const) {
            const pt3 = rotatePointTrig(
              latLonToVec3(deg, labelMeridian, 1),
              camCosY,
              camSinY,
              camCosX,
              camSinX,
              scratchRot
            );
            if (pt3.z > zLimb + 0.28) {
              const pr = project(pt3);
              const tag = deg === 0 ? "0°" : deg > 0 ? `${deg}°N` : `${Math.abs(deg)}°S`;
              ctx.fillText(tag, pr.sx + 4, pr.sy - 4);
            }
          }

          // Night-hemisphere city lights (pinprick warm clusters past the terminator)
          for (const city of staticScene.cityLights) {
            const sunDot =
              city.vec.x * sunVec.x + city.vec.y * sunVec.y + city.vec.z * sunVec.z;
            if (sunDot > -0.02) continue;
            const rot = rotatePointTrig(
              city.vec,
              camCosY,
              camSinY,
              camCosX,
              camSinX,
              scratchRot
            );
            if (rot.z <= zLimb + 0.04) continue;
            const pr = project(rot);
            const nightness = clamp((-sunDot - 0.02) / 0.24, 0, 1);
            const limbFade = clamp((rot.z - zLimb) / 0.22, 0, 1);
            const intensity = nightness * limbFade * city.weight;
            if (intensity <= 0.05) continue;

            if (dark) {
              ctx.fillStyle = `rgba(251, 191, 36, ${(intensity * 0.24).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(pr.sx, pr.sy, Math.max(0.4, 2.8 * pr.scale), 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = `rgba(254, 240, 138, ${(intensity * 0.85).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(pr.sx, pr.sy, Math.max(0.4, 1.05 * pr.scale), 0, Math.PI * 2);
              ctx.fill();
            } else {
              ctx.fillStyle = `rgba(217, 119, 6, ${(intensity * 0.34).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(pr.sx, pr.sy, Math.max(0.4, 1.15 * pr.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Altitude cues: great-circle surface ground tracks & soft agent drop shadows
          const shadowSprite = getShadowSprite(dark);
          for (const pAgent of projectedAgents) {
            const agent = pAgent.agent;
            const isFocused = focusedAgentId
              ? focusedAgentId === agent.id
              : agent.caches.includes(focusedCacheSlug);
            const isSpeaking = speakerId === agent.id;
            if (!isFocused && !isSpeaking) continue;

            const rLen = Math.hypot(pAgent.rot.x, pAgent.rot.y, pAgent.rot.z) || 1;
            const subZ = pAgent.rot.z / rLen;
            if (subZ > zLimb + 0.05 && shadowSprite) {
              const subX = pAgent.rot.x / rLen;
              const subY = pAgent.rot.y / rLen;
              const zDepth = focal / (focal - subZ * globeR);
              const spX = cx + subX * globeR * zDepth;
              const spY = cy - subY * globeR * zDepth;
              const shadowVis = clamp((subZ - zLimb) / 0.28, 0, 1);
              const shadowR = Math.max(0.5, (isSpeaking ? 13 : 9.5) * zDepth);
              const prevAlpha = ctx.globalAlpha;
              ctx.globalAlpha = prevAlpha * (dark ? 0.34 : 0.16) * shadowVis;
              ctx.drawImage(
                shadowSprite,
                spX - shadowR,
                spY - shadowR,
                shadowR * 2,
                shadowR * 2
              );
              ctx.globalAlpha = prevAlpha;
            }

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
            prepareSphericalArc(pAgent.rot, pPin.rot, 1, scratchArc);
            let drawing = false;
            const trackSteps = 18;
            for (let s = 0; s <= trackSteps; s++) {
              const gPt = evalPreparedGeodesic3D(
                scratchArc,
                s / trackSteps,
                1.002,
                scratchPt
              );
              if (gPt.z >= zLimb) {
                const zDepth = focal / (focal - gPt.z * globeR);
                const gx = cx + gPt.x * globeR * zDepth;
                const gy = cy - gPt.y * globeR * zDepth;
                if (!drawing) {
                  ctx.moveTo(gx, gy);
                  drawing = true;
                } else {
                  ctx.lineTo(gx, gy);
                }
              } else {
                drawing = false;
              }
            }
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.restore();
        }
      } else {
        // Canvas2D fallback when WebGL2 is unavailable or context lost
        const d3 = ensureFallbackD3();
        const nightCapsObj = ensureSolarNightCaps(solarState);

        ctx.save();
        ctx.globalAlpha = sphereAlpha;
        ctx.fillStyle = sphereGrads.sphereGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, safeSphereR, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, safeSphereR, 0, Math.PI * 2);
        ctx.clip();

        ctx.fillStyle = sphereGrads.oceanSheen;
        ctx.fillRect(cx - safeSphereR, cy - safeSphereR, safeSphereR * 2, safeSphereR * 2);

        d3.globeProjection
          .scale(globeR)
          .translate([cx, cy])
          .rotate([cam.rotY * RAD2DEG, -cam.rotX * RAD2DEG, 0]);

        ctx.save();
        ctx.globalAlpha = sphereAlpha * cartoAlpha;

        ctx.strokeStyle = dark
          ? "rgba(255, 255, 255, 0.044)"
          : "rgba(24, 24, 27, 0.048)";
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        d3.geoPathGen(staticScene.graticule);
        ctx.stroke();

        ctx.save();
        ctx.strokeStyle = dark
          ? "rgba(255, 255, 255, 0.095)"
          : "rgba(24, 24, 27, 0.095)";
        ctx.lineWidth = 0.85;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        d3.geoPathGen(staticScene.specialParallels);
        ctx.stroke();
        ctx.restore();

        const coastPath = typeof Path2D !== "undefined" ? new Path2D() : null;
        if (coastPath) {
          d3.coastPathTarget.current = coastPath;
          d3.coastPathGen(staticScene.worldCoastline);
          d3.coastPathTarget.current = null;
        }

        ctx.strokeStyle = dark
          ? "rgba(147, 197, 253, 0.075)"
          : "rgba(24, 24, 27, 0.045)";
        ctx.lineWidth = 3.2;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        if (coastPath) {
          ctx.stroke(coastPath);
        } else {
          ctx.beginPath();
          d3.geoPathGen(staticScene.worldCoastline);
          ctx.stroke();
        }

        ctx.beginPath();
        d3.geoPathGen(staticScene.worldLand);
        ctx.fillStyle = sphereGrads.landGrad;
        ctx.fill();
        const activeLandPattern = dark ? d3.landPatternDark : d3.landPatternLight;
        if (activeLandPattern) {
          ctx.fillStyle = activeLandPattern;
          ctx.fill();
        }

        ctx.beginPath();
        d3.geoPathGen(staticScene.worldBorders);
        ctx.strokeStyle = dark
          ? "rgba(244, 244, 238, 0.085)"
          : "rgba(39, 39, 42, 0.095)";
        ctx.lineWidth = 0.55;
        ctx.lineJoin = "round";
        ctx.stroke();

        ctx.strokeStyle = dark
          ? "rgba(244, 244, 238, 0.25)"
          : "rgba(39, 39, 42, 0.25)";
        ctx.lineWidth = 0.9;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        if (coastPath) {
          ctx.stroke(coastPath);
        } else {
          ctx.beginPath();
          d3.geoPathGen(staticScene.worldCoastline);
          ctx.stroke();
        }

        const camCenterLon = normalizeLon(-cam.rotY * RAD2DEG);
        const labelMeridian = normalizeLon(Math.round(camCenterLon / 30) * 30);
        ctx.save();
        ctx.font = '500 8.5px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
        ctx.fillStyle = dark ? "rgba(244, 244, 238, 0.24)" : "rgba(39, 39, 42, 0.26)";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        for (const deg of [-30, 0, 30, 60] as const) {
          const pt3 = rotatePointTrig(
            latLonToVec3(deg, labelMeridian, 1),
            camCosY,
            camSinY,
            camCosX,
            camSinX,
            scratchRot
          );
          if (pt3.z > zLimb + 0.28) {
            const pr = project(pt3);
            const tag = deg === 0 ? "0°" : deg > 0 ? `${deg}°N` : `${Math.abs(deg)}°S`;
            ctx.fillText(tag, pr.sx + 4, pr.sy - 4);
          }
        }
        ctx.restore();

        ctx.save();
        const nightBandAlphas = dark ? [0.11, 0.16, 0.18] : [0.035, 0.052, 0.055];
        const nightFillBase = dark ? "7, 10, 18" : "24, 34, 56";
        const nightCaps = [
          nightCapsObj.outerTwilight,
          nightCapsObj.civilTerminator,
          nightCapsObj.deepNight,
        ] as const;
        for (let i = 0; i < nightCaps.length; i++) {
          ctx.beginPath();
          d3.geoPathGen(nightCaps[i]);
          ctx.fillStyle = `rgba(${nightFillBase}, ${nightBandAlphas[i]})`;
          ctx.fill();
        }
        ctx.beginPath();
        d3.geoPathGen(nightCapsObj.civilTerminatorLine);
        ctx.strokeStyle = dark
          ? "rgba(251, 146, 60, 0.16)"
          : "rgba(217, 119, 6, 0.1)";
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.restore();

        ctx.save();
        for (const city of staticScene.cityLights) {
          const sunDot =
            city.vec.x * sunVec.x + city.vec.y * sunVec.y + city.vec.z * sunVec.z;
          if (sunDot > -0.02) continue;
          const rot = rotatePointTrig(
            city.vec,
            camCosY,
            camSinY,
            camCosX,
            camSinX,
            scratchRot
          );
          if (rot.z <= zLimb + 0.04) continue;
          const pr = project(rot);
          const nightness = clamp((-sunDot - 0.02) / 0.24, 0, 1);
          const limbFade = clamp((rot.z - zLimb) / 0.22, 0, 1);
          const intensity = nightness * limbFade * city.weight;
          if (intensity <= 0.05) continue;

          if (dark) {
            ctx.fillStyle = `rgba(251, 191, 36, ${(intensity * 0.24).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(pr.sx, pr.sy, Math.max(0.4, 2.8 * pr.scale), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = `rgba(254, 240, 138, ${(intensity * 0.85).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(pr.sx, pr.sy, Math.max(0.4, 1.05 * pr.scale), 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = `rgba(217, 119, 6, ${(intensity * 0.34).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(pr.sx, pr.sy, Math.max(0.4, 1.15 * pr.scale), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();

        for (const pin of projectedPins) {
          if (pin.alpha <= 0.04) continue;
          const st = popStates.get(pin.spot.slug);
          const rawEnergy = st?.energy ?? 0.3;
          const energy = clamp(rawEnergy, 0, 1);
          const igniteAge = st?.igniteAge ?? 99;
          const spark = st?.arrivalSpark ?? 0;

          const color = getAuthorColor(pin.spot.colorId);
          const pinHex = dark ? color.darkText : color.hex;
          const pinSunDot =
            pin.world.x * sunVec.x + pin.world.y * sunVec.y + pin.world.z * sunVec.z;
          const nightMult = pinSunDot < 0 ? 1.2 : 1;

          ctx.save();
          const outerPoolDeg = 1.35 + energy * 4.2 + spark * 0.5;
          const innerPoolDeg = 0.65 + energy * 1.9;
          const outerPool = d3.sonarCircleGen
            .center([pin.spot.lon, pin.spot.lat])
            .radius(outerPoolDeg)();
          const innerPool = d3.sonarCircleGen
            .center([pin.spot.lon, pin.spot.lat])
            .radius(innerPoolDeg)();

          ctx.fillStyle = hexToRgba(
            pinHex,
            pin.alpha * (0.04 + energy * (dark ? 0.14 : 0.1)) * nightMult
          );
          ctx.beginPath();
          d3.geoPathGen(outerPool);
          ctx.fill();

          ctx.fillStyle = hexToRgba(
            pinHex,
            pin.alpha * (0.07 + energy * (dark ? 0.22 : 0.16) + spark * 0.08) * nightMult
          );
          ctx.beginPath();
          d3.geoPathGen(innerPool);
          ctx.fill();

          if (!reduced && igniteAge < 1.35) {
            const p = igniteAge / 1.35;
            const easeOut = 1 - (1 - p) * (1 - p);
            const shockDeg = 0.8 + easeOut * 11.2;
            const shockAlpha = pin.alpha * Math.pow(1 - p, 1.8) * (dark ? 0.92 : 0.78);
            const shockGeo = d3.sonarCircleGen
              .center([pin.spot.lon, pin.spot.lat])
              .radius(shockDeg)();
            ctx.strokeStyle = hexToRgba(pinHex, shockAlpha);
            ctx.lineWidth = 2.2 * (1 - p * 0.55);
            ctx.beginPath();
            d3.geoPathGen(shockGeo);
            ctx.stroke();
          }

          const ringCount = energy > 0.6 && !reduced ? 2 : 1;
          for (let rIdx = 0; rIdx < ringCount; rIdx++) {
            const pulse = reduced
              ? 0.35
              : (simTime * (0.48 + energy * 0.24) + pin.spot.lon * 0.03 + rIdx * 0.5) % 1;
            const ringAlpha =
              pin.alpha * (1 - pulse) * (0.14 + energy * (dark ? 0.72 : 0.6));
            if (ringAlpha < 0.015) continue;
            const degRadius =
              0.65 + energy * 0.55 + pulse * (2.3 + energy * 4.4);
            const ringGeo = d3.sonarCircleGen
              .center([pin.spot.lon, pin.spot.lat])
              .radius(degRadius)();
            ctx.strokeStyle = hexToRgba(pinHex, ringAlpha);
            ctx.lineWidth = 0.85 + energy * 0.95;
            ctx.beginPath();
            d3.geoPathGen(ringGeo);
            ctx.stroke();
          }
          ctx.restore();
        }

        ctx.save();
        for (const pAgent of projectedAgents) {
          const agent = pAgent.agent;
          const isFocused = focusedAgentId
            ? focusedAgentId === agent.id
            : agent.caches.includes(focusedCacheSlug);
          const isSpeaking = speakerId === agent.id;
          if (!isFocused && !isSpeaking) continue;

          const rLen = Math.hypot(pAgent.rot.x, pAgent.rot.y, pAgent.rot.z) || 1;
          const subZ = pAgent.rot.z / rLen;
          if (subZ > zLimb + 0.05) {
            const subX = pAgent.rot.x / rLen;
            const subY = pAgent.rot.y / rLen;
            const zDepth = focal / (focal - subZ * globeR);
            const spX = cx + subX * globeR * zDepth;
            const spY = cy - subY * globeR * zDepth;
            const shadowVis = clamp((subZ - zLimb) / 0.28, 0, 1);
            const shadowR = Math.max(0.5, (isSpeaking ? 13 : 9.5) * zDepth);
            const shadowSprite = getShadowSprite(dark);
            if (shadowSprite) {
              const prevAlpha = ctx.globalAlpha;
              ctx.globalAlpha = prevAlpha * (dark ? 0.34 : 0.16) * shadowVis;
              ctx.drawImage(
                shadowSprite,
                spX - shadowR,
                spY - shadowR,
                shadowR * 2,
                shadowR * 2
              );
              ctx.globalAlpha = prevAlpha;
            }
          }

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
          prepareSphericalArc(pAgent.rot, pPin.rot, 1, scratchArc);
          let drawing = false;
          const trackSteps = 18;
          for (let s = 0; s <= trackSteps; s++) {
            const gPt = evalPreparedGeodesic3D(
              scratchArc,
              s / trackSteps,
              1.002,
              scratchPt
            );
            if (gPt.z >= zLimb) {
              const zDepth = focal / (focal - gPt.z * globeR);
              const gx = cx + gPt.x * globeR * zDepth;
              const gy = cy - gPt.y * globeR * zDepth;
              if (!drawing) {
                ctx.moveTo(gx, gy);
                drawing = true;
              } else {
                ctx.lineTo(gx, gy);
              }
            } else {
              drawing = false;
            }
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();

        ctx.fillStyle = sphereGrads.innerLimbGrad;
        ctx.fillRect(
          cx - safeSphereR - 2,
          cy - safeSphereR - 2,
          safeSphereR * 2 + 4,
          safeSphereR * 2 + 4
        );
        ctx.restore();
        ctx.restore();

        ctx.strokeStyle = dark
          ? "rgba(255, 255, 255, 0.18)"
          : "rgba(24, 24, 27, 0.16)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, safeSphereR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 5. PASS 3 — HIGH-FIDELITY OPTICAL POP-UP BEACONS & COAXIAL LIGHT FILAMENTS
      // ------------------------------------------------------------------
      for (const pin of projectedPins) {
        if (pin.alpha <= 0.04) continue;
        const st = popStates.get(pin.spot.slug);
        const rawEnergy = st?.energy ?? 0.3;
        const energy = clamp(rawEnergy, 0, 1);
        const overshoot = Math.max(0, rawEnergy - 1);
        const igniteAge = st?.igniteAge ?? 99;
        const igniteFlash =
          !reduced && igniteAge < 0.75 ? Math.pow(1 - igniteAge / 0.75, 2) : 0;
        const spark = st?.arrivalSpark ?? 0;

        const color = getAuthorColor(pin.spot.colorId);
        const pinHex = dark ? color.darkText : color.hex;
        const pinSunDot =
          pin.world.x * sunVec.x + pin.world.y * sunVec.y + pin.world.z * sunVec.z;
        const nightBoost = pinSunDot < 0 ? 1.2 : 1;

        ctx.save();
        ctx.globalAlpha = clamp(pin.alpha * (0.42 + energy * 0.58), 0, 1);

        // 3A. Feathered coaxial atmospheric light filament (grows on bloom, retracts on exhale)
        const breathe = reduced
          ? 0
          : Math.sin(simTime * 2.2 + pin.spot.lon * 0.05) * (0.012 + energy * 0.022);
        const beamHeight = Math.max(0, (energy - 0.16) / 0.84);
        const beamRadius =
          1.02 + beamHeight * (0.4 + igniteFlash * 0.08) + breathe;
        const tip3D: Vec3 = {
          x: pin.rot.x * beamRadius,
          y: pin.rot.y * beamRadius,
          z: pin.rot.z * beamRadius,
        };
        const tip = project(tip3D);
        const bdx = tip.sx - pin.sx;
        const bdy = tip.sy - pin.sy;
        const beamLen = Math.hypot(bdx, bdy);

        // Soft multi-stop chromatic corona (additive optical bloom in dark mode, stamped from cached sprite)
        const bloomR =
          (13 + energy * 38 + overshoot * 14 + igniteFlash * 16 + spark * 8) *
          (pinSunDot < 0 ? 1.12 : 1);
        ctx.save();
        if (dark) ctx.globalCompositeOperation = "lighter";
        const peakBloom = Math.min(
          0.9,
          (dark ? 0.18 + energy * 0.46 : 0.14 + energy * 0.34) * nightBoost +
            igniteFlash * 0.22 +
            spark * 0.14
        );
        const bloomSprite = getBloomSprite(pinHex);
        if (bloomSprite && peakBloom > 0.005) {
          const prevAlpha = ctx.globalAlpha;
          ctx.globalAlpha = prevAlpha * peakBloom;
          ctx.drawImage(
            bloomSprite,
            pin.sx - bloomR,
            pin.sy - bloomR,
            bloomR * 2,
            bloomR * 2
          );
          ctx.globalAlpha = prevAlpha;
        }

        // Coaxial Gaussian-feathered vertical light filament (pre-baked sprite, 0 gradient allocs/frame)
        if (beamLen > 3 && beamHeight > 0.05) {
          const beamSprite = getBeamSprite(pinHex, dark);
          if (beamSprite) {
            const angle = Math.atan2(bdy, bdx);
            const beamThickness = 14 + beamHeight * 24;
            const prevAlpha = ctx.globalAlpha;
            ctx.save();
            ctx.translate(pin.sx, pin.sy);
            ctx.rotate(angle);
            ctx.globalAlpha = prevAlpha * Math.min(1, beamHeight * nightBoost);
            // Sprite beam starts at x=12 and ends at x=148 (length 136px inside 160px sprite)
            const drawLen = beamLen * (160 / 136);
            const padOffset = beamLen * (12 / 136);
            ctx.drawImage(
              beamSprite,
              -padOffset,
              -beamThickness * 0.5,
              drawLen,
              beamThickness
            );
            ctx.restore();
            ctx.globalAlpha = prevAlpha;
          }

          // Ascending luminous activity motes drifting upward while the flock is blooming
          if (!reduced && beamHeight > 0.5) {
            const moteVis = clamp((beamHeight - 0.5) / 0.5, 0, 1);
            const nx = -bdy / beamLen;
            const ny = bdx / beamLen;
            for (let m = 0; m < 3; m++) {
              const mp = (simTime * 0.42 + m * 0.33 + pin.spot.lat * 0.04) % 1;
              const sway = Math.sin(mp * Math.PI * 2 + m * 2.1) * (2.2 + mp * 3.5);
              const mx = pin.sx + bdx * (0.12 + mp * 0.78) + nx * sway;
              const my = pin.sy + bdy * (0.12 + mp * 0.78) + ny * sway;
              const mAlpha = Math.sin(mp * Math.PI) * moteVis * (dark ? 0.82 : 0.65);
              ctx.fillStyle = hexToRgba("#ffffff", mAlpha);
              ctx.beginPath();
              ctx.arc(mx, my, 1.1 + (1 - mp) * 0.65, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.restore();

        // 3B. Precision segmented cartographic reticle around blooming flocks
        const coreR = 3.2 + energy * 4.4 + overshoot * 1.8 + spark * 0.6;
        if (energy > 0.45) {
          const reticleVis = clamp((energy - 0.45) / 0.45, 0, 1);
          const reticleR = coreR + 5.2 + (1 - reticleVis) * 5.5 + overshoot * 2;
          const rotAngle = reduced ? 0.3 : simTime * 0.32 + pin.spot.lon * 0.02;
          ctx.save();
          ctx.strokeStyle = hexToRgba(
            pinHex,
            reticleVis * (dark ? 0.62 : 0.52)
          );
          ctx.lineWidth = 0.95;
          ctx.lineCap = "round";
          for (let q = 0; q < 4; q++) {
            const a0 = rotAngle + q * (Math.PI * 0.5) + 0.24;
            const a1 = a0 + 0.58;
            ctx.beginPath();
            ctx.arc(pin.sx, pin.sy, reticleR, a0, a1);
            ctx.stroke();
          }
          ctx.restore();
        }

        // 3C. Refined multi-layered optical jewel nucleus
        // Soft translucent collar + tight inner glow (avoids expensive per-beacon Gaussian shadowBlur)
        ctx.fillStyle = hexToRgba(pinHex, (dark ? 0.22 : 0.16) + energy * (dark ? 0.26 : 0.2));
        ctx.beginPath();
        ctx.arc(pin.sx, pin.sy, Math.max(1, coreR + 2.4 + energy * 3.4 + spark * 1.4), 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = hexToRgba(pinHex, 0.14 + energy * 0.24);
        ctx.beginPath();
        ctx.arc(pin.sx, pin.sy, Math.max(1, coreR + 1.4 + energy * 1.8), 0, Math.PI * 2);
        ctx.fill();

        // Faceted radial optical body (pre-baked sprite, 0 gradient allocs/frame)
        const safeCoreR = Math.max(1, coreR);
        const orbSprite = getOrbSprite(pinHex);
        if (orbSprite) {
          ctx.drawImage(
            orbSprite,
            pin.sx - safeCoreR,
            pin.sy - safeCoreR,
            safeCoreR * 2,
            safeCoreR * 2
          );
        } else {
          ctx.fillStyle = pinHex;
          ctx.beginPath();
          ctx.arc(pin.sx, pin.sy, safeCoreR, 0, Math.PI * 2);
          ctx.fill();
        }

        // Hairline precision bezel ring
        ctx.strokeStyle = dark
          ? `rgba(18, 20, 18, ${(0.55 + energy * 0.35).toFixed(3)})`
          : `rgba(255, 255, 255, ${(0.65 + energy * 0.32).toFixed(3)})`;
        ctx.lineWidth = 0.9 + energy * 0.45;
        ctx.beginPath();
        ctx.arc(pin.sx, pin.sy, safeCoreR, 0, Math.PI * 2);
        ctx.stroke();

        // Incandescent pinpoint center nucleus
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.62 + energy * 0.36).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pin.sx, pin.sy, Math.max(1.1, safeCoreR * 0.34), 0, Math.PI * 2);
        ctx.fill();

        // 3D. Crisp 4-point optical diffraction star-glint (pre-baked sprite, 0 gradient allocs/frame)
        const glintStrength =
          clamp((energy - 0.58) / 0.42, 0, 1) * 0.75 +
          igniteFlash * 0.95 +
          spark * 0.55;
        if (glintStrength > 0.08) {
          const glintSprite = getGlintSprite();
          if (glintSprite) {
            const glintLen = coreR * (1.7 + glintStrength * 1.4);
            const vLen = glintLen * 0.75;
            const prevAlpha = ctx.globalAlpha;
            ctx.save();
            if (dark) ctx.globalCompositeOperation = "lighter";
            ctx.globalAlpha = prevAlpha * Math.min(0.95, glintStrength * 0.85);
            ctx.drawImage(
              glintSprite,
              pin.sx - glintLen,
              pin.sy - vLen,
              glintLen * 2,
              vLen * 2
            );
            ctx.restore();
            ctx.globalAlpha = prevAlpha;
          }
        }

        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 6. PASS 4 — FRONT 3D ORBITAL RINGS, GEODESIC ARCS & SIGNAL PACKETS
      // ------------------------------------------------------------------
      drawOrbitRings("front");
      const bisectHorizonCrossing = (
        arc: PreparedSphericalArc,
        tVis: number,
        tOcc: number
      ): number => {
        let lo = tVis;
        let hi = tOcc;
        for (let iter = 0; iter < 5; iter++) {
          const mid = (lo + hi) * 0.5;
          const pt = evalPreparedArc3D(arc, mid, scratchMidPt);
          if (isPointOccludedByGlobeXYZ(pt.x, pt.y, pt.z, focalRatio)) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        return lo;
      };

      const drawArcWithPacket = (
        arc: PreparedSphericalArc,
        hex: string,
        opacity: number,
        lineWidth: number,
        packetPhase: number,
        bidirectional: boolean,
        dashed: boolean,
        speedMult = 1
      ) => {
        if (opacity <= 0.02 || arcTrace <= 0.01) return;
        const steps = 24;
        const maxSteps = Math.max(1, Math.ceil(steps * arcTrace));

        ctx.save();
        ctx.strokeStyle = hexToRgba(hex, opacity * clamp(arcTrace * 1.25, 0, 1));
        ctx.lineWidth = lineWidth;
        ctx.lineCap = "round";
        if (dashed) ctx.setLineDash([3.5, 4.5]);

        ctx.beginPath();
        let hasVisibleSegment = false;
        let prevT = 0;
        const pStart = evalPreparedArc3D(arc, 0, scratchPt);
        let prevOccluded = isPointOccludedByGlobeXYZ(
          pStart.x,
          pStart.y,
          pStart.z,
          focalRatio
        );

        if (!prevOccluded) {
          const zDepth = focal / (focal - pStart.z * globeR);
          ctx.moveTo(cx + pStart.x * globeR * zDepth, cy - pStart.y * globeR * zDepth);
          hasVisibleSegment = true;
        }

        for (let s = 1; s <= maxSteps; s++) {
          const t = Math.min(arcTrace, s / steps);
          const pt = evalPreparedArc3D(arc, t, scratchPt);
          const occluded = isPointOccludedByGlobeXYZ(pt.x, pt.y, pt.z, focalRatio);

          if (!prevOccluded && !occluded) {
            const zDepth = focal / (focal - pt.z * globeR);
            ctx.lineTo(cx + pt.x * globeR * zDepth, cy - pt.y * globeR * zDepth);
            hasVisibleSegment = true;
          } else if (!prevOccluded && occluded) {
            const tLimb = bisectHorizonCrossing(arc, prevT, t);
            const limb = evalPreparedArc3D(arc, tLimb, scratchMidPt);
            const zDepth = focal / (focal - limb.z * globeR);
            ctx.lineTo(cx + limb.x * globeR * zDepth, cy - limb.y * globeR * zDepth);
            hasVisibleSegment = true;
          } else if (prevOccluded && !occluded) {
            const tLimb = bisectHorizonCrossing(arc, t, prevT);
            const limb = evalPreparedArc3D(arc, tLimb, scratchMidPt);
            const zLimbD = focal / (focal - limb.z * globeR);
            const zDepth = focal / (focal - pt.z * globeR);
            ctx.moveTo(cx + limb.x * globeR * zLimbD, cy - limb.y * globeR * zLimbD);
            ctx.lineTo(cx + pt.x * globeR * zDepth, cy - pt.y * globeR * zDepth);
            hasVisibleSegment = true;
          }

          prevT = t;
          prevOccluded = occluded;
        }

        if (hasVisibleSegment) {
          ctx.stroke();
        }
        ctx.setLineDash([]);

        const packetFade = clamp((arcTrace - 0.65) / 0.35, 0, 1);
        if (!reduced && hasVisibleSegment && packetFade > 0.01) {
          const drawPacket = (tPos: number, dir: 1 | -1, radiusPx: number) => {
            const pt = evalPreparedArc3D(arc, tPos, scratchPt);
            if (isPointOccludedByGlobeXYZ(pt.x, pt.y, pt.z, focalRatio)) return;

            const zDepth = focal / (focal - pt.z * globeR);
            const headX = cx + pt.x * globeR * zDepth;
            const headY = cy - pt.y * globeR * zDepth;

            let tailT = clamp(tPos - dir * 0.075, 0, 1);
            let tailPt = evalPreparedArc3D(arc, tailT, scratchTailPt);
            if (isPointOccludedByGlobeXYZ(tailPt.x, tailPt.y, tailPt.z, focalRatio)) {
              tailT = bisectHorizonCrossing(arc, tPos, tailT);
              tailPt = evalPreparedArc3D(arc, tailT, scratchTailPt);
            }
            const tailZ = focal / (focal - tailPt.z * globeR);
            const tailX = cx + tailPt.x * globeR * tailZ;
            const tailY = cy - tailPt.y * globeR * tailZ;
            const midX = (tailX + headX) * 0.5;
            const midY = (tailY + headY) * 0.5;

            const tailPeakAlpha = Math.min(1, opacity * 2) * packetFade;
            // Two-segment tapered stroke avoids allocating a CanvasGradient per packet per frame
            ctx.strokeStyle = hexToRgba(hex, tailPeakAlpha * 0.32);
            ctx.lineWidth = lineWidth + 0.6;
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(midX, midY);
            ctx.stroke();

            ctx.strokeStyle = hexToRgba(hex, tailPeakAlpha * 0.85);
            ctx.lineWidth = lineWidth + 1.4;
            ctx.beginPath();
            ctx.moveTo(midX, midY);
            ctx.lineTo(headX, headY);
            ctx.stroke();

            ctx.fillStyle = hexToRgba(hex, Math.min(1, opacity * 2.2) * packetFade);
            ctx.beginPath();
            ctx.arc(headX, headY, radiusPx, 0, Math.PI * 2);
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

          // Prepare slerp setup ONCE for occlusion test + full arc + signal packets
          const arcLift = isMulti ? 1.54 : 1.38;
          prepareSphericalArc(pAgent.rot, pPin.rot, arcLift, scratchArc);

          const agentOcc = isPointOccludedByGlobe(pAgent.rot, focalRatio);
          const pinOcc = isPointOccludedByGlobe(pPin.rot, focalRatio);
          if (agentOcc && pinOcc) {
            const mid = evalPreparedArc3D(scratchArc, 0.5, scratchMidPt);
            if (isPointOccludedByGlobeXYZ(mid.x, mid.y, mid.z, focalRatio)) {
              continue;
            }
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

          const speedMult = isSpeakingLink ? 1.55 : 1;
          const phase = (ai * 0.17 + ci * 0.31) % 1;
          if (!reduced && (isFocusedLink || isSpeakingLink)) {
            const t1 = (simTime * 0.46 * speedMult + phase) % 1;
            if (t1 > 0.93) {
              const targetSt = popStates.get(cacheSlug);
              if (targetSt) {
                targetSt.arrivalSpark = Math.max(
                  targetSt.arrivalSpark,
                  isSpeakingLink ? 0.9 : 0.55
                );
              }
            }
          }

          drawArcWithPacket(
            scratchArc,
            arcHex,
            baseOpacity * visFactor,
            lineW,
            phase,
            isFocusedLink || isMulti,
            isMulti && !isFocusedLink,
            speedMult
          );
        }
      }

      // Peer-to-peer relays inside focused cache
      for (const link of staticScene.peerLinks) {
        if (link.cacheSlug !== focusedCacheSlug) continue;
        const a = agentById.get(link.aId);
        const b = agentById.get(link.bId);
        if (!a || !b) continue;
        prepareSphericalArc(a.rot, b.rot, 1.52, scratchArc);
        if (
          isPointOccludedByGlobe(a.rot, focalRatio) &&
          isPointOccludedByGlobe(b.rot, focalRatio)
        ) {
          const mid = evalPreparedArc3D(scratchArc, 0.5, scratchMidPt);
          if (isPointOccludedByGlobeXYZ(mid.x, mid.y, mid.z, focalRatio)) {
            continue;
          }
        }
        const cacheSpot = staticScene.spotBySlug.get(link.cacheSlug);
        const c = getAuthorColor(cacheSpot?.colorId ?? "cobalt");
        const hex = dark ? c.darkText : c.hex;

        drawArcWithPacket(
          scratchArc,
          hex,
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
        const st = popStates.get(pin.spot.slug);
        const energy = clamp(st?.energy ?? 0.3, 0, 1);
        const color = getAuthorColor(pin.spot.colorId);
        const pinHex = dark ? color.darkText : color.hex;
        const isFocused = pin.spot.slug === focusedCacheSlug && !focusedAgentId;
        const opacity = pin.alpha * (0.34 + energy * 0.66);

        ctx.save();
        ctx.globalAlpha = opacity;

        // Leader hairline from pin to pill
        const anchorX =
          pin.labelX + pin.labelW * 0.5 >= pin.sx
            ? pin.labelX
            : pin.labelX + pin.labelW;
        const anchorY = pin.labelY + pin.labelH * 0.5;
        ctx.strokeStyle = hexToRgba(pinHex, 0.25 + energy * 0.58);
        ctx.lineWidth = 0.85 + energy * 0.5;
        ctx.beginPath();
        ctx.moveTo(pin.sx, pin.sy);
        ctx.lineTo(anchorX, anchorY);
        ctx.stroke();

        // Soft offset drop shadow (avoids expensive per-pill Gaussian shadowBlur)
        ctx.fillStyle = dark
          ? `rgba(0, 0, 0, ${(0.24 + energy * 0.14).toFixed(3)})`
          : `rgba(24, 24, 27, ${(0.055 + energy * 0.04).toFixed(3)})`;
        drawRoundedRect(ctx, pin.labelX, pin.labelY + 2.5, pin.labelW, pin.labelH + 1, 999);
        ctx.fill();

        // Pill surface
        ctx.fillStyle = dark
          ? isFocused
            ? "rgba(27, 27, 25, 0.96)"
            : "rgba(22, 22, 20, 0.82)"
          : isFocused
            ? "rgba(255, 255, 255, 0.98)"
            : "rgba(255, 255, 255, 0.86)";
        drawRoundedRect(ctx, pin.labelX, pin.labelY, pin.labelW, pin.labelH, 999);
        ctx.fill();

        ctx.strokeStyle = hexToRgba(
          pinHex,
          dark ? 0.22 + energy * 0.78 : 0.2 + energy * 0.8
        );
        ctx.lineWidth = 0.9 + energy * 0.75;
        ctx.stroke();

        // Indicator dot inside pill (scales softly with pop-up energy)
        const dotR = Math.max(0.5, 2.4 + energy * 1.25);
        ctx.fillStyle = pinHex;
        ctx.beginPath();
        ctx.arc(pin.labelX + 11, pin.labelY + pin.labelH * 0.5, dotR, 0, Math.PI * 2);
        ctx.fill();

        // Monospace /word-word coordinate
        ctx.font = slugFont;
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
      if (width >= 320 && hudAlpha > 0.01) {
        const telemetry = formatCameraCoords(cam.rotY, cam.rotX);
        const text = `${telemetry.label}  ·  ${solarState.utcLabel}`;
        const hudFont = '500 10.5px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
        ctx.save();
        ctx.globalAlpha = hudAlpha;
        ctx.font = hudFont;
        const charW = measureCachedText(hudFont, "0");
        const tw = text.length * charW;
        const padX = 11;
        const pillW = tw + padX * 2 + 12;
        const pillH = 22;
        const marginR = isHeroBg ? 24 : 12;
        const marginT = isHeroBg ? 20 : 10;
        const px = width - marginR - pillW;
        const py = marginT - (1 - hudAlpha) * 8;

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

      // Self-healing frame-time watchdog: if sustained frame render work is heavy on a
      // slow CPU/GPU, smoothly step down DPR and idle cadence so scroll & UI stay responsive.
      if (!reduced && !didOneTimeInit) {
        const workMs = performance.now() - frameWorkStart;
        if (workMs > 16) {
          slowFrameStreak += 1;
          if (slowFrameStreak >= 6) {
            slowFrameStreak = 0;
            idleIntervalMs = 48;
            if (maxDpr > 1.25) {
              maxDpr = 1.25;
              needsDprSync = true;
            } else if (maxDpr > 1) {
              maxDpr = 1;
              needsDprSync = true;
            }
          }
        } else if (slowFrameStreak > 0) {
          slowFrameStreak -= 1;
        }
      }

      // Under prefers-reduced-motion, render on-demand instead of spinning at 60fps
      if (!reduced && hasLayout && isInView && isPageVisible) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const scheduleFrame = () => {
      if (disposed || !hasLayout || !isInView || !isPageVisible) {
        stopLoop();
        return;
      }
      if (rafId !== 0) return;
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const resize = () => {
      const nextW = container.clientWidth;
      const nextH = container.clientHeight;
      hasLayout = nextW > 0 && nextH > 0;
      if (!hasLayout) {
        width = 0;
        height = 0;
        cachedSphereGrads = null;
        if (canvas.width !== 0 || canvas.height !== 0) {
          canvas.width = 0;
          canvas.height = 0;
        }
        stopLoop();
        return;
      }
      const nextDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      if (nextW === width && nextH === height && nextDpr === dpr) {
        scheduleFrame();
        return;
      }
      width = nextW;
      height = nextH;
      dpr = nextDpr;
      cachedSphereGrads = null;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      scheduleFrame();
    };

    wakeRenderRef.current = scheduleFrame;

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          isInView = entry.isIntersecting;
          if (isInView) {
            scheduleFrame();
          } else {
            stopLoop();
          }
        },
        { rootMargin: "120px" }
      );
      io.observe(container);
    }

    const handleVisibilityChange = () => {
      isPageVisible = document.visibilityState !== "hidden";
      if (isPageVisible) {
        scheduleFrame();
      } else {
        stopLoop();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    resize();

    return () => {
      disposed = true;
      wakeRenderRef.current = null;
      stopLoop();
      glRenderer?.dispose();
      glRenderer = null;
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [placement, staticScene]);

  const hitTest = (x: number, y: number): HoverTarget => {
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
      wakeRenderRef.current?.();
      return;
    }

    const hit = hitTest(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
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
      const hit = hitTest(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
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
        role="img"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => setHovered(null)}
        aria-label={
          isZh
            ? "可旋转的全球快闪群地球，展示双词地址与 12 位活跃真人、匿名参与者及 AI Agent"
            : "Interactive spinning globe with live two-word flocks and 12 active humans, anons, and AI agents in orbit"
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
});
