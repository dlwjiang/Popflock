import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postCache } from "@/app/api/caches/route";
import { GET as getPreviews } from "@/app/api/caches/previews/route";
import { DELETE as deleteHost, PATCH as patchHost } from "@/app/api/caches/[slug]/host/route";
import { POST as postMedia } from "@/app/api/caches/[slug]/media/route";
import { GET as getMedia } from "@/app/api/caches/[slug]/media/[id]/route";
import { POST as postEntry } from "@/app/api/caches/[slug]/posts/route";
import { formatCacheAsMarkdown } from "@/lib/formatters";
import {
  describeExternalUrl,
  extractPopflockThreadFromUrl,
  extractPostLinks,
  hasPostLinks,
} from "@/lib/links";
import { detectImageMimeFromMagicBytes } from "@/lib/media-store";
import type { CreateCacheInput, CreateCacheResult, CreatePostResult } from "@/lib/store";
import type { FlockLinkPreview, SlotAttachment } from "@/lib/types";

// Minimal valid 1x1 PNG bytes
const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

const collection = "https://popflock.test/api/caches";
let directory = "";

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "popflock-media-"));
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
  return (await response.json()) as CreateCacheResult;
}

describe("URL & sub-flock link extraction", () => {
  it("extracts Popflock URLs, flock:slug shorthand, and /slug references while excluding currentSlug", () => {
    const text = [
      "Let's spin off https://popflock.theory-a.com/amber-fox.",
      "Also see flock:cedar-wind and /moss-river, plus current /pine-lake and https://popflock.test/pine-lake",
      "Spec: https://github.com/acme/popflock/pull/42)",
    ].join("\n");

    const extracted = extractPostLinks(text, {
      currentSlug: "pine-lake",
      appHost: "popflock.test",
    });

    expect(extracted.subFlocks).toEqual(["amber-fox", "cedar-wind", "moss-river"]);
    expect(extracted.externalUrls).toHaveLength(1);
    expect(extracted.externalUrls[0]).toMatchObject({
      service: "GitHub",
      label: "GitHub",
      detail: "acme/popflock#42",
      url: "https://github.com/acme/popflock/pull/42",
    });
    expect(hasPostLinks(text, { currentSlug: "pine-lake", appHost: "popflock.test" })).toBe(true);
    expect(hasPostLinks("Plain note without links", { currentSlug: "pine-lake" })).toBe(false);

    const twelveWord = "amber-otter-cedar-fin-maple-harbor-crisp-lynx-velvet-pine-solar-kite";
    const secretLinks = extractPostLinks(
      `Join https://popflock.theory-a.com/${twelveWord} or flock:${twelveWord}`,
      { currentSlug: "pine-lake", appHost: "popflock.test" }
    );
    expect(secretLinks.subFlocks).toEqual([twelveWord]);
  });

  it("formats known collaboration URLs into concise badges", () => {
    expect(
      describeExternalUrl("https://www.figma.com/design/abc123/Checkout-Redesign?node-id=1-2")
    ).toMatchObject({
      service: "Figma",
      label: "Figma",
      detail: "Checkout Redesign",
    });

    expect(
      describeExternalUrl("https://linear.app/theory-a/issue/PF-128/screenshot-upload")
    ).toMatchObject({
      service: "Linear",
      label: "Linear",
      detail: "PF-128",
    });

    expect(
      describeExternalUrl("https://docs.google.com/document/d/123/edit")
    ).toMatchObject({
      service: "Google Docs",
      label: "Google Docs",
    });

    expect(
      extractPopflockThreadFromUrl("https://popflock.theory-a.com/amber-otter/t/post_42")
    ).toEqual({ slug: "amber-otter", postId: "post_42" });

    expect(
      describeExternalUrl("https://popflock.theory-a.com/amber-otter/t/post_42")
    ).toMatchObject({
      service: "Popflock Thread",
      label: "/amber-otter",
      detail: "Thread",
      threadTarget: { slug: "amber-otter", postId: "post_42" },
    });
  });

  it("validates image magic bytes and rejects spoofed markup", () => {
    expect(detectImageMimeFromMagicBytes(SAMPLE_PNG)).toBe("image/png");
    expect(detectImageMimeFromMagicBytes(Buffer.from("<svg><script>alert(1)</script></svg>"))).toBeNull();
  });
});

