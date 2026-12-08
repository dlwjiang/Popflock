import { geoEquirectangular, geoPath } from "d3-geo";
import type {
  Feature,
  FeatureCollection,
  Geometry,
  MultiLineString,
} from "geojson";
import type { Vec3 } from "./globe-data";

export const MAX_WEBGL_PINS = 6;

export interface WebGLPinSurfaceUniform {
  world: Vec3;
  alpha: number;
  r: number;
  g: number;
  b: number;
  outerPoolRad: number;
  innerPoolRad: number;
  outerPoolAlpha: number;
  innerPoolAlpha: number;
  shockRad: number;
  shockAlpha: number;
  shockWidthCss: number;
  ring0Rad: number;
  ring0Alpha: number;
  ring1Rad: number;
  ring1Alpha: number;
  ringWidthCss: number;
}

export interface WebGLGlobeRenderParams {
  width: number;
  height: number;
  dpr: number;
  cx: number;
  cy: number;
  sphereVisR: number;
  globeR: number;
  focalRatio: number;
  cosY: number;
  sinY: number;
  cosX: number;
  sinX: number;
  dark: boolean;
  sphereAlpha: number;
  cartoAlpha: number;
  sunVec: Vec3;
  pins: readonly WebGLPinSurfaceUniform[];
}

export interface WebGLBlitRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WebGLGlobeSphereRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly isLost: boolean;
  render(params: WebGLGlobeRenderParams): WebGLBlitRect | null;
  dispose(): void;
}

interface CartoAtlasGeometry {
  worldLand: Feature | FeatureCollection<Geometry>;
  worldCoastline: MultiLineString;
  worldBorders: MultiLineString;
}

function bakeCartographyAtlas(
  geom: CartoAtlasGeometry,
  texWidth: number
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;

  const texHeight = texWidth >> 1;
  const canvas = document.createElement("canvas");
  canvas.width = texWidth;
  canvas.height = texHeight;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  // Opaque black base (A = 255 everywhere so premultiplied alpha never alters RGB channels)
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, texWidth, texHeight);

  const proj = geoEquirectangular()
    .scale(texWidth / (Math.PI * 2))
    .translate([texWidth * 0.5, texHeight * 0.5])
    .precision(0.25);
  const path = geoPath(proj, ctx);

  // Additive RGB channel packing:
  // R = anti-aliased land fill, G = coastline hairline, B = internal country borders
  ctx.globalCompositeOperation = "lighter";

  // R channel: matte landmass silhouette
  ctx.fillStyle = "#ff0000";
  ctx.beginPath();
  path(geom.worldLand);
  ctx.fill();

  // G channel: crisp Natural Earth coastlines
  ctx.strokeStyle = "#00ff00";
  ctx.lineWidth = Math.max(1.4, texWidth / 1150);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  path(geom.worldCoastline);
  ctx.stroke();

  // B channel: whisper-faint internal country borders
  ctx.strokeStyle = "#0000ff";
  ctx.lineWidth = Math.max(1.0, texWidth / 1750);
  ctx.lineJoin = "round";
  ctx.beginPath();
  path(geom.worldBorders);
  ctx.stroke();

  return canvas;
}

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

// Unit quad [0,1]^2 mapped to the tight screen-space bounding box of the globe
uniform vec4 uQuadNdc; // xy = min NDC, zw = max NDC

