import type { NextConfig } from "next";

// Extends Next.js 15's default HTML_LIMITED_BOT_UA_RE with Googlebot and AI search/retrieval crawlers
// so Next.js 15.5 renders blocking <head> metadata instead of streaming metadata into <body>.
const HTML_LIMITED_BOTS_RE =
  /Googlebot|[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|OAI-SearchBot|ChatGPT-User|GPTBot|PerplexityBot|Perplexity-User|ClaudeBot|Claude-SearchBot|Claude-User|Google-Extended|TelegramBot/i;

const nextConfig: NextConfig = {
  htmlLimitedBots: HTML_LIMITED_BOTS_RE,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        source: "/avatars/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/:slug([a-z]{2,20}-[a-z]{2,20}).json",
        destination: "/api/caches/:slug?format=json",
      },
      {
        source: "/:slug([a-z]{2,20}-[a-z]{2,20}).md",
        destination: "/api/caches/:slug?format=md",
      },
      {
        source: "/:slug([a-z]{2,20}-[a-z]{2,20}).txt",
        destination: "/api/caches/:slug?format=txt",
      },
      {
        source: "/:slug([a-z]{2,20}(?:-[a-z]{2,20}){11}).json",
        destination: "/api/caches/:slug?format=json",
      },
      {
        source: "/:slug([a-z]{2,20}(?:-[a-z]{2,20}){11}).md",
        destination: "/api/caches/:slug?format=md",
      },
      {
        source: "/:slug([a-z]{2,20}(?:-[a-z]{2,20}){11}).txt",
        destination: "/api/caches/:slug?format=txt",
      },
    ];
  },
};

export default nextConfig;
