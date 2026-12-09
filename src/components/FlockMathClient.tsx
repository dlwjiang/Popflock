"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  AudioLines,
  Crown,
  Flame,
  Gauge,
  Moon,
  Music,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Zap,
} from "lucide-react";
import { AuthControls } from "./AuthControls";
import { BrandMark } from "./BrandMark";
import { FlockMusicMathSection } from "./FlockMusicMathSection";
import {
  AntiSpamStaircase,
  AutoPaceCurveChart,
  CrowdBreadthChart,
  CrownMoatGauge,
  EnergyRaceChart,
  StayingHalfLifeChart,
  type EnergyRacePoint,
} from "./FlockMathCharts";
import {
  MathDisplay,
  MFn,
  MFrac,
  MGroup,
  MOp,
  MPow,
  MSqrt,
  MSum,
  MTerm,
  MVar,
} from "./MathTypeset";
import { getActiveTheme, toggleActiveTheme } from "@/lib/client-storage";
import {
  computeFlockThreadMetrics,
  resolveFlockPaceParams,
  type FlockPace,
  type FlockThreadInput,
  type FlockThreadState,
} from "@/lib/flock-mode";
import { LocaleToggle, useLocale } from "@/lib/i18n";
import type { PublicSlotView, PublicVoter } from "@/lib/types";

type FixedPace = Exclude<FlockPace, "auto">;

const SIM_BASE_MS = 1_750_000_000_000;

function makeSimSlot(overrides: Partial<PublicSlotView> & { id: string }): PublicSlotView {
  return {
    id: overrides.id,
    displayName: overrides.displayName ?? "Member",
    colorId: overrides.colorId ?? "terracotta",
    content: overrides.content ?? "Simulated post",
    contentLength: (overrides.content ?? "Simulated post").length,
    originalContent: null,
    editedAt: null,
    isPublished: true,
    isMasked: false,
    isHidden: false,
    isAgent: false,
    isHost: false,
    authorId: overrides.authorId ?? overrides.id,
    avatarId: null,
    parentId: overrides.parentId ?? null,
    createdAt: overrides.createdAt ?? new Date(SIM_BASE_MS).toISOString(),
    updatedAt: overrides.createdAt ?? new Date(SIM_BASE_MS).toISOString(),
    voteCount: overrides.voteCount ?? 0,
    votedByMe: false,
    voters: overrides.voters ?? [],
    recentVoteAts: overrides.recentVoteAts,
    agentStatus: undefined,
    attachments: [],
    isMine: false,
  };
}

function buildSimulatedThread(opts: {
  postAgeMin: number;
  idleAgeMin: number;
  likes: number;
  communityReplies: number;
  selfReplies: number;
  pollVotes: number;
  liveTypingCount: number;
}): FlockThreadInput {
  const effectiveIdle = Math.min(opts.idleAgeMin, opts.postAgeMin);
  const rootCreatedMs = SIM_BASE_MS - opts.postAgeMin * 60_000;
  const latestActivityMs = SIM_BASE_MS - effectiveIdle * 60_000;

  const likeTimestamps: string[] = [];
  const likeVoters: PublicVoter[] = [];
  for (let i = 0; i < opts.likes; i++) {
    const frac = opts.likes === 1 ? 1 : i / (opts.likes - 1);
    const ts = Math.round(rootCreatedMs + (latestActivityMs - rootCreatedMs) * frac);
    const iso = new Date(ts).toISOString();
    likeTimestamps.push(iso);
    likeVoters.push({
      authorId: `liker-${i + 1}`,
      displayName: `Liker ${i + 1}`,
      colorId: "slate",
      avatarId: null,
      isAgent: false,
      votedAt: iso,
    });
  }
  likeTimestamps.reverse();
  likeVoters.reverse();

  const root = makeSimSlot({
    id: "sim-root",
    authorId: "author-root",
    createdAt: new Date(rootCreatedMs).toISOString(),
    voteCount: opts.likes,
    voters: likeVoters,
    recentVoteAts: likeTimestamps,
  });

  const replies: PublicSlotView[] = [];
  const totalReplies = opts.communityReplies + opts.selfReplies;
  for (let i = 0; i < opts.communityReplies; i++) {
    const frac = totalReplies === 1 ? 1 : (i + 1) / totalReplies;
    const ts = Math.round(rootCreatedMs + (latestActivityMs - rootCreatedMs) * frac);
    replies.push(
      makeSimSlot({
        id: `sim-reply-${i + 1}`,
        parentId: "sim-root",
        authorId: `replier-${i + 1}`,
        createdAt: new Date(ts).toISOString(),
      })
    );
  }
  for (let i = 0; i < opts.selfReplies; i++) {
    const frac = totalReplies === 1 ? 1 : (opts.communityReplies + i + 1) / totalReplies;
    const ts = Math.round(rootCreatedMs + (latestActivityMs - rootCreatedMs) * frac);
    replies.push(
      makeSimSlot({
        id: `sim-self-${i + 1}`,
        parentId: "sim-root",
        authorId: "author-root",
        createdAt: new Date(ts).toISOString(),
      })
    );
  }

  const pollOptions: PublicSlotView[] = [];
  if (opts.pollVotes > 0) {
    const pollTimes: string[] = [];
    const pollVoters: PublicVoter[] = [];
    for (let i = 0; i < opts.pollVotes; i++) {
      const frac = opts.pollVotes === 1 ? 1 : i / (opts.pollVotes - 1);
      const ts = Math.round(rootCreatedMs + (latestActivityMs - rootCreatedMs) * frac);
      const iso = new Date(ts).toISOString();
      pollTimes.push(iso);
      pollVoters.push({
        authorId: `poll-voter-${i + 1}`,
        displayName: `Voter ${i + 1}`,
        colorId: "teal",
        avatarId: null,
        isAgent: false,
        votedAt: iso,
      });
    }
    pollOptions.push(
      makeSimSlot({
        id: "sim-poll-1",
        parentId: "sim-root",
        authorId: "author-root",
        content: "[[poll-option]] Option A",
        createdAt: new Date(rootCreatedMs).toISOString(),
        voteCount: opts.pollVotes,
        voters: pollVoters.reverse(),
        recentVoteAts: pollTimes.reverse(),
      })
    );
  }

  return {
    root,
    pollOptions,
    replies,
    liveTypingCount: opts.liveTypingCount,
  };
}

