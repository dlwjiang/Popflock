import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import AppleIcon from "@/app/apple-icon";
import { GET as getFaviconIco } from "@/app/favicon.ico/route";
import AppIcon from "@/app/icon";
import OpenGraphImage from "@/app/opengraph-image";
import TwitterImage from "@/app/twitter-image";
import { generateMetadata as generateRoomMetadata } from "@/app/[slug]/page";
import { POST as postCache } from "@/app/api/caches/route";
import {
  DELETE as deleteCacheRoute,
  GET as getCacheRoute,
  PUT as putCacheRoute,
} from "@/app/api/caches/[slug]/route";
import { GET as getLlmsFullTxt } from "@/app/llms-full.txt/route";
import { GET as getLlmsTxt } from "@/app/llms.txt/route";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { JsonLd } from "@/components/JsonLd";
import {
  isAutomatedClientOrReducedMotion,
  shouldSkipFlockIntro,
} from "@/components/FlockIntroReveal";
import {
  COMPARISON_COLUMNS,
  COMPARISON_ROWS,
  LANDING_FAQS,
  POPFLOCK_DEFINITION,
  PRICING_FAQS,
} from "@/lib/seo-content";
import {
  DEFAULT_SITE_URL,
  buildCanonicalUrl,
  getSiteUrl,
} from "@/lib/site";
import type { CreateCacheResult } from "@/lib/store";
import {
  buildHomeJsonLd,
  buildPricingJsonLd,
  parsePriceNumber,
} from "@/lib/structured-data";
import {
  RESERVED_TWO_WORD_ROUTES,
  config as middlewareConfig,
  middleware,
} from "@/middleware";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "popflock-seo-aeo-"));
  vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(directory, "store.json"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

function getGraph(jsonLd: Record<string, unknown>): Array<Record<string, unknown>> {
  const graph = jsonLd["@graph"];
  expect(Array.isArray(graph)).toBe(true);
  return graph as Array<Record<string, unknown>>;
}

function asStringArray(value: string | string[] | undefined): string[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function isPng(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer);
  return (
    bytes.length > 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

describe("robots.ts & sitemap.ts crawl configuration", () => {
  it("allows public marketing/docs & AI crawlers, disallows /api/ and /auth/, and leaves room slugs crawlable for noindex", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://popflock.example.com");
    const result = robots();

    expect(result.sitemap).toBe("https://popflock.example.com/sitemap.xml");
    expect(result.host).toBe("https://popflock.example.com");

    const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
    expect(rules.length).toBeGreaterThanOrEqual(2);

    const wildcardRule = rules.find((r) => asStringArray(r.userAgent).includes("*"));
    expect(wildcardRule).toBeDefined();
    expect(asStringArray(wildcardRule?.allow)).toEqual(
      expect.arrayContaining([
        "/",
        "/pricing",
        "/privacy",
        "/terms",
        "/llms.txt",
        "/llms-full.txt",
      ])
    );
    expect(asStringArray(wildcardRule?.disallow)).toEqual(
      expect.arrayContaining(["/api/", "/auth/"])
    );

    const aiAgents = rules.flatMap((r) => asStringArray(r.userAgent));
    for (const bot of [
      "Googlebot",
      "Bingbot",
      "OAI-SearchBot",
      "ChatGPT-User",
      "GPTBot",
      "PerplexityBot",
      "Perplexity-User",
      "Claude-SearchBot",
      "Claude-User",
      "ClaudeBot",
      "Applebot",
      "Google-Extended",
    ]) {
      expect(aiAgents).toContain(bot);
    }

    // Room slugs must NOT be blocked in robots.txt so crawlers can read page-level noindex
    const allDisallows = rules.flatMap((r) => asStringArray(r.disallow));
    expect(allDisallows).not.toContain("/c/");
    expect(allDisallows).not.toContain("/*-*");
    expect(allDisallows).not.toContain("/amber-otter");
  });

  it("emits canonical /, /pricing, /privacy, and /terms entries in sitemap()", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://popflock.example.com/");
    const entries = sitemap();

    expect(entries).toHaveLength(4);
    expect(entries.map((entry) => entry.url)).toEqual([
      "https://popflock.example.com",
      "https://popflock.example.com/pricing",
      "https://popflock.example.com/privacy",
      "https://popflock.example.com/terms",
    ]);
    expect(entries[0].priority).toBe(1.0);
    expect(entries[1].priority).toBe(0.8);
    expect(entries[2].priority).toBe(0.5);
    expect(entries[3].priority).toBe(0.5);
    expect(entries[0].lastModified).toBeInstanceOf(Date);
    expect(entries[1].lastModified).toBeInstanceOf(Date);
    expect(entries[2].lastModified).toBeInstanceOf(Date);
    expect(entries[3].lastModified).toBeInstanceOf(Date);
  });

  it("normalizes canonical site URLs cleanly with fallback", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    expect(getSiteUrl()).toBe(DEFAULT_SITE_URL);
    expect(buildCanonicalUrl("/")).toBe(DEFAULT_SITE_URL);
    expect(buildCanonicalUrl("/pricing/")).toBe(`${DEFAULT_SITE_URL}/pricing`);

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "popflock.com/");
    expect(getSiteUrl()).toBe("https://popflock.com");
    expect(buildCanonicalUrl("llms.txt")).toBe("https://popflock.com/llms.txt");
  });
});

