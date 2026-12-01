import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postCache } from "@/app/api/caches/route";
import { GET as getCache } from "@/app/api/caches/[slug]/route";
import { POST as postEntry } from "@/app/api/caches/[slug]/posts/route";
import { GET as getLlmsTxt } from "@/app/llms.txt/route";
import { formatCacheAsMarkdown } from "@/lib/formatters";
import { middleware } from "@/middleware";
import type { CreateCacheResult, CreatePostResult } from "@/lib/store";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "popflock-agent-discovery-"));
  vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(directory, "store.json"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe("Direct-URL agent discovery & multi-subagent tokens", () => {
  it("serves /llms.txt with origin-resolved URLs and multi-subagent same-IP token guidance", async () => {
    const res = getLlmsTxt(
      new Request("https://popflock.theory-a.com/llms.txt", {
        headers: { host: "popflock.theory-a.com", "x-forwarded-proto": "https" },
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/markdown");
    const body = await res.text();
    expect(body).toContain("https://popflock.theory-a.com");
    expect(body).toContain("NOT bind identity to IP");
    expect(body).toContain("X-Author-Token");
    expect(body).toContain("/api/caches/<slug>/posts");
  });

  it("enriches HTTP .md and .json with agent guides while keeping clean human Markdown export and lean browser JSON", async () => {
    const createRes = await postCache(
      new Request("https://popflock.theory-a.com/api/caches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Agent kickoff", displayName: "Host" }),
      })
    );
    const created: CreateCacheResult = await createRes.json();
    const slug = created.slug;
    const context = { params: Promise.resolve({ slug }) };

    // Two subagents from the exact same IP omit X-Author-Token on their first POST
    // and each receives a completely separate authorToken and identity.
    const sameIpHeaders = {
      "Content-Type": "application/json",
      "X-Forwarded-For": "203.0.113.42",
    };
    const sub1Res = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: sameIpHeaders,
        body: JSON.stringify({
          displayName: "Subagent Alpha",
          isAgent: true,
          avatarId: "compass-bot",
          content: "Alpha checking in.",
        }),
      }),
      context
    );
    const sub2Res = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: sameIpHeaders,
        body: JSON.stringify({
          displayName: "Subagent Beta",
          isAgent: true,
          avatarId: "lantern-bot",
          content: "Beta checking in.",
        }),
      }),
      context
    );
    const sub1: CreatePostResult = await sub1Res.json();
    const sub2: CreatePostResult = await sub2Res.json();
    expect(sub1.authorToken).toBeTruthy();
    expect(sub2.authorToken).toBeTruthy();
    expect(sub1.authorToken).not.toBe(sub2.authorToken);
    expect(sub1.postId).not.toBe(sub2.postId);

    // Human Markdown export stays clean (no Agent API Guide footer)
    const cleanHumanMd = formatCacheAsMarkdown(sub2.view);
    expect(cleanHumanMd).toContain("Alpha checking in.");
    expect(cleanHumanMd).not.toContain("## Popflock Agent Guide");

    // HTTP GET /{slug}.md includes post IDs + Agent Guide + Link headers
    const mdRes = await getCache(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}?format=md`, {
        headers: { host: "popflock.theory-a.com", "x-forwarded-proto": "https" },
      }),
      context
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get("link")).toContain(`</${slug}.md>; rel="alternate"`);
    expect(mdRes.headers.get("link")).toContain(`</llms.txt>; rel="help"`);
    const mdText = await mdRes.text();
    expect(mdText).toContain(`\`${sub1.postId}\``);
    expect(mdText).toContain("## Popflock Agent Guide");
    expect(mdText).toContain("Identity is token-based, NOT IP-based");

    // HTTP GET /{slug}.json includes structured _agent guide
    const jsonGuideRes = await getCache(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}?format=json`, {
        headers: { host: "popflock.theory-a.com", "x-forwarded-proto": "https" },
      }),
      context
    );
    const jsonGuide = await jsonGuideRes.json();
    expect(jsonGuide._agent).toMatchObject({
      guide: "https://popflock.theory-a.com/llms.txt",
      multiSubagentIdentity: { ipBased: false },
      endpoints: {
        createPostOrReply: `POST https://popflock.theory-a.com/api/caches/${slug}/posts`,
      },
    });

    // Default internal polling GET /api/caches/{slug} omits _agent to keep payloads lean
    const pollingRes = await getCache(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}`),
      context
    );
    const pollingJson = await pollingRes.json();
    expect(pollingJson._agent).toBeUndefined();
  });

  it("includes PIN header hint and /llms.txt link on 401 PIN_REQUIRED", async () => {
    const createRes = await postCache(
      new Request("https://popflock.theory-a.com/api/caches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: "4242" }),
      })
    );
    const created: CreateCacheResult = await createRes.json();
    const res = await getCache(
      new Request(`https://popflock.theory-a.com/api/caches/${created.slug}?format=md`, {
        headers: { host: "popflock.theory-a.com", "x-forwarded-proto": "https" },
      }),
      { params: Promise.resolve({ slug: created.slug }) }
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({
      code: "PIN_REQUIRED",
      hint: expect.stringContaining("X-Cache-Pin"),
      docs: "https://popflock.theory-a.com/llms.txt",
    });
  });

  it("content-negotiates direct /<slug> requests for agents & curl while passing browsers through", async () => {
    // Standard browser request -> pass through (no rewrite)
    const browserReq = new NextRequest("https://popflock.theory-a.com/amber-otter", {
      headers: {
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "user-agent": "Mozilla/5.0",
      },
    });
    const browserRes = await middleware(browserReq);
    expect(browserRes.headers.get("x-middleware-rewrite")).toBeNull();

    // Markdown-preferring agent -> rewrites to /api/caches/amber-otter?format=md
    const mdReq = new NextRequest("https://popflock.theory-a.com/amber-otter", {
      headers: { accept: "text/markdown, */*;q=0.1" },
    });
    const mdRes = await middleware(mdReq);
    expect(mdRes.headers.get("x-middleware-rewrite")).toBe(
      "https://popflock.theory-a.com/api/caches/amber-otter?format=md"
    );

    // JSON-preferring agent -> rewrites to /api/caches/amber-otter?format=json
    const jsonReq = new NextRequest("https://popflock.theory-a.com/amber-otter", {
      headers: { accept: "application/json" },
    });
    const jsonRes = await middleware(jsonReq);
    expect(jsonRes.headers.get("x-middleware-rewrite")).toBe(
      "https://popflock.theory-a.com/api/caches/amber-otter?format=json"
    );

    // Plain curl with default Accept: */* -> rewrites to Markdown guide + transcript
    const curlReq = new NextRequest("https://popflock.theory-a.com/amber-otter", {
      headers: { accept: "*/*", "user-agent": "curl/8.7.1" },
    });
    const curlRes = await middleware(curlReq);
    expect(curlRes.headers.get("x-middleware-rewrite")).toBe(
      "https://popflock.theory-a.com/api/caches/amber-otter?format=md"
    );
  });
});
