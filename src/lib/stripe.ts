import { createHmac, timingSafeEqual } from "crypto";
import { DEFAULT_SITE_URL, getSiteUrl } from "./site";
import { ApiError } from "./store";

const STRIPE_API_BASE = "https://api.stripe.com/v1";
export const STRIPE_API_VERSION = "2026-09-30.endive";
export const STRIPE_INTEGRATION_IDENTIFIER = "popflock_pro_k7m2x9qp";
export const POPFLOCK_STRIPE_APP_TAG = "popflock";

export interface StripeCheckoutSession {
  id: string;
  url: string | null;
  customer: string | { id: string } | null;
  subscription: string | { id: string } | null;
  payment_status?: string | null;
  client_reference_id?: string | null;
  metadata?: Record<string, string> | null;
}

export interface StripePortalSession {
  id: string;
  url: string;
}

export interface StripeSubscription {
  id: string;
  customer: string | { id: string };
  status: string;
  current_period_end?: number | null;
  items?: {
    data?: Array<{
      current_period_end?: number | null;
      price?: { id?: string | null } | null;
    }>;
  };
  metadata?: Record<string, string> | null;
}

export interface StripeInvoice {
  id: string;
  customer: string | { id: string } | null;
  subscription?: string | { id: string } | null;
  parent?: {
    subscription_details?: {
      subscription?: string | { id: string } | null;
    } | null;
  } | null;
}

export interface StripeCharge {
  id: string;
  customer: string | { id: string } | null;
  invoice?: string | { id: string } | null;
  payment_intent?: string | { id: string } | null;
}

export interface StripePrice {
  id: string;
  active: boolean;
  currency: string;
  unit_amount: number | null;
  recurring?: {
    interval: "day" | "week" | "month" | "year";
    interval_count: number;
  } | null;
}

export interface ProPriceDisplay {
  formattedAmount: string;
  interval: "month" | "year" | "week" | "day" | null;
  currency: string;
  isLiveStripePrice: boolean;
}

export interface StripeWebhookEvent {
  id: string;
  type: string;
  created?: number;
  data: {
    object: Record<string, unknown>;
  };
}

function getStripeApiKey(): string | null {
  const key = process.env.STRIPE_API_KEY?.trim() || process.env.STRIPE_SECRET_KEY?.trim() || "";
  return key.length > 0 ? key : null;
}

export function getStripeProPriceId(): string | null {
  const priceId = process.env.STRIPE_PRO_PRICE_ID?.trim() || "";
  return priceId.length > 0 ? priceId : null;
}

export function getStripeWebhookSecret(): string | null {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || "";
  return secret.length > 0 ? secret : null;
}

export function getStripePortalConfigurationId(): string | null {
  const configId = process.env.STRIPE_PORTAL_CONFIGURATION_ID?.trim() || "";
  return configId.length > 0 ? configId : null;
}

export function isStripeConfigured(): boolean {
  return Boolean(getStripeApiKey() && getStripeProPriceId() && getStripeWebhookSecret());
}

export function extractStripeId(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  if (
    value &&
    typeof value === "object" &&
    "id" in value &&
    typeof (value as { id?: unknown }).id === "string"
  ) {
    const id = (value as { id: string }).id.trim();
    return id.length > 0 ? id : null;
  }
  return null;
}

export function getSubscriptionPeriodEndIso(sub: StripeSubscription): string | null {
  const topLevel =
    typeof sub.current_period_end === "number" && Number.isFinite(sub.current_period_end)
      ? sub.current_period_end
      : null;
  const itemLevel = sub.items?.data
    ?.map((item) => item.current_period_end)
    .find((ts): ts is number => typeof ts === "number" && Number.isFinite(ts));
  const unixSeconds = topLevel ?? itemLevel ?? null;
  return unixSeconds ? new Date(unixSeconds * 1000).toISOString() : null;
}

