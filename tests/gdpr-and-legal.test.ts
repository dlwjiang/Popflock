import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { metadata as privacyMetadata } from "@/app/privacy/page";
import { metadata as termsMetadata } from "@/app/terms/page";
import {
  clearAllLocalBrowserData,
  exportLocalBrowserData,
  saveCacheCredentials,
  savePreferredName,
} from "@/lib/client-storage";
import {
  CONSENT_STORAGE_KEY,
  CONSENT_VERSION,
  clearStoredConsent,
  parseStoredConsent,
  resolveInitialConsent,
  saveStoredConsent,
} from "@/lib/consent";
import { readCacheMedia, uploadCacheMedia } from "@/lib/media-store";
import { hashSecret } from "@/lib/crypto";
import {
  createCache,
  createPost,
  deleteUserData,
  exportUserData,
  getCacheView,
  getUserProfile,
  recordMediaUpload,
  toggleVote,
  updateUserBilling,
  upsertUserProfile,
} from "@/lib/store";
import { createCheckoutSession } from "@/lib/stripe";
import { buildLegalPageJsonLd } from "@/lib/structured-data";
import type { AuthUserSummary } from "@/lib/types";

const mockedAuthUser: { current: AuthUserSummary | null } = { current: null };

vi.mock("@/lib/supabase-server", async () => {
  const actual = await vi.importActual<typeof import("@/lib/supabase-server")>(
    "@/lib/supabase-server"
  );
  return {
    ...actual,
    getAuthenticatedUser: vi.fn(async () => mockedAuthUser.current),
    createSupabaseServerAuthClient: vi.fn(async () => null),
  };
});

import { GET as getAccountExport } from "@/app/api/account/export/route";
import { DELETE as deleteAccountRoute } from "@/app/api/account/route";

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe("GDPR consent storage & browser privacy signals", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses valid stored consent and rejects malformed or mismatched versions", () => {
    expect(parseStoredConsent(null)).toBeNull();
    expect(parseStoredConsent("not-json")).toBeNull();
    expect(
      parseStoredConsent(JSON.stringify({ version: 999, analytics: true }))
    ).toBeNull();
    expect(
      parseStoredConsent(JSON.stringify({ version: CONSENT_VERSION, analytics: "yes" }))
    ).toBeNull();

    const parsed = parseStoredConsent(
      JSON.stringify({
        version: CONSENT_VERSION,
        analytics: true,
        updatedAt: "2026-12-03T00:00:00.000Z",
      })
    );
    expect(parsed).toEqual({
      version: CONSENT_VERSION,
      analytics: true,
      updatedAt: "2026-12-03T00:00:00.000Z",
    });
  });

  it("defaults analytics OFF until explicit consent and automatically honors GPC/DNT", () => {
    const localStorage = createMemoryStorage();
    const sessionStorage = createMemoryStorage();

    vi.stubGlobal("window", {
      localStorage,
      sessionStorage,
      navigator: { globalPrivacyControl: false, doNotTrack: "0" },
    });

    // Fresh visitor: undecided, analytics strictly OFF
    expect(resolveInitialConsent()).toMatchObject({
      decided: false,
      analyticsEnabled: false,
      signals: { gpc: false, dnt: false },
    });

    // Explicitly accept
    saveStoredConsent(true);
    expect(resolveInitialConsent()).toMatchObject({
      decided: true,
      analyticsEnabled: true,
    });

    // Withdraw consent
    saveStoredConsent(false);
    expect(resolveInitialConsent()).toMatchObject({
      decided: true,
      analyticsEnabled: false,
    });

    clearStoredConsent();

    // Global Privacy Control auto-opts out without nagging banner
    vi.stubGlobal("window", {
      localStorage,
      sessionStorage,
      navigator: { globalPrivacyControl: true, doNotTrack: null },
    });
    expect(resolveInitialConsent()).toMatchObject({
      decided: true,
      analyticsEnabled: false,
      signals: { gpc: true, dnt: false },
    });

    // Do Not Track auto-opts out without nagging banner
    vi.stubGlobal("window", {
      localStorage,
      sessionStorage,
      navigator: { globalPrivacyControl: false, doNotTrack: "1" },
    });
    expect(resolveInitialConsent()).toMatchObject({
      decided: true,
      analyticsEnabled: false,
      signals: { gpc: false, dnt: true },
    });
  });

  it("exports redacted local browser data and wipes Popflock keys cleanly", () => {
    const localStorage = createMemoryStorage();
    const sessionStorage = createMemoryStorage();
    localStorage.setItem("unrelated:key", "keep-me");
    sessionStorage.setItem("popflock:intro-played", "1");

    vi.stubGlobal("window", {
      localStorage,
      sessionStorage,
      navigator: {},
    });

    savePreferredName("Ada");
    saveCacheCredentials("amber-otter", {
      authorToken: "secret-author-token",
      hostToken: "secret-host-token",
      pin: "1234",
    });
    saveStoredConsent(false);

    const exported = exportLocalBrowserData();
    const serialized = JSON.stringify(exported);
    expect(exported.preferences.preferredName).toBe("Ada");
    expect(exported.localFlockSessions).toEqual([
      {
        slug: "amber-otter",
        hasAuthorToken: true,
        hasHostToken: true,
        hasSavedPin: true,
      },
    ]);
    // Raw secrets must never leak into the local summary export
    expect(serialized).not.toContain("secret-author-token");
    expect(serialized).not.toContain("secret-host-token");
    expect(serialized).not.toContain("1234");

    // Preserve consent while wiping Popflock data
    const removedKeepConsent = clearAllLocalBrowserData({ preserveConsent: true });
    expect(removedKeepConsent).toBeGreaterThanOrEqual(3);
    expect(localStorage.getItem(CONSENT_STORAGE_KEY)).not.toBeNull();
    expect(localStorage.getItem("unrelated:key")).toBe("keep-me");
    expect(localStorage.getItem("geocache:cred:amber-otter")).toBeNull();

    // Wipe including consent
    clearAllLocalBrowserData({ preserveConsent: false });
    expect(localStorage.getItem(CONSENT_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem("unrelated:key")).toBe("keep-me");
  });
});

