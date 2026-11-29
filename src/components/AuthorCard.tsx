"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Eye, EyeOff, MessageCircle, Pencil } from "lucide-react";
import { getAuthorColor } from "@/lib/colors";
import { formatRelativeTime } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";
import { hasRedlineEdits } from "@/lib/redline";
import type { PublicSlotView } from "@/lib/types";
import { RedlineText } from "./RedlineText";

interface AuthorCardProps {
  slot: PublicSlotView;
  isHostViewer: boolean;
  isFrozen: boolean;
  votingEnabled: boolean;
  votesRemaining: number | null;
  isReply?: boolean;
  replyToName?: string | null;
  replyCount?: number;
  isNew?: boolean;
  isReplying?: boolean;
  onReplyClick?: () => void;
  onSaveRedline?: (postId: string, nextContent: string) => Promise<boolean>;
  onToggleVote: (slotId: string) => void;
  onToggleHide?: (slotId: string, hide: boolean) => void;
  onShowToast: (msg: string) => void;
}

const iconButton = "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95";
const footerButton = "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95";
const maskedWidths = {
  empty: [],
  short: ["75%", "44%"],
  medium: ["94%", "83%", "58%"],
  long: ["96%", "86%", "92%", "77%", "51%"],
};

export function AuthorCard({
  slot,
  isHostViewer,
  isFrozen,
  votingEnabled,
  votesRemaining,
  isReply = false,
  replyToName,
  replyCount = 0,
  isNew = false,
  isReplying = false,
  onReplyClick,
  onSaveRedline,
  onToggleVote,
  onToggleHide,
  onShowToast,
}: AuthorCardProps) {
  const { locale, isZh } = useLocale();
  const { hex } = getAuthorColor(slot.colorId);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const canReply = !isFrozen && Boolean(onReplyClick);
  const canEdit = slot.isMine && !isFrozen && Boolean(onSaveRedline);
  const isEditing = canEdit && !slot.isMasked && draft !== null;
  const edited = !slot.isMasked && hasRedlineEdits(slot.originalContent, slot.content);
  const voteLimited = !slot.votedByMe && votesRemaining === 0;
  const voteLabel = slot.votedByMe
    ? (isZh ? "撤回点赞" : "Remove vote")
    : voteLimited
      ? (isZh ? "点赞票已用完" : "Vote limit reached")
      : (isZh ? "为此帖点赞" : "Vote for this post");
  const editButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timeout);
  }, [copied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(slot.content);
      setCopied(true);
    } catch {
      onShowToast(isZh ? "未能复制帖子。" : "Could not copy post.");
    }
  };

  const cancelEdit = () => {
    setDraft(null);
    requestAnimationFrame(() => editButtonRef.current?.focus());
  };

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!onSaveRedline || draft === null || draft === slot.content || saving) return;
    setDraft(null);
    setSaving(true);
    const saved = await onSaveRedline(slot.id, draft);
    setSaving(false);
    if (!saved) {
      setDraft(draft);
    } else if (document.activeElement === document.body) {
      requestAnimationFrame(() => editButtonRef.current?.focus());
    }
  };

  return (
    <article
      data-slot-id={slot.id}
      className={`min-w-0 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[var(--shadow-card,0_1px_2px_rgba(0,0,0,0.06))] ${isNew ? "animate-post-pop" : ""} ${slot.isHidden ? "opacity-60" : ""}`}
    >
      <header
        className="flex items-start justify-between gap-1 border-b border-[var(--border-hairline)] px-2.5 py-1.5 sm:items-center sm:gap-2 sm:px-3.5 sm:py-2"
        style={{ backgroundColor: `color-mix(in srgb, ${hex} 7%, var(--bg-card))` }}
      >
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <span aria-hidden="true" className="size-5 shrink-0 rounded-[4px]" style={{ backgroundColor: hex }} />
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="min-w-0 truncate text-xs font-semibold text-[var(--ink-primary)] sm:text-sm" title={slot.displayName}>
              {slot.displayName}
            </span>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] leading-tight text-[var(--ink-muted)] sm:text-[11px]">
              {slot.isHost && <span>{isZh ? "主持" : "Host"}</span>}
              {slot.isAgent && <span>{isZh ? "智能体" : "Agent"}</span>}
              {slot.isMine && <span>{isZh ? "你" : "You"}</span>}
              {slot.isHidden && <span>{isZh ? "已隐藏" : "Hidden"}</span>}
              {edited && (
                <span className="rounded-full bg-red-500/10 px-1.5 py-0.5 font-medium text-red-600 dark:text-red-400 [[data-theme=dark]_&]:text-red-400 [[data-theme=light]_&]:text-red-600">
                  {isZh ? "已修改" : "Edited"}
                </span>
              )}
              <time className="whitespace-nowrap" dateTime={slot.createdAt}>
                {formatRelativeTime(slot.createdAt, undefined, locale)}
              </time>
            </div>
          </div>
        </div>

        <div className="-my-0.5 flex shrink-0 items-center gap-0.5 sm:gap-1">
          {votingEnabled && !slot.isMasked && (
            <button
              type="button"
              aria-pressed={slot.votedByMe}
              aria-label={`${voteLabel} · ${isZh ? `${slot.voteCount} 票` : `${slot.voteCount} votes`}`}
              title={voteLabel}
              disabled={isFrozen || slot.isHidden || voteLimited}
              onClick={() => onToggleVote(slot.id)}
              className={`inline-flex h-6 items-center gap-1 rounded-full border px-1.5 text-[11px] font-semibold tabular-nums transition active:scale-95 disabled:opacity-60 sm:px-2 ${slot.votedByMe
                ? "border-[var(--accent-ink)] bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"}`}
            >
              <span>+1</span>
              {slot.voteCount > 0 && <span className="border-l border-current/25 pl-1">{slot.voteCount}</span>}
            </button>
          )}
          {!slot.isMasked && (
            <button type="button" onClick={handleCopy} className={iconButton} title={isZh ? "复制帖子" : "Copy post"} aria-label={copied ? (isZh ? "已复制" : "Copied") : (isZh ? "复制帖子" : "Copy post")}>
              {copied ? <Check aria-hidden="true" className="size-3.5 text-emerald-600" /> : <Copy aria-hidden="true" className="size-3.5" />}
            </button>
          )}
          {isHostViewer && onToggleHide && (
            <button
              type="button"
              onClick={() => onToggleHide(slot.id, !slot.isHidden)}
              aria-label={slot.isHidden ? (isZh ? "恢复帖子" : "Restore post") : (isZh ? "隐藏帖子" : "Hide post")}
              title={slot.isHidden ? (isZh ? "恢复帖子" : "Restore post") : (isZh ? "隐藏帖子" : "Hide post")}
              className={iconButton}
            >
              {slot.isHidden ? <Eye aria-hidden="true" className="size-3.5" /> : <EyeOff aria-hidden="true" className="size-3.5" />}
            </button>
          )}
        </div>
      </header>

      <div className="px-2.5 py-2 sm:px-3.5 sm:py-2.5">
        {isReply && replyToName && (
          <p className="mb-1 truncate text-[11px] text-[var(--ink-muted)]">
            {isZh ? `↳ 回复 ${replyToName}` : `↳ Replying to ${replyToName}`}
          </p>
        )}
        {slot.isMasked ? (
          <div role="img" aria-label={isZh ? "揭晓后可查看内容" : "Content visible after reveal"} className="space-y-1.5 py-0.5">
            {(maskedWidths[slot.maskedSize ?? "short"]).map((width, index) => (
              <div aria-hidden="true" key={index} style={{ width }} className="h-2.5 rounded-full bg-[var(--bg-hover)] blur-[0.7px]" />
            ))}
          </div>
        ) : isEditing ? (
          <form
            onSubmit={saveEdit}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                cancelEdit();
              }
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.requestSubmit();
              }
            }}
            className="space-y-2"
          >
            <textarea
              autoFocus
              rows={3}
              maxLength={64_000}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label={isZh ? "编辑帖子" : "Edit post"}
              className="block w-full resize-y rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-base leading-relaxed outline-none focus:border-[var(--border-strong)] sm:text-sm"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--ink-muted)]">
                {isZh ? "原文将保留删除线 · 新增内容标红显示" : "Original stays struck through · edits show in red"}
              </p>
              <div className="ml-auto flex items-center gap-1.5">
                <button type="button" onClick={cancelEdit} className={`${footerButton} text-[var(--ink-secondary)]`}>
                  {isZh ? "取消" : "Cancel"}
                </button>
                <button
                  type="submit"
                  disabled={draft === slot.content}
                  className="rounded-lg bg-[var(--accent-ink)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-contrast)] transition active:scale-95 disabled:opacity-45"
                >
                  {isZh ? "保存" : "Save"}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <RedlineText originalContent={slot.originalContent} content={slot.content} />
        )}
      </div>

      {!slot.isMasked && !isEditing && (canReply || canEdit) && (
        <footer className="flex items-center gap-1 border-t border-[var(--border-hairline)] px-1.5 py-0.5 text-[var(--ink-muted)] sm:px-2.5">
          {canReply && (
            <button
              type="button"
              onClick={onReplyClick}
              aria-expanded={isReplying}
              className={`${footerButton} ${isReplying ? "bg-[var(--bg-subtle)] text-[var(--ink-primary)]" : ""}`}
            >
              <MessageCircle aria-hidden="true" className="size-3.5" />
              {isZh ? "回复" : "Reply"}
              {replyCount > 0 && <span className="tabular-nums">{replyCount}</span>}
            </button>
          )}
          {canEdit && (
            <button ref={editButtonRef} type="button" onClick={() => setDraft(slot.content)} disabled={saving} className={`${footerButton} disabled:opacity-50`}>
              <Pencil aria-hidden="true" className="size-3" />
              {isZh ? "编辑" : "Edit"}
            </button>
          )}
        </footer>
      )}
    </article>
  );
}
