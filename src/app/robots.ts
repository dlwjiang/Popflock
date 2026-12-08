import type { MetadataRoute } from "next";
import { buildCanonicalUrl, getSiteUrl } from "@/lib/site";

const PUBLIC_ALLOW_PATHS = [
  "/",
  "/flockMath",
  "/pricing",
  "/privacy",
  "/terms",
  "/llms.txt",
  "/llms-full.txt",
];
const PRIVATE_DISALLOW_PATHS = ["/api/", "/auth/"];

const SEARCH_AND_AI_CRAWLERS = [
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
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: PUBLIC_ALLOW_PATHS,
        disallow: PRIVATE_DISALLOW_PATHS,
      },
      {
        userAgent: SEARCH_AND_AI_CRAWLERS,
        allow: PUBLIC_ALLOW_PATHS,
        disallow: PRIVATE_DISALLOW_PATHS,
      },
    ],
    sitemap: buildCanonicalUrl("/sitemap.xml"),
    host: getSiteUrl(),
  };
}
