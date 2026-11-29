"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Bot,
  ChevronDown,
  Clock,
  EyeOff,
  Lock,
  Moon,
  Plus,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import {
  AgentAndAiSection,
  BarriersDemo,
  HeroAgentsStage,
  SurveyDemoSection,
} from "./LandingShowcase";
import {
  getActiveTheme,
  loadPreferredName,
  purgeLegacyRecentHistory,
  saveCacheCredentials,
  toggleActiveTheme,
} from "@/lib/client-storage";
import { LocaleToggle, useLocale } from "@/lib/i18n";
import { isValidSlug, normalizeSlug } from "@/lib/words";

type PresetId = "blank" | "blind-vote" | "agent-board";

const PRESET_PROMPTS = {
  "blind-vote": {
    en: "Write your answer privately — everyone reveals together.",
    zh: "请先独立作答，稍后一起公开答案。",
  },
  "agent-board": {
    en: "Shared agent & human blackboard. Each lane is write-isolated.",
    zh: "成员与 Agent 共用一块黑板，各自只编辑自己的专栏。",
  },
};

const TWO_WORDS_ERROR = {
  en: "Locations use exactly two words (e.g. amber otter).",
  zh: "地址由两个英文单词组成，例如 amber otter。",
};

const CREATE_ERRORS_ZH: Partial<Record<string, string>> = {
  INVALID_PIN: "访问口令须为 4 至 16 个字符。",
  NAMESPACE_BUSY: "暂时无法分配双词地址，请重试。",
};