async function stripeRequest<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  params?: URLSearchParams,
  options?: { idempotencyKey?: string }
): Promise<T> {
  const apiKey = getStripeApiKey();
  if (!apiKey) {
    throw new ApiError(
      503,
      "BILLING_NOT_CONFIGURED",
      "Stripe billing is not configured on this server yet."
    );
  }

  const res = await fetch(`${STRIPE_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Stripe-Version": STRIPE_API_VERSION,
      ...(method === "POST"
        ? { "Content-Type": "application/x-www-form-urlencoded" }
        : {}),
      ...(options?.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
    },
    body: method === "POST" && params ? params.toString() : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: string };
  };

  if (!res.ok) {
    const message = json.error?.message || `Stripe API error (${res.status})`;
    throw new ApiError(502, "STRIPE_ERROR", message);
  }

  return json as T;
}

export async function createCheckoutSession(input: {
  userId: string;
  email?: string | null;
  stripeCustomerId?: string | null;
  successUrl: string;
  cancelUrl: string;
  idempotencyKey?: string;
}): Promise<StripeCheckoutSession> {
  const priceId = getStripeProPriceId();
  if (!priceId) {
    throw new ApiError(
      503,
      "BILLING_NOT_CONFIGURED",
      "STRIPE_PRO_PRICE_ID is not configured on this server yet."
    );
  }

  const params = new URLSearchParams();
  params.set("mode", "subscription");
  params.set("line_items[0][price]", priceId);
  params.set("line_items[0][quantity]", "1");
  params.set("success_url", input.successUrl);
  params.set("cancel_url", input.cancelUrl);
  params.set("client_reference_id", input.userId);
  params.set("allow_promotion_codes", "true");
  params.set("integration_identifier", STRIPE_INTEGRATION_IDENTIFIER);
  params.set("metadata[app]", POPFLOCK_STRIPE_APP_TAG);
  params.set("metadata[user_id]", input.userId);
  params.set("subscription_data[metadata][app]", POPFLOCK_STRIPE_APP_TAG);
  params.set("subscription_data[metadata][user_id]", input.userId);

  const siteUrl = getSiteUrl();
  const legalOrigin = siteUrl.startsWith("https://") ? siteUrl : DEFAULT_SITE_URL;
  params.set("consent_collection[terms_of_service]", "required");
  params.set(
    "custom_text[terms_of_service_acceptance][message]",
    `I agree to the Popflock [Terms of Service](${legalOrigin}/terms) and [Privacy Policy](${legalOrigin}/privacy).`
  );

  if (input.stripeCustomerId?.trim()) {
    params.set("customer", input.stripeCustomerId.trim());
  } else if (input.email?.trim()) {
    params.set("customer_email", input.email.trim());
  }

  // Note: payment_method_types is intentionally omitted so Stripe dynamically
  // enables the best payment methods configured in the Dashboard.
  return stripeRequest<StripeCheckoutSession>(
    "POST",
    "/checkout/sessions",
    params,
    input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined
  );
}

export async function createBillingPortalSession(input: {
  stripeCustomerId: string;
  returnUrl: string;
}): Promise<StripePortalSession> {
  const params = new URLSearchParams();
  params.set("customer", input.stripeCustomerId);
  params.set("return_url", input.returnUrl);
  const configurationId = getStripePortalConfigurationId();
  if (configurationId) {
    params.set("configuration", configurationId);
  }
  return stripeRequest<StripePortalSession>("POST", "/billing_portal/sessions", params);
}

export async function retrieveSubscription(subscriptionId: string): Promise<StripeSubscription> {
  return stripeRequest<StripeSubscription>(
    "GET",
    `/subscriptions/${encodeURIComponent(subscriptionId)}`
  );
}

export async function listCustomerSubscriptions(
  customerId: string
): Promise<StripeSubscription[]> {
  const trimmed = customerId.trim();
  if (!trimmed || !getStripeApiKey()) return [];
  const query = new URLSearchParams({
    customer: trimmed,
    status: "all",
    limit: "25",
  });
  const res = await stripeRequest<{ data?: StripeSubscription[] }>(
    "GET",
    `/subscriptions?${query.toString()}`
  );
  return Array.isArray(res.data) ? res.data : [];
}

/**
 * Cancels a Stripe subscription immediately (used during GDPR account erasure).
 * Treats already-canceled or missing subscriptions as already resolved.
 */
export async function cancelSubscription(subscriptionId: string): Promise<boolean> {
  const trimmed = subscriptionId.trim();
  if (!trimmed) return false;

  const apiKey = getStripeApiKey();
  if (!apiKey) return false;

  const res = await fetch(
    `${STRIPE_API_BASE}/subscriptions/${encodeURIComponent(trimmed)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Stripe-Version": STRIPE_API_VERSION,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    }
  );

  if (res.ok) return true;

  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: string };
  };
  const code = json.error?.code || "";
  const message = json.error?.message || `Stripe API error (${res.status})`;

  if (
    res.status === 404 ||
    code === "resource_missing" ||
    /already canceled|no such subscription/i.test(message)
  ) {
    return false;
  }

  throw new ApiError(502, "STRIPE_ERROR", message);
}