describe("Store GDPR exportUserData & deleteUserData", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "popflock-gdpr-store-"));
    vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(dir, "store.json"));
    vi.stubEnv("GEOCACHE_MEDIA_DIR", join(dir, "media"));
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    mockedAuthUser.current = null;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it("exports user profile, hosted flocks, posts, and votes without internal secret hashes", async () => {
    const userId = "user-gdpr-1";
    const otherUserId = "user-other-2";

    await upsertUserProfile(userId, { displayName: "Ada", avatarId: "fox" });

    const created = await createCache({
      prompt: "Sprint retro",
      displayName: "Ada",
      pin: "4242",
      ownerUserId: userId,
    });
    const otherCreated = await createCache({
      prompt: "Other user's room",
      displayName: "Bob",
      ownerUserId: otherUserId,
    });

    const post = await createPost(
      created.slug,
      { authorToken: created.authorToken, pin: "4242", userId },
      { content: "Ship GDPR controls", displayName: "Ada" }
    );
    const otherPost = await createPost(
      otherCreated.slug,
      { userId },
      { content: "Joined as Ada", displayName: "Ada" }
    );

    await toggleVote(
      created.slug,
      { authorToken: created.authorToken, pin: "4242", userId },
      post.postId
    );

    const exported = await exportUserData(userId);
    const serialized = JSON.stringify(exported);

    expect(exported.schemaVersion).toBe(1);
    expect(exported.userId).toBe(userId);
    expect(exported.profile?.displayName).toBe("Ada");
    expect(exported.hostedFlocks).toHaveLength(1);
    expect(exported.hostedFlocks[0]).toMatchObject({
      slug: created.slug,
      prompt: "Sprint retro",
      hasPin: true,
    });
    expect(exported.posts.map((p) => p.id)).toEqual(
      expect.arrayContaining([post.postId, otherPost.postId])
    );
    expect(exported.votes).toHaveLength(1);
    expect(exported.votes[0].targetSlotId).toBe(post.postId);

    // Must not contain other user's hosted flocks or raw/hashed secrets
    expect(exported.hostedFlocks.some((f) => f.slug === otherCreated.slug)).toBe(false);
    expect(serialized).not.toContain("hostTokenHash");
    expect(serialized).not.toContain("pinHash");
    expect(serialized).not.toContain("authorTokenHash");
    expect(serialized).not.toContain("4242");
  });

  it("erases posts & removes uploaded media while keeping hosted flocks detached when deleteHostedFlocks is false", async () => {
    const userId = "user-erase-1";
    await upsertUserProfile(userId, { displayName: "Ada" });

    const created = await createCache({
      prompt: "Team room",
      displayName: "Ada",
      ownerUserId: userId,
    });
    const attachment = await uploadCacheMedia(created.slug, TINY_PNG, {
      width: 1,
      height: 1,
    });
    await recordMediaUpload({
      id: attachment.id,
      cacheSlug: created.slug,
      uploaderTokenHash: hashSecret(created.authorToken),
      mime: attachment.mime,
      sizeBytes: attachment.sizeBytes ?? TINY_PNG.byteLength,
      slotId: null,
      createdAt: new Date().toISOString(),
    });
    const post = await createPost(
      created.slug,
      { authorToken: created.authorToken, userId },
      {
        content: "Confidential screenshot",
        displayName: "Ada",
        attachments: [attachment],
      }
    );

    expect(await readCacheMedia(created.slug, attachment.id, attachment.mime)).not.toBeNull();

    const result = await deleteUserData(userId, {
      deleteHostedFlocks: false,
      erasePosts: true,
    });

    expect(result).toMatchObject({
      deletedHostedFlocks: 0,
      detachedHostedFlocks: 1,
      erasedPosts: 1,
      deletedProfile: true,
    });
    expect(await getUserProfile(userId)).toBeNull();

    // Room still exists, post is anonymized, and attachment file is deleted
    const res = await getCacheView(created.slug, {});
    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      const erasedSlot = res.view.slots.find((s) => s.id === post.postId);
      expect(erasedSlot?.displayName).toBe("Deleted user");
      expect(erasedSlot?.content).toBe("[Removed by user]");
      expect(erasedSlot?.attachments).toBeUndefined();
    }
    expect(await readCacheMedia(created.slug, attachment.id, attachment.mime)).toBeNull();
  });

  it("deletes hosted flocks and their media folder when deleteHostedFlocks is true, and unlinks remaining posts when erasePosts is false", async () => {
    const userId = "user-erase-2";
    const otherUserId = "user-host-other";
    await upsertUserProfile(userId, { displayName: "Grace" });

    const ownFlock = await createCache({
      prompt: "My room",
      displayName: "Grace",
      ownerUserId: userId,
    });
    const ownAttachment = await uploadCacheMedia(ownFlock.slug, TINY_PNG);

    const otherFlock = await createCache({
      prompt: "Shared room",
      displayName: "Bob",
      ownerUserId: otherUserId,
    });
    const joinedPost = await createPost(
      otherFlock.slug,
      { userId },
      { content: "Keep this helpful note", displayName: "Grace" }
    );

    const result = await deleteUserData(userId, {
      deleteHostedFlocks: true,
      erasePosts: false,
    });

    expect(result).toMatchObject({
      deletedHostedFlocks: 1,
      detachedHostedFlocks: 0,
      erasedPosts: 0,
      unlinkedPosts: 1,
      deletedProfile: true,
    });

    expect((await getCacheView(ownFlock.slug, {})).status).toBe("not_found");
    expect(await readCacheMedia(ownFlock.slug, ownAttachment.id, ownAttachment.mime)).toBeNull();

    // Unlinked post in other user's flock keeps its content intact
    const otherRes = await getCacheView(otherFlock.slug, {});
    expect(otherRes.status).toBe("ok");
    if (otherRes.status === "ok") {
      const kept = otherRes.view.slots.find((s) => s.id === joinedPost.postId);
      expect(kept?.content).toBe("Keep this helpful note");
    }
    expect((await exportUserData(userId)).posts).toHaveLength(0);
  });
});

