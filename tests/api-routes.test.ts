import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postCache } from "@/app/api/caches/route";
import { GET as getCache, PUT as putCache } from "@/app/api/caches/[slug]/route";
import { POST as postAi } from "@/app/api/caches/[slug]/ai/route";
import { PATCH as patchHost } from "@/app/api/caches/[slug]/host/route";
import { POST as postVote } from "@/app/api/caches/[slug]/vote/route";
import type { CreateCacheInput, CreateCacheResult, UpdateSlotResult } from "@/lib/store";
import type { PinnedAiSummary, PublicCacheView } from "@/lib/types";
import { isValidSlug } from "@/lib/words";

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

describe("cache creation and exports", () => {
  it("always generates a two-word location server-side and returns tokens in headers", async () => {
    const { response, cache } = await createRoom({
      slug: "custom-attempt",
      prompt: "Pick a route",
      displayName: "Maya",
    });
    expect(isValidSlug(cache.slug)).toBe(true);
    expect(cache.slug).not.toBe("custom-attempt");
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
    expect(markdownBody).toContain(`# Geocache: \`${slug}\``);
    expect(markdownBody).toContain("## Trail agent (Agent)");
    expect(markdownBody).toContain("Meet at the north ridge.");

    const plain = await getCache(new Request(location, {
      headers: { Accept: "text/plain" },
    }), context);
    expect(plain.status).toBe(200);
    expect(plain.headers.get("content-type")).toContain("text/plain");
    expect(plain.headers.get("cache-control")).toBe("no-store");
    const plainBody = await plain.text();
    expect(plainBody).toContain(`GEOCACHE ${slug}`);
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

  it.each(["json", "md", "txt"])("redacts sealed content from the public %s export", async (format) => {
    await createRoom({ isBlind: true });
    const note = "Unrevealed north ridge coordinates";
    expect((await writeNote(note)).status).toBe(201);

    const response = await getCache(new Request(`${location}?format=${format}`), context);
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain("Trail agent");
    expect(body).not.toContain(note);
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
    expect(view.slots.find(({ id }) => id === created.slotId)?.content)
      .toBe("First observation\nSecond observation");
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

  it("generates the local AI outline and lets a host pin it", async () => {
    const { cache } = await createRoom();
    expect((await writeNote("Survey the north ridge")).status).toBe(201);

    const response = await postAi(jsonRequest(`${location}/ai`, "POST", {
      mode: "handoff", pinResult: true,
    }, { "X-Host-Token": cache.hostToken }), context);
    expect(response.status).toBe(200);
    const result: { summary: PinnedAiSummary; pinned: boolean } = await response.json();
    expect(result.pinned).toBe(true);
    expect(result.summary).toMatchObject({
      mode: "handoff", model: "local-outline", isFallback: true, slotCount: 1,
    });
    expect(result.summary.content).toContain("Trail agent");
    expect(result.summary.content).toContain("Survey the north ridge");

    const read = await getCache(new Request(location), context);
    expect(await read.json()).toMatchObject({ pinnedAiSummary: result.summary });

    // Enabling Blind Mode or hiding a lane clears any stale pinned AI summary
    await patchHost(jsonRequest(`${location}/host`, "PATCH", {
      isBlind: true,
    }, { "X-Host-Token": cache.hostToken }), context);
    const blindRead = await getCache(new Request(location), context);
    expect((await blindRead.json()).pinnedAiSummary).toBeNull();
  });

  it("rejects AI Organize during blind mode even for an author with an unmasked note, and succeeds after reveal", async () => {
    const { cache } = await createRoom({ isBlind: true });
    const note = "Sealed ridge proposal";
    const written = await writeNote(note);
    expect(written.status).toBe(201);
    const agent: UpdateSlotResult = await written.json();

    const hostHeaders = { "X-Host-Token": cache.hostToken };
    const deniedHost = await postAi(jsonRequest(`${location}/ai`, "POST", {
      mode: "summary",
    }, hostHeaders), context);
    expect(deniedHost.status).toBe(400);
    const error = await deniedHost.json();
    expect(error).toMatchObject({ code: "AI_UNAVAILABLE", error: expect.stringMatching(/reveal/i) });
    expect(JSON.stringify(error)).not.toContain(note);

    // Even the author of the only non-empty note cannot run AI Organize while Blind Mode is active
    const deniedAuthor = await postAi(jsonRequest(`${location}/ai`, "POST", {
      mode: "summary",
    }, { "X-Author-Token": agent.authorToken }), context);
    expect(deniedAuthor.status).toBe(400);
    expect(await deniedAuthor.json()).toMatchObject({ code: "AI_UNAVAILABLE" });

    const reveal = await patchHost(jsonRequest(`${location}/host`, "PATCH", {
      isBlind: false,
    }, hostHeaders), context);
    expect(reveal.status).toBe(200);
    const allowed = await postAi(jsonRequest(`${location}/ai`, "POST", { mode: "summary" }), context);
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({
      summary: { mode: "summary", isFallback: true, content: expect.stringContaining(note) },
    });
  });

  it("requires room membership before calling OpenAI when OPENAI_API_KEY is configured", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test-dummy-key");
    await createRoom();
    expect((await writeNote("Public note")).status).toBe(201);

    const outsider = await postAi(jsonRequest(`${location}/ai`, "POST", { mode: "organize" }), context);
    expect(outsider.status).toBe(403);
    expect(await outsider.json()).toMatchObject({ code: "JOIN_REQUIRED" });
  });
});