export async function retrieveInvoice(invoiceId: string): Promise<StripeInvoice> {
  return stripeRequest<StripeInvoice>("GET", `/invoices/${encodeURIComponent(invoiceId)}`);
}

export async function retrieveCharge(chargeId: string): Promise<StripeCharge> {
  return stripeRequest<StripeCharge>("GET", `/charges/${encodeURIComponent(chargeId)}`);
}

export async function retrievePrice(priceId: string): Promise<StripePrice> {
  return stripeRequest<StripePrice>("GET", `/prices/${encodeURIComponent(priceId)}`);
}

let cachedPriceDisplay: { priceId: string; value: ProPriceDisplay; expiresAt: number } | null = null;

/**
 * Fetches and formats the configured Stripe Pro Price for display on /pricing,
 * with a 5-minute in-memory cache and graceful fallback when Stripe is unconfigured.
 */
export async function getProPriceDisplay(): Promise<ProPriceDisplay | null> {
  const priceId = getStripeProPriceId();
  const apiKey = getStripeApiKey();
  if (!priceId || !apiKey) return null;

  const now = Date.now();
  if (cachedPriceDisplay && cachedPriceDisplay.priceId === priceId && cachedPriceDisplay.expiresAt > now) {
    return cachedPriceDisplay.value;
  }

  try {
    const price = await retrievePrice(priceId);
    if (typeof price.unit_amount !== "number" || !Number.isFinite(price.unit_amount)) {
      return null;
    }
    const currency = (price.currency || "usd").toUpperCase();
    const major = price.unit_amount / 100;
    const isWhole = Number.isInteger(major);
    const formattedAmount = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: isWhole ? 0 : 2,
    }).format(major);

    const value: ProPriceDisplay = {
      formattedAmount,
      interval: price.recurring?.interval ?? null,
      currency,
      isLiveStripePrice: true,
    };
    cachedPriceDisplay = { priceId, value, expiresAt: now + 5 * 60_000 };
    return value;
  } catch {
    return null;
  }
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string,
  toleranceSeconds = 300,
  nowMs = Date.now()
): boolean {
  if (!signatureHeader || !webhookSecret) return false;

  const parts = signatureHeader.split(",").map((part) => part.trim());
  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key === "t") {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) timestamp = parsed;
    } else if (key === "v1" && val.length > 0) {
      signatures.push(val);
    }
  }

  if (timestamp === null || signatures.length === 0) {
    return false;
  }

  const ageSeconds = Math.abs(Math.floor(nowMs / 1000) - timestamp);
  if (ageSeconds > toleranceSeconds) {
    return false;
  }

  const expectedHex = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "utf8");

  return signatures.some((sig) => {
    const actualBuf = Buffer.from(sig, "utf8");
    if (actualBuf.length !== expectedBuf.length) return false;
    return timingSafeEqual(actualBuf, expectedBuf);
  });
}
