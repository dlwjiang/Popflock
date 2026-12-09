"use client";

import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import {
  ArrowLeft,
  AudioLines,
  CornerDownRight,
  ExternalLink,
  Heart,
  KeyRound,
  MessageCircle,
  Moon,
  Plus,
  Send,
  Share2,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AvatarBadge } from "./AvatarBadge";
import { BrandMark } from "./BrandMark";
import { PostMediaGallery } from "./PostMediaGallery";
import { RedlineText } from "./RedlineText";
import { getAuthorColor } from "@/lib/colors";
import {
  buildFlockPulseItems,
  diffFlockActivity,
  rankFlockThreads,
  type FlockPulseItem,
  type FlockThreadInput,
  type FlockThreadMetrics,
  type RankedFlockThread,
} from "@/lib/flock-mode";
import { formatRelativeTime } from "@/lib/formatters";
import { formatSlugShort, isTwelveWordSlug } from "@/lib/words";
import {
  playFlockCommentSound,
  playFlockHeroSound,
  playFlockLikeSound,
  playFlockPollSound,
  playFlockPostSound,
  playFlockReviveSound,
  playFlockWhooshSound,
} from "@/lib/join-sound";
import type { MentionTarget } from "@/lib/mentions";
import { decodePollOption, isPollOptionContent } from "@/lib/polls";
import { buildFocusedThread, buildThreadPath, type FocusedThread } from "@/lib/threads";
import type { TypingPeer } from "@/lib/typing";
import {
  MAX_POST_LENGTH,
  type PublicCacheView,
  type PublicSlotView,
} from "@/lib/types";

interface HeartParticle {
  id: string;
  size: number;
  swayPx: number;
  rotDeg: number;
  delaySec: number;
  durSec: number;
  leftPx: number;
  color: string;
  expiresAt: number;
}

interface CommentRipple {
  id: string;
  createdAt: number;
  expiresAt: number;
}

export interface FlockModeViewProps {
  view: PublicCacheView;
  threads: readonly FlockThreadInput[];
  publishedPosts: readonly PublicSlotView[];
  typingPeersByRootId: ReadonlyMap<string, TypingPeer[]>;
  mentionTargets: readonly MentionTarget[];
  clockMs: number;
  isZh: boolean;
  theme: "light" | "dark";
  joinSoundEnabled: boolean;
  /** True when rendered inside the interactive /flockDemo sandbox. */
  isDemoMode?: boolean;
  onToggleTheme: () => void;
  onToggleJoinSound: () => void;
  onExitFlockMode: () => void;
  onOpenCompose: () => void;
  onOpenShare: () => void;
  onVote: (targetSlotId: string) => void;
  onReplyToSlot: (parentId: string, content: string) => Promise<boolean>;
  onOpenFullThread: (postId: string) => void;
  onOpenLightbox: (items: { url: string; alt: string }[], startIndex: number) => void;
}

const HEART_PALETTE = ["#e11d48", "#f43f5e", "#fb7185", "#c7324f", "#e05a47"];

const MAX_STAGE_THREADS = 16;
const INITIAL_EMBER_VISIBLE = 24;
const EMBER_PAGE_STEP = 36;
const INITIAL_DRAWER_REPLIES = 60;
const DRAWER_REPLIES_PAGE_STEP = 60;
const REORDER_CADENCE_MS = 3500;
const MAX_HEARTS_PER_THREAD = 6;
const MAX_RIPPLES_PER_THREAD = 1;
const MAX_ACTIVE_RIPPLE_THREADS = 4;
const EFFECT_SWEEP_INTERVAL_MS = 250;

const EMPTY_HEARTS: readonly HeartParticle[] = [];
const EMPTY_RIPPLES: readonly CommentRipple[] = [];
const EMPTY_TYPERS: readonly TypingPeer[] = [];

