import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { AuthUserSummary } from "./types";

export function isSupabaseAuthConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

/**
 * Prevent open redirects in OAuth callback `next` query params.
 * Only permits same-origin relative paths starting with a single "/".
 */
export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /[\x00-\x1f\x7f\\]/.test(trimmed)
  ) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "https://popflock.invalid");
    const decodedPathname = decodeURIComponent(parsed.pathname);
    if (
      parsed.origin !== "https://popflock.invalid" ||
      !parsed.pathname.startsWith("/") ||
      parsed.pathname.startsWith("//") ||
      !decodedPathname.startsWith("/") ||
      decodedPathname.startsWith("//") ||
      /[\x00-\x1f\x7f\\]/.test(decodedPathname)
    ) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

export function toAuthUserSummary(user: User): AuthUserSummary {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;

  const rawName =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    (typeof meta.user_name === "string" && meta.user_name.trim()) ||
    (typeof meta.preferred_username === "string" && meta.preferred_username.trim()) ||
    (user.email ? user.email.split("@")[0] : "") ||
    "Member";

  const avatarUrl =
    (typeof meta.avatar_url === "string" && meta.avatar_url.trim()) ||
    (typeof meta.picture === "string" && meta.picture.trim()) ||
    null;

  const provider =
    (typeof appMeta.provider === "string" && appMeta.provider.trim()) ||
    (Array.isArray(user.identities) && user.identities[0]?.provider) ||
    null;

  return {
    id: user.id,
    email: user.email ?? null,
    displayName: rawName.slice(0, 40),
    avatarUrl,
    provider,
  };
}

export async function createSupabaseServerAuthClient(): Promise<SupabaseClient | null> {
  if (!isSupabaseAuthConfigured()) return null;

  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(),
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Ignored inside read-only Server Components; middleware refreshes session cookies.
          }
        },
      },
    }
  );
}

/**
 * Resolves the signed-in Supabase user from request cookies.
 * Zero-overhead fast path for guests/bots when no `sb-*` auth cookie is present.
 */
export async function getAuthenticatedUser(): Promise<AuthUserSummary | null> {
  if (!isSupabaseAuthConfigured()) return null;

  try {
    const cookieStore = await cookies();
    const hasSupabaseCookie = cookieStore.getAll().some((c) => c.name.startsWith("sb-"));
    if (!hasSupabaseCookie) return null;

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(),
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            try {
              for (const { name, value, options } of cookiesToSet) {
                cookieStore.set(name, value, options);
              }
            } catch {
              // Ignored in read-only contexts.
            }
          },
        },
      }
    );

    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return toAuthUserSummary(data.user);
  } catch {
    return null;
  }
}
