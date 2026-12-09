import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PopflockQrCode } from "@/components/PopflockQrCode";
import { getSlugAccentColor } from "@/lib/colors";
import { buildPopflockQrLayout } from "@/lib/qr-svg";

describe("Popflock Windstream SVG QR layout", () => {
  it("builds valid windstream pill geometry, leaf finder eyes, and safe ECC-H center portal", () => {
    const samples = [
      "https://popflock.io/a",
      "https://popflock.theory-a.com/amber-otter",
      "https://popflock.theory-a.com/velvet-sparrow?from=stage&mode=live",
      "https://popflock.theory-a.com/amber-otter-cedar-fin-maple-harbor-crisp-lynx-velvet-pine-solar-kite",
    ];

    for (const url of samples) {
      const layout = buildPopflockQrLayout(url);
      expect(layout.size).toBeGreaterThanOrEqual(21);
      expect(layout.size % 2).toBe(1);
      expect(layout.quietZone).toBe(2);
      expect(layout.viewBoxSize).toBe(layout.size + 4);
      expect(layout.dataPath.startsWith("M")).toBe(true);
      expect(layout.dataPath.endsWith("Z")).toBe(true);
      expect(layout.dataPath.length).toBeGreaterThan(200);

      // Exactly 3 ISO leaf/teardrop finder eyes pointing inward toward the center portal
      expect(layout.finders.map((f) => ({ x: f.x, y: f.y, sharpCorner: f.sharpCorner }))).toEqual([
        { x: 2, y: 2, sharpCorner: "br" },
        { x: 2 + layout.size - 7, y: 2, sharpCorner: "bl" },
        { x: 2, y: 2 + layout.size - 7, sharpCorner: "tr" },
      ]);
      for (const eye of layout.finders) {
        expect(eye.outerPath.startsWith("M")).toBe(true);
        expect(eye.outerPath.endsWith("Z")).toBe(true);
        expect(eye.innerPath.startsWith("M")).toBe(true);
        expect(eye.innerPath.endsWith("Z")).toBe(true);
      }

      // Portal badge is odd-span, centered, covers < 10% of matrix (well within ECC-H 30%),
      // and never overlaps any 7x7 finder eye.
      expect(layout.badge.span % 2).toBe(1);
      expect(layout.badge.cx).toBeCloseTo(layout.badge.x + layout.badge.span / 2);
      expect(layout.badge.cy).toBeCloseTo(layout.badge.y + layout.badge.span / 2);
      const coverage = (layout.badge.span * layout.badge.span) / (layout.size * layout.size);
      expect(coverage).toBeLessThan(0.1);

      const badgeRight = layout.badge.x + layout.badge.span;
      const badgeBottom = layout.badge.y + layout.badge.span;
      for (const eye of layout.finders) {
        const overlaps =
          layout.badge.x < eye.x + 7 &&
          badgeRight > eye.x &&
          layout.badge.y < eye.y + 7 &&
          badgeBottom > eye.y;
        expect(overlaps).toBe(false);
      }
    }
  });

  it("renders a Windstream Popflock SVG QR with leaf eyes and active center portal", () => {
    const slug = "amber-otter";
    const accent = getSlugAccentColor(slug).hex;
    const html = renderToStaticMarkup(
      React.createElement(PopflockQrCode, {
        value: `https://popflock.theory-a.com/${slug}`,
        slug,
        portalActive: true,
        label: `QR code to join /${slug}`,
      })
    );

    expect(html).toContain("<svg");
    expect(html).toContain('role="img"');
    expect(html).toContain(`aria-label="QR code to join /${slug}"`);
    expect(html).toContain(`fill="${accent}"`);
    expect(html).toContain("qr-portal-orbit-spin");
    expect(html).toContain("#24C99E");
    expect(html).toContain("#EB744A");
    expect(html).toContain("#FAF9F6");
  });
});
