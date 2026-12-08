import { NextResponse } from "next/server";
import {
  assertSameOriginForCookieMutation,
  handleApiError,
  parseJsonBody,
} from "@/lib/http";
import { isProfilePro } from "@/lib/plans";
import {
  ApiError,
  getUserProfile,
  listUserCaches,
  upsertUserProfile,
} from "@/lib/store";
import { isStripeConfigured } from "@/lib/stripe";
import {
  getAuthenticatedUser,
  isSupabaseAuthConfigured,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const authEnabled = isSupabaseAuthConfigured();
    const billingConfigured = isStripeConfigured();
    if (!authEnabled) {
      return NextResponse.json(
        {
          authEnabled: false,
          billingConfigured,
          isPro: false,
          hasBillingPortal: false,
          user: null,
          profile: null,
          myCaches: [],
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        {
          authEnabled: true,
          billingConfigured,
          isPro: false,
          hasBillingPortal: false,
          user: null,
          profile: null,
          myCaches: [],
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const [profile, myCaches] = await Promise.all([
      getUserProfile(user.id),
      listUserCaches(user.id),
    ]);

    const safeProfile = profile
      ? {
          id: profile.id,
          displayName: profile.displayName,
          avatarId: profile.avatarId,
          plan: profile.plan ?? "free",
          subscriptionStatus: profile.subscriptionStatus ?? null,
          currentPeriodEnd: profile.currentPeriodEnd ?? null,
          updatedAt: profile.updatedAt,
        }
      : null;

    return NextResponse.json(
      {
        authEnabled: true,
        billingConfigured,
        isPro: isProfilePro(profile),
        hasBillingPortal: Boolean(profile?.stripeCustomerId),
        user,
        profile: safeProfile,
        myCaches,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    assertSameOriginForCookieMutation(req, { requireForCookieSession: true });
    const user = await getAuthenticatedUser();
    if (!user) {
      throw new ApiError(401, "AUTH_REQUIRED", "Sign in to update your profile.");
    }

    const body = await parseJsonBody<{
      displayName?: unknown;
      avatarId?: unknown;
    }>(req);

    if (
      body.displayName !== undefined &&
      body.displayName !== null &&
      typeof body.displayName !== "string"
    ) {
      throw new ApiError(400, "INVALID_NAME", "displayName must be a string or null.");
    }
    if (
      body.avatarId !== undefined &&
      body.avatarId !== null &&
      typeof body.avatarId !== "string"
    ) {
      throw new ApiError(400, "INVALID_AVATAR", "avatarId must be a string or null.");
    }

    const profile = await upsertUserProfile(user.id, {
      displayName: body.displayName as string | null | undefined,
      avatarId: body.avatarId as string | null | undefined,
    });

    return NextResponse.json(
      { profile },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
