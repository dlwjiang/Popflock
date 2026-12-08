import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postAi } from "@/app/api/caches/[slug]/ai/route";
import { GET as getEvents } from "@/app/api/caches/[slug]/events/route";
import { POST as postMedia } from "@/app/api/caches/[slug]/media/route";
import { GET as getMedia } from "@/app/api/caches/[slug]/media/[id]/route";
import { POST as postEntry } from "@/app/api/caches/[slug]/posts/route";
import { POST as postVote } from "@/app/api/caches/[slug]/vote/route";
import { POST as postStripeWebhook } from "@/app/api/billing/webhook/route";
import { GET as getLlmsTxt } from "@/app/llms.txt/route";
import { resetAiCooldownForTests, runAiOrganize } from "@/lib/ai";
import {
  dispatchAgentWebhooks,
  resetWebhookRateLimitsForTests,
  setWebhookRuntimeForTests,
  validateWebhookUrl,
} from "@/lib/agent-webhook";
import { resolveRequestOrigin } from "@/lib/agent-guide";
import {
  clearAllStoredHostTokens,
  loadCacheCredentials,
  saveCacheCredentials,
} from "@/lib/client-storage";
import { resolveInitialConsent, saveStoredConsent } from "@/lib/consent";
import { hashPin, hashSecret, verifyPinHash } from "@/lib/crypto";
import {
  assertSameOriginForCookieMutation,
  getClientIp,
  resetRateLimitsForTests,
} from "@/lib/http";
import { isAllowedImageMime } from "@/lib/media-store";
import {
  claimCacheHost,
  configureAgentWebhook,
  createCache,
  createPost,
  getCacheView,
  getUserProfile,
  joinCache,
  MAX_THREAD_DEPTH,
  updateHostSettings,
  updateUserBilling,
} from "@/lib/store";
import {
  applyTypingBroadcast,
  isTypingBroadcastPayload,
  MAX_TYPING_PEERS,
  type TypingBroadcastPayload,
} from "@/lib/typing";
import type { AgentListenerRecord, SlotRecord } from "@/lib/types";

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

function makeSignedStripeRequest(secret: string, event: Record<string, unknown>): Request {
  const body = JSON.stringify(event);
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", secret).update(`${ts}.${body}`, "utf8").digest("hex");
  return new Request("https://popflock.theory-a.com/api/billing/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "stripe-signature": `t=${ts},v1=${sig}`,
    },
    body,
  });
}