describe("GDPR API routes (/api/account/export & /api/account)", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "popflock-gdpr-api-"));
    vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(dir, "store.json"));
    vi.stubEnv("GEOCACHE_MEDIA_DIR", join(dir, "media"));
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("STRIPE_API_KEY", "");
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    mockedAuthUser.current = null;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it("rejects unauthenticated requests with 401 AUTH_REQUIRED", async () => {
    const exportRes = await getAccountExport();
    expect(exportRes.status).toBe(401);
    expect(await exportRes.json()).toMatchObject({ code: "AUTH_REQUIRED" });

    const delRes = await deleteAccountRoute(
      new Request("https://popflock.example.com/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE" }),
      })
    );
    expect(delRes.status).toBe(401);
    expect(await delRes.json()).toMatchObject({ code: "AUTH_REQUIRED" });
  });

  it("exports authenticated user data as a no-store JSON attachment", async () => {
    mockedAuthUser.current = {
      id: "user-api-export",
      email: "ada@example.com",
      displayName: "Ada",
      avatarUrl: null,
      provider: "github",
    };

    await upsertUserProfile("user-api-export", { displayName: "Ada" });
    await createCache({
      prompt: "Export test",
      displayName: "Ada",
      ownerUserId: "user-api-export",
    });

    const res = await getAccountExport();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="popflock-data-export-\d{4}-\d{2}-\d{2}\.json"$/
    );

    const payload = await res.json();
    expect(payload.account).toMatchObject({
      id: "user-api-export",
      email: "ada@example.com",
      provider: "github",
    });
    expect(payload.hostedFlocks).toHaveLength(1);
  });

  it("requires explicit DELETE confirmation and cancels active Stripe subscription on account deletion", async () => {
    mockedAuthUser.current = {
      id: "user-api-delete",
      email: "pro@example.com",
      displayName: "Pro User",
      avatarUrl: null,
      provider: "google",
    };

    await updateUserBilling("user-api-delete", {
      plan: "pro",
      stripeCustomerId: "cus_test_123",
      stripeSubscriptionId: "sub_test_456",
      subscriptionStatus: "active",
    });

    // Wrong confirmation rejected
    const badRes = await deleteAccountRoute(
      new Request("https://popflock.example.com/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "delete" }),
      })
    );
    expect(badRes.status).toBe(400);
    expect(await badRes.json()).toMatchObject({ code: "CONFIRMATION_REQUIRED" });

    // Valid confirmation cancels Stripe subscription and deletes user
    vi.stubEnv("STRIPE_API_KEY", "sk_test_mock");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "sub_test_456", status: "canceled" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const okRes = await deleteAccountRoute(
      new Request("https://popflock.example.com/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: "DELETE",
          erasePosts: true,
          deleteHostedFlocks: true,
        }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store");
    const body = await okRes.json();
    expect(body).toMatchObject({
      deleted: true,
      canceledSubscription: true,
      deletedProfile: true,
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.stripe.com/v1/subscriptions/sub_test_456",
      expect.objectContaining({ method: "DELETE" })
    );
    expect(await getUserProfile("user-api-delete")).toBeNull();
  });
});

