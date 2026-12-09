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
import { buildThreadPath } from "@/lib/threads";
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
  params: Promise<{ slug: string; postId: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug, postId: rawPostId } = await params;
  let decodedSlug = rawSlug;
  let decodedPostId = rawPostId;
  try {
    decodedSlug = decodeURIComponent(rawSlug);
    decodedPostId = decodeURIComponent(rawPostId).trim();
  } catch {
    return { robots: ROOM_NOINDEX_ROBOTS };
  }
  const normalized = normalizeSlug(decodedSlug);
  if (!isValidSlug(normalized) || !decodedPostId) {
    return { robots: ROOM_NOINDEX_ROBOTS };
  }

  const isSecretPhrase = isTwelveWordSlug(normalized);
  const spoken = formatSlugSpoken(normalized);
  const displaySlug = formatSlugShort(normalized);
  const socialTitle = isSecretPhrase
    ? "Thread in secret 12-word Popflock room"
    : `Thread in Popflock room: ${spoken}`;
  const socialDescription =
    "Open this focused discussion thread directly in Popflock — no signup required.";

  return {
    title: `Thread · /${displaySlug}`,
    description: isSecretPhrase
      ? "Focused discussion thread in a secret 12-word Popflock room."
      : `Focused discussion thread in Popflock room "${spoken}" (/${normalized}).`,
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
      url: buildThreadPath(normalized, decodedPostId),
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description: socialDescription,
    },
  };
}

export default async function CacheThreadPage({
  params,
}: {
  params: Promise<{ slug: string; postId: string }>;
}) {
  const { slug: rawSlug, postId: rawPostId } = await params;

  let decodedSlug: string;
  let decodedPostId: string;
  try {
    decodedSlug = decodeURIComponent(rawSlug);
    decodedPostId = decodeURIComponent(rawPostId).trim();
  } catch {
    notFound();
  }

  const normalized = normalizeSlug(decodedSlug);
  if (!isValidSlug(normalized) || !decodedPostId) {
    notFound();
  }

  if (rawSlug !== normalized) {
    redirect(buildThreadPath(normalized, decodedPostId));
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
      <CacheRoom slug={normalized} initialThreadId={decodedPostId} />
    </>
  );
}