describe("media upload, PIN-gated fetch, moderation, export, and cleanup", () => {
  it("uploads a PNG screenshot, attaches it to a screenshot-only post, serves it safely, and cleans up on flock delete", async () => {
    const cache = await createRoom({ displayName: "Host", prompt: "Design review" });
    const slug = cache.slug;
    const ctx = { params: Promise.resolve({ slug }) };

    // Reject spoofed SVG pretending to be PNG
    const badRes = await postMedia(
      new Request(`${collection}/${slug}/media`, {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"),
      }),
      ctx
    );
    expect(badRes.status).toBe(415);

    // Upload valid PNG via multipart/form-data
    const form = new FormData();
    form.append("file", new Blob([SAMPLE_PNG], { type: "image/png" }), "shot.png");
    form.append("width", "1");
    form.append("height", "1");
    form.append("alt", "Header bug");

    const uploadRes = await postMedia(
      new Request(`${collection}/${slug}/media`, {
        method: "POST",
        headers: { "X-Author-Token": cache.authorToken },
        body: form,
      }),
      ctx
    );
    expect(uploadRes.status).toBe(201);
    const { attachment } = (await uploadRes.json()) as { attachment: SlotAttachment };
    expect(attachment).toMatchObject({
      mime: "image/png",
      width: 1,
      height: 1,
      alt: "Header bug",
      sizeBytes: SAMPLE_PNG.length,
    });

    // Attach to a screenshot-only post (empty content)
    const postRes = await postEntry(
      jsonRequest(
        `${collection}/${slug}/posts`,
        "POST",
        { content: "", attachments: [attachment] },
        { "X-Author-Token": cache.authorToken }
      ),
      ctx
    );
    expect(postRes.status).toBe(201);
    const createdPost = (await postRes.json()) as CreatePostResult;
    const savedSlot = createdPost.view.slots.find((s) => s.id === createdPost.postId);
    expect(savedSlot?.attachments).toHaveLength(1);
    expect(savedSlot?.attachments?.[0].id).toBe(attachment.id);

    // Fetch media bytes back
    const mediaRes = await getMedia(
      new Request(`${collection}/${slug}/media/${attachment.id}`, { method: "GET" }),
      { params: Promise.resolve({ slug, id: attachment.id }) }
    );
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get("content-type")).toBe("image/png");
    expect(mediaRes.headers.get("x-content-type-options")).toBe("nosniff");
    const fetchedBuf = Buffer.from(await mediaRes.arrayBuffer());
    expect(fetchedBuf.equals(SAMPLE_PNG)).toBe(true);

    // Markdown export embeds the screenshot URL
    const md = formatCacheAsMarkdown(createdPost.view, {
      agentGuideOrigin: "https://popflock.test",
    });
    expect(md).toContain(
      `![Header bug](https://popflock.test/api/caches/${slug}/media/${attachment.id})`
    );

    // Hide post -> non-host gets 404, host still gets 200
    const hideRes = await patchHost(
      jsonRequest(
        `${collection}/${slug}/host`,
        "PATCH",
        { hideSlotId: createdPost.postId },
        { "X-Host-Token": cache.hostToken }
      ),
      ctx
    );
    expect(hideRes.status).toBe(200);

    const hiddenGuest = await getMedia(
      new Request(`${collection}/${slug}/media/${attachment.id}`, { method: "GET" }),
      { params: Promise.resolve({ slug, id: attachment.id }) }
    );
    expect(hiddenGuest.status).toBe(404);

    const hiddenHost = await getMedia(
      new Request(`${collection}/${slug}/media/${attachment.id}`, {
        method: "GET",
        headers: { "X-Host-Token": cache.hostToken },
      }),
      { params: Promise.resolve({ slug, id: attachment.id }) }
    );
    expect(hiddenHost.status).toBe(200);

    // Delete flock -> media folder is removed
    const mediaFolder = join(`${join(directory, "store.json")}.media`, slug);
    await expect(access(mediaFolder)).resolves.toBeUndefined();

    const delRes = await deleteHost(
      new Request(`${collection}/${slug}/host`, {
        method: "DELETE",
        headers: { "X-Host-Token": cache.hostToken },
      }),
      ctx
    );
    expect(delRes.status).toBe(200);
    await expect(access(mediaFolder)).rejects.toThrow();
  });

  it("protects PIN-gated room screenshots behind signed mediaToken (?mt=) or X-Cache-Pin", async () => {
    const cache = await createRoom({ displayName: "Host", pin: "2468" });
    const slug = cache.slug;
    const ctx = { params: Promise.resolve({ slug }) };
    expect(cache.view.mediaToken).toBeTruthy();

    // Upload without PIN fails 401
    const noPinUpload = await postMedia(
      new Request(`${collection}/${slug}/media`, {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: SAMPLE_PNG,
      }),
      ctx
    );
    expect(noPinUpload.status).toBe(401);

    // Upload with PIN succeeds
    const uploadRes = await postMedia(
      new Request(`${collection}/${slug}/media`, {
        method: "POST",
        headers: {
          "Content-Type": "image/png",
          "X-Cache-Pin": "2468",
          "X-Author-Token": cache.authorToken,
        },
        body: SAMPLE_PNG,
      }),
      ctx
    );
    expect(uploadRes.status).toBe(201);
    const { attachment } = (await uploadRes.json()) as { attachment: SlotAttachment };

    const postRes = await postEntry(
      jsonRequest(
        `${collection}/${slug}/posts`,
        "POST",
        { content: "Private shot", attachments: [attachment] },
        { "X-Cache-Pin": "2468", "X-Author-Token": cache.authorToken }
      ),
      ctx
    );
    expect(postRes.status).toBe(201);

    // Unauthenticated GET -> 401
    const unauth = await getMedia(
      new Request(`${collection}/${slug}/media/${attachment.id}`, { method: "GET" }),
      { params: Promise.resolve({ slug, id: attachment.id }) }
    );
    expect(unauth.status).toBe(401);

    // Invalid ?mt= -> 401
    const badMt = await getMedia(
      new Request(`${collection}/${slug}/media/${attachment.id}?mt=bad.token`, {
        method: "GET",
      }),
      { params: Promise.resolve({ slug, id: attachment.id }) }
    );
    expect(badMt.status).toBe(401);

    // Valid ?mt=<mediaToken> -> 200
    const goodMt = await getMedia(
      new Request(
        `${collection}/${slug}/media/${attachment.id}?mt=${encodeURIComponent(
          cache.view.mediaToken!
        )}`,
        { method: "GET" }
      ),
      { params: Promise.resolve({ slug, id: attachment.id }) }
    );
    expect(goodMt.status).toBe(200);
    expect(goodMt.headers.get("cache-control")).toContain("private");
  });
});

