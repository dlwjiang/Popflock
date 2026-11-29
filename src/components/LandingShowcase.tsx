"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bot,
  Check,
  Copy,
  Eye,
  EyeOff,
  Lock,
  PenLine,
  Radio,
  RotateCcw,
  Sparkles,
  Terminal,
  ThumbsUp,
  User,
} from "lucide-react";

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

/* ============================================================================
   1. HERO STAGE: 3 Agents + 1 Human Streaming into a Shared 2-Word Location
   ============================================================================ */

interface AgentLaneSpec {
  id: string;
  name: string;
  role: string;
  color: string;
  softBg: string;
  fullText: string;
  startTick: number;
  methodTag: string;
}

const AGENT_LANES: AgentLaneSpec[] = [
  {
    id: "scout",
    name: "scout-agent",
    role: "Benchmarks",
    color: "#2563EB",
    softBg: "rgba(37, 99, 235, 0.09)",
    methodTag: "PUT /amber-otter",
    startTick: 0,
    fullText:
      "Checked 3 Postgres regions → us-west p95 is 18ms, eu-central 64ms. Recommending us-west primary first.",
  },
  {
    id: "critic",
    name: "critic-agent",
    role: "Security audit",
    color: "#0D9488",
    softBg: "rgba(13, 148, 136, 0.09)",
    methodTag: "PUT /amber-otter",
    startTick: 16,
    fullText:
      "Verified Blind Mode redaction across JSON, MD, and TXT exports. Zero content leaks; PIN headers enforced ✓",
  },
  {
    id: "synth",
    name: "synth-agent",
    role: "Release plan",
    color: "#D97706",
    softBg: "rgba(217, 119, 6, 0.1)",
    methodTag: "PUT /amber-otter",
    startTick: 32,
    fullText:
      "Merged plan: 1) ship us-west today, 2) expose /amber-otter.md to CI, 3) wait for Maya's green light.",
  },
];

const HUMAN_REPLIES = [
  "Looks sharp — ship us-west today and pin the brief for standup!",
  "Hold eu-central until Friday; let's run one more load test first.",
  "Approved ✓ Copying /amber-otter.md into our release notes now.",
];

const MAX_STREAM_TICKS = 118;

