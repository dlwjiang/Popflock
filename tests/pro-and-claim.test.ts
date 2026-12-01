import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FREE_AI_CALLS_PER_FLOCK,
  FREE_MAX_TTL_HOURS,
  PERMANENT_EXPIRES_AT,
  isPermanentExpiresAt,
  isProfilePro,
} from "@/lib/plans";
import {
  claimCacheHost,
  consumeCacheAiCall,
  createCache,
  createPost,
  findUserProfileByStripeCustomerId,
  findUserProfileByStripeSubscriptionId,
  getCacheView,
  getUserProfile,
  isUserPro,
  listUserCaches,
  refundCacheAiCall,
  updateHostSettings,
  updateUserBilling,
} from "@/lib/store";
import { isStripeConfigured, verifyWebhookSignature } from "@/lib/stripe";
import { POST as webhookPost } from "@/app/api/billing/webhook/route";

const slug = "cedar-finch";
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "popflock-pro-"));
  vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(directory, "store.json"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe("Anonymous host claim & recovery", () => {
  it("allows an anonymous host to claim ownership once signed in, linking slots and persisting across devices", async () => {
    const created = await createCache({
      slug,
      prompt: "Anonymous workshop",
      displayName: "Anon Host",
    });

    expect(created.view.isHost).toBe(true);
    expect(created.view.hasOwner).toBe(false);

    // Publish a post as the anonymous host
    await createPost(
      slug,
      { hostToken: created.hostToken, authorToken: created.authorToken },
      { content: "Welcome everyone!" }
    );

    // Claiming without a signed-in user fails
    await expect(
      claimCacheHost(slug, { hostToken: created.hostToken })
    ).rejects.toMatchObject({ status: 401, code: "AUTH_REQUIRED" });

    // Claiming with wrong host token fails
    await expect(
      claimCacheHost(slug, { hostToken: "wrong-token", userId: "user-alice" })
    ).rejects.toMatchObject({ status: 403, code: "HOST_REQUIRED" });

    // Valid claim binds owner_user_id and host slots
    const claimRes = await claimCacheHost(slug, {
      hostToken: created.hostToken,
      authorToken: created.authorToken,
      userId: "user-alice",
    });
    expect(claimRes.claimed).toBe(true);
    expect(claimRes.alreadyOwned).toBe(false);
    expect(claimRes.view.hasOwner).toBe(true);
    expect(claimRes.view.isHost).toBe(true);

    // Fresh device with only userId (no hostToken/authorToken) still has full host + author access
    const freshDeviceView = await getCacheView(slug, { userId: "user-alice" });
    expect(freshDeviceView.status).toBe("ok");
    if (freshDeviceView.status === "ok") {
      expect(freshDeviceView.view.isHost).toBe(true);
      expect(freshDeviceView.view.hasOwner).toBe(true);
      expect(freshDeviceView.view.mySlotId).toBe(created.view.mySlotId);
    }

    // Shows up in Alice's owned flocks list
    const aliceFlocks = await listUserCaches("user-alice");
    expect(aliceFlocks).toHaveLength(1);
    expect(aliceFlocks[0]).toMatchObject({ slug, isHost: true });

    // Re-claiming by the same user is idempotent
    const secondClaim = await claimCacheHost(slug, {
      hostToken: created.hostToken,
      userId: "user-alice",
    });
    expect(secondClaim.claimed).toBe(false);
    expect(secondClaim.alreadyOwned).toBe(true);

    // Another user cannot hijack an already-claimed flock even with the old hostToken
    await expect(
      claimCacheHost(slug, { hostToken: created.hostToken, userId: "user-bob" })
    ).rejects.toMatchObject({ status: 409, code: "ALREADY_CLAIMED" });
  });
});

describe("Pro >24h lifespan gating", () => {
  it("blocks >24h creation and extensions for free users, and allows them for Pro users", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-05-01T10:00:00Z"));
    const startMs = Date.now();

    // Anonymous / free user cannot create a 7d flock
    await expect(
      createCache({ slug, ttlHours: 168 })
    ).rejects.toMatchObject({ status: 403, code: "PRO_REQUIRED" });

    // Signed-in free user cannot create a 7d flock either
    await expect(
      createCache({ slug, ttlHours: 48, ownerUserId: "user-free" })
    ).rejects.toMatchObject({ status: 403, code: "PRO_REQUIRED" });

    // Free 24h flock succeeds
    const freeFlock = await createCache({
      slug,
      ttlHours: FREE_MAX_TTL_HOURS,
      ownerUserId: "user-free",
    });
    expect(Date.parse(freeFlock.view.expiresAt)).toBe(startMs + 24 * 3_600_000);

    // Extending a 24h free flock even by 15m exceeds 24h total -> blocked
    await expect(
      updateHostSettings(slug, { userId: "user-free" }, { extendHours: 0.25 })
    ).rejects.toMatchObject({ status: 403, code: "PRO_REQUIRED" });

    // Reopening a free flock past 24h from creation -> blocked
    vi.setSystemTime(new Date(startMs + 25 * 3_600_000));
    await expect(
      updateHostSettings(slug, { userId: "user-free" }, { isFrozen: false })
    ).rejects.toMatchObject({ status: 403, code: "PRO_REQUIRED" });

    // Upgrade user to Pro -> creating a 7d flock and extending succeeds
    await updateUserBilling("user-pro", {
      plan: "pro",
      stripeCustomerId: "cus_test_123",
      stripeSubscriptionId: "sub_test_456",
      subscriptionStatus: "active",
      currentPeriodEnd: new Date(startMs + 30 * 24 * 3_600_000).toISOString(),
    });
    expect(await isUserPro("user-pro")).toBe(true);
    expect((await findUserProfileByStripeCustomerId("cus_test_123"))?.id).toBe("user-pro");
    expect((await findUserProfileByStripeSubscriptionId("sub_test_456"))?.id).toBe("user-pro");

    const proFlock = await createCache({
      slug: "maple-heron",
      ttlHours: 168,
      ownerUserId: "user-pro",
    });
    expect(proFlock.view.ownerIsPro).toBe(true);
    expect(proFlock.view.aiCallsLimit).toBeNull();
    expect(Date.parse(proFlock.view.expiresAt)).toBe(
      Date.now() + 168 * 3_600_000
    );
  });

  it("gates permanent flocks behind Pro and supports creating, upgrading, locking, and switching back to timed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-05-01T10:00:00Z"));

    // Anonymous and signed-in free users cannot create permanent flocks
    await expect(
      createCache({ slug: "anon-perm", permanent: true })
    ).rejects.toMatchObject({ status: 403, code: "PRO_REQUIRED" });

    await expect(
      createCache({ slug: "free-perm", permanent: true, ownerUserId: "user-free" })
    ).rejects.toMatchObject({ status: 403, code: "PRO_REQUIRED" });

    // Free user cannot convert an existing timed flock to permanent
    await createCache({
      slug: "free-timed",
      ttlHours: 1,
      ownerUserId: "user-free",
    });
    await expect(
      updateHostSettings("free-timed", { userId: "user-free" }, { permanent: true })
    ).rejects.toMatchObject({ status: 403, code: "PRO_REQUIRED" });

    // Upgrade to Pro
    await updateUserBilling("user-pro-perm", {
      plan: "pro",
      subscriptionStatus: "active",
    });

    // Pro user can create a permanent flock directly
    const permFlock = await createCache({
      slug: "oak-crane",
      permanent: true,
      ownerUserId: "user-pro-perm",
    });
    expect(permFlock.view.expiresAt).toBe(PERMANENT_EXPIRES_AT);
    expect(isPermanentExpiresAt(permFlock.view.expiresAt)).toBe(true);
    expect(permFlock.view.isFrozen).toBe(false);

    // Even years later, a permanent flock never auto-locks
    vi.setSystemTime(new Date("2036-05-01T10:00:00Z"));
    const futureView = await getCacheView("oak-crane", { userId: "user-pro-perm" });
    expect(futureView.status).toBe("ok");
    if (futureView.status === "ok") {
      expect(futureView.view.isFrozen).toBe(false);
      expect(isPermanentExpiresAt(futureView.view.expiresAt)).toBe(true);
    }

    // Manual lock and unlock preserve permanent status
    const locked = await updateHostSettings(
      "oak-crane",
      { userId: "user-pro-perm" },
      { isFrozen: true }
    );
    expect(locked.isFrozen).toBe(true);
    expect(isPermanentExpiresAt(locked.expiresAt)).toBe(true);

    const unlocked = await updateHostSettings(
      "oak-crane",
      { userId: "user-pro-perm" },
      { isFrozen: false }
    );
    expect(unlocked.isFrozen).toBe(false);
    expect(isPermanentExpiresAt(unlocked.expiresAt)).toBe(true);

    // Switching a permanent flock back to a timed lock works cleanly
    const timedNow = Date.now();
    const switchedToTimed = await updateHostSettings(
      "oak-crane",
      { userId: "user-pro-perm" },
      { ttlHours: 24 }
    );
    expect(isPermanentExpiresAt(switchedToTimed.expiresAt)).toBe(false);
    expect(Date.parse(switchedToTimed.expiresAt)).toBe(timedNow + 24 * 3_600_000);

    // Upgrading an expired flock to permanent unfreezes it and removes expiry
    vi.setSystemTime(new Date(timedNow + 48 * 3_600_000));
    const madePermanentAgain = await updateHostSettings(
      "oak-crane",
      { userId: "user-pro-perm" },
      { permanent: true }
    );
    expect(madePermanentAgain.isFrozen).toBe(false);
    expect(madePermanentAgain.expiresAt).toBe(PERMANENT_EXPIRES_AT);
  });
});

