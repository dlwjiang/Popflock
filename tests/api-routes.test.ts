import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postCache } from "@/app/api/caches/route";
import { DELETE as deleteCacheRoute, GET as getCache, PUT as putCache } from "@/app/api/caches/[slug]/route";
import { POST as postAi } from "@/app/api/caches/[slug]/ai/route";
import { DELETE as deleteHost, PATCH as patchHost } from "@/app/api/caches/[slug]/host/route";
import { POST as postEntry } from "@/app/api/caches/[slug]/posts/route";
import { PUT as putSlot } from "@/app/api/caches/[slug]/slot/route";
import { POST as postVote } from "@/app/api/caches/[slug]/vote/route";
import { subscribeCacheEvents } from "@/lib/events";
import type { CreateCacheInput, CreateCacheResult, CreatePostResult, UpdateSlotResult } from "@/lib/store";
import {
  MAX_POST_LENGTH,
  MAX_SLOT_VOTERS,
  type PinnedAiSummary,
  type PublicCacheView,
} from "@/lib/types";
import { isTwelveWordSlug, isValidSlug } from "@/lib/words";

const collection = "https://geocache.test/api/caches";
let slug = "";
let location = "";
let context = { params: Promise.resolve({ slug: "" }) };
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "geocache-api-"));
  vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(directory, "store.json"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  vi.stubEnv("OPENAI_API_KEY", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

function jsonRequest(url: string, method: string, body: object, headers?: HeadersInit) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("Content-Type", "application/json");
  return new Request(url, { method, headers: requestHeaders, body: JSON.stringify(body) });
}

async function createRoom(input: CreateCacheInput = {}) {
  const response = await postCache(jsonRequest(collection, "POST", input));
  expect(response.status).toBe(201);
  const cache: CreateCacheResult = await response.json();
  slug = cache.slug;
  location = `${collection}/${slug}`;
  context = { params: Promise.resolve({ slug }) };
  return { response, cache };
}

async function writeNote(content: string, headers?: HeadersInit) {
  return putCache(jsonRequest(location, "PUT", { name: "Trail agent", content, isAgent: true }, headers), context);
}

async function publish(body: object, headers?: HeadersInit) {
  return postEntry(jsonRequest(`${location}/posts`, "POST", body, headers), context);
}

describe("post and reply routes", () => {
  it("publishes posts and replies, returns author credentials and emits a sync event", async () => {
    const { cache } = await createRoom({ displayName: "Host" });
    const onSync = vi.fn();
    const unsubscribe = subscribeCacheEvents(slug, onSync);
    try {
      const hostHeaders = { "X-Author-Token": cache.authorToken };
      const first = await publish({ content: "First post" }, hostHeaders);
      expect(first.status).toBe(201);
      expect(first.headers.get("x-author-token")).toBe(cache.authorToken);
      const root: CreatePostResult = await first.json();
      expect(root).toMatchObject({
        created: false, postId: cache.view.mySlotId, slotId: cache.view.mySlotId,
      });
      expect(onSync).toHaveBeenCalledOnce();
      expect(onSync).toHaveBeenCalledWith({ slug, type: "sync", updatedAt: expect.any(String) });

      const next = await publish({ content: "Second post" }, hostHeaders);
      expect(next.status).toBe(201);
      const second: CreatePostResult = await next.json();
      expect(second).toMatchObject({ created: true, slotId: root.slotId });
      expect(second.postId).not.toBe(root.postId);

      const response = await publish({ content: "First reply", parentId: root.postId, displayName: "Scout" });
      expect(response.status).toBe(201);
      const reply: CreatePostResult = await response.json();
      expect(response.headers.get("x-author-token")).toBe(reply.authorToken);
      expect(reply.authorToken).not.toBe(cache.authorToken);
      expect(reply.view).toMatchObject({
        participantCount: 2,
        me: { slotId: reply.postId, displayName: "Scout" },
        slots: expect.arrayContaining([expect.objectContaining({
          id: reply.postId, parentId: root.postId, originalContent: "First reply", isMine: true,
        })]),
      });

      const edit = await putSlot(jsonRequest(`${location}/slot`, "PUT", {
        postId: second.postId, content: "Revised post", displayName: "Trail host",
      }, hostHeaders), context);
      expect(edit.status).toBe(200);
      const edited: UpdateSlotResult = await edit.json();
      expect(edited.view.slots.filter(({ isMine }) => isMine)).toEqual([
        expect.objectContaining({ id: root.postId, displayName: "Trail host", colorId: cache.view.me?.colorId }),
        expect.objectContaining({
          id: second.postId, content: "Revised post", originalContent: "Second post",
          editedAt: expect.any(String), displayName: "Trail host", colorId: cache.view.me?.colorId,
        }),
      ]);

      const denied = await putCache(jsonRequest(location, "PUT", {
        postId: reply.postId, content: "Overwrite",
      }, hostHeaders), context);
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ code: "FORBIDDEN_POST" });
    } finally {
      unsubscribe();
    }
  });

  it("persists explicit avatar choices and updates all posts by that author", async () => {
    const { cache } = await createRoom({ displayName: "Host", avatarId: "corgi" });
    const hostHeaders = { "X-Author-Token": cache.authorToken };
    expect(cache.view.me?.avatarId).toBe("corgi");

    const first = await publish({ content: "Hello flock" }, hostHeaders);
    expect(first.status).toBe(201);
    const second = await publish({ content: "Second thought" }, hostHeaders);
    expect(second.status).toBe(201);

    const switchRes = await putSlot(
      jsonRequest(`${location}/slot`, "PUT", { avatarId: "capybara" }, hostHeaders),
      context
    );
    expect(switchRes.status).toBe(200);
    const updated: UpdateSlotResult = await switchRes.json();
    expect(updated.view.me?.avatarId).toBe("capybara");
    expect(updated.view.slots.filter((slot) => slot.isMine).every((slot) => slot.avatarId === "capybara")).toBe(true);

    const invalidRes = await putSlot(
      jsonRequest(`${location}/slot`, "PUT", { avatarId: "laser-dragon" }, hostHeaders),
      context
    );
    expect(invalidRes.status).toBe(400);
    expect(await invalidRes.json()).toMatchObject({ code: "INVALID_AVATAR" });
  });

  it("validates the PIN, author, parent, nonempty content and frozen status", async () => {
    const { cache } = await createRoom({ pin: "7249" });
    const pin = { "X-Cache-Pin": "7249" };
    const tests = [
      { body: { content: "Post" }, status: 401, code: "PIN_REQUIRED" },
      { body: { content: "Post" }, headers: { ...pin, "X-Author-Token": "invalid" }, status: 403, code: "INVALID_AUTHOR_TOKEN" },
      { body: { content: " \r\n " }, headers: pin, status: 400, code: "EMPTY_POST" },
      { body: { content: "Post", parentId: "missing" }, headers: pin, status: 404, code: "PARENT_NOT_FOUND" },
      { body: { content: "Post", parentId: cache.view.mySlotId }, headers: pin, status: 404, code: "PARENT_NOT_FOUND" },
    ];
    for (const { body, headers, status, code } of tests) {
      const response = await publish(body, headers);
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ code });
    }

    await patchHost(jsonRequest(`${location}/host`, "PATCH", { isFrozen: true }, {
      "X-Host-Token": cache.hostToken,
    }), context);
    const response = await publish({ content: "Post" }, pin);
    expect(response.status).toBe(423);
    expect(await response.json()).toMatchObject({ code: "CACHE_FROZEN" });
  });

  it("groups replies with their thread and preserves deletions in exports and AI Organize", async () => {
    const { cache } = await createRoom({ displayName: "Unpublished host" });
    const { hostToken } = cache;
    const root: CreatePostResult = await (await publish({ content: "Root post", displayName: "Maya" })).json();
    await publish({ content: "Other thread", displayName: "Robin" });
    const child: CreatePostResult = await (await publish({
      content: "Old reply", parentId: root.postId, displayName: "Scout", isAgent: true,
    })).json();
    await publish({ content: "Nested reply", parentId: child.postId, displayName: "Sam" });
    const edited = await putCache(jsonRequest(location, "PUT", {
      postId: child.postId, content: "",
    }, { Authorization: `Bearer ${child.authorToken}` }), context);
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({
      view: { slots: expect.arrayContaining([expect.objectContaining({
        id: child.postId, content: "", originalContent: "Old reply", isPublished: true,
      })]) },
    });

    const markdown = await (await getCache(new Request(`${location}?format=md`), context)).text();
    expect(markdown).toContain("Participants: 5");
    expect(markdown).toContain("> ### Scout (Agent)\n>\n> ~~Old reply~~");
    expect(markdown).toMatch(/Root post[\s\S]*~~Old reply~~[\s\S]*Nested reply[\s\S]*Other thread/);
    expect(markdown).not.toContain("Unpublished host");
    const plain = await (await getCache(new Request(`${location}?format=txt`), context)).text();
    expect(plain).toContain("  [AGENT] Scout:\n  ~~Old reply~~");
    expect(plain).toContain("    Sam:\n    Nested reply");
    expect(plain).not.toContain("Unpublished host");

    const ai = await postAi(
      jsonRequest(`${location}/ai`, "POST", { mode: "summary" }, {
        "X-Host-Token": hostToken,
      }),
      context
    );
    expect(ai.status).toBe(200);
    expect(await ai.json()).toMatchObject({
      summary: {
        slotCount: 4,
        content: expect.stringContaining("\n  - **Scout** `AGENT`: ~~Old reply~~\n    - **Sam**: Nested reply"),
      },
    });

    vi.stubEnv("OPENAI_API_KEY", "test-api-key");
    const fetchAi = vi.fn<
      (url: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    >(() =>
      Promise.resolve(
        Response.json({
          choices: [{ message: { content: "Mock synthesis" } }],
        })
      )
    );
    vi.stubGlobal("fetch", fetchAi);
    try {
      const configured = await postAi(jsonRequest(`${location}/ai`, "POST", { mode: "summary" }, {
        "X-Host-Token": hostToken,
      }), context);
      expect(configured.status).toBe(200);
      expect(await configured.json()).toMatchObject({ summary: { slotCount: 4 } });
      expect(fetchAi).toHaveBeenCalledOnce();
      const request = JSON.parse(String(fetchAi.mock.calls[0][1]?.body));
      const payload = JSON.parse(request.messages[1].content.split("\n").at(-2));
      expect(payload.entries).toEqual([
        expect.objectContaining({
          author: "Maya",
          text: "Root post",
          replies: [expect.objectContaining({
            author: "Scout",
            text: "~~Old reply~~",
            replies: [expect.objectContaining({ author: "Sam", text: "Nested reply" })],
          })],
        }),
        expect.objectContaining({ author: "Robin", text: "Other thread", replies: [] }),
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("enforces the 500-character limit on posts, redline edits, and agent appends", async () => {
    const { cache } = await createRoom({ displayName: "Host" });
    const hostHeaders = { "X-Author-Token": cache.authorToken };

    const exact = await publish({ content: "a".repeat(MAX_POST_LENGTH) }, hostHeaders);
    expect(exact.status).toBe(201);
    const created: CreatePostResult = await exact.json();

    const tooLong = await publish({ content: "a".repeat(MAX_POST_LENGTH + 1) }, hostHeaders);
    expect(tooLong.status).toBe(400);
    expect(await tooLong.json()).toMatchObject({ code: "POST_TOO_LONG" });

    const editTooLong = await putSlot(
      jsonRequest(
        `${location}/slot`,
        "PUT",
        { postId: created.postId, content: "b".repeat(MAX_POST_LENGTH + 1) },
        hostHeaders
      ),
      context
    );
    expect(editTooLong.status).toBe(400);
    expect(await editTooLong.json()).toMatchObject({ code: "POST_TOO_LONG" });

    const agentInit = await writeNote("x".repeat(MAX_POST_LENGTH - 5));
    expect(agentInit.status).toBe(201);
    const agent: UpdateSlotResult = await agentInit.json();

    const agentPostTooLong = await publish(
      {
        displayName: "fact-bot",
        isAgent: true,
        avatarId: "compass-bot",
        content: "b".repeat(MAX_POST_LENGTH + 1),
      },
      { "X-Author-Token": agent.authorToken }
    );
    expect(agentPostTooLong.status).toBe(400);
    expect(await agentPostTooLong.json()).toMatchObject({ code: "POST_TOO_LONG" });

    const agentDirectTooLong = await writeNote("z".repeat(MAX_POST_LENGTH + 1));
    expect(agentDirectTooLong.status).toBe(400);
    expect(await agentDirectTooLong.json()).toMatchObject({ code: "POST_TOO_LONG" });

    const appendTooLong = await putCache(
      jsonRequest(
        location,
        "PUT",
        { content: "y".repeat(10), append: true },
        { Authorization: `Bearer ${agent.authorToken}` }
      ),
      context
    );
    expect(appendTooLong.status).toBe(400);
    expect(await appendTooLong.json()).toMatchObject({ code: "POST_TOO_LONG" });

    const agentAvatarChange = await putCache(
      jsonRequest(
        location,
        "PUT",
        { avatarId: "radio-bot" },
        { Authorization: `Bearer ${agent.authorToken}` }
      ),
      context
    );
    expect(agentAvatarChange.status).toBe(200);
    expect(await agentAvatarChange.json()).toMatchObject({
      view: { me: { avatarId: "radio-bot" } },
    });
  });
});

describe("cache creation and exports", () => {
  it("generates a two-word location when omitted and returns tokens in headers", async () => {
    const { response, cache } = await createRoom({
      prompt: "Pick a route",
      displayName: "Maya",
    });
    expect(isValidSlug(cache.slug)).toBe(true);
    expect(cache).toMatchObject({
      slug: cache.slug,
      hostToken: expect.any(String),
      authorToken: expect.any(String),
      view: {
        prompt: "Pick a route",
        isHost: true,
        slots: [expect.objectContaining({ displayName: "Maya", isMine: true })],
      },
    });
    expect(response.headers.get("x-author-token")).toBe(cache.authorToken);
    expect(response.headers.get("x-host-token")).toBe(cache.hostToken);
    expect(cache.hostToken).not.toBe(cache.authorToken);
  });

  it("allows claiming an empty two-word slug, blocks overwriting active or frozen flocks, and reuses deleted slugs", async () => {
    const invalidRes = await postCache(
      jsonRequest(collection, "POST", { slug: "not-a-valid-three-word-slug" })
    );
    expect(invalidRes.status).toBe(400);
    expect(await invalidRes.json()).toMatchObject({ code: "INVALID_SLUG" });

    const { cache } = await createRoom({
      slug: "silver-lynx",
      prompt: "Claimed address",
      displayName: "Maya",
    });
    expect(cache.slug).toBe("silver-lynx");

    // Active flock cannot be overwritten
    const activeConflict = await postCache(
      jsonRequest(collection, "POST", { slug: "silver lynx" })
    );
    expect(activeConflict.status).toBe(409);
    expect(await activeConflict.json()).toMatchObject({ code: "SLUG_TAKEN" });

    // Frozen flock also cannot be overwritten
    await patchHost(
      jsonRequest(`${location}/host`, "PATCH", { isFrozen: true }, { "X-Host-Token": cache.hostToken }),
      context
    );
    const frozenConflict = await postCache(
      jsonRequest(collection, "POST", { slug: "silver-lynx" })
    );
    expect(frozenConflict.status).toBe(409);
    expect(await frozenConflict.json()).toMatchObject({ code: "SLUG_TAKEN" });

    // Once deleted by host, the slug is empty again and can be reclaimed
    const delRes = await deleteHost(
      new Request(`${location}/host`, {
        method: "DELETE",
        headers: { "X-Host-Token": cache.hostToken },
      }),
      context
    );
    expect(delRes.status).toBe(200);

    const reclaimed = await createRoom({ slug: "silver-lynx", prompt: "Fresh flock" });
    expect(reclaimed.cache.slug).toBe("silver-lynx");
    expect(reclaimed.cache.view.prompt).toBe("Fresh flock");
  });

  it("serves JSON, Markdown and plain text with the saved content and format headers", async () => {
    await createRoom({ prompt: "Pick a route" });
    expect((await writeNote("Meet at the north ridge.")).status).toBe(201);

    const json = await getCache(new Request(location), context);
    expect(json.status).toBe(200);
    expect(json.headers.get("content-type")).toContain("application/json");
    expect(json.headers.get("cache-control")).toBe("no-store");
    expect(await json.json()).toMatchObject({
      slug,
      prompt: "Pick a route",
      mySlotId: null,
      slots: expect.arrayContaining([
        expect.objectContaining({
          displayName: "Trail agent", content: "Meet at the north ridge.", isAgent: true,
        }),
      ]),
    });

    const markdown = await getCache(new Request(`${location}?format=md`, {
      headers: { Accept: "text/plain" },
    }), context);
    expect(markdown.status).toBe(200);
    expect(markdown.headers.get("content-type")).toContain("text/markdown");
    expect(markdown.headers.get("cache-control")).toBe("no-store");
    const markdownBody = await markdown.text();
    expect(markdownBody).toContain(`# Popflock: \`${slug}\``);
    expect(markdownBody).toContain("## Trail agent (Agent)");
    expect(markdownBody).toContain("Meet at the north ridge.");

    const plain = await getCache(new Request(location, {
      headers: { Accept: "text/plain" },
    }), context);
    expect(plain.status).toBe(200);
    expect(plain.headers.get("content-type")).toContain("text/plain");
    expect(plain.headers.get("cache-control")).toBe("no-store");
    const plainBody = await plain.text();
    expect(plainBody).toContain(`POPFLOCK ${slug}`);
    expect(plainBody).toContain("[AGENT] Trail agent:");
    expect(plainBody).toContain("Meet at the north ridge.");
  });

  it("returns 401 for a PIN-gated export, rejects query PINs, and accepts X-Cache-Pin header", async () => {
    await createRoom({ pin: "7249" });
    const denied = await getCache(new Request(`${location}?format=md`), context);
    expect(denied.status).toBe(401);
    expect(await denied.json()).toMatchObject({ slug, hasPin: true, code: "PIN_REQUIRED" });

    const queryPinDenied = await getCache(new Request(`${location}?format=md&pin=7249`), context);
    expect(queryPinDenied.status).toBe(401);

    const allowed = await getCache(new Request(`${location}?format=md`, {
      headers: { "X-Cache-Pin": "7249" },
    }), context);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("content-type")).toContain("text/markdown");
  });
});

describe("agent updates and voting", () => {
  it("mints an agent token on first PUT and appends with that bearer token", async () => {
    await createRoom();
    const initial = await writeNote("First observation");
    expect(initial.status).toBe(201);
    const created: UpdateSlotResult = await initial.json();
    expect(created.created).toBe(true);
    expect(created.authorToken).toBeTruthy();
    expect(initial.headers.get("x-author-token")).toBe(created.authorToken);
    expect(created.view.slots.find(({ id }) => id === created.slotId)).toMatchObject({
      isAgent: true, isMine: true, displayName: "Trail agent", content: "First observation",
      originalContent: "First observation", editedAt: null,
    });

    const append = await putCache(jsonRequest(location, "PUT", {
      content: "Second observation",
      append: true,
    }, { Authorization: `Bearer ${created.authorToken}` }), context);
    expect(append.status).toBe(200);
    expect(append.headers.get("x-author-token")).toBe(created.authorToken);
    expect(await append.json()).toMatchObject({
      created: false, slotId: created.slotId, authorToken: created.authorToken,
    });

    const read = await getCache(new Request(location), context);
    const view: PublicCacheView = await read.json();
    expect(view.slots).toHaveLength(2);
    expect(view.slots.find(({ id }) => id === created.slotId)).toMatchObject({
      content: "First observation\nSecond observation",
      originalContent: "First observation",
      editedAt: expect.any(String),
    });
  });

  it("requires an author token and toggles a vote for an authenticated author", async () => {
    const { cache } = await createRoom();
    const agentResponse = await writeNote("Trail proposal");
    expect(agentResponse.status).toBe(201);
    const agent: UpdateSlotResult = await agentResponse.json();
    const voteBody = { targetSlotId: agent.slotId };

    const denied = await postVote(jsonRequest(`${location}/vote`, "POST", voteBody), context);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: "JOIN_REQUIRED" });

    const headers = { "X-Author-Token": cache.authorToken };
    const added = await postVote(jsonRequest(`${location}/vote`, "POST", voteBody, headers), context);
    expect(added.status).toBe(200);
    expect(await added.json()).toMatchObject({
      view: {
        myVotesUsed: 1,
        slots: expect.arrayContaining([
          expect.objectContaining({ id: agent.slotId, voteCount: 1, votedByMe: true }),
        ]),
      },
    });

    const removed = await postVote(jsonRequest(`${location}/vote`, "POST", voteBody, headers), context);
    expect(removed.status).toBe(200);
    expect(await removed.json()).toMatchObject({
      view: {
        myVotesUsed: 0,
        slots: expect.arrayContaining([
          expect.objectContaining({ id: agent.slotId, voteCount: 0, votedByMe: false }),
        ]),
      },
    });
  });
});

describe("host controls and AI Organize", () => {
  it("requires the host token to change settings and persists the patch", async () => {
    const { cache } = await createRoom();
    const settings = { prompt: "Updated route", isFrozen: true, votingEnabled: false };
    const denied = await patchHost(jsonRequest(`${location}/host`, "PATCH", settings, {
      "X-Author-Token": cache.authorToken,
    }), context);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: "HOST_REQUIRED" });

    const allowed = await patchHost(jsonRequest(`${location}/host`, "PATCH", settings, {
      "X-Host-Token": cache.hostToken,
    }), context);
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({ view: { ...settings, isHost: true } });

    const read = await getCache(new Request(location), context);
    expect(await read.json()).toMatchObject({ ...settings, isHost: false });
    const blockedWrite = await writeNote("Frozen draft");
    expect(blockedWrite.status).toBe(423);
    expect(await blockedWrite.json()).toMatchObject({ code: "CACHE_FROZEN" });
  });

  it("makes AI recaps host-only, auto-publishes multiple browsable recaps publicly, and clears them on hide", async () => {
    const { cache } = await createRoom();
    const written = await writeNote("Survey the north ridge");
    expect(written.status).toBe(201);
    const agent: UpdateSlotResult = await written.json();

    // Non-host joined participant is blocked from generating AI recaps
    const nonHostDenied = await postAi(
      jsonRequest(`${location}/ai`, "POST", { mode: "organize" }, { "X-Author-Token": agent.authorToken }),
      context
    );
    expect(nonHostDenied.status).toBe(403);
    expect(await nonHostDenied.json()).toMatchObject({ code: "HOST_REQUIRED" });

    // Host generates first recap (auto-published without needing pinResult)
    const firstRes = await postAi(
      jsonRequest(`${location}/ai`, "POST", { mode: "handoff" }, { "X-Host-Token": cache.hostToken }),
      context
    );
    expect(firstRes.status).toBe(200);
    const first: { summary: PinnedAiSummary; pinned: boolean } = await firstRes.json();
    expect(first.pinned).toBe(true);
    expect(first.summary).toMatchObject({
      mode: "handoff",
      model: "local-outline",
      isFallback: true,
      slotCount: 1,
    });
    expect(first.summary.content).toContain("Trail agent");
    expect(first.summary.content).toContain("Survey the north ridge");

    // Host generates a second recap with a custom focus prompt; both are publicly browsable newest-first
    const secondRes = await postAi(
      jsonRequest(
        `${location}/ai`,
        "POST",
        { mode: "actions", customPrompt: "Prioritize safety gear" },
        { "X-Host-Token": cache.hostToken }
      ),
      context
    );
    expect(secondRes.status).toBe(200);
    const second: { summary: PinnedAiSummary; pinned: boolean } = await secondRes.json();
    expect(second.pinned).toBe(true);
    expect(second.summary.customPrompt).toBe("Prioritize safety gear");

    const publicRead = await getCache(new Request(location), context);
    const publicView = await publicRead.json();
    expect(publicView.pinnedAiSummary).toMatchObject(second.summary);
    expect(publicView.aiRecaps).toHaveLength(2);
    expect(publicView.aiRecaps[0]).toMatchObject({ mode: "actions", customPrompt: "Prioritize safety gear" });
    expect(publicView.aiRecaps[1]).toMatchObject({ mode: "handoff" });

    // Host can remove the newest recap while preserving the earlier one
    const pruneRes = await patchHost(
      jsonRequest(
        `${location}/host`,
        "PATCH",
        { pinnedAiSummary: first.summary },
        { "X-Host-Token": cache.hostToken }
      ),
      context
    );
    expect(pruneRes.status).toBe(200);
    const afterPrune = await (await getCache(new Request(location), context)).json();
    expect(afterPrune.aiRecaps).toHaveLength(1);
    expect(afterPrune.aiRecaps[0]).toMatchObject({ mode: "handoff" });

    // Hiding a post clears any stale published AI recaps
    await patchHost(
      jsonRequest(`${location}/host`, "PATCH", { hideSlotId: agent.slotId }, { "X-Host-Token": cache.hostToken }),
      context
    );
    const hiddenRead = await (await getCache(new Request(location), context)).json();
    expect(hiddenRead.pinnedAiSummary).toBeNull();
    expect(hiddenRead.aiRecaps).toEqual([]);
  });

  it("allows only the host to permanently delete a flock", async () => {
    const { cache } = await createRoom({ prompt: "Temporary flock" });
    const denied = await deleteHost(
      new Request(`${location}/host`, {
        method: "DELETE",
        headers: { "X-Author-Token": cache.authorToken },
      }),
      context
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: "HOST_REQUIRED" });

    const deleted = await deleteHost(
      new Request(`${location}/host`, {
        method: "DELETE",
        headers: { "X-Host-Token": cache.hostToken },
      }),
      context
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ deleted: true, slug });

    const afterDelete = await getCache(new Request(location), context);
    expect(afterDelete.status).toBe(404);

    // Also works via DELETE /api/caches/[slug]
    const second = await createRoom({ prompt: "Second flock" });
    const deletedDirect = await deleteCacheRoute(
      new Request(location, {
        method: "DELETE",
        headers: { "X-Host-Token": second.cache.hostToken },
      }),
      context
    );
    expect(deletedDirect.status).toBe(200);
    expect((await getCache(new Request(location), context)).status).toBe(404);
  });

  it("keeps post likes independent when host pauses polls", async () => {
    const { cache } = await createRoom();
    const hostHeaders = { "X-Author-Token": cache.authorToken };
    const postRes = await publish(
      { content: "Where for dinner?", pollOptions: ["Tacos", "Ramen"] },
      hostHeaders
    );
    expect(postRes.status).toBe(201);
    const pollPost: CreatePostResult = await postRes.json();
    const pollOption = pollPost.view.slots.find((s) => s.parentId === pollPost.postId)!;

    // Pause polls
    const pauseRes = await patchHost(
      jsonRequest(`${location}/host`, "PATCH", { votingEnabled: false }, { "X-Host-Token": cache.hostToken }),
      context
    );
    expect(pauseRes.status).toBe(200);

    // New poll creation is blocked
    const blockedPoll = await publish(
      { content: "Another poll?", pollOptions: ["Yes", "No"] },
      hostHeaders
    );
    expect(blockedPoll.status).toBe(403);
    expect(await blockedPoll.json()).toMatchObject({ code: "POLLS_DISABLED" });

    // Voting on a poll option is blocked
    const blockedPollVote = await postVote(
      jsonRequest(`${location}/vote`, "POST", { targetSlotId: pollOption.id }, hostHeaders),
      context
    );
    expect(blockedPollVote.status).toBe(403);
    expect(await blockedPollVote.json()).toMatchObject({ code: "VOTING_DISABLED" });

    // Liking the regular post itself still works!
    const allowedLike = await postVote(
      jsonRequest(`${location}/vote`, "POST", { targetSlotId: pollPost.postId }, hostHeaders),
      context
    );
    expect(allowedLike.status).toBe(200);
    expect(await allowedLike.json()).toMatchObject({
      view: {
        slots: expect.arrayContaining([
          expect.objectContaining({ id: pollPost.postId, voteCount: 1, votedByMe: true }),
        ]),
      },
    });
  });

  it("requires host privileges before calling OpenAI when OPENAI_API_KEY is configured", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test-dummy-key");
    await createRoom();
    const joinedNote = await writeNote("Public note");
    expect(joinedNote.status).toBe(201);
    const member: UpdateSlotResult = await joinedNote.json();

    const outsider = await postAi(jsonRequest(`${location}/ai`, "POST", { mode: "organize" }), context);
    expect(outsider.status).toBe(403);
    expect(await outsider.json()).toMatchObject({ code: "HOST_REQUIRED" });

    const nonHostMember = await postAi(
      jsonRequest(`${location}/ai`, "POST", { mode: "organize" }, { "X-Author-Token": member.authorToken }),
      context
    );
    expect(nonHostMember.status).toBe(403);
    expect(await nonHostMember.json()).toMatchObject({ code: "HOST_REQUIRED" });
  });

  it("validates malformed JSON bodies, pinnedAiSummary schema, targetSlotId type, and JSON Accept negotiation", async () => {
    const nullBodyRes = await postCache(
      new Request(collection, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "null",
      })
    );
    expect(nullBodyRes.status).toBe(400);

    const arrayBodyRes = await postCache(
      new Request(collection, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "[]",
      })
    );
    expect(arrayBodyRes.status).toBe(400);

    const { cache } = await createRoom({ prompt: "Validation check" });

    // Reject malformed pinnedAiSummary on PATCH /host
    const badSummaryRes = await patchHost(
      jsonRequest(
        `${location}/host`,
        "PATCH",
        { pinnedAiSummary: { mode: "invalid-mode", content: 123 } },
        { "X-Host-Token": cache.hostToken }
      ),
      context
    );
    expect(badSummaryRes.status).toBe(400);

    // Reject non-string targetSlotId on POST /vote
    const badVoteRes = await postVote(
      jsonRequest(
        `${location}/vote`,
        "POST",
        { targetSlotId: 12345 },
        { "X-Author-Token": cache.authorToken }
      ),
      context
    );
    expect(badVoteRes.status).toBe(400);

    // Prioritize application/json when Accept lists both JSON and text/plain
    const jsonPreferredRes = await getCache(
      new Request(location, {
        headers: { Accept: "application/json, text/plain, */*" },
      }),
      context
    );
    expect(jsonPreferredRes.status).toBe(200);
    expect(jsonPreferredRes.headers.get("content-type")).toContain("application/json");
  });

  it("returns voter avatar metadata per liked post capped at MAX_SLOT_VOTERS and removes on unlike", async () => {
    const { cache } = await createRoom({ displayName: "Host", avatarId: "corgi" });
    const hostHeaders = { "X-Author-Token": cache.authorToken };
    const postRes = await publish({ content: "Ship overlapping like avatars! 🚀" }, hostHeaders);
    expect(postRes.status).toBe(201);
    const created: CreatePostResult = await postRes.json();

    // Create MAX_SLOT_VOTERS + 2 distinct likers (including host)
    const likerTokens: string[] = [cache.authorToken];
    for (let i = 0; i < MAX_SLOT_VOTERS + 1; i++) {
      const voterPost = await publish({
        content: `Comment ${i}`,
        displayName: `Liker ${i}`,
        avatarId: i % 2 === 0 ? "compass-bot" : "capybara",
        isAgent: i % 2 === 0,
      });
      const data: CreatePostResult = await voterPost.json();
      likerTokens.push(data.authorToken);
    }

    let lastView: PublicCacheView | null = null;
    for (const token of likerTokens) {
      const res = await postVote(
        jsonRequest(`${location}/vote`, "POST", { targetSlotId: created.postId }, { "X-Author-Token": token }),
        context
      );
      expect(res.status).toBe(200);
      lastView = (await res.json()).view as PublicCacheView;
    }

    const likedSlot = lastView!.slots.find((s) => s.id === created.postId)!;
    expect(likedSlot.voteCount).toBe(MAX_SLOT_VOTERS + 2);
    expect(likedSlot.voters).toHaveLength(MAX_SLOT_VOTERS);
    // Most recent liker appears first
    expect(likedSlot.voters![0]).toMatchObject({
      displayName: `Liker ${MAX_SLOT_VOTERS}`,
      isAgent: MAX_SLOT_VOTERS % 2 === 0,
    });

    // Unliking removes the voter from the list
    const unlikeRes = await postVote(
      jsonRequest(
        `${location}/vote`,
        "POST",
        { targetSlotId: created.postId },
        { "X-Author-Token": likerTokens[likerTokens.length - 1] }
      ),
      context
    );
    expect(unlikeRes.status).toBe(200);
    const afterUnlike = (await unlikeRes.json()).view as PublicCacheView;
    const unlikedSlot = afterUnlike.slots.find((s) => s.id === created.postId)!;
    expect(afterUnlike.slots.find((s) => s.id === created.postId)!.voteCount).toBe(MAX_SLOT_VOTERS + 1);
    expect(unlikedSlot.voters!.some((v) => v.displayName === `Liker ${MAX_SLOT_VOTERS}`)).toBe(false);
  });

  it("creates a 12-word secret flock via wordCount=12, defaults TTL to 1h, and rejects invalid wordCount", async () => {
    const beforeMs = Date.now();
    const { cache } = await createRoom({ wordCount: 12, displayName: "BIP Host" });
    const afterMs = Date.now();
    expect(isValidSlug(cache.slug)).toBe(true);
    expect(isTwelveWordSlug(cache.slug)).toBe(true);
    const expiresMs = Date.parse(cache.view.expiresAt);
    expect(expiresMs).toBeGreaterThanOrEqual(beforeMs + 59 * 60_000);
    expect(expiresMs).toBeLessThanOrEqual(afterMs + 61 * 60_000);

    const fetched = await getCache(new Request(location), context);
    expect(fetched.status).toBe(200);
    expect(((await fetched.json()) as PublicCacheView).slug).toBe(cache.slug);

    const bad = await postCache(jsonRequest(collection, "POST", { wordCount: 6 }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: "INVALID_WORD_COUNT" });
  });

  it("supports a custom pollTitle separate from the flock prompt for starter polls", async () => {
    const { cache } = await createRoom({
      prompt: "Friday team lunch",
      pollTitle: "Where should we eat?",
      pollOptions: ["Ramen", "Tacos", "Sushi"],
    });
    expect(cache.view.prompt).toBe("Friday team lunch");
    const rootPost = cache.view.slots.find((s) => s.parentId === null);
    expect(rootPost?.content).toBe("Where should we eat?");
    const options = cache.view.slots.filter((s) => s.parentId === rootPost?.id);
    expect(options).toHaveLength(3);

    const badTitle = await postCache(
      jsonRequest(collection, "POST", { pollTitle: 123, pollOptions: ["A", "B"] })
    );
    expect(badTitle.status).toBe(400);
    expect(await badTitle.json()).toMatchObject({ code: "INVALID_POLL_TITLE" });
  });
});