function getStateMeta(state: FlockThreadState, isZh: boolean) {
  switch (state) {
    case "revived":
      return {
        label: isZh ? "复活 (revived)" : "Revived",
        desc: isZh
          ? "老帖收到密集新互动，立即重回主舞台"
          : "An older thread caught a fresh spark and leaped right back onto the stage!",
        dotClass: "bg-[var(--math-sage-stroke)]",
        pillClass:
          "border-[var(--math-sage-border)] bg-[var(--math-sage-bg)] text-[var(--math-sage)]",
      };
    case "surging":
      return {
        label: isZh ? "飙升 (surging)" : "Surging",
        desc: isZh
          ? "短期热度 H(t) ≥ 3.6，处于高动量爆发期"
          : "Fast heat H(t) ≥ 3.6 — riding a wave of live momentum!",
        dotClass: "bg-[var(--math-ochre-stroke)]",
        pillClass:
          "border-[var(--math-ochre-border)] bg-[var(--math-ochre-bg)] text-[var(--math-ochre)]",
      };
    case "steady":
      return {
        label: isZh ? "稳健 (steady)" : "Steady",
        desc: isZh
          ? "持久力 S(t) ≥ 1.75 或总能量 E ≥ 2.5，靠高人气稳居前列"
          : "Staying power S(t) ≥ 1.75 or E ≥ 2.5 — glowing brightly from crowd love.",
        dotClass: "bg-[var(--math-cerulean-stroke)]",
        pillClass:
          "border-[var(--math-cerulean-border)] bg-[var(--math-cerulean-bg)] text-[var(--math-cerulean)]",
      };
    case "cooling":
      return {
        label: isZh ? "冷却中 (cooling)" : "Cooling",
        desc: isZh
          ? "能量介于 1.3 与 2.5 之间，正在自然回落"
          : "Energy between 1.3 and 2.5 — gently gliding down to make room.",
        dotClass: "bg-[var(--math-plum-stroke)]",
        pillClass:
          "border-[var(--math-plum-border)] bg-[var(--math-plum-bg)] text-[var(--math-plum)]",
      };
    case "ember":
    default:
      return {
        label: isZh ? "余烬 (ember)" : "Ember",
        desc: isZh
          ? "总能量 E < 1.3，进入下方“较早动态”区（点赞或回复可随时唤醒）"
          : "Energy E < 1.3 — resting in Earlier posts until a new spark wakes it up.",
        dotClass: "bg-[var(--math-slate)]",
        pillClass:
          "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]",
      };
  }
}