describe("Legal pages metadata & structured data", () => {
  it("exposes canonical metadata for /privacy and /terms", () => {
    expect(privacyMetadata.alternates?.canonical).toBe("/privacy");
    expect(termsMetadata.alternates?.canonical).toBe("/terms");
  });

  it("builds valid WebPage + BreadcrumbList JSON-LD for legal pages", () => {
    const jsonLd = buildLegalPageJsonLd("https://popflock.example.com/", {
      slug: "privacy",
      name: "Privacy Policy",
      description: "Popflock Privacy Policy",
      dateModified: "2026-12-03",
    });
    const graph = jsonLd["@graph"] as Array<Record<string, unknown>>;
    expect(graph.map((node) => node["@type"])).toEqual(["WebPage", "BreadcrumbList"]);
    expect(graph[0]).toMatchObject({
      url: "https://popflock.example.com/privacy",
      dateModified: "2026-12-03",
    });
    expect(graph[1].itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Home", item: "https://popflock.example.com/" },
      {
        "@type": "ListItem",
        position: 2,
        name: "Privacy Policy",
        item: "https://popflock.example.com/privacy",
      },
    ]);
  });

  it("includes Popflock Terms & Privacy consent collection in Stripe Checkout sessions", async () => {
    vi.stubEnv("STRIPE_API_KEY", "sk_test_mock");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_test_pro");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://popflock.theory-a.com");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "cs_test_123",
          url: "https://checkout.stripe.com/c/pay/cs_test_123",
          customer: null,
          subscription: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    try {
      await createCheckoutSession({
        userId: "user-checkout-1",
        email: "ada@example.com",
        successUrl: "https://popflock.theory-a.com/pricing?billing=success",
        cancelUrl: "https://popflock.theory-a.com/pricing?billing=canceled",
      });

      const [, init] = fetchSpy.mock.calls[0];
      const bodyParams = new URLSearchParams(String(init?.body ?? ""));
      expect(bodyParams.get("consent_collection[terms_of_service]")).toBe("required");
      expect(bodyParams.get("custom_text[terms_of_service_acceptance][message]")).toBe(
        "I agree to the Popflock [Terms of Service](https://popflock.theory-a.com/terms) and [Privacy Policy](https://popflock.theory-a.com/privacy)."
      );
    } finally {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  });
});