describe("Security & abuse hardening regressions", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "popflock-sec-"));
    vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(dir, "store.json"));
    vi.stubEnv("GEOCACHE_MEDIA_DIR", join(dir, "media"));
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetRateLimitsForTests();
    resetAiCooldownForTests();
    resetWebhookRateLimitsForTests();
    setWebhookRuntimeForTests(null);
  });

  afterEach(async () => {
    setWebhookRuntimeForTests(null);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it("extracts trusted client IPs and ignores spoofed left-side X-Forwarded-For values", () => {
    const spoofedXff = new Request("https://popflock.theory-a.com/api/caches", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8, 198.51.100.77" },
    });
    expect(getClientIp(spoofedXff)).toBe("198.51.100.77");

    const cfReq = new Request("https://popflock.theory-a.com/api/caches", {
      headers: {
        "cf-connecting-ip": "203.0.113.9",
        "x-forwarded-for": "1.2.3.4, 198.51.100.77",
      },
    });
    expect(getClientIp(cfReq)).toBe("203.0.113.9");

    const vercelReq = new Request("https://popflock.theory-a.com/api/caches", {
      headers: {
        "x-vercel-forwarded-for": "10.0.0.1, 203.0.113.55",
        "x-forwarded-for": "9.9.9.9",
      },
    });
    expect(getClientIp(vercelReq)).toBe("203.0.113.55");
  });

  it("canonicalizes slug variants in PIN brute-force guard across /posts, /vote, /media, /events, and /ai", async () => {
    const created = await createCache({
      slug: "amber-otter",
      prompt: "PIN protected room",
      pin: "4242",
    });

    const ipHeaders = {
      "Content-Type": "application/json",
      "cf-connecting-ip": "198.51.100.42",
      "X-Cache-Pin": "0000",
    };

    // Spread 12 bad PIN guesses across canonical equivalents and multiple endpoints
    const variants = [
      "amber-otter",
      "AMBER-OTTER",
      "amber_otter",
      "amber--otter",
      "amber otter",
      "AMBER__OTTER",
    ];
    for (let i = 0; i < 12; i++) {
      const variantSlug = variants[i % variants.length];
      const ctx = { params: Promise.resolve({ slug: variantSlug }) };
      if (i % 3 === 0) {
        const res = await postEntry(
          new Request(`https://popflock.theory-a.com/api/caches/${variantSlug}/posts`, {
            method: "POST",
            headers: ipHeaders,
            body: JSON.stringify({ content: "guess" }),
          }),
          ctx
        );
        expect(res.status).toBe(401);
      } else if (i % 3 === 1) {
        const res = await postVote(
          new Request(`https://popflock.theory-a.com/api/caches/${variantSlug}/vote`, {
            method: "POST",
            headers: ipHeaders,
            body: JSON.stringify({ targetSlotId: created.view.slots[0].id }),
          }),
          ctx
        );
        expect(res.status).toBe(401);
      } else {
        const res = await getEvents(
          new Request(`https://popflock.theory-a.com/api/caches/${variantSlug}/events`, {
            headers: { "cf-connecting-ip": "198.51.100.42", "X-Cache-Pin": "0000" },
          }),
          ctx
        );
        expect(res.status).toBe(401);
      }
    }

    // 13th attempt on /ai or /media from the same IP is immediately rate-limited (429)
    const blockedAi = await postAi(
      new Request("https://popflock.theory-a.com/api/caches/amber-otter/ai", {
        method: "POST",
        headers: ipHeaders,
        body: JSON.stringify({ mode: "summary" }),
      }),
      { params: Promise.resolve({ slug: "amber-otter" }) }
    );
    expect(blockedAi.status).toBe(429);
    expect(await blockedAi.json()).toMatchObject({ code: "PIN_RATE_LIMITED" });

    const blockedMedia = await postMedia(
      new Request("https://popflock.theory-a.com/api/caches/amber-otter/media", {
        method: "POST",
        headers: {
          "Content-Type": "image/png",
          "cf-connecting-ip": "198.51.100.42",
          "X-Cache-Pin": "0000",
        },
        body: TINY_PNG,
      }),
      { params: Promise.resolve({ slug: "amber-otter" }) }
    );
    expect(blockedMedia.status).toBe(429);
    expect(await blockedMedia.json()).toMatchObject({ code: "PIN_RATE_LIMITED" });
  });

  it("hashes PINs with salted scrypt (v2), verifies legacy v1 hashes, and revokes non-host tokens when PIN rotates", async () => {
    const v2Hash = hashPin("cedar-finch", "4242");
    expect(v2Hash.startsWith("v2:")).toBe(true);
    expect(hashPin("cedar-finch", "4242")).not.toBe(v2Hash); // random salt per hash
    expect(verifyPinHash("cedar-finch", "4242", v2Hash)).toBe(true);
    expect(verifyPinHash("cedar-finch", "9999", v2Hash)).toBe(false);
    expect(verifyPinHash("other-slug", "4242", v2Hash)).toBe(false);

    // Legacy SHA-256 v1 hash compatibility
    const legacyV1 = hashSecret("geocache-pin:v1:cedar-finch:4242");
    expect(verifyPinHash("cedar-finch", "4242", legacyV1)).toBe(true);
    expect(verifyPinHash("cedar-finch", "1234", legacyV1)).toBe(false);

    const created = await createCache({
      slug: "cedar-finch",
      prompt: "PIN rotation check",
      pin: "4242",
    });
    const hostAuth = { hostToken: created.hostToken, authorToken: created.authorToken };

    // Guest joins with original PIN
    const joined = await joinCache("cedar-finch", { pin: "4242" }, { displayName: "Guest" });
    const guestAuthNoPin = { authorToken: joined.authorToken };

    // Returning guest works seamlessly without re-sending PIN while PIN is unchanged
    const beforeRotate = await getCacheView("cedar-finch", guestAuthNoPin);
    expect(beforeRotate.status).toBe("ok");

    // Host rotates PIN to 8888 -> guest's old token is immediately locked out until re-verifying
    await updateHostSettings("cedar-finch", hostAuth, { pin: "8888" });

    const afterRotateNoPin = await getCacheView("cedar-finch", guestAuthNoPin);
    expect(afterRotateNoPin.status).toBe("pin_required");

    const afterRotateOldPin = await getCacheView("cedar-finch", {
      authorToken: joined.authorToken,
      pin: "4242",
    });
    expect(afterRotateOldPin.status).toBe("pin_required");

    // Host still has access without needing to pass PIN
    const hostStillOk = await getCacheView("cedar-finch", hostAuth);
    expect(hostStillOk.status).toBe("ok");

    // Guest re-entering the NEW PIN regains access and re-stamps their token
    const reVerified = await getCacheView("cedar-finch", {
      authorToken: joined.authorToken,
      pin: "8888",
    });
    expect(reVerified.status).toBe("ok");

    const afterReVerifyNoPin = await getCacheView("cedar-finch", guestAuthNoPin);
    expect(afterReVerifyNoPin.status).toBe("ok");
  });

  it("ignores forged X-Forwarded-Host headers and blocks cross-site CSRF mutations", async () => {
    const forgedReq = new Request("https://popflock.theory-a.com/llms.txt", {
      headers: {
        host: "popflock.theory-a.com",
        "x-forwarded-host": "evil.attacker.example",
        "x-forwarded-proto": "https",
      },
    });
    expect(resolveRequestOrigin(forgedReq)).toBe("https://popflock.theory-a.com");

    const llmsRes = getLlmsTxt(forgedReq);
    const llmsBody = await llmsRes.text();
    expect(llmsBody).not.toContain("evil.attacker.example");
    expect(llmsBody).toContain("https://popflock.theory-a.com");

    // Cross-site Sec-Fetch-Site rejected
    expect(() =>
      assertSameOriginForCookieMutation(
        new Request("https://popflock.theory-a.com/api/account", {
          method: "DELETE",
          headers: { "sec-fetch-site": "cross-site" },
        }),
        { requireForCookieSession: true }
      )
    ).toThrow(/Cross-site/);

    // Cross-origin Origin header rejected
    expect(() =>
      assertSameOriginForCookieMutation(
        new Request("https://popflock.theory-a.com/api/account", {
          method: "DELETE",
          headers: { origin: "https://evil.attacker.example" },
        }),
        { requireForCookieSession: true }
      )
    ).toThrow(/Cross-origin/);

    // Explicit token callers bypass cookie-only CSRF guard when requireForCookieSession is false
    expect(() =>
      assertSameOriginForCookieMutation(
        new Request("https://popflock.theory-a.com/api/caches/amber-otter/posts", {
          method: "POST",
          headers: { origin: "https://cli-wrapper.example" },
        }),
        { hasExplicitToken: true }
      )
    ).not.toThrow();
  });

  it("enforces media prototype-safe MIME checks, participant upload auth, ownership, single-slot binding, and private no-store headers on hidden posts", async () => {
    expect(isAllowedImageMime("toString")).toBe(false);
    expect(isAllowedImageMime("constructor")).toBe(false);
    expect(isAllowedImageMime("__proto__")).toBe(false);
    expect(isAllowedImageMime("image/png")).toBe(true);

    const created = await createCache({ slug: "coral-lynx", prompt: "Media ownership test" });
    const ctx = { params: Promise.resolve({ slug: "coral-lynx" }) };

    // Unjoined caller attempting valid PNG upload gets 403 JOIN_REQUIRED
    const unjoinedRes = await postMedia(
      new Request("https://popflock.theory-a.com/api/caches/coral-lynx/media", {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: TINY_PNG,
      }),
      ctx
    );
    expect(unjoinedRes.status).toBe(403);
    expect(await unjoinedRes.json()).toMatchObject({ code: "JOIN_REQUIRED" });

    // Joined author A uploads screenshot
    const authorA = await joinCache("coral-lynx", {}, { displayName: "Alice" });
    const authorB = await joinCache("coral-lynx", {}, { displayName: "Bob" });

    const uploadRes = await postMedia(
      new Request("https://popflock.theory-a.com/api/caches/coral-lynx/media", {
        method: "POST",
        headers: {
          "Content-Type": "image/png",
          "X-Author-Token": authorA.authorToken,
        },
        body: TINY_PNG,
      }),
      ctx
    );
    expect(uploadRes.status).toBe(201);
    const { attachment } = await uploadRes.json();

    // Author B cannot attach Author A's uploaded screenshot
    await expect(
      createPost(
        "coral-lynx",
        { authorToken: authorB.authorToken },
        { content: "Stolen image", attachments: [attachment] }
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_MEDIA" });

    // Author A attaches it to their own post -> succeeds
    const postA = await createPost(
      "coral-lynx",
      { authorToken: authorA.authorToken },
      { content: "My image", attachments: [attachment] }
    );

    // Author A cannot re-bind the same attachment ID to a second post
    await expect(
      createPost(
        "coral-lynx",
        { authorToken: authorA.authorToken },
        { content: "Reuse attempt", attachments: [attachment] }
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_MEDIA" });

    // Host hides Author A's post -> host fetching hidden media gets Cache-Control: private, no-store
    await updateHostSettings(
      "coral-lynx",
      { hostToken: created.hostToken },
      { hideSlotId: postA.postId }
    );

    const hiddenMediaRes = await getMedia(
      new Request(`https://popflock.theory-a.com/api/caches/coral-lynx/media/${attachment.id}`, {
        headers: { "X-Host-Token": created.hostToken },
      }),
      { params: Promise.resolve({ slug: "coral-lynx", id: attachment.id }) }
    );
    expect(hiddenMediaRes.status).toBe(200);
    expect(hiddenMediaRes.headers.get("cache-control")).toBe("private, no-store");
  });

  it("rotates hostToken on claimCacheHost and clears stored hostTokens on sign-out without wiping guest authorTokens", async () => {
    const created = await createCache({ slug: "jade-heron", prompt: "Claim rotation" });
    const oldHostToken = created.hostToken;

    const claimed = await claimCacheHost("jade-heron", {
      hostToken: oldHostToken,
      userId: "user-owner-1",
    });
    expect(claimed.claimed).toBe(true);
    expect(claimed.hostToken).toBeTruthy();
    expect(claimed.hostToken).not.toBe(oldHostToken);

    // Old host token no longer grants host privileges
    const oldView = await getCacheView("jade-heron", { hostToken: oldHostToken });
    expect(oldView.status === "ok" && oldView.view.isHost).toBe(false);

    // New rotated host token works
    const newView = await getCacheView("jade-heron", { hostToken: claimed.hostToken });
    expect(newView.status === "ok" && newView.view.isHost).toBe(true);

    // Browser sign-out clears all stored hostTokens while preserving guest authorTokens
    const localStorage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage });
    saveCacheCredentials("jade-heron", {
      authorToken: "guest-author-123",
      hostToken: claimed.hostToken,
      pin: "4242",
    });
    clearAllStoredHostTokens();
    expect(loadCacheCredentials("jade-heron")).toEqual({
      authorToken: "guest-author-123",
      pin: "4242",
    });
  });

  it("bounds typing payloads and caps active typing peers", () => {
    expect(
      isTypingBroadcastPayload({
        authorId: "a".repeat(65),
        displayName: "Alice",
        colorId: "cobalt",
        avatarId: null,
        parentId: null,
        rootId: null,
        isTyping: true,
        sentAt: Date.now(),
      })
    ).toBe(false);

    expect(
      isTypingBroadcastPayload({
        authorId: "user-1",
        displayName: "Alice",
        colorId: "invalid-color",
        avatarId: null,
        parentId: null,
        rootId: null,
        isTyping: true,
        sentAt: Date.now(),
      })
    ).toBe(false);

    let peers = new Map();
    const now = Date.now();
    for (let i = 0; i < MAX_TYPING_PEERS + 10; i++) {
      const payload: TypingBroadcastPayload = {
        authorId: `peer-${i}`,
        displayName: `Peer ${i}`,
        colorId: "cobalt",
        avatarId: null,
        parentId: null,
        rootId: null,
        isTyping: true,
        sentAt: now,
      };
      peers = applyTypingBroadcast(peers, payload, "me", now);
    }
    expect(peers.size).toBe(MAX_TYPING_PEERS);
  });

  it("rejects non-443 webhook ports, blocks non-host listenMode=all on PIN rooms, and caps room-wide webhook delivery", async () => {
    await expect(
      validateWebhookUrl("https://hooks.example.com:8443/callback", {
        lookup: async () => [{ address: "93.184.216.34", family: 4 }],
      })
    ).rejects.toMatchObject({ code: "WEBHOOK_PORT_FORBIDDEN" });

    const created = await createCache({
      slug: "opal-wren",
      prompt: "PIN webhook guard",
      pin: "5678",
    });
    const guest = await joinCache("opal-wren", { pin: "5678" }, { displayName: "Bot Guest", isAgent: true });

    setWebhookRuntimeForTests({
      lookup: async () => [{ address: "93.184.216.34", family: 4 }],
      sendPinned: async () => ({ status: 200 }),
    });

    // Non-host cannot subscribe to listenMode="all" on a PIN-protected room
    await expect(
      configureAgentWebhook(
        "opal-wren",
        { authorToken: guest.authorToken, pin: "5678" },
        { url: "https://hooks.example.com/bot", listenMode: "all" }
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_LISTEN_MODE" });

    // Host CAN subscribe to listenMode="all" on a PIN-protected room
    await expect(
      configureAgentWebhook(
        "opal-wren",
        { hostToken: created.hostToken, authorToken: created.authorToken },
        { url: "https://hooks.example.com/host", listenMode: "all" }
      )
    ).resolves.toMatchObject({ webhook: { listenMode: "all" } });

    // Room-wide delivery cap stops flooding even when sender has isAgent: false
    const nowIso = new Date().toISOString();
    const listeners: AgentListenerRecord[] = Array.from({ length: 5 }, (_, idx) => ({
      cacheSlug: "flood-room",
      authorTokenHash: hashSecret(`bot-${idx}`),
      listenMode: "all",
      webhookUrl: `https://bot${idx}.example.com/hook`,
      webhookSecret: null,
      webhookFailureCount: 0,
      webhookDisabledAt: null,
      lastInboxAt: null,
      thinkingUntil: null,
      thinkingPostId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));
    const humanSlot: SlotRecord = {
      id: "post-human-1",
      cacheSlug: "flood-room",
      authorTokenHash: hashSecret("human-sender"),
      userId: null,
      displayName: "Human",
      colorId: "terracotta",
      avatarId: null,
      content: "Ping everyone",
      originalContent: null,
      parentId: null,
      editedAt: null,
      isHost: false,
      isAgent: false,
      isHidden: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const listenerSlots: SlotRecord[] = listeners.map((l, idx) => ({
      id: `bot-slot-${idx}`,
      cacheSlug: "flood-room",
      authorTokenHash: l.authorTokenHash,
      userId: null,
      displayName: `Bot ${idx}`,
      colorId: "slate",
      avatarId: null,
      content: "",
      originalContent: null,
      parentId: null,
      editedAt: null,
      isHost: false,
      isAgent: true,
      isHidden: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    let deliveredTotal = 0;
    for (let round = 0; round < 10; round++) {
      const outcomes = await dispatchAgentWebhooks({
        slug: "flood-room",
        newPost: { ...humanSlot, id: `post-human-${round}` },
        allSlots: [...listenerSlots, humanSlot],
        listeners,
        onDeliveryResult: async () => {},
      });
      deliveredTotal += outcomes.filter((o) => o.delivered).length;
    }
    // 10 rounds * 5 listeners = 50 attempted, capped at 40 room-wide deliveries/min
    expect(deliveredTotal).toBe(40);
  });

  it("prevents concurrent AI cooldown bypass, enforces daily anonymous AI cap, and does not refund AI timeouts", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test-ai-key");
    vi.stubEnv("POPFLOCK_ENFORCE_AI_CAPS_IN_TEST", "1");
    vi.stubEnv("POPFLOCK_ANON_DAILY_AI_CAP", "1");

    const created = await createCache({ slug: "mint-fox", prompt: "AI cap test" });
    await createPost(
      "mint-fox",
      { authorToken: created.authorToken },
      { content: "Hello world idea" }
    );
    const viewRes = await getCacheView("mint-fox", { hostToken: created.hostToken });
    expect(viewRes.status).toBe("ok");
    if (viewRes.status !== "ok") return;

    // 1. Concurrent runAiOrganize calls: second is immediately blocked by pre-reserved cooldown
    let resolveFirstFetch!: (res: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFirstFetch = resolve;
        })
    );

    const firstCall = runAiOrganize(viewRes.view, "summary");
    await expect(runAiOrganize(viewRes.view, "summary")).rejects.toMatchObject({
      status: 429,
      code: "AI_RATE_LIMITED",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveFirstFetch(
      new Response(
        JSON.stringify({ choices: [{ message: { content: "Summary content" } }], model: "gpt-6-luna" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    await expect(firstCall).resolves.toMatchObject({ content: "Summary content" });

    // 2. Daily anonymous AI cap + no refund on AI_TIMEOUT
    resetAiCooldownForTests();
    const timeoutErr = new Error("Aborted");
    timeoutErr.name = "TimeoutError";
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(timeoutErr);

    const firstRouteRes = await postAi(
      new Request("https://popflock.theory-a.com/api/caches/mint-fox/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.88",
          "X-Host-Token": created.hostToken,
        },
        body: JSON.stringify({ mode: "summary" }),
      }),
      { params: Promise.resolve({ slug: "mint-fox" }) }
    );
    expect(firstRouteRes.status).toBe(504);

    // Timeout did NOT refund the room's free AI quota (aiCallsUsed remains 1)
    const afterTimeout = await getCacheView("mint-fox", { hostToken: created.hostToken });
    expect(afterTimeout.status === "ok" && afterTimeout.view.aiCallsUsed).toBe(1);

    // 2nd request from same anonymous IP hits daily guest AI cap (set to 1 above)
    resetAiCooldownForTests();
    const cappedRes = await postAi(
      new Request("https://popflock.theory-a.com/api/caches/mint-fox/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.88",
          "X-Host-Token": created.hostToken,
        },
        body: JSON.stringify({ mode: "summary" }),
      }),
      { params: Promise.resolve({ slug: "mint-fox" }) }
    );
    expect(cappedRes.status).toBe(429);
    expect(await cappedRes.json()).toMatchObject({
      code: "AI_DAILY_LIMIT_REACHED",
      error: expect.stringContaining("sign in free"),
    });
  });

  it("deduplicates Stripe webhook events, rejects stale out-of-order events, and refuses unverified Pro fallback", async () => {
    const secret = "whsec_sec_hardening";
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);
    vi.stubEnv("STRIPE_API_KEY", "sk_test_mock");

    await updateUserBilling("user-stripe-sec", {
      plan: "free",
      stripeCustomerId: "cus_sec_1",
      stripeSubscriptionId: "sub_sec_1",
      subscriptionStatus: null,
    });

    // 1. Newer event (created: 2000) sets active Pro
    const newerRes = await postStripeWebhook(
      makeSignedStripeRequest(secret, {
        id: "evt_sub_newer",
        type: "customer.subscription.updated",
        created: 2000,
        data: {
          object: {
            id: "sub_sec_1",
            customer: "cus_sec_1",
            status: "active",
            metadata: { app: "popflock", user_id: "user-stripe-sec" },
          },
        },
      })
    );
    expect(newerRes.status).toBe(200);
    expect((await getUserProfile("user-stripe-sec"))?.plan).toBe("pro");

    // 2. Duplicate replay of exact same event ID is skipped
    const dupRes = await postStripeWebhook(
      makeSignedStripeRequest(secret, {
        id: "evt_sub_newer",
        type: "customer.subscription.updated",
        created: 2000,
        data: {
          object: {
            id: "sub_sec_1",
            customer: "cus_sec_1",
            status: "canceled",
            metadata: { app: "popflock", user_id: "user-stripe-sec" },
          },
        },
      })
    );
    expect(dupRes.status).toBe(200);
    expect(await dupRes.json()).toEqual({ received: true, skipped: "duplicate" });
    expect((await getUserProfile("user-stripe-sec"))?.plan).toBe("pro");

    // 3. Stale out-of-order event (created: 1500 < 2000) is skipped and cannot overwrite Pro
    const staleRes = await postStripeWebhook(
      makeSignedStripeRequest(secret, {
        id: "evt_sub_stale",
        type: "customer.subscription.deleted",
        created: 1500,
        data: {
          object: {
            id: "sub_sec_1",
            customer: "cus_sec_1",
            status: "canceled",
            metadata: { app: "popflock", user_id: "user-stripe-sec" },
          },
        },
      })
    );
    expect(staleRes.status).toBe(200);
    expect(await staleRes.json()).toEqual({ received: true, skipped: "stale" });
    expect((await getUserProfile("user-stripe-sec"))?.plan).toBe("pro");

    // 4. checkout.session.completed with subscriptionId when Stripe API fails returns 502 (no unverified Pro grant)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "Temporary Stripe outage" } }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      })
    );

    const failedCheckoutRes = await postStripeWebhook(
      makeSignedStripeRequest(secret, {
        id: "evt_checkout_retryable",
        type: "checkout.session.completed",
        created: 3000,
        data: {
          object: {
            id: "cs_retry_1",
            payment_status: "paid",
            customer: "cus_retry_1",
            subscription: "sub_retry_1",
            client_reference_id: "user-retry-1",
            metadata: { app: "popflock", user_id: "user-retry-1" },
          },
        },
      })
    );
    expect(failedCheckoutRes.status).toBe(502);
    expect(await getUserProfile("user-retry-1")).toBeNull();
  });

  it("overrides previously saved analytics opt-in when GPC or DNT is active", () => {
    const localStorage = createMemoryStorage();
    vi.stubGlobal("window", {
      localStorage,
      navigator: { globalPrivacyControl: false, doNotTrack: "0" },
    });
    saveStoredConsent(true);
    expect(resolveInitialConsent().analyticsEnabled).toBe(true);

    // Turning on GPC immediately overrides stored opt-in
    vi.stubGlobal("window", {
      localStorage,
      navigator: { globalPrivacyControl: true, doNotTrack: "0" },
    });
    expect(resolveInitialConsent()).toMatchObject({
      decided: true,
      analyticsEnabled: false,
      signals: { gpc: true, dnt: false },
    });
  });

  it("enforces maximum reply nesting depth", async () => {
    const created = await createCache({ slug: "sage-lark", prompt: "Depth cap test" });
    const auth = { authorToken: created.authorToken };

    let parentId: string | undefined;
    for (let level = 0; level < MAX_THREAD_DEPTH; level++) {
      const post = await createPost("sage-lark", auth, {
        content: `Depth ${level}`,
        ...(parentId ? { parentId } : {}),
      });
      parentId = post.postId;
    }

    await expect(
      createPost("sage-lark", auth, {
        content: "Too deep",
        parentId,
      })
    ).rejects.toMatchObject({ status: 400, code: "MAX_THREAD_DEPTH_EXCEEDED" });
  });
});
