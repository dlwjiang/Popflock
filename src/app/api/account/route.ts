import { NextResponse } from "next/server";
import {
  assertSameOriginForCookieMutation,
  enforceRateLimit,
  handleApiError,
  parseJsonBody,
} from "@/lib/http";
import { ApiError, deleteUserData, getUserProfile } from "@/lib/store";
import {
  cancelSubscription,
  getStripeProPriceId,
  listCustomerSubscriptions,
  POPFLOCK_STRIPE_APP_TAG,
} from "@/lib/stripe";
import {
  createSupabaseServerAuthClient,
  getAuthenticatedUser,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

interface DeleteAccountPayload {
  confirm?: unknown;
  deleteHostedFlocks?: unknown;
  erasePosts?: unknown;
}

const CANCELABLE_SUBSCRIPTION_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "incomplete",
  "paused",
]);

export async function DELETE(req: Request) {
  try {
    assertSameOriginForCookieMutation(req, { requireForCookieSession: true });
    const user = await getAuthenticatedUser();
    if (!user) {
      throw new ApiError(401, "AUTH_REQUIRED", "Sign in to delete your account.");
    }

    enforceRateLimit(
      `account-delete:${user.id}`,
      5,
      60_000,
      "RATE_LIMITED",
      "Too many account deletion attempts. Please wait a minute and try again."
    );

    const body = await parseJsonBody<DeleteAccountPayload>(req);
    if (typeof body.confirm !== "string" || body.confirm.trim() !== "DELETE") {
      throw new ApiError(
        400,
        "CONFIRMATION_REQUIRED",
        'Type "DELETE" to confirm permanent account deletion.'
      );
    }

    const deleteHostedFlocks = body.deleteHostedFlocks === true;
    const erasePosts = body.erasePosts !== false;

    let canceledSubscription = false;
    const profile = await getUserProfile(user.id);
    const canceledSubIds = new Set<string>();

    if (
      profile?.stripeSubscriptionId &&
      (!profile.subscriptionStatus ||
        CANCELABLE_SUBSCRIPTION_STATUSES.has(profile.subscriptionStatus))
    ) {
      const didCancel = await cancelSubscription(profile.stripeSubscriptionId);
      if (didCancel) {
        canceledSubscription = true;
        canceledSubIds.add(profile.stripeSubscriptionId);
      }
    }

    // Also cancel any additional active Popflock subscriptions on this Stripe customer
    // (e.g., if a duplicate subscription was ever created).
    if (profile?.stripeCustomerId) {
      try {
        const proPriceId = getStripeProPriceId();
        const subs = await listCustomerSubscriptions(profile.stripeCustomerId);
        for (const sub of subs) {
          if (!sub.id || canceledSubIds.has(sub.id)) continue;
          if (!CANCELABLE_SUBSCRIPTION_STATUSES.has(sub.status)) continue;
          const isPopflockSub =
            sub.metadata?.app === POPFLOCK_STRIPE_APP_TAG ||
            (Boolean(proPriceId) &&
              Boolean(sub.items?.data?.some((item) => item.price?.id === proPriceId)));
          if (!isPopflockSub) continue;
          const didCancel = await cancelSubscription(sub.id);
          if (didCancel) {
            canceledSubscription = true;
            canceledSubIds.add(sub.id);
          }
        }
      } catch {
        // Best-effort sweep; primary subscription cancellation above already ran.
      }
    }

    const result = await deleteUserData(user.id, {
      deleteHostedFlocks,
      erasePosts,
    });

    try {
      const supabase = await createSupabaseServerAuthClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
    } catch {
      // Session cookies will also be cleared client-side; ignore sign-out error after deletion.
    }

    return NextResponse.json(
      {
        deleted: true,
        canceledSubscription,
        ...result,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