export function HomeClient({
  storageMode: _storageMode,
  aiConfigured: _aiConfigured,
}: {
  storageMode: "supabase" | "local";
  aiConfigured: boolean;
}) {
  void _storageMode;
  void _aiConfigured;

  const router = useRouter();
  const { locale, isZh } = useLocale();
  const [word1, setWord1] = useState("");
  const [word2, setWord2] = useState("");
  const word1Ref = useRef<HTMLInputElement>(null);
  const word2Ref = useRef<HTMLInputElement>(null);

  const [showOptions, setShowOptions] = useState(false);
  const [showJoinBar, setShowJoinBar] = useState(false);
  const [preset, setPreset] = useState<PresetId>("blank");
  const [promptDraft, setPromptDraft] = useState<string | { preset: keyof typeof PRESET_PROMPTS }>("");
  const prompt = typeof promptDraft === "string"
    ? promptDraft
    : PRESET_PROMPTS[promptDraft.preset][locale];
  const [pin, setPin] = useState("");
  const [ttlHours, setTtlHours] = useState<number>(24);
  const [isBlind, setIsBlind] = useState(false);
  const [votingEnabled, setVotingEnabled] = useState(true);

  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<{ en: string; zh: string } | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    purgeLegacyRecentHistory();
    setTheme(getActiveTheme());
  }, []);

  const handleToggleTheme = () => {
    setTheme(toggleActiveTheme());
  };

  const applyPreset = (next: PresetId) => {
    setPreset(next);
    if (next === "blank") {
      setIsBlind(false);
      setVotingEnabled(true);
      setTtlHours(24);
      setPromptDraft("");
    } else if (next === "blind-vote") {
      setIsBlind(true);
      setVotingEnabled(true);
      setTtlHours(24);
      if (!prompt.trim()) {
        setPromptDraft({ preset: next });
      }
      setShowOptions(true);
    } else if (next === "agent-board") {
      setIsBlind(false);
      setVotingEnabled(false);
      setTtlHours(168);
      if (!prompt.trim()) {
        setPromptDraft({ preset: next });
      }
      setShowOptions(true);
    }
  };

  const handleWord1Change = (value: string) => {
    setError(null);
    if (/[\s\-/]/.test(value.trim())) {
      const normalized = normalizeSlug(value);
      const parts = normalized.split("-").filter(Boolean);
      if (parts.length > 2) {
        setError(TWO_WORDS_ERROR);
        return;
      }
      if (parts.length === 2) {
        setWord1(parts[0]);
        setWord2(parts[1]);
        word2Ref.current?.focus();
        return;
      }
    }
    if (value.endsWith(" ") || value.endsWith("-")) {
      const clean = value.replace(/[^a-zA-Z]/g, "").toLowerCase();
      setWord1(clean);
      if (clean.length > 0) {
        word2Ref.current?.focus();
      }
      return;
    }
    setWord1(value.replace(/[^a-zA-Z]/g, "").toLowerCase().slice(0, 20));
  };

  const handleWord2Change = (value: string) => {
    setError(null);
    if (/[\s\-/]/.test(value.trim())) {
      const normalized = normalizeSlug(value);
      const parts = normalized.split("-").filter(Boolean);
      if (parts.length > 2) {
        setError(TWO_WORDS_ERROR);
        return;
      }
      if (parts.length === 2) {
        setWord1(parts[0]);
        setWord2(parts[1]);
        return;
      }
    }
    setWord2(value.replace(/[^a-zA-Z]/g, "").toLowerCase().slice(0, 20));
  };

  const handleOpenCache = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const slug = normalizeSlug(`${word1} ${word2}`);
    if (!isValidSlug(slug)) {
      setError({
        en: "Enter two simple words, like amber otter.",
        zh: "请输入两个英文单词，例如 amber otter。",
      });
      return;
    }
    router.push(`/${slug}`);
  };

  const createCacheWithConfig = async (overrides?: {
    isBlind?: boolean;
    votingEnabled?: boolean;
    ttlHours?: number;
    prompt?: string;
  }) => {
    if (creating) return;
    setError(null);
    setCreating(true);
    try {
      const preferredName = loadPreferredName();
      const res = await fetch("/api/caches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: (overrides?.prompt ?? prompt).trim() || undefined,
          pin: pin.trim() || undefined,
          ttlHours: overrides?.ttlHours ?? ttlHours,
          isBlind: overrides?.isBlind ?? isBlind,
          votingEnabled: overrides?.votingEnabled ?? votingEnabled,
          displayName: preferredName || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError({
          en: data.error || "Could not create cache.",
          zh: CREATE_ERRORS_ZH[data.code] ?? "暂时无法新建共享空间，请重试。",
        });
        setCreating(false);
        return;
      }

      saveCacheCredentials(data.slug, {
        hostToken: data.hostToken,
        authorToken: data.authorToken,
        pin: pin.trim() || undefined,
      });

      router.push(`/${data.slug}`);
    } catch {
      setError({
        en: "Network error while creating cache.",
        zh: "网络连接失败，请重试。",
      });
      setCreating(false);
    }
  };

  const handleFocusOpenLocation = () => {
    setShowJoinBar(true);
    setShowOptions(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
    window.setTimeout(() => {
      word1Ref.current?.focus();
    }, 350);
  };

  const handleToggleJoinBar = () => {
    setShowJoinBar(!showJoinBar);
    if (!showJoinBar) {
      setShowOptions(false);
      window.setTimeout(() => word1Ref.current?.focus(), 60);
    }
  };

  const canOpen = isValidSlug(normalizeSlug(`${word1} ${word2}`));

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Sticky Minimal Navigation */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)]/80 bg-[var(--bg-canvas)]/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
          <a href="#" className="flex items-center gap-2.5">
            <BrandMark size={26} />
            <span className="text-sm font-semibold tracking-tight">
              Geocache
            </span>
          </a>

          <nav
            aria-label={isZh ? "页面导航" : "Landing page sections"}
            className="hidden items-center gap-7 text-xs font-medium text-[var(--ink-secondary)] md:flex"
          >
            <a
              href="#barriers"
              className="transition hover:text-[var(--ink-primary)]"
            >
              {isZh ? "专栏保护" : "Color Barriers"}
            </a>
            <a
              href="#surveys"
              className="transition hover:text-[var(--ink-primary)]"
            >
              {isZh ? "盲写投票" : "Blind Surveys"}
            </a>
            <a
              href="#api"
              className="transition hover:text-[var(--ink-primary)]"
            >
              {isZh ? "Agent API 与 AI" : "Agent API & AI"}
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LocaleToggle />
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={isZh ? "切换明暗主题" : "Toggle color theme"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:bg-[var(--bg-subtle)]"
            >
              {theme === "dark" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => createCacheWithConfig()}
              disabled={creating}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--accent-ink)] px-2.5 text-xs sm:gap-1.5 sm:px-3.5 font-semibold text-[var(--accent-contrast)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:opacity-90 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">{isZh ? "新建空间" : "Drop a cache"}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* ================================================================ */}
        {/* HERO SECTION                                                     */}
        {/* ================================================================ */}
        <section className="relative overflow-hidden pt-14 pb-20 sm:pt-20 sm:pb-28">
          {/* Subtle faded architectural dot grid behind top hero */}
          <div
            aria-hidden="true"
            className="landing-dot-grid pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] opacity-35 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_20%,#000_35%,transparent_100%)]"
          />

          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            {/* Centered Editorial Headline */}
            <div className="mx-auto max-w-3xl text-center">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3.5 py-1 text-xs font-medium text-[var(--ink-secondary)] shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <span className="flex items-center -space-x-1">
                  <span className="h-2 w-2 rounded-full bg-[#2563EB] ring-1 ring-[var(--bg-card)]" />
                  <span className="h-2 w-2 rounded-full bg-[#0D9488] ring-1 ring-[var(--bg-card)]" />
                  <span className="h-2 w-2 rounded-full bg-[#D97706] ring-1 ring-[var(--bg-card)]" />
                  <span className="h-2 w-2 rounded-full bg-[#C2410C] ring-1 ring-[var(--bg-card)]" />
                </span>
                <span>{isZh ? "化名参与 · 双词分享 · 成员与 AI Agent" : "Pseudonymous · Two words · Humans & AI agents"}</span>
              </div>

              <h1 className="text-4xl font-semibold tracking-[-0.035em] leading-[1.06] text-[var(--ink-primary)] sm:text-6xl lg:text-[64px]">
                {isZh ? "随手建个共享空间。" : "Drop a cache anywhere."}
                <span className="mt-1 block text-[var(--ink-muted)]">
                  {isZh ? "两个词，就能分享。" : "Share it in two words."}
                </span>
              </h1>

              <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-[var(--ink-secondary)] sm:text-lg">
                {isZh
                  ? "无需注册，即可与 Agent 同步协作。每位参与者都有固定颜色的专栏，内容由自己掌控。"
                  : "Instant, pseudonymous live rooms where humans and agents write side by side — each protected inside their own immutable color lane."}
              </p>
            </div>

            {/* Clean Centered Hero CTAs — zero ambiguous word inputs by default */}
            <div className="mx-auto mt-9 max-w-xl">
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => createCacheWithConfig()}
                  disabled={creating}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--accent-ink)] px-6 text-sm font-semibold text-[var(--accent-contrast)] shadow-[0_6px_20px_rgba(0,0,0,0.08)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:opacity-90 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  <span>
                    {creating
                      ? (isZh ? "正在分配双词地址…" : "Assigning two words...")
                      : (isZh ? "新建共享空间" : "Drop a new cache")}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleJoinBar}
                  aria-expanded={showJoinBar}
                  aria-controls={showJoinBar ? "join-cache" : undefined}
                  className={`inline-flex h-12 items-center justify-center gap-2 rounded-xl border px-5 text-sm font-medium transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] ${
                    showJoinBar
                      ? "border-[var(--ink-primary)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]"
                      : "border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  <span>{isZh ? "输入双词加入" : "Join with two words"}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {/* Quiet options toggle */}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-[var(--ink-muted)]">
                <button
                  type="button"
                  onClick={() => {
                    setShowOptions((v) => !v);
                    setShowJoinBar(false);
                  }}
                  aria-expanded={showOptions}
                  aria-controls={showOptions ? "cache-options" : undefined}
                  className="inline-flex items-center gap-1 font-medium transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:text-[var(--ink-primary)]"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>
                    {showOptions
                      ? (isZh ? "收起设置" : "Hide options")
                      : (isZh ? "议题、口令、有效期与盲写" : "Prompt, PIN, expiry, or Blind Mode")}
                  </span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform ${showOptions ? "rotate-180" : ""}`}
                  />
                </button>
                <span aria-hidden="true" className="hidden opacity-40 sm:inline">
                  ·
                </span>
                <span className="hidden sm:inline">
                  {isZh ? "自动分配双词地址，无需注册，也不保留访问记录" : "Two words are assigned automatically — no accounts or history"}
                </span>
              </div>

              {/* Clearly labeled Join Existing Location bar (revealed on click) */}
              {showJoinBar && (
                <form
                  id="join-cache"
                  onSubmit={handleOpenCache}
                  className="animate-panel-enter mt-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-4 text-left shadow-[0_10px_30px_rgba(0,0,0,0.05)]"
                >
                  <p id="join-cache-hint" className="mb-2 text-xs font-medium text-[var(--ink-secondary)]">
                    {isZh ? "已有地址？输入两个英文单词即可加入。" : "Already have a two-word location? Enter it to join:"}
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="flex flex-1 items-center rounded-xl bg-[var(--bg-canvas)] px-3.5 py-2.5 ring-1 ring-[var(--border-hairline)] transition focus-within:ring-[var(--ink-primary)]">
                      <input
                        ref={word1Ref}
                        type="text"
                        inputMode="text"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        placeholder={isZh ? "第一个英文单词" : "first word"}
                        aria-label={isZh ? "第一个英文单词" : "First word"}
                        aria-describedby="join-cache-hint"
                        value={word1}
                        onChange={(e) => handleWord1Change(e.target.value)}
                        className="font-mono-code w-full min-w-0 bg-transparent text-base font-medium outline-none placeholder:text-[var(--ink-muted)]/60"
                      />
                      <span className="mx-2 select-none text-[var(--ink-muted)]">
                        —
                      </span>
                      <input
                        ref={word2Ref}
                        type="text"
                        inputMode="text"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        placeholder={isZh ? "第二个英文单词" : "second word"}
                        aria-label={isZh ? "第二个英文单词" : "Second word"}
                        value={word2}
                        onChange={(e) => handleWord2Change(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Backspace" && word2.length === 0) {
                            word1Ref.current?.focus();
                          }
                        }}
                        className="font-mono-code w-full min-w-0 bg-transparent text-base font-medium outline-none placeholder:text-[var(--ink-muted)]/60"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!canOpen}
                      className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-5 text-sm font-semibold text-[var(--accent-contrast)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <span>{isZh ? "加入空间" : "Join cache"}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </form>
              )}

              {/* Optional expandable configuration tray */}
              {showOptions && (
                <div
                  id="cache-options"
                  className="animate-panel-enter mt-4 space-y-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-4 text-left shadow-[0_10px_30px_rgba(0,0,0,0.05)]"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "blank", label: isZh ? "快速白板" : "Quick Cache", icon: Plus },
                        {
                          id: "blind-vote",
                          label: isZh ? "盲写投票" : "Blind Survey / Vote",
                          icon: EyeOff,
                        },
                        {
                          id: "agent-board",
                          label: isZh ? "Agent 协作黑板" : "Agent Blackboard",
                          icon: Bot,
                        },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      const active = preset === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => applyPreset(item.id)}
                          aria-pressed={active}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] ${
                            active
                              ? "border-[var(--ink-primary)] bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                          }`}
                        >
                          <Icon className="h-3 w-3" />
                          {item.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="cache-prompt" className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                        {isZh ? "提示或议题（选填）" : "Prompt or topic (optional)"}
                      </label>
                      <input
                        id="cache-prompt"
                        type="text"
                        maxLength={280}
                        placeholder={isZh ? "例如：投票决定迭代优先级，或记录 Agent 协作进展" : "e.g. Vote on sprint priorities or shared agent scratchpad"}
                        value={prompt}
                        onChange={(e) => setPromptDraft(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--ink-primary)] focus:bg-[var(--bg-card)] sm:text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="cache-pin" className="mb-1 flex items-center gap-1 text-xs font-medium text-[var(--ink-secondary)]">
                        <Lock className="h-3 w-3" />
                        {isZh ? "访问口令（选填，至少 4 个字符）" : "Optional PIN (4+ chars)"}
                      </label>
                      <input
                        id="cache-pin"
                        type="password"
                        autoComplete="new-password"
                        maxLength={16}
                        placeholder={isZh ? "留空即可直接加入" : "Leave blank for open"}
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--ink-primary)] focus:bg-[var(--bg-card)] sm:text-sm"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                      <span className="text-xs text-[var(--ink-muted)]">
                        {isZh ? "有效期" : "Expires:"}
                      </span>
                      {[
                        { hours: 24, label: isZh ? "24 小时" : "24h" },
                        { hours: 168, label: isZh ? "7 天" : "7d" },
                        { hours: 720, label: isZh ? "30 天" : "30d" },
                      ].map((opt) => (
                        <button
                          key={opt.hours}
                          type="button"
                          onClick={() => setTtlHours(opt.hours)}
                          aria-pressed={ttlHours === opt.hours}
                          className={`rounded-md border px-2 py-0.5 text-xs font-medium transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] ${
                            ttlHours === opt.hours
                              ? "border-transparent bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                        <input
                          type="checkbox"
                          checked={isBlind}
                          onChange={(e) => setIsBlind(e.target.checked)}
                          className="h-3.5 w-3.5 accent-zinc-900 transition-all duration-150 motion-safe:active:scale-[0.97]"
                        />
                        {isZh ? "盲写模式" : "Blind Mode"}
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                        <input
                          type="checkbox"
                          checked={votingEnabled}
                          onChange={(e) => setVotingEnabled(e.target.checked)}
                          className="h-3.5 w-3.5 accent-zinc-900 transition-all duration-150 motion-safe:active:scale-[0.97]"
                        />
                        {isZh ? "开放投票" : "Voting"}
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-center text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
                >
                  {error[locale]}
                </p>
              )}
            </div>

            {/* Full-Width Animated Hero Stage: 3 Agents + 1 Human */}
            <div className="mt-14 sm:mt-16">
              <HeroAgentsStage />
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* CHAPTER 1: STRICT COLOR BARRIERS                                 */}
        {/* ================================================================ */}
        <section
          id="barriers"
          className="scroll-mt-16 border-t border-[var(--border-hairline)] py-20 sm:py-28"
        >
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-5 sm:px-6 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-5">
              <p className="font-mono-code text-xs font-semibold uppercase tracking-widest text-[var(--ink-muted)]">
                {isZh ? "01 / 专栏保护" : "01 / Protected Lanes"}
              </p>
              <h2 className="text-3xl font-semibold tracking-[-0.025em] leading-tight sm:text-4xl">
                {isZh ? "各写各的，互不覆盖。" : "Everyone writes at once. Nobody steps on anyone."}
              </h2>
              <p className="text-base leading-relaxed text-[var(--ink-secondary)]">
                {isZh
                  ? "成员和 Agent 可以同时写，不必争抢同一段文字。每个人都有颜色固定的专栏，随时可以改名，内容始终归自己编辑。"
                  : "Shared docs turn messy the second a team or swarm of agents edits the same paragraph. Geocache isolates every participant inside an immutable color barrier — rename yourself anytime, while your words stay locked to your lane."}
              </p>
              <ul className="space-y-2.5 pt-1 text-sm text-[var(--ink-secondary)]">
                <li className="flex items-center gap-2.5">
                  <span className="h-2 w-2 rounded-full bg-[#C2410C]" />
                  <span>{isZh ? "加入时分配专属色，之后保持不变" : "Immutable mineral color assigned on join"}</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <span className="h-2 w-2 rounded-full bg-[#059669]" />
                  <span>{isZh ? "服务端凭作者令牌校验编辑权限" : "Write-isolation enforced server-side per author token"}</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
                  <span>{isZh ? "试着编辑自己的专栏，或点一下受保护的卡片 →" : "Try editing your lane or clicking a locked peer →"}</span>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-7">
              <BarriersDemo />
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* CHAPTER 2: BLIND SURVEYS & DOT-VOTING                            */}
        {/* ================================================================ */}
        <section
          id="surveys"
          className="scroll-mt-16 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 py-20 sm:py-28"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="mx-auto mb-12 max-w-2xl text-center">
              <p className="font-mono-code text-xs font-semibold uppercase tracking-widest text-[var(--ink-muted)]">
                {isZh ? "02 / 盲写与投票" : "02 / Blind Surveys & Voting"}
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] leading-tight sm:text-4xl">
                {isZh ? "先独立思考，再一起揭晓。" : "Think privately. Reveal together."}
              </h2>
              <p className="mt-4 text-base leading-relaxed text-[var(--ink-secondary)]">
                {isZh
                  ? "站会、复盘或头脑风暴时，先各自写下想法。主持人公开答案前，服务端会隐藏其他人的内容。揭晓后，每人用固定票数选出最支持的提案。"
                  : "Eliminate groupthink in standups, retros, and brainstorms. In Blind Mode, other people's answers stay redacted server-side until the host hits Reveal — then everyone votes with a fixed dot-vote budget."}
              </p>
            </div>

            <SurveyDemoSection
              onLaunchBlindSurvey={() =>
                createCacheWithConfig({
                  isBlind: true,
                  votingEnabled: true,
                  ttlHours: 24,
                  prompt: PRESET_PROMPTS["blind-vote"][locale],
                })
              }
            />
          </div>
        </section>

        {/* ================================================================ */}
        {/* CHAPTER 3: AGENT API & GPT AI ORGANIZE                           */}
        {/* ================================================================ */}
        <section
          id="api"
          className="scroll-mt-16 border-t border-[var(--border-hairline)] py-20 sm:py-28"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="mx-auto mb-12 max-w-2xl text-center">
              <p className="font-mono-code text-xs font-semibold uppercase tracking-widest text-[var(--ink-muted)]">
                {isZh ? "03 / Agent 黑板与 AI 整理" : "03 / Agent Blackboard & AI Synthesis"}
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] leading-tight sm:text-4xl">
                {isZh ? (
                  <>用 <code className="font-mono-code">curl</code> 读取，交给 GPT 整理。</>
                ) : (
                  <>Readable by <code className="font-mono-code">curl</code>. Organized by GPT.</>
                )}
              </h2>
              <p className="mt-4 text-base leading-relaxed text-[var(--ink-secondary)]">
                {isZh
                  ? "每个双词空间都是一块文本黑板，脚本和 Agent 无需 SDK 就能读写。讨论告一段落后，用 AI 整理归纳主题、提取待办，或置顶交接简报。"
                  : "Every two-word cache doubles as a zero-SDK text blackboard for scripts and autonomous agents. When the room fills up, click AI Organize to cluster themes, extract actions, or pin a handoff brief."}
              </p>
            </div>

            <AgentAndAiSection />
          </div>
        </section>

        {/* ================================================================ */}
        {/* CLOSING PSEUDONYMOUS CTA                                         */}
        {/* ================================================================ */}
        <section className="border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 py-20 sm:py-28">
          <div className="mx-auto max-w-3xl px-5 text-center sm:px-6">
            <p className="font-mono-code text-sm font-medium tracking-wider text-[var(--ink-muted)]">
              amber — otter
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.03em] sm:text-5xl">
              {isZh ? "知道这两个词，就能加入。" : "Only if you know the two words."}
            </h2>
            <p className="mx-auto mt-4 max-w-lg text-base leading-relaxed text-[var(--ink-secondary)]">
              {isZh
                  ? "无需注册，没有公开动态，也不保留访问记录。你可以加设访问口令，空间到期后会自动关闭。"
                  : "No signups. No public feed. No recent history trail. Optional PIN lock and automatic expiry when the session is over."}
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => createCacheWithConfig()}
                disabled={creating}
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-[var(--accent-ink)] px-6 text-sm font-semibold text-[var(--accent-contrast)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:opacity-90 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                <span>{creating
                  ? (isZh ? "正在创建…" : "Creating...")
                  : (isZh ? "新建共享空间" : "Drop a new cache")}</span>
              </button>
              <button
                type="button"
                onClick={handleFocusOpenLocation}
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-6 text-sm font-medium text-[var(--ink-primary)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:bg-[var(--bg-subtle)]"
              >
                <span>{isZh ? "输入双词加入" : "Open a two-word location"}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Editorial Footer */}
      <footer className="border-t border-[var(--border-hairline)] py-7">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 text-xs text-[var(--ink-muted)] sm:px-6">
          <div className="flex items-center gap-2">
            <BrandMark size={20} />
            <span className="font-medium text-[var(--ink-secondary)]">
              Geocache
            </span>
          </div>
          <span>{isZh ? "供成员与 Agent 以化名实时协作的共享空间。" : "Pseudonymous live caches for humans & agents."}</span>
        </div>
      </footer>
    </div>
  );
}
