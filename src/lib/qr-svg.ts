import QRCode from "qrcode";

export type LeafSharpCorner = "br" | "bl" | "tr";

export interface QrFinderEye {
  x: number;
  y: number;
  sharpCorner: LeafSharpCorner;
  outerPath: string;
  innerPath: string;
}

export interface QrMatrixLayout {
  size: number;
  quietZone: number;
  viewBoxSize: number;
  dataPath: string;
  finders: readonly QrFinderEye[];
  badge: {
    x: number;
    y: number;
    cx: number;
    cy: number;
    span: number;
  };
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, "");
}

function roundedRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  rTL: number,
  rTR: number,
  rBR: number,
  rBL: number
): string {
  const x2 = x + w;
  const y2 = y + h;
  let d = `M${fmt(x + rTL)},${fmt(y)}`;
  d += `H${fmt(x2 - rTR)}`;
  if (rTR > 0) d += `Q${fmt(x2)},${fmt(y)} ${fmt(x2)},${fmt(y + rTR)}`;
  d += `V${fmt(y2 - rBR)}`;
  if (rBR > 0) d += `Q${fmt(x2)},${fmt(y2)} ${fmt(x2 - rBR)},${fmt(y2)}`;
  d += `H${fmt(x + rBL)}`;
  if (rBL > 0) d += `Q${fmt(x)},${fmt(y2)} ${fmt(x)},${fmt(y2 - rBL)}`;
  d += `V${fmt(y + rTL)}`;
  if (rTL > 0) d += `Q${fmt(x)},${fmt(y)} ${fmt(x + rTL)},${fmt(y)}`;
  d += "Z";
  return d;
}

function isInFinder(r: number, c: number, size: number): boolean {
  if (r < 7 && c < 7) return true;
  if (r < 7 && c >= size - 7) return true;
  if (r >= size - 7 && c < 7) return true;
  return false;
}

function buildLeafFinderEye(x: number, y: number, sharpCorner: LeafSharpCorner): QrFinderEye {
  const outerBig = 2.1;
  const outerTight = 0.55;
  const innerBig = 1.15;
  const innerTight = 0.35;

  const outerPath = roundedRectPath(
    x + 0.5,
    y + 0.5,
    6,
    6,
    outerBig,
    sharpCorner === "tr" ? outerTight : outerBig,
    sharpCorner === "br" ? outerTight : outerBig,
    sharpCorner === "bl" ? outerTight : outerBig
  );

  const innerPath = roundedRectPath(
    x + 2,
    y + 2,
    3,
    3,
    innerBig,
    sharpCorner === "tr" ? innerTight : innerBig,
    sharpCorner === "br" ? innerTight : innerBig,
    sharpCorner === "bl" ? innerTight : innerBig
  );

  return { x, y, sharpCorner, outerPath, innerPath };
}

/**
 * Generates Popflock's signature Windstream QR layout:
 * - Error Correction Level H (30% recovery) for a safe circular center portal
 * - Horizontal pill capsules fusing contiguous row runs (isolated modules become crisp dots)
 * - Stylized 3-corner leaf/teardrop finder eyes pointing inward toward the center portal
 * - Centered odd-span circular portal window aligned cleanly to the module grid
 */
export function buildPopflockQrLayout(value: string, quietZone = 2): QrMatrixLayout {
  const qr = QRCode.create(value, { errorCorrectionLevel: "H" });
  const size = qr.modules.size;
  const badgeSpan = size >= 33 ? 9 : size >= 25 ? 7 : 5;
  const badgeStart = Math.floor((size - badgeSpan) / 2);
  const badgeEnd = badgeStart + badgeSpan;

  const isInBadge = (r: number, c: number) =>
    r >= badgeStart && r < badgeEnd && c >= badgeStart && c < badgeEnd;

  const isData = (r: number, c: number): boolean => {
    if (r < 0 || c < 0 || r >= size || c >= size) return false;
    if (isInFinder(r, c, size) || isInBadge(r, c)) return false;
    return Boolean(qr.modules.get(r, c));
  };

  const padY = 0.11;
  const pillHeight = 1 - padY * 2; // 0.78
  const pillRadius = pillHeight / 2; // 0.39
  const parts: string[] = [];

  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!isData(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < size && isData(r, c)) c++;
      const runLen = c - start;
      // Single isolated dark modules become crisp circles (0.78 x 0.78);
      // multi-module horizontal runs fuse into sleek windstream pills.
      const padX = runLen === 1 ? padY : 0.07;
      const x = start + quietZone + padX;
      const y = r + quietZone + padY;
      const width = runLen - padX * 2;
      parts.push(
        roundedRectPath(x, y, width, pillHeight, pillRadius, pillRadius, pillRadius, pillRadius)
      );
    }
  }

  const badgeX = quietZone + badgeStart;
  const badgeY = quietZone + badgeStart;

  return {
    size,
    quietZone,
    viewBoxSize: size + quietZone * 2,
    dataPath: parts.join(""),
    finders: [
      buildLeafFinderEye(quietZone, quietZone, "br"),
      buildLeafFinderEye(quietZone + size - 7, quietZone, "bl"),
      buildLeafFinderEye(quietZone, quietZone + size - 7, "tr"),
    ],
    badge: {
      x: badgeX,
      y: badgeY,
      cx: badgeX + badgeSpan / 2,
      cy: badgeY + badgeSpan / 2,
      span: badgeSpan,
    },
  };
}
