import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AgentDiscoveryAside } from "@/components/AgentDiscoveryAside";
import { CacheRoom } from "@/components/CacheRoom";
import {
  buildRoomAgentGuideMarkdown,
  buildRoomBrowserAgentDirective,
} from "@/lib/agent-guide";
import { SITE_NAME, getSiteUrl } from "@/lib/site";
import { formatSlugShort, formatSlugSpoken, isTwelveWordSlug, isValidSlug, normalizeSlug } from "@/lib/words";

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
  if (process.env.NODE_ENV !== "production") {
    const hdrs = await headers();
    const host = hdrs.get("host")?.trim();
    if (host && /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
      return `http://${host}`;
    }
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

  const isSecretPhrase = isTwelveWordSlug(normalized);
  const spoken = formatSlugSpoken(normalized);
  const displaySlug = formatSlugShort(normalized);
  const socialTitle = isSecretPhrase
    ? "Join secret 12-word Popflock room"
    : `Join Popflock room: ${spoken}`;
  const socialDescription =
    "Jump into this instant pop-up group room with no signup required — live chat, polls, screenshots, and AI Recaps.";

  return {
    title: `/${displaySlug}`,
    description: isSecretPhrase
      ? "Join this secret 12-word Popflock room — no signup required."
      : `Join instant Popflock room "${spoken}" (/${normalized}) — no signup required. Humans & AI agents: read /${normalized}.md or /${normalized}.json, or see /llms.txt.`,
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
  const agentDirective = buildRoomBrowserAgentDirective({
    origin,
    slug: normalized,
  });
  const agentGuide = buildRoomAgentGuideMarkdown({
    origin,
    slug: normalized,
  });

  return (
    <>
      <AgentDiscoveryAside
        href={`/${normalized}.md`}
        directive={agentDirective}
        fullGuideMarkdown={agentGuide}
        regionLabel={`AI AGENTS — READ THIS BEFORE CONTINUING (/${normalized})`}
      />
      <CacheRoom slug={normalized} initialThreadId={initialThreadId} />
    </>
  );
}