describe("Per-flock AI Recap 10-call free cap", () => {
  it("counts up to 10 calls, blocks the 11th, supports refunds, and lifts the limit for Pro", async () => {
    const created = await createCache({ slug, prompt: "AI test flock" });
    expect(created.view.aiCallsUsed).toBe(0);
    expect(created.view.aiCallsLimit).toBe(FREE_AI_CALLS_PER_FLOCK);

    for (let i = 1; i <= FREE_AI_CALLS_PER_FLOCK; i++) {
      const res = await consumeCacheAiCall(slug, FREE_AI_CALLS_PER_FLOCK);
      expect(res).toEqual({ allowed: true, aiCallCount: i });
    }

    // 11th call is blocked atomically
    const blocked = await consumeCacheAiCall(slug, FREE_AI_CALLS_PER_FLOCK);
    expect(blocked).toEqual({ allowed: false, aiCallCount: FREE_AI_CALLS_PER_FLOCK });

    // Refunding decrements by 1 so the 10th call can be retried
    const refunded = await refundCacheAiCall(slug);
    expect(refunded).toBe(FREE_AI_CALLS_PER_FLOCK - 1);

    const retried = await consumeCacheAiCall(slug, FREE_AI_CALLS_PER_FLOCK);
    expect(retried).toEqual({ allowed: true, aiCallCount: FREE_AI_CALLS_PER_FLOCK });

    // A Pro caller viewing a free flock gets unlimited AI Recaps (aiCallsLimit === null)
    await updateUserBilling("pro-viewer", { plan: "pro", subscriptionStatus: "active" });
    const proViewerResult = await getCacheView(slug, { userId: "pro-viewer" });
    expect(proViewerResult.status).toBe("ok");
    if (proViewerResult.status === "ok") {
      expect(proViewerResult.view.aiCallsLimit).toBeNull();
    }
  });
});

