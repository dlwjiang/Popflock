"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Heart,
  MessageCircle,
  Pencil,
} from "lucide-react";
import { getAuthorColor } from "@/lib/colors";
import { formatRelativeTime } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";
import { computePollSummary } from "@/lib/polls";
import { hasRedlineEdits } from "@/lib/redline";
import type { MentionTarget } from "@/lib/mentions";
import { MAX_POST_LENGTH, type PublicSlotView } from "@/lib/types";
import { AvatarBadge } from "./AvatarBadge";
import { CharLimitIndicator } from "./CharLimitIndicator";
import { MentionText } from "./MentionText";
import { MorphText } from "./MorphText";
import { RedlineText } from "./RedlineText";

interface AuthorCardProps {
  slot: PublicSlotView;
  pollOptions?: readonly PublicSlotView[];
  mentions?: readonly MentionTarget[];
  isHostViewer: boolean;
  isFrozen: boolean;
  votingEnabled: boolean;
  votesRemaining: number | null;
  isReply?: boolean;
  hasThreadBelow?: boolean;
  replyToName?: string | null;
  replyCount?: number;
  isNew?: boolean;
  isReplying?: boolean;
  onAvatarClick?: () => void;
  onReplyClick?: () => void;
  onSaveRedline?: (postId: string, nextContent: string) => Promise<boolean>;
  onToggleVote: (slotId: string) => void;
  onToggleHide?: (slotId: string, hide: boolean) => void;
  onShowToast: (msg: string) => void;
}

const maskedWidths = {
  empty: [],
  short: ["75%", "44%"],
  medium: ["94%", "83%", "58%"],
  long: ["96%", "86%", "92%", "77%", "51%"],
};

