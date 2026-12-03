import { NextResponse } from "next/server";
import { enforceRateLimit, handleApiError, parseJsonBody } from "@/lib/http";
import { ApiError, deleteUserData, getUserProfile } from "@/lib/store";
import { cancelSubscription } from "@/lib/stripe";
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
    if (
      profile?.stripeSubscriptionId &&
      (!profile.subscriptionStatus ||
        CANCELABLE_SUBSCRIPTION_STATUSES.has(profile.subscriptionStatus))
    ) {
      canceledSubscription = await cancelSubscription(profile.stripeSubscriptionId);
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
