import { NextResponse } from "next/server";
import {
  assertSameOriginForCookieMutation,
  enforceRateLimit,
  handleApiError,
  parseJsonBody,
} from "@/lib/http";
import { isProfilePro } from "@/lib/plans";
import { ApiError, getUserProfile } from "@/lib/store";
import {
  createBillingPortalSession,
  createCheckoutSession,
  isStripeConfigured,
} from "@/lib/stripe";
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

function appendQueryParam(baseUrl: string, key: string, value: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set(key, value);
  return url.toString();
}

export async function POST(req: Request) {
  try {
    assertSameOriginForCookieMutation(req, { requireForCookieSession: true });
    if (!isStripeConfigured()) {
      throw new ApiError(
        503,
        "BILLING_NOT_CONFIGURED",
        "Stripe billing is not fully configured on this server yet."
      );
    }

    const user = await getAuthenticatedUser();
    if (!user) {
      throw new ApiError(401, "AUTH_REQUIRED", "Sign in to upgrade to Popflock Pro.");
    }

    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(
        `billing-checkout:${user.id}`,
        10,
        60_000,
        "RATE_LIMITED",
        "Too many checkout requests. Please wait a moment and try again."
      );
    }

    const body = await parseJsonBody<{ returnPath?: unknown }>(req).catch(() => ({
      returnPath: "/",
    }));
    const returnPath = sanitizeReturnPath(body.returnPath);
    const origin = getSafeOrigin(req);
    const baseReturnUrl = `${origin}${returnPath}`;

    const profile = await getUserProfile(user.id);

    // Avoid duplicate subscriptions if the user already has an active or recoverable (past_due/unpaid) subscription.
    const hasRecoverableSubscription =
      profile?.subscriptionStatus === "past_due" || profile?.subscriptionStatus === "unpaid";
    if ((isProfilePro(profile) || hasRecoverableSubscription) && profile?.stripeCustomerId) {
      const portal = await createBillingPortalSession({
        stripeCustomerId: profile.stripeCustomerId,
        returnUrl: baseReturnUrl,
      });
      return NextResponse.json(
        { url: portal.url, mode: "portal" },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const minuteBucket = Math.floor(Date.now() / 60_000);
    const session = await createCheckoutSession({
      userId: user.id,
      email: user.email,
      stripeCustomerId: profile?.stripeCustomerId ?? null,
      successUrl: appendQueryParam(baseReturnUrl, "billing", "success"),
      cancelUrl: appendQueryParam(baseReturnUrl, "billing", "canceled"),
      idempotencyKey: `popflock-checkout:${user.id}:${minuteBucket}`,
    });

    if (!session.url) {
      throw new ApiError(502, "STRIPE_ERROR", "Stripe did not return a checkout URL.");
    }

    return NextResponse.json(
      { url: session.url, mode: "checkout" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
