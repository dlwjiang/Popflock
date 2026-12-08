"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Flame,
  Heart,
  MessageCircle,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { FlockModeView } from "./FlockModeView";
import { getActiveTheme, toggleActiveTheme } from "@/lib/client-storage";
import {
  createInitialDemoSlots,
  DEMO_ME,
  DEMO_PERSONAS,
  pickDemoNewPostContent,
  pickDemoReplyContent,
  pickRandomPersona,
} from "@/lib/flock-demo-data";
import type { FlockThreadInput } from "@/lib/flock-mode";
import { useLocale } from "@/lib/i18n";
import { unlockJoinSoundAudio } from "@/lib/join-sound";
import { mentionTargetFromColorId, type MentionTarget } from "@/lib/mentions";
import { isPollOptionContent } from "@/lib/polls";
import { pruneDemoSlots } from "@/lib/room-sync";
import type { TypingPeer } from "@/lib/typing";
import {
  MAX_POST_LENGTH,
  MAX_SLOT_VOTERS,
  type PublicCacheView,
  type PublicSlotView,
  type PublicVoter,
} from "@/lib/types";

type DemoSpeed = "calm" | "busy" | "storm";

const SPEED_CONFIG: Record<
  DemoSpeed,
  { intervalMs: number; batchMin: number; batchMax: number; labelEn: string; labelZh: string }
> = {
  calm: { intervalMs: 2100, batchMin: 1, batchMax: 1, labelEn: "Calm 1×", labelZh: "平稳 1×" },
  busy: { intervalMs: 760, batchMin: 1, batchMax: 2, labelEn: "Busy 3×", labelZh: "活跃 3×" },
  storm: { intervalMs: 280, batchMin: 1, batchMax: 3, labelEn: "Storm 8×", labelZh: "风暴 8×" },
};

