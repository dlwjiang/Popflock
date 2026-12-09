import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const SLUG_PATH_RE = /^\/([a-z]{2,20}(?:-[a-z]{2,20}|(?:-[a-z]{2,20}){11}))(?:\/t\/[^/]+)?$/i;
// Link-preview & search crawlers expect HTML with OpenGraph/Twitter meta tags,
// even when they send a bare Accept: */* header.
const HTML_PREVIEW_CRAWLER_RE =
  /Googlebot|[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|TelegramBot|Embedly|Iframely|iMessage/i;

// Guard static two-word hyphenated routes so content negotiation never rewrites them as room slugs.
export const RESERVED_TWO_WORD_ROUTES = new Set([
  "use-cases",
  "agent-api",
  "bot-api",
  "ai-recaps",
  "sign-in",
  "sign-up",
  "log-in",
  "log-out",
  "privacy-policy",
  "terms-of",
  "opengraph-image",
  "twitter-image",
  "apple-icon",
  "not-found",
]);

function resolveDirectAgentFormat(request: NextRequest): "md" | "json" | "txt" | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  // Never intercept Next.js App Router RSC / prefetch navigations.
  if (
    request.headers.has("rsc") ||
    request.headers.has("next-router-prefetch") ||
    request.headers.has("next-router-state-tree")
  ) {
    return null;
  }

  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  const wantsHtml = accept.includes("text/html") || accept.includes("application/xhtml+xml");
  if (wantsHtml) return null;

  if (accept.includes("text/markdown")) return "md";
  if (accept.includes("application/json")) return "json";
  if (accept.includes("text/plain")) return "txt";

  const ua = request.headers.get("user-agent") ?? "";
  if (HTML_PREVIEW_CRAWLER_RE.test(ua)) return null;

  // Non-browser HTTP clients (curl, wget, httpie, python-requests, httpx, node fetch,
  // Go-http-client, LLM WebFetch tools) typically send Accept: */* or omit Accept.
  // Serve the full Markdown transcript + post IDs + Agent/Swarm Guide on request #1.
  return "md";
}

export async function middleware(request: NextRequest) {
  // Content negotiation for AI agents & CLI tools hitting /<slug> directly:
  // Browsers always include text/html in Accept and receive the full React UI.
  const slugMatch = SLUG_PATH_RE.exec(request.nextUrl.pathname);
  if (slugMatch) {
    const slug = slugMatch[1].toLowerCase();
    if (!RESERVED_TWO_WORD_ROUTES.has(slug)) {
      const format = resolveDirectAgentFormat(request);
      if (format) {
        const targetUrl = request.nextUrl.clone();
        targetUrl.pathname = `/api/caches/${slug}`;
        targetUrl.searchParams.set("format", format);
        return NextResponse.rewrite(targetUrl);
      }
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.next({ request });
  }

  // Keep guest/bot traffic completely free of auth overhead when no Supabase session cookie exists.
  const hasSupabaseCookie = request.cookies.getAll().some((c) => c.name.startsWith("sb-"));
  if (!hasSupabaseCookie) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        supabaseResponse = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  // Refreshes expired auth tokens and writes updated cookies back to the response.
  await supabase.auth.getUser();

  return supabaseResponse;
}

export const config = {
  matcher: [
    // Skip API routes (which perform their own single auth check), SEO/metadata endpoints, well-known, and static assets.
    "/((?!api/|llms\\.txt|llms-full\\.txt|robots\\.txt|sitemap\\.xml|opengraph-image|twitter-image|apple-icon|\\.well-known|_next/static|_next/image|_vercel|favicon\\.ico|icon\\.svg|manifest\\.json|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
