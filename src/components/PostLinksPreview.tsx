"use client";

import {
  ArrowUpRight,
  CornerDownRight,
  GitBranch,
  Globe,
  Lock,
  MessageSquare,
  Users,
} from "lucide-react";
import { formatTimeRemaining } from "@/lib/formatters";
import type { ExternalUrlDescriptor } from "@/lib/links";
import { isPermanentExpiresAt } from "@/lib/plans";
import { buildThreadPath } from "@/lib/threads";
import type { FlockLinkPreview } from "@/lib/types";
import { formatSlugShort, isTwelveWordSlug } from "@/lib/words";

interface PostLinksPreviewProps {
  currentSlug?: string;
  subFlocks: string[];
  externalUrls: ExternalUrlDescriptor[];
  previewsBySlug: Record<string, FlockLinkPreview>;
  onOpenThread?: (postId: string) => void;
  isZh?: boolean;
}

export function PostLinksPreview({
  currentSlug,
  subFlocks,
  externalUrls,
  previewsBySlug,
  onOpenThread,
  isZh = false,
}: PostLinksPreviewProps) {
  if (subFlocks.length === 0 && externalUrls.length === 0) return null;

  return (
    <div className="mt-2.5 space-y-2" onClick={(e) => e.stopPropagation()}>
      {subFlocks.length > 0 && (
        <div className="space-y-1.5">
          {subFlocks.map((slug) => {
            const preview = previewsBySlug[slug];
            const loaded = preview !== undefined;
            const exists = preview?.exists ?? false;
            const isPermanent = preview?.expiresAt
              ? isPermanentExpiresAt(preview.expiresAt)
              : false;
            const remaining =
              preview?.expiresAt && !isPermanent
                ? formatTimeRemaining(preview.expiresAt, Date.now(), isZh ? "zh" : "en")
                : null;

            return (
              <a
                key={slug}
                href={`/${slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-start justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 px-3 py-2.5 transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]" />
                    <span
                      title={`/${slug}`}
                      className="font-mono-code truncate text-[12px] font-semibold text-[var(--ink-primary)]"
                    >
                      /{formatSlugShort(slug)}
                    </span>
                    <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                      {isTwelveWordSlug(slug)
                        ? isZh
                          ? "12 词关联群"
                          : "12-word flock"
                        : isZh
                          ? "关联群"
                          : "Flock"}
                    </span>
                    {loaded && exists && preview.hasPin && (
                      <span className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                        <Lock className="h-2.5 w-2.5" />
                        PIN
                      </span>
                    )}
                    {loaded && exists && preview.isFrozen && (
                      <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                        {isZh ? "已锁定" : "Locked"}
                      </span>
                    )}
                  </div>

                  {!loaded ? (
                    <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                      {isZh ? "加载子群信息..." : "Loading sub-flock..."}
                    </p>
                  ) : !exists ? (
                    <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                      {isZh
                        ? "该地址尚未创建 — 点击立即开启"
                        : "Unclaimed address — click to start this sub-flock"}
                    </p>
                  ) : preview.hasPin ? (
                    <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                      {isZh
                        ? "已设 PIN 密码的私密子讨论"
                        : "PIN-protected sub-discussion"}
                    </p>
                  ) : (
                    <>
                      {preview.prompt?.trim() && (
                        <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-[var(--ink-secondary)]">
                          {preview.prompt.trim()}
                        </p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[var(--ink-muted)]">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <MessageSquare className="h-3 w-3" />
                          {preview.postCount ?? 0}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Users className="h-3 w-3" />
                          {preview.participantCount ?? 0}
                        </span>
                        {remaining && !preview.isFrozen && (
                          <span className="tabular-nums">{remaining}</span>
                        )}
                      </div>
                    </>
                  )}
                </div>

                <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-muted)] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--ink-primary)]" />
              </a>
            );
          })}
        </div>
      )}

      {externalUrls.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {externalUrls.map((link) => {
            const isSameRoomThread = Boolean(
              link.threadTarget &&
                currentSlug &&
                link.threadTarget.slug.toLowerCase() === currentSlug.toLowerCase()
            );
            const href =
              isSameRoomThread && link.threadTarget
                ? buildThreadPath(link.threadTarget.slug, link.threadTarget.postId)
                : link.url;
            return (
              <a
                key={link.url}
                href={href}
                target={isSameRoomThread ? undefined : "_blank"}
                rel={isSameRoomThread ? undefined : "noopener noreferrer"}
                onClick={
                  isSameRoomThread && link.threadTarget && onOpenThread
                    ? (e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                          return;
                        }
                        e.preventDefault();
                        onOpenThread(link.threadTarget!.postId);
                      }
                    : undefined
                }
                title={link.url}
                className="group inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75 px-2.5 py-1 text-[11px] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
              >
                {link.threadTarget ? (
                  <CornerDownRight className="h-3 w-3 shrink-0 text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)]" />
                ) : (
                  <Globe className="h-3 w-3 shrink-0 text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)]" />
                )}
                <span className="shrink-0 font-semibold text-[var(--ink-primary)]">
                  {link.threadTarget
                    ? isSameRoomThread
                      ? isZh
                        ? "子讨论"
                        : "Thread"
                      : link.label
                    : link.label}
                </span>
                {link.detail && (
                  <span className="truncate text-[var(--ink-muted)]">
                    · {link.threadTarget ? (isZh ? "点击查看" : "Open thread") : link.detail}
                  </span>
                )}
                <ArrowUpRight className="h-3 w-3 shrink-0 text-[var(--ink-muted)] transition group-hover:text-[var(--ink-primary)]" />
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
