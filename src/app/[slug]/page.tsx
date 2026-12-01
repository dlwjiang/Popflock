import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { CacheRoom } from "@/components/CacheRoom";
import { buildRoomAgentGuideMarkdown } from "@/lib/agent-guide";
import { SITE_NAME, getSiteUrl } from "@/lib/site";
import { formatSlugSpoken, isValidSlug, normalizeSlug } from "@/lib/words";

export const dynamic = "force-dynamic";

const ROOM_NOINDEX_ROBOTS: Metadata["robots"] = {
  index: false,
  follow: false,
  nocache: true,
  googleBot: {
    index: false,
    follow: false,
    noarchive: true,
  },
};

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
  return getSiteUrl();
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
    return { robots: ROOM_NOINDEX_ROBOTS };
  }
  const normalized = normalizeSlug(decoded);
  if (!isValidSlug(normalized)) {
    return { robots: ROOM_NOINDEX_ROBOTS };
  }

  const spoken = formatSlugSpoken(normalized);
  const socialTitle = `Join Popflock room: ${spoken}`;
  const socialDescription =
    "Jump into this instant pop-up group room with no signup required — live chat, polls, screenshots, and AI Recaps.";

  return {
    title: `/${normalized}`,
    description: `Join instant Popflock room "${spoken}" (/${normalized}) — no signup required. Humans & AI agents: read /${normalized}.md or /${normalized}.json, or see /llms.txt.`,
    robots: ROOM_NOINDEX_ROBOTS,
    alternates: {
      types: {
        "text/markdown": `/${normalized}.md`,
        "application/json": `/${normalized}.json`,
      },
    },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title: socialTitle,
      description: socialDescription,
      url: `/${normalized}`,
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description: socialDescription,
    },
  };
}

export default async function CacheSlugPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ thread?: string | string[] }>;
}) {
  const { slug: rawSlug } = await params;
  const resolvedSearch = await searchParams;
  const threadParam = Array.isArray(resolvedSearch.thread)
    ? resolvedSearch.thread[0]
    : resolvedSearch.thread;
  const initialThreadId = threadParam?.trim() || null;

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
    redirect(initialThreadId ? `/${normalized}/t/${encodeURIComponent(initialThreadId)}` : `/${normalized}`);
  }

  const origin = await resolveOriginFromHeaders();
  const agentGuide = buildRoomAgentGuideMarkdown({
    origin,
    slug: normalized,
  });

  return (
    <>
      <CacheRoom slug={normalized} initialThreadId={initialThreadId} />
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
