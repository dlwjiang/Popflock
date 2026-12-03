"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Heart,
  Link2,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  User,
} from "lucide-react";
import { getAuthorColor } from "@/lib/colors";
import { formatRelativeTime } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";
import { extractPostLinks } from "@/lib/links";
import { computePollSummary } from "@/lib/polls";
import { hasRedlineEdits } from "@/lib/redline";
import { buildThreadPath } from "@/lib/threads";
import type { MentionTarget } from "@/lib/mentions";
import {
  MAX_POST_LENGTH,
  type FlockLinkPreview,
  type PublicSlotView,
  type PublicVoter,
} from "@/lib/types";
import { AvatarBadge } from "./AvatarBadge";
import { CharLimitIndicator } from "./CharLimitIndicator";
import { EmojiPickerButton } from "./EmojiPickerButton";
import { MentionText } from "./MentionText";
import { MorphText } from "./MorphText";
import { PostLinksPreview } from "./PostLinksPreview";
import { PostMediaGallery } from "./PostMediaGallery";
import { RedlineText } from "./RedlineText";

interface AuthorCardProps {
  slug: string;
  mediaToken?: string;
  appHost?: string | null;
  linkPreviews?: Record<string, FlockLinkPreview>;
  slot: PublicSlotView;
  rootId?: string;
  pollOptions?: readonly PublicSlotView[];
  mentions?: readonly MentionTarget[];
  isHostViewer: boolean;
  isFrozen: boolean;
  votingEnabled: boolean;
  effectiveAgentStatus?: PublicSlotView["agentStatus"] | null;
  isReply?: boolean;
  replyDepth?: 0 | 1 | 2;
  hasThreadBelow?: boolean;
  replyToName?: string | null;
  replyCount?: number;
  collapsibleReplyCount?: number;
  repliesCollapsed?: boolean;
  isNew?: boolean;
  isHighlighted?: boolean;
  isReplying?: boolean;
  isFocusedRoot?: boolean;
  onAvatarClick?: () => void;
  onFilterAuthor?: (authorKey: string) => void;
  onReplyClick?: () => void;
  onReplySlot?: (slotId: string, rootId: string, displayName: string) => void;
  onOpenThread?: (slotId: string) => void;
  onOpenLightbox?: (items: { url: string; alt: string }[], startIndex: number) => void;
  onToggleCollapseReplies?: (slotId: string) => void;
  onSaveRedline?: (postId: string, nextContent: string) => Promise<boolean>;
  onToggleVote: (slotId: string) => void;
  onToggleHide?: (slotId: string, hide: boolean) => void;
  onShowToast: (msg: string) => void;
}

function formatAbsoluteTimestamp(iso: string, locale: "en" | "zh"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    if (locale === "zh") {
      return new Intl.DateTimeFormat("zh-CN", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
    }
    const timePart = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
    const datePart = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date);
    return `${timePart} · ${datePart}`;
  } catch {
    return date.toLocaleString();
  }
}

const LIKE_SPARKS = [
  { x: "0px", y: "-14px", color: "#f43f5e", delay: "0ms" },
  { x: "12px", y: "-7px", color: "#E0673D", delay: "25ms" },
  { x: "12px", y: "7px", color: "#18B48B", delay: "40ms" },
  { x: "0px", y: "14px", color: "#f43f5e", delay: "15ms" },
  { x: "-12px", y: "7px", color: "#f59e0b", delay: "35ms" },
  { x: "-12px", y: "-7px", color: "#18B48B", delay: "20ms" },
] as const;

function VoterAvatarStack({
  voters,
  totalCount,
  maxVisible,
  compact = false,
  verb,
  isZh,
}: {
  voters: readonly PublicVoter[] | undefined;
  totalCount: number;
  maxVisible: number;
  compact?: boolean;
  verb: "liked" | "voted";
  isZh: boolean;
}) {
  if (!voters || voters.length === 0 || totalCount <= 0) return null;
  const visible = voters.slice(0, maxVisible);
  const overflow = Math.max(0, totalCount - visible.length);
  const names = visible.map((v) => v.displayName);
  const summaryLabel = isZh
    ? overflow > 0
      ? `${names.join("、")} 等 ${totalCount} 人${verb === "liked" ? "赞了" : "投了此项"}`
      : `${names.join("、")} ${verb === "liked" ? "赞了" : "投了此项"}`
    : overflow > 0
      ? `${verb === "liked" ? "Liked" : "Voted"} by ${names.join(", ")} and ${overflow} ${
          overflow === 1 ? "other" : "others"
        }`
      : `${verb === "liked" ? "Liked" : "Voted"} by ${names.join(", ")}`;

  return (
    <span
      role="group"
      aria-label={summaryLabel}
      title={summaryLabel}
      className={`inline-flex shrink-0 items-center ${compact ? "-space-x-1" : "-space-x-1.5"}`}
    >
      {visible.map((voter, idx) => (
        <span
          key={voter.authorId}
          style={{ zIndex: visible.length - idx }}
          className="relative inline-flex rounded-full transition-[scale] duration-150 motion-reduce:transition-none hover:z-20 hover:scale-115"
        >
          <AvatarBadge
            seed={voter.authorId}
            avatarId={voter.avatarId ?? undefined}
            isAgent={voter.isAgent}
            colorHex={getAuthorColor(voter.colorId).hex}
            size={compact ? "2xs" : "xs"}
            title={voter.displayName}
            className="rounded-full ring-[1.5px] ring-[var(--bg-card)]"
          />
        </span>
      ))}
      {overflow > 0 && (
        <span
          aria-hidden="true"
          className={`relative z-0 inline-flex items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-semibold tabular-nums text-[var(--ink-secondary)] ring-[1.5px] ring-[var(--bg-card)] ${
            compact ? "h-5 min-w-5 px-1 text-[9px]" : "h-6 min-w-6 px-1 text-[10px]"
          }`}
        >
          +{overflow}
        </span>
      )}
    </span>
  );
}