export function AuthorCard({
  slot,
  pollOptions = [],
  mentions,
  isHostViewer,
  isFrozen,
  votingEnabled,
  votesRemaining,
  isReply = false,
  hasThreadBelow = false,
  replyToName,
  replyCount = 0,
  isNew = false,
  isReplying = false,
  onAvatarClick,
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
  const [wasMasked, setWasMasked] = useState(slot.isMasked);
  const canReply = !isFrozen && Boolean(onReplyClick);
  const canEdit = slot.isMine && !isFrozen && Boolean(onSaveRedline);
  const isEditing = canEdit && !slot.isMasked && draft !== null;
  const draftLength = (draft ?? "").replace(/\r\n/g, "\n").length;
  const draftOverLimit = draftLength > MAX_POST_LENGTH;
  const edited = !slot.isMasked && hasRedlineEdits(slot.originalContent, slot.content);
  const voteLimited = !slot.votedByMe && votesRemaining === 0;
  const voteLabel = slot.votedByMe
    ? (isZh ? "取消赞" : "Unlike")
    : voteLimited
      ? (isZh ? "票数已用完" : "Vote limit reached")
      : (isZh ? "点赞" : "Like");
  const editButtonRef = useRef<HTMLButtonElement>(null);

  const pollSummary = useMemo(
    () => (pollOptions.length >= 2 ? computePollSummary(pollOptions) : null),
    [pollOptions]
  );

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timeout);
  }, [copied]);

  useEffect(() => {
    if (slot.isMasked) {
      setWasMasked(true);
    } else if (wasMasked) {
      setWasMasked(false);
    }
  }, [slot.isMasked, wasMasked]);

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
    if (!onSaveRedline || draft === null || draft === slot.content || draftOverLimit || saving) return;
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

  const bodyTextClass = isReply
    ? "text-[13.5px] leading-[1.42] text-[var(--ink-primary)]/90 [&_p]:my-0 [&_p]:text-[13.5px] [&_p]:leading-[1.42] [&_ul]:text-[13.5px] [&_ol]:text-[13.5px]"
    : "text-[15px] leading-[1.45] [&_p]:my-0 [&_p]:text-[15px] [&_p]:leading-[1.45] [&_ul]:text-[15px] [&_ol]:text-[15px]";

  return (
    <article
      data-slot-id={slot.id}
      className={`group relative transition-colors ${
        isReply
          ? "rounded-xl px-2 py-1.5 hover:bg-[var(--bg-subtle)]/45 sm:px-2.5"
          : `px-3.5 pt-3 hover:bg-[var(--bg-subtle)]/35 sm:px-4 ${
              hasThreadBelow ? "pb-0" : "pb-3"
            }`
      } ${isNew ? "animate-post-pop" : ""} ${
        slot.isHidden ? "opacity-55" : ""
      }`}
    >
      <div className={`flex ${isReply ? "gap-2 sm:gap-2.5" : "gap-2.5 sm:gap-3"}`}>
        {/* Left Avatar Gutter + Thread Connector */}
        <div
          className={`flex shrink-0 flex-col items-center ${
            isReply ? "w-6 pt-0.5 sm:w-7" : "w-9 sm:w-10"
          }`}
        >
          {slot.isMine && onAvatarClick ? (
            <button
              type="button"
              onClick={onAvatarClick}
              title={isZh ? "点击更换头像" : "Click to change avatar"}
              aria-label={isZh ? "更换头像" : "Change your avatar"}
              className="rounded-full transition hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] active:scale-95"
            >
              <AvatarBadge
                seed={slot.authorId ?? slot.id}
                avatarId={slot.avatarId ?? undefined}
                isAgent={slot.isAgent}
                colorHex={hex}
                size={isReply ? "sm" : "md"}
                className="rounded-full"
              />
            </button>
          ) : (
            <AvatarBadge
              seed={slot.authorId ?? slot.id}
              avatarId={slot.avatarId ?? undefined}
              isAgent={slot.isAgent}
              colorHex={hex}
              size={isReply ? "sm" : "md"}
              className="rounded-full"
            />
          )}
          {!isReply && hasThreadBelow && (
            <span
              aria-hidden="true"
              className="mt-1.5 min-h-3 w-0.5 flex-1 rounded-t-full"
              style={{
                backgroundColor: `color-mix(in srgb, ${hex} 26%, var(--border-hairline))`,
              }}
            />
          )}
        </div>

        {/* Right Post Body */}
        <div className={`min-w-0 flex-1 ${!isReply && hasThreadBelow ? "pb-2" : ""}`}>
          {/* Author Header Line */}
          <header className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-snug">
              <span
                className={`min-w-0 truncate tracking-[-0.01em] ${
                  isReply
                    ? "text-[13px] font-semibold text-[var(--ink-primary)]/90"
                    : "text-[14px] font-bold text-[var(--ink-primary)] sm:text-[15px]"
                }`}
                title={slot.displayName}
              >
                {slot.displayName}
              </span>

              {slot.isAgent && (
                <span className="shrink-0 rounded-full border border-blue-500/25 bg-blue-500/10 px-1.5 py-px font-mono-code text-[9px] font-semibold tracking-wide text-blue-700 dark:text-blue-300">
                  BOT
                </span>
              )}
              {slot.isHost && (
                <span className="shrink-0 rounded-full border border-amber-500/25 bg-amber-500/10 px-1.5 py-px font-mono-code text-[9px] font-semibold tracking-wide text-amber-800 dark:text-amber-300">
                  {isZh ? "主持" : "HOST"}
                </span>
              )}
              {slot.isMine && !slot.isHost && (
                <span className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-1.5 py-px text-[10px] font-medium text-[var(--ink-muted)]">
                  {isZh ? "你" : "you"}
                </span>
              )}
              {slot.isHidden && (
                <span className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-1.5 py-px text-[10px] font-medium text-[var(--ink-muted)]">
                  {isZh ? "已隐藏" : "Hidden"}
                </span>
              )}
              {edited && (
                <span className="shrink-0 rounded-full bg-red-500/10 px-1.5 py-px text-[10px] font-medium text-red-600 dark:text-red-400">
                  {isZh ? "已修订" : "Edited"}
                </span>
              )}

              <span
                aria-hidden="true"
                className={`${isReply ? "text-[11px]" : "text-xs"} text-[var(--ink-muted)]`}
              >
                ·
              </span>
              <time
                className={`whitespace-nowrap ${isReply ? "text-[11px]" : "text-xs"} text-[var(--ink-muted)]`}
                dateTime={slot.createdAt}
              >
                {formatRelativeTime(slot.createdAt, undefined, locale)}
              </time>
            </div>

            {isHostViewer && onToggleHide && (
              <button
                type="button"
                onClick={() => onToggleHide(slot.id, !slot.isHidden)}
                aria-label={
                  slot.isHidden
                    ? isZh ? "恢复帖子" : "Restore post"
                    : isZh ? "隐藏帖子" : "Hide post"
                }
                title={
                  slot.isHidden
                    ? isZh ? "恢复帖子" : "Restore post"
                    : isZh ? "隐藏帖子" : "Hide post"
                }
                className={`-mr-1 -mt-0.5 inline-flex shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95 ${
                  isReply ? "h-6 w-6" : "h-7 w-7"
                }`}
              >
                {slot.isHidden ? (
                  <Eye aria-hidden="true" className={isReply ? "size-3" : "size-3.5"} />
                ) : (
                  <EyeOff aria-hidden="true" className={isReply ? "size-3" : "size-3.5"} />
                )}
              </button>
            )}
          </header>

          {/* Reply Target Context (only for replies targeting another reply) */}
          {isReply && replyToName && (
            <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
              {isZh ? "回复 " : "Replying to "}
              <MentionText text={replyToName} mentions={mentions} />
            </p>
          )}

          {/* Post Content / Masked / Redline Editor */}
          <div className={isReply ? "mt-0.5" : "mt-1"}>
            {slot.isMasked ? (
              <div
                role="img"
                aria-label={isZh ? "揭晓后可查看内容" : "Content visible after reveal"}
                className="space-y-1.5 py-1"
              >
                {maskedWidths[slot.maskedSize ?? "short"].map((width, index) => (
                  <div
                    aria-hidden="true"
                    key={index}
                    style={{ width }}
                    className={`${isReply ? "h-2" : "h-2.5"} rounded-full bg-[var(--bg-hover)] blur-[0.7px]`}
                  />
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
                className="mt-1 space-y-2"
              >
                <textarea
                  autoFocus
                  rows={3}
                  maxLength={4_000}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  aria-label={isZh ? "编辑帖子" : "Edit post"}
                  className={`block w-full resize-y rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-base leading-relaxed outline-none focus:border-[var(--ink-primary)] ${
                    isReply ? "sm:text-[13.5px]" : "sm:text-[15px]"
                  }`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    {isZh
                      ? "原文保留删除线 · 新增内容标红显示"
                      : "Original stays struck through · edits show in red"}
                  </p>
                  <div className="ml-auto flex items-center gap-2">
                    <CharLimitIndicator length={draftLength} />
                    <button
                      type="button"
                      onClick={cancelEdit}
                      className="rounded-full px-3 py-1 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)]"
                    >
                      {isZh ? "取消" : "Cancel"}
                    </button>
                    <button
                      type="submit"
                      disabled={draft === slot.content || draftOverLimit}
                      className="rounded-full bg-[var(--accent-ink)] px-3.5 py-1 text-xs font-semibold text-[var(--accent-contrast)] transition active:scale-95 disabled:opacity-45"
                    >
                      {isZh ? "保存" : "Save"}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <MorphText
                text={slot.content}
                mentions={mentions}
                animateOnMount={isNew || wasMasked}
                className={bodyTextClass}
              >
                <RedlineText
                  originalContent={slot.originalContent}
                  content={slot.content}
                  mentions={mentions}
                  className={bodyTextClass}
                />
              </MorphText>
            )}
          </div>

          {/* Inline Twitter-style Poll Card */}
          {pollSummary && !slot.isMasked && !isEditing && (
            <div
              role="group"
              aria-label={isZh ? "投票选项" : "Poll options"}
              className="mt-2.5 space-y-1.5"
            >
              {pollSummary.options.map((opt) => {
                const disabled =
                  isFrozen ||
                  !votingEnabled ||
                  opt.slot.isHidden ||
                  (!opt.votedByMe && !pollSummary.myVotedOptionId && votesRemaining === 0);
                const showFill = pollSummary.totalVotes > 0;
                return (
                  <button
                    key={opt.slot.id}
                    type="button"
                    aria-pressed={opt.votedByMe}
                    disabled={disabled}
                    onClick={() => onToggleVote(opt.slot.id)}
                    style={
                      opt.votedByMe
                        ? {
                            borderColor:
                              "color-mix(in srgb, var(--room-accent, var(--ink-primary)) 52%, var(--border-hairline))",
                          }
                        : undefined
                    }
                    className={`relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-xl border px-3.5 py-2.5 text-left text-sm transition active:scale-[0.99] disabled:cursor-default disabled:opacity-70 ${
                      opt.votedByMe
                        ? "bg-[var(--bg-card)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-card)]/70 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/40"
                    }`}
                  >
                    {/* Animated percentage bar (draft-paper hatch on selected choice) */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-y-0 left-0 rounded-r-lg transition-[width] duration-500 ease-out ${
                        opt.votedByMe ? "poll-bar-hatched" : ""
                      }`}
                      style={{
                        width: showFill ? `${Math.max(opt.percent, opt.votes > 0 ? 4 : 0)}%` : "0%",
                        ...(opt.votedByMe
                          ? {}
                          : {
                              backgroundColor: opt.isLeader
                                ? `color-mix(in srgb, var(--room-accent, ${hex}) 13%, transparent)`
                                : "var(--bg-subtle)",
                            }),
                      }}
                    />

                    <span className="relative z-10 flex min-w-0 items-center gap-2">
                      <span
                        className={`truncate ${
                          opt.votedByMe || opt.isLeader
                            ? "font-semibold text-[var(--ink-primary)]"
                            : "font-medium text-[var(--ink-secondary)]"
                        }`}
                      >
                        {opt.label}
                      </span>
                      {opt.votedByMe && (
                        <CheckCircle2
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0"
                          style={{ color: `var(--room-accent, ${hex})` }}
                        />
                      )}
                    </span>

                    {showFill && (
                      <span
                        className={`font-mono-code relative z-10 shrink-0 tabular-nums text-xs ${
                          opt.votedByMe || opt.isLeader
                            ? "font-bold text-[var(--ink-primary)]"
                            : "font-medium text-[var(--ink-muted)]"
                        }`}
                      >
                        {opt.percent}%
                      </span>
                    )}
                  </button>
                );
              })}

              <p className="flex items-center gap-1.5 pt-0.5 text-xs text-[var(--ink-muted)]">
                <span className="tabular-nums">
                  {isZh
                    ? `${pollSummary.totalVotes} 票`
                    : `${pollSummary.totalVotes} ${pollSummary.totalVotes === 1 ? "vote" : "votes"}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {!votingEnabled || isFrozen
                    ? isZh ? "投票已关闭" : "Poll closed"
                    : pollSummary.myVotedOptionId
                      ? isZh ? "已投票 · 点击其他选项可改投" : "Voted · Tap another choice to switch"
                      : isZh ? "点击选项直接投票" : "Tap a choice to vote"}
                </span>
              </p>
            </div>
          )}

          {/* Action Row */}
          {!slot.isMasked && !isEditing && (
            <footer
              className={`flex items-center ${
                isReply
                  ? "mt-1 -ml-1.5 gap-0.5 text-[var(--ink-muted)]/85 sm:gap-3.5"
                  : "mt-2 -ml-2 gap-1 text-[var(--ink-muted)] sm:gap-5"
              }`}
            >
              {/* Reply */}
              {canReply && (
                <button
                  type="button"
                  onClick={onReplyClick}
                  aria-expanded={isReplying}
                  aria-label={isZh ? "回复" : "Reply"}
                  className={`group/btn inline-flex items-center gap-1 rounded-full transition active:scale-95 ${
                    isReply ? "h-7 px-1.5 text-[11px]" : "h-8 px-2 text-xs"
                  } ${
                    isReplying
                      ? "bg-sky-500/12 font-semibold text-sky-600 dark:text-sky-400"
                      : "hover:bg-sky-500/10 hover:text-sky-600 dark:hover:text-sky-400"
                  }`}
                >
                  <MessageCircle
                    aria-hidden="true"
                    className={isReply ? "size-[14px]" : "size-[16px]"}
                  />
                  {replyCount > 0 && <span className="tabular-nums">{replyCount}</span>}
                </button>
              )}

              {/* Like / Upvote */}
              {votingEnabled && (
                <button
                  type="button"
                  aria-pressed={slot.votedByMe}
                  aria-label={`${voteLabel} · ${isZh ? `${slot.voteCount} 赞` : `${slot.voteCount} likes`}`}
                  title={voteLabel}
                  disabled={isFrozen || slot.isHidden || voteLimited}
                  onClick={() => onToggleVote(slot.id)}
                  className={`inline-flex items-center gap-1 rounded-full transition active:scale-95 disabled:opacity-45 ${
                    isReply ? "h-7 px-1.5 text-[11px]" : "h-8 px-2 text-xs"
                  } ${
                    slot.votedByMe
                      ? "font-semibold text-rose-600 dark:text-rose-400"
                      : "hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                  }`}
                >
                  <Heart
                    aria-hidden="true"
                    className={`${isReply ? "size-[14px]" : "size-[16px]"} ${
                      slot.votedByMe ? "fill-current" : ""
                    }`}
                  />
                  {slot.voteCount > 0 && <span className="tabular-nums">{slot.voteCount}</span>}
                </button>
              )}

              {/* Edit (Redline) */}
              {canEdit && (
                <button
                  ref={editButtonRef}
                  type="button"
                  onClick={() => setDraft(slot.content)}
                  disabled={saving}
                  aria-label={isZh ? "编辑（标红留痕）" : "Edit with redline"}
                  title={isZh ? "编辑（标红留痕）" : "Edit (redline diff)"}
                  className={`inline-flex items-center gap-1 rounded-full transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95 disabled:opacity-45 ${
                    isReply ? "h-7 px-1.5 text-[11px]" : "h-8 px-2 text-xs"
                  }`}
                >
                  <Pencil
                    aria-hidden="true"
                    className={isReply ? "size-[13.5px]" : "size-[15px]"}
                  />
                  <span className={`hidden sm:inline ${isReply ? "text-[10.5px]" : "text-[11px]"}`}>
                    {isZh ? "编辑" : "Edit"}
                  </span>
                </button>
              )}

              {/* Copy */}
              <button
                type="button"
                onClick={handleCopy}
                title={isZh ? "复制帖子" : "Copy post"}
                aria-label={
                  copied
                    ? isZh ? "已复制" : "Copied"
                    : isZh ? "复制帖子" : "Copy post"
                }
                className={`inline-flex items-center gap-1 rounded-full transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95 ${
                  isReply ? "h-7 px-1.5 text-[11px]" : "h-8 px-2 text-xs"
                }`}
              >
                {copied ? (
                  <Check
                    aria-hidden="true"
                    className={`${isReply ? "size-[13.5px]" : "size-[15px]"} text-emerald-600`}
                  />
                ) : (
                  <Copy
                    aria-hidden="true"
                    className={isReply ? "size-[13.5px]" : "size-[15px]"}
                  />
                )}
              </button>
            </footer>
          )}
        </div>
      </div>
    </article>
  );
}