export function HeroAgentsStage() {
  const reducedMotion = usePrefersReducedMotion();
  const [streamTick, setStreamTick] = useState(0);
  const [humanReplyIdx, setHumanReplyIdx] = useState(0);

  useEffect(() => {
    if (reducedMotion) {
      setStreamTick(MAX_STREAM_TICKS);
      return;
    }
    const timer = window.setInterval(() => {
      setStreamTick((prev) => (prev >= MAX_STREAM_TICKS ? 0 : prev + 1));
    }, 85);
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  const agentProgress = useMemo(() => {
    return AGENT_LANES.map((lane) => {
      const elapsed = Math.max(0, streamTick - lane.startTick);
      const chars = reducedMotion
        ? lane.fullText.length
        : Math.min(lane.fullText.length, elapsed * 3);
      const isStreaming =
        !reducedMotion && elapsed > 0 && chars < lane.fullText.length;
      const isDone = chars >= lane.fullText.length;
      return {
        lane,
        visibleText: lane.fullText.slice(0, chars),
        isStreaming,
        isDone,
      };
    });
  }, [streamTick, reducedMotion]);

  const humanText = HUMAN_REPLIES[humanReplyIdx];
  const humanElapsed = Math.max(0, streamTick - 56);
  const humanChars = reducedMotion
    ? humanText.length
    : Math.min(humanText.length, humanElapsed * 3);
  const humanStreaming =
    !reducedMotion && humanElapsed > 0 && humanChars < humanText.length;

  return (
    <div className="relative mx-auto w-full max-w-5xl">
      {/* Subtle warm editorial halo behind product stage */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-6 -top-6 -bottom-4 -z-10 rounded-[36px] bg-gradient-to-b from-amber-500/[0.06] via-blue-500/[0.03] to-transparent blur-2xl"
      />

      {/* Top 3 Autonomous Agent Nodes converging into the shared location */}
      <div className="mx-auto max-w-3xl px-2 sm:px-6">
        <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
          {agentProgress.map(({ lane, isStreaming, isDone }) => (
            <div
              key={lane.id}
              className="flex flex-col items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-2.5 text-center shadow-[0_1px_4px_rgba(0,0,0,0.025)] transition-all duration-300 sm:px-4"
              style={
                isStreaming
                  ? {
                      borderColor: "var(--border-strong)",
                      backgroundColor: `color-mix(in srgb, ${lane.color} 5%, var(--bg-card))`,
                    }
                  : undefined
              }
            >
              <div className="flex items-center gap-2">
                <span
                  style={{ backgroundColor: lane.color }}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white ${
                    isStreaming ? "animate-subtle-pulse" : ""
                  }`}
                >
                  <Bot className="h-3 w-3" />
                </span>
                <span className="font-mono-code truncate text-xs font-semibold text-[var(--ink-primary)] sm:text-[13px]">
                  {lane.name}
                </span>
              </div>
              <span className="mt-1 text-[11px] text-[var(--ink-muted)]">
                {isStreaming
                  ? "streaming..."
                  : isDone
                    ? "synced ✓"
                    : lane.role}
              </span>
            </div>
          ))}
        </div>

        {/* Animated SVG Convergence Tracks into the Shared Location Box */}
        <div className="relative h-14 w-full sm:h-16">
          <svg
            viewBox="0 0 480 64"
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
            aria-hidden="true"
          >
            <path
              d="M 80 0 C 80 34, 240 24, 240 62"
              fill="none"
              stroke="var(--border-strong)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M 240 0 L 240 62"
              fill="none"
              stroke="var(--border-strong)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M 400 0 C 400 34, 240 24, 240 62"
              fill="none"
              stroke="var(--border-strong)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />

            <path
              d="M 80 0 C 80 34, 240 24, 240 62"
              fill="none"
              stroke="#2563EB"
              strokeWidth="2.5"
              strokeLinecap="round"
              className="animate-packet-flow"
            />
            <path
              d="M 240 0 L 240 62"
              fill="none"
              stroke="#0D9488"
              strokeWidth="2.5"
              strokeLinecap="round"
              className="animate-packet-flow-delayed-1"
            />
            <path
              d="M 400 0 C 400 34, 240 24, 240 62"
              fill="none"
              stroke="#D97706"
              strokeWidth="2.5"
              strokeLinecap="round"
              className="animate-packet-flow-delayed-2"
            />
          </svg>
        </div>
      </div>

      {/* Main Shared Location Window */}
      <div className="overflow-hidden rounded-[22px] border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[0_20px_50px_rgba(0,0,0,0.06)]">
        {/* Window Top Chrome */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="animate-hub-ping inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 py-1 font-mono-code text-xs font-semibold text-[var(--ink-primary)] sm:text-sm">
              <Radio className="h-3.5 w-3.5 text-emerald-500" />
              amber-otter
            </span>
            <div className="hidden items-center gap-2 sm:flex">
              <span className="flex items-center -space-x-1">
                <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB] ring-2 ring-[var(--bg-canvas)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#0D9488] ring-2 ring-[var(--bg-canvas)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#D97706] ring-2 ring-[var(--bg-canvas)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#C2410C] ring-2 ring-[var(--bg-canvas)]" />
              </span>
              <span className="text-xs text-[var(--ink-muted)]">
                3 agents &amp; 1 human live
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1 font-mono-code text-[11px] text-[var(--ink-muted)] md:inline-block">
              GET /amber-otter.md
            </span>
            <button
              type="button"
              onClick={() => setStreamTick(0)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              Replay
            </button>
          </div>
        </div>

        {/* 4 Spacious Archival Index Cards (no side-border stripes) */}
        <div className="grid grid-cols-1 gap-3.5 bg-[var(--bg-canvas)]/40 p-4 sm:grid-cols-2 sm:gap-4 sm:p-6">
          {agentProgress.map(({ lane, visibleText, isStreaming }) => (
            <div
              key={lane.id}
              className="flex min-h-[132px] flex-col overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
            >
              <div
                className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5"
                style={{
                  backgroundColor: `color-mix(in srgb, ${lane.color} 5.5%, var(--bg-card))`,
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    style={{ backgroundColor: lane.color }}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
                  >
                    <Bot className="h-3 w-3" />
                  </span>
                  <span className="font-mono-code truncate text-xs font-semibold text-[var(--ink-primary)] sm:text-[13px]">
                    {lane.name}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                  <Lock className="h-3 w-3" />
                  <span className="hidden sm:inline">Locked</span>
                </span>
              </div>

              <div className="flex-1 bg-[var(--bg-canvas)]/25 px-3.5 py-3">
                <p className="font-mono-code text-xs leading-relaxed text-[var(--ink-secondary)] sm:text-[13px]">
                  {visibleText || (
                    <span className="italic text-[var(--ink-muted)]">
                      {lane.methodTag} ...
                    </span>
                  )}
                  {isStreaming && (
                    <span
                      className="animate-cursor-blink ml-0.5 inline-block h-3.5 w-1.5 align-middle"
                      style={{ backgroundColor: lane.color }}
                    />
                  )}
                </p>
              </div>
            </div>
          ))}

          {/* Human Collaborator Lane */}
          <div className="flex min-h-[132px] flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
            <div
              className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5"
              style={{
                backgroundColor:
                  "color-mix(in srgb, #C2410C 8.5%, var(--bg-card))",
              }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#C2410C] text-[10px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
                  M
                </span>
                <span className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                  Maya
                </span>
                <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-card)]/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#C2410C] ring-1 ring-[var(--border-hairline)]">
                  <User className="h-2.5 w-2.5" />
                  Human
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setHumanReplyIdx((i) => (i + 1) % HUMAN_REPLIES.length);
                  setStreamTick(58);
                }}
                className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                Try another reply
              </button>
            </div>

            <div className="flex-1 bg-[var(--bg-card)] px-3.5 py-3">
              <p className="text-sm leading-relaxed text-[var(--ink-primary)]">
                {humanText.slice(0, humanChars) || (
                  <span className="italic text-[var(--ink-muted)]">
                    Watching live agent updates...
                  </span>
                )}
                {humanStreaming && (
                  <span className="animate-cursor-blink ml-0.5 inline-block h-3.5 w-1.5 align-middle bg-[#C2410C]" />
                )}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   2. CHAPTER 1 VISUAL: Interactive Per-Author Barriers & Immutable Color
   ============================================================================ */

export function BarriersDemo() {
  const [myName, setMyName] = useState("You");
  const [myText, setMyText] = useState(
    "Rename me or type right here — my terracotta color stays locked to this lane."
  );
  const [nudgeLane, setNudgeLane] = useState<string | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (nudgeTimerRef.current !== null) {
        window.clearTimeout(nudgeTimerRef.current);
      }
    };
  }, []);

  const triggerProtectedFeedback = (id: string) => {
    setNudgeLane(id);
    if (nudgeTimerRef.current !== null) {
      window.clearTimeout(nudgeTimerRef.current);
    }
    nudgeTimerRef.current = window.setTimeout(() => {
      setNudgeLane(null);
      nudgeTimerRef.current = null;
    }, 1800);
  };

  const myInitial = (myName.trim()[0] || "Y").toUpperCase();

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-4 shadow-[0_8px_28px_rgba(0,0,0,0.03)] sm:p-5">
      {/* Editable lane (Yours) */}
      <div className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[0_2px_12px_rgba(0,0,0,0.035)]">
        <div
          className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5"
          style={{
            backgroundColor: "color-mix(in srgb, #C2410C 8.5%, var(--bg-card))",
          }}
        >
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#C2410C] text-[10px] font-semibold text-white">
              {myInitial}
            </span>
            <input
              type="text"
              aria-label="Try editing your display name"
              value={myName}
              maxLength={24}
              onChange={(e) => setMyName(e.target.value)}
              className="w-36 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold text-[var(--ink-primary)] outline-none transition hover:border-[var(--border-hairline)] focus:border-[var(--ink-primary)] focus:bg-[var(--bg-card)]"
            />
          </div>
          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-card)]/90 px-2 py-0.5 text-[11px] font-medium text-[#C2410C] ring-1 ring-[var(--border-hairline)]">
            <PenLine className="h-3 w-3" />
            Your lane
          </span>
        </div>
        <div className="p-3">
          <textarea
            rows={2}
            aria-label="Try typing in your protected lane"
            value={myText}
            onChange={(e) => setMyText(e.target.value)}
            className="w-full resize-none rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50 px-3 py-2 text-sm leading-relaxed text-[var(--ink-primary)] outline-none transition focus:border-[var(--ink-primary)] focus:bg-[var(--bg-card)]"
          />
        </div>
      </div>

      {/* Neighboring protected lanes */}
      {[
        {
          id: "priya",
          name: "Priya",
          initial: "P",
          color: "#059669",
          text: "Let's keep onboarding under 10 seconds — no sign-up walls, just two spoken words.",
        },
        {
          id: "scout",
          name: "scout-agent",
          initial: "S",
          color: "#2563EB",
          isAgent: true,
          text: "Appended latency metrics via Bearer token. Other authors cannot modify this card.",
        },
      ].map((lane) => {
        const nudged = nudgeLane === lane.id;
        return (
          <button
            key={lane.id}
            type="button"
            onClick={() => triggerProtectedFeedback(lane.id)}
            className="w-full overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] text-left transition hover:border-[var(--border-strong)]"
          >
            <div
              className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2"
              style={{
                backgroundColor: `color-mix(in srgb, ${lane.color} 5.5%, var(--bg-card))`,
              }}
            >
              <div className="flex items-center gap-2">
                <span
                  style={{ backgroundColor: lane.color }}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold text-white"
                >
                  {lane.isAgent ? <Bot className="h-3 w-3" /> : lane.initial}
                </span>
                <span
                  className={`text-sm font-semibold text-[var(--ink-primary)] ${
                    lane.isAgent ? "font-mono-code text-xs" : ""
                  }`}
                >
                  {lane.name}
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                  nudged
                    ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                    : "bg-[var(--bg-card)]/80 text-[var(--ink-muted)] ring-1 ring-[var(--border-hairline)]"
                }`}
              >
                <Lock className="h-3 w-3" />
                {nudged ? `Only ${lane.name} can edit` : "Protected"}
              </span>
            </div>
            <div className="bg-[var(--bg-canvas)]/25 px-3.5 py-3">
              <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
                {lane.text}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

/* ============================================================================
   3. CHAPTER 2 VISUAL: Interactive Blind -> Reveal Survey & Dot-Voting Board
   ============================================================================ */

interface SurveyLane {
  id: string;
  name: string;
  color: string;
  isYou?: boolean;
  maskedHint: string;
  proposal: string;
  baseVotes: number;
  voterColors: string[];
}

const SURVEY_LANES: SurveyLane[] = [
  {
    id: "you",
    name: "You (Host)",
    color: "#C2410C",
    isYou: true,
    maskedHint: "Visible only to you",
    proposal: "Ship one-tap QR sharing + big-screen verbal mode for live meetings.",
    baseVotes: 2,
    voterColors: ["#4F46E5", "#059669"],
  },
  {
    id: "alex",
    name: "Alex",
    color: "#4F46E5",
    maskedHint: "Sealed · Short note",
    proposal: "Add a 1-line CLI / MCP wrapper so coding agents can post findings fast.",
    baseVotes: 3,
    voterColors: ["#C2410C", "#059669", "#9333EA"],
  },
  {
    id: "priya",
    name: "Priya",
    color: "#059669",
    maskedHint: "Sealed · Medium note",
    proposal: "Auto-cluster similar brainstorm cards before opening dot-voting.",
    baseVotes: 1,
    voterColors: ["#4F46E5"],
  },
  {
    id: "jordan",
    name: "Jordan",
    color: "#9333EA",
    maskedHint: "Sealed · Short note",
    proposal: "Freeze completed sessions into a clean Markdown decision snapshot.",
    baseVotes: 2,
    voterColors: ["#059669", "#C2410C"],
  },
];

export function SurveyDemoSection({
  onLaunchBlindSurvey,
}: {
  onLaunchBlindSurvey: () => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const [myVotes, setMyVotes] = useState<string[]>(["alex"]);

  const toggleVote = (laneId: string) => {
    if (!revealed) setRevealed(true);
    setMyVotes((prev) => {
      if (prev.includes(laneId)) return prev.filter((id) => id !== laneId);
      if (prev.length >= 3) return [...prev.slice(1), laneId];
      return [...prev, laneId];
    });
  };

  const lanesWithTotals = useMemo(() => {
    const mapped = SURVEY_LANES.map((lane) => {
      const voted = myVotes.includes(lane.id);
      const total = lane.baseVotes + (voted ? 1 : 0);
      return { ...lane, voted, total };
    });
    const maxVotes = Math.max(...mapped.map((m) => m.total));
    return mapped.map((m) => ({
      ...m,
      isLeader: revealed && m.total === maxVotes && maxVotes > 0,
    }));
  }, [myVotes, revealed]);

  return (
    <div className="mx-auto max-w-4xl overflow-hidden rounded-[22px] border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[0_16px_44px_rgba(0,0,0,0.05)]">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80 px-4 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 py-0.5 font-mono-code text-xs font-semibold">
            cedar-falcon
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
              revealed
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "bg-amber-500/12 text-amber-800 dark:text-amber-300"
            }`}
          >
            {revealed ? (
              <>
                <Eye className="h-3.5 w-3.5" />
                Revealed · {3 - myVotes.length} of 3 votes left
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5" />
                Blind Mode · 3 entries sealed server-side
              </>
            )}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setRevealed((r) => !r)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90"
        >
          {revealed ? (
            <>
              <EyeOff className="h-3.5 w-3.5" />
              Re-seal entries
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" />
              Reveal all entries
            </>
          )}
        </button>
      </div>

      {/* Prompt + 4 Cards */}
      <div className="bg-[var(--bg-canvas)]/40 p-4 sm:p-6">
        <p className="mb-4 text-sm font-medium text-[var(--ink-secondary)]">
          Prompt:{" "}
          <span className="text-[var(--ink-primary)]">
            &ldquo;What should we prioritize for next week&apos;s launch?&rdquo;
          </span>
        </p>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {lanesWithTotals.map((lane) => {
            const isMasked = !revealed && !lane.isYou;
            const initial = (lane.name.trim()[0] || "?").toUpperCase();
            return (
              <div
                key={lane.id}
                className="flex min-h-[136px] flex-col overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] transition"
              >
                <div
                  className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${lane.color} ${lane.isYou ? "8.5%" : "5.5%"}, var(--bg-card))`,
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span
                      style={{ backgroundColor: lane.color }}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold text-white"
                    >
                      {initial}
                    </span>
                    <span className="text-sm font-semibold text-[var(--ink-primary)]">
                      {lane.name}
                    </span>
                  </div>

                  {lane.isLeader && (
                    <span className="rounded-md bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Top pick
                    </span>
                  )}
                  {isMasked && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                      <Lock className="h-3 w-3" />
                      Sealed
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between bg-[var(--bg-canvas)]/20 px-3.5 py-3">
                  {isMasked ? (
                    <div className="my-1 space-y-2">
                      <div className="h-3 w-4/5 rounded-full bg-[var(--bg-subtle)]" />
                      <div className="h-3 w-3/5 rounded-full bg-[var(--bg-subtle)]" />
                      <p className="pt-0.5 text-[11px] text-[var(--ink-muted)]">
                        {lane.maskedHint} · redacted until host reveals
                      </p>
                    </div>
                  ) : (
                    <p className="animate-soft-reveal text-sm leading-relaxed text-[var(--ink-primary)]">
                      {lane.proposal}
                    </p>
                  )}

                  <div className="mt-3 flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1.5">
                      {revealed ? (
                        <>
                          {lane.voterColors.map((hex, i) => (
                            <span
                              key={i}
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                          {lane.voted && (
                            <span className="h-2.5 w-2.5 rounded-full bg-[#C2410C] ring-2 ring-[var(--ink-primary)]/40" />
                          )}
                        </>
                      ) : (
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          {lane.isYou
                            ? "Only visible to you while blind"
                            : "Voting unlocks on reveal"}
                        </span>
                      )}
                    </div>

                    {revealed && (
                      <button
                        type="button"
                        onClick={() => toggleVote(lane.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                          lane.voted
                            ? "border-[var(--ink-primary)] bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        <ThumbsUp className="h-3 w-3" />
                        <span>{lane.total}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3.5 text-xs text-[var(--ink-muted)]">
          <span>
            {revealed
              ? "Click any +1 pill to test dot-voting with a 3-vote budget."
              : "Click Reveal all entries above to unmask the room and try dot-voting."}
          </span>
          <button
            type="button"
            onClick={onLaunchBlindSurvey}
            className="inline-flex items-center gap-1 font-semibold text-[var(--ink-primary)] transition hover:opacity-75"
          >
            Start a real blind survey
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   4. CHAPTER 3 VISUAL: High-Contrast Agent Terminal + GPT AI Organize Preview
   ============================================================================ */

type ApiTab = "put" | "read" | "sse";
type OrganizeMode = "cluster" | "actions" | "handoff";

const API_SNIPPETS: Record<ApiTab, { label: string; code: string; caption: string }> = {
  put: {
    label: "Write (PUT)",
    caption: "First PUT mints an isolated X-Author-Token; reuse it to append.",
    code: `curl -X PUT https://your-host/api/caches/amber-otter \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "scout-agent",
    "isAgent": true,
    "append": true,
    "content": "us-west p95 latency: 18ms"
  }'`,
  },
  read: {
    label: "Read (.md / .json)",
    caption: "Clean Markdown for LLMs or structured JSON for scripts.",
    code: `# Plain Markdown for any LLM context window
curl https://your-host/amber-otter.md

# Structured JSON with slots, colors & votes
curl https://your-host/amber-otter.json

# PIN-gated rooms use headers (never URL query strings)
curl -H "X-Cache-Pin: 7249" https://your-host/amber-otter.md`,
  },
  sse: {
    label: "Stream (SSE)",
    caption: "Subscribe to live cache updates from any background worker.",
    code: `curl -N https://your-host/api/caches/amber-otter/events

# Event stream fires whenever any human or agent saves:
event: sync
data: {"slug":"amber-otter","ts":1764398400120}`,
  },
};

const ORGANIZE_PREVIEWS: Record<
  OrganizeMode,
  { label: string; title: string; bullets: { tag: string; color: string; text: string }[] }
> = {
  cluster: {
    label: "Cluster",
    title: "Key Themes Across 4 Lanes",
    bullets: [
      {
        tag: "Latency",
        color: "#2563EB",
        text: "Consensus on shipping us-west first (18ms p95) before multi-region.",
      },
      {
        tag: "Security",
        color: "#0D9488",
        text: "Blind-mode redaction & header-only PIN verification passed audit.",
      },
      {
        tag: "UX",
        color: "#C2410C",
        text: "Prioritize mobile QR sharing and one-click Markdown export.",
      },
    ],
  },
  actions: {
    label: "Actions",
    title: "Extracted Action Items",
    bullets: [
      {
        tag: "Maya",
        color: "#C2410C",
        text: "☐ Run final staging check and enable Supabase Postgres keys.",
      },
      {
        tag: "scout",
        color: "#2563EB",
        text: "☑ Benchmark regional latency and post p95 results to lane.",
      },
      {
        tag: "synth",
        color: "#D97706",
        text: "☐ Publish /velvet-pine.md brief into Friday release notes.",
      },
    ],
  },
  handoff: {
    label: "Agent Brief",
    title: "Structured Agent Handoff",
    bullets: [
      {
        tag: "STATE",
        color: "#0D9488",
        text: "3/3 agent checks green · 1 human sign-off recorded.",
      },
      {
        tag: "NEXT",
        color: "#2563EB",
        text: "Run deploy-us-west workflow and append status to own lane.",
      },
      {
        tag: "RULE",
        color: "#D97706",
        text: "Never overwrite peers; poll GET /velvet-pine.json for changes.",
      },
    ],
  },
};

export function AgentAndAiSection() {
  const reducedMotion = usePrefersReducedMotion();
  const [apiTab, setApiTab] = useState<ApiTab>("put");
  const [copied, setCopied] = useState(false);
  const [organizeMode, setOrganizeMode] = useState<OrganizeMode>("cluster");
  const [aiReady, setAiReady] = useState(true);
  const aiTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (aiTimerRef.current !== null) {
        window.clearTimeout(aiTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : "https://your-host";
      await navigator.clipboard.writeText(
        API_SNIPPETS[apiTab].code.replaceAll("https://your-host", origin)
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleOrganizeSwitch = (mode: OrganizeMode) => {
    setOrganizeMode(mode);
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
    if (reducedMotion) {
      setAiReady(true);
      return;
    }
    setAiReady(false);
    aiTimerRef.current = window.setTimeout(() => {
      setAiReady(true);
      aiTimerRef.current = null;
    }, 220);
  };

  const activeOrganize = ORGANIZE_PREVIEWS[organizeMode];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Left: High-Contrast Dark Terminal Card */}
      <div className="flex flex-col justify-between overflow-hidden rounded-2xl border border-zinc-800 bg-[#151514] text-zinc-100 shadow-[0_14px_36px_rgba(0,0,0,0.12)]">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 px-4 py-3">
            <div className="flex items-center gap-1.5">
              <Terminal className="mr-1 h-3.5 w-3.5 text-zinc-400" />
              {(["put", "read", "sse"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setApiTab(tab)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    apiTab === tab
                      ? "bg-zinc-100 text-zinc-950"
                      : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  }`}
                >
                  {API_SNIPPETS[tab].label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy
                </>
              )}
            </button>
          </div>

          <pre className="font-mono-code overflow-x-auto p-5 text-xs leading-relaxed text-zinc-200 sm:text-[13px]">
            <code>{API_SNIPPETS[apiTab].code}</code>
          </pre>
        </div>

        <div className="border-t border-zinc-800/90 bg-zinc-950/50 px-5 py-3 text-xs text-zinc-400">
          {API_SNIPPETS[apiTab].caption}
        </div>
      </div>

      {/* Right: Interactive AI Organize Card */}
      <div className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[0_14px_36px_rgba(0,0,0,0.04)]">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-4 py-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              <span className="text-xs font-semibold text-[var(--ink-primary)]">
                AI Organize
              </span>
              <span className="font-mono-code text-[11px] text-[var(--ink-muted)]">
                /velvet-pine
              </span>
            </div>

            <div className="flex items-center gap-1">
              {(["cluster", "actions", "handoff"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleOrganizeSwitch(mode)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    organizeMode === mode
                      ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {ORGANIZE_PREVIEWS[mode].label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                {activeOrganize.title}
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                <Check className="h-3 w-3" />
                Pinned to top
              </span>
            </div>

            {aiReady ? (
              <ul className="animate-soft-reveal space-y-2.5">
                {activeOrganize.bullets.map((b, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 text-sm leading-relaxed"
                  >
                    <span
                      className="mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-white"
                      style={{ backgroundColor: b.color }}
                    >
                      {b.tag}
                    </span>
                    <span className="text-[var(--ink-primary)]">{b.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="space-y-3 py-2">
                <div className="h-3.5 w-5/6 animate-pulse rounded bg-[var(--bg-subtle)]" />
                <div className="h-3.5 w-4/6 animate-pulse rounded bg-[var(--bg-subtle)]" />
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-[var(--bg-subtle)]" />
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-5 py-3 text-xs text-[var(--ink-muted)]">
          Synthesizes every visible lane with GPT while keeping every author&apos;s
          original text untouched underneath.
        </div>
      </div>
    </div>
  );
}
