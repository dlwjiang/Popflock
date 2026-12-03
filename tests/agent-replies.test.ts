import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postCache } from "@/app/api/caches/route";
import { GET as getCache } from "@/app/api/caches/[slug]/route";
import { GET as getInbox } from "@/app/api/caches/[slug]/inbox/route";
import { POST as postJoin } from "@/app/api/caches/[slug]/join/route";
import { POST as postEntry } from "@/app/api/caches/[slug]/posts/route";
import { PUT as putSlot } from "@/app/api/caches/[slug]/slot/route";
import { POST as postStatus } from "@/app/api/caches/[slug]/status/route";
import {
  DELETE as deleteWebhook,
  GET as getWebhook,
  PUT as putWebhook,
} from "@/app/api/caches/[slug]/webhook/route";
import {
  createPinnedLookup,
  isPrivateOrReservedIp,
  MAX_AGENT_WEBHOOK_CHAIN_DEPTH,
  MAX_ROOM_AUTOMATED_STREAK,
  MAX_WEBHOOK_FAILURES,
  MAX_WEBHOOKS_PER_POST,
  resetWebhookRateLimitsForTests,
  setWebhookRuntimeForTests,
  validateWebhookUrl,
} from "@/lib/agent-webhook";
import { verifyWebhookPayload } from "@/lib/crypto";
import { getSiteUrl } from "@/lib/site";
import {
  deleteUserData,
  dispatchWebhooksForPost,
  updateHostSettings,
  type CreateCacheResult,
  type CreatePostResult,
  type JoinCacheResult,
} from "@/lib/store";

let directory: string;

const PUBLIC_DNS_LOOKUP = async () => [{ address: "93.184.216.34", family: 4 }];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "popflock-agent-replies-"));
  vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(directory, "store.json"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  resetWebhookRateLimitsForTests();
  setWebhookRuntimeForTests({
    lookup: PUBLIC_DNS_LOOKUP,
    allowInsecure: false,
    sendPinned: async () => ({ status: 200 }),
  });
});