export const AuthorCard = React.memo(function AuthorCard({
  slug,
  mediaToken,
  appHost,
  linkPreviews,
  slot,
  rootId,
  pollOptions = [],
  mentions,
  isHostViewer,
  isFrozen,
  votingEnabled,
  effectiveAgentStatus,
  isReply = false,
  replyDepth,
  hasThreadBelow = false,
  replyToName,
  replyCount = 0,
  collapsibleReplyCount = 0,
  repliesCollapsed = false,
  isNew = false,
  isHighlighted = false,
  isReplying = false,
  isFocusedRoot = false,
  onAvatarClick,
  onFilterAuthor,
  onReplyClick,
  onReplySlot,
  onOpenThread,
  onOpenLightbox,
  onToggleCollapseReplies,
  onSaveRedline,
  onToggleVote,
  onToggleHide,
  onShowToast,
}: AuthorCardProps) {
  const { locale, isZh } = useLocale();
  const { hex } = getAuthorColor(slot.colorId);
  const [draft, setDraft] = useState<string | null>(null);
  const extractedLinks = useMemo(
    () => extractPostLinks(slot.content, { appHost, currentSlug: slug }),
    [slot.content, appHost, slug]
  );
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [likeBurstKey, setLikeBurstKey] = useState(0);
  const [showLikeBurst, setShowLikeBurst] = useState(false);
  const canReply = !isFrozen && Boolean(onReplyClick || onReplySlot);
  const threadPath = buildThreadPath(slug, slot.id);
  const canLinkThread = !slot.isHidden && Boolean(onOpenThread || isFocusedRoot);
  const canEdit = slot.isMine && !isFrozen && Boolean(onSaveRedline);
  const isEditing = canEdit && draft !== null;
  const authorKey = slot.authorId ?? slot.id;
  const canFilterAuthor = Boolean(onFilterAuthor) && !slot.isHidden;
  const canCopyText = !slot.isMasked && slot.content.trim().length > 0;
  const canModerate = isHostViewer && Boolean(onToggleHide);
  const hasOverflowMenu =
    (canLinkThread && Boolean(onOpenThread) && !isFocusedRoot) ||
    canEdit ||
    canCopyText ||
    canFilterAuthor ||
    canModerate;
  const draftLength = (draft ?? "").replace(/\r\n/g, "\n").length;
  const draftOverLimit = draftLength > MAX_POST_LENGTH;
  const edited = hasRedlineEdits(slot.originalContent, slot.content);
  const activeAgentStatus = isFrozen
    ? undefined
    : effectiveAgentStatus === undefined
      ? slot.agentStatus
      : effectiveAgentStatus ?? undefined;
  const voteLabel = slot.votedByMe
    ? (isZh ? "取消赞" : "Unlike")
    : (isZh ? "点赞" : "Like");
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const likeBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pollSummary = useMemo(
    () => (pollOptions.length >= 2 ? computePollSummary(pollOptions) : null),
    [pollOptions]
  );

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timeout);
  }, [copied]);

  useEffect(() => {
    if (!copiedLink) return;
    const timeout = setTimeout(() => setCopiedLink(false), 1600);
    return () => clearTimeout(timeout);
  }, [copiedLink]);

  useEffect(() => {
    return () => {
      if (likeBurstTimerRef.current) clearTimeout(likeBurstTimerRef.current);
    };
  }, []);

  const handleLikeClick = () => {
    if (!slot.votedByMe) {
      if (likeBurstTimerRef.current) clearTimeout(likeBurstTimerRef.current);
      setLikeBurstKey((k) => k + 1);
      setShowLikeBurst(true);
      likeBurstTimerRef.current = setTimeout(() => {
        setShowLikeBurst(false);
      }, 620);
    } else {
      setShowLikeBurst(false);
    }
    onToggleVote(slot.id);
  };

  const insertDraftEmoji = (emoji: string) => {
    const current = draft ?? "";
    const el = editTextareaRef.current;
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    const next = `${current.slice(0, start)}${emoji}${current.slice(end)}`;
    const nextCaret = start + emoji.length;
    setDraft(next);
    requestAnimationFrame(() => {
      const textarea = editTextareaRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(slot.content);
      setCopied(true);
      onShowToast(isZh ? "已复制帖子文本" : "Post text copied");
    } catch {
      onShowToast(isZh ? "未能复制帖子。" : "Could not copy post.");
    }
  };

  const handleCopyThreadLink = async () => {
    const fullUrl =
      typeof window !== "undefined" ? `${window.location.origin}${threadPath}` : threadPath;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      onShowToast(isZh ? "已复制子讨论链接" : "Thread link copied");
    } catch {
      onShowToast(isZh ? "未能复制链接。" : "Could not copy link.");
    }
  };

  const handleOpenThreadClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onOpenThread) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onOpenThread(slot.id);
  };

  const canClickSurface = canLinkThread && Boolean(onOpenThread) && !isEditing && !isFocusedRoot;

  const handleArticleClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!canClickSurface || !onOpenThread || event.defaultPrevented || event.button !== 0) {
      return;
    }
    if (menuOpen) return;
    const selection = typeof window !== "undefined" ? window.getSelection()?.toString() : "";
    if (selection && selection.trim().length > 0) return;
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(
        'a, button, input, textarea, select, label, [role="button"], [role="menu"], [role="menuitem"], [data-no-thread-open]'
      )
    ) {
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      window.open(threadPath, "_blank", "noopener,noreferrer");
      return;
    }
    if (event.shiftKey || event.altKey) return;
    onOpenThread(slot.id);
  };

  const cancelEdit = () => {
    setDraft(null);
    requestAnimationFrame(() => menuButtonRef.current?.focus());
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
      requestAnimationFrame(() => menuButtonRef.current?.focus());
    }
  };

  const depth: 0 | 1 | 2 = replyDepth ?? (isReply ? 1 : 0);
  const isNestedReply = depth > 0;
  const isDeepReply = depth >= 2;
  const canCollapseReplies = collapsibleReplyCount > 0 && Boolean(onToggleCollapseReplies);
  const collapseToggleLabel = repliesCollapsed
    ? isZh
      ? `展开 ${collapsibleReplyCount} 条${isReply ? "回复" : "评论"}`
      : `Show ${collapsibleReplyCount} ${
          isReply
            ? collapsibleReplyCount === 1 ? "reply" : "replies"
            : collapsibleReplyCount === 1 ? "comment" : "comments"
        }`
    : isZh
      ? `收起 ${collapsibleReplyCount} 条${isReply ? "回复" : "评论"}`
      : `Collapse ${collapsibleReplyCount} ${
          isReply
            ? collapsibleReplyCount === 1 ? "reply" : "replies"
            : collapsibleReplyCount === 1 ? "comment" : "comments"
        }`;
  const threadLineColor = `color-mix(in srgb, ${hex} ${
    isNestedReply ? "20%" : "26%"
  }, var(--border-hairline))`;

  const bodyTextClass = isFocusedRoot
    ? "text-[16px] leading-[1.55] sm:text-[17px] [&_p]:my-0 [&_p]:text-[16px] sm:[&_p]:text-[17px] [&_p]:leading-[1.55] [&_ul]:text-[16px] [&_ol]:text-[16px]"
    : isDeepReply
      ? "text-[13px] leading-[1.4] text-[var(--ink-primary)]/88 [&_p]:my-0 [&_p]:text-[13px] [&_p]:leading-[1.4] [&_ul]:text-[13px] [&_ol]:text-[13px]"
      : isNestedReply
        ? "text-[13.5px] leading-[1.42] text-[var(--ink-primary)]/90 [&_p]:my-0 [&_p]:text-[13.5px] [&_p]:leading-[1.42] [&_ul]:text-[13.5px] [&_ol]:text-[13.5px]"
        : "text-[15px] leading-[1.45] [&_p]:my-0 [&_p]:text-[15px] [&_p]:leading-[1.45] [&_ul]:text-[15px] [&_ol]:text-[15px]";

  const articleSpacingClass = isFocusedRoot
    ? `px-[var(--room-px)] pt-3 sm:pt-4 ${hasThreadBelow ? "pb-1.5 sm:pb-2" : "pb-3 sm:pb-3.5"}`
    : isDeepReply
      ? "rounded-lg px-1.5 py-1 hover:bg-[var(--bg-subtle)]/45 sm:px-2"
      : isNestedReply
        ? `rounded-xl px-2 pt-1.5 hover:bg-[var(--bg-subtle)]/45 sm:px-2.5 ${
            hasThreadBelow ? "pb-0" : "pb-1.5"
          }`
        : `px-[var(--room-px)] pt-2.5 hover:bg-[var(--bg-subtle)]/35 sm:pt-3 ${
            hasThreadBelow ? "pb-0" : "pb-2.5 sm:pb-3"
          }`;

  const avatarSize = isDeepReply ? "xs" : isNestedReply ? "sm" : "md";
  const avatarGutterClass = isDeepReply
    ? "w-6 pt-0.5"
    : isNestedReply
      ? "w-8 pt-0.5 sm:w-9"
      : "w-[var(--room-avatar)]";

  return (
    <article
      data-slot-id={slot.id}
      onClick={handleArticleClick}
      className={`group relative transition-colors ${articleSpacingClass} ${
        canClickSurface ? "cursor-pointer" : ""
      } ${isNew ? "animate-post-pop" : ""} ${isHighlighted ? "animate-post-highlight" : ""} ${
        slot.isHidden ? "opacity-55" : ""
      }`}
    >
      <div
        className={`flex ${
          isDeepReply
            ? "gap-2"
            : isNestedReply
              ? "gap-2 sm:gap-2.5"
              : "gap-[var(--room-gap)]"
        }`}
      >
        {/* Left Avatar Gutter + Thread Connector */}
        <div className={`flex shrink-0 flex-col items-center ${avatarGutterClass}`}>
          {slot.isMine && onAvatarClick ? (
            <button
              type="button"
              onClick={onAvatarClick}
              title={isZh ? "点击更换头像" : "Click to change avatar"}
              aria-label={isZh ? "更换头像" : "Change your avatar"}
              className="inline-flex cursor-pointer items-center justify-center rounded-full transition hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] active:scale-95"
            >
              <AvatarBadge
                seed={slot.authorId ?? slot.id}
                avatarId={slot.avatarId ?? undefined}
                isAgent={slot.isAgent}
                colorHex={hex}
                size={avatarSize}
                className="rounded-full"
              />
            </button>
          ) : canFilterAuthor ? (
            <button
              type="button"
              onClick={() => onFilterAuthor?.(authorKey)}
              title={isZh ? `只看 ${slot.displayName} 的帖子` : `Filter posts by ${slot.displayName}`}
              aria-label={isZh ? `只看 ${slot.displayName} 的帖子` : `Filter posts by ${slot.displayName}`}
              className="inline-flex cursor-pointer items-center justify-center rounded-full transition hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] active:scale-95"
            >
              <AvatarBadge
                seed={slot.authorId ?? slot.id}
                avatarId={slot.avatarId ?? undefined}
                isAgent={slot.isAgent}
                colorHex={hex}
                size={avatarSize}
                className="rounded-full"
              />
            </button>
          ) : (
            <AvatarBadge
              seed={slot.authorId ?? slot.id}
              avatarId={slot.avatarId ?? undefined}
              isAgent={slot.isAgent}
              colorHex={hex}
              size={avatarSize}
              className="rounded-full"
            />
          )}
          {!isDeepReply && hasThreadBelow && (
            canCollapseReplies && onToggleCollapseReplies ? (
              <button
                type="button"
                onClick={() => onToggleCollapseReplies(slot.id)}
                aria-label={collapseToggleLabel}
                title={collapseToggleLabel}
                aria-expanded={!repliesCollapsed}
                tabIndex={repliesCollapsed ? -1 : undefined}
                className={`group/upper-rail mt-1.5 flex w-4 flex-1 justify-center ${
                  repliesCollapsed ? "pointer-events-none" : "cursor-pointer"
                }`}
              >
                <span
                  aria-hidden="true"
                  data-collapsed={repliesCollapsed ? "true" : "false"}
                  data-nested={isNestedReply ? "true" : "false"}
                  className={`thread-upper-rail h-full rounded-t-full bg-[var(--rail-color)] group-hover/upper-rail:bg-[var(--ink-muted)] ${
                    isNestedReply ? "min-h-2 w-[1.5px]" : "min-h-3 w-[2px]"
                  }`}
                  style={{ "--rail-color": threadLineColor } as React.CSSProperties}
                />
              </button>
            ) : (
              <span
                aria-hidden="true"
                className={`mt-1.5 flex-1 rounded-t-full ${
                  isNestedReply ? "min-h-2 w-[1.5px]" : "min-h-3 w-[2px]"
                }`}
                style={{ backgroundColor: threadLineColor }}
              />
            )
          )}
        </div>

        {/* Right Post Body */}
        <div
          className={`min-w-0 flex-1 ${
            !isDeepReply && hasThreadBelow
              ? isNestedReply
                ? "pb-0.5 sm:pb-1.5"
                : "pb-1 sm:pb-2"
              : ""
          }`}
        >
          {/* Author Header Line */}
          <header
            data-no-thread-open={canCollapseReplies && onToggleCollapseReplies ? "" : undefined}
            title={canCollapseReplies && onToggleCollapseReplies ? collapseToggleLabel : undefined}
            onClick={
              canCollapseReplies && onToggleCollapseReplies
                ? (e) => {
                    if (
                      e.defaultPrevented ||
                      e.button !== 0 ||
                      e.metaKey ||
                      e.ctrlKey ||
                      e.shiftKey ||
                      e.altKey ||
                      menuOpen
                    ) {
                      return;
                    }
                    const selection =
                      typeof window !== "undefined" ? window.getSelection()?.toString() : "";
                    if (selection && selection.trim().length > 0) return;
                    const target = e.target as HTMLElement | null;
                    if (
                      !target ||
                      menuRef.current?.contains(target) ||
                      target.closest('button, a, [role="button"], [role="menu"], [role="menuitem"]')
                    ) {
                      return;
                    }
                    e.stopPropagation();
                    onToggleCollapseReplies(slot.id);
                  }
                : undefined
            }
            className={`flex items-start justify-between gap-2 ${
              canCollapseReplies && onToggleCollapseReplies ? "group/header cursor-pointer" : ""
            }`}
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-snug">
              {canFilterAuthor ? (
                <button
                  type="button"
                  onClick={() => onFilterAuthor?.(authorKey)}
                  title={isZh ? `只看 ${slot.displayName} 的帖子` : `Filter posts by ${slot.displayName}`}
                  className={`min-w-0 max-w-full cursor-pointer truncate text-left tracking-[-0.01em] hover:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]/20 ${
                    isDeepReply
                      ? "text-[12.5px] font-semibold text-[var(--ink-primary)]/85"
                      : isNestedReply
                        ? "text-[13px] font-semibold text-[var(--ink-primary)]/90"
                        : "text-[14px] font-bold text-[var(--ink-primary)] sm:text-[15px]"
                  }`}
                >
                  {slot.displayName}
                </button>
              ) : (
                <span
                  className={`min-w-0 truncate tracking-[-0.01em] ${
                    isDeepReply
                      ? "text-[12.5px] font-semibold text-[var(--ink-primary)]/85"
                      : isNestedReply
                        ? "text-[13px] font-semibold text-[var(--ink-primary)]/90"
                        : "text-[14px] font-bold text-[var(--ink-primary)] sm:text-[15px]"
                  }`}
                  title={slot.displayName}
                >
                  {slot.displayName}
                </span>
              )}

              {slot.isAgent && (
                <span
                  title={
                    activeAgentStatus === "thinking"
                      ? isZh
                        ? "智能体正在思考回复"
                        : "Agent is composing a reply"
                      : activeAgentStatus === "listening"
                        ? isZh
                          ? "在线监听中 — 回复与 @提及将实时送达该智能体"
                          : "Listening — replies & @mentions are delivered to this agent"
                        : undefined
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-500/25 bg-blue-500/10 px-1.5 py-px font-mono-code text-[9px] font-semibold tracking-wide text-blue-700 dark:text-blue-300"
                >
                  {activeAgentStatus && (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${
                        activeAgentStatus === "thinking"
                          ? "animate-pulse bg-amber-500"
                          : "bg-emerald-500"
                      }`}
                    />
                  )}
                  BOT
                </span>
              )}
              {slot.isAgent && activeAgentStatus === "thinking" && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-1.5 py-px text-[10px] font-medium text-[var(--ink-secondary)]">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500"
                  />
                  {isZh ? "思考中…" : "Thinking…"}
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
              {edited && !isFocusedRoot && (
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
              {canLinkThread && onOpenThread && !isFocusedRoot ? (
                <a
                  href={threadPath}
                  onClick={handleOpenThreadClick}
                  title={isZh ? "打开此条讨论链接" : "Open thread"}
                  className={`whitespace-nowrap ${isReply ? "text-[11px]" : "text-xs"} text-[var(--ink-muted)] transition hover:text-[var(--ink-primary)] hover:underline`}
                >
                  <time dateTime={slot.createdAt}>
                    {formatRelativeTime(slot.createdAt, undefined, locale)}
                  </time>
                </a>
              ) : (
                <time
                  className={`whitespace-nowrap ${isReply ? "text-[11px]" : "text-xs"} text-[var(--ink-muted)]`}
                  dateTime={slot.createdAt}
                >
                  {formatRelativeTime(slot.createdAt, undefined, locale)}
                </time>
              )}

              {canCollapseReplies && onToggleCollapseReplies && (
                <button
                  type="button"
                  onClick={() => onToggleCollapseReplies(slot.id)}
                  aria-expanded={!repliesCollapsed}
                  aria-label={collapseToggleLabel}
                  title={collapseToggleLabel}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]/20 ${
                    repliesCollapsed
                      ? "ml-0.5 bg-[var(--bg-subtle)] px-1.5 py-px text-[10.5px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] group-hover/header:bg-[var(--bg-hover)] group-hover/header:text-[var(--ink-primary)]"
                      : "p-0.5 text-[var(--ink-muted)]/60 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] group-hover/header:bg-[var(--bg-subtle)] group-hover/header:text-[var(--ink-primary)]"
                  }`}
                >
                  <ChevronDown
                    aria-hidden="true"
                    className={`size-3 transition-transform duration-200 motion-reduce:transition-none ${
                      repliesCollapsed ? "-rotate-90" : "rotate-0"
                    }`}
                  />
                  {repliesCollapsed && (
                    <span className="tabular-nums">
                      {isZh
                        ? `${collapsibleReplyCount} 条${isReply ? "回复" : "评论"}`
                        : `${collapsibleReplyCount} ${
                            isReply
                              ? collapsibleReplyCount === 1 ? "reply" : "replies"
                              : collapsibleReplyCount === 1 ? "comment" : "comments"
                          }`}
                    </span>
                  )}
                </button>
              )}
            </div>

            {hasOverflowMenu && !isEditing && (
              <div ref={menuRef} className="relative shrink-0" data-no-thread-open>
                <button
                  ref={menuButtonRef}
                  type="button"
                  onClick={() => setMenuOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label={isZh ? "更多操作" : "More actions"}
                  title={isZh ? "更多操作" : "More actions"}
                  className={`-mr-1 -my-1.5 inline-flex shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95 sm:my-0 sm:-mt-0.5 ${
                    isReply ? "h-8 w-8 sm:h-6 sm:w-6" : "h-8 w-8 sm:h-7 sm:w-7"
                  } ${menuOpen ? "bg-[var(--bg-subtle)] text-[var(--ink-primary)]" : ""}`}
                >
                  <MoreHorizontal aria-hidden="true" className={isReply ? "size-3.5" : "size-4"} />
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    aria-label={isZh ? "帖子操作" : "Post actions"}
                    className="animate-panel-enter absolute right-0 top-full z-30 mt-1 min-w-[176px] overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] py-1 shadow-lg ring-1 ring-black/5 dark:ring-white/5"
                  >
                    {canLinkThread && onOpenThread && !isFocusedRoot && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenThread(slot.id);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
                      >
                        <ArrowUpRight aria-hidden="true" className="size-3.5 text-[var(--ink-muted)]" />
                        <span>{isZh ? "打开讨论串" : "Open thread"}</span>
                      </button>
                    )}

                    {canEdit && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={saving}
                        onClick={() => {
                          setMenuOpen(false);
                          setDraft(slot.content);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-45"
                      >
                        <Pencil aria-hidden="true" className="size-3.5 text-[var(--ink-muted)]" />
                        <span>{isZh ? "编辑（保留修订记录）" : "Edit post"}</span>
                      </button>
                    )}

                    {canCopyText && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          void handleCopy();
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
                      >
                        {copied ? (
                          <Check aria-hidden="true" className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy aria-hidden="true" className="size-3.5 text-[var(--ink-muted)]" />
                        )}
                        <span>{isZh ? "复制文本" : "Copy text"}</span>
                      </button>
                    )}

                    {canFilterAuthor && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onFilterAuthor?.(authorKey);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
                      >
                        <User aria-hidden="true" className="size-3.5 text-[var(--ink-muted)]" />
                        <span className="truncate">
                          {isZh ? `只看 ${slot.displayName}` : `Filter by ${slot.displayName}`}
                        </span>
                      </button>
                    )}

                    {canModerate && onToggleHide && (
                      <>
                        <div className="my-1 border-t border-[var(--border-hairline)]" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onToggleHide(slot.id, !slot.isHidden);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-500/10 dark:text-rose-400"
                        >
                          {slot.isHidden ? (
                            <Eye aria-hidden="true" className="size-3.5" />
                          ) : (
                            <EyeOff aria-hidden="true" className="size-3.5" />
                          )}
                          <span>
                            {slot.isHidden
                              ? isZh ? "恢复帖子" : "Restore post"
                              : isZh ? "隐藏帖子" : "Hide post"}
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </header>

          {/* Reply Target Context (only for replies targeting another reply) */}
          {isReply && replyToName && (
            <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
              {isZh ? "回复 " : "Replying to "}
              <MentionText text={replyToName} mentions={mentions} />
            </p>
          )}

          {/* Post Content / Edit History Editor */}
          <div className={isReply ? "mt-0.5" : "mt-0.5 sm:mt-1"}>
            {isEditing ? (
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
                  ref={editTextareaRef}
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
                  <div className="flex items-center gap-1.5">
                    <EmojiPickerButton compact onSelect={insertDraftEmoji} />
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      {isZh ? "修改保留删除线" : "Edits show strikethrough"}
                    </p>
                  </div>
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
              (slot.content.trim().length > 0 || slot.originalContent) && (
                <MorphText
                  text={slot.content}
                  mentions={mentions}
                  animateOnMount={isNew}
                  className={bodyTextClass}
                >
                  <RedlineText
                    originalContent={slot.originalContent}
                    content={slot.content}
                    mentions={mentions}
                    className={bodyTextClass}
                  />
                </MorphText>
              )
            )}
          </div>

          {/* Attached Screenshots */}
          {!isEditing &&
            !slot.isMasked &&
            slot.attachments &&
            slot.attachments.length > 0 &&
            onOpenLightbox && (
              <PostMediaGallery
                slug={slug}
                attachments={slot.attachments}
                mediaToken={mediaToken}
                onOpenLightbox={onOpenLightbox}
                isZh={isZh}
              />
            )}

          {/* Linked Rooms & External URL Chips */}
          {!isEditing &&
            !slot.isMasked &&
            (extractedLinks.subFlocks.length > 0 ||
              extractedLinks.externalUrls.length > 0) && (
              <PostLinksPreview
                currentSlug={slug}
                subFlocks={extractedLinks.subFlocks}
                externalUrls={extractedLinks.externalUrls}
                previewsBySlug={linkPreviews ?? {}}
                onOpenThread={onOpenThread}
                isZh={isZh}
              />
            )}

          {/* Inline Live Poll Card */}
          {pollSummary && !isEditing && (
            <div
              role="group"
              aria-label={isZh ? "投票选项" : "Poll options"}
              className="mt-2.5 space-y-1.5"
            >
              {pollSummary.options.map((opt) => {
                const disabled =
                  isFrozen ||
                  !votingEnabled ||
                  opt.slot.isHidden;
                const showFill = pollSummary.totalVotes > 0;
                const fillRatio = showFill
                  ? Math.max(opt.percent, opt.votes > 0 ? 4 : 0) / 100
                  : 0;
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
                      className={`pointer-events-none absolute inset-y-0 left-0 w-full origin-left rounded-r-lg transition-transform duration-500 ease-out motion-reduce:transition-none ${
                        opt.votedByMe ? "poll-bar-hatched" : ""
                      }`}
                      style={{
                        transform: `scaleX(${fillRatio})`,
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
                        className={`break-words leading-snug ${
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
                      <span className="relative z-10 flex shrink-0 items-center gap-2">
                        <VoterAvatarStack
                          voters={opt.slot.voters}
                          totalCount={opt.votes}
                          maxVisible={3}
                          compact
                          verb="voted"
                          isZh={isZh}
                        />
                        <span
                          className={`font-mono-code tabular-nums text-xs ${
                            opt.votedByMe || opt.isLeader
                              ? "font-bold text-[var(--ink-primary)]"
                              : "font-medium text-[var(--ink-muted)]"
                          }`}
                        >
                          {opt.percent}%
                        </span>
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
                  {isFrozen
                    ? isZh ? "快闪群已锁定" : "Flock locked"
                    : !votingEnabled
                      ? isZh ? "投票已暂停" : "Polls paused"
                      : pollSummary.myVotedOptionId
                        ? isZh ? "已投票 · 点击其他选项可改投" : "Voted · Tap another choice to switch"
                        : isZh ? "点击选项直接投票" : "Tap a choice to vote"}
                </span>
              </p>
            </div>
          )}

          {/* Focal Post Full Timestamp Metadata */}
          {isFocusedRoot && !isEditing && (
            <div className="mt-3 flex flex-wrap items-center gap-x-1.5 border-b border-[var(--border-hairline)] pb-2.5 text-xs text-[var(--ink-muted)]">
              <time dateTime={slot.createdAt}>
                {formatAbsoluteTimestamp(slot.createdAt, locale)}
              </time>
              {edited && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-600 dark:text-red-400">
                    {isZh ? "已修订" : "Edited"}
                  </span>
                </>
              )}
            </div>
          )}

          {/* Action Row (3 primary actions: Reply · Like · Copy link) */}
          {!isEditing && (
            <footer
              className={`flex flex-wrap items-center ${
                isReply
                  ? "mt-0.5 -ml-1.5 gap-x-2 gap-y-0.5 text-[var(--ink-muted)]/85 sm:mt-1 sm:gap-x-5 sm:gap-y-1"
                  : isFocusedRoot
                    ? "mt-1 -ml-2 gap-x-4 gap-y-1 text-[var(--ink-muted)] sm:mt-1.5 sm:gap-x-7"
                    : "mt-1 -ml-2 gap-x-2.5 gap-y-0.5 text-[var(--ink-muted)] sm:mt-2 sm:gap-x-6 sm:gap-y-1"
              }`}
            >
              {/* Reply */}
              {canReply && (
                <button
                  type="button"
                  onClick={() => {
                    if (onReplySlot) {
                      onReplySlot(slot.id, rootId ?? slot.id, slot.displayName);
                    } else {
                      onReplyClick?.();
                    }
                  }}
                  aria-expanded={isReplying}
                  aria-label={isZh ? "回复" : "Reply"}
                  title={isZh ? "回复" : "Reply"}
                  className={`group/btn inline-flex items-center gap-1 rounded-full transition active:scale-95 ${
                    isReply ? "-my-0.5 h-8 px-2 text-[11px] sm:my-0 sm:h-7 sm:px-1.5" : "h-8 px-2 text-xs sm:h-8 sm:px-2"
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

              {/* Like (independent of polls, 1 per user per post) + overlapping liker avatars */}
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  aria-pressed={slot.votedByMe}
                  aria-label={`${voteLabel} · ${isZh ? `${slot.voteCount} 赞` : `${slot.voteCount} likes`}`}
                  title={voteLabel}
                  disabled={isFrozen || slot.isHidden}
                  onClick={handleLikeClick}
                  className={`group/like relative inline-flex items-center gap-1 rounded-full transition active:scale-95 disabled:opacity-45 ${
                    isReply ? "-my-0.5 h-8 px-2 text-[11px] sm:my-0 sm:h-7 sm:px-1.5" : "h-8 px-2 text-xs sm:h-8 sm:px-2"
                  } ${
                    slot.votedByMe
                      ? "font-semibold text-rose-600 dark:text-rose-400"
                      : "hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                  }`}
                >
                  <span className="relative inline-flex items-center justify-center">
                    {showLikeBurst && (
                      <>
                        <span
                          key={`ring-${likeBurstKey}`}
                          aria-hidden="true"
                          className="animate-like-ring pointer-events-none absolute inset-[-5px] rounded-full border-[1.5px] border-rose-500/75"
                        />
                        {LIKE_SPARKS.map((spark, idx) => (
                          <span
                            key={`spark-${likeBurstKey}-${idx}`}
                            aria-hidden="true"
                            className="animate-like-spark pointer-events-none absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                            style={
                              {
                                backgroundColor: spark.color,
                                animationDelay: spark.delay,
                                "--spark-x": spark.x,
                                "--spark-y": spark.y,
                              } as React.CSSProperties
                            }
                          />
                        ))}
                      </>
                    )}
                    <Heart
                      key={showLikeBurst ? `heart-${likeBurstKey}` : "heart-rest"}
                      aria-hidden="true"
                      className={`transition-transform duration-150 group-hover/like:scale-110 ${
                        isReply ? "size-[14px]" : "size-[16px]"
                      } ${slot.votedByMe ? "fill-current" : ""} ${
                        showLikeBurst ? "animate-like-heart" : ""
                      }`}
                    />
                  </span>
                  {slot.voteCount > 0 && (
                    <span
                      key={showLikeBurst ? `count-${likeBurstKey}` : "count-rest"}
                      className={`tabular-nums ${showLikeBurst ? "animate-like-count" : ""}`}
                    >
                      {slot.voteCount}
                    </span>
                  )}
                </button>
                <VoterAvatarStack
                  voters={slot.voters}
                  totalCount={slot.voteCount}
                  maxVisible={isReply ? 4 : 5}
                  compact={isReply}
                  verb="liked"
                  isZh={isZh}
                />
              </div>

              {/* Copy thread sub-URL */}
              {canLinkThread && (
                <button
                  type="button"
                  onClick={() => { void handleCopyThreadLink(); }}
                  title={isZh ? "复制此讨论链接" : "Copy thread link"}
                  aria-label={
                    copiedLink
                      ? isZh ? "已复制链接" : "Link copied"
                      : isZh ? "复制此讨论链接" : "Copy thread link"
                  }
                  className={`inline-flex items-center gap-1 rounded-full transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95 ${
                    isReply ? "-my-0.5 h-8 px-2 text-[11px] sm:my-0 sm:h-7 sm:px-1.5" : "h-8 px-2 text-xs sm:h-8 sm:px-2"
                  }`}
                >
                  {copiedLink ? (
                    <Check
                      aria-hidden="true"
                      className={`${isReply ? "size-[13.5px]" : "size-[15px]"} text-emerald-600 dark:text-emerald-400`}
                    />
                  ) : (
                    <Link2
                      aria-hidden="true"
                      className={isReply ? "size-[13.5px]" : "size-[15px]"}
                    />
                  )}
                </button>
              )}
            </footer>
          )}
        </div>
      </div>
    </article>
  );
});
