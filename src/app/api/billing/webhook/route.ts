import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/http";
import {
  ApiError,
  findUserProfileByStripeCustomerId,
  findUserProfileByStripeSubscriptionId,
  getUserProfile,
  updateUserBilling,
} from "@/lib/store";
import {
  extractStripeId,
  getStripeProPriceId,
  getStripeWebhookSecret,
  getSubscriptionPeriodEndIso,
  POPFLOCK_STRIPE_APP_TAG,
  retrieveCharge,
  retrieveSubscription,
  verifyWebhookSignature,
  type StripeCheckoutSession,
  type StripeInvoice,
  type StripeSubscription,
  type StripeWebhookEvent,
} from "@/lib/stripe";

export const dynamic = "force-dynamic";

const PRO_SUBSCRIPTION_STATUSES = new Set(["active", "trialing", "past_due"]);

function isPopflockCheckoutSession(session: StripeCheckoutSession): boolean {
  return session.metadata?.app === POPFLOCK_STRIPE_APP_TAG;
}

async function isPopflockSubscription(sub: StripeSubscription): Promise<boolean> {
  const appTag = sub.metadata?.app?.trim();
  if (appTag) {
    return appTag === POPFLOCK_STRIPE_APP_TAG;
  }

  const proPriceId = getStripeProPriceId();
  if (
    proPriceId &&
    sub.items?.data?.some((item) => item.price?.id === proPriceId)
  ) {
    return true;
  }

  // Fallback for subscriptions already linked to a Popflock profile.
  const linked = await findUserProfileByStripeSubscriptionId(sub.id);
  return Boolean(linked);
}

async function resolveUserId(opts: {
  metadataUserId?: string | null;
  clientReferenceId?: string | null;
  subscriptionId?: string | null;
  customerId?: string | null;
}): Promise<string | null> {
  if (opts.metadataUserId?.trim()) return opts.metadataUserId.trim();
  if (opts.clientReferenceId?.trim()) return opts.clientReferenceId.trim();

  if (opts.subscriptionId) {
    const bySub = await findUserProfileByStripeSubscriptionId(opts.subscriptionId);
    if (bySub) return bySub.id;
  }
  if (opts.customerId) {
    const byCust = await findUserProfileByStripeCustomerId(opts.customerId);
    if (byCust) return byCust.id;
  }
  return null;
}

async function syncFromSubscriptionObject(
  sub: StripeSubscription,
  fallbackUserId?: string | null
) {
  // Ignore subscriptions from other apps on a shared Stripe account.
  if (!(await isPopflockSubscription(sub))) {
    return;
  }

  const customerId = extractStripeId(sub.customer);
  const userId = await resolveUserId({
    metadataUserId: sub.metadata?.user_id ?? fallbackUserId,
    subscriptionId: sub.id,
    customerId,
  });
  if (!userId) return;

  const isPro = PRO_SUBSCRIPTION_STATUSES.has(sub.status);
  if (!isPro) {
    // Ignore stale cancellation/deletion webhooks for an older replaced subscription.
    const existing = await getUserProfile(userId);
    if (existing?.stripeSubscriptionId && existing.stripeSubscriptionId !== sub.id) {
      return;
    }
  }

  await updateUserBilling(userId, {
    plan: isPro ? "pro" : "free",
    stripeCustomerId: customerId,
    stripeSubscriptionId: sub.id,
    subscriptionStatus: sub.status,
    currentPeriodEnd: getSubscriptionPeriodEndIso(sub),
  });
}

async function handleCheckoutSessionFulfillment(session: StripeCheckoutSession) {
  // Ignore Checkout Sessions belonging to other apps on a shared Stripe account.
  if (!isPopflockCheckoutSession(session)) {
    return;
  }

  // Never grant entitlements while payment_status is "unpaid" (e.g. pending async payment).
  if (session.payment_status === "unpaid") {
    return;
  }

  const customerId = extractStripeId(session.customer);
  const subscriptionId = extractStripeId(session.subscription);
  const userId = await resolveUserId({
    metadataUserId: session.metadata?.user_id,
    clientReferenceId: session.client_reference_id,
    subscriptionId,
    customerId,
  });
  if (!userId) return;

  if (subscriptionId) {
    try {
      const sub = await retrieveSubscription(subscriptionId);
      await syncFromSubscriptionObject(sub, userId);
      return;
    } catch {
      // Fall through to direct activation if subscription fetch fails temporarily.
    }
  }

  await updateUserBilling(userId, {
    plan: "pro",
    stripeCustomerId: customerId,
    stripeSubscriptionId: subscriptionId,
    subscriptionStatus: "active",
  });
}

