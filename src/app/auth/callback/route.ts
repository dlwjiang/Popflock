import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseAuthConfigured, sanitizeNextPath } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

const VALID_HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

function resolveRedirectBase(request: NextRequest): string {
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl && process.env.NODE_ENV !== "development") {
    try {
      const parsed = new URL(configuredSiteUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // Fall through to request-derived origin
    }
  }

  const reqUrl = new URL(request.url);
  if (process.env.NODE_ENV === "development") {
    return reqUrl.origin;
  }

  const rawForwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ?? "";
  const rawForwardedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase() ?? "https";
  const proto = rawForwardedProto === "http" || rawForwardedProto === "https" ? rawForwardedProto : "https";

  if (rawForwardedHost && VALID_HOST_RE.test(rawForwardedHost)) {
    const allowedHosts = (process.env.ALLOWED_REDIRECT_HOSTS ?? "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    const candidateLower = rawForwardedHost.toLowerCase();
    const requestHostLower = reqUrl.host.toLowerCase();
    if (
      candidateLower === requestHostLower ||
      allowedHosts.includes(candidateLower)
    ) {
      return `${proto}://${rawForwardedHost}`;
    }
  }

  return reqUrl.origin;
}

function buildRedirectUrl(base: string, nextPath: string, errorCode?: string): URL {
  const target = new URL(nextPath, base);
  if (errorCode) {
    target.searchParams.set("auth_error", errorCode);
  }
  return target;
}

export async function GET(request: NextRequest) {
  let base: string;
  let nextPath = "/";
  let url: URL;
  try {
    url = new URL(request.url);
    nextPath = sanitizeNextPath(url.searchParams.get("next"));
    base = resolveRedirectBase(request);
  } catch {
    return NextResponse.redirect(new URL("/?auth_error=invalid_callback", "http://localhost:3000"));
  }

  const code = url.searchParams.get("code");

  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    return NextResponse.redirect(buildRedirectUrl(base, nextPath, oauthError));
  }

  if (!isSupabaseAuthConfigured()) {
    return NextResponse.redirect(buildRedirectUrl(base, nextPath, "auth_not_configured"));
  }

  if (!code) {
    return NextResponse.redirect(buildRedirectUrl(base, nextPath, "missing_code"));
  }

  const response = NextResponse.redirect(buildRedirectUrl(base, nextPath));

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(),
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    }
  );

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(buildRedirectUrl(base, nextPath, "exchange_failed"));
  }

  return response;
}