describe("GET /api/caches/previews", () => {
  it("returns safe metadata for open, PIN-protected, and missing sub-flocks", async () => {
    const openRoom = await createRoom({
      displayName: "Host",
      prompt: "API rate limit breakout",
    });
    await postEntry(
      jsonRequest(
        `${collection}/${openRoom.slug}/posts`,
        "POST",
        { content: "Let's cap burst at 60/min" },
        { "X-Author-Token": openRoom.authorToken }
      ),
      { params: Promise.resolve({ slug: openRoom.slug }) }
    );

    const pinRoom = await createRoom({
      displayName: "Host",
      prompt: "Secret roadmap details",
      pin: "9999",
    });

    const missingSlug = "nonexistent-room";
    const res = await getPreviews(
      new Request(
        `${collection}/previews?slugs=${encodeURIComponent(
          [openRoom.slug, pinRoom.slug, missingSlug].join(",")
        )}`
      )
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { previews: FlockLinkPreview[] };
    const bySlug = new Map(body.previews.map((p) => [p.slug, p]));

    expect(bySlug.get(openRoom.slug)).toMatchObject({
      slug: openRoom.slug,
      exists: true,
      hasPin: false,
      prompt: "API rate limit breakout",
      postCount: 1,
    });
    const pinPreview = bySlug.get(pinRoom.slug);
    expect(pinPreview).toMatchObject({
      slug: pinRoom.slug,
      exists: true,
      hasPin: true,
      isFrozen: false,
    });
    expect(pinPreview?.prompt).toBeUndefined();
    expect(pinPreview?.postCount).toBeUndefined();
    expect(pinPreview?.participantCount).toBeUndefined();
    expect(bySlug.get(missingSlug)).toEqual({
      slug: missingSlug,
      exists: false,
    });
  });
});