function createHeartParticles(count: number, accentHex?: string): HeartParticle[] {
  const num = Math.max(2, Math.min(5, count + 1));
  const now = Date.now();
  const expiresAt = now + 1750;
  const out: HeartParticle[] = [];
  for (let i = 0; i < num; i++) {
    const seed = Math.random();
    const sway = (i % 2 === 0 ? 1 : -1) * (8 + Math.round(seed * 16));
    const rot = (i % 2 === 0 ? 1 : -1) * (6 + Math.round(Math.random() * 14));
    const paletteChoice =
      i === 0 && accentHex
        ? accentHex
        : HEART_PALETTE[Math.floor(Math.random() * HEART_PALETTE.length)];
    out.push({
      id: `h_${now}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      size: 11 + Math.round(Math.random() * 7),
      swayPx: sway,
      rotDeg: rot,
      delaySec: Number((i * 0.065 + Math.random() * 0.04).toFixed(3)),
      durSec: Number((1.15 + Math.random() * 0.38).toFixed(2)),
      leftPx: Math.round((Math.random() - 0.5) * 26),
      color: paletteChoice,
      expiresAt,
    });
  }
  return out;
}

function getPulseVerb(kind: FlockPulseItem["kind"], isZh: boolean): string {
  switch (kind) {
    case "revived":
      return isZh ? "顶起了" : "bumped";
    case "reply":
      return isZh ? "评论了" : "replied";
    case "like":
      return isZh ? "点赞了" : "liked";
    case "poll":
      return isZh ? "投票了" : "voted";
    case "edit":
      return isZh ? "修订了" : "edited";
    case "post":
    default:
      return isZh ? "发布了" : "posted";
  }
}

interface FlockStageCardProps {
  item: RankedFlockThread<FlockThreadInput>;
  idx: number;
  stageCount: number;
  viewSlug: string;
  mediaToken?: string;
  votingEnabled: boolean;
  isFrozen: boolean;
  mentionTargets: readonly MentionTarget[];
  tickNowMs: number;
  isZh: boolean;
  heartParticles: readonly HeartParticle[];
  commentRipples: readonly CommentRipple[];
  isLikePulsing: boolean;
  isCommentPulsing: boolean;
  threadTypers: readonly TypingPeer[];
  onRegisterCard: (id: string, el: HTMLElement | null) => void;
  onSelectThread: (id: string) => void;
  onVote: (targetSlotId: string) => void;
  onOpenLightbox: (items: { url: string; alt: string }[], startIndex: number) => void;
}

const FlockStageCard = memo(function FlockStageCard({
  item,
  idx,
  stageCount,
  viewSlug,
  mediaToken,
  votingEnabled,
  isFrozen,
  mentionTargets,
  tickNowMs,
  isZh,
  heartParticles,
  commentRipples,
  isLikePulsing,
  isCommentPulsing,
  threadTypers,
  onRegisterCard,
  onSelectThread,
  onVote,
  onOpenLightbox,
}: FlockStageCardProps) {
  const { thread, metrics } = item;
  const root = thread.root;
  const authorColor = getAuthorColor(root.colorId);
  const isHero = idx === 0 && (metrics.energy >= 2.1 || stageCount <= 2);
  const isStandard = !isHero && idx <= 4;
  const spanClass = isHero
    ? "col-span-12 p-5 sm:p-6"
    : isStandard
      ? "col-span-12 md:col-span-6 p-4"
      : "col-span-12 md:col-span-6 xl:col-span-4 p-3.5";

  const showInlineReplies =
    (isHero || (isStandard && idx <= 2)) && thread.replies.length > 0;
  const inlineReplies = showInlineReplies
    ? thread.replies.slice(isHero ? -3 : -2)
    : [];

  const totalPollVotes = thread.pollOptions.reduce(
    (sum, opt) => sum + opt.voteCount,
    0
  );

  const setCardRef = useCallback(
    (el: HTMLElement | null) => {
      onRegisterCard(root.id, el);
    },
    [onRegisterCard, root.id]
  );

  return (
    <article
      ref={setCardRef}
      onClick={() => onSelectThread(root.id)}
      className={`group relative flex cursor-pointer flex-col rounded-2xl border transition-[border-color,box-shadow,background-color,opacity] duration-200 ${spanClass} ${
        isHero
          ? "border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[0_10px_28px_-12px_rgba(24,24,27,0.12)] dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]"
          : !isStandard
            ? "border-[var(--border-hairline)] bg-[var(--bg-card)]/85 opacity-92 hover:border-[var(--border-strong)] hover:bg-[var(--bg-card)] hover:opacity-100"
            : "border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[0_1px_2px_rgba(24,24,27,0.03)] hover:border-[var(--border-strong)] hover:shadow-[0_8px_22px_-10px_rgba(24,24,27,0.1)]"
      } ${isLikePulsing ? "flock-card-like-pulse" : ""} ${
        isCommentPulsing ? "flock-card-comment-pulse" : ""
      }`}
    >
      {/* COLORLESS DUAL-LAYER WATER RIPPLE OVERLAY (ORIGIN: BOTTOM-RIGHT) */}
      {commentRipples.length > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
        >
          {commentRipples.map((ripple) => (
            <React.Fragment key={ripple.id}>
              {(
                [
                  { delay: 0, peakOpacity: 0.9 },
                  { delay: 0.22, peakOpacity: 0.56 },
                ] as const
              ).map(({ delay, peakOpacity }) => (
                <span
                  key={delay}
                  className="flock-sound-wave-ring absolute left-[96%] top-[94%] aspect-square w-[220%] rounded-full"
                  style={
                    {
                      "--ring-delay": `${delay}s`,
                      "--ring-peak-opacity": peakOpacity,
                    } as React.CSSProperties
                  }
                />
              ))}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Card Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <AvatarBadge
            seed={root.authorId ?? root.id}
            avatarId={root.avatarId ?? undefined}
            isAgent={root.isAgent}
            colorHex={authorColor.hex}
            size={isHero ? "sm" : "xs"}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: authorColor.hex }}
              />
              <span className="truncate text-[13px] font-bold text-[var(--ink-primary)]">
                {root.displayName}
              </span>
              {root.isAgent && (
                <span className="font-mono-code rounded bg-[var(--bg-subtle)] px-1 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                  BOT
                </span>
              )}
            </div>
            <p className="font-mono-code text-[11px] tabular-nums text-[var(--ink-muted)]">
              {formatRelativeTime(root.createdAt, tickNowMs)}
              {metrics.idleAgeMin < metrics.postAgeMin - 4 && (
                <span>
                  {" "}
                  · {isZh ? "活跃于" : "active"}{" "}
                  {formatRelativeTime(
                    new Date(metrics.lastActivityMs).toISOString(),
                    tickNowMs
                  )}
                </span>
              )}
            </p>
          </div>
        </div>

        {commentRipples.length > 0 && (
          <span
            aria-hidden="true"
            className="inline-flex h-5 shrink-0 items-end gap-[2px] rounded-full bg-[var(--bg-subtle)] px-2 py-1"
            title={isZh ? "有新评论" : "New reply"}
          >
            {[0, 0.12, 0.24, 0.08].map((delay, barIdx) => (
              <span
                key={barIdx}
                className="flock-sound-eq-bar w-[2px] rounded-full bg-[var(--ink-muted)]/75"
                style={
                  {
                    height: `${barIdx % 2 === 0 ? 10 : 7}px`,
                    "--bar-delay": `${delay}s`,
                  } as React.CSSProperties
                }
              />
            ))}
          </span>
        )}
      </div>

      {/* Post Body */}
      <div
        className={`mt-2.5 text-[var(--ink-primary)] ${
          isHero
            ? "text-[16px] leading-relaxed"
            : isStandard
              ? "text-[14px] leading-relaxed"
              : "line-clamp-3 text-[13px] leading-snug text-[var(--ink-secondary)]"
        }`}
      >
        <RedlineText
          originalContent={root.originalContent}
          content={root.content}
          mentions={mentionTargets}
          className={isHero ? "!text-[16px]" : !isStandard ? "!text-[13px]" : ""}
        />
      </div>

      {/* Optional Media */}
      {root.attachments && root.attachments.length > 0 && (isHero || isStandard) && (
        <PostMediaGallery
          slug={viewSlug}
          attachments={root.attachments}
          mediaToken={mediaToken}
          onOpenLightbox={onOpenLightbox}
          isZh={isZh}
        />
      )}

      {/* Optional Inline Poll */}
      {thread.pollOptions.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {thread.pollOptions.map((opt) => {
            const label = decodePollOption(opt.content) || opt.content;
            const pct =
              totalPollVotes > 0
                ? Math.round((opt.voteCount / totalPollVotes) * 100)
                : 0;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={!votingEnabled || isFrozen}
                onClick={(e) => {
                  e.stopPropagation();
                  onVote(opt.id);
                }}
                className="relative flex w-full items-center justify-between overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75 px-3 py-1.5 text-left text-xs transition hover:border-[var(--border-strong)] disabled:cursor-default"
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-300 ${
                    opt.votedByMe
                      ? "poll-bar-hatched"
                      : "bg-[var(--ink-primary)]/[0.06]"
                  }`}
                  style={{ width: `${pct}%` }}
                />
                <span className="relative z-10 truncate pr-2 font-medium text-[var(--ink-primary)]">
                  {opt.votedByMe ? "✓ " : ""}
                  {label}
                </span>
                <span className="font-mono-code relative z-10 shrink-0 text-[11px] font-semibold tabular-nums text-[var(--ink-secondary)]">
                  {pct}%
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Inline Live Replies Preview for Hero / Top Active cards */}
      {inlineReplies.length > 0 && (
        <div className="mt-3 space-y-2 border-t border-[var(--border-hairline)] pt-2.5">
          {inlineReplies.map((reply) => {
            const replyColor = getAuthorColor(reply.colorId);
            return (
              <div
                key={reply.id}
                className="flex items-start gap-2 text-xs leading-snug text-[var(--ink-secondary)]"
              >
                <AvatarBadge
                  seed={reply.authorId ?? reply.id}
                  avatarId={reply.avatarId ?? undefined}
                  isAgent={reply.isAgent}
                  colorHex={replyColor.hex}
                  size="2xs"
                  className="mt-0.5"
                />
                <p className="min-w-0 flex-1 line-clamp-2">
                  <strong className="mr-1.5 font-semibold text-[var(--ink-primary)]">
                    {reply.displayName}
                  </strong>
                  {reply.content}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Live Typing / Agent Thinking Strip */}
      {(threadTypers.length > 0 || root.agentStatus === "thinking") && (
        <div className="mt-2.5 inline-flex items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)]">
          <span className="inline-flex gap-0.5" aria-hidden="true">
            <span className="typing-dot h-1 w-1 rounded-full bg-[var(--room-accent)]" />
            <span className="typing-dot typing-dot-2 h-1 w-1 rounded-full bg-[var(--room-accent)]" />
            <span className="typing-dot typing-dot-3 h-1 w-1 rounded-full bg-[var(--room-accent)]" />
          </span>
          <span className="truncate">
            {threadTypers.length > 0
              ? isZh
                ? `${threadTypers.map((p) => p.displayName).join("、")} 正在回复…`
                : `${threadTypers.map((p) => p.displayName).join(", ")} replying…`
              : isZh
                ? `${root.displayName} 正在思考…`
                : `${root.displayName} is thinking…`}
          </span>
        </div>
      )}

      {/* Footer: Like (with bubbling hearts anchor!) + Reply + Flocking Avatar Stack */}
      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
        <div className="flex items-center gap-1">
          {/* Like Button + Bubbling Hearts Emitter */}
          <div className="relative">
            {heartParticles.length > 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-5 left-4 z-30 h-0 w-0 overflow-visible"
              >
                {heartParticles.map((p) => (
                  <span
                    key={p.id}
                    className="flock-heart-bubble absolute block"
                    style={
                      {
                        left: `${p.leftPx}px`,
                        color: p.color,
                        "--heart-sway": `${p.swayPx}px`,
                        "--heart-rot": `${p.rotDeg}deg`,
                        "--heart-delay": `${p.delaySec}s`,
                        "--heart-dur": `${p.durSec}s`,
                      } as React.CSSProperties
                    }
                  >
                    <Heart
                      fill="currentColor"
                      strokeWidth={0}
                      style={{ width: `${p.size}px`, height: `${p.size}px` }}
                    />
                  </span>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={isFrozen}
              onClick={(e) => {
                e.stopPropagation();
                onVote(root.id);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition active:scale-90 disabled:opacity-50 ${
                root.votedByMe
                  ? "bg-rose-500/12 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400"
                  : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-rose-600 dark:hover:text-rose-400"
              }`}
              title={isZh ? "点赞" : "Like"}
            >
              <Heart
                aria-hidden="true"
                className={`size-3.5 ${root.votedByMe ? "fill-current" : ""}`}
              />
              <span className="font-mono-code tabular-nums">
                {root.voteCount}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectThread(root.id);
            }}
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95"
            title={isZh ? "查看并评论" : "Open & reply"}
          >
            <MessageCircle aria-hidden="true" className="size-3.5" />
            <span className="font-mono-code tabular-nums">
              {metrics.replyCount}
            </span>
          </button>
        </div>

        {/* Active Flocking Avatars Cluster */}
        {metrics.recentParticipants.length > 0 && (
          <div
            className="flex items-center"
            title={
              isZh
                ? `${metrics.uniqueAuthorsCount} 位成员参与了这条动态`
                : `${metrics.uniqueAuthorsCount} ${metrics.uniqueAuthorsCount === 1 ? "member" : "members"} in this thread`
            }
          >
            <div className="flex -space-x-1.5">
              {metrics.recentParticipants.slice(0, 4).map((p) => (
                <AvatarBadge
                  key={p.authorId}
                  seed={p.authorId}
                  avatarId={p.avatarId ?? undefined}
                  isAgent={p.isAgent}
                  colorHex={getAuthorColor(p.colorId).hex}
                  size="2xs"
                  className="ring-2 ring-[var(--bg-card)]"
                />
              ))}
            </div>
            {metrics.uniqueAuthorsCount > 4 && (
              <span className="font-mono-code ml-1.5 text-[10.5px] font-semibold tabular-nums text-[var(--ink-muted)]">
                +{metrics.uniqueAuthorsCount - 4}
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  );
});

interface FlockEmberRowProps {
  item: RankedFlockThread<FlockThreadInput>;
  tickNowMs: number;
  isFrozen: boolean;
  isZh: boolean;
  onSelectThread: (id: string) => void;
  onVote: (targetSlotId: string) => void;
}

const FlockEmberRow = memo(function FlockEmberRow({
  item,
  tickNowMs,
  isFrozen,
  isZh,
  onSelectThread,
  onVote,
}: FlockEmberRowProps) {
  const { thread, metrics } = item;
  const root = thread.root;
  const authorColor = getAuthorColor(root.colorId);

  return (
    <div
      onClick={() => onSelectThread(root.id)}
      className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/70 px-3 py-2.5 transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-card)]"
    >
      <AvatarBadge
        seed={root.authorId ?? root.id}
        avatarId={root.avatarId ?? undefined}
        isAgent={root.isAgent}
        colorHex={authorColor.hex}
        size="xs"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-[var(--ink-secondary)]">
          {root.content}
        </p>
        <p className="font-mono-code mt-0.5 text-[10.5px] tabular-nums text-[var(--ink-muted)]">
          {root.displayName} · {formatRelativeTime(root.createdAt, tickNowMs)}
          {metrics.replyCount > 0 ? ` · 💬 ${metrics.replyCount}` : ""}
        </p>
      </div>
      {!isFrozen && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onVote(root.id);
          }}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
            root.votedByMe
              ? "border-rose-500/30 bg-rose-500/12 text-rose-600 dark:text-rose-400"
              : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-rose-500/35 hover:text-rose-600 dark:hover:text-rose-400"
          }`}
          title={isZh ? "点赞" : "Like"}
        >
          <Heart
            aria-hidden="true"
            className={`size-3 ${root.votedByMe ? "fill-current" : ""}`}
          />
          <span className="font-mono-code tabular-nums">{root.voteCount}</span>
        </button>
      )}
    </div>
  );
});

interface FlockPulseRowProps {
  item: FlockPulseItem;
  tickNowMs: number;
  isZh: boolean;
  onSelectThread: (id: string) => void;
}

const FlockPulseRow = memo(function FlockPulseRow({
  item,
  tickNowMs,
  isZh,
  onSelectThread,
}: FlockPulseRowProps) {
  const color = getAuthorColor(item.colorId);
  const actorCount = item.actorCount ?? 1;
  const extraActors = actorCount > 1 ? actorCount - 1 : 0;

  return (
    <button
      type="button"
      onClick={() => onSelectThread(item.threadRootId)}
      className="flock-pulse-entry flex w-full items-start gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-2.5 text-left transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/50"
    >
      <AvatarBadge
        seed={item.authorId}
        avatarId={item.avatarId ?? undefined}
        isAgent={item.isAgent}
        colorHex={color.hex}
        size="xs"
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate text-[var(--ink-secondary)]">
            <strong className="font-semibold text-[var(--ink-primary)]">
              {item.displayName}
            </strong>
            {extraActors > 0 && (
              <span className="font-mono-code text-[11px] text-[var(--ink-muted)]">
                {isZh ? ` 等 ${actorCount} 人` : ` + ${extraActors}`}
              </span>
            )}{" "}
            <span
              className={
                item.kind === "revived"
                  ? "font-semibold text-emerald-700 dark:text-emerald-400"
                  : item.kind === "like"
                    ? "text-rose-600 dark:text-rose-400"
                    : ""
              }
            >
              {getPulseVerb(item.kind, isZh)}
            </span>
          </span>
          <span className="font-mono-code shrink-0 text-[10.5px] tabular-nums text-[var(--ink-muted)]">
            {formatRelativeTime(new Date(item.timestampMs).toISOString(), tickNowMs)}
          </span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-[var(--ink-muted)]">
          {item.snippet}
        </p>
      </div>
    </button>
  );
});

interface FlockThreadDrawerProps {
  thread: FocusedThread;
  metrics: FlockThreadMetrics | null;
  viewSlug: string;
  mediaToken?: string;
  isFrozen: boolean;
  mentionTargets: readonly MentionTarget[];
  tickNowMs: number;
  isZh: boolean;
  isDemoMode?: boolean;
  onClose: () => void;
  onExitFlockMode: () => void;
  onOpenFullThread: (postId: string) => void;
  onVote: (targetSlotId: string) => void;
  onReplyToSlot: (parentId: string, content: string) => Promise<boolean>;
  onOpenLightbox: (items: { url: string; alt: string }[], startIndex: number) => void;
}

const FlockThreadDrawer = memo(function FlockThreadDrawer({
  thread,
  metrics,
  viewSlug,
  mediaToken,
  isFrozen,
  mentionTargets,
  tickNowMs,
  isZh,
  isDemoMode,
  onClose,
  onExitFlockMode,
  onOpenFullThread,
  onVote,
  onReplyToSlot,
  onOpenLightbox,
}: FlockThreadDrawerProps) {
  const [replyDraft, setReplyDraft] = useState("");
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [visibleRepliesCount, setVisibleRepliesCount] = useState(INITIAL_DRAWER_REPLIES);

  useEffect(() => {
    setVisibleRepliesCount(INITIAL_DRAWER_REPLIES);
  }, [thread.root.id]);

  const hiddenEarlierReplies = Math.max(0, thread.replies.length - visibleRepliesCount);
  const windowedReplies =
    hiddenEarlierReplies > 0
      ? thread.replies.slice(thread.replies.length - visibleRepliesCount)
      : thread.replies;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (replySubmitting) return;
    const trimmed = replyDraft.trim();
    if (!trimmed) return;
    setReplySubmitting(true);
    try {
      const ok = await onReplyToSlot(thread.root.id, trimmed);
      if (ok) {
        setReplyDraft("");
      }
    } finally {
      setReplySubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-black/30 backdrop-blur-[2px] transition-opacity"
      />
      <aside
        role="dialog"
        aria-label={isZh ? "帖子详情" : "Focused thread"}
        className="relative z-10 flex h-full w-full max-w-[480px] flex-col border-l border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-xs font-semibold text-[var(--ink-primary)]">
              {isZh ? "帖子" : "Thread"}
            </span>
            {metrics && metrics.uniqueAuthorsCount > 0 && (
              <span className="font-mono-code text-[11px] tabular-nums text-[var(--ink-muted)]">
                ·{" "}
                {isZh
                  ? `${metrics.uniqueAuthorsCount} 位成员`
                  : `${metrics.uniqueAuthorsCount} ${metrics.uniqueAuthorsCount === 1 ? "member" : "members"}`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {!isDemoMode && (
              <a
                href={buildThreadPath(viewSlug, thread.root.id)}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                    return;
                  }
                  e.preventDefault();
                  const id = thread.root.id;
                  onClose();
                  onExitFlockMode();
                  onOpenFullThread(id);
                }}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-hairline)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                title={isZh ? "在完整时间线中打开" : "Open in full thread view"}
              >
                <ExternalLink aria-hidden="true" className="size-3" />
                <span>{isZh ? "完整页" : "Full view"}</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={isZh ? "关闭" : "Close"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Root post */}
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <AvatarBadge
                seed={thread.root.authorId ?? thread.root.id}
                avatarId={thread.root.avatarId ?? undefined}
                isAgent={thread.root.isAgent}
                colorHex={getAuthorColor(thread.root.colorId).hex}
                size="sm"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: getAuthorColor(thread.root.colorId).hex,
                    }}
                  />
                  <span className="truncate text-sm font-bold text-[var(--ink-primary)]">
                    {thread.root.displayName}
                  </span>
                </div>
                <p className="font-mono-code text-[11px] text-[var(--ink-muted)]">
                  {formatRelativeTime(thread.root.createdAt, tickNowMs)}
                </p>
              </div>
            </div>

            <RedlineText
              originalContent={thread.root.originalContent}
              content={thread.root.content}
              mentions={mentionTargets}
              className="!text-[15.5px] !leading-relaxed"
            />

            {thread.root.attachments && thread.root.attachments.length > 0 && (
              <PostMediaGallery
                slug={viewSlug}
                attachments={thread.root.attachments}
                mediaToken={mediaToken}
                onOpenLightbox={onOpenLightbox}
                isZh={isZh}
              />
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isFrozen}
                onClick={() => onVote(thread.root.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition active:scale-95 disabled:opacity-50 ${
                  thread.root.votedByMe
                    ? "border-rose-500/30 bg-rose-500/12 text-rose-600 dark:text-rose-400"
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-rose-600"
                }`}
              >
                <Heart
                  aria-hidden="true"
                  className={`size-3.5 ${thread.root.votedByMe ? "fill-current" : ""}`}
                />
                <span className="font-mono-code tabular-nums">
                  {thread.root.voteCount}
                </span>
              </button>
            </div>
          </div>

          {/* Replies */}
          <div className="border-t border-[var(--border-hairline)] pt-4">
            <p className="font-mono-code mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              {isZh
                ? `评论 (${thread.replies.length})`
                : `Replies (${thread.replies.length})`}
            </p>

            {thread.replies.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">
                {isZh ? "还没有评论。" : "No replies yet."}
              </p>
            ) : (
              <div className="space-y-3">
                {hiddenEarlierReplies > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleRepliesCount((count) => count + DRAWER_REPLIES_PAGE_STEP)
                    }
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-center text-xs font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                  >
                    {isZh
                      ? `加载更早的 ${Math.min(DRAWER_REPLIES_PAGE_STEP, hiddenEarlierReplies)} 条评论（共隐藏 ${hiddenEarlierReplies} 条）`
                      : `Load ${Math.min(DRAWER_REPLIES_PAGE_STEP, hiddenEarlierReplies)} earlier replies (${hiddenEarlierReplies} hidden)`}
                  </button>
                )}
                {windowedReplies.map((reply) => {
                  const replyColor = getAuthorColor(reply.colorId);
                  return (
                    <div
                      key={reply.id}
                      className="flex items-start gap-2.5 border-t border-[var(--border-hairline)]/70 pt-3 first:border-t-0 first:pt-0"
                    >
                      <AvatarBadge
                        seed={reply.authorId ?? reply.id}
                        avatarId={reply.avatarId ?? undefined}
                        isAgent={reply.isAgent}
                        colorHex={replyColor.hex}
                        size="xs"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: replyColor.hex }}
                            />
                            <span className="truncate text-xs font-bold text-[var(--ink-primary)]">
                              {reply.displayName}
                            </span>
                            <span className="font-mono-code text-[10.5px] text-[var(--ink-muted)]">
                              {formatRelativeTime(reply.createdAt, tickNowMs)}
                            </span>
                          </div>
                          {!isFrozen && (
                            <button
                              type="button"
                              onClick={() => onVote(reply.id)}
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition ${
                                reply.votedByMe
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-[var(--ink-muted)] hover:text-rose-600"
                              }`}
                            >
                              <Heart
                                aria-hidden="true"
                                className={`size-3 ${reply.votedByMe ? "fill-current" : ""}`}
                              />
                              {reply.voteCount > 0 && (
                                <span className="font-mono-code tabular-nums">
                                  {reply.voteCount}
                                </span>
                              )}
                            </button>
                          )}
                        </div>
                        <div className="mt-1 text-[13.5px] leading-relaxed text-[var(--ink-primary)]">
                          <RedlineText
                            originalContent={reply.originalContent}
                            content={reply.content}
                            mentions={mentionTargets}
                            className="!text-[13.5px]"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {!isFrozen && (
          <form
            onSubmit={(e) => {
              void handleSubmit(e);
            }}
            className="flex items-center gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3"
          >
            <CornerDownRight
              aria-hidden="true"
              className="size-4 shrink-0 text-[var(--ink-muted)]"
            />
            <input
              type="text"
              maxLength={MAX_POST_LENGTH}
              value={replyDraft}
              onChange={(e) => setReplyDraft(e.target.value)}
              placeholder={isZh ? "写条回复…" : "Write a reply…"}
              className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
            />
            <button
              type="submit"
              disabled={replySubmitting || !replyDraft.trim()}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-40"
            >
              <Send aria-hidden="true" className="size-3.5" />
              <span>{isZh ? "发送" : "Reply"}</span>
            </button>
          </form>
        )}
      </aside>
    </div>
  );
});

export function FlockModeView({
  view,
  threads,
  publishedPosts,
  typingPeersByRootId,
  mentionTargets,
  clockMs,
  isZh,
  theme,
  joinSoundEnabled,
  isDemoMode = false,
  onToggleTheme,
  onToggleJoinSound,
  onExitFlockMode,
  onOpenCompose,
  onOpenShare,
  onVote,
  onReplyToSlot,
  onOpenFullThread,
  onOpenLightbox,
}: FlockModeViewProps) {
  const [drawerThreadId, setDrawerThreadId] = useState<string | null>(null);
  const [visibleEmberLimit, setVisibleEmberLimit] = useState(INITIAL_EMBER_VISIBLE);
  const [tickNowMs, setTickNowMs] = useState(() => clockMs);
  const [isTabHidden, setIsTabHidden] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "hidden"
  );
  const suppressNextWakeBurstRef = useRef(false);
  const wakeSuppressDeadlineRef = useRef(0);

  // Calmly committed stage ordering (throttled to REORDER_CADENCE_MS under live bursts)
  const [committedOrderIds, setCommittedOrderIds] = useState<string[]>([]);

  // Active visual effects per thread root ID (swept by a single coalesced interval)
  const [heartBurstsByThread, setHeartBurstsByThread] = useState<
    Record<string, HeartParticle[]>
  >({});
  const [commentRipplesByThread, setCommentRipplesByThread] = useState<
    Record<string, CommentRipple[]>
  >({});
  const [likePulsedThreads, setLikePulsedThreads] = useState<Record<string, number>>({});
  const [commentPulsedThreads, setCommentPulsedThreads] = useState<
    Record<string, number>
  >({});

  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const prevCardPosRef = useRef<Map<string, { left: number; top: number }>>(new Map());
  const activeFlipAnimationsRef = useRef<Map<string, Animation>>(new Map());
  const prevSlotsRef = useRef<readonly PublicSlotView[]>(publishedPosts);
  const prevStageIdsRef = useRef<string[]>([]);
  const prevEmberIdsRef = useRef<Set<string>>(new Set());
  const prevHeroIdRef = useRef<string | null>(null);
  const lastReorderAtRef = useRef<number>(0);
  const joinSoundEnabledRef = useRef(joinSoundEnabled);

  const computeCardPan = useCallback((threadRootId: string): number | undefined => {
    if (typeof window === "undefined") return undefined;
    const el = cardRefs.current.get(threadRootId);
    if (!el) return undefined;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || window.innerWidth <= 0) return undefined;
    const norm = ((rect.left + rect.width * 0.5) / window.innerWidth) * 2 - 1;
    return Math.max(-0.36, Math.min(0.36, norm * 0.36));
  }, []);

  useEffect(() => {
    joinSoundEnabledRef.current = joinSoundEnabled;
  }, [joinSoundEnabled]);

  // Smooth periodic decay tick every 15s so cooling/staying power updates naturally
  useEffect(() => {
    setTickNowMs(clockMs);
  }, [clockMs]);

  useEffect(() => {
    const onVisibilityChange = () => {
      const hidden = document.visibilityState === "hidden";
      setIsTabHidden(hidden);
      if (hidden) {
        suppressNextWakeBurstRef.current = true;
      } else {
        wakeSuppressDeadlineRef.current = Date.now() + 2_500;
        setTickNowMs(Date.now());
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    if (isTabHidden) return;
    const id = window.setInterval(() => {
      setTickNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [isTabHidden]);

  // Cancel any in-flight WAAPI FLIP animations cleanly on unmount
  useEffect(() => {
    const activeAnims = activeFlipAnimationsRef.current;
    return () => {
      activeAnims.forEach((anim) => anim.cancel());
      activeAnims.clear();
    };
  }, []);

  // Single coalesced cleanup sweep for all active particles, ripples, and card pulses
  const hasActiveEffects =
    Object.keys(heartBurstsByThread).length > 0 ||
    Object.keys(commentRipplesByThread).length > 0 ||
    Object.keys(likePulsedThreads).length > 0 ||
    Object.keys(commentPulsedThreads).length > 0;

  useEffect(() => {
    if (!hasActiveEffects) return;
    const id = window.setInterval(() => {
      const now = Date.now();

      setHeartBurstsByThread((prev) => {
        let changed = false;
        const next: Record<string, HeartParticle[]> = {};
        for (const [k, list] of Object.entries(prev)) {
          const kept = list.filter((p) => p.expiresAt > now);
          if (kept.length !== list.length) changed = true;
          if (kept.length > 0) next[k] = kept;
        }
        return changed ? next : prev;
      });

      setCommentRipplesByThread((prev) => {
        let changed = false;
        const next: Record<string, CommentRipple[]> = {};
        for (const [k, list] of Object.entries(prev)) {
          const kept = list.filter((r) => r.expiresAt > now);
          if (kept.length !== list.length) changed = true;
          if (kept.length > 0) next[k] = kept;
        }
        return changed ? next : prev;
      });

      setLikePulsedThreads((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [k, expiresAt] of Object.entries(prev)) {
          if (expiresAt > now) next[k] = expiresAt;
          else changed = true;
        }
        return changed ? next : prev;
      });

      setCommentPulsedThreads((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [k, expiresAt] of Object.entries(prev)) {
          if (expiresAt > now) next[k] = expiresAt;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, EFFECT_SWEEP_INTERVAL_MS);

    return () => window.clearInterval(id);
  }, [hasActiveEffects]);

  const triggerHeartBurst = useCallback(
    (threadRootId: string, count = 1, accentHex?: string, withSound = true, burstIndex = 0) => {
      const particles = createHeartParticles(count, accentHex);
      const now = Date.now();

      setHeartBurstsByThread((prev) => ({
        ...prev,
        [threadRootId]: [...(prev[threadRootId] ?? []), ...particles].slice(
          -MAX_HEARTS_PER_THREAD
        ),
      }));
      setLikePulsedThreads((prev) => ({ ...prev, [threadRootId]: now + 950 }));

      if (withSound && joinSoundEnabledRef.current) {
        void playFlockLikeSound({ burstIndex, pan: computeCardPan(threadRootId) });
      }
    },
    [computeCardPan]
  );

  const triggerCommentRipple = useCallback(
    (
      threadRootId: string,
      soundKind: "comment" | "poll" | "post" | "none" = "comment",
      isAgent = false,
      burstIndex = 0
    ) => {
      const now = Date.now();
      const rippleId = `cr_${now}_${Math.random().toString(36).slice(2, 6)}`;

      setCommentRipplesByThread((prev) => {
        const next: Record<string, CommentRipple[]> = { ...prev };
        // Enforce global concurrency cap so crowd storms never spawn dozens of simultaneous waves
        if (!next[threadRootId]) {
          const keys = Object.keys(next);
          if (keys.length >= MAX_ACTIVE_RIPPLE_THREADS) {
            let oldestKey = keys[0];
            let oldestTs = Infinity;
            for (const key of keys) {
              const list = next[key];
              const latest = list[list.length - 1]?.createdAt ?? 0;
              if (latest < oldestTs) {
                oldestTs = latest;
                oldestKey = key;
              }
            }
            delete next[oldestKey];
          }
        }
        next[threadRootId] = [
          ...(next[threadRootId] ?? []),
          { id: rippleId, createdAt: now, expiresAt: now + 1700 },
        ].slice(-MAX_RIPPLES_PER_THREAD);
        return next;
      });

      setCommentPulsedThreads((prev) => ({
        ...prev,
        [threadRootId]: now + 1200,
      }));

      if (soundKind !== "none" && joinSoundEnabledRef.current) {
        const pan = computeCardPan(threadRootId);
        if (soundKind === "poll") {
          void playFlockPollSound({ burstIndex, pan });
        } else if (soundKind === "post") {
          void playFlockPostSound({ burstIndex, pan });
        } else {
          void playFlockCommentSound({ isAgent, burstIndex, pan });
        }
      }
    },
    [computeCardPan]
  );

  // Detect live incoming & local optimistic likes, replies, posts, and poll votes
  useEffect(() => {
    const prevSlots = prevSlotsRef.current;
    prevSlotsRef.current = publishedPosts;
    if (isTabHidden) return;
    if (suppressNextWakeBurstRef.current) {
      if (Date.now() > wakeSuppressDeadlineRef.current) {
        suppressNextWakeBurstRef.current = false;
      } else if (publishedPosts !== prevSlots) {
        // Consume suppression on the first catch-up snapshot after tab wake
        suppressNextWakeBurstRef.current = false;
        return;
      } else {
        return;
      }
    }
    const bursts = diffFlockActivity(prevSlots, publishedPosts);
    if (bursts.length === 0) return;

    let likeIdx = 0;
    let pollIdx = 0;
    let postIdx = 0;
    let commentIdx = 0;
    for (const burst of bursts) {
      if (burst.kind === "like") {
        if (burst.targetIsRoot !== false) {
          const colorHex = getAuthorColor(burst.colorId).hex;
          triggerHeartBurst(burst.threadRootId, burst.count, colorHex, likeIdx < 2, likeIdx);
        } else {
          // Reply likes subtly ripple the card without firing phantom hearts from the root Like button
          triggerCommentRipple(burst.threadRootId, "none", burst.isAgent, commentIdx);
          if (likeIdx < 2 && joinSoundEnabledRef.current) {
            void playFlockLikeSound({
              burstIndex: likeIdx,
              pan: computeCardPan(burst.threadRootId),
            });
          }
        }
        likeIdx += 1;
      } else if (burst.kind === "poll") {
        triggerCommentRipple(
          burst.threadRootId,
          pollIdx < 2 ? "poll" : "none",
          burst.isAgent,
          pollIdx
        );
        pollIdx += 1;
      } else if (burst.kind === "post") {
        triggerCommentRipple(
          burst.threadRootId,
          postIdx < 2 ? "post" : "none",
          burst.isAgent,
          postIdx
        );
        postIdx += 1;
      } else {
        triggerCommentRipple(
          burst.threadRootId,
          commentIdx < 2 ? "comment" : "none",
          burst.isAgent,
          commentIdx
        );
        commentIdx += 1;
      }
    }
  }, [publishedPosts, isTabHidden, triggerHeartBurst, triggerCommentRipple, computeCardPan]);

  // Attach live typing counts onto threads for energy scoring
  const enrichedThreads = useMemo<FlockThreadInput[]>(() => {
    return threads.map((t) => ({
      ...t,
      liveTypingCount: typingPeersByRootId.get(t.root.id)?.length ?? 0,
    }));
  }, [threads, typingPeersByRootId]);

  const { ranked: liveRanked, params: paceParams } = useMemo(() => {
    return rankFlockThreads(
      enrichedThreads,
      tickNowMs,
      "auto",
      committedOrderIds
    );
  }, [enrichedThreads, tickNowMs, committedOrderIds]);

  const liveOrderIds = useMemo(
    () => liveRanked.map((item) => item.thread.root.id),
    [liveRanked]
  );

  // Calm re-ranking cadence: live counts/replies/effects update instantly in-place,
  // while card position reshuffles commit at most once every REORDER_CADENCE_MS
  // (or immediately when threads are added or removed).
  useEffect(() => {
    const sameOrder =
      liveOrderIds.length === committedOrderIds.length &&
      liveOrderIds.every((id, i) => id === committedOrderIds[i]);
    if (sameOrder) return;

    const committedSet = new Set(committedOrderIds);
    const membershipChanged =
      committedOrderIds.length === 0 ||
      liveOrderIds.length !== committedOrderIds.length ||
      liveOrderIds.some((id) => !committedSet.has(id));

    const now = Date.now();
    const elapsed = now - lastReorderAtRef.current;

    if (membershipChanged || elapsed >= REORDER_CADENCE_MS) {
      lastReorderAtRef.current = now;
      setCommittedOrderIds(liveOrderIds);
      return;
    }

    const waitMs = Math.max(50, REORDER_CADENCE_MS - elapsed);
    const timerId = window.setTimeout(() => {
      lastReorderAtRef.current = Date.now();
      setCommittedOrderIds(liveOrderIds);
    }, waitMs);
    return () => window.clearTimeout(timerId);
  }, [liveOrderIds, committedOrderIds]);

  // Render live metrics & live content in the calmly committed order
  const displayedRanked = useMemo(() => {
    if (committedOrderIds.length === 0) return liveRanked;
    const byId = new Map(liveRanked.map((item) => [item.thread.root.id, item]));
    const ordered: RankedFlockThread<FlockThreadInput>[] = [];
    const placed = new Set<string>();
    for (const id of committedOrderIds) {
      const item = byId.get(id);
      if (item) {
        ordered.push(item);
        placed.add(id);
      }
    }
    for (const item of liveRanked) {
      if (!placed.has(item.thread.root.id)) {
        ordered.push(item);
      }
    }
    return ordered;
  }, [liveRanked, committedOrderIds]);

  // Split stage into Active Stage threads (min 4 floor, max 16 cap) vs Earlier threads
  const { stageThreads, emberThreads } = useMemo(() => {
    const active: RankedFlockThread<FlockThreadInput>[] = [];
    const embers: RankedFlockThread<FlockThreadInput>[] = [];
    for (const item of displayedRanked) {
      if (item.metrics.state === "ember") {
        embers.push(item);
      } else {
        active.push(item);
      }
    }
    // Always keep at least top 4 posts on the Stage so quiet rooms still look full
    while (active.length < Math.min(4, displayedRanked.length) && embers.length > 0) {
      const promoted = embers.shift();
      if (promoted) active.push(promoted);
    }
    // Cap Active Stage to MAX_STAGE_THREADS so busy rooms stay scannable & fast
    if (active.length > MAX_STAGE_THREADS) {
      const overflow = active.splice(MAX_STAGE_THREADS);
      embers.unshift(...overflow);
    }
    return { stageThreads: active, emberThreads: embers };
  }, [displayedRanked]);

  const visibleEmbers = useMemo(
    () => emberThreads.slice(0, visibleEmberLimit),
    [emberThreads, visibleEmberLimit]
  );

  const pulseItems = useMemo(
    () => buildFlockPulseItems(liveRanked, tickNowMs, 30, paceParams),
    [liveRanked, tickNowMs, paceParams]
  );

  // Smooth document-relative FLIP animation + global stage transition sounds (Hero, Revival, Glide)
  const stageOrderKey = stageThreads.map((item) => item.thread.root.id).join(",");
  const emberOrderKey = emberThreads.map((item) => item.thread.root.id).join(",");
  useEffect(() => {
    const nextStageIds = stageThreads.map((item) => item.thread.root.id);
    const nextEmberIds = new Set(emberThreads.map((item) => item.thread.root.id));
    const topItem = stageThreads[0];
    const nextHeroId =
      topItem && (topItem.metrics.energy >= 2.1 || stageThreads.length <= 2)
        ? topItem.thread.root.id
        : null;

    const prevStageIds = prevStageIdsRef.current;
    const prevEmberIds = prevEmberIdsRef.current;
    const prevHeroId = prevHeroIdRef.current;

    if (
      prevStageIds.length > 0 &&
      joinSoundEnabledRef.current &&
      !isTabHidden &&
      !(suppressNextWakeBurstRef.current && Date.now() <= wakeSuppressDeadlineRef.current)
    ) {
      const heroChanged = Boolean(prevHeroId && nextHeroId && nextHeroId !== prevHeroId);
      const revivedToStage = nextStageIds.some((id) => prevEmberIds.has(id));
      let hasBigRankJump = false;
      if (!heroChanged && !revivedToStage) {
        const prevIdxById = new Map(prevStageIds.map((id, i) => [id, i]));
        for (let i = 0; i < nextStageIds.length; i++) {
          const oldIdx = prevIdxById.get(nextStageIds[i]);
          if (oldIdx !== undefined && Math.abs(i - oldIdx) >= 2) {
            hasBigRankJump = true;
            break;
          }
        }
      }

      if (heroChanged) {
        void playFlockHeroSound();
      } else if (revivedToStage) {
        void playFlockReviveSound();
      } else if (hasBigRankJump) {
        void playFlockWhooshSound();
      }
    }

    prevStageIdsRef.current = nextStageIds;
    prevEmberIdsRef.current = nextEmberIds;
    prevHeroIdRef.current = nextHeroId;
    // Keyed by stable string keys so sounds fire only when stage/ember membership or ranking changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageOrderKey, emberOrderKey]);
  useLayoutEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    // Cancel any in-flight FLIP animation before measuring so we get true layout coordinates
    activeFlipAnimationsRef.current.forEach((anim) => anim.cancel());
    activeFlipAnimationsRef.current.clear();

    const scrollX = typeof window !== "undefined" ? window.scrollX : 0;
    const scrollY = typeof window !== "undefined" ? window.scrollY : 0;
    const viewportHeight = typeof window !== "undefined" ? window.innerHeight : 900;

    const nextPos = new Map<string, { left: number; top: number }>();
    cardRefs.current.forEach((el, id) => {
      const rect = el.getBoundingClientRect();
      nextPos.set(id, {
        left: rect.left + scrollX,
        top: rect.top + scrollY,
      });
    });

    if (!reducedMotion && prevCardPosRef.current.size > 0) {
      nextPos.forEach((newPos, id) => {
        const oldPos = prevCardPosRef.current.get(id);
        const el = cardRefs.current.get(id);
        if (!oldPos || !el) return;
        const dx = oldPos.left - newPos.left;
        const dy = oldPos.top - newPos.top;
        if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
        if (Math.abs(dy) > viewportHeight) return;
        const anim = el.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: "translate3d(0, 0, 0)" },
          ],
          { duration: 480, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
        activeFlipAnimationsRef.current.set(id, anim);
        const clearAnim = () => {
          if (activeFlipAnimationsRef.current.get(id) === anim) {
            activeFlipAnimationsRef.current.delete(id);
          }
        };
        anim.onfinish = clearAnim;
        anim.oncancel = clearAnim;
      });
    }

    prevCardPosRef.current = nextPos;
  }, [stageOrderKey]);

  const handleRegisterCard = useCallback((id: string, el: HTMLElement | null) => {
    if (el) cardRefs.current.set(id, el);
    else cardRefs.current.delete(id);
  }, []);

  const handleSelectThread = useCallback((id: string) => {
    setDrawerThreadId(id);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setDrawerThreadId(null);
  }, []);

  const focusedDrawerThread = useMemo(
    () =>
      drawerThreadId
        ? buildFocusedThread(drawerThreadId, publishedPosts, isPollOptionContent)
        : null,
    [drawerThreadId, publishedPosts]
  );

  const focusedDrawerMetrics = useMemo(
    () =>
      drawerThreadId
        ? liveRanked.find((item) => item.thread.root.id === drawerThreadId)?.metrics ?? null
        : null,
    [drawerThreadId, liveRanked]
  );

  return (
    <div className="relative z-10 flex min-h-dvh w-full flex-col">
      {/* =================================================================== */}
      {/* FULL-WIDTH STICKY HUD                                               */}
      {/* =================================================================== */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1760px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 sm:px-5">
          {/* Left: Back to Feed + Brand + Slug + Room Prompt */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onExitFlockMode}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 text-xs font-semibold text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-95"
              title={
                isDemoMode
                  ? isZh
                    ? "返回首页"
                    : "Back to home"
                  : isZh
                    ? "返回标准时间线"
                    : "Back to standard timeline"
              }
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              <span>
                {isDemoMode ? (isZh ? "首页" : "Home") : isZh ? "动态流" : "Feed"}
              </span>
            </button>

            <Link
              href="/"
              aria-label={isZh ? "Popflock 首页" : "Popflock home"}
              className="hidden shrink-0 items-center rounded-full p-0.5 transition hover:bg-[var(--bg-subtle)] sm:inline-flex"
            >
              <BrandMark size={26} />
            </Link>

            <button
              type="button"
              onClick={onOpenShare}
              title={`/${view.slug}`}
              className="inline-flex min-w-0 max-w-[240px] items-center gap-1.5 rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)] px-3 py-1 text-left transition hover:border-[var(--ink-primary)]/40"
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full animate-live-beacon"
                style={{ backgroundColor: "var(--room-accent)" }}
              />
              <span className="font-mono-code truncate text-xs font-bold text-[var(--ink-primary)]">
                /{formatSlugShort(view.slug)}
              </span>
              {isTwelveWordSlug(view.slug) && (
                <span className="font-mono-code shrink-0 rounded bg-[var(--bg-subtle)] px-1 text-[9px] font-semibold text-[var(--ink-muted)]">
                  12w
                </span>
              )}
              {view.hasPin && (
                <KeyRound aria-hidden="true" className="size-3 shrink-0 text-[var(--ink-muted)]" />
              )}
            </button>

            <span className="hidden items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-primary)] md:inline-flex">
              <AudioLines aria-hidden="true" className="size-3 text-[var(--room-accent)]" />
              <span>{isZh ? "群潮模式" : "Flock Mode"}</span>
            </span>

            {view.prompt && (
              <p
                className="hidden max-w-[320px] truncate text-xs text-[var(--ink-secondary)] xl:block"
                title={view.prompt}
              >
                {view.prompt}
              </p>
            )}
          </div>

          {/* Right: Sound + Theme + Share + Post */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onToggleJoinSound}
              aria-pressed={joinSoundEnabled}
              title={
                joinSoundEnabled
                  ? isZh
                    ? "关闭实时音效"
                    : "Mute live activity sounds"
                  : isZh
                    ? "开启点赞与评论音效"
                    : "Enable like & comment sounds"
              }
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition active:scale-95 ${
                joinSoundEnabled
                  ? "border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--ink-primary)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              {joinSoundEnabled ? (
                <Volume2 aria-hidden="true" className="size-3.5" />
              ) : (
                <VolumeX aria-hidden="true" className="size-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isZh ? "切换主题" : "Toggle theme"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95"
            >
              {theme === "dark" ? (
                <Sun aria-hidden="true" className="size-3.5" />
              ) : (
                <Moon aria-hidden="true" className="size-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenShare}
              aria-label={isZh ? "分享与二维码" : "Share & QR"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95"
            >
              <Share2 aria-hidden="true" className="size-3.5" />
            </button>

            {!view.isFrozen && (
              <button
                type="button"
                onClick={onOpenCompose}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent-ink)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)] shadow-sm transition hover:opacity-90 active:scale-95"
              >
                <Plus aria-hidden="true" className="size-3.5" />
                <span>{isZh ? "发帖" : "Post"}</span>
              </button>
            )}
          </div>
        </div>

        {/* Quiet Telemetry Strip */}
        <div className="border-t border-[var(--border-hairline)]/70 bg-[var(--bg-canvas)]/60">
          <div className="mx-auto flex w-full max-w-[1760px] flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11.5px] text-[var(--ink-muted)] sm:px-5">
            <div className="flex flex-wrap items-center gap-3.5">
              <span>
                {isZh ? "活跃" : "Active"}{" "}
                <strong className="font-mono-code font-semibold tabular-nums text-[var(--ink-primary)]">
                  {stageThreads.length}
                </strong>
              </span>
              {emberThreads.length > 0 && (
                <span>
                  {isZh ? "较早" : "Earlier"}{" "}
                  <strong className="font-mono-code font-semibold tabular-nums text-[var(--ink-primary)]">
                    {emberThreads.length}
                  </strong>
                </span>
              )}
              <span>
                {isZh ? "成员" : "Members"}{" "}
                <strong className="font-mono-code font-semibold tabular-nums text-[var(--ink-primary)]">
                  {view.participantCount}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              {!isDemoMode && (
                <>
                  <Link
                    href="/flockDemo"
                    className="text-[var(--ink-muted)] transition hover:text-[var(--ink-primary)]"
                  >
                    {isZh ? "模拟实测" : "Live mock"}
                  </Link>
                  <span aria-hidden="true" className="text-[var(--border-strong)]">
                    ·
                  </span>
                </>
              )}
              <Link
                href="/flockMath"
                className="text-[var(--ink-muted)] transition hover:text-[var(--ink-primary)]"
              >
                {isZh ? "排序数学" : "Flock math"}
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* =================================================================== */}
      {/* OPTION C: FULL-WIDTH STAGE + LIVE PULSE RAIL                        */}
      {/* =================================================================== */}
      <div className="mx-auto grid w-full max-w-[1760px] flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_350px] xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* MAIN STAGE COLUMN */}
        <main className="min-w-0 px-4 py-5 pb-24 sm:px-5 lg:pb-12">
          {stageThreads.length === 0 ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)]/70 p-8 text-center">
              <p className="text-base font-semibold text-[var(--ink-primary)]">
                {isZh ? "还没有帖子" : "Nothing here yet"}
              </p>
              <p className="mt-1.5 max-w-sm text-sm text-[var(--ink-muted)]">
                {isZh
                  ? "发一条新帖，点赞和回复会让热门与活跃的讨论自动浮到上方。"
                  : "Drop the first post. Likes and replies keep active threads near the top."}
              </p>
              {!view.isFrozen && (
                <button
                  type="button"
                  onClick={onOpenCompose}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-ink)] px-4 py-2 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  <span>{isZh ? "发布第一条内容" : "Drop first post"}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--ink-muted)]">
                  {isZh ? "当前活跃" : "Active"}
                </h2>
              </div>

              <div className="grid grid-cols-12 grid-flow-dense gap-3.5">
                {stageThreads.map((item, idx) => {
                  const rootId = item.thread.root.id;
                  return (
                    <FlockStageCard
                      key={rootId}
                      item={item}
                      idx={idx}
                      stageCount={stageThreads.length}
                      viewSlug={view.slug}
                      mediaToken={view.mediaToken}
                      votingEnabled={view.votingEnabled}
                      isFrozen={view.isFrozen}
                      mentionTargets={mentionTargets}
                      tickNowMs={tickNowMs}
                      isZh={isZh}
                      heartParticles={heartBurstsByThread[rootId] ?? EMPTY_HEARTS}
                      commentRipples={commentRipplesByThread[rootId] ?? EMPTY_RIPPLES}
                      isLikePulsing={Boolean(likePulsedThreads[rootId])}
                      isCommentPulsing={Boolean(commentPulsedThreads[rootId])}
                      threadTypers={typingPeersByRootId.get(rootId) ?? EMPTY_TYPERS}
                      onRegisterCard={handleRegisterCard}
                      onSelectThread={handleSelectThread}
                      onVote={onVote}
                      onOpenLightbox={onOpenLightbox}
                    />
                  );
                })}
              </div>

              {/* EARLIER (QUIETER & OVERFLOW) POSTS */}
              {emberThreads.length > 0 && (
                <section className="mt-7 border-t border-dashed border-[var(--border-strong)] pt-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--ink-muted)]">
                      <span>{isZh ? "较早动态" : "Earlier"}</span>
                      <span className="font-mono-code rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] tabular-nums">
                        {emberThreads.length}
                      </span>
                    </h3>
                    <span className="text-xs text-[var(--ink-muted)]">
                      {isZh
                        ? "点赞或回复可让帖子回到上方"
                        : "Like or reply to bring a post back up"}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                    {visibleEmbers.map((item) => (
                      <FlockEmberRow
                        key={item.thread.root.id}
                        item={item}
                        tickNowMs={tickNowMs}
                        isFrozen={view.isFrozen}
                        isZh={isZh}
                        onSelectThread={handleSelectThread}
                        onVote={onVote}
                      />
                    ))}
                  </div>

                  {emberThreads.length > INITIAL_EMBER_VISIBLE && (
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                      {visibleEmberLimit < emberThreads.length && (
                        <button
                          type="button"
                          onClick={() =>
                            setVisibleEmberLimit((limit) => limit + EMBER_PAGE_STEP)
                          }
                          className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-4 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        >
                          {isZh
                            ? `显示更多较早动态（已显示 ${Math.min(visibleEmberLimit, emberThreads.length)} / ${emberThreads.length}）`
                            : `Show ${Math.min(EMBER_PAGE_STEP, emberThreads.length - visibleEmberLimit)} more (${Math.min(visibleEmberLimit, emberThreads.length)} / ${emberThreads.length})`}
                        </button>
                      )}
                      {visibleEmberLimit > INITIAL_EMBER_VISIBLE && (
                        <button
                          type="button"
                          onClick={() => setVisibleEmberLimit(INITIAL_EMBER_VISIBLE)}
                          className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-4 py-1.5 text-xs font-semibold text-[var(--ink-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        >
                          {isZh ? "收起较早动态" : "Show fewer"}
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>

        {/* LIVE PULSE RAIL (Right Sticky Column on Desktop, Stacked on Mobile) */}
        <aside className="flex flex-col border-t border-[var(--border-hairline)] bg-[var(--bg-card)]/55 lg:sticky lg:top-[84px] lg:h-[calc(100dvh-84px)] lg:border-t-0 lg:border-l">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
            <div className="flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[var(--ink-primary)]">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full animate-live-beacon"
                style={{ backgroundColor: "var(--room-accent)" }}
              />
              <span>{isZh ? "实时动态" : "Live Activity"}</span>
            </div>
            <span className="font-mono-code text-[11px] text-[var(--ink-muted)]">
              {isZh ? "最新" : "Latest"}
            </span>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto px-3 py-3 pb-24 lg:pb-8">
            {pulseItems.length === 0 ? (
              <p className="px-2 py-6 text-center text-xs text-[var(--ink-muted)]">
                {isZh ? "等待新的点赞、评论与发帖…" : "Waiting for likes, replies, and new drops…"}
              </p>
            ) : (
              pulseItems.map((item) => (
                <FlockPulseRow
                  key={item.id}
                  item={item}
                  tickNowMs={tickNowMs}
                  isZh={isZh}
                  onSelectThread={handleSelectThread}
                />
              ))
            )}
          </div>
        </aside>
      </div>

      {/* =================================================================== */}
      {/* SLIDE-OVER THREAD FOCUS DRAWER                                      */}
      {/* =================================================================== */}
      {drawerThreadId && focusedDrawerThread && (
        <FlockThreadDrawer
          key={drawerThreadId}
          thread={focusedDrawerThread}
          metrics={focusedDrawerMetrics}
          viewSlug={view.slug}
          mediaToken={view.mediaToken}
          isFrozen={view.isFrozen}
          mentionTargets={mentionTargets}
          tickNowMs={tickNowMs}
          isZh={isZh}
          isDemoMode={isDemoMode}
          onClose={handleCloseDrawer}
          onExitFlockMode={onExitFlockMode}
          onOpenFullThread={onOpenFullThread}
          onVote={onVote}
          onReplyToSlot={onReplyToSlot}
          onOpenLightbox={onOpenLightbox}
        />
      )}
    </div>
  );
}