describe("next.config.ts htmlLimitedBots", () => {
  it("matches default search/social crawlers AND AI search/retrieval crawlers", () => {
    const pattern = nextConfig.htmlLimitedBots;
    expect(pattern).toBeInstanceOf(RegExp);

    const expectedBots = [
      // Search & social defaults
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "WhatsApp/2.23.20.0",
      "Twitterbot/1.0",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient)",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1)",
      // AI crawlers & Telegram
      "OAI-SearchBot/1.0; +https://openai.com/searchbot",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; PerplexityBot/1.0",
      "Perplexity-User/1.0",
      "ClaudeBot/1.0; +claudebot@anthropic.com",
      "Claude-SearchBot/1.0",
      "Claude-User/1.0",
      "TelegramBot (like TwitterBot)",
    ];

    for (const ua of expectedBots) {
      expect(pattern!.test(ua), `Expected htmlLimitedBots to match: ${ua}`).toBe(true);
    }

    // Standard human browser UAs should not be matched as bots
    expect(
      pattern!.test(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
      )
    ).toBe(false);
  });
});

describe("/llms.txt and /llms-full.txt routes", () => {
  it("serves /llms.txt with 200, text/markdown, origin resolution, product overview, core pages, and Agent API docs", async () => {
    const res = getLlmsTxt(
      new Request("https://popflock.example.com/llms.txt", {
        headers: {
          "x-forwarded-host": "popflock.example.com",
          "x-forwarded-proto": "https",
        },
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    const body = await res.text();
    expect(body).toContain("# Popflock");
    expect(body).toContain(POPFLOCK_DEFINITION.en);
    expect(body).toContain("https://popflock.example.com/pricing");
    expect(body).toContain("https://popflock.example.com/llms-full.txt");
    expect(body).toContain("/api/caches/<slug>/posts");
    expect(body).toContain("X-Author-Token");
    expect(body).toContain("NOT bind identity to IP");
  });

  it("serves /llms-full.txt with 200, text/markdown, comparison table, all FAQs verbatim, and Agent API spec", async () => {
    const res = getLlmsFullTxt(
      new Request("https://popflock.example.com/llms-full.txt", {
        headers: {
          host: "popflock.example.com",
          "x-forwarded-proto": "https",
        },
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    const body = await res.text();
    expect(body).toContain("# Popflock — Complete Product, Comparison, FAQ & Agent API Guide");
    expect(body).toContain(POPFLOCK_DEFINITION.en);
    expect(body).toContain("https://popflock.example.com/llms.txt");
    expect(body).toContain("https://popflock.example.com/api/caches/<slug>/posts");

    // Comparison columns & rows
    for (const col of COMPARISON_COLUMNS) {
      expect(body).toContain(col.label.en);
    }
    for (const row of COMPARISON_ROWS) {
      expect(body).toContain(row.feature.en);
    }

    // All landing and pricing FAQs verbatim
    for (const faq of [...LANDING_FAQS, ...PRICING_FAQS]) {
      expect(body).toContain(faq.q.en);
      expect(body).toContain(faq.a.en);
    }
  });
});

describe("JSON-LD structured data & JsonLd component", () => {
  it("builds valid Home @graph JSON-LD with no deprecated SearchAction, no fabricated AggregateRating, and verbatim LANDING_FAQS", () => {
    const data = buildHomeJsonLd("https://popflock.example.com/", { proPrice: 5 });
    expect(data["@context"]).toBe("https://schema.org");

    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain("SearchAction");
    expect(serialized).not.toContain("potentialAction");
    expect(serialized).not.toContain("AggregateRating");
    expect(serialized).not.toContain('"Review"');

    const graph = getGraph(data);
    const types = graph.map((node) => node["@type"]);
    expect(types).toEqual(["Organization", "WebSite", "WebApplication", "FAQPage"]);

    const org = graph[0];
    expect(org.name).toBe("Popflock");
    expect(org.url).toBe("https://popflock.example.com");
    expect(org.description).toBe(POPFLOCK_DEFINITION.en);

    const webSite = graph[1];
    expect(webSite.inLanguage).toEqual(["en", "zh-Hans"]);
    expect(webSite.potentialAction).toBeUndefined();

    const app = graph[2];
    expect(app.applicationCategory).toBe("CommunicationApplication");
    expect(Array.isArray(app.featureList)).toBe(true);
    expect((app.featureList as string[]).length).toBeGreaterThanOrEqual(10);
    const offers = app.offers as Array<Record<string, unknown>>;
    expect(offers).toHaveLength(2);
    expect(offers[0]).toMatchObject({ name: "Popflock Free", price: "0", priceCurrency: "USD" });
    expect(offers[1]).toMatchObject({ name: "Popflock Pro", price: "5", priceCurrency: "USD" });

    const faqPage = graph[3];
    const entities = faqPage.mainEntity as Array<{
      "@type": string;
      name: string;
      acceptedAnswer: { "@type": string; text: string };
    }>;
    expect(entities).toHaveLength(LANDING_FAQS.length);
    LANDING_FAQS.forEach((faq, idx) => {
      expect(entities[idx].name).toBe(faq.q.en);
      expect(entities[idx].acceptedAnswer.text).toBe(faq.a.en);
    });
  });

  it("builds valid Pricing @graph JSON-LD with BreadcrumbList, Offers, and verbatim PRICING_FAQS", () => {
    expect(parsePriceNumber("$5/mo")).toBe(5);
    expect(parsePriceNumber("$12.50")).toBe(12.5);
    expect(parsePriceNumber(null)).toBeUndefined();

    const data = buildPricingJsonLd("https://popflock.example.com", {
      proPrice: 9,
      proCurrency: "eur",
    });
    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain("SearchAction");
    expect(serialized).not.toContain("AggregateRating");

    const graph = getGraph(data);
    expect(graph.map((n) => n["@type"])).toEqual([
      "WebPage",
      "BreadcrumbList",
      "WebApplication",
      "FAQPage",
    ]);

    const breadcrumb = graph[1];
    expect(breadcrumb.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Home", item: "https://popflock.example.com/" },
      {
        "@type": "ListItem",
        position: 2,
        name: "Pricing",
        item: "https://popflock.example.com/pricing",
      },
    ]);

    const app = graph[2];
    const offers = app.offers as Array<Record<string, unknown>>;
    expect(offers[0]).toMatchObject({ name: "Popflock Free", price: "0", priceCurrency: "EUR" });
    expect(offers[1]).toMatchObject({ name: "Popflock Pro", price: "9", priceCurrency: "EUR" });

    const faqPage = graph[3];
    const entities = faqPage.mainEntity as Array<{
      name: string;
      acceptedAnswer: { text: string };
    }>;
    expect(entities).toHaveLength(PRICING_FAQS.length);
    PRICING_FAQS.forEach((faq, idx) => {
      expect(entities[idx].name).toBe(faq.q.en);
      expect(entities[idx].acceptedAnswer.text).toBe(faq.a.en);
    });
  });

  it("safely escapes </script> inside JsonLd component output", () => {
    const html = renderToStaticMarkup(
      React.createElement(JsonLd, {
        id: "test-jsonld",
        data: { text: "</script><script>alert(1)</script>" },
      })
    );
    expect(html).toContain('id="test-jsonld"');
    expect(html).toContain('type="application/ld+json"');
    expect(html).not.toContain("</script><script>");
    expect(html).toContain("\\u003c/script>");
  });
});

describe("Room privacy: /[slug] metadata & /api/caches/[slug] X-Robots-Tag", () => {
  it("sets noindex/nofollow and non-leaking generic OG/Twitter tags on /[slug]", async () => {
    const meta = await generateRoomMetadata({
      params: Promise.resolve({ slug: "amber-otter" }),
    });

    expect(meta.robots).toMatchObject({
      index: false,
      follow: false,
      nocache: true,
      googleBot: {
        index: false,
        follow: false,
        noarchive: true,
      },
    });
    expect(meta.openGraph).toMatchObject({
      title: "Join Popflock room: amber otter",
      url: "/amber-otter",
    });
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Join Popflock room: amber otter",
    });
    expect(meta.alternates?.types).toEqual({
      "text/markdown": "/amber-otter.md",
      "application/json": "/amber-otter.json",
    });

    // Invalid and malformed slugs also stay strictly noindex
    const invalidMeta = await generateRoomMetadata({
      params: Promise.resolve({ slug: "not-a-valid-room-slug-123" }),
    });
    expect(invalidMeta.robots).toMatchObject({ index: false, follow: false });

    const malformedMeta = await generateRoomMetadata({
      params: Promise.resolve({ slug: "%E0%A4%A" }),
    });
    expect(malformedMeta.robots).toMatchObject({ index: false, follow: false });
  });

  it("emits X-Robots-Tag: noindex, nofollow, noarchive on all /api/caches/[slug] responses", async () => {
    // 404 response
    const notFoundRes = await getCacheRoute(
      new Request("https://popflock.example.com/api/caches/amber-otter"),
      { params: Promise.resolve({ slug: "amber-otter" }) }
    );
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");

    // Create a public room and test .md, .txt, .json, default JSON, PUT, and DELETE
    const createRes = await postCache(
      new Request("https://popflock.example.com/api/caches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Privacy check", displayName: "Host" }),
      })
    );
    const created: CreateCacheResult = await createRes.json();
    const ctx = { params: Promise.resolve({ slug: created.slug }) };

    for (const query of ["", "?format=md", "?format=txt", "?format=json"]) {
      const res = await getCacheRoute(
        new Request(`https://popflock.example.com/api/caches/${created.slug}${query}`),
        ctx
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");
    }

    const putRes = await putCacheRoute(
      new Request(`https://popflock.example.com/api/caches/${created.slug}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "Bot", content: "Checking headers" }),
      }),
      ctx
    );
    expect(putRes.status).toBe(201);
    expect(putRes.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");

    // PIN-protected room -> 401 still includes X-Robots-Tag
    const pinCreateRes = await postCache(
      new Request("https://popflock.example.com/api/caches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: "9999" }),
      })
    );
    const pinCreated: CreateCacheResult = await pinCreateRes.json();
    const pinRes = await getCacheRoute(
      new Request(`https://popflock.example.com/api/caches/${pinCreated.slug}?format=md`),
      { params: Promise.resolve({ slug: pinCreated.slug }) }
    );
    expect(pinRes.status).toBe(401);
    expect(pinRes.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");

    // DELETE response
    const delRes = await deleteCacheRoute(
      new Request(`https://popflock.example.com/api/caches/${created.slug}`, {
        method: "DELETE",
        headers: { "X-Host-Token": created.hostToken },
      }),
      ctx
    );
    expect(delRes.status).toBe(200);
    expect(delRes.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");
  });
});

describe("middleware.ts SEO exclusions & RESERVED_TWO_WORD_ROUTES guard", () => {
  it("excludes SEO, metadata, and social image endpoints from middleware matcher", () => {
    expect(middlewareConfig.matcher).toHaveLength(1);
    const matcherRegex = new RegExp(`^${middlewareConfig.matcher[0]}$`);

    const excludedPaths = [
      "/robots.txt",
      "/sitemap.xml",
      "/llms.txt",
      "/llms-full.txt",
      "/opengraph-image",
      "/twitter-image",
      "/apple-icon",
      "/apple-touch-icon.png",
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/icons/icon-maskable-192.png",
      "/icons/icon-maskable-512.png",
      "/.well-known/security.txt",
      "/manifest.json",
      "/icon.svg",
    ];
    for (const p of excludedPaths) {
      expect(matcherRegex.test(p), `Matcher should exclude ${p}`).toBe(false);
    }

    // Regular app routes & room slugs remain matched
    expect(matcherRegex.test("/")).toBe(true);
    expect(matcherRegex.test("/pricing")).toBe(true);
    expect(matcherRegex.test("/amber-otter")).toBe(true);
  });

  it("never rewrites RESERVED_TWO_WORD_ROUTES to /api/caches/* even on curl or Accept: text/markdown", async () => {
    for (const reserved of [
      "use-cases",
      "agent-api",
      "opengraph-image",
      "twitter-image",
      "apple-icon",
      "not-found",
    ]) {
      expect(RESERVED_TWO_WORD_ROUTES.has(reserved)).toBe(true);

      const curlReq = new NextRequest(`https://popflock.example.com/${reserved}`, {
        headers: {
          accept: "text/markdown, */*;q=0.1",
          "user-agent": "curl/8.7.1",
        },
      });
      const res = await middleware(curlReq);
      expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    }

    // Non-reserved room slug still content-negotiates to Markdown for curl
    const roomReq = new NextRequest("https://popflock.example.com/amber-otter", {
      headers: {
        accept: "*/*",
        "user-agent": "curl/8.7.1",
      },
    });
    const roomRes = await middleware(roomReq);
    expect(roomRes.headers.get("x-middleware-rewrite")).toBe(
      "https://popflock.example.com/api/caches/amber-otter?format=md"
    );
  });
});

describe("Social & icon ImageResponse routes (Satori runtime check)", () => {
  it("renders opengraph-image, twitter-image, and apple-icon into valid PNG bytes without Satori errors", async () => {
    vi.stubGlobal("React", React);
    try {
      const ogRes = OpenGraphImage();
      const ogBuf = await ogRes.arrayBuffer();
      expect(ogRes.status).toBe(200);
      expect(ogRes.headers.get("content-type")).toContain("image/png");
      expect(isPng(ogBuf)).toBe(true);

      const twRes = TwitterImage();
      const twBuf = await twRes.arrayBuffer();
      expect(twRes.status).toBe(200);
      expect(twRes.headers.get("content-type")).toContain("image/png");
      expect(isPng(twBuf)).toBe(true);

      const iconRes = AppleIcon();
      const iconBuf = await iconRes.arrayBuffer();
      expect(iconRes.status).toBe(200);
      expect(iconRes.headers.get("content-type")).toContain("image/png");
      expect(isPng(iconBuf)).toBe(true);

      const appIconRes = AppIcon();
      const appIconBuf = await appIconRes.arrayBuffer();
      expect(appIconRes.status).toBe(200);
      expect(appIconRes.headers.get("content-type")).toContain("image/png");
      expect(isPng(appIconBuf)).toBe(true);

      const icoRes = await getFaviconIco();
      const icoBuf = new Uint8Array(await icoRes.arrayBuffer());
      expect(icoRes.status).toBe(200);
      expect(icoRes.headers.get("content-type")).toBe("image/x-icon");
      // Standard ICO header: 00 00 01 00 (type=1) + 01 00 (count=1), followed at offset 22 by PNG payload
      expect(icoBuf[0]).toBe(0);
      expect(icoBuf[1]).toBe(0);
      expect(icoBuf[2]).toBe(1);
      expect(icoBuf[3]).toBe(0);
      expect(icoBuf[4]).toBe(1);
      expect(isPng(icoBuf.slice(22).buffer)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

function readPngHeader(buf: Uint8Array): {
  width: number;
  height: number;
  colorType: number;
} {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
    colorType: buf[25],
  };
}

describe("PWA manifest & static icon assets", () => {
  it("declares valid 192x192 and 512x512 any + maskable PNG icons and full-bleed opaque apple-touch-icon", async () => {
    const publicDir = join(process.cwd(), "public");
    const manifestRaw = await readFile(join(publicDir, "manifest.json"), "utf8");
    const manifest = JSON.parse(manifestRaw) as {
      id?: string;
      start_url?: string;
      scope?: string;
      display?: string;
      icons?: Array<{
        src: string;
        sizes: string;
        type: string;
        purpose?: string;
      }>;
    };

    expect(manifest.id).toBe("/");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(Array.isArray(manifest.icons)).toBe(true);

    const icons = manifest.icons ?? [];
    for (const icon of icons) {
      expect(icon.purpose).not.toBe("any maskable");
    }

    const requiredPngIcons = [
      { sizes: "192x192", purpose: "any" },
      { sizes: "512x512", purpose: "any" },
      { sizes: "192x192", purpose: "maskable" },
      { sizes: "512x512", purpose: "maskable" },
    ];

    for (const req of requiredPngIcons) {
      const entry = icons.find(
        (i) => i.sizes === req.sizes && i.type === "image/png" && i.purpose === req.purpose
      );
      expect(entry, `Missing manifest PNG icon ${req.sizes} (${req.purpose})`).toBeDefined();
      const fileBytes = new Uint8Array(
        await readFile(join(publicDir, entry!.src.replace(/^\//, "")))
      );
      expect(isPng(fileBytes.buffer.slice(fileBytes.byteOffset, fileBytes.byteOffset + fileBytes.byteLength))).toBe(true);
      const [expectedW, expectedH] = req.sizes.split("x").map(Number);
      const { width, height, colorType } = readPngHeader(fileBytes);
      expect(width).toBe(expectedW);
      expect(height).toBe(expectedH);
      if (req.purpose === "maskable") {
        // Pure RGB (colorType === 2) guarantees full-bleed opaque corners with zero transparency artifacts
        expect(colorType).toBe(2);
      }
    }

    // Static root fallback apple-touch-icon.png (180x180, pure RGB opaque for iOS squircle mask)
    const applePng = new Uint8Array(await readFile(join(publicDir, "apple-touch-icon.png")));
    expect(isPng(applePng.buffer.slice(applePng.byteOffset, applePng.byteOffset + applePng.byteLength))).toBe(true);
    const appleHeader = readPngHeader(applePng);
    expect(appleHeader.width).toBe(180);
    expect(appleHeader.height).toBe(180);
    expect(appleHeader.colorType).toBe(2);
  });
});

describe("FlockIntroReveal SSR & bot/reduced-motion gating", () => {
  it("skips intro veil on SSR (no window), for AI/search crawlers, and for reduced motion", () => {
    expect(isAutomatedClientOrReducedMotion()).toBe(true);
    expect(shouldSkipFlockIntro()).toBe(true);

    try {
      vi.stubGlobal("window", {
        matchMedia: () => ({ matches: false }),
        navigator: {
          webdriver: false,
          userAgent: "OAI-SearchBot/1.0; +https://openai.com/searchbot",
        },
        sessionStorage: { getItem: () => null, setItem: () => {} },
      });
      expect(isAutomatedClientOrReducedMotion()).toBe(true);
      expect(shouldSkipFlockIntro()).toBe(true);

      vi.stubGlobal("window", {
        matchMedia: () => ({ matches: false }),
        navigator: {
          webdriver: false,
          userAgent:
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        },
        sessionStorage: { getItem: () => null, setItem: () => {} },
      });
      expect(isAutomatedClientOrReducedMotion()).toBe(false);
      expect(shouldSkipFlockIntro()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
