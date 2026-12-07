"use client";

import React, {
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
  RotateCcw,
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
  type RankedFlockThread,
} from "@/lib/flock-mode";
import { formatRelativeTime } from "@/lib/formatters";
import {
  playFlockCommentSound,
  playFlockLikeSound,
} from "@/lib/join-sound";
import type { MentionTarget } from "@/lib/mentions";
import { decodePollOption, isPollOptionContent } from "@/lib/polls";
import { buildFocusedThread, buildThreadPath } from "@/lib/threads";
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
}

interface CommentRipple {
  id: string;
  colorHex: string;
  createdAt: number;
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

function createHeartParticles(count: number, accentHex?: string): HeartParticle[] {
  const num = Math.max(3, Math.min(8, count + 2));
  const now = Date.now();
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
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [drawerThreadId, setDrawerThreadId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [tickNowMs, setTickNowMs] = useState(() => clockMs);

  // Active visual effects per thread root ID
  const [heartBurstsByThread, setHeartBurstsByThread] = useState<
    Record<string, HeartParticle[]>
  >({});
  const [commentRipplesByThread, setCommentRipplesByThread] = useState<
    Record<string, CommentRipple[]>
  >({});
  const [likePulsedThreads, setLikePulsedThreads] = useState<Record<string, number>>({});
  const [commentPulsedThreads, setCommentPulsedThreads] = useState<
    Record<string, { ts: number; colorHex: string }>
  >({});

  // Reading Freeze snapshot: while hovering a card, keep visual card ordering frozen
  const [frozenOrderIds, setFrozenOrderIds] = useState<string[] | null>(null);
  const prevRankOrderRef = useRef<string[]>([]);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const prevCardRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const prevSlotsRef = useRef<readonly PublicSlotView[]>(publishedPosts);
  const timersRef = useRef<number[]>([]);
  const joinSoundEnabledRef = useRef(joinSoundEnabled);

  useEffect(() => {
    joinSoundEnabledRef.current = joinSoundEnabled;
  }, [joinSoundEnabled]);

  // Smooth periodic decay tick every 15s so cooling/staying power updates naturally
  useEffect(() => {
    setTickNowMs(clockMs);
  }, [clockMs]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTickNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) window.clearTimeout(t);
      timersRef.current = [];
    };
  }, []);

  const scheduleCleanup = useCallback((fn: () => void, delayMs: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, delayMs);
    timersRef.current.push(id);
  }, []);

  const triggerHeartBurst = useCallback(
    (threadRootId: string, count = 1, accentHex?: string, withSound = true, burstIndex = 0) => {
      const particles = createHeartParticles(count, accentHex);
      const ids = new Set(particles.map((p) => p.id));
      const now = Date.now();

      setHeartBurstsByThread((prev) => ({
        ...prev,
        [threadRootId]: [...(prev[threadRootId] ?? []), ...particles].slice(-18),
      }));
      setLikePulsedThreads((prev) => ({ ...prev, [threadRootId]: now }));

      if (withSound && joinSoundEnabledRef.current) {
        void playFlockLikeSound({ burstIndex });
      }

      scheduleCleanup(() => {
        setHeartBurstsByThread((prev) => {
          const list = prev[threadRootId];
          if (!list) return prev;
          const next = list.filter((p) => !ids.has(p.id));
          if (next.length === 0) {
            const copy = { ...prev };
            delete copy[threadRootId];
            return copy;
          }
          return { ...prev, [threadRootId]: next };
        });
      }, 1750);

      scheduleCleanup(() => {
        setLikePulsedThreads((prev) => {
          if (prev[threadRootId] !== now) return prev;
          const copy = { ...prev };
          delete copy[threadRootId];
          return copy;
        });
      }, 950);
    },
    [scheduleCleanup]
  );

  const triggerCommentRipple = useCallback(
    (
      threadRootId: string,
      colorHex: string,
      isAgent = false,
      withSound = true,
      burstIndex = 0
    ) => {
      const now = Date.now();
      const rippleId = `cr_${now}_${Math.random().toString(36).slice(2, 6)}`;

      setCommentRipplesByThread((prev) => ({
        ...prev,
        [threadRootId]: [
          ...(prev[threadRootId] ?? []),
          { id: rippleId, colorHex, createdAt: now },
        ].slice(-4),
      }));
      setCommentPulsedThreads((prev) => ({
        ...prev,
        [threadRootId]: { ts: now, colorHex },
      }));

      if (withSound && joinSoundEnabledRef.current) {
        void playFlockCommentSound({ isAgent, burstIndex });
      }

      scheduleCleanup(() => {
        setCommentRipplesByThread((prev) => {
          const list = prev[threadRootId];
          if (!list) return prev;
          const next = list.filter((r) => r.id !== rippleId);
          if (next.length === 0) {
            const copy = { ...prev };
            delete copy[threadRootId];
            return copy;
          }
          return { ...prev, [threadRootId]: next };
        });
      }, 1650);

      scheduleCleanup(() => {
        setCommentPulsedThreads((prev) => {
          if (prev[threadRootId]?.ts !== now) return prev;
          const copy = { ...prev };
          delete copy[threadRootId];
          return copy;
        });
      }, 1150);
    },
    [scheduleCleanup]
  );

  // Detect live incoming likes & comments from SSE/Realtime updates
  useEffect(() => {
    const prevSlots = prevSlotsRef.current;
    prevSlotsRef.current = publishedPosts;
    const bursts = diffFlockActivity(prevSlots, publishedPosts);
    if (bursts.length === 0) return;

    let likeIdx = 0;
    let commentIdx = 0;
    for (const burst of bursts) {
      const colorHex = getAuthorColor(burst.colorId).hex;
      if (burst.kind === "like") {
        triggerHeartBurst(burst.threadRootId, burst.count, colorHex, likeIdx < 2, likeIdx);
        likeIdx += 1;
      } else {
        triggerCommentRipple(
          burst.threadRootId,
          colorHex,
          burst.isAgent,
          commentIdx < 2,
          commentIdx
        );
        commentIdx += 1;
      }
    }
  }, [publishedPosts, triggerHeartBurst, triggerCommentRipple]);

  // Attach live typing counts onto threads for energy scoring
  const enrichedThreads = useMemo<FlockThreadInput[]>(() => {
    return threads.map((t) => ({
      ...t,
      liveTypingCount: typingPeersByRootId.get(t.root.id)?.length ?? 0,
    }));
  }, [threads, typingPeersByRootId]);

  const { ranked: liveRanked } = useMemo(() => {
    return rankFlockThreads(
      enrichedThreads,
      tickNowMs,
      "auto",
      prevRankOrderRef.current
    );
  }, [enrichedThreads, tickNowMs]);

  const liveOrderIds = useMemo(
    () => liveRanked.map((item) => item.thread.root.id),
    [liveRanked]
  );

  // Maintain Reading Freeze while hovering a card
  const effectiveRanked = useMemo<RankedFlockThread<FlockThreadInput>[]>(() => {
    if (!hoveredCardId || !frozenOrderIds) {
      return liveRanked;
    }
    const byId = new Map(liveRanked.map((item) => [item.thread.root.id, item]));
    const ordered: RankedFlockThread<FlockThreadInput>[] = [];
    const seen = new Set<string>();
    for (const id of frozenOrderIds) {
      const found = byId.get(id);
      if (found) {
        ordered.push(found);
        seen.add(id);
      }
    }
    for (const item of liveRanked) {
      if (!seen.has(item.thread.root.id)) {
        ordered.push(item);
      }
    }
    return ordered;
  }, [hoveredCardId, frozenOrderIds, liveRanked]);

  const hasPendingShift = useMemo(() => {
    if (!hoveredCardId || !frozenOrderIds) return false;
    const effIds = effectiveRanked.map((item) => item.thread.root.id);
    if (effIds.length !== liveOrderIds.length) return true;
    for (let i = 0; i < effIds.length; i++) {
      if (effIds[i] !== liveOrderIds[i]) return true;
    }
    return false;
  }, [hoveredCardId, frozenOrderIds, effectiveRanked, liveOrderIds]);

  useEffect(() => {
    if (!hoveredCardId) {
      prevRankOrderRef.current = liveOrderIds;
    }
  }, [hoveredCardId, liveOrderIds]);

  const handleCardEnter = useCallback(
    (rootId: string) => {
      setHoveredCardId(rootId);
      setFrozenOrderIds((curr) => curr ?? liveOrderIds);
    },
    [liveOrderIds]
  );

  const handleCardLeave = useCallback((rootId: string) => {
    setHoveredCardId((curr) => (curr === rootId ? null : curr));
    setFrozenOrderIds(null);
  }, []);

  // Split stage into Active Stage threads vs Settled Embers
  const { stageThreads, emberThreads } = useMemo(() => {
    const active: RankedFlockThread<FlockThreadInput>[] = [];
    const embers: RankedFlockThread<FlockThreadInput>[] = [];
    for (const item of effectiveRanked) {
      if (item.metrics.state === "ember") {
        embers.push(item);
      } else {
        active.push(item);
      }
    }
    // Always keep at least top 4 posts on the Stage so quiet rooms still look full
    while (active.length < Math.min(4, effectiveRanked.length) && embers.length > 0) {
      const promoted = embers.shift();
      if (promoted) active.push(promoted);
    }
    return { stageThreads: active, emberThreads: embers };
  }, [effectiveRanked]);

  const pulseItems = useMemo(
    () => buildFlockPulseItems(liveRanked, tickNowMs, 30),
    [liveRanked, tickNowMs]
  );

  // Smooth FLIP animation whenever stage card positions shift
  const stageOrderKey = stageThreads.map((item) => item.thread.root.id).join(",");
  useLayoutEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const nextRects = new Map<string, DOMRect>();
    cardRefs.current.forEach((el, id) => {
      nextRects.set(id, el.getBoundingClientRect());
    });

    if (!reducedMotion && prevCardRectsRef.current.size > 0) {
      nextRects.forEach((newRect, id) => {
        const oldRect = prevCardRectsRef.current.get(id);
        const el = cardRefs.current.get(id);
        if (!oldRect || !el) return;
        const dx = oldRect.left - newRect.left;
        const dy = oldRect.top - newRect.top;
        if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
        el.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: "translate3d(0, 0, 0)" },
          ],
          { duration: 480, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
      });
    }

    prevCardRectsRef.current = nextRects;
  }, [stageOrderKey]);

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

  useEffect(() => {
    if (!drawerThreadId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerThreadId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerThreadId]);

  const handleLocalLike = useCallback(
    (slot: PublicSlotView, rootId: string) => {
      const willLike = !slot.votedByMe;
      onVote(slot.id);
      if (willLike) {
        const myColorHex = view.me
          ? getAuthorColor(view.me.colorId).hex
          : undefined;
        triggerHeartBurst(rootId, 2, myColorHex, true, 0);
      }
    },
    [onVote, view.me, triggerHeartBurst]
  );

  const handleDrawerReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drawerThreadId || replySubmitting) return;
    const trimmed = replyDraft.trim();
    if (!trimmed) return;
    setReplySubmitting(true);
    try {
      const ok = await onReplyToSlot(drawerThreadId, trimmed);
      if (ok) {
        setReplyDraft("");
        const myColorHex = view.me
          ? getAuthorColor(view.me.colorId).hex
          : getAuthorColor("terracotta").hex;
        triggerCommentRipple(
          drawerThreadId,
          myColorHex,
          Boolean(view.me?.isAgent),
          true,
          0
        );
      }
    } finally {
      setReplySubmitting(false);
    }
  };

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
              title={isZh ? "返回标准时间线" : "Back to standard timeline"}
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              <span>{isZh ? "动态流" : "Feed"}</span>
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
              className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)] px-3 py-1 text-left transition hover:border-[var(--ink-primary)]/40"
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full animate-live-beacon"
                style={{ backgroundColor: "var(--room-accent)" }}
              />
              <span className="font-mono-code truncate text-xs font-bold text-[var(--ink-primary)]">
                /{view.slug}
              </span>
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

            <div className="flex items-center gap-2">
              {hoveredCardId && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                  {isZh ? "暂停排序" : "Sorting paused"}
                </span>
              )}
              {hasPendingShift && (
                <button
                  type="button"
                  onClick={() => {
                    setHoveredCardId(null);
                    setFrozenOrderIds(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-500/25 dark:text-emerald-300"
                >
                  <RotateCcw aria-hidden="true" className="size-3" />
                  {isZh ? "有新动态 · 更新排序" : "New activity · Apply"}
                </button>
              )}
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
                <span className="font-mono-code text-[11px] text-[var(--ink-muted)]">
                  {isZh ? "悬停卡片暂停排序" : "Hover a card to pause sorting"}
                </span>
              </div>

              <div className="grid grid-cols-12 grid-flow-dense gap-3.5">
                {stageThreads.map(({ thread, metrics }, idx) => {
                  const root = thread.root;
                  const authorColor = getAuthorColor(root.colorId);
                  const isHero = idx === 0 && (metrics.energy >= 2.1 || stageThreads.length <= 2);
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

                  const heartParticles = heartBurstsByThread[root.id] ?? [];
                  const commentRipples = commentRipplesByThread[root.id] ?? [];
                  const isLikePulsing = Boolean(likePulsedThreads[root.id]);
                  const commentPulseInfo = commentPulsedThreads[root.id];
                  const threadTypers = typingPeersByRootId.get(root.id) ?? [];
                  const totalPollVotes = thread.pollOptions.reduce(
                    (sum, opt) => sum + opt.voteCount,
                    0
                  );

                  return (
                    <article
                      key={root.id}
                      ref={(el) => {
                        if (el) cardRefs.current.set(root.id, el);
                        else cardRefs.current.delete(root.id);
                      }}
                      onMouseEnter={() => handleCardEnter(root.id)}
                      onMouseLeave={() => handleCardLeave(root.id)}
                      onClick={() => setDrawerThreadId(root.id)}
                      style={
                        commentPulseInfo
                          ? ({ "--pulse-color": commentPulseInfo.colorHex } as React.CSSProperties)
                          : undefined
                      }
                      className={`group relative flex cursor-pointer flex-col rounded-2xl border transition-[border-color,box-shadow,background-color,opacity] duration-200 ${spanClass} ${
                        isHero
                          ? "border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[0_10px_28px_-12px_rgba(24,24,27,0.12)] dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]"
                          : !isStandard
                            ? "border-[var(--border-hairline)] bg-[var(--bg-card)]/85 opacity-92 hover:border-[var(--border-strong)] hover:bg-[var(--bg-card)] hover:opacity-100"
                            : "border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[0_1px_2px_rgba(24,24,27,0.03)] hover:border-[var(--border-strong)] hover:shadow-[0_8px_22px_-10px_rgba(24,24,27,0.1)]"
                      } ${isLikePulsing ? "flock-card-like-pulse" : ""} ${
                        commentPulseInfo ? "flock-card-comment-pulse" : ""
                      }`}
                    >
                      {/* ACTIVE COMMENT ACOUSTIC RIPPLE OVERLAY */}
                      {commentRipples.length > 0 && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
                        >
                          {commentRipples.map((ripple) => (
                            <React.Fragment key={ripple.id}>
                              {[0, 0.18, 0.36].map((delay) => (
                                <span
                                  key={delay}
                                  className="flock-sound-wave-ring absolute right-7 top-7 h-16 w-16 rounded-full border-2"
                                  style={
                                    {
                                      borderColor: ripple.colorHex,
                                      "--ring-delay": `${delay}s`,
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
                                className="flock-sound-eq-bar w-[2px] rounded-full"
                                style={
                                  {
                                    height: `${barIdx % 2 === 0 ? 10 : 7}px`,
                                    backgroundColor:
                                      commentRipples[commentRipples.length - 1]?.colorHex ??
                                      "var(--room-accent)",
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
                          slug={view.slug}
                          attachments={root.attachments}
                          mediaToken={view.mediaToken}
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
                                disabled={!view.votingEnabled || view.isFrozen}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleLocalLike(opt, root.id);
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
                              disabled={!view.votingEnabled || view.isFrozen}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleLocalLike(root, root.id);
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
                                {metrics.totalLikes}
                              </span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDrawerThreadId(root.id);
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
                })}
              </div>

              {/* EARLIER (QUIETER) POSTS */}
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
                    {emberThreads.map(({ thread, metrics }) => {
                      const root = thread.root;
                      const authorColor = getAuthorColor(root.colorId);
                      return (
                        <div
                          key={root.id}
                          onClick={() => setDrawerThreadId(root.id)}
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
                          {view.votingEnabled && !view.isFrozen && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleLocalLike(root, root.id);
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
                              <span className="font-mono-code tabular-nums">
                                {metrics.totalLikes}
                              </span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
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
              pulseItems.map((item) => {
                const color = getAuthorColor(item.colorId);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDrawerThreadId(item.threadRootId)}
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
                          </strong>{" "}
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
              })
            )}
          </div>
        </aside>
      </div>

      {/* =================================================================== */}
      {/* SLIDE-OVER THREAD FOCUS DRAWER                                      */}
      {/* =================================================================== */}
      {drawerThreadId && focusedDrawerThread && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            aria-hidden="true"
            onClick={() => setDrawerThreadId(null)}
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
                {focusedDrawerMetrics && focusedDrawerMetrics.uniqueAuthorsCount > 0 && (
                  <span className="font-mono-code text-[11px] tabular-nums text-[var(--ink-muted)]">
                    ·{" "}
                    {isZh
                      ? `${focusedDrawerMetrics.uniqueAuthorsCount} 位成员`
                      : `${focusedDrawerMetrics.uniqueAuthorsCount} ${focusedDrawerMetrics.uniqueAuthorsCount === 1 ? "member" : "members"}`}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <a
                  href={buildThreadPath(view.slug, focusedDrawerThread.root.id)}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                      return;
                    }
                    e.preventDefault();
                    const id = focusedDrawerThread.root.id;
                    setDrawerThreadId(null);
                    onExitFlockMode();
                    onOpenFullThread(id);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-hairline)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                  title={isZh ? "在完整时间线中打开" : "Open in full thread view"}
                >
                  <ExternalLink aria-hidden="true" className="size-3" />
                  <span>{isZh ? "完整页" : "Full view"}</span>
                </a>
                <button
                  type="button"
                  onClick={() => setDrawerThreadId(null)}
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
                    seed={focusedDrawerThread.root.authorId ?? focusedDrawerThread.root.id}
                    avatarId={focusedDrawerThread.root.avatarId ?? undefined}
                    isAgent={focusedDrawerThread.root.isAgent}
                    colorHex={getAuthorColor(focusedDrawerThread.root.colorId).hex}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: getAuthorColor(focusedDrawerThread.root.colorId).hex,
                        }}
                      />
                      <span className="truncate text-sm font-bold text-[var(--ink-primary)]">
                        {focusedDrawerThread.root.displayName}
                      </span>
                    </div>
                    <p className="font-mono-code text-[11px] text-[var(--ink-muted)]">
                      {formatRelativeTime(focusedDrawerThread.root.createdAt, tickNowMs)}
                    </p>
                  </div>
                </div>

                <RedlineText
                  originalContent={focusedDrawerThread.root.originalContent}
                  content={focusedDrawerThread.root.content}
                  mentions={mentionTargets}
                  className="!text-[15.5px] !leading-relaxed"
                />

                {focusedDrawerThread.root.attachments &&
                  focusedDrawerThread.root.attachments.length > 0 && (
                    <PostMediaGallery
                      slug={view.slug}
                      attachments={focusedDrawerThread.root.attachments}
                      mediaToken={view.mediaToken}
                      onOpenLightbox={onOpenLightbox}
                      isZh={isZh}
                    />
                  )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!view.votingEnabled || view.isFrozen}
                    onClick={() =>
                      handleLocalLike(focusedDrawerThread.root, focusedDrawerThread.root.id)
                    }
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition active:scale-95 ${
                      focusedDrawerThread.root.votedByMe
                        ? "border-rose-500/30 bg-rose-500/12 text-rose-600 dark:text-rose-400"
                        : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-rose-600"
                    }`}
                  >
                    <Heart
                      aria-hidden="true"
                      className={`size-3.5 ${focusedDrawerThread.root.votedByMe ? "fill-current" : ""}`}
                    />
                    <span className="font-mono-code tabular-nums">
                      {focusedDrawerThread.root.voteCount}
                    </span>
                  </button>
                </div>
              </div>

              {/* Replies */}
              <div className="border-t border-[var(--border-hairline)] pt-4">
                <p className="font-mono-code mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  {isZh
                    ? `评论 (${focusedDrawerThread.replies.length})`
                    : `Replies (${focusedDrawerThread.replies.length})`}
                </p>

                {focusedDrawerThread.replies.length === 0 ? (
                  <p className="text-xs text-[var(--ink-muted)]">
                    {isZh ? "还没有评论。" : "No replies yet."}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {focusedDrawerThread.replies.map((reply) => {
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
                              {view.votingEnabled && !view.isFrozen && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleLocalLike(reply, focusedDrawerThread.root.id)
                                  }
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

            {!view.isFrozen && (
              <form
                onSubmit={(e) => {
                  void handleDrawerReplySubmit(e);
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
      )}
    </div>
  );
}
