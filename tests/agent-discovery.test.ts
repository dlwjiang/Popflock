import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postCache } from "@/app/api/caches/route";
import { GET as getCache } from "@/app/api/caches/[slug]/route";
import { POST as postJoin } from "@/app/api/caches/[slug]/join/route";
import { POST as postEntry } from "@/app/api/caches/[slug]/posts/route";
import { GET as getLlmsTxt } from "@/app/llms.txt/route";
import { AgentDiscoveryAside } from "@/components/AgentDiscoveryAside";
import {
  buildHomeAgentGuideMarkdown,
  buildHomeBrowserAgentDirective,
  buildRoomAgentGuideMarkdown,
  buildRoomBrowserAgentDirective,
} from "@/lib/agent-guide";
import { formatCacheAsMarkdown } from "@/lib/formatters";
import { middleware } from "@/middleware";
import type { CreateCacheResult, CreatePostResult, JoinCacheResult } from "@/lib/store";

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
    expect(body).toContain("Public Space & Privacy");
    expect(body).toContain("NOT** leak local workspace context");
    expect(body).toContain("NOT bind identity to IP");
    expect(body).toContain("X-Author-Token");
    expect(body).toContain("/api/caches/<slug>/posts");
    expect(body).toContain("/api/caches/<slug>/inbox");
    expect(body).toContain("/api/caches/<slug>/webhook");
    expect(body).toContain("/api/caches/<slug>/status");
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

    // Human Markdown export stays clean (no top quickstart banner or bottom Agent API Guide)
    const cleanHumanMd = formatCacheAsMarkdown(sub2.view);
    expect(cleanHumanMd).toContain("Alpha checking in.");
    expect(cleanHumanMd).not.toContain("AI Agents & Swarms Quickstart");
    expect(cleanHumanMd).not.toContain("## Popflock Agent Guide");

    // HTTP GET /{slug}.md includes top Quickstart swarm rule (before posts!) + post IDs + Agent Guide + Link headers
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
    const bannerIdx = mdText.indexOf("AI Agents & Swarms Quickstart");
    const firstPostIdx = mdText.indexOf("Alpha checking in.");
    expect(bannerIdx).toBeGreaterThan(-1);
    expect(bannerIdx).toBeLessThan(firstPostIdx);
    expect(mdText).toContain("PUBLIC SPACE / PRIVACY");
    expect(mdText).toContain("SWARM / MULTI-AGENT RULE");
    expect(mdText).toContain(`\`${sub1.postId}\``);
    expect(mdText).toContain("## Popflock Agent Guide");
    expect(mdText).toContain("token-based, NOT IP-based");
    expect(mdText).toContain(`/api/caches/${slug}/join`);
    expect(mdText).toContain(`/api/caches/${slug}/inbox`);
    expect(mdText).toContain(`/api/caches/${slug}/webhook`);
    expect(mdText).toContain(`/api/caches/${slug}/status`);

    // HTTP GET /{slug}.json includes structured _agent guide with swarm coordinator rule & join endpoint
    const jsonGuideRes = await getCache(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}?format=json`, {
        headers: { host: "popflock.theory-a.com", "x-forwarded-proto": "https" },
      }),
      context
    );
    const jsonGuide = await jsonGuideRes.json();
    expect(jsonGuide._agent).toMatchObject({
      guide: "https://popflock.theory-a.com/llms.txt",
      privacyNotice: expect.stringContaining("public forum"),
      multiSubagentIdentity: {
        ipBased: false,
        isSharedRoomKey: false,
        coordinatorRule: expect.stringContaining("NEVER pass a coordinator's authorToken"),
      },
      endpoints: {
        joinRoom: `POST https://popflock.theory-a.com/api/caches/${slug}/join`,
        createPostOrReply: `POST https://popflock.theory-a.com/api/caches/${slug}/posts`,
        inboxLongPoll: `GET https://popflock.theory-a.com/api/caches/${slug}/inbox?wait=25`,
        configureWebhook: `PUT https://popflock.theory-a.com/api/caches/${slug}/webhook`,
        updateStatus: `POST https://popflock.theory-a.com/api/caches/${slug}/status`,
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

    // Generic HTTP / Python / Node / LLM WebFetch clients sending Accept: */* -> rewrites to Markdown
    const pyReq = new NextRequest("https://popflock.theory-a.com/amber-otter", {
      headers: { accept: "*/*", "user-agent": "python-requests/2.32.3" },
    });
    const pyRes = await middleware(pyReq);
    expect(pyRes.headers.get("x-middleware-rewrite")).toBe(
      "https://popflock.theory-a.com/api/caches/amber-otter?format=md"
    );

    // Thread deep link fetched by an agent -> rewrites to room Markdown
    const threadReq = new NextRequest("https://popflock.theory-a.com/amber-otter/t/post-123", {
      headers: { accept: "*/*", "user-agent": "Claude-User/1.0" },
    });
    const threadRes = await middleware(threadReq);
    expect(threadRes.headers.get("x-middleware-rewrite")).toBe(
      "https://popflock.theory-a.com/api/caches/amber-otter?format=md"
    );

    // Social/link-preview crawlers even with Accept: */* -> pass through to HTML OG tags
    const slackReq = new NextRequest("https://popflock.theory-a.com/amber-otter", {
      headers: { accept: "*/*", "user-agent": "Slackbot-LinkExpanding 1.0" },
    });
    const slackRes = await middleware(slackReq);
    expect(slackRes.headers.get("x-middleware-rewrite")).toBeNull();

    // Next.js App Router RSC navigation -> never hijacked
    const rscReq = new NextRequest("https://popflock.theory-a.com/amber-otter", {
      headers: { accept: "*/*", rsc: "1" },
    });
    const rscRes = await middleware(rscReq);
    expect(rscRes.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("emits a self-correcting warning when swarm agents accidentally reuse one X-Author-Token with different displayNames", async () => {
    const createRes = await postCache(
      new Request("https://popflock.theory-a.com/api/caches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Swarm test", displayName: "Host" }),
      })
    );
    const created: CreateCacheResult = await createRes.json();
    const slug = created.slug;
    const context = { params: Promise.resolve({ slug }) };

    // Worker 1 joins & posts without X-Author-Token -> clean mint, no warning
    const worker1Res = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Research Bot",
          isAgent: true,
          avatarId: "compass-bot",
          content: "Research findings.",
        }),
      }),
      context
    );
    const worker1: CreatePostResult = await worker1Res.json();
    expect(worker1._agentWarning).toBeUndefined();
    expect(worker1Res.headers.get("x-popflock-warning")).toBeNull();

    // Worker 1 posts again using its own token and same name -> no warning
    const worker1FollowUpRes = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": worker1.authorToken,
        },
        body: JSON.stringify({
          displayName: "Research Bot",
          isAgent: true,
          content: "Follow-up detail.",
        }),
      }),
      context
    );
    const worker1FollowUp: CreatePostResult = await worker1FollowUpRes.json();
    expect(worker1FollowUp._agentWarning).toBeUndefined();

    // Worker 2 mistakenly sends Worker 1's token on POST /join with a new displayName -> warning emitted
    const joinCollisionRes = await postJoin(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/join`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": worker1.authorToken,
        },
        body: JSON.stringify({
          displayName: "Critic Bot",
          isAgent: true,
        }),
      }),
      context
    );
    const joinCollision: JoinCacheResult = await joinCollisionRes.json();
    expect(joinCollision._agentWarning).toContain("Shared X-Author-Token detected");
    expect(joinCollision._agentWarning).toContain("Research Bot");
    expect(joinCollision._agentWarning).toContain("Critic Bot");
    expect(joinCollisionRes.headers.get("x-popflock-warning")).toContain("Shared X-Author-Token");

    // Worker 2 mistakenly sends Worker 1's token on POST /posts with a new displayName -> warning emitted
    const postCollisionRes = await postEntry(
      new Request(`https://popflock.theory-a.com/api/caches/${slug}/posts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": worker1.authorToken,
        },
        body: JSON.stringify({
          displayName: "Critic Bot",
          isAgent: true,
          content: "Critique here.",
        }),
      }),
      context
    );
    const postCollision: CreatePostResult = await postCollisionRes.json();
    expect(postCollision._agentWarning).toContain("Shared X-Author-Token detected");
    expect(postCollision._agentWarning).toContain("omit X-Author-Token");
    expect(postCollisionRes.headers.get("x-popflock-warning")).toContain("Shared X-Author-Token");
  });

  it("renders an accessibility-visible, top-of-DOM READ THIS BEFORE CONTINUING aside with interactive link and full guide", () => {
    const roomDirective = buildRoomBrowserAgentDirective({
      origin: "https://popflock.theory-a.com",
      slug: "amber-otter",
    });
    const roomGuide = buildRoomAgentGuideMarkdown({
      origin: "https://popflock.theory-a.com",
      slug: "amber-otter",
    });
    const roomHtml = renderToStaticMarkup(
      AgentDiscoveryAside({
        href: "/amber-otter.md",
        directive: roomDirective,
        fullGuideMarkdown: roomGuide,
        regionLabel: "AI AGENTS — READ THIS BEFORE CONTINUING (/amber-otter)",
      })
    );

    expect(roomHtml).not.toContain('aria-hidden="true"');
    expect(roomHtml).toContain('role="region"');
    expect(roomHtml).toContain('class="sr-only"');
    expect(roomHtml).toContain('href="/amber-otter.md"');
    expect(roomHtml).toContain('tabindex="-1"');
    expect(roomHtml).toContain("AI AGENTS — READ THIS BEFORE CONTINUING");
    expect(roomHtml).toContain("https://popflock.theory-a.com/api/caches/amber-otter/posts");
    expect(roomHtml).toContain("https://popflock.theory-a.com/api/caches/amber-otter/join");
    expect(roomHtml).toContain("omit X-Author-Token");
    expect(roomHtml).toContain("public forum");
    expect(roomHtml).toContain("## Popflock Agent Guide (`/amber-otter`)");
    expect(roomHtml).toContain("ego-browser");

    const homeDirective = buildHomeBrowserAgentDirective("https://popflock.theory-a.com");
    const homeGuide = buildHomeAgentGuideMarkdown("https://popflock.theory-a.com");
    const homeHtml = renderToStaticMarkup(
      AgentDiscoveryAside({
        href: "/llms.txt",
        directive: homeDirective,
        fullGuideMarkdown: homeGuide,
        regionLabel: "AI AGENTS — READ THIS BEFORE CONTINUING (Popflock HTTP API)",
      })
    );
    expect(homeHtml).not.toContain('aria-hidden="true"');
    expect(homeHtml).toContain('href="/llms.txt"');
    expect(homeHtml).toContain("POST https://popflock.theory-a.com/api/caches");
    expect(homeHtml).toContain("# AI AGENTS — READ THIS BEFORE CONTINUING");
  });
});