export function FlockMathClient() {
  const { isZh } = useLocale();
  const [theme, setTheme] = useState<"light" | "dark">("light");

  // Interactive simulator state
  const [pace, setPace] = useState<FixedPace>("normal");
  const [postAgeMin, setPostAgeMin] = useState(25);
  const [idleAgeMin, setIdleAgeMin] = useState(4);
  const [likes, setLikes] = useState(6);
  const [communityReplies, setCommunityReplies] = useState(3);
  const [selfReplies, setSelfReplies] = useState(0);
  const [pollVotes, setPollVotes] = useState(2);
  const [liveTypingCount, setLiveTypingCount] = useState(0);

  // Interactive toys for Auto-Pace & Hysteresis Crown Moat
  const [medianGapMin, setMedianGapMin] = useState(5.5);
  const [challengerEnergy, setChallengerEnergy] = useState(11.1);

  useEffect(() => {
    setTheme(getActiveTheme());
  }, []);

  const handleToggleTheme = () => {
    setTheme(toggleActiveTheme());
  };

  const paceParams = useMemo(() => resolveFlockPaceParams([], pace, SIM_BASE_MS), [pace]);

  const simMetrics = useMemo(() => {
    const thread = buildSimulatedThread({
      postAgeMin,
      idleAgeMin,
      likes,
      communityReplies,
      selfReplies,
      pollVotes,
      liveTypingCount,
    });
    return computeFlockThreadMetrics(thread, SIM_BASE_MS, paceParams);
  }, [
    postAgeMin,
    idleAgeMin,
    likes,
    communityReplies,
    selfReplies,
    pollVotes,
    liveTypingCount,
    paceParams,
  ]);

  const stayingContribution = paceParams.beta * simMetrics.stayingPower;
  const heatSharePct =
    simMetrics.energy > 0.001
      ? Math.round((simMetrics.heat / simMetrics.energy) * 100)
      : 50;
  const staySharePct = 100 - heatSharePct;

  // Build 3 comparison trajectories over 0..120 min with area fills + revival spike marker
  const decayCurves = useMemo(() => {
    const horizonMin = 120;
    const steps = 60;

    const quietThread = buildSimulatedThread({
      postAgeMin: 0,
      idleAgeMin: 0,
      likes: 0,
      communityReplies: 0,
      selfReplies: 0,
      pollVotes: 0,
      liveTypingCount: 0,
    });

    const popularThread = buildSimulatedThread({
      postAgeMin: 0,
      idleAgeMin: 0,
      likes: 12,
      communityReplies: 5,
      selfReplies: 0,
      pollVotes: 4,
      liveTypingCount: 0,
    });

    const revivedRootMs = SIM_BASE_MS;
    const reviveEventMs = SIM_BASE_MS + 60 * 60_000;
    const reviveIso = new Date(reviveEventMs).toISOString();
    const revivedThread: FlockThreadInput = {
      root: makeSimSlot({
        id: "rev-root",
        authorId: "rev-author",
        createdAt: new Date(revivedRootMs).toISOString(),
        voteCount: 3,
        recentVoteAts: [reviveIso, reviveIso, reviveIso],
        voters: [1, 2, 3].map((i) => ({
          authorId: `rev-liker-${i}`,
          displayName: `Liker ${i}`,
          colorId: "slate",
          avatarId: null,
          isAgent: false,
          votedAt: reviveIso,
        })),
      }),
      pollOptions: [],
      replies: [1, 2].map((i) =>
        makeSimSlot({
          id: `rev-reply-${i}`,
          parentId: "rev-root",
          authorId: `rev-replier-${i}`,
          createdAt: reviveIso,
        })
      ),
    };

    const points: EnergyRacePoint[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = (horizonMin * i) / steps;
      const evalMs = SIM_BASE_MS + t * 60_000;
      const quiet = computeFlockThreadMetrics(quietThread, evalMs, paceParams).energy;
      const popular = computeFlockThreadMetrics(popularThread, evalMs, paceParams).energy;

      if (t === 60) {
        // Insert exact pre-revival point so the 60m revival spike rises vertically without slant
        points.push({ t: 59.95, quiet, popular, revived: quiet });
      }
      const revInput = t < 60 ? quietThread : revivedThread;
      const revived = computeFlockThreadMetrics(revInput, evalMs, paceParams).energy;
      points.push({ t, quiet, popular, revived });
    }

    const maxE = Math.max(
      10,
      ...points.map((p) => Math.max(p.quiet, p.popular, p.revived))
    );

    return { points, maxE };
  }, [paceParams]);

  // Auto-pace live interactive calculation
  const computedTauFast = Math.min(90, Math.max(6, Math.round(3.2 * medianGapMin)));
  const computedTauBase = Math.round(1.25 * computedTauFast);
  const autoPaceZone =
    computedTauFast <= 12
      ? {
          name: isZh ? "现场高速 (Live)" : "Live Rush",
          badge:
            "bg-[var(--math-terracotta-bg)] text-[var(--math-terracotta)] border-[var(--math-terracotta-border)]",
        }
      : computedTauFast <= 32
        ? {
            name: isZh ? "日常节奏 (Normal)" : "Workshop Flow",
            badge:
              "bg-[var(--math-cerulean-bg)] text-[var(--math-cerulean)] border-[var(--math-cerulean-border)]",
          }
        : {
            name: isZh ? "多日慢聊 (Slow)" : "Multi-Day Lounge",
            badge:
              "bg-[var(--math-sage-bg)] text-[var(--math-sage)] border-[var(--math-sage-border)]",
          };

  const applyPreset = (preset: "fresh" | "viral" | "revived" | "spam") => {
    if (preset === "fresh") {
      setPostAgeMin(2);
      setIdleAgeMin(1);
      setLikes(1);
      setCommunityReplies(0);
      setSelfReplies(0);
      setPollVotes(0);
      setLiveTypingCount(0);
    } else if (preset === "viral") {
      setPostAgeMin(55);
      setIdleAgeMin(18);
      setLikes(18);
      setCommunityReplies(7);
      setSelfReplies(0);
      setPollVotes(6);
      setLiveTypingCount(0);
    } else if (preset === "revived") {
      setPostAgeMin(70);
      setIdleAgeMin(1);
      setLikes(3);
      setCommunityReplies(2);
      setSelfReplies(0);
      setPollVotes(0);
      setLiveTypingCount(1);
    } else if (preset === "spam") {
      setPostAgeMin(10);
      setIdleAgeMin(1);
      setLikes(0);
      setCommunityReplies(0);
      setSelfReplies(8);
      setPollVotes(0);
      setLiveTypingCount(0);
    }
  };

  const stateMeta = getStateMeta(simMetrics.state, isZh);

  const toc = [
    { id: "core-equation", label: isZh ? "01 核心公式" : "01 Core equation", dot: "bg-[var(--math-ochre-stroke)]" },
    { id: "simulator", label: isZh ? "02 实时实验台" : "02 Live playground", dot: "bg-[var(--math-terracotta-stroke)]" },
    { id: "event-weights", label: isZh ? "03 权重与防刷屏" : "03 Weights & anti-spam", dot: "bg-[var(--math-plum-stroke)]" },
    { id: "staying-power", label: isZh ? "04 持久力与复活" : "04 Staying & revival", dot: "bg-[var(--math-sage-stroke)]" },
    { id: "auto-pace", label: isZh ? "05 自适应节奏" : "05 Room heartbeat", dot: "bg-[var(--math-cerulean-stroke)]" },
    { id: "stage-layout", label: isZh ? "06 舞台与护城河" : "06 Stage & crown moat", dot: "bg-[var(--math-ochre-stroke)]" },
    { id: "crowd-music", label: isZh ? "07 群潮声景数学" : "07 Crowd music", dot: "bg-[var(--math-sage-stroke)]" },
  ];

  const weightBars = [
    {
      name: isZh ? "发布新帖 (create)" : "New drop (create)",
      weight: 3.0,
      color: "bg-[var(--math-cerulean-stroke)]",
      note: isZh ? "自带初速度，保证刚发的内容立即亮相" : "Initial launch boost so new voices land on stage",
    },
    {
      name: isZh ? "他人回复 (reply)" : "Community reply",
      weight: 2.5,
      color: "bg-[var(--math-ochre-stroke)]",
      note: isZh ? "最强的真实对话信号，迅速点燃热度" : "Strongest conversation spark — heats threads fast",
    },
    {
      name: isZh ? "点赞 (like)" : "Like",
      weight: 1.0,
      color: "bg-[var(--math-terracotta-stroke)]",
      note: isZh ? "轻盈共鸣，累积后既加火又拉长寿命" : "Lightweight cheer that adds heat & stretches staying power",
    },
    {
      name: isZh ? "投票 (poll)" : "Poll vote",
      weight: 0.8,
      color: "bg-[var(--math-sage-stroke)]",
      note: isZh ? "低门槛表态，温和推动卡片上浮" : "Low-friction participation that gently lifts a survey",
    },
    {
      name: isZh ? "实质修订 (edit)" : "Redline edit (>15s)",
      weight: 0.65,
      color: "bg-[var(--math-plum-stroke)]",
      note: isZh ? "仅在发布 15 秒后的修改给予轻微曝光" : "Small nudge for thoughtful updates after 15 seconds",
    },
    {
      name: isZh ? "作者自回复 (self)" : "Author self-reply",
      weight: 0.55,
      color: "bg-[var(--math-slate)]",
      note: isZh ? "能补充上下文，但无法靠自言自语刷榜" : "Lets you add context without gaming rank by monologuing",
    },
  ];

  const moatThreshold = 11.8;
  const challengerDethrones = challengerEnergy > moatThreshold;

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/85 backdrop-blur-md">
        <nav
          aria-label={isZh ? "主导航" : "Primary"}
          className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-4 sm:h-16 sm:px-8"
        >
          <Link href="/" className="flex items-center gap-2.5">
            <BrandMark size={26} />
            <span className="text-sm font-semibold tracking-tight">Popflock</span>
          </Link>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/"
              className="hidden h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:inline-flex"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{isZh ? "首页" : "Home"}</span>
            </Link>
            <Link
              href="/flockDemo"
              className="hidden h-8 items-center rounded-full px-2.5 text-xs font-medium text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:inline-flex"
            >
              {isZh ? "模拟实测" : "Live mock"}
            </Link>
            <Link
              href="/pricing"
              className="hidden h-8 items-center rounded-full px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:inline-flex"
            >
              {isZh ? "定价" : "Pricing"}
            </Link>
            <LocaleToggle />
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={isZh ? "切换明暗主题" : "Toggle color theme"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)]"
            >
              {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
            <AuthControls />
          </div>
        </nav>
      </header>

      <main className="flex-1">
        {/* Editorial Hero */}
        <section className="relative overflow-hidden border-b border-[var(--border-hairline)] py-12 sm:py-16">
          <div
            aria-hidden="true"
            className="landing-dot-grid pointer-events-none absolute inset-0 -z-10 opacity-25 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_20%,#000_25%,transparent_100%)]"
          />

          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-1 text-[11px] font-semibold text-[var(--ink-secondary)]">
                <AudioLines className="size-3.5 text-[var(--math-ochre)]" />
                <span className="font-mono-code text-[var(--ink-primary)]">/flockMath</span>
              </span>
              <Link
                href="/flockDemo"
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--math-sage-border)] bg-[var(--math-sage-bg)] px-3 py-1 text-[11px] font-semibold text-[var(--math-sage)] transition hover:border-[var(--math-sage)]/45"
              >
                <Sparkles className="size-3" />
                {isZh ? "去 /flockDemo 实测模拟群潮 →" : "Try it live in /flockDemo →"}
              </Link>
            </div>

            <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-[var(--ink-primary)] sm:text-4xl">
              {isZh ? "Flock Mode 数学与声景图鉴" : "The Visual Math & Music of Flock Mode"}
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-[var(--ink-secondary)] sm:text-base">
              {isZh
                ? "没有神秘黑盒。Flock Mode 把讨论的热度想象成「萤火虫火花 + 温暖余烬」，把实时音效写成一首「绝不跑调的五声风铃曲」。拖一拖滑块、点一点琴键，亲眼看见公式怎么活起来！"
                : "No secret black-box algorithm. Flock Mode models live conversations like firefly sparks + glowing embers, and turns crowd activity into a consonant pentatonic wind chime. Drag the sliders and tap the musical notes to watch the math come alive!"}
            </p>

            {/* Quick TOC */}
            <div className="mt-6 flex flex-wrap gap-2">
              {toc.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${item.dot}`} />
                  {item.label}
                </a>
              ))}
            </div>
          </div>
        </section>

        <div className="mx-auto max-w-7xl space-y-14 px-5 py-10 sm:px-8 sm:py-14">
          {/* ================================================================= */}
          {/* 01. CORE EQUATION                                                 */}
          {/* ================================================================= */}
          <section id="core-equation" className="scroll-mt-24 space-y-5">
            <div>
              <p className="font-mono-code inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                <Flame className="size-3.5 text-[var(--math-ochre)]" />
                01 · {isZh ? "核心模型" : "Core Model"}
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                {isZh
                  ? "每一张卡片，都由「快火花」和「慢余烬」驱动"
                  : "Every Card Runs on Fast Sparks + Glowing Embers"}
              </h2>
            </div>

            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-5">
              {/* Main Color-Coded Typeset Equation */}
              <MathDisplay size="xl">
                <MTerm color="neutral" caption={isZh ? "总能量" : "total energy"} soft>
                  <MVar>E</MVar>
                  <MGroup>
                    <MVar>t</MVar>
                  </MGroup>
                </MTerm>
                <MOp>=</MOp>
                <MTerm color="amber" caption={isZh ? "快速火花" : "fast sparks"} soft>
                  <MVar>H</MVar>
                  <MGroup>
                    <MVar>t</MVar>
                  </MGroup>
                </MTerm>
                <MOp>+</MOp>
                <MTerm color="sky" caption={isZh ? "温暖余烬" : "long memory"} soft>
                  <MVar italic={false}>β</MVar>
                  <MOp>·</MOp>
                  <MVar>S</MVar>
                  <MGroup>
                    <MVar>t</MVar>
                  </MGroup>
                </MTerm>
              </MathDisplay>

              {/* Two Expanded Formula Cards */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.32fr)_minmax(0,0.68fr)]">
                {/* H(t) */}
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
                      <Zap className="size-4 text-[var(--math-ochre)]" />
                      {isZh ? "快速脉冲热度 H(t)" : "Fast Impulse Heat H(t)"}
                    </h3>
                    <span className="font-mono-code rounded-full border border-[var(--math-ochre-border)] bg-[var(--math-ochre-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--math-ochre)]">
                      Hawkes decay
                    </span>
                  </div>

                  <MathDisplay size="sm">
                    <MTerm color="amber">
                      <MVar>H</MVar>
                    </MTerm>
                    <MOp>=</MOp>
                    <MTerm color="emerald">
                      <MVar>B</MVar>
                    </MTerm>
                    <MOp>·</MOp>
                    <MGroup left="[" right="]" tall>
                      <MSum lower="i=1" upper="N" />
                      <MTerm color="rose">
                        <MFrac
                          num={<MVar sub="i">w</MVar>}
                          den={
                            <MSqrt>
                              <MVar sub="i">n</MVar>
                            </MSqrt>
                          }
                          compact
                        />
                      </MTerm>
                      <MOp>·</MOp>
                      <MTerm color="violet">
                        <MPow
                          base={<span>2</span>}
                          exp={
                            <MFrac
                              num={
                                <span>
                                  −<MVar sub="i">age</MVar>
                                </span>
                              }
                              den={<MVar sub="fast" italic={false}>τ</MVar>}
                              compact
                            />
                          }
                        />
                      </MTerm>
                      <MOp>+</MOp>
                      <MTerm color="neutral">
                        <MFn>min</MFn>
                        <MGroup>
                          1.2, 0.75<MVar sub="live">L</MVar>
                        </MGroup>
                      </MTerm>
                    </MGroup>
                  </MathDisplay>

                  <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                    {isZh
                      ? "每次发帖、回复、点赞、投票都从「自己发生的那一刻」开始半衰。所以 1 小时前的老帖只要此刻收到一条新回复，就会立刻迸发出全新的火花！"
                      : "Every reply, like, and poll vote starts its own mini countdown clock the instant it happens. That's why an hour-old post shoots up right away when someone drops a fresh reply!"}
                  </p>
                </div>

                {/* S(t) */}
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
                      <Sparkles className="size-4 text-[var(--math-cerulean)]" />
                      {isZh ? "人气拉伸持久力 S(t)" : "Stretched Staying Power S(t)"}
                    </h3>
                    <span className="font-mono-code rounded-full border border-[var(--math-cerulean-border)] bg-[var(--math-cerulean-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--math-cerulean)]">
                      β = 0.55–0.60
                    </span>
                  </div>

                  <MathDisplay size="sm">
                    <MTerm color="sky">
                      <MVar>S</MVar>
                    </MTerm>
                    <MOp>=</MOp>
                    <MTerm color="neutral">
                      <MFn>ln</MFn>
                      <MGroup>
                        1 + <MVar>M</MVar>
                      </MGroup>
                    </MTerm>
                    <MOp>·</MOp>
                    <MTerm color="emerald">
                      <MVar>B</MVar>
                    </MTerm>
                    <MOp>·</MOp>
                    <MTerm color="violet">
                      <MPow
                        base={<span>2</span>}
                        exp={
                          <MFrac
                            num={<span>−idle</span>}
                            den={
                              <span>
                                <MVar sub="stay" italic={false}>τ</MVar>(<MVar>M</MVar>)
                              </span>
                            }
                            compact
                          />
                        }
                      />
                    </MTerm>
                  </MathDisplay>

                  <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                    {isZh
                      ? "累积互动质量 M 越大，半衰期 τ_stay(M) 被拉得越长。就像篝火越旺，余烬越久不灭——高人气帖子会优雅停留，而无人问津的新帖很快礼貌退场。"
                      : "The more love a thread gathers (M), the slower its embers cool. Just like a bigger campfire glows longer, beloved threads linger gracefully while quiet drops step aside."}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* ================================================================= */}
          {/* 02. INTERACTIVE LIVE SIMULATOR + TRAJECTORY CHART                 */}
          {/* ================================================================= */}
          <section id="simulator" className="scroll-mt-24 space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="font-mono-code inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                  <Sparkles className="size-3.5 text-[var(--math-terracotta)]" />
                  02 · {isZh ? "交互实验台" : "Interactive Playground"}
                </p>
                <h2 className="mt-1 text-2xl font-bold tracking-tight">
                  {isZh ? "拉动滑块，实时试算线上公式" : "Play with the Real Engine Live"}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["fresh", isZh ? "✨ 刚发布" : "✨ Fresh drop"],
                    ["viral", isZh ? "🔥 高人气老帖" : "🔥 Crowd favorite"],
                    ["revived", isZh ? "⚡ 老帖复活" : "⚡ Revived"],
                    ["spam", isZh ? "🛡️ 单人刷8条" : "🛡️ Solo spam (8×)"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-1 text-[11.5px] font-semibold text-[var(--ink-secondary)] transition hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setPace("normal");
                    setPostAgeMin(25);
                    setIdleAgeMin(4);
                    setLikes(6);
                    setCommunityReplies(3);
                    setSelfReplies(0);
                    setPollVotes(2);
                    setLiveTypingCount(0);
                  }}
                  aria-label={isZh ? "重置参数" : "Reset simulator"}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-muted)] transition hover:text-[var(--ink-primary)]"
                >
                  <RotateCcw className="size-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] sm:p-6">
              {/* Color-Coded Sliders */}
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2 pb-1">
                  <span className="text-xs font-bold text-[var(--ink-secondary)]">
                    {isZh ? "房间节奏预设" : "Room Tempo Preset"}
                  </span>
                  <div className="inline-flex rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-xs">
                    {(["live", "normal", "slow"] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPace(p)}
                        className={`rounded-full px-3 py-1 text-[11.5px] font-semibold capitalize transition ${
                          pace === p
                            ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                            : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                {[
                  {
                    label: isZh ? "帖子发布时长 (postAge)" : "Post age",
                    value: postAgeMin,
                    display: `${postAgeMin}m`,
                    min: 0,
                    max: 120,
                    dot: "bg-[var(--math-plum-stroke)]",
                    onChange: (v: number) => {
                      setPostAgeMin(v);
                      if (idleAgeMin > v) setIdleAgeMin(v);
                    },
                  },
                  {
                    label: isZh ? "距最近互动 (idleAge)" : "Idle since last spark",
                    value: Math.min(idleAgeMin, postAgeMin),
                    display: `${Math.min(idleAgeMin, postAgeMin)}m`,
                    min: 0,
                    max: Math.max(1, postAgeMin),
                    dot: "bg-[var(--math-plum-stroke)]/60",
                    onChange: setIdleAgeMin,
                  },
                  {
                    label: isZh ? "点赞数 (w = 1.0)" : "Likes (w = 1.0)",
                    value: likes,
                    display: String(likes),
                    min: 0,
                    max: 30,
                    dot: "bg-[var(--math-terracotta-stroke)]",
                    onChange: setLikes,
                  },
                  {
                    label: isZh ? "他人回复数 (w = 2.5)" : "Community replies (w = 2.5)",
                    value: communityReplies,
                    display: String(communityReplies),
                    min: 0,
                    max: 15,
                    dot: "bg-[var(--math-ochre-stroke)]",
                    onChange: setCommunityReplies,
                  },
                  {
                    label: isZh ? "作者自回复 (w = 0.55 · 递减)" : "Author self-replies (damped)",
                    value: selfReplies,
                    display: String(selfReplies),
                    min: 0,
                    max: 12,
                    dot: "bg-[var(--math-slate)]",
                    onChange: setSelfReplies,
                  },
                  {
                    label: isZh ? "投票数 (w = 0.8)" : "Poll votes (w = 0.8)",
                    value: pollVotes,
                    display: String(pollVotes),
                    min: 0,
                    max: 20,
                    dot: "bg-[var(--math-sage-stroke)]",
                    onChange: setPollVotes,
                  },
                  {
                    label: isZh ? "正在输入 / AI 思考数" : "Live typers / AI thinking",
                    value: liveTypingCount,
                    display: String(liveTypingCount),
                    min: 0,
                    max: 3,
                    dot: "bg-[var(--math-cerulean-stroke)]",
                    onChange: setLiveTypingCount,
                  },
                ].map((ctrl) => (
                  <label key={ctrl.label} className="block space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)]">
                        <span className={`h-1.5 w-1.5 rounded-full ${ctrl.dot}`} />
                        {ctrl.label}
                      </span>
                      <span className="font-mono-code font-bold tabular-nums text-[var(--ink-primary)]">
                        {ctrl.display}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={ctrl.min}
                      max={ctrl.max}
                      value={ctrl.value}
                      onChange={(e) => ctrl.onChange(Number(e.target.value))}
                      className="w-full accent-[var(--ink-primary)]"
                    />
                  </label>
                ))}
              </div>

              {/* Live Readout + Energy Anatomy Bar */}
              <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-4 sm:p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      {isZh ? "实时能量仪表" : "Live Energy Gauge"}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${stateMeta.pillClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${stateMeta.dotClass}`} />
                      {stateMeta.label}
                    </span>
                  </div>

                  <div className="mt-3 flex items-baseline gap-2.5">
                    <span className="font-mono-code text-5xl font-extrabold tracking-tight tabular-nums text-[var(--ink-primary)]">
                      {simMetrics.energy.toFixed(2)}
                    </span>
                    <span className="text-xs font-medium text-[var(--ink-muted)]">
                      {isZh ? "群潮能量 E(t)" : "Flock Energy E(t)"}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
                    {stateMeta.desc}
                  </p>

                  {/* Segmented Visual Bar: Fast Heat vs Staying Power */}
                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold">
                      <span className="text-[var(--math-ochre)]">
                        {isZh ? "快火花" : "Fast Sparks"} {heatSharePct}%
                      </span>
                      <span className="text-[var(--math-cerulean)]">
                        {isZh ? "慢余烬" : "Long Memory"} {staySharePct}%
                      </span>
                    </div>
                    <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--bg-subtle)] p-0.5">
                      <div
                        style={{ width: `${heatSharePct}%` }}
                        className="h-full rounded-l-full bg-[var(--math-ochre-stroke)] transition-all duration-300"
                      />
                      <div
                        style={{ width: `${staySharePct}%` }}
                        className="h-full rounded-r-full bg-[var(--math-cerulean-stroke)] transition-all duration-300"
                      />
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-2.5">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--math-ochre-stroke)]" />
                        {isZh ? "快速热度 H(t)" : "Fast Heat H(t)"}
                      </div>
                      <div className="font-mono-code mt-0.5 text-lg font-bold tabular-nums text-[var(--ink-primary)]">
                        {simMetrics.heat.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-2.5">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--math-cerulean-stroke)]" />
                        {isZh ? "持久力 β·S(t)" : "Staying β·S(t)"}
                      </div>
                      <div className="font-mono-code mt-0.5 text-lg font-bold tabular-nums text-[var(--ink-primary)]">
                        {stayingContribution.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-2.5">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--math-plum-stroke)]" />
                        {isZh ? "拉伸半衰期 τ_stay" : "Stretched τ_stay"}
                      </div>
                      <div className="font-mono-code mt-0.5 text-lg font-bold tabular-nums text-[var(--ink-primary)]">
                        {Math.round(simMetrics.tauStayMin)}m
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-2.5">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--math-sage-stroke)]" />
                        {isZh ? "有效质量 M · 声音数" : "Mass M · Voices"}
                      </div>
                      <div className="font-mono-code mt-0.5 text-lg font-bold tabular-nums text-[var(--ink-primary)]">
                        {simMetrics.rawMass.toFixed(1)} · {simMetrics.uniqueAuthorsCount}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 border-t border-[var(--border-hairline)] pt-3 font-mono-code text-[11px] text-[var(--ink-muted)]">
                  τ_fast = {paceParams.tauFastMin}m · τ_base = {paceParams.tauBaseMin}m · α ={" "}
                  {paceParams.alpha} · β = {paceParams.beta}
                </div>
              </div>
            </div>

            {/* Upgraded Interactive Trajectory Chart */}
            <EnergyRaceChart
              points={decayCurves.points}
              maxE={decayCurves.maxE}
              paceLabel={pace}
              isZh={isZh}
            />
          </section>

          {/* ================================================================= */}
          {/* 03. EVENT WEIGHTS, ANTI-SPAM STAIRCASE & MULTI-VOICE BREADTH      */}
          {/* ================================================================= */}
          <section id="event-weights" className="scroll-mt-24 space-y-5">
            <div>
              <p className="font-mono-code inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                <ShieldCheck className="size-3.5 text-[var(--math-plum)]" />
                03 · {isZh ? "信号权重与防刷屏" : "Signal Weights & Anti-Spam"}
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                {isZh
                  ? "为什么大家齐声讨论，远胜一个人狂刷屏？"
                  : "Why Real Crowd Energy Beats Solo Spam Every Time"}
              </h2>
            </div>

            {/* Weight Horizontal Bar Chart */}
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                  {isZh ? "每种互动给卡片加多少能量？" : "How Much Energy Does Each Action Add?"}
                </h3>
                <span className="font-mono-code text-[11px] text-[var(--ink-muted)]">
                  base weight w
                </span>
              </div>

              <div className="space-y-3">
                {weightBars.map((item) => {
                  const pct = (item.weight / 3.0) * 100;
                  return (
                    <div key={item.name} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {item.name}
                        </span>
                        <span className="font-mono-code font-bold text-[var(--ink-primary)]">
                          +{item.weight.toFixed(2)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full ${item.color}`}
                        />
                      </div>
                      <p className="text-[11.5px] text-[var(--ink-secondary)]">{item.note}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Side-by-Side Visual Charts: Anti-Spam Damping & Crowd Breadth */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Per-Author Damping Staircase */}
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3.5">
                <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                  {isZh ? "防刷屏台阶：同一个人越刷越轻" : "Anti-Spam Steps: Same Person Shrinks"}
                </h3>
                <MathDisplay size="md" className="py-3">
                  <MTerm color="rose" soft>
                    <MVar sub="eff">w</MVar>
                  </MTerm>
                  <MOp>=</MOp>
                  <MTerm color="neutral">
                    <MFrac
                      num={<MVar>w</MVar>}
                      den={
                        <MSqrt>
                          <MVar>n</MVar>
                        </MSqrt>
                      }
                    />
                  </MTerm>
                </MathDisplay>

                <AntiSpamStaircase isZh={isZh} />
                <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {isZh
                    ? "同一位成员在同帖里的第 1 次互动拿 100%，第 4 次只剩 50%，第 8 次只剩 35%——就像拍皮球越拍越低。"
                    : "Your 1st action in a thread counts 100%, your 4th counts 50%, and your 8th drops to 35% — like a bouncing ball losing height each tap."}
                </p>
              </div>

              {/* Multi-Voice Breadth Curve */}
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3.5">
                <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--ink-primary)]">
                  <Users className="size-4 text-[var(--math-sage)]" />
                  {isZh ? "多声音放大器：人多力量大" : "Crowd Breadth Booster"}
                </h3>
                <MathDisplay size="md" className="py-3">
                  <MTerm color="emerald" soft>
                    <MVar>B</MVar>
                  </MTerm>
                  <MOp>=</MOp>
                  <span>1</span>
                  <MOp>+</MOp>
                  <span>0.22</span>
                  <MOp>·</MOp>
                  <MTerm color="neutral">
                    <MFn>ln</MFn>
                    <MGroup>
                      1 + <MVar>voices</MVar>
                    </MGroup>
                  </MTerm>
                </MathDisplay>

                <CrowdBreadthChart isZh={isZh} />

                <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {isZh
                    ? "1 人独白只有 1.15×，5 人围观升到 1.39×，20 人热议高达 1.67×！真正引发众人共鸣的帖子自然站上 C 位。"
                    : "A solo monologue gets 1.15×, 5 voices lift it to 1.39×, and 20 distinct voices hit 1.67× — genuine flocking always wins."}
                </p>
              </div>
            </div>
          </section>

          {/* ================================================================= */}
          {/* 04. STAYING POWER & REVIVAL                                       */}
          {/* ================================================================= */}
          <section id="staying-power" className="scroll-mt-24 space-y-5">
            <div>
              <p className="font-mono-code inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                <Zap className="size-3.5 text-[var(--math-sage)]" />
                04 · {isZh ? "长期记忆与唤醒" : "Staying Power & Revival"}
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                {isZh
                  ? "为什么好帖能优雅停留，老帖又能瞬间复活？"
                  : "Why Great Threads Stretch Time & Old Threads Wake Up"}
              </h2>
            </div>

            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-5">
              <MathDisplay size="lg">
                <MTerm color="sky" caption={isZh ? "拉伸半衰期" : "stretched half-life"} soft>
                  <MVar sub="stay" italic={false}>τ</MVar>
                  <MGroup>
                    <MVar>M</MVar>
                  </MGroup>
                </MTerm>
                <MOp>=</MOp>
                <MTerm color="neutral" caption={isZh ? "基础半衰期" : "base clock"}>
                  <MVar sub="base" italic={false}>τ</MVar>
                </MTerm>
                <MOp>·</MOp>
                <MGroup tall>
                  <span>1</span>
                  <MOp>+</MOp>
                  <MTerm color="amber" caption={isZh ? "拉伸系数" : "stretch"}>
                    <MVar italic={false}>α</MVar>
                  </MTerm>
                  <MOp>·</MOp>
                  <MTerm color="emerald" caption={isZh ? "对数增长（永不锁死）" : "gentle log curve"} soft>
                    <MFn>ln</MFn>
                    <MGroup>
                      1 + <MFn>max</MFn>(0, <MVar>M</MVar> − 3)
                    </MGroup>
                  </MTerm>
                </MGroup>
              </MathDisplay>

              {/* Interactive Half-life Stretching Chart */}
              <StayingHalfLifeChart
                paceParams={paceParams}
                paceLabel={pace}
                isZh={isZh}
              />

              {/* 3-Lamp Visual Revival Checklist */}
              <div className="space-y-2.5 pt-1">
                <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                  {isZh ? "老帖复活三盏绿灯（同时亮起即刻唤醒）" : "The 3 Green Lights That Wake Up an Old Thread"}
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {[
                    {
                      step: "1",
                      title: isZh ? "足够老" : "Old Enough",
                      formula: "postAge > 2 × τ_fast",
                      desc: isZh ? "已超过两倍快半衰期，属于历史帖子" : "Aged past 2× fast half-lives",
                      badge: "bg-[var(--math-plum-bg)] text-[var(--math-plum)] border border-[var(--math-plum-border)]",
                    },
                    {
                      step: "2",
                      title: isZh ? "突发新火花" : "Fresh Spark",
                      formula: "recentImpulse ≥ 1.8",
                      desc: isZh ? "刚收到 1 条他人回复或 2 个点赞" : "Just got ~1 reply or 2 likes",
                      badge: "bg-[var(--math-ochre-bg)] text-[var(--math-ochre)] border border-[var(--math-ochre-border)]",
                    },
                    {
                      step: "3",
                      title: isZh ? "曾沉寂过" : "Had Earlier Life",
                      formula: "olderMass > 0",
                      desc: isZh ? "确实有早期历史沉淀，并非刚发的新帖" : "Has real older history before the spark",
                      badge: "bg-[var(--math-sage-bg)] text-[var(--math-sage)] border border-[var(--math-sage-border)]",
                    },
                  ].map((lamp) => (
                    <div
                      key={lamp.step}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-3.5"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${lamp.badge}`}
                        >
                          {lamp.step}
                        </span>
                        <span className="text-xs font-bold text-[var(--ink-primary)]">
                          {lamp.title}
                        </span>
                      </div>
                      <div className="font-mono-code mt-2 rounded-lg bg-[var(--bg-subtle)] px-2 py-1 text-[11px] font-semibold text-[var(--ink-primary)]">
                        {lamp.formula}
                      </div>
                      <p className="mt-1.5 text-[11.5px] text-[var(--ink-secondary)]">{lamp.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* ================================================================= */}
          {/* 05. AUTO-PACE ADAPTATION ("THE ROOM'S HEARTBEAT")                 */}
          {/* ================================================================= */}
          <section id="auto-pace" className="scroll-mt-24 space-y-5">
            <div>
              <p className="font-mono-code inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                <Gauge className="size-3.5 text-[var(--math-cerulean)]" />
                05 · {isZh ? "自适应节奏" : "The Room's Heartbeat"}
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                {isZh
                  ? "Auto-Pace：房间自动感知冷暖快慢"
                  : "Auto-Pace: One Clock That Adapts from Meetups to Multi-Day Lounges"}
              </h2>
            </div>

            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-5">
              <MathDisplay size="lg">
                <MTerm color="sky" caption={isZh ? "快半衰期" : "fast clock"} soft>
                  <MVar sub="fast" italic={false}>τ</MVar>
                </MTerm>
                <MOp>=</MOp>
                <MFn>clamp</MFn>
                <MGroup tall>
                  <span>6m,</span>
                  <MTerm color="amber">
                    3.2 × <MVar>medianGap</MVar>
                  </MTerm>
                  <span>, 90m</span>
                </MGroup>
                <MOp>·</MOp>
                <MTerm color="emerald" caption={isZh ? "基础记忆" : "base clock"} soft>
                  <MVar sub="base" italic={false}>τ</MVar>
                </MTerm>
                <MOp>=</MOp>
                <span>1.25 ×</span>
                <MVar sub="fast" italic={false}>τ</MVar>
              </MathDisplay>

              {/* Interactive Heartbeat Gauge */}
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--ink-primary)]">
                    {isZh
                      ? "试试拖动：房间里每隔几分钟出现一条新互动？"
                      : "Try dragging: how many minutes between room events?"}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${autoPaceZone.badge}`}
                  >
                    {autoPaceZone.name} · τ_fast = {computedTauFast}m · τ_base = {computedTauBase}m
                  </span>
                </div>

                <input
                  type="range"
                  min={1}
                  max={32}
                  step={0.5}
                  value={medianGapMin}
                  onChange={(e) => setMedianGapMin(Number(e.target.value))}
                  className="w-full accent-[var(--ink-primary)]"
                />

                {/* Interactive Clamped Transfer Curve */}
                <AutoPaceCurveChart
                  medianGapMin={medianGapMin}
                  onChangeGap={setMedianGapMin}
                  isZh={isZh}
                />

                <p className="text-xs text-[var(--ink-secondary)]">
                  {isZh
                    ? `当前模拟间隔 ${medianGapMin} 分钟：Flock 自动取最近 28 条活动（发帖、回复、点赞、投票）的中位间隔，忽略 3 秒以内的并发抖动，把时钟调到 τ_fast = ${computedTauFast} 分钟。`
                    : `At ${medianGapMin} min median gap across the 28 most recent room events (posts, replies, likes, poll votes), Flock ignores <3s bursts and automatically tunes τ_fast to ${computedTauFast}m.`}
                </p>
              </div>
            </div>
          </section>

          {/* ================================================================= */}
          {/* 06. STAGE TIERS & HYSTERESIS ("THE CROWN MOAT")                   */}
          {/* ================================================================= */}
          <section id="stage-layout" className="scroll-mt-24 space-y-5">
            <div>
              <p className="font-mono-code inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                <Crown className="size-3.5 text-[var(--math-ochre)]" />
                06 · {isZh ? "舞台布局与护城河" : "Stage Map & The Crown Moat"}
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                {isZh
                  ? "为什么卡片永远不会来回抽搐闪烁？"
                  : "How Cards Stay Calm & Never Flicker Under Heavy Traffic"}
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Visual Mini Bento Stage Grid */}
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3.5">
                <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                  {isZh ? "舞台地形图（主舞台上限 16 张）" : "Visual Stage Blueprint (Capped at 16)"}
                </h3>

                {/* Hierarchical Mini Bento Schematic */}
                <div className="grid grid-cols-12 gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-2.5 text-center font-mono-code text-[10px] font-semibold">
                  <div className="col-span-12 rounded-lg border border-[var(--math-ochre-border)] bg-[var(--math-ochre-bg)] py-3 text-[var(--math-ochre)]">
                    #1 HERO · 12 cols · E ≥ 2.1
                  </div>
                  <div className="col-span-6 rounded-lg border border-[var(--math-cerulean-border)] bg-[var(--math-cerulean-bg)] py-2.5 text-[var(--math-cerulean)]">
                    #2 Standard · 6 cols
                  </div>
                  <div className="col-span-6 rounded-lg border border-[var(--math-cerulean-border)] bg-[var(--math-cerulean-bg)] py-2.5 text-[var(--math-cerulean)]">
                    #3 Standard · 6 cols
                  </div>
                  <div className="col-span-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] py-2 text-[var(--ink-secondary)]">
                    #6 Compact
                  </div>
                  <div className="col-span-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] py-2 text-[var(--ink-secondary)]">
                    #7 Compact
                  </div>
                  <div className="col-span-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] py-2 text-[var(--ink-secondary)]">
                    #8…#16
                  </div>
                  <div className="col-span-12 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/60 py-1.5 text-[var(--ink-muted)]">
                    Earlier / Embers (E &lt; 1.3 or #17+) · Paginated
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {isZh
                    ? "高活跃房间里，点赞、回复和涟漪原地实时更新，而位次重排以 3.5 秒冷静节拍配合 480ms FLIP 滑行，右侧实时动态流会自动合并 2 分钟内同帖点赞风暴。"
                    : "Counts, replies, and ripples update instantaneously in place, while rank reshuffles commit on a calm 3.5s cadence with 480ms FLIP glides. The Live Activity rail coalesces 2-minute like bursts so replies stay readable."}
                </p>
              </div>

              {/* Interactive Crown Moat Tug-of-War Toy */}
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                    {isZh ? "互动实验：+18% 焦点护城河" : "Interactive Toy: The +18% Crown Moat"}
                  </h3>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold ${
                      challengerDethrones
                        ? "border-[var(--math-sage-border)] bg-[var(--math-sage-bg)] text-[var(--math-sage)]"
                        : "border-[var(--math-ochre-border)] bg-[var(--math-ochre-bg)] text-[var(--math-ochre)]"
                    }`}
                  >
                    {challengerDethrones
                      ? isZh
                        ? "👑 挑战者加冕！"
                        : "👑 New Hero!"
                      : isZh
                        ? "🛡️ 原焦点稳坐"
                        : "🛡️ Hero Holds"}
                  </span>
                </div>

                <MathDisplay size="md" className="py-2.5">
                  <MTerm color="emerald">
                    <MVar sub="challenger">E</MVar>
                  </MTerm>
                  <MOp>&gt;</MOp>
                  <MTerm color="amber">
                    <MVar sub="above">E</MVar>
                  </MTerm>
                  <MOp>×</MOp>
                  <MTerm color="orange" soft>
                    1.18 <span className="ml-1 text-[0.72em] opacity-80">(1.08 others)</span>
                  </MTerm>
                </MathDisplay>

                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-3.5 space-y-3">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[var(--ink-secondary)]">
                        {isZh ? "拖动挑战者能量（当前焦点 = 10.0）" : "Drag Challenger Energy (Hero = 10.0)"}
                      </span>
                      <span className="font-mono-code font-bold text-[var(--ink-primary)]">
                        {challengerEnergy.toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={14}
                      step={0.1}
                      value={challengerEnergy}
                      onChange={(e) => setChallengerEnergy(Number(e.target.value))}
                      className="w-full accent-[var(--ink-primary)]"
                    />
                  </label>

                  {/* Mathematically Scale-Accurate Moat Gauge (domain 6.0 -> 14.0) */}
                  <CrownMoatGauge
                    challengerEnergy={challengerEnergy}
                    onChange={setChallengerEnergy}
                    isZh={isZh}
                  />
                </div>

                <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {isZh
                    ? "相邻卡片超车需要高出 8%，而取代 #1 焦点需要跨过 18% 护城河——彻底消灭势均力敌时的反复换位与排序抖动。"
                    : "Neighbors must lead by +8% to swap, and challengers must cross a +18% moat to dethrone #1 — preventing jitter when two posts are neck-and-neck."}
                </p>
              </div>
            </div>
          </section>

          {/* ================================================================= */}
          {/* 07. THE MUSIC OF THE CROWD (INTERACTIVE ACOUSTIC MATH)            */}
          {/* ================================================================= */}
          <FlockMusicMathSection isZh={isZh} />
        </div>
      </main>

      <footer className="border-t border-[var(--border-hairline)] py-6 text-center text-xs text-[var(--ink-muted)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-5 sm:px-8">
          <span className="inline-flex items-center gap-1.5">
            <Music className="size-3.5 text-[var(--math-sage)]" />
            Popflock · Flock Mode Math &amp; Acoustics
          </span>
          <div className="flex items-center gap-4">
            <Link href="/" className="hover:text-[var(--ink-primary)]">
              {isZh ? "首页" : "Home"}
            </Link>
            <Link href="/flockDemo" className="hover:text-[var(--ink-primary)]">
              {isZh ? "模拟实测" : "Live mock"}
            </Link>
            <Link href="/pricing" className="hover:text-[var(--ink-primary)]">
              {isZh ? "定价" : "Pricing"}
            </Link>
            <Link href="/privacy" className="hover:text-[var(--ink-primary)]">
              {isZh ? "隐私" : "Privacy"}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
