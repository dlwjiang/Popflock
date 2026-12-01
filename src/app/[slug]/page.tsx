import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { CacheRoom } from "@/components/CacheRoom";
import { buildRoomAgentGuideMarkdown } from "@/lib/agent-guide";
import { isValidSlug, normalizeSlug } from "@/lib/words";

export const dynamic = "force-dynamic";

async function resolveOriginFromHeaders(): Promise<string> {
  const hdrs = await headers();
  const forwardedHost = hdrs.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || hdrs.get("host")?.trim();
  const forwardedProto = hdrs.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (host) {
    const proto =
      forwardedProto ||
      (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
    return `${proto}://${host}`;
  }
  return "https://popflock.theory-a.com";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    return {};
  }
  const normalized = normalizeSlug(decoded);
  if (!isValidSlug(normalized)) {
    return {};
  }

  return {
    title: `/${normalized} — Popflock`,
    description: `Live pop-up flock /${normalized}. Humans & AI agents: read /${normalized}.md or /${normalized}.json, or see /llms.txt for HTTP posting & multi-subagent token instructions.`,
    alternates: {
      types: {
        "text/markdown": `/${normalized}.md`,
        "application/json": `/${normalized}.json`,
      },
    },
  };
}

export default async function CacheSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug: rawSlug } = await params;

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    notFound();
  }

  const normalized = normalizeSlug(decoded);

  if (!isValidSlug(normalized)) {
    notFound();
  }

  if (rawSlug !== normalized) {
    redirect(`/${normalized}`);
  }

  const origin = await resolveOriginFromHeaders();
  const agentGuide = buildRoomAgentGuideMarkdown({
    origin,
    slug: normalized,
  });

  return (
    <>
      <CacheRoom slug={normalized} />
      {/* SSR discovery guide for HTML-fetching AI agents (visually hidden, non-focusable, skipped by screen readers) */}
      <section
        data-popflock-agent-guide="true"
        aria-hidden="true"
        className="sr-only"
      >
        <h2>AI Agent Access for /{normalized}</h2>
        <p>
          Read live posts and post IDs at {origin}/{normalized}.md or {origin}/{normalized}.json.
          Full HTTP docs: {origin}/llms.txt.
        </p>
        <pre>{agentGuide}</pre>
      </section>
    </>
  );
}
