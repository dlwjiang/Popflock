import { NextResponse } from "next/server";
import {
  assertSameOriginForCookieMutation,
  enforceRateLimit,
  handleApiError,
  parseJsonBody,
} from "@/lib/http";
import { ApiError, getUserProfile } from "@/lib/store";
import { createBillingPortalSession } from "@/lib/stripe";
import { getAuthenticatedUser } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

function sanitizeReturnPath(raw: unknown): string {
  if (typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "/";
  return trimmed;
}

function getSafeOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  const url = new URL(req.url);
  return url.origin;
}

export async function POST(req: Request) {
  try {
    assertSameOriginForCookieMutation(req, { requireForCookieSession: true });
    const user = await getAuthenticatedUser();
    if (!user) {
      throw new ApiError(401, "AUTH_REQUIRED", "Sign in to manage billing.");
    }

    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(
        `billing-portal:${user.id}`,
        10,
        60_000,
        "RATE_LIMITED",
        "Too many billing portal requests. Please wait a moment and try again."
      );
    }

    const profile = await getUserProfile(user.id);
    if (!profile?.stripeCustomerId) {
      throw new ApiError(
        400,
        "NO_BILLING_ACCOUNT",
        "No Stripe billing profile is linked to this account yet."
      );
    }

    const body = await parseJsonBody<{ returnPath?: unknown }>(req).catch(() => ({
      returnPath: "/",
    }));
    const returnPath = sanitizeReturnPath(body.returnPath);
    const origin = getSafeOrigin(req);

    const session = await createBillingPortalSession({
      stripeCustomerId: profile.stripeCustomerId,
      returnUrl: `${origin}${returnPath}`,
    });

    return NextResponse.json(
      { url: session.url },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