void main() {
  int id = gl_VertexID;
  float ux = (id == 1 || id == 2 || id == 5) ? 1.0 : 0.0;
  float uy = (id == 2 || id == 4 || id == 5) ? 1.0 : 0.0;
  vec2 ndc = mix(uQuadNdc.xy, uQuadNdc.zw, vec2(ux, uy));
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

#define MAX_PINS ${MAX_WEBGL_PINS}
#define PI 3.14159265358979323846
#define TWO_PI 6.28318530717958647692
#define RAD2DEG 57.29577951308232

uniform sampler2D uCartoMap;
uniform vec2 uViewport;      // CSS width, height
uniform float uDpr;
uniform vec2 uCenter;        // CSS cx, cy
uniform float uSphereVisR;   // CSS visual radius
uniform float uGlobeR;       // CSS sphere projection radius
uniform float uFocalRatio;   // D = 4.5
uniform vec4 uCamTrig;       // cosY, sinY, cosX, sinX
uniform float uDark;         // 0.0 or 1.0
uniform float uSphereAlpha;
uniform float uCartoAlpha;
uniform vec3 uSunVec;        // World-space unit subsolar vector

uniform vec4 uPinWorld[MAX_PINS];  // xyz = unit world pos, w = pin alpha
uniform vec4 uPinColor[MAX_PINS];  // rgb = color (0..1), w = ringWidthCss
uniform vec4 uPinPools[MAX_PINS];  // outerRad, innerRad, outerAlpha, innerAlpha
uniform vec4 uPinShock[MAX_PINS];  // shockRad, shockAlpha, shockWidthCss, 0
uniform vec4 uPinRings[MAX_PINS];  // ring0Rad, ring0Alpha, ring1Rad, ring1Alpha

out vec4 fragColor;

// Exact Canvas2D two-circle radial gradient parameter t in [0, 1]
float radialGradT(vec2 p, vec2 c0, float r0, vec2 c1, float r1) {
  vec2 d = c1 - c0;
  float dr = r1 - r0;
  vec2 f = p - c0;
  float a = dot(d, d) - dr * dr;
  float b = dot(f, d) + r0 * dr;
  float c = dot(f, f) - r0 * r0;
  float disc = max(0.0, b * b - a * c);
  float t = (b - sqrt(disc)) / a;
  return clamp(t, 0.0, 1.0);
}

vec3 mix3(vec3 c0, vec3 c1, vec3 c2, float mid, float t) {
  return (t < mid)
    ? mix(c0, c1, t / mid)
    : mix(c1, c2, (t - mid) / (1.0 - mid));
}

vec4 mix3rgba(vec4 c0, vec4 c1, vec4 c2, float mid, float t) {
  return (t < mid)
    ? mix(c0, c1, t / mid)
    : mix(c1, c2, (t - mid) / (1.0 - mid));
}

vec3 blendOver(vec3 dst, vec3 src, float a) {
  return mix(dst, src, clamp(a, 0.0, 1.0));
}

void main() {
  // Exact Canvas2D CSS coordinates (origin top-left, +Y down)
  float sx = gl_FragCoord.x / uDpr;
  float sy = uViewport.y - (gl_FragCoord.y / uDpr);
  vec2 offsetCss = vec2(sx - uCenter.x, sy - uCenter.y);
  float distCss = length(offsetCss);

  // Outer clip + Fresnel rim reach (3.0 CSS px margin guarantees no active 2x2 quad touches discard)
  if (distCss > uSphereVisR + 3.0) {
    discard;
  }

  float sphereMask = 1.0 - smoothstep(uSphereVisR - 0.65, uSphereVisR + 0.65, distCss);
  float rimMask = 1.0 - smoothstep(0.32, 1.12, abs(distCss - uSphereVisR));

  vec3 rimColor = mix(vec3(24.0 / 255.0, 24.0 / 255.0, 27.0 / 255.0), vec3(1.0), uDark);
  float rimAlpha = mix(0.16, 0.18, uDark) * rimMask;

  // Normalized screen coords in sphereVisR units for radial gradients
  vec2 sp = offsetCss / max(uSphereVisR, 1.0);

  // Exact perspective ray-sphere intersection matching project(rotatePoint(p, rotY, rotX))
  float uProj = offsetCss.x / max(uGlobeR, 1.0);
  float vProj = -offsetCss.y / max(uGlobeR, 1.0);
  float r2 = uProj * uProj + vProj * vProj;
  float D = uFocalRatio;
  float D2 = D * D;
  float disc = max(0.0, D2 - r2 * (D2 - 1.0));
  float tHit = (D2 - sqrt(disc)) / (r2 + D2);
  vec3 pCam = vec3(tHit * uProj, tHit * vProj, D * (1.0 - tHit));

  // Inverse camera rotation: R_Y(-rotY) * R_X(-rotX) * pCam -> unit world vector pWorld
  float cosY = uCamTrig.x;
  float sinY = uCamTrig.y;
  float cosX = uCamTrig.z;
  float sinX = uCamTrig.w;
  float yw = pCam.y * cosX + pCam.z * sinX;
  float z1 = -pCam.y * sinX + pCam.z * cosX;
  float xw = pCam.x * cosY - z1 * sinY;
  float zw = pCam.x * sinY + z1 * cosY;
  vec3 pWorld = normalize(vec3(xw, yw, zw));

  // World-space Jacobian computed once in uniform control flow (avoids derivatives inside loops)
  vec3 dpDx = dFdx(pWorld);
  vec3 dpDy = dFdy(pWorld);

  // Spherical coordinates
  float lat = asin(clamp(pWorld.y, -1.0, 1.0));
  float lon = atan(pWorld.x, pWorld.z);

  // Seam-free equirectangular UVs + derivatives across +/-180 deg antimeridian
  float uA = fract(lon / TWO_PI + 0.5);
  float uB = fract(lon / TWO_PI);
  vec2 duA = vec2(dFdx(uA), dFdy(uA));
  vec2 duB = vec2(dFdx(uB), dFdy(uB));
  vec2 du = (abs(duA.x) + abs(duA.y) < abs(duB.x) + abs(duB.y)) ? duA : duB;
  float vTex = clamp(0.5 - lat / PI, 0.0005, 0.9995);
  vec2 dv = vec2(dFdx(vTex), dFdy(vTex));

  // 1. Base sphere radial gradient
  float tSphere = radialGradT(sp, vec2(-0.34, -0.36), 0.08, vec2(0.0), 1.0);
  vec3 baseLight = mix3(
    vec3(251.0, 250.0, 247.0) / 255.0,
    vec3(242.0, 239.0, 231.0) / 255.0,
    vec3(226.0, 220.0, 208.0) / 255.0,
    0.64,
    tSphere
  );
  vec3 baseDark = mix3(
    vec3(35.0, 39.0, 36.0) / 255.0,
    vec3(21.0, 23.0, 22.0) / 255.0,
    vec3(11.0, 13.0, 13.0) / 255.0,
    0.62,
    tSphere
  );
  vec3 col = mix(baseLight, baseDark, uDark);

  // 2. Satin ocean specular sheen (underneath landmasses)
  float tSheen = radialGradT(sp, vec2(-0.38, -0.40), 0.02, vec2(-0.25, -0.26), 0.72);
  vec4 sheenLight = mix3rgba(
    vec4(1.0, 1.0, 1.0, 0.62),
    vec4(1.0, 1.0, 1.0, 0.20),
    vec4(1.0, 1.0, 1.0, 0.0),
    0.45,
    tSheen
  );
  vec4 sheenDark = mix3rgba(
    vec4(186.0 / 255.0, 214.0 / 255.0, 1.0, 0.11),
    vec4(147.0 / 255.0, 197.0 / 255.0, 253.0 / 255.0, 0.035),
    vec4(0.0, 0.0, 0.0, 0.0),
    0.48,
    tSheen
  );
  vec4 sheen = mix(sheenLight, sheenDark, uDark);
  col = blendOver(col, sheen.rgb, sheen.a);

  // Cartographic overlay composited at uCartoAlpha
  vec3 cartoCol = col;

  // 3. Analytic 30x20 graticule + dashed Equator & Tropics
  float lonDeg = lon * RAD2DEG;
  float latDeg = lat * RAD2DEG;
  float dLonDeg = max(1e-4, length(du) * 360.0);
  float dLatDeg = max(1e-4, length(dv) * 180.0);

  float distLon30 = abs(mod(lonDeg + 15.0, 30.0) - 15.0);
  float distLat20 = abs(mod(latDeg + 10.0, 20.0) - 10.0);
  float halfWGratLon = 0.375 * uDpr * dLonDeg;
  float halfWGratLat = 0.375 * uDpr * dLatDeg;
  float merLine = (1.0 - smoothstep(halfWGratLon * 0.45, halfWGratLon + 0.65 * dLonDeg, distLon30))
    * (1.0 - smoothstep(79.0, 82.0, abs(latDeg)));
  float parLine = 1.0 - smoothstep(halfWGratLat * 0.45, halfWGratLat + 0.65 * dLatDeg, distLat20);
  float gratMask = max(merLine, parLine);
  vec3 gratRgb = mix(vec3(24.0 / 255.0, 24.0 / 255.0, 27.0 / 255.0), vec3(1.0), uDark);
  cartoCol = blendOver(cartoCol, gratRgb, gratMask * mix(0.048, 0.044, uDark));

  // Special parallels: Equator (0) & Tropics (+/-23.44) dashed [3, 5]
  float distSpec = min(abs(latDeg), min(abs(latDeg - 23.44), abs(latDeg + 23.44)));
  float halfWSpec = 0.425 * uDpr * dLatDeg;
  float specLine = 1.0 - smoothstep(halfWSpec * 0.45, halfWSpec + 0.65 * dLatDeg, distSpec);
  float dashPhase = mod(lon * cos(lat) * uGlobeR, 8.0);
  float dashMask = smoothstep(0.0, 0.45, dashPhase) * (1.0 - smoothstep(2.65, 3.2, dashPhase));
  cartoCol = blendOver(cartoCol, gratRgb, specLine * dashMask * 0.095);

  // 4. Sample baked Natural Earth cartography (R=land, G=coast, B=borders)
  vec3 cartoSample = textureGrad(uCartoMap, vec2(uA, vTex), vec2(du.x, dv.x), vec2(du.y, dv.y)).rgb;
  float landMask = clamp(cartoSample.r, 0.0, 1.0);
  float coastMask = clamp(cartoSample.g, 0.0, 1.0);
  float borderMask = clamp(cartoSample.b, 0.0, 1.0);

  // Soft coastal shelf halo via mipmap-filtered coastline channel
  float shelfBlur = textureLod(uCartoMap, vec2(uA, vTex), 2.1).g;
  float shelfMask = clamp(shelfBlur * 2.15, 0.0, 1.0) * (1.0 - landMask * 0.55);
  vec3 shelfRgb = mix(
    vec3(24.0 / 255.0, 24.0 / 255.0, 27.0 / 255.0),
    vec3(147.0 / 255.0, 197.0 / 255.0, 253.0 / 255.0),
    uDark
  );
  cartoCol = blendOver(cartoCol, shelfRgb, shelfMask * mix(0.045, 0.075, uDark));

  // 5. Matte landmasses + masked micro-dot stipple grain
  float tLand = radialGradT(sp, vec2(-0.36, -0.38), 0.05, vec2(0.0), 1.04);
  vec3 landLight = mix3(
    vec3(222.0, 216.0, 202.0) / 255.0,
    vec3(207.0, 200.0, 183.0) / 255.0,
    vec3(186.0, 178.0, 159.0) / 255.0,
    0.62,
    tLand
  );
  vec3 landDark = mix3(
    vec3(61.0, 65.0, 59.0) / 255.0,
    vec3(44.0, 47.0, 43.0) / 255.0,
    vec3(28.0, 30.0, 28.0) / 255.0,
    0.62,
    tLand
  );
  vec3 landRgb = mix(landLight, landDark, uDark);

  vec2 tilePos = mod(vec2(sx, sy), 6.0);
  float stippleDot = 1.0 - smoothstep(0.42, 0.92, length(tilePos - vec2(1.5, 1.5)));
  vec3 stippleRgb = mix(
    vec3(39.0 / 255.0, 39.0 / 255.0, 42.0 / 255.0),
    vec3(244.0 / 255.0, 244.0 / 255.0, 238.0 / 255.0),
    uDark
  );
  landRgb = blendOver(landRgb, stippleRgb, stippleDot * mix(0.085, 0.09, uDark));
  cartoCol = blendOver(cartoCol, landRgb, landMask);

  // 6. Internal country borders & crisp hairline coastlines
  vec3 borderRgb = mix(
    vec3(39.0 / 255.0, 39.0 / 255.0, 42.0 / 255.0),
    vec3(244.0 / 255.0, 244.0 / 255.0, 238.0 / 255.0),
    uDark
  );
  cartoCol = blendOver(cartoCol, borderRgb, borderMask * mix(0.095, 0.085, uDark));
  cartoCol = blendOver(cartoCol, borderRgb, coastMask * 0.25);

  // 7. Real-time Solar Terminator (3 soft spherical twilight bands + warm dusk line)
  float sunDot = dot(pWorld, uSunVec);
  float dSun = max(1e-4, abs(dot(dpDx, uSunVec)) + abs(dot(dpDy, uSunVec)));
  vec3 nightRgb = mix(
    vec3(24.0 / 255.0, 34.0 / 255.0, 56.0 / 255.0),
    vec3(7.0 / 255.0, 10.0 / 255.0, 18.0 / 255.0),
    uDark
  );
  float bandOuter = 1.0 - smoothstep(0.10453 - dSun * 1.5, 0.10453 + dSun * 1.5, sunDot);
  float bandCivil = 1.0 - smoothstep(-dSun * 1.5, dSun * 1.5, sunDot);
  float bandDeep = 1.0 - smoothstep(-0.12187 - dSun * 1.5, -0.12187 + dSun * 1.5, sunDot);
  cartoCol = blendOver(cartoCol, nightRgb, bandOuter * mix(0.035, 0.11, uDark));
  cartoCol = blendOver(cartoCol, nightRgb, bandCivil * mix(0.052, 0.16, uDark));
  cartoCol = blendOver(cartoCol, nightRgb, bandDeep * mix(0.055, 0.18, uDark));

  float duskHalfW = 1.1 * uDpr * dSun;
  float duskLine = 1.0 - smoothstep(duskHalfW * 0.35, duskHalfW + dSun, abs(sunDot));
  vec3 duskRgb = mix(
    vec3(217.0 / 255.0, 119.0 / 255.0, 6.0 / 255.0),
    vec3(251.0 / 255.0, 146.0 / 255.0, 60.0 / 255.0),
    uDark
  );
  cartoCol = blendOver(cartoCol, duskRgb, duskLine * mix(0.10, 0.16, uDark));

  // 8. Analytic perspective-wrapped pin light pools, ignition shockwaves & sonar ripples
  for (int i = 0; i < MAX_PINS; i++) {
    vec4 pw = uPinWorld[i];
    if (pw.w <= 0.04) continue;
    float dPin = dot(pWorld, pw.xyz);
    // Max shockwave radius is ~12 deg (cos(13.5 deg) ~= 0.972); fast-skip distant pixels
    if (dPin < 0.95) continue;

    float ang = acos(clamp(dPin, -1.0, 1.0));
    float sinAng = max(1e-4, sqrt(max(0.0, 1.0 - dPin * dPin)));
    float dAng = max(1e-5, (abs(dot(dpDx, pw.xyz)) + abs(dot(dpDy, pw.xyz))) / sinAng);
    vec3 pinRgb = uPinColor[i].rgb;
    vec4 pools = uPinPools[i];

    // Outer & inner ground light pools
    if (pools.z > 0.002) {
      float outerMask = 1.0 - smoothstep(pools.x - dAng, pools.x + dAng, ang);
      cartoCol = blendOver(cartoCol, pinRgb, outerMask * pools.z);
    }
    if (pools.w > 0.002) {
      float innerMask = 1.0 - smoothstep(pools.y - dAng, pools.y + dAng, ang);
      cartoCol = blendOver(cartoCol, pinRgb, innerMask * pools.w);
    }

    // Pop-up ignition shockwave ring
    vec4 shock = uPinShock[i];
    if (shock.y > 0.005) {
      float halfSW = 0.5 * shock.z * uDpr * dAng;
      float shockMask = 1.0 - smoothstep(halfSW * 0.45, halfSW + dAng, abs(ang - shock.x));
      cartoCol = blendOver(cartoCol, pinRgb, shockMask * shock.y);
    }

    // Steady curved sonar ripples (up to 2)
    vec4 rings = uPinRings[i];
    float halfRW = 0.5 * uPinColor[i].w * uDpr * dAng;
    if (rings.y > 0.01) {
      float r0Mask = 1.0 - smoothstep(halfRW * 0.45, halfRW + dAng, abs(ang - rings.x));
      cartoCol = blendOver(cartoCol, pinRgb, r0Mask * rings.y);
    }
    if (rings.w > 0.01) {
      float r1Mask = 1.0 - smoothstep(halfRW * 0.45, halfRW + dAng, abs(ang - rings.z));
      cartoCol = blendOver(cartoCol, pinRgb, r1Mask * rings.w);
    }
  }

  // 9. Atmospheric inner limb shade
  float tLimb = radialGradT(sp, vec2(-0.28, -0.30), 0.45, vec2(0.0), 1.0);
  vec4 limbLight = mix3rgba(
    vec4(1.0, 1.0, 1.0, 0.18),
    vec4(24.0 / 255.0, 24.0 / 255.0, 27.0 / 255.0, 0.0),
    vec4(37.0 / 255.0, 99.0 / 255.0, 235.0 / 255.0, 0.09),
    0.78,
    tLimb
  );
  vec4 limbDark = mix3rgba(
    vec4(1.0, 1.0, 1.0, 0.04),
    vec4(0.0, 0.0, 0.0, 0.0),
    vec4(147.0 / 255.0, 197.0 / 255.0, 253.0 / 255.0, 0.14),
    0.75,
    tLimb
  );
  vec4 limb = mix(limbLight, limbDark, uDark);
  cartoCol = blendOver(cartoCol, limb.rgb, limb.a);

  // Blend cartography onto base ocean sphere at uCartoAlpha
  vec3 sphereRgb = mix(col, cartoCol, clamp(uCartoAlpha, 0.0, 1.0));

  // Composite crisp Fresnel rim highlight over the sphere edge (premultiplied RGBA)
  float bodyA = sphereMask * uSphereAlpha;
  float rimA = rimAlpha * uSphereAlpha;
  float outA = rimA + bodyA * (1.0 - rimA);
  if (outA <= 0.001) {
    discard;
  }
  vec3 outPremul = rimColor * rimA + sphereRgb * bodyA * (1.0 - rimA);
  fragColor = vec4(outPremul, outA);
}
`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string
): WebGLProgram | null {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  if (!vert) return null;
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!frag) {
    gl.deleteShader(vert);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

/**
 * Create a GPU-accelerated WebGL2 planet sphere renderer that renders the globe
 * ocean, graticule, Natural Earth continents/coastlines/borders, solar terminator,
 * and perspective-wrapped pin light pools/shockwaves/sonar in a single draw call.
 * Returns `null` if WebGL2 is unavailable so callers cleanly fall back to Canvas2D.
 */
export function createWebGLGlobeSphereRenderer(
  geom: CartoAtlasGeometry,
  preferHiRes: boolean
): WebGLGlobeSphereRenderer | null {
  if (typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      failIfMajorPerformanceCaveat: true,
      powerPreference: "low-power",
    });
  } catch {
    return null;
  }
  if (!gl) return null;

  const program = createProgram(gl, VERTEX_SHADER_SRC, FRAGMENT_SHADER_SRC);
  if (!program) return null;

  const maxTexSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048;
  const candidateWidths = (preferHiRes ? [4096, 2048, 1024] : [2048, 1024]).filter(
    (w) => w <= maxTexSize
  );
  if (candidateWidths.length === 0) {
    gl.deleteProgram(program);
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  const vao = gl.createVertexArray();
  const texture = gl.createTexture();
  if (!vao || !texture) {
    if (vao) gl.deleteVertexArray(vao);
    if (texture) gl.deleteTexture(texture);
    gl.deleteProgram(program);
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  let uploaded = false;
  for (const texWidth of candidateWidths) {
    const atlas = bakeCartographyAtlas(geom, texWidth);
    if (!atlas) continue;

    // Drain any prior GL errors before testing texture allocation / mipmap creation
    while (gl.getError() !== gl.NO_ERROR) {
      // clear queue
    }

    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
      const uploadErr = gl.getError();
      if (uploadErr === gl.NO_ERROR) {
        gl.generateMipmap(gl.TEXTURE_2D);
        if (gl.getError() === gl.NO_ERROR) {
          uploaded = true;
        }
      }
    } catch {
      uploaded = false;
    } finally {
      // Release the temporary CPU backing store immediately after GPU upload
      atlas.width = 0;
      atlas.height = 0;
    }

    if (uploaded) break;
  }

  if (!uploaded) {
    gl.deleteTexture(texture);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  const loc = {
    quadNdc: gl.getUniformLocation(program, "uQuadNdc"),
    cartoMap: gl.getUniformLocation(program, "uCartoMap"),
    viewport: gl.getUniformLocation(program, "uViewport"),
    dpr: gl.getUniformLocation(program, "uDpr"),
    center: gl.getUniformLocation(program, "uCenter"),
    sphereVisR: gl.getUniformLocation(program, "uSphereVisR"),
    globeR: gl.getUniformLocation(program, "uGlobeR"),
    focalRatio: gl.getUniformLocation(program, "uFocalRatio"),
    camTrig: gl.getUniformLocation(program, "uCamTrig"),
    dark: gl.getUniformLocation(program, "uDark"),
    sphereAlpha: gl.getUniformLocation(program, "uSphereAlpha"),
    cartoAlpha: gl.getUniformLocation(program, "uCartoAlpha"),
    sunVec: gl.getUniformLocation(program, "uSunVec"),
    pinWorld: gl.getUniformLocation(program, "uPinWorld[0]"),
    pinColor: gl.getUniformLocation(program, "uPinColor[0]"),
    pinPools: gl.getUniformLocation(program, "uPinPools[0]"),
    pinShock: gl.getUniformLocation(program, "uPinShock[0]"),
    pinRings: gl.getUniformLocation(program, "uPinRings[0]"),
  };

  // Reusable packed typed arrays for zero-GC per-frame uniform uploads
  const pinWorldArr = new Float32Array(MAX_WEBGL_PINS * 4);
  const pinColorArr = new Float32Array(MAX_WEBGL_PINS * 4);
  const pinPoolsArr = new Float32Array(MAX_WEBGL_PINS * 4);
  const pinShockArr = new Float32Array(MAX_WEBGL_PINS * 4);
  const pinRingsArr = new Float32Array(MAX_WEBGL_PINS * 4);

  gl.useProgram(program);
  gl.bindVertexArray(vao);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(loc.cartoMap, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);

  let contextLost = false;
  let lastPixW = 0;
  let lastPixH = 0;

  const handleContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  canvas.addEventListener("webglcontextlost", handleContextLost, false);

  return {
    canvas,
    get isLost() {
      return contextLost || gl!.isContextLost();
    },
    render(params: WebGLGlobeRenderParams): WebGLBlitRect | null {
      if (contextLost || gl!.isContextLost()) {
        contextLost = true;
        return null;
      }

      const { width, height, dpr, cx, cy, sphereVisR } = params;
      const pixW = Math.round(width * dpr);
      const pixH = Math.round(height * dpr);
      if (pixW <= 0 || pixH <= 0) return null;

      if (pixW !== lastPixW || pixH !== lastPixH) {
        canvas.width = pixW;
        canvas.height = pixH;
        lastPixW = pixW;
        lastPixH = pixH;
        gl!.viewport(0, 0, pixW, pixH);
      }

      // Compute tight visible CSS bounding box for the sphere + Fresnel rim
      const pad = 3;
      const minX = Math.max(0, Math.floor(cx - sphereVisR - pad));
      const minY = Math.max(0, Math.floor(cy - sphereVisR - pad));
      const maxX = Math.min(width, Math.ceil(cx + sphereVisR + pad));
      const maxY = Math.min(height, Math.ceil(cy + sphereVisR + pad));
      const boxW = maxX - minX;
      const boxH = maxY - minY;
      if (boxW <= 0 || boxH <= 0) return null;

      // Convert CSS bounding box to WebGL NDC [-1, 1] (remember WebGL +Y is up)
      const ndcMinX = (minX / width) * 2 - 1;
      const ndcMaxX = (maxX / width) * 2 - 1;
      const ndcMinY = 1 - (maxY / height) * 2;
      const ndcMaxY = 1 - (minY / height) * 2;

      // Clear only the tight scissor region we're about to draw & blit
      const scX = Math.max(0, Math.floor(minX * dpr));
      const scY = Math.max(0, Math.floor((height - maxY) * dpr));
      const scW = Math.min(pixW - scX, Math.ceil(boxW * dpr) + 1);
      const scH = Math.min(pixH - scY, Math.ceil(boxH * dpr) + 1);

      gl!.enable(gl!.SCISSOR_TEST);
      gl!.scissor(scX, scY, scW, scH);
      gl!.clear(gl!.COLOR_BUFFER_BIT);

      gl!.useProgram(program);
      gl!.bindVertexArray(vao);
      gl!.uniform4f(loc.quadNdc, ndcMinX, ndcMinY, ndcMaxX, ndcMaxY);
      gl!.uniform2f(loc.viewport, width, height);
      gl!.uniform1f(loc.dpr, dpr);
      gl!.uniform2f(loc.center, cx, cy);
      gl!.uniform1f(loc.sphereVisR, sphereVisR);
      gl!.uniform1f(loc.globeR, params.globeR);
      gl!.uniform1f(loc.focalRatio, params.focalRatio);
      gl!.uniform4f(loc.camTrig, params.cosY, params.sinY, params.cosX, params.sinX);
      gl!.uniform1f(loc.dark, params.dark ? 1 : 0);
      gl!.uniform1f(loc.sphereAlpha, params.sphereAlpha);
      gl!.uniform1f(loc.cartoAlpha, params.cartoAlpha);
      gl!.uniform3f(loc.sunVec, params.sunVec.x, params.sunVec.y, params.sunVec.z);

      const count = Math.min(params.pins.length, MAX_WEBGL_PINS);
      for (let i = 0; i < MAX_WEBGL_PINS; i++) {
        const off = i * 4;
        if (i < count) {
          const p = params.pins[i];
          pinWorldArr[off] = p.world.x;
          pinWorldArr[off + 1] = p.world.y;
          pinWorldArr[off + 2] = p.world.z;
          pinWorldArr[off + 3] = p.alpha;

          pinColorArr[off] = p.r;
          pinColorArr[off + 1] = p.g;
          pinColorArr[off + 2] = p.b;
          pinColorArr[off + 3] = p.ringWidthCss;

          pinPoolsArr[off] = p.outerPoolRad;
          pinPoolsArr[off + 1] = p.innerPoolRad;
          pinPoolsArr[off + 2] = p.outerPoolAlpha;
          pinPoolsArr[off + 3] = p.innerPoolAlpha;

          pinShockArr[off] = p.shockRad;
          pinShockArr[off + 1] = p.shockAlpha;
          pinShockArr[off + 2] = p.shockWidthCss;
          pinShockArr[off + 3] = 0;

          pinRingsArr[off] = p.ring0Rad;
          pinRingsArr[off + 1] = p.ring0Alpha;
          pinRingsArr[off + 2] = p.ring1Rad;
          pinRingsArr[off + 3] = p.ring1Alpha;
        } else {
          pinWorldArr[off + 3] = 0;
        }
      }

      gl!.uniform4fv(loc.pinWorld, pinWorldArr);
      gl!.uniform4fv(loc.pinColor, pinColorArr);
      gl!.uniform4fv(loc.pinPools, pinPoolsArr);
      gl!.uniform4fv(loc.pinShock, pinShockArr);
      gl!.uniform4fv(loc.pinRings, pinRingsArr);

      gl!.drawArrays(gl!.TRIANGLES, 0, 6);
      gl!.disable(gl!.SCISSOR_TEST);

      return { x: minX, y: minY, w: boxW, h: boxH };
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      if (gl && !gl.isContextLost()) {
        gl.deleteTexture(texture);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(program);
      }
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