async function handleRiskRevocation(
  obj: Record<string, unknown>,
  reasonStatus: string
) {
  let customerId = extractStripeId(obj.customer);
  const chargeId =
    extractStripeId(obj.charge) ||
    (typeof obj.id === "string" && obj.id.startsWith("ch_") ? obj.id : null);

  if (!customerId && chargeId) {
    try {
      const charge = await retrieveCharge(chargeId);
      customerId = extractStripeId(charge.customer);
    } catch {
      // Ignore lookup failures so webhook processing doesn't loop forever on missing charges.
    }
  }

  const userId = await resolveUserId({ customerId });
  if (!userId) return;

  await updateUserBilling(userId, {
    plan: "free",
    subscriptionStatus: reasonStatus,
  });
}

export async function POST(req: Request) {
  try {
    const webhookSecret = getStripeWebhookSecret();
    if (!webhookSecret) {
      throw new ApiError(
        503,
        "WEBHOOK_NOT_CONFIGURED",
        "STRIPE_WEBHOOK_SECRET is not configured."
      );
    }

    const rawBody = await req.text();
    const signature = req.headers.get("stripe-signature");

    if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) {
      throw new ApiError(400, "INVALID_SIGNATURE", "Invalid Stripe webhook signature.");
    }

    let event: StripeWebhookEvent;
    try {
      event = JSON.parse(rawBody) as StripeWebhookEvent;
    } catch {
      throw new ApiError(400, "INVALID_JSON", "Webhook body must be valid JSON.");
    }

    const obj = event.data?.object ?? {};

    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        await handleCheckoutSessionFulfillment(obj as unknown as StripeCheckoutSession);
        break;
      }

      case "checkout.session.async_payment_failed": {
        const session = obj as unknown as StripeCheckoutSession;
        if (!isPopflockCheckoutSession(session)) {
          break;
        }
        const userId = await resolveUserId({
          metadataUserId: session.metadata?.user_id,
          clientReferenceId: session.client_reference_id,
          subscriptionId: extractStripeId(session.subscription),
          customerId: extractStripeId(session.customer),
        });
        if (userId) {
          await updateUserBilling(userId, {
            plan: "free",
            subscriptionStatus: "unpaid",
          });
        }
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        await syncFromSubscriptionObject(obj as unknown as StripeSubscription);
        break;
      }

      case "invoice.paid": {
        const invoice = obj as unknown as StripeInvoice;
        const subscriptionId =
          extractStripeId(invoice.subscription) ||
          extractStripeId(invoice.parent?.subscription_details?.subscription);
        if (!subscriptionId) {
          // Ignore non-subscription one-off invoices.
          break;
        }
        const customerId = extractStripeId(invoice.customer);
        try {
          const sub = await retrieveSubscription(subscriptionId);
          await syncFromSubscriptionObject(sub);
          break;
        } catch {
          // Fall through ONLY to an already-linked Popflock subscription ID so we never
          // confuse another app's subscription on a shared Stripe account.
        }
        const bySub = await findUserProfileByStripeSubscriptionId(subscriptionId);
        if (bySub) {
          await updateUserBilling(bySub.id, {
            plan: "pro",
            stripeCustomerId: customerId ?? undefined,
            stripeSubscriptionId: subscriptionId,
            subscriptionStatus: "active",
          });
        }
        break;
      }

      case "invoice.payment_failed": {
        const invoice = obj as unknown as StripeInvoice;
        const subscriptionId =
          extractStripeId(invoice.subscription) ||
          extractStripeId(invoice.parent?.subscription_details?.subscription);
        if (!subscriptionId) {
          break;
        }
        const bySub = await findUserProfileByStripeSubscriptionId(subscriptionId);
        if (bySub) {
          await updateUserBilling(bySub.id, {
            subscriptionStatus: "past_due",
          });
          break;
        }
        try {
          const sub = await retrieveSubscription(subscriptionId);
          if (await isPopflockSubscription(sub)) {
            const userId = await resolveUserId({
              metadataUserId: sub.metadata?.user_id,
              subscriptionId,
              customerId: extractStripeId(invoice.customer),
            });
            if (userId) {
              await updateUserBilling(userId, {
                subscriptionStatus: "past_due",
              });
            }
          }
        } catch {
          // Ignore unlinked subscription lookup failures.
        }
        break;
      }

      case "charge.dispute.created": {
        await handleRiskRevocation(obj, "disputed");
        break;
      }

      case "charge.refunded": {
        // Only revoke Pro on a full refund; partial goodwill refunds keep the subscription intact.
        if (obj.refunded === true) {
          await handleRiskRevocation(obj, "refunded");
        }
        break;
      }

      case "radar.early_fraud_warning.created": {
        await handleRiskRevocation(obj, "fraud_warning");
        break;
      }

      default:
        break;
    }

    return NextResponse.json({ received: true }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