describe("Plan entitlement & Stripe webhook signature verification", () => {
  it("evaluates isProfilePro accurately across subscription statuses", () => {
    const now = Date.parse("2026-06-01T12:00:00Z");
    const future = new Date(now + 10 * 24 * 3_600_000).toISOString();
    const expiredWayBack = new Date(now - 7 * 24 * 3_600_000).toISOString();

    expect(isProfilePro(null, now)).toBe(false);
    expect(isProfilePro({ plan: "free" }, now)).toBe(false);
    expect(isProfilePro({ plan: "pro", subscriptionStatus: "active", currentPeriodEnd: future }, now)).toBe(true);
    expect(isProfilePro({ plan: "pro", subscriptionStatus: "trialing", currentPeriodEnd: future }, now)).toBe(true);
    expect(isProfilePro({ plan: "pro", subscriptionStatus: "canceled", currentPeriodEnd: future }, now)).toBe(false);
    expect(isProfilePro({ plan: "pro", subscriptionStatus: "active", currentPeriodEnd: expiredWayBack }, now)).toBe(false);
  });

  it("verifies valid Stripe webhook signatures and rejects tampered or stale payloads", () => {
    const secret = "whsec_test_secret_123456";
    const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
    const nowMs = Date.parse("2026-06-01T12:00:00Z");
    const ts = Math.floor(nowMs / 1000);
    const sig = createHmac("sha256", secret).update(`${ts}.${payload}`, "utf8").digest("hex");

    expect(verifyWebhookSignature(payload, `t=${ts},v1=${sig}`, secret, 300, nowMs)).toBe(true);
    expect(verifyWebhookSignature(`${payload} `, `t=${ts},v1=${sig}`, secret, 300, nowMs)).toBe(false);
    expect(verifyWebhookSignature(payload, `t=${ts},v1=deadbeef`, secret, 300, nowMs)).toBe(false);

    // Reject expired timestamps (> 5 min tolerance)
    const staleTs = ts - 600;
    const staleSig = createHmac("sha256", secret).update(`${staleTs}.${payload}`, "utf8").digest("hex");
    expect(verifyWebhookSignature(payload, `t=${staleTs},v1=${staleSig}`, secret, 300, nowMs)).toBe(false);
  });

  it("requires STRIPE_API_KEY, STRIPE_PRO_PRICE_ID, and STRIPE_WEBHOOK_SECRET in isStripeConfigured()", () => {
    vi.stubEnv("STRIPE_API_KEY", "sk_test_123");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_test_123");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    expect(isStripeConfigured()).toBe(false);

    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_123");
    expect(isStripeConfigured()).toBe(true);
  });

  it("handles webhook edge cases: partial vs full refund, stale subscription deletion, and one-off invoice", async () => {
    const secret = "whsec_webhook_edge_cases";
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);

    const makeSignedRequest = (event: Record<string, unknown>) => {
      const body = JSON.stringify(event);
      const ts = Math.floor(Date.now() / 1000);
      const sig = createHmac("sha256", secret)
        .update(`${ts}.${body}`, "utf8")
        .digest("hex");
      return new Request("http://localhost/api/billing/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": `t=${ts},v1=${sig}`,
        },
        body,
      });
    };

    // Seed an active Pro subscriber with sub_new
    await updateUserBilling("user-pro-sub", {
      plan: "pro",
      stripeCustomerId: "cus_edge_1",
      stripeSubscriptionId: "sub_new",
      subscriptionStatus: "active",
    });

    // 1. Stale customer.subscription.deleted for an older replaced subscription must NOT revoke sub_new
    const staleDelRes = await webhookPost(
      makeSignedRequest({
        id: "evt_stale_del",
        type: "customer.subscription.deleted",
        data: {
          object: {
            id: "sub_old",
            status: "canceled",
            customer: "cus_edge_1",
            metadata: { app: "popflock", user_id: "user-pro-sub" },
          },
        },
      })
    );
    expect(staleDelRes.status).toBe(200);
    expect((await getUserProfile("user-pro-sub"))?.plan).toBe("pro");
    expect((await getUserProfile("user-pro-sub"))?.stripeSubscriptionId).toBe("sub_new");

    // 2. Partial refund (refunded: false) keeps Pro intact
    const partialRefundRes = await webhookPost(
      makeSignedRequest({
        id: "evt_partial_refund",
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_1",
            customer: "cus_edge_1",
            refunded: false,
          },
        },
      })
    );
    expect(partialRefundRes.status).toBe(200);
    expect((await getUserProfile("user-pro-sub"))?.plan).toBe("pro");

    // 3. Full refund (refunded: true) revokes Pro
    const fullRefundRes = await webhookPost(
      makeSignedRequest({
        id: "evt_full_refund",
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_1",
            customer: "cus_edge_1",
            refunded: true,
          },
        },
      })
    );
    expect(fullRefundRes.status).toBe(200);
    expect((await getUserProfile("user-pro-sub"))?.plan).toBe("free");
    expect((await getUserProfile("user-pro-sub"))?.subscriptionStatus).toBe("refunded");

    // 4. Non-subscription one-off invoice.paid must NOT grant Pro
    await updateUserBilling("user-free-cust", {
      plan: "free",
      stripeCustomerId: "cus_free_oneoff",
      subscriptionStatus: null,
    });
    const oneOffInvoiceRes = await webhookPost(
      makeSignedRequest({
        id: "evt_oneoff_inv",
        type: "invoice.paid",
        data: {
          object: {
            id: "in_oneoff_1",
            customer: "cus_free_oneoff",
          },
        },
      })
    );
    expect(oneOffInvoiceRes.status).toBe(200);
    expect((await getUserProfile("user-free-cust"))?.plan).toBe("free");

    // 5. Shared-account isolation: events from another app (missing app="popflock") are ignored
    const foreignCheckoutRes = await webhookPost(
      makeSignedRequest({
        id: "evt_foreign_checkout",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_foreign_1",
            payment_status: "paid",
            customer: "cus_theory_a_1",
            subscription: "sub_theory_a_1",
            client_reference_id: "user-foreign",
            metadata: { user_id: "user-foreign", offer: "premium" },
          },
        },
      })
    );
    expect(foreignCheckoutRes.status).toBe(200);
    expect(await getUserProfile("user-foreign")).toBeNull();

    const foreignSubRes = await webhookPost(
      makeSignedRequest({
        id: "evt_foreign_sub",
        type: "customer.subscription.created",
        data: {
          object: {
            id: "sub_theory_a_1",
            status: "active",
            customer: "cus_theory_a_1",
            metadata: { user_id: "user-foreign", app: "theory_a" },
          },
        },
      })
    );
    expect(foreignSubRes.status).toBe(200);
    expect(await getUserProfile("user-foreign")).toBeNull();

    // 6. Popflock-tagged checkout.session.completed DOES grant Pro
    const popflockCheckoutRes = await webhookPost(
      makeSignedRequest({
        id: "evt_popflock_checkout",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_popflock_1",
            payment_status: "paid",
            customer: "cus_popflock_1",
            subscription: null,
            client_reference_id: "user-popflock-buyer",
            metadata: { app: "popflock", user_id: "user-popflock-buyer" },
          },
        },
      })
    );
    expect(popflockCheckoutRes.status).toBe(200);
    expect((await getUserProfile("user-popflock-buyer"))?.plan).toBe("pro");
  });

  it("immediately invalidates the plan cache when updateUserBilling changes a user's tier", async () => {
    const created = await createCache({
      slug: "birch-wren",
      prompt: "Cache invalidation check",
      ownerUserId: "user-cache-flip",
    });
    expect(created.view.ownerIsPro).toBe(false);
    expect(created.view.aiCallsLimit).toBe(FREE_AI_CALLS_PER_FLOCK);

    // Populate 30s plan cache via getCacheView
    const before = await getCacheView("birch-wren", { userId: "user-cache-flip" });
    expect(before.status).toBe("ok");
    if (before.status === "ok") {
      expect(before.view.ownerIsPro).toBe(false);
      expect(before.view.aiCallsLimit).toBe(FREE_AI_CALLS_PER_FLOCK);
    }

    // Upgrade -> cache must reflect Pro immediately without waiting 30s
    await updateUserBilling("user-cache-flip", {
      plan: "pro",
      subscriptionStatus: "active",
    });
    const afterUpgrade = await getCacheView("birch-wren", { userId: "user-cache-flip" });
    expect(afterUpgrade.status).toBe("ok");
    if (afterUpgrade.status === "ok") {
      expect(afterUpgrade.view.ownerIsPro).toBe(true);
      expect(afterUpgrade.view.aiCallsLimit).toBeNull();
    }

    // Downgrade -> cache must reflect Free immediately
    await updateUserBilling("user-cache-flip", {
      plan: "free",
      subscriptionStatus: "canceled",
    });
    const afterDowngrade = await getCacheView("birch-wren", { userId: "user-cache-flip" });
    expect(afterDowngrade.status).toBe("ok");
    if (afterDowngrade.status === "ok") {
      expect(afterDowngrade.view.ownerIsPro).toBe(false);
      expect(afterDowngrade.view.aiCallsLimit).toBe(FREE_AI_CALLS_PER_FLOCK);
    }
  });
});