export function FlockDemoClient() {
  const router = useRouter();
  const { isZh } = useLocale();

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [joinSoundEnabled, setJoinSoundEnabled] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<DemoSpeed>("busy");
  const [eventCount, setEventCount] = useState(0);
  const [clockMs, setClockMs] = useState(() => Date.now());
  const [slots, setSlots] = useState<PublicSlotView[]>(() => createInitialDemoSlots(Date.now()));
  const [typingPeers, setTypingPeers] = useState<TypingPeer[]>([]);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeDraft, setComposeDraft] = useState("");

  const seqRef = useRef(1);
  const pendingReplyTimersRef = useRef<number[]>([]);
  const [isTabHidden, setIsTabHidden] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "hidden"
  );

  useEffect(() => {
    const onVisibilityChange = () => {
      const hidden = document.visibilityState === "hidden";
      setIsTabHidden(hidden);
      if (hidden) {
        // Cancel queued typing-to-reply timers while backgrounded so no burst piles up
        for (const id of pendingReplyTimersRef.current) window.clearTimeout(id);
        pendingReplyTimersRef.current = [];
        setTypingPeers([]);
      } else {
        setClockMs(Date.now());
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    setTheme(getActiveTheme());
  }, []);

  useEffect(() => {
    return () => {
      for (const id of pendingReplyTimersRef.current) window.clearTimeout(id);
      pendingReplyTimersRef.current = [];
    };
  }, []);

  // Expire transient typing peers cleanly
  useEffect(() => {
    if (typingPeers.length === 0) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setTypingPeers((prev) => {
        const kept = prev.filter((p) => p.expiresAt > now);
        return kept.length === prev.length ? prev : kept;
      });
    }, 400);
    return () => window.clearInterval(id);
  }, [typingPeers.length]);

  const applyLikeOnSlot = useCallback((slotId: string, voterCount = 1) => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    setSlots((prev) =>
      prev.map((slot) => {
        if (slot.id !== slotId) return slot;
        const addedVoters: PublicVoter[] = [];
        const addedAts: string[] = [];
        const usedIds = new Set<string>();
        for (let i = 0; i < voterCount; i++) {
          const persona = DEMO_PERSONAS[(seqRef.current++ + i) % DEMO_PERSONAS.length];
          const uniqueId = usedIds.has(persona.authorId)
            ? `${persona.authorId}-${seqRef.current}`
            : persona.authorId;
          usedIds.add(uniqueId);
          addedVoters.push({
            authorId: uniqueId,
            displayName: persona.displayName,
            colorId: persona.colorId,
            avatarId: persona.avatarId,
            isAgent: persona.isAgent,
            votedAt: nowIso,
          });
          addedAts.push(nowIso);
        }
        const existingFiltered = (slot.voters ?? []).filter((v) => !usedIds.has(v.authorId));
        return {
          ...slot,
          voteCount: slot.voteCount + voterCount,
          voters: [...addedVoters, ...existingFiltered].slice(0, MAX_SLOT_VOTERS),
          recentVoteAts: [...addedAts, ...(slot.recentVoteAts ?? [])].slice(0, 32),
          updatedAt: nowIso,
        };
      })
    );
    setClockMs(now);
    setEventCount((c) => c + voterCount);
  }, []);

  const scheduleMockReply = useCallback((rootId: string, immediate = false) => {
    const persona = pickRandomPersona();
    const seq = seqRef.current++;
    const content = pickDemoReplyContent(seq);

    const commitReply = () => {
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const replyId = `demo-live-rep-${seq}-${now}`;
      setTypingPeers((prev) =>
        prev.filter((p) => !(p.authorId === persona.authorId && p.rootId === rootId))
      );
      setSlots((prev) => {
        // Discard replies whose root was evicted from the bounded demo window
        if (!prev.some((s) => s.id === rootId && !s.parentId)) return prev;
        return pruneDemoSlots([
          ...prev,
          {
            id: replyId,
            authorId: persona.authorId,
            displayName: persona.displayName,
            colorId: persona.colorId,
            avatarId: persona.avatarId,
            content,
            originalContent: null,
            parentId: rootId,
            editedAt: null,
            isPublished: true,
            contentLength: content.length,
            isMasked: false,
            isMine: false,
            isHost: false,
            isAgent: persona.isAgent,
            isHidden: false,
            voteCount: 0,
            votedByMe: false,
            voters: [],
            recentVoteAts: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ]);
      });
      setClockMs(now);
      setEventCount((c) => c + 1);
    };

    if (immediate) {
      commitReply();
      return;
    }

    const now = Date.now();
    setTypingPeers((prev) => [
      ...prev.filter((p) => !(p.authorId === persona.authorId && p.rootId === rootId)),
      {
        authorId: persona.authorId,
        displayName: persona.displayName,
        colorId: persona.colorId,
        avatarId: persona.avatarId,
        parentId: rootId,
        rootId,
        expiresAt: now + 2200,
      },
    ]);

    const timerId = window.setTimeout(() => {
      pendingReplyTimersRef.current = pendingReplyTimersRef.current.filter((t) => t !== timerId);
      commitReply();
    }, 1100 + Math.round(Math.random() * 800));
    pendingReplyTimersRef.current.push(timerId);
  }, []);

  const spawnMockRootPost = useCallback(() => {
    const persona = pickRandomPersona();
    const seq = seqRef.current++;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const content = pickDemoNewPostContent(seq);
    const id = `demo-live-post-${seq}-${now}`;

    setSlots((prev) =>
      pruneDemoSlots([
        ...prev,
        {
          id,
          authorId: persona.authorId,
          displayName: persona.displayName,
          colorId: persona.colorId,
          avatarId: persona.avatarId,
          content,
          originalContent: null,
          parentId: null,
          editedAt: null,
          isPublished: true,
          contentLength: content.length,
          isMasked: false,
          isMine: false,
          isHost: false,
          isAgent: persona.isAgent,
          isHidden: false,
          voteCount: 0,
          votedByMe: false,
          voters: [],
          recentVoteAts: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ])
    );
    setClockMs(now);
    setEventCount((c) => c + 1);
  }, []);

  // Manual trigger: burst of likes on a random top thread (tests coalescing + heart cap)
  const triggerLikeBurst = useCallback(() => {
    const roots = slots.filter((s) => !s.parentId && !s.isHidden);
    if (roots.length === 0) return;
    const pick = roots[Math.floor(Math.random() * Math.min(roots.length, 6))];
    applyLikeOnSlot(pick.id, 6);
  }, [slots, applyLikeOnSlot]);

  // Manual trigger: immediate reply on a random top thread
  const triggerQuickReply = useCallback(() => {
    const roots = slots.filter((s) => !s.parentId && !s.isHidden);
    if (roots.length === 0) return;
    const pick = roots[Math.floor(Math.random() * Math.min(roots.length, 8))];
    scheduleMockReply(pick.id, true);
  }, [slots, scheduleMockReply]);

  // Manual trigger: revive an older settled thread with 2 replies + 3 likes
  const triggerReviveOld = useCallback(() => {
    const now = Date.now();
    const oldRoots = slots
      .filter((s) => !s.parentId && !s.isHidden)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    if (oldRoots.length === 0) return;
    const target =
      oldRoots.find((r) => now - Date.parse(r.createdAt) > 45 * 60_000) ?? oldRoots[0];
    applyLikeOnSlot(target.id, 3);
    scheduleMockReply(target.id, true);
    scheduleMockReply(target.id, false);
  }, [slots, applyLikeOnSlot, scheduleMockReply]);

  // Continuous mock live feed loop
  const slotsRef = useRef(slots);
  useEffect(() => {
    slotsRef.current = slots;
  }, [slots]);

  useEffect(() => {
    if (!playing || isTabHidden) return;
    const cfg = SPEED_CONFIG[speed];

    const runStep = () => {
      const current = slotsRef.current;
      const roots = current.filter((s) => !s.parentId && !s.isHidden);
      const pollOpts = current.filter((s) => Boolean(s.parentId) && isPollOptionContent(s.content));
      const replies = current.filter((s) => Boolean(s.parentId) && !isPollOptionContent(s.content));
      if (roots.length === 0) return;

      const batchSize =
        cfg.batchMin + Math.floor(Math.random() * (cfg.batchMax - cfg.batchMin + 1));

      for (let b = 0; b < batchSize; b++) {
        const roll = Math.random();
        if (roll < 0.44) {
          // Root like (skewed toward top/mid active threads, occasionally a burst of 2-3 in storm)
          const idx = Math.floor(Math.pow(Math.random(), 1.4) * Math.min(roots.length, 14));
          const target = roots[idx];
          const burst = speed === "storm" && Math.random() < 0.35 ? 3 : 1;
          applyLikeOnSlot(target.id, burst);
        } else if (roll < 0.62 && pollOpts.length > 0) {
          // Poll vote
          const opt = pollOpts[Math.floor(Math.random() * pollOpts.length)];
          applyLikeOnSlot(opt.id, 1);
        } else if (roll < 0.80) {
          // Comment/reply with realistic typing preview
          const idx = Math.floor(Math.pow(Math.random(), 1.3) * Math.min(roots.length, 12));
          scheduleMockReply(roots[idx].id, speed === "storm" && Math.random() < 0.5);
        } else if (roll < 0.89 && replies.length > 0) {
          // Reply like (tests subtle ripple without phantom root heart)
          const rep = replies[Math.floor(Math.random() * replies.length)];
          applyLikeOnSlot(rep.id, 1);
        } else if (roll < 0.96) {
          // Revive an older thread
          const oldest = [...roots].sort(
            (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
          );
          const pick = oldest[Math.floor(Math.random() * Math.min(oldest.length, 5))];
          applyLikeOnSlot(pick.id, 2);
          scheduleMockReply(pick.id, true);
        } else {
          // Fresh root post drop
          spawnMockRootPost();
        }
      }
    };

    const id = window.setInterval(runStep, cfg.intervalMs);
    return () => window.clearInterval(id);
  }, [playing, isTabHidden, speed, applyLikeOnSlot, scheduleMockReply, spawnMockRootPost]);

  const handleReset = useCallback(() => {
    for (const id of pendingReplyTimersRef.current) window.clearTimeout(id);
    pendingReplyTimersRef.current = [];
    const now = Date.now();
    setTypingPeers([]);
    setSlots(createInitialDemoSlots(now));
    setClockMs(now);
    setEventCount(0);
  }, []);

  // Local user interaction: Like / Poll vote
  const handleVote = useCallback((targetSlotId: string) => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    setSlots((prev) => {
      const target = prev.find((s) => s.id === targetSlotId);
      if (!target) return prev;
      const willVote = !target.votedByMe;
      const isPoll = Boolean(target.parentId && isPollOptionContent(target.content));

      return prev.map((slot) => {
        if (slot.id === targetSlotId) {
          const filtered = (slot.voters ?? []).filter((v) => v.authorId !== DEMO_ME.authorId);
          const nextVoters = willVote
            ? [{ ...DEMO_ME, votedAt: nowIso }, ...filtered].slice(0, MAX_SLOT_VOTERS)
            : filtered;
          const nextAts = willVote
            ? [nowIso, ...(slot.recentVoteAts ?? [])].slice(0, 32)
            : (slot.recentVoteAts ?? []).slice(1);
          return {
            ...slot,
            votedByMe: willVote,
            voteCount: Math.max(0, slot.voteCount + (willVote ? 1 : -1)),
            voters: nextVoters,
            recentVoteAts: nextAts,
            updatedAt: nowIso,
          };
        }
        // Clear sibling poll selection when switching poll option
        if (
          willVote &&
          isPoll &&
          slot.parentId === target.parentId &&
          isPollOptionContent(slot.content) &&
          slot.votedByMe
        ) {
          return {
            ...slot,
            votedByMe: false,
            voteCount: Math.max(0, slot.voteCount - 1),
            voters: (slot.voters ?? []).filter((v) => v.authorId !== DEMO_ME.authorId),
          };
        }
        return slot;
      });
    });
    setClockMs(now);
  }, []);

  // Local user interaction: Reply inside drawer
  const handleReplyToSlot = useCallback(async (parentId: string, content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return false;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const id = `demo-me-rep-${seqRef.current++}-${now}`;
    setSlots((prev) =>
      pruneDemoSlots([
        ...prev,
        {
          id,
          authorId: DEMO_ME.authorId,
          displayName: DEMO_ME.displayName,
          colorId: DEMO_ME.colorId,
          avatarId: DEMO_ME.avatarId,
          content: trimmed,
          originalContent: null,
          parentId,
          editedAt: null,
          isPublished: true,
          contentLength: trimmed.length,
          isMasked: false,
          isMine: true,
          isHost: false,
          isAgent: false,
          isHidden: false,
          voteCount: 0,
          votedByMe: false,
          voters: [],
          recentVoteAts: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ])
    );
    setClockMs(now);
    return true;
  }, []);

  const handleCreateRootPost = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = composeDraft.trim();
    if (!trimmed) return;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const id = `demo-me-post-${seqRef.current++}-${now}`;
    setSlots((prev) =>
      pruneDemoSlots([
        ...prev,
        {
          id,
          authorId: DEMO_ME.authorId,
          displayName: DEMO_ME.displayName,
          colorId: DEMO_ME.colorId,
          avatarId: DEMO_ME.avatarId,
          content: trimmed,
          originalContent: null,
          parentId: null,
          editedAt: null,
          isPublished: true,
          contentLength: trimmed.length,
          isMasked: false,
          isMine: true,
          isHost: false,
          isAgent: false,
          isHidden: false,
          voteCount: 0,
          votedByMe: false,
          voters: [],
          recentVoteAts: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ])
    );
    setComposeDraft("");
    setComposeOpen(false);
    setClockMs(now);
  };

  // Group slots into FlockThreadInput[] matching CacheRoom's structure
  const threads = useMemo<FlockThreadInput[]>(() => {
    const roots = slots.filter((s) => !s.parentId && s.isPublished && !s.isHidden);
    const pollMap = new Map<string, PublicSlotView[]>();
    const replyMap = new Map<string, PublicSlotView[]>();
    for (const s of slots) {
      if (!s.parentId || !s.isPublished || s.isHidden) continue;
      if (isPollOptionContent(s.content)) {
        const list = pollMap.get(s.parentId) ?? [];
        list.push(s);
        pollMap.set(s.parentId, list);
      } else {
        const list = replyMap.get(s.parentId) ?? [];
        list.push(s);
        replyMap.set(s.parentId, list);
      }
    }
    return roots.map((root) => ({
      root,
      pollOptions: pollMap.get(root.id) ?? [],
      replies: (replyMap.get(root.id) ?? []).sort(
        (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
      ),
    }));
  }, [slots]);

  const typingPeersByRootId = useMemo(() => {
    const map = new Map<string, TypingPeer[]>();
    for (const peer of typingPeers) {
      if (!peer.rootId) continue;
      const list = map.get(peer.rootId) ?? [];
      list.push(peer);
      map.set(peer.rootId, list);
    }
    return map;
  }, [typingPeers]);

  const mentionTargets = useMemo<MentionTarget[]>(
    () => [
      mentionTargetFromColorId(DEMO_ME.displayName, DEMO_ME.colorId),
      ...DEMO_PERSONAS.map((p) =>
        mentionTargetFromColorId(p.displayName, p.colorId)
      ),
    ],
    []
  );

  const mockView = useMemo<PublicCacheView>(() => {
    const nowIso = new Date(clockMs).toISOString();
    return {
      slug: "flock-demo",
      prompt: isZh
        ? "本地模拟群潮沙盒 · 可随时调节流速与触发突发事件"
        : "Interactive mock feed — test high live pressure, bursts, and revival",
      hasPin: false,
      isBlind: false,
      isFrozen: false,
      votingEnabled: true,
      maxVotesPerAuthor: 50,
      myVotesUsed: 0,
      isHost: false,
      mySlotId: DEMO_ME.authorId,
      me: {
        slotId: DEMO_ME.authorId,
        displayName: DEMO_ME.displayName,
        colorId: DEMO_ME.colorId,
        avatarId: DEMO_ME.avatarId,
        isHost: false,
        isAgent: false,
      },
      participantCount: DEMO_PERSONAS.length + 1,
      pinnedAiSummary: null,
      aiRecaps: [],
      aiCallsUsed: 0,
      aiCallsLimit: 3,
      expiresAt: new Date(clockMs + 24 * 60 * 60_000).toISOString(),
      createdAt: new Date(clockMs - 3 * 60 * 60_000).toISOString(),
      updatedAt: nowIso,
      storageMode: "local",
      aiConfigured: false,
      slots,
      hiddenCount: 0,
    };
  }, [clockMs, isZh, slots]);

  const handleToggleJoinSound = useCallback(() => {
    setJoinSoundEnabled((prev) => {
      const next = !prev;
      if (next) void unlockJoinSoundAudio();
      return next;
    });
  }, []);

  return (
    <div className="relative min-h-dvh bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <FlockModeView
        view={mockView}
        threads={threads}
        publishedPosts={slots}
        typingPeersByRootId={typingPeersByRootId}
        mentionTargets={mentionTargets}
        clockMs={clockMs}
        isZh={isZh}
        theme={theme}
        joinSoundEnabled={joinSoundEnabled}
        isDemoMode
        onToggleTheme={() => setTheme(toggleActiveTheme())}
        onToggleJoinSound={handleToggleJoinSound}
        onExitFlockMode={() => router.push("/")}
        onOpenCompose={() => setComposeOpen(true)}
        onOpenShare={() => {
          if (typeof navigator !== "undefined" && navigator.clipboard) {
            void navigator.clipboard.writeText(window.location.href);
          }
        }}
        onVote={handleVote}
        onReplyToSlot={handleReplyToSlot}
        onOpenFullThread={() => {}}
        onOpenLightbox={() => {}}
      />

      {/* FLOATING MOCK FEED TRANSPORT DOCK */}
      <div
        role="region"
        aria-label={isZh ? "模拟数据源控制器" : "Mock feed playback controls"}
        className="fixed bottom-4 left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-[780px] -translate-x-1/2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)]/95 px-3 py-2 shadow-[0_14px_38px_-12px_rgba(0,0,0,0.28)] backdrop-blur-md">
          {/* Play/Pause + Speed */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-95"
            >
              {playing ? (
                <>
                  <Pause aria-hidden="true" className="size-3.5" />
                  <span>{isZh ? "暂停" : "Pause"}</span>
                </>
              ) : (
                <>
                  <Play aria-hidden="true" className="size-3.5" />
                  <span>{isZh ? "播放" : "Play"}</span>
                </>
              )}
            </button>

            <div className="inline-flex rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5">
              {(["calm", "busy", "storm"] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setSpeed(tier)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    speed === tier
                      ? "bg-[var(--bg-card)] text-[var(--ink-primary)] shadow-xs"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {isZh ? SPEED_CONFIG[tier].labelZh : SPEED_CONFIG[tier].labelEn}
                </button>
              ))}
            </div>
          </div>

          {/* One-click burst injectors */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={triggerLikeBurst}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-95"
              title={isZh ? "向热门帖注入 6 个并发点赞" : "Inject 6 simultaneous likes on a top card"}
            >
              <Heart aria-hidden="true" className="size-3 text-rose-500" />
              <span>{isZh ? "+6 点赞" : "+6 Likes"}</span>
            </button>

            <button
              type="button"
              onClick={triggerQuickReply}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-95"
              title={isZh ? "触发一条即时评论" : "Inject a live reply"}
            >
              <MessageCircle aria-hidden="true" className="size-3" />
              <span>{isZh ? "+评论" : "+Reply"}</span>
            </button>

            <button
              type="button"
              onClick={triggerReviveOld}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-95"
              title={isZh ? "唤醒一条较早动态回到舞台" : "Revive an older Earlier post back onto the stage"}
            >
              <Flame aria-hidden="true" className="size-3 text-emerald-600 dark:text-emerald-400" />
              <span>{isZh ? "+复活老帖" : "+Revive"}</span>
            </button>

            <button
              type="button"
              onClick={spawnMockRootPost}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-95"
              title={isZh ? "发布一条新的模拟帖子" : "Drop a fresh mock post"}
            >
              <Sparkles aria-hidden="true" className="size-3" />
              <span>{isZh ? "+新帖" : "+Drop"}</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              aria-label={isZh ? "重置模拟房间" : "Reset mock room"}
              title={isZh ? "重置模拟房间" : "Reset mock room"}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-95"
            >
              <RotateCcw aria-hidden="true" className="size-3" />
            </button>

            <span className="font-mono-code hidden pl-1 text-[10.5px] tabular-nums text-[var(--ink-muted)] sm:inline">
              {eventCount} {isZh ? "事件" : "ev"}
            </span>
          </div>
        </div>
      </div>

      {/* LIGHTWEIGHT MOCK COMPOSE MODAL */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            aria-hidden="true"
            onClick={() => setComposeOpen(false)}
            className="fixed inset-0 bg-black/35 backdrop-blur-[2px]"
          />
          <form
            onSubmit={handleCreateRootPost}
            className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2">
              <span className="text-sm font-semibold text-[var(--ink-primary)]">
                {isZh ? "发布模拟新帖" : "Drop a mock post"}
              </span>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                aria-label={isZh ? "关闭" : "Close"}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
            <textarea
              rows={3}
              autoFocus
              maxLength={MAX_POST_LENGTH}
              value={composeDraft}
              onChange={(e) => setComposeDraft(e.target.value)}
              placeholder={
                isZh
                  ? "写点什么看看它如何落入当前群潮舞台…"
                  : "Write something and watch where it lands on the Flock stage…"
              }
              className="w-full resize-none rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
            />
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="rounded-full px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={!composeDraft.trim()}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-ink)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-40"
              >
                <Plus aria-hidden="true" className="size-3.5" />
                <span>{isZh ? "发布" : "Post"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