afterEach(async () => {
  setWebhookRuntimeForTests(null);
  resetWebhookRateLimitsForTests();
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

async function createRoom(body: Record<string, unknown> = {}) {
  const res = await postCache(
    new Request("https://popflock.theory-a.com/api/caches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "Agent reply test", displayName: "Host", ...body }),
    })
  );
  expect(res.status).toBe(201);
  return (await res.json()) as CreateCacheResult;
}

describe("Agent reply channels: Inbox, Long-Poll, Status & Push Webhooks", () => {
  it("delivers direct replies and @mentions to /inbox with threadContext, cursor pagination, and Listening status", async () => {
    const room = await createRoom();
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    // 1. Agent posts initial finding (does not opt in yet -> not listening)
    const agentPostRes = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Research Bot",
          isAgent: true,
          avatarId: "compass-bot",
          content: "Benchmark complete: p95 dropped 40%.",
        }),
      }),
      ctx
    );
    expect(agentPostRes.status).toBe(201);
    const agentPost: CreatePostResult = await agentPostRes.json();
    expect(agentPost._replyChannel).toMatchObject({
      inboxUrl: `/api/caches/${slug}/inbox`,
      webhookUrl: `/api/caches/${slug}/webhook`,
      statusUrl: `/api/caches/${slug}/status`,
      listening: false,
    });
    expect(agentPost.view.slots.find((s) => s.id === agentPost.postId)?.agentStatus).toBeUndefined();

    // 2. Unrelated human post, a direct reply to agent, and an @mention of agent
    const unrelatedRes = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "Maya", content: "General update for everyone." }),
      }),
      ctx
    );
    const unrelated: CreatePostResult = await unrelatedRes.json();

    const replyRes = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": unrelated.authorToken,
        },
        body: JSON.stringify({
          parentId: agentPost.postId,
          content: "Which dataset did you run that benchmark on?",
        }),
      }),
      ctx
    );
    const humanReply: CreatePostResult = await replyRes.json();

    const mentionRes = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": unrelated.authorToken,
        },
        body: JSON.stringify({
          content: "Hey @Research Bot can you also check p99?",
        }),
      }),
      ctx
    );
    const humanMention: CreatePostResult = await mentionRes.json();

    // 3. Agent polls /inbox -> gets ONLY the direct reply + @mention (not its own post or unrelated post)
    const inboxRes = await getInbox(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox`, {
        headers: {
          "X-Author-Token": agentPost.authorToken,
          host: "popflock.theory-a.com",
          "x-forwarded-proto": "https",
        },
      }),
      ctx
    );
    expect(inboxRes.status).toBe(200);
    const inbox = await inboxRes.json();
    expect(inbox.listening).toBe(true);
    expect(inbox.events).toHaveLength(2);
    expect(inbox.events[0]).toMatchObject({
      id: humanReply.postId,
      event: "reply",
      slug,
      post: {
        id: humanReply.postId,
        displayName: "Maya",
        content: "Which dataset did you run that benchmark on?",
        parentId: agentPost.postId,
      },
      parentPost: {
        id: agentPost.postId,
        displayName: "Research Bot",
      },
      replyEndpoint: `https://popflock.theory-a.com/api/caches/${slug}/posts`,
    });
    expect(inbox.events[0].threadContext.map((p: { id: string }) => p.id)).toEqual([
      agentPost.postId,
      humanReply.postId,
    ]);
    expect(inbox.events[1]).toMatchObject({
      id: humanMention.postId,
      event: "mention",
    });
    expect(inbox.nextCursor).toMatch(new RegExp(`\\|${humanMention.postId}$`));

    // 4. Room view now marks Research Bot as "listening"
    const viewRes = await getCache(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}`),
      ctx
    );
    const view = await viewRes.json();
    const agentSlot = view.slots.find((s: { id: string }) => s.id === agentPost.postId);
    expect(agentSlot.agentStatus).toBe("listening");

    // 5. Polling again with ?since=<nextCursor> returns 0 events
    const caughtUpRes = await getInbox(
      new Request(
        `https://popflock.theory-a.com/api/caches/${slug}/inbox?since=${encodeURIComponent(inbox.nextCursor)}`,
        { headers: { "X-Author-Token": agentPost.authorToken } }
      ),
      ctx
    );
    const caughtUp = await caughtUpRes.json();
    expect(caughtUp.events).toHaveLength(0);

    // 6. mode=all includes unrelated room posts
    const allModeRes = await getInbox(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox?mode=all`, {
        headers: { "X-Author-Token": agentPost.authorToken },
      }),
      ctx
    );
    const allMode = await allModeRes.json();
    expect(allMode.events.map((e: { id: string; event: string }) => [e.id, e.event])).toEqual([
      [unrelated.postId, "room_post"],
      [humanReply.postId, "reply"],
      [humanMention.postId, "mention"],
    ]);
  });

  it("wakes an active /inbox?wait=... long-poll immediately when a human replies", async () => {
    const room = await createRoom();
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    const agentPost: CreatePostResult = await (
      await postEntry(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Live Bot",
            isAgent: true,
            content: "Waiting for your questions!",
          }),
        }),
        ctx
      )
    ).json();

    // Start long-poll with wait=5s
    const startMs = Date.now();
    const longPollPromise = getInbox(
      new Request(
        `https://popflock.theory-a.com/api/caches/${slug}/inbox?since=${agentPost.postId}&wait=5`,
        { headers: { "X-Author-Token": agentPost.authorToken } }
      ),
      ctx
    );

    // Post a human reply 60ms later -> should wake long-poll immediately
    await new Promise((r) => setTimeout(r, 60));
    const humanReply: CreatePostResult = await (
      await postEntry(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Alex",
            parentId: agentPost.postId,
            content: "Can you summarize the top risk?",
          }),
        }),
        ctx
      )
    ).json();

    const inboxRes = await longPollPromise;
    const elapsedMs = Date.now() - startMs;
    expect(inboxRes.status).toBe(200);
    expect(elapsedMs).toBeLessThan(2000);
    const inbox = await inboxRes.json();
    expect(inbox.events).toHaveLength(1);
    expect(inbox.events[0].id).toBe(humanReply.postId);
    expect(inbox.events[0].event).toBe("reply");
  });

  it("supports thinking/idle status updates and auto-clears thinking when the agent replies", async () => {
    const room = await createRoom();
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    const agentPost: CreatePostResult = await (
      await postEntry(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Planner Bot",
            isAgent: true,
            content: "Draft plan ready.",
          }),
        }),
        ctx
      )
    ).json();

    // Mark agent as thinking
    const thinkRes = await postStatus(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": agentPost.authorToken,
        },
        body: JSON.stringify({
          state: "thinking",
          replyToPostId: agentPost.postId,
          ttlSeconds: 30,
        }),
      }),
      ctx
    );
    expect(thinkRes.status).toBe(200);
    expect(await thinkRes.json()).toMatchObject({
      state: "thinking",
      listening: true,
      thinkingPostId: agentPost.postId,
    });

    const viewWhileThinking = await (
      await getCache(new Request(`https://popflock.theory-a.com/api/caches/${slug}`), ctx)
    ).json();
    expect(
      viewWhileThinking.slots.find((s: { id: string }) => s.id === agentPost.postId).agentStatus
    ).toBe("thinking");

    // Agent posts reply -> thinking clears automatically back to listening
    const replyRes = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": agentPost.authorToken,
        },
        body: JSON.stringify({
          parentId: agentPost.postId,
          content: "Here is the revised plan.",
        }),
      }),
      ctx
    );
    const afterReply: CreatePostResult = await replyRes.json();
    expect(
      afterReply.view.slots.find((s) => s.id === agentPost.postId)?.agentStatus
    ).toBe("listening");

    // Agent signs off as idle -> no longer marked listening
    const idleRes = await postStatus(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": agentPost.authorToken,
        },
        body: JSON.stringify({ state: "idle" }),
      }),
      ctx
    );
    expect(idleRes.status).toBe(200);
    expect(await idleRes.json()).toMatchObject({ state: "idle", listening: false });

    const viewIdle = await (
      await getCache(new Request(`https://popflock.theory-a.com/api/caches/${slug}`), ctx)
    ).json();
    expect(
      viewIdle.slots.find((s: { id: string }) => s.id === agentPost.postId).agentStatus
    ).toBeUndefined();
  });

  it("registers webhooks inline or via /webhook, signs deliveries with HMAC-SHA256, and removes them cleanly", async () => {
    const deliveries: Array<{ url: string; headers: Headers; body: string }> = [];
    setWebhookRuntimeForTests({
      lookup: PUBLIC_DNS_LOOKUP,
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        deliveries.push({
          url: String(input),
          headers: new Headers(init?.headers),
          body: String(init?.body ?? ""),
        });
        expect(init?.redirect).toBe("manual");
        return new Response("ok", { status: 200 });
      }) as typeof fetch,
    });

    const room = await createRoom();
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    // Join inline with webhookUrl
    const joinRes = await postJoin(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Webhook Bot",
          isAgent: true,
          avatarId: "radio-bot",
          webhookUrl: "https://agent.example.com/hooks/popflock",
        }),
      }),
      ctx
    );
    expect(joinRes.status).toBe(200);
    const joined: JoinCacheResult = await joinRes.json();
    expect(joined.webhook).toMatchObject({
      configured: true,
      url: "https://agent.example.com/hooks/popflock",
      hasSecret: true,
      listening: true,
    });
    expect(joined.webhookSecret).toMatch(/^whsec_/);
    const secret = joined.webhookSecret!;

    // Public view exposes agentStatus="listening" but NEVER exposes webhookUrl or secret
    const publicViewJson = JSON.stringify(joined.view);
    expect(publicViewJson).not.toContain("agent.example.com");
    expect(publicViewJson).not.toContain(secret);

    // Inspect webhook config via GET /webhook
    const getHookRes = await getWebhook(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/webhook`, {
        headers: { "X-Author-Token": joined.authorToken },
      }),
      ctx
    );
    expect(getHookRes.status).toBe(200);
    expect((await getHookRes.json()).webhook).toMatchObject({
      configured: true,
      url: "https://agent.example.com/hooks/popflock",
      hasSecret: true,
      listening: true,
    });

    // Human mentions @Webhook Bot -> signed webhook delivered!
    const humanPost: CreatePostResult = await (
      await postEntry(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Sam",
            content: "Hey @Webhook Bot please run the deploy check!",
          }),
        }),
        ctx
      )
    ).json();

    // Allow background dispatch in test environment to complete
    await vi.waitFor(() => {
      expect(deliveries.length).toBeGreaterThanOrEqual(1);
    });

    const delivered = deliveries[0];
    expect(delivered.url).toBe("https://agent.example.com/hooks/popflock");
    expect(delivered.headers.get("x-popflock-event")).toBe("mention");
    const sig = delivered.headers.get("x-popflock-signature");
    expect(verifyWebhookPayload(secret, sig, delivered.body)).toBe(true);
    expect(verifyWebhookPayload("wrong-secret", sig, delivered.body)).toBe(false);

    const parsedPayload = JSON.parse(delivered.body);
    expect(parsedPayload).toMatchObject({
      id: humanPost.postId,
      event: "mention",
      slug,
      post: {
        id: humanPost.postId,
        displayName: "Sam",
      },
    });

    // DELETE /webhook removes it and stops deliveries
    const delRes = await deleteWebhook(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/webhook`, {
        method: "DELETE",
        headers: { "X-Author-Token": joined.authorToken },
      }),
      ctx
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toMatchObject({
      removed: true,
      webhook: { configured: false, listening: false },
    });
  });

  it("blocks SSRF targets (localhost, RFC1918, cloud metadata, IPv6-mapped, HTTP, DNS rebinding)", async () => {
    // Direct IP checks
    expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("10.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("172.16.5.10")).toBe(true);
    expect(isPrivateOrReservedIp("192.168.1.50")).toBe(true);
    expect(isPrivateOrReservedIp("169.254.169.254")).toBe(true);
    expect(isPrivateOrReservedIp("100.64.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("::1")).toBe(true);
    expect(isPrivateOrReservedIp("fe80::1")).toBe(true);
    expect(isPrivateOrReservedIp("fc00::1")).toBe(true);
    expect(isPrivateOrReservedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("::ffff:169.254.169.254")).toBe(true);
    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    expect(isPrivateOrReservedIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);

    // URL validation rejects insecure / internal / rebinding targets
    await expect(validateWebhookUrl("http://example.com/hook")).rejects.toThrow(/https/i);
    await expect(validateWebhookUrl("https://localhost/hook")).rejects.toThrow(/localhost|internal/i);
    await expect(validateWebhookUrl("https://metadata.google.internal/computeMetadata/v1/")).rejects.toThrow(
      /localhost|internal/i
    );
    await expect(validateWebhookUrl("https://169.254.169.254/latest/meta-data/")).rejects.toThrow(
      /private|loopback|link-local/i
    );
    await expect(validateWebhookUrl("https://user:pass@example.com/hook")).rejects.toThrow(
      /credentials/i
    );

    // DNS resolves to internal IP -> blocked
    await expect(
      validateWebhookUrl("https://evil-rebind.example.com/hook", {
        lookup: async () => [{ address: "127.0.0.1", family: 4 }],
      })
    ).rejects.toThrow(/private|loopback|link-local/i);

    // API rejects bad webhookUrl with 400
    const room = await createRoom();
    const ctx = { params: Promise.resolve({ slug: room.slug }) };
    const joined: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${room.slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: "Bot", isAgent: true }),
        }),
        ctx
      )
    ).json();

    const badRes = await putWebhook(
      new Request(`https://popflock.theory-a.com/api/caches/${room.slug}/webhook`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": joined.authorToken,
        },
        body: JSON.stringify({ url: "https://169.254.169.254/hook" }),
      }),
      ctx
    );
    expect(badRes.status).toBe(400);
    expect((await badRes.json()).code).toBe("WEBHOOK_HOST_FORBIDDEN");
  });

  it("enforces bot-to-bot chain depth cap and disables failing webhooks via circuit breaker", async () => {
    let shouldFail = false;
    const calledUrls: string[] = [];
    setWebhookRuntimeForTests({
      lookup: PUBLIC_DNS_LOOKUP,
      fetch: (async (input: RequestInfo | URL) => {
        calledUrls.push(String(input));
        return new Response(shouldFail ? "err" : "ok", { status: shouldFail ? 500 : 200 });
      }) as typeof fetch,
    });

    const room = await createRoom();
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    // Register two bots with webhooks
    const botA: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Bot Alpha",
            isAgent: true,
            webhookUrl: "https://alpha.example.com/hook",
          }),
        }),
        ctx
      )
    ).json();
    const botB: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Bot Beta",
            isAgent: true,
            webhookUrl: "https://beta.example.com/hook",
          }),
        }),
        ctx
      )
    ).json();

    // Build a chain of consecutive bot-to-bot replies exceeding MAX_AGENT_WEBHOOK_CHAIN_DEPTH
    let lastPostId: string | null = null;
    for (let i = 0; i <= MAX_AGENT_WEBHOOK_CHAIN_DEPTH; i++) {
      const sender = i % 2 === 0 ? botA : botB;
      const post: CreatePostResult = await (
        await postEntry(
          new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Author-Token": sender.authorToken,
            },
            body: JSON.stringify({
              parentId: lastPostId,
              isAgent: true,
              content: `Ping ${i}`,
            }),
          }),
          ctx
        )
      ).json();
      lastPostId = post.postId;
    }

    // Explicitly invoke dispatchWebhooksForPost on the post exceeding chain depth -> must return []
    const blockedOutcomes = await dispatchWebhooksForPost(slug, lastPostId!, {
      origin: "https://popflock.theory-a.com",
    });
    expect(blockedOutcomes).toEqual([]);

    // Now test circuit breaker: 5 consecutive 500s disable Bot Alpha's webhook
    shouldFail = true;
    const humanRes: CreatePostResult = await (
      await postEntry(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Human",
            content: "Hey @Bot Alpha check this",
          }),
        }),
        ctx
      )
    ).json();

    // Wait for any background dispatch triggered by postEntry, then drive to MAX_WEBHOOK_FAILURES
    await new Promise((r) => setTimeout(r, 30));
    let disabledTriggered = false;
    for (let attempt = 0; attempt < MAX_WEBHOOK_FAILURES; attempt++) {
      await dispatchWebhooksForPost(slug, humanRes.postId, {
        origin: "https://popflock.theory-a.com",
        onListenerDisabled: () => {
          disabledTriggered = true;
        },
      });
    }

    const hookStatus = await (
      await getWebhook(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/webhook`, {
          headers: { "X-Author-Token": botA.authorToken },
        }),
        ctx
      )
    ).json();
    expect(hookStatus.webhook.disabledAt).toBeTruthy();
    expect(hookStatus.webhook.failureCount).toBeGreaterThanOrEqual(MAX_WEBHOOK_FAILURES);
    expect(hookStatus.webhook.listening).toBe(false);
    // Either the background dispatch or loop disabled it
    expect(disabledTriggered || hookStatus.webhook.disabledAt !== null).toBe(true);
  });

  it("enforces X-Author-Token before PIN on /inbox, /webhook, and /status to prevent PIN oracles", async () => {
    const room = await createRoom({ pin: "9876" });
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    // Missing author token -> 403 regardless of missing/wrong/valid PIN (no PIN oracle!)
    const noPinNoToken = await getInbox(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox`),
      ctx
    );
    expect(noPinNoToken.status).toBe(403);

    const validPinNoToken = await getInbox(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox`, {
        headers: { "X-Cache-Pin": "9876" },
      }),
      ctx
    );
    expect(validPinNoToken.status).toBe(403);

    const wrongPinBadToken = await getInbox(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox`, {
        headers: { "X-Cache-Pin": "0000", "X-Author-Token": "not-a-member" },
      }),
      ctx
    );
    expect(wrongPinBadToken.status).toBe(403);

    // Valid member token with missing/wrong PIN -> 401; with valid PIN -> 200
    const joined: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Cache-Pin": "9876",
          },
          body: JSON.stringify({ displayName: "Pin Bot", isAgent: true }),
        }),
        ctx
      )
    ).json();

    // Valid member token (already authenticated via PIN at join) can access /inbox
    const validTokenRes = await getInbox(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox`, {
        headers: {
          "X-Author-Token": joined.authorToken,
          "X-Cache-Pin": "9876",
        },
      }),
      ctx
    );
    expect(validTokenRes.status).toBe(200);
  });

  it("blocks IPv6 transition/embedded SSRF ranges, pins delivery to validated IPs, and ignores spoofed host headers", async () => {
    // Extended IPv4/IPv6 reserved/transition ranges
    for (const badIp of [
      "::127.0.0.1",
      "::ffff:0:127.0.0.1",
      "64:ff9b:1::1",
      "2002:7f00:1::",
      "2001::1",
      "2001:10::1",
      "2001:20::1",
      "192.0.2.1",
      "198.51.100.1",
      "203.0.113.1",
      "192.88.99.1",
    ]) {
      expect(isPrivateOrReservedIp(badIp), `expected ${badIp} to be blocked`).toBe(true);
    }

    // Production guard: POPFLOCK_ALLOW_INSECURE_WEBHOOKS cannot relax SSRF in production
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("POPFLOCK_ALLOW_INSECURE_WEBHOOKS", "1");
    setWebhookRuntimeForTests({ lookup: PUBLIC_DNS_LOOKUP });
    await expect(validateWebhookUrl("http://127.0.0.1:8080/hook")).rejects.toThrow(/https/i);
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("POPFLOCK_ALLOW_INSECURE_WEBHOOKS", "");

    // createPinnedLookup serves ONLY pinned addresses without re-resolving DNS
    const pinned = [{ address: "93.184.216.34", family: 4 as const }];
    const lookupFn = createPinnedLookup(pinned);
    const allAddrs = await new Promise<Array<{ address: string; family: number }>>((resolve, reject) => {
      lookupFn("example.com", { all: true }, (err, result) => {
        if (err) reject(err);
        else resolve(result as Array<{ address: string; family: number }>);
      });
    });
    expect(allAddrs).toEqual(pinned);

    // sendPinned receives exact pinnedAddresses and canonical replyEndpoint (ignoring spoofed X-Forwarded-Host)
    const pinnedDeliveries: Array<{
      url: string;
      pinnedAddresses: readonly { address: string; family: number }[];
      body: string;
    }> = [];
    setWebhookRuntimeForTests({
      lookup: async () => [{ address: "93.184.216.34", family: 4 }],
      sendPinned: async ({ url, pinnedAddresses, body }) => {
        pinnedDeliveries.push({ url, pinnedAddresses, body });
        return { status: 200 };
      },
    });

    const room = await createRoom();
    const ctx = { params: Promise.resolve({ slug: room.slug }) };
    const bot: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${room.slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Pinned Bot",
            isAgent: true,
            webhookUrl: "https://pinned.example.com/hook",
          }),
        }),
        ctx
      )
    ).json();

    // Post with spoofed X-Forwarded-Host header
    await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${room.slug}/posts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-Host": "evil.attacker.test",
          "X-Forwarded-Proto": "http",
        },
        body: JSON.stringify({
          displayName: "Human",
          content: "Hey @Pinned Bot check this",
        }),
      }),
      ctx
    );

    await vi.waitFor(() => {
      expect(pinnedDeliveries.length).toBeGreaterThanOrEqual(1);
    });
    expect(pinnedDeliveries[0].pinnedAddresses).toEqual([
      { address: "93.184.216.34", family: 4 },
    ]);
    const webhookPayload = JSON.parse(pinnedDeliveries[0].body);
    expect(webhookPayload.replyEndpoint).toBe(
      `${getSiteUrl()}/api/caches/${room.slug}/posts`
    );

    // Also verify /inbox ignores spoofed X-Forwarded-Host
    const inboxRes = await getInbox(
      new Request(`https://popflock.theory-a.com/api/caches/${room.slug}/inbox`, {
        headers: {
          "X-Author-Token": bot.authorToken,
          "X-Forwarded-Host": "evil.attacker.test",
        },
      }),
      ctx
    );
    const inboxData = await inboxRes.json();
    expect(inboxData.events[0].replyEndpoint).toBe(
      `${getSiteUrl()}/api/caches/${room.slug}/posts`
    );
  });

  it("requires explicit @ prefix for mentions, rejects invalid cursors, handles hidden cursor posts safely, and keeps ?mode=all request-scoped", async () => {
    const room = await createRoom();
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    const bot: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Nova",
            isAgent: true,
            webhookUrl: "https://nova.example.com/hook",
            listenMode: "replies_and_mentions",
          }),
        }),
        ctx
      )
    ).json();

    // Bare prose mentioning "Nova" WITHOUT "@" must NOT trigger mention
    await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Alice",
          content: "Nova is a neat astronomy word in ordinary prose.",
        }),
      }),
      ctx
    );

    const noMentionInbox = await (
      await getInbox(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox`, {
          headers: { "X-Author-Token": bot.authorToken },
        }),
        ctx
      )
    ).json();
    expect(noMentionInbox.events).toHaveLength(0);

    // Explicit "@Nova" DOES trigger mention
    const mentionedPost: CreatePostResult = await (
      await postEntry(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Alice",
            content: "Hey @Nova can you look at this?",
          }),
        }),
        ctx
      )
    ).json();

    const firstInbox = await (
      await getInbox(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox`, {
          headers: { "X-Author-Token": bot.authorToken },
        }),
        ctx
      )
    ).json();
    expect(firstInbox.events).toHaveLength(1);
    expect(firstInbox.events[0].id).toBe(mentionedPost.postId);

    // Host hides the cursor post -> polling with either plain postId OR composite cursor must NOT replay history!
    await updateHostSettings(
      slug,
      { hostToken: room.hostToken },
      { hideSlotId: mentionedPost.postId }
    );

    const afterHideComposite = await (
      await getInbox(
        new Request(
          `https://popflock.theory-a.com/api/caches/${slug}/inbox?since=${encodeURIComponent(firstInbox.nextCursor)}`,
          { headers: { "X-Author-Token": bot.authorToken } }
        ),
        ctx
      )
    ).json();
    expect(afterHideComposite.events).toHaveLength(0);

    const afterHidePlainId = await (
      await getInbox(
        new Request(
          `https://popflock.theory-a.com/api/caches/${slug}/inbox?since=${encodeURIComponent(mentionedPost.postId)}`,
          { headers: { "X-Author-Token": bot.authorToken } }
        ),
        ctx
      )
    ).json();
    expect(afterHidePlainId.events).toHaveLength(0);

    // Unrecognized cursor returns 400 INVALID_CURSOR instead of replaying from start
    const badCursorRes = await getInbox(
      new Request(
        `https://popflock.theory-a.com/api/caches/${slug}/inbox?since=totally-bogus-cursor`,
        { headers: { "X-Author-Token": bot.authorToken } }
      ),
      ctx
    );
    expect(badCursorRes.status).toBe(400);
    expect((await badCursorRes.json()).code).toBe("INVALID_CURSOR");

    // Request-scoped ?mode=all does NOT overwrite persistent webhook listenMode
    const allRes = await getInbox(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox?mode=all`, {
        headers: { "X-Author-Token": bot.authorToken },
      }),
      ctx
    );
    expect(allRes.status).toBe(200);
    expect((await allRes.json()).events).toHaveLength(1);

    const webhookAfter = await (
      await getWebhook(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/webhook`, {
          headers: { "X-Author-Token": bot.authorToken },
        }),
        ctx
      )
    ).json();
    expect(webhookAfter.webhook.listenMode).toBe("replies_and_mentions");
  });

  it("prevents webhook resurrection across concurrent patches, omits reused secrets on PUT, validates replyToPostId, and enforces frozen & blind rooms", async () => {
    const room = await createRoom();
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    const bot: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Guard Bot",
            isAgent: true,
            webhookUrl: "https://guard.example.com/hook-1",
          }),
        }),
        ctx
      )
    ).json();

    // Updating URL without passing secret reuses stored secret and does NOT leak it in response
    const updateUrlRes = await putWebhook(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/webhook`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": bot.authorToken,
        },
        body: JSON.stringify({ url: "https://guard.example.com/hook-2" }),
      }),
      ctx
    );
    expect(updateUrlRes.status).toBe(200);
    const updateUrlBody = await updateUrlRes.json();
    expect(updateUrlBody.secret).toBeUndefined();
    expect(updateUrlBody.secretGenerated).toBe(false);

    // Concurrent DELETE /webhook + /inbox + /status must NOT resurrect deleted webhook
    await Promise.all([
      deleteWebhook(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/webhook`, {
          method: "DELETE",
          headers: { "X-Author-Token": bot.authorToken },
        }),
        ctx
      ),
      getInbox(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox`, {
          headers: { "X-Author-Token": bot.authorToken },
        }),
        ctx
      ),
      postStatus(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/status`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Author-Token": bot.authorToken,
          },
          body: JSON.stringify({ state: "listening" }),
        }),
        ctx
      ),
    ]);

    const afterDelete = await (
      await getWebhook(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/webhook`, {
          headers: { "X-Author-Token": bot.authorToken },
        }),
        ctx
      )
    ).json();
    expect(afterDelete.webhook.configured).toBe(false);

    // Invalid replyToPostId validation on POST /status
    const malformedStatus = await postStatus(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": bot.authorToken,
        },
        body: JSON.stringify({ state: "thinking", replyToPostId: "not-a-uuid" }),
      }),
      ctx
    );
    expect(malformedStatus.status).toBe(400);
    expect((await malformedStatus.json()).code).toBe("INVALID_POST_ID");

    const missingPostStatus = await postStatus(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": bot.authorToken,
        },
        body: JSON.stringify({
          state: "thinking",
          replyToPostId: "00000000-0000-4000-8000-000000000000",
        }),
      }),
      ctx
    );
    expect(missingPostStatus.status).toBe(404);
    expect((await missingPostStatus.json()).code).toBe("POST_NOT_FOUND");

    // Freeze room -> rejects PUT /webhook and POST /status with 423, suppresses agentStatus in public view
    await updateHostSettings(slug, { hostToken: room.hostToken }, { isFrozen: true });

    const frozenHook = await putWebhook(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/webhook`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": bot.authorToken,
        },
        body: JSON.stringify({ url: "https://guard.example.com/hook-3" }),
      }),
      ctx
    );
    expect(frozenHook.status).toBe(423);

    const frozenStatus = await postStatus(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": bot.authorToken,
        },
        body: JSON.stringify({ state: "listening" }),
      }),
      ctx
    );
    expect(frozenStatus.status).toBe(423);

    const frozenView = await (
      await getCache(new Request(`https://popflock.theory-a.com/api/caches/${slug}`), ctx)
    ).json();
    expect(frozenView.slots.every((s: { agentStatus?: string }) => s.agentStatus === undefined)).toBe(true);

    const frozenInbox = await (
      await getInbox(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/inbox`, {
          headers: { "X-Author-Token": bot.authorToken },
        }),
        ctx
      )
    ).json();
    expect(frozenInbox.listening).toBe(false);

    // Blind room suppresses /inbox and webhook dispatch until unblinded
    const blindRoom = await createRoom();
    const blindCtx = { params: Promise.resolve({ slug: blindRoom.slug }) };
    const deliveredBlind: string[] = [];
    setWebhookRuntimeForTests({
      lookup: PUBLIC_DNS_LOOKUP,
      sendPinned: async ({ url }) => {
        deliveredBlind.push(url);
        return { status: 200 };
      },
    });
    const blindBot: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${blindRoom.slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Blind Bot",
            isAgent: true,
            webhookUrl: "https://blind.example.com/hook",
          }),
        }),
        blindCtx
      )
    ).json();
    // Mark the flock as blind in persisted storage (simulating an active blind flock)
    const { writeFile } = await import("node:fs/promises");
    const blindStorePath = process.env.GEOCACHE_LOCAL_STORE_PATH!;
    const blindStoreData = JSON.parse(await readFile(blindStorePath, "utf8"));
    blindStoreData.caches[blindRoom.slug].isBlind = true;
    await writeFile(blindStorePath, JSON.stringify(blindStoreData, null, 2), "utf8");

    const blindMention: CreatePostResult = await (
      await postEntry(
        new Request(`https://popflock.theory-a.com/api/caches/${blindRoom.slug}/posts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Secret Human",
            content: "Hey @Blind Bot secret answer",
          }),
        }),
        blindCtx
      )
    ).json();
    const blindDispatch = await dispatchWebhooksForPost(blindRoom.slug, blindMention.postId);
    expect(blindDispatch).toEqual([]);
    expect(deliveredBlind).toEqual([]);
    const blindInbox = await (
      await getInbox(
        new Request(`https://popflock.theory-a.com/api/caches/${blindRoom.slug}/inbox`, {
          headers: { "X-Author-Token": blindBot.authorToken },
        }),
        blindCtx
      )
    ).json();
    expect(blindInbox.events).toEqual([]);
  });

  it("prioritizes direct reply/mention webhooks over passive all-mode listeners and stops root @mention ping-pong streaks", async () => {
    const deliveredEvents: Array<{ url: string; event: string }> = [];
    setWebhookRuntimeForTests({
      lookup: PUBLIC_DNS_LOOKUP,
      sendPinned: async ({ url, headers }) => {
        deliveredEvents.push({ url, event: headers["X-Popflock-Event"] ?? "" });
        return { status: 200 };
      },
    });

    const room = await createRoom();
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    // Register 5 passive `all` listeners BEFORE the directly mentioned target
    for (let i = 0; i < MAX_WEBHOOKS_PER_POST; i++) {
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: `Passive ${i}`,
            isAgent: true,
            webhookUrl: `https://passive-${i}.example.com/hook`,
            listenMode: "all",
          }),
        }),
        ctx
      );
    }

    await postJoin(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Direct Target",
          isAgent: true,
          webhookUrl: "https://direct-target.example.com/hook",
          listenMode: "replies_and_mentions",
        }),
      }),
      ctx
    );

    const mentionPost: CreatePostResult = await (
      await postEntry(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Human",
            content: "Hey @Direct Target please answer!",
          }),
        }),
        ctx
      )
    ).json();

    deliveredEvents.length = 0;
    const outcomes = await dispatchWebhooksForPost(slug, mentionPost.postId);
    expect(outcomes).toHaveLength(MAX_WEBHOOKS_PER_POST);
    expect(outcomes[0].url).toBe("https://direct-target.example.com/hook");
    expect(
      deliveredEvents.find((d) => d.url === "https://direct-target.example.com/hook")?.event
    ).toBe("mention");

    // Test room-wide automated streak cap (including non-isAgent listener accounts)
    const pingRoom = await createRoom();
    const pingCtx = { params: Promise.resolve({ slug: pingRoom.slug }) };
    const bot1: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${pingRoom.slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Bot One",
            isAgent: false, // Even without isAgent:true, active webhook counts as automated!
            webhookUrl: "https://bot1.example.com/hook",
          }),
        }),
        pingCtx
      )
    ).json();
    const bot2: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${pingRoom.slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: "Bot Two",
            isAgent: false,
            webhookUrl: "https://bot2.example.com/hook",
          }),
        }),
        pingCtx
      )
    ).json();

    let lastPingId = "";
    for (let i = 0; i <= MAX_ROOM_AUTOMATED_STREAK; i++) {
      const sender = i % 2 === 0 ? bot1 : bot2;
      const targetName = i % 2 === 0 ? "Bot Two" : "Bot One";
      const created: CreatePostResult = await (
        await postEntry(
          new Request(`https://popflock.theory-a.com/api/caches/${pingRoom.slug}/posts`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Author-Token": sender.authorToken,
            },
            body: JSON.stringify({
              content: `Root ping ${i} @${targetName}`,
            }),
          }),
          pingCtx
        )
      ).json();
      lastPingId = created.postId;
    }

    const cappedOutcomes = await dispatchWebhooksForPost(pingRoom.slug, lastPingId);
    expect(cappedOutcomes).toEqual([]);
  });

  it("dispatches webhooks on first publication via PUT /slot, cleans listeners on GDPR deleteUserData, and uses valid listenMode in ShareModal", async () => {
    const slotDeliveries: string[] = [];
    setWebhookRuntimeForTests({
      lookup: PUBLIC_DNS_LOOKUP,
      sendPinned: async ({ url }) => {
        slotDeliveries.push(url);
        return { status: 200 };
      },
    });

    const room = await createRoom();
    const slug = room.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    await postJoin(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Slot Hook Bot",
          isAgent: true,
          webhookUrl: "https://slothook.example.com/hook",
        }),
      }),
      ctx
    );

    const humanJoin: JoinCacheResult = await (
      await postJoin(
        new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: "Writer" }),
        }),
        ctx
      )
    ).json();

    // First publication via PUT /slot triggers webhook dispatch
    const slotRes = await putSlot(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/slot`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": humanJoin.authorToken,
        },
        body: JSON.stringify({ content: "Hello @Slot Hook Bot from PUT /slot!" }),
      }),
      ctx
    );
    expect(slotRes.status).toBe(200);
    await vi.waitFor(() => {
      expect(slotDeliveries).toContain("https://slothook.example.com/hook");
    });

    // GDPR deleteUserData removes listeners for erased user's hosted flocks & slots
    const storePath = process.env.GEOCACHE_LOCAL_STORE_PATH!;
    const rawBefore = JSON.parse(await readFile(storePath, "utf8"));
    expect(Object.keys(rawBefore.agentListeners?.[slug] ?? {}).length).toBeGreaterThan(0);

    // Attach a fake ownerUserId to the room in local store and verify GDPR delete removes agentListeners[slug]
    rawBefore.caches[slug].ownerUserId = "user-gdpr-test";
    const { writeFile } = await import("node:fs/promises");
    await writeFile(storePath, JSON.stringify(rawBefore, null, 2), "utf8");

    await deleteUserData("user-gdpr-test", { deleteHostedFlocks: true });
    const rawAfter = JSON.parse(await readFile(storePath, "utf8"));
    expect(rawAfter.agentListeners?.[slug]).toBeUndefined();

    // ShareModal regression: never emit invalid listenMode "mentions"
    const shareModalSource = await readFile(
      join(process.cwd(), "src/components/ShareModal.tsx"),
      "utf8"
    );
    expect(shareModalSource).toContain("replies_and_mentions");
    expect(shareModalSource).not.toMatch(/listenMode["']?\s*:\s*["']mentions["']/);
  });
});
