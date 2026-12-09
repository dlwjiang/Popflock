"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  ChevronDown,
  Clock,
  Infinity as InfinityIcon,
  KeyRound,
  Lock,
  Moon,
  Plus,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { AuthControls } from "./AuthControls";
import { AvatarBadge } from "./AvatarBadge";
import { BrandMark } from "./BrandMark";
import { useConsent } from "./ConsentProvider";
import { HeroCacheFeed } from "./HeroCacheFeed";
import { useAuth } from "@/lib/auth-context";
import {
  getActiveTheme,
  loadPreferredAvatar,
  loadPreferredName,
  purgeLegacyRecentHistory,
  saveCacheCredentials,
  toggleActiveTheme,
} from "@/lib/client-storage";
import {
  markFlockIntroPlayed,
  shouldSkipFlockIntro,
} from "@/lib/flock-intro-gate";
import { LocaleToggle, useLocale } from "@/lib/i18n";
import { DEFAULT_TTL_HOURS, FREE_MAX_TTL_HOURS } from "@/lib/plans";
import { sanitizePollOptions } from "@/lib/polls";
import { isValidSlug, normalizeSlug, SECRET_PHRASE_WORD_COUNT } from "@/lib/words";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const HeroGlobeCanvas = dynamic(
  () => import("./GlobeAtmosphere").then((m) => m.HeroGlobeCanvas),
  { ssr: false }
);

const FlockIntroReveal = dynamic(
  () => import("./FlockIntroReveal").then((m) => m.FlockIntroReveal),
  { ssr: false }
);

const LandingBelowFold = dynamic(
  () => import("./LandingBelowFold").then((m) => m.LandingBelowFold),
  { ssr: true }
);

const LandingFooter = dynamic(
  () => import("./LandingBelowFold").then((m) => m.LandingFooter),
  { ssr: true }
);

// Skip replaying the intro on in-app SPA navigations back to `/`;
// sessionStorage also prevents replaying it on repeated loads in the same tab.
let hasPlayedIntroInSpa = false;

const ADDRESS_WORDS_ERROR = {
  en: "Flock addresses use either 2 words (e.g. amber otter) or a 12-word secret phrase.",
  zh: "快闪群地址须为 2 个英文单词（如 amber otter）或 12 词密语。",
};

const CREATE_ERRORS_ZH: Partial<Record<string, string>> = {
  INVALID_PIN: "访问口令须为 4 至 16 个字符。",
  INVALID_WORD_COUNT: "词数须为 2 词或 12 词。",
  NAMESPACE_BUSY: "暂时无法分配快闪群地址，请重试。",
  PRO_REQUIRED: "超过 24 小时的快闪群需要 Popflock Pro。",
};

const EMPTY_TWELVE_WORDS: string[] = Array.from({ length: SECRET_PHRASE_WORD_COUNT }, () => "");

export function HomeClient() {

  const router = useRouter();
  const { locale, isZh } = useLocale();
  const { isPro, openUpgradeModal } = useAuth();
  const { openPreferences } = useConsent();
  const [joinMode, setJoinMode] = useState<"two" | "twelve">("two");
  const [word1, setWord1] = useState("");
  const [word2, setWord2] = useState("");
  const [twelveWords, setTwelveWords] = useState<string[]>(() => [...EMPTY_TWELVE_WORDS]);
  const word1Ref = useRef<HTMLInputElement>(null);
  const word2Ref = useRef<HTMLInputElement>(null);
  const twelveWordRefs = useRef<Array<HTMLInputElement | null>>([]);
  const promptInputRef = useRef<HTMLInputElement>(null);
  const pollTitleInputRef = useRef<HTMLInputElement>(null);

  const [showOptions, setShowOptions] = useState(false);
  const [showJoinBar, setShowJoinBar] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [pin, setPin] = useState("");
  const [useTwelveWords, setUseTwelveWords] = useState(false);
  const [ttlHours, setTtlHours] = useState<number | "permanent">(DEFAULT_TTL_HOURS);
  const [votingEnabled, setVotingEnabled] = useState(true);
  const [includeStarterPoll, setIncludeStarterPoll] = useState(false);
  const [pollTitle, setPollTitle] = useState("");
  const [pollOptionsDraft, setPollOptionsDraft] = useState<string[]>(["", ""]);

  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<{ en: string; zh: string } | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeCacheSlug, setActiveCacheSlug] = useState<string>("amber-otter");
  // Kept in a ref so the 2.15s HeroCacheFeed speaker pulse drives the globe
  // animation directly without re-rendering the entire landing page.
  const activeSpeakerAgentIdRef = useRef<string | null>(null);
  const handleSpeakerChange = useCallback((agentId: string | null) => {
    activeSpeakerAgentIdRef.current = agentId;
  }, []);
  const [introStage, setIntroStage] = useState<"idle" | "holding" | "revealing" | "done">("idle");
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);
  const headerLogoRef = useRef<HTMLSpanElement>(null);
  const introChunkReadyRef = useRef(false);
  const handleIntroReady = useCallback(() => {
    introChunkReadyRef.current = true;
  }, []);
  const handleIntroRevealStart = useCallback(
    () => setIntroStage((stage) => (stage === "done" ? "done" : "revealing")),
    []
  );
  const handleIntroComplete = useCallback(() => {
    hasPlayedIntroInSpa = true;
    markFlockIntroPlayed();
    setIntroStage("done");
  }, []);
  const showIntroOverlay = introStage === "holding" || introStage === "revealing";
  const showHeaderLogo = introStage === "idle" || introStage === "done";
  const revealReady = introStage !== "holding";
  const stageClass = (animClass: string) => {
    if (introStage === "holding") return "hero-stage-hold";
    if (introStage === "revealing" || introStage === "done") return animClass;
    return "";
  };
  const enterDelay = (ms: number) => ({ "--enter-delay": `${ms}ms` }) as React.CSSProperties;

  useIsomorphicLayoutEffect(() => {
    if (hasPlayedIntroInSpa || shouldSkipFlockIntro()) {
      hasPlayedIntroInSpa = true;
      return;
    }
    hasPlayedIntroInSpa = true;
    markFlockIntroPlayed();
    setIntroStage("holding");
  }, []);

  // Ensure visitors are never stranded on a blank hero if the lazy FlockIntroReveal
  // chunk loads slowly or fails: allow immediate Escape/pointer skip and fail open.
  useEffect(() => {
    if (introStage !== "holding") return;
    const skip = () => handleIntroComplete();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") skip();
    };
    const onPointerDown = () => {
      if (!introChunkReadyRef.current) skip();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    const timeoutId = window.setTimeout(() => {
      if (!introChunkReadyRef.current) {
        skip();
      }
    }, 1500);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
      window.clearTimeout(timeoutId);
    };
  }, [introStage, handleIntroComplete]);

  useEffect(() => {
    purgeLegacyRecentHistory();
    setTheme(getActiveTheme());
    const mq = window.matchMedia("(min-width: 1024px)");
    setIsDesktop(mq.matches);
    const onMqChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener?.("change", onMqChange);
    return () => mq.removeEventListener?.("change", onMqChange);
  }, []);

  const scrollToTop = useCallback(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }, []);

  const handleToggleTheme = () => {
    setTheme(toggleActiveTheme());
  };

  const openSetupForIntent = useCallback(
    (intent: "event" | "agents" | "poll") => {
      setError(null);
      setShowJoinBar(false);
      setShowOptions(true);
      if (intent === "poll") {
        setVotingEnabled(true);
        setIncludeStarterPoll(true);
        setTtlHours(DEFAULT_TTL_HOURS);
      } else if (intent === "agents") {
        setIncludeStarterPoll(false);
        setTtlHours(isPro ? 168 : DEFAULT_TTL_HOURS);
      } else {
        setIncludeStarterPoll(false);
        setTtlHours(DEFAULT_TTL_HOURS);
      }
      scrollToTop();
      window.setTimeout(() => {
        if (intent === "poll") {
          pollTitleInputRef.current?.focus();
        } else {
          promptInputRef.current?.focus();
        }
      }, 360);
    },
    [isPro, scrollToTop]
  );

  const applyTwelveWordPaste = (parts: string[], startIndex = 0) => {
    setJoinMode("twelve");
    setTwelveWords((prev) => {
      const next = parts.length === SECRET_PHRASE_WORD_COUNT ? [...EMPTY_TWELVE_WORDS] : [...prev];
      const base = parts.length === SECRET_PHRASE_WORD_COUNT ? 0 : startIndex;
      for (let i = 0; i < parts.length && base + i < SECRET_PHRASE_WORD_COUNT; i++) {
        next[base + i] = parts[i].slice(0, 20);
      }
      return next;
    });
    const nextFocus = Math.min(
      SECRET_PHRASE_WORD_COUNT - 1,
      (parts.length === SECRET_PHRASE_WORD_COUNT ? 0 : startIndex) + parts.length
    );
    window.setTimeout(() => {
      twelveWordRefs.current[nextFocus]?.focus();
    }, 20);
  };

  const handleWord1Change = (value: string) => {
    setError(null);
    if (/[\s\-/]/.test(value.trim())) {
      const normalized = normalizeSlug(value);
      const parts = normalized.split("-").filter(Boolean);
      if (parts.length === SECRET_PHRASE_WORD_COUNT) {
        applyTwelveWordPaste(parts, 0);
        return;
      }
      if (parts.length > 2) {
        setError(ADDRESS_WORDS_ERROR);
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
      if (parts.length === SECRET_PHRASE_WORD_COUNT) {
        applyTwelveWordPaste(parts, 0);
        return;
      }
      if (parts.length > 2) {
        setError(ADDRESS_WORDS_ERROR);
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

  const handleTwelveWordChange = (index: number, value: string) => {
    setError(null);
    if (/[\s\-/\n]/.test(value.trim())) {
      const normalized = normalizeSlug(value);
      const parts = normalized.split("-").filter(Boolean);
      if (parts.length === 2 && index === 0 && twelveWords.every((w) => !w)) {
        setJoinMode("two");
        setWord1(parts[0]);
        setWord2(parts[1]);
        window.setTimeout(() => word2Ref.current?.focus(), 20);
        return;
      }
      if (parts.length > 1) {
        if (parts.length > SECRET_PHRASE_WORD_COUNT) {
          setError(ADDRESS_WORDS_ERROR);
          return;
        }
        applyTwelveWordPaste(parts, index);
        return;
      }
    }
    if (value.endsWith(" ") || value.endsWith("-")) {
      const clean = value.replace(/[^a-zA-Z]/g, "").toLowerCase().slice(0, 20);
      setTwelveWords((prev) => prev.map((item, i) => (i === index ? clean : item)));
      if (clean.length > 0 && index < SECRET_PHRASE_WORD_COUNT - 1) {
        twelveWordRefs.current[index + 1]?.focus();
      }
      return;
    }
    const clean = value.replace(/[^a-zA-Z]/g, "").toLowerCase().slice(0, 20);
    setTwelveWords((prev) => prev.map((item, i) => (i === index ? clean : item)));
  };

  const handleOpenCache = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const slug =
      joinMode === "twelve"
        ? normalizeSlug(twelveWords.join(" "))
        : normalizeSlug(`${word1} ${word2}`);
    if (!isValidSlug(slug)) {
      setError(
        joinMode === "twelve"
          ? {
              en: "Enter all 12 words of the secret phrase.",
              zh: "请完整输入 12 个英文单词。",
            }
          : {
              en: "Enter two simple words, like amber otter.",
              zh: "请输入两个英文单词，例如 amber otter。",
            }
      );
      return;
    }
    router.push(`/${slug}`);
  };

  const createFlock = async (config?: {
    useCustomOptions?: boolean;
  }) => {
    if (creating) return;
    setError(null);
    const useCustom = Boolean(config?.useCustomOptions);

    const cleanedPollOptions =
      useCustom && includeStarterPoll
        ? sanitizePollOptions(pollOptionsDraft)
        : [];

    if (useCustom && includeStarterPoll && cleanedPollOptions.length < 2) {
      setError({
        en: "Add at least 2 distinct choices for your starter poll, or turn off the starter poll.",
        zh: "请至少填写 2 个不同的投票选项，或关闭开场投票开关。",
      });
      return;
    }

    setCreating(true);
    try {
      const preferredName = loadPreferredName();
      const preferredAvatar = loadPreferredAvatar();
      const appliedPin = useCustom ? pin.trim() : "";
      const res = await fetch("/api/caches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: useCustom ? prompt.trim() || undefined : undefined,
          pin: appliedPin || undefined,
          wordCount: useCustom && useTwelveWords ? SECRET_PHRASE_WORD_COUNT : undefined,
          ttlHours: useCustom && typeof ttlHours === "number" ? ttlHours : DEFAULT_TTL_HOURS,
          permanent: useCustom && ttlHours === "permanent" ? true : undefined,
          votingEnabled: useCustom
            ? includeStarterPoll
              ? true
              : votingEnabled
            : true,
          pollTitle:
            useCustom && includeStarterPoll && cleanedPollOptions.length >= 2
              ? pollTitle.trim() || undefined
              : undefined,
          pollOptions:
            cleanedPollOptions.length >= 2 ? cleanedPollOptions : undefined,
          displayName: preferredName || undefined,
          avatarId: preferredAvatar || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "PRO_REQUIRED") {
          openUpgradeModal("lifespan");
        }
        setError({
          en: data.error || "Could not create flock.",
          zh: CREATE_ERRORS_ZH[data.code] ?? "暂时无法新建快闪群，请重试。",
        });
        setCreating(false);
        return;
      }

      saveCacheCredentials(data.slug, {
        hostToken: data.hostToken,
        authorToken: data.authorToken,
        pin: appliedPin || undefined,
      });

      router.push(`/${data.slug}`);
    } catch {
      setError({
        en: "Network error while creating flock.",
        zh: "网络连接失败，请重试。",
      });
      setCreating(false);
    }
  };

  const createFlockRef = useRef(createFlock);
  createFlockRef.current = createFlock;

  const handleCreateDefaultFlock = useCallback(() => {
    void createFlockRef.current();
  }, []);

  const handleLaunchPoll = useCallback(() => {
    openSetupForIntent("poll");
  }, [openSetupForIntent]);

  const handleFocusOpenLocation = useCallback(() => {
    setShowJoinBar(true);
    setShowOptions(false);
    scrollToTop();
    window.setTimeout(() => {
      word1Ref.current?.focus();
    }, 350);
  }, [scrollToTop]);

  const handleOpenPrivacy = useCallback(() => {
    openPreferences("overview");
  }, [openPreferences]);

  const handleToggleJoinBar = () => {
    setShowJoinBar(!showJoinBar);
    if (!showJoinBar) {
      setShowOptions(false);
      window.setTimeout(() => {
        if (joinMode === "twelve") {
          twelveWordRefs.current[0]?.focus();
        } else {
          word1Ref.current?.focus();
        }
      }, 60);
    }
  };

  const canOpen =
    joinMode === "twelve"
      ? isValidSlug(normalizeSlug(twelveWords.join(" ")))
      : isValidSlug(normalizeSlug(`${word1} ${word2}`));

  return (
    <div className="flex min-h-dvh flex-col">
      {showIntroOverlay && (
        <FlockIntroReveal
          targetRef={headerLogoRef}
          onReady={handleIntroReady}
          onRevealStart={handleIntroRevealStart}
          onComplete={handleIntroComplete}
        />
      )}

      {/* Sticky Minimal Navigation */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)]/80 bg-[var(--bg-canvas)]/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span
              ref={headerLogoRef}
              className={`inline-flex shrink-0 ${
                showHeaderLogo ? "opacity-100" : "opacity-0"
              }`}
            >
              <BrandMark size={26} />
            </span>
            <span
              style={enterDelay(280)}
              className={`text-sm font-semibold tracking-tight ${stageClass("animate-hero-wordmark")}`}
            >
              Popflock
            </span>
          </Link>

          <div
            style={enterDelay(120)}
            className={`flex shrink-0 items-center gap-1.5 sm:gap-2 ${stageClass("animate-hero-chrome")}`}
          >
            <nav
              aria-label={isZh ? "主导航" : "Primary navigation"}
              className="hidden items-center gap-0.5 sm:flex"
            >
              <a
                href="#what-is-popflock"
                className="hidden h-8 items-center rounded-full px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] md:inline-flex"
              >
                {isZh ? "概览" : "Overview"}
              </a>
              <a
                href="#compare"
                className="hidden h-8 items-center rounded-full px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] md:inline-flex"
              >
                {isZh ? "对比" : "Compare"}
              </a>
              <a
                href="#faq"
                className="hidden h-8 items-center rounded-full px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] md:inline-flex"
              >
                {isZh ? "问答" : "FAQ"}
              </a>
              <Link
                href="/pricing"
                className="inline-flex h-8 items-center rounded-full px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                {isZh ? "价格" : "Pricing"}
              </Link>
            </nav>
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
            <AuthControls />
            <button
              type="button"
              onClick={() => createFlock()}
              disabled={creating}
              className="group hidden h-8 cursor-pointer items-center gap-1 rounded-full bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_1px_2px_rgba(0,0,0,0.14)] transition-all duration-150 ease-spring hover:brightness-110 motion-safe:active:scale-[0.97] disabled:opacity-50 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_1px_2px_rgba(0,0,0,0.4)] dark:hover:brightness-95 sm:inline-flex sm:gap-1.5 sm:px-3.5"
            >
              <Plus className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-90" />
              <span className="whitespace-nowrap">{isZh ? "开个快闪群" : "Start a flock"}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* ================================================================ */}
        {/* HERO SECTION: LEFT LIVE POP-UP FEED + GIANT BOTTOM-RIGHT GLOBE   */}
        {/* ================================================================ */}
        <section className="relative overflow-hidden border-b border-[var(--border-hairline)] pt-7 pb-10 sm:pt-9 sm:pb-12 lg:flex lg:min-h-[min(840px,calc(100dvh-3.5rem))] lg:items-center lg:py-10">
          {/* Subtle faded architectural dot grid behind hero */}
          <div
            aria-hidden="true"
            style={enterDelay(40)}
            className={`landing-dot-grid pointer-events-none absolute inset-0 -z-10 opacity-30 [mask-image:radial-gradient(ellipse_75%_70%_at_30%_30%,#000_30%,transparent_100%)] ${stageClass("animate-hero-grid")}`}
          />

          {/* Desktop monumental bottom-right cropped globe + 12 orbiting participants */}
          {isDesktop === true && (
            <div className="hidden lg:block lg:absolute lg:inset-y-0 lg:right-0 lg:left-[34%] lg:z-0">
              <HeroGlobeCanvas
                placement="hero-bg"
                revealReady={revealReady}
                activeCacheSlug={activeCacheSlug}
                speakerAgentIdRef={activeSpeakerAgentIdRef}
                onSelectCache={setActiveCacheSlug}
              />
            </div>
          )}

          {/* Soft left scrim on desktop so text & feed remain razor-sharp while right globe stays fully interactive */}
          <div
            aria-hidden="true"
            className="pointer-events-none hidden lg:block lg:absolute lg:inset-y-0 lg:left-0 lg:z-[1] lg:w-[44%] bg-gradient-to-r from-[var(--bg-canvas)] via-[var(--bg-canvas)]/70 to-transparent"
          />

          {/* Subtle interactive globe hint tucked into bottom-right */}
          <div
            aria-hidden="true"
            style={enterDelay(900)}
            className={`pointer-events-none hidden lg:inline-flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)]/80 px-3 py-1 text-[11px] font-medium text-[var(--ink-muted)] backdrop-blur-md absolute right-6 bottom-5 z-10 ${stageClass("animate-hero-float")}`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#0F8B6D]" />
            <span>
              {isZh
                ? "拖动旋转地球 · 点击任意 /快闪群 或参与者"
                : "Drag to spin · Click any /flock or orbiting member"}
            </span>
          </div>

          <div className="pointer-events-none relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-6">
            {/* Left Editorial + CTAs + Live Synced Flock Feed */}
            <div className="pointer-events-auto w-full lg:max-w-[540px]">
              <div
                style={enterDelay(80)}
                className={`mb-4 inline-flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)]/90 py-1 pr-3.5 pl-1.5 text-xs font-medium text-[var(--ink-secondary)] shadow-[0_1px_2px_rgba(0,0,0,0.02)] backdrop-blur-sm ${stageClass("animate-hero-float")}`}
              >
                <span className="flex items-center -space-x-1.5">
                  <AvatarBadge avatarId="otter" colorHex="#C2410C" size="xs" eager className="rounded-full ring-2 ring-[var(--bg-card)]" />
                  <AvatarBadge avatarId="compass-bot" colorHex="#2563EB" size="xs" eager className="rounded-full ring-2 ring-[var(--bg-card)]" />
                  <AvatarBadge avatarId="fox" colorHex="#059669" size="xs" eager className="rounded-full ring-2 ring-[var(--bg-card)]" />
                  <AvatarBadge avatarId="typewriter-bot" colorHex="#D97706" size="xs" eager className="rounded-full ring-2 ring-[var(--bg-card)]" />
                </span>
                <span>{isZh ? "真人 · 匿名者 · Agents — 无需注册" : "Humans · Anons · Agents — no signup required"}</span>
              </div>

              <h1 className="text-3xl font-semibold tracking-[-0.035em] leading-[1.06] text-[var(--ink-primary)] sm:text-5xl xl:text-[52px]">
                <span className="hero-line-clip">
                  <span style={enterDelay(140)} className={stageClass("animate-hero-line")}>
                    {isZh ? "随手开个快闪群。" : "Start a pop-up flock."}
                  </span>
                </span>
                <span className="hero-line-clip mt-1">
                  <span
                    style={enterDelay(250)}
                    className={`text-[var(--ink-muted)] ${stageClass("animate-hero-line")}`}
                  >
                    {isZh ? "两个词，拉人进场。" : "Share it in two words."}
                  </span>
                </span>
              </h1>

              <p
                style={enterDelay(350)}
                className={`mt-3.5 max-w-lg text-sm leading-relaxed text-[var(--ink-secondary)] sm:text-[15px] ${stageClass("animate-hero-float")}`}
              >
                {isZh
                  ? "免注册的实时快闪群：真人、匿名参与者与 Agent 同屏发帖盖楼——念出两个词、投屏扫码，或一行命令接入 Bot。"
                  : "An instant, pseudonymous micro-feed where humans, anons, and agents post in live threads — say two words aloud, project a QR, or plug in a bot."}
              </p>

              {/* Hero CTAs */}
              <div className="mt-5">
                <div
                  style={enterDelay(430)}
                  className={`flex flex-wrap items-center gap-2.5 ${stageClass("animate-hero-float")}`}
                >
                  <button
                    type="button"
                    onClick={() => createFlock()}
                    disabled={creating}
                    className="group relative inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-black/15 bg-[var(--accent-ink)] px-5 text-sm font-semibold tracking-[-0.01em] text-[var(--accent-contrast)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_2px_rgba(0,0,0,0.14),0_10px_24px_-8px_rgba(0,0,0,0.32)] transition-all duration-200 ease-spring hover:-translate-y-0.5 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_2px_4px_rgba(0,0,0,0.18),0_14px_28px_-8px_rgba(0,0,0,0.38)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] motion-safe:active:translate-y-0 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_1px_2px_rgba(0,0,0,0.4),0_10px_24px_-8px_rgba(0,0,0,0.6)] dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_2px_6px_rgba(0,0,0,0.45),0_14px_28px_-8px_rgba(0,0,0,0.7)]"
                  >
                    <Plus className="h-4 w-4 transition-transform duration-200 group-hover:rotate-90" />
                    <span>
                      {creating
                        ? (isZh ? "正在创建快闪群…" : "Creating flock...")
                        : (isZh ? "开个快闪群" : "Start a flock")}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleJoinBar}
                    aria-expanded={showJoinBar}
                    aria-controls={showJoinBar ? "join-cache" : undefined}
                    className={`group inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-4.5 text-sm font-medium tracking-[-0.01em] transition-all duration-200 ease-spring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] motion-safe:active:translate-y-0 motion-safe:active:scale-[0.98] ${
                      showJoinBar
                        ? "border-[var(--ink-primary)]/50 bg-[var(--bg-subtle)] text-[var(--ink-primary)] shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)]"
                        : "border-[var(--border-strong)] bg-[var(--bg-card)]/95 text-[var(--ink-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(0,0,0,0.04),0_6px_16px_-8px_rgba(0,0,0,0.12)] backdrop-blur-sm hover:-translate-y-0.5 hover:border-[var(--ink-primary)]/40 hover:bg-[var(--bg-card)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(0,0,0,0.06),0_10px_22px_-8px_rgba(0,0,0,0.16)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_1px_2px_rgba(0,0,0,0.3),0_6px_16px_-8px_rgba(0,0,0,0.45)] dark:hover:border-[var(--ink-primary)]/45 dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_2px_6px_rgba(0,0,0,0.35),0_10px_22px_-8px_rgba(0,0,0,0.55)]"
                    }`}
                  >
                    <span>{isZh ? "加入快闪群" : "Join a flock"}</span>
                    <ArrowRight className="h-4 w-4 text-[var(--ink-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--ink-primary)]" />
                  </button>
                </div>

                {/* Quiet options toggle */}
                <div
                  style={enterDelay(500)}
                  className={`mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)] ${stageClass("animate-hero-float")}`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setShowOptions((v) => !v);
                      setShowJoinBar(false);
                    }}
                    aria-expanded={showOptions}
                    aria-controls={showOptions ? "cache-options" : undefined}
                    className="inline-flex cursor-pointer items-center gap-1 font-medium transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:text-[var(--ink-primary)]"
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    <span>{isZh ? "自定义快闪群" : "Customize flock"}</span>
                    <ChevronDown
                      className={`h-3 w-3 transition-transform ${showOptions ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>

                {/* Clearly labeled Join Existing Flock bar (revealed on click) */}
                {showJoinBar && (
                  <form
                    id="join-cache"
                    onSubmit={handleOpenCache}
                    className="animate-panel-enter mt-3.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)]/95 p-4 text-left shadow-[0_10px_30px_rgba(0,0,0,0.08)] backdrop-blur-md"
                  >
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <p id="join-cache-hint" className="text-xs font-medium text-[var(--ink-secondary)]">
                        {joinMode === "twelve"
                          ? (isZh
                              ? "输入或粘贴 12 词密语即可进入私密快闪群："
                              : "Enter or paste a 12-word secret phrase:")
                          : (isZh
                              ? "拿到双词地址？输入两个英文单词立刻加入："
                              : "Got a flock code? Enter the words to join:")}
                      </p>
                      <div
                        role="group"
                        aria-label={isZh ? "地址长度" : "Address length"}
                        className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setJoinMode("two");
                            window.setTimeout(() => word1Ref.current?.focus(), 20);
                          }}
                          aria-pressed={joinMode === "two"}
                          className={`rounded-md px-2 py-0.5 font-medium transition ${
                            joinMode === "two"
                              ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                              : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          {isZh ? "2 词" : "2 words"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setJoinMode("twelve");
                            window.setTimeout(() => twelveWordRefs.current[0]?.focus(), 20);
                          }}
                          aria-pressed={joinMode === "twelve"}
                          className={`rounded-md px-2 py-0.5 font-medium transition ${
                            joinMode === "twelve"
                              ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                              : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          {isZh ? "12 词" : "12 words"}
                        </button>
                      </div>
                    </div>

                    {joinMode === "two" ? (
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                        <div className="flex flex-1 items-center gap-2">
                          <input
                            ref={word1Ref}
                            type="text"
                            inputMode="text"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            placeholder={isZh ? "第一个词" : "first word"}
                            aria-label={isZh ? "第一个英文单词" : "First word"}
                            aria-describedby="join-cache-hint"
                            value={word1}
                            onChange={(e) => handleWord1Change(e.target.value)}
                            onKeyDown={(e) => {
                              if (
                                e.key === "ArrowRight" &&
                                e.currentTarget.selectionStart === word1.length &&
                                e.currentTarget.selectionEnd === word1.length
                              ) {
                                e.preventDefault();
                                word2Ref.current?.focus();
                                word2Ref.current?.setSelectionRange(0, 0);
                              }
                            }}
                            className="font-mono-code h-11 w-full min-w-0 flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-center text-[15px] font-medium text-[var(--ink-primary)] outline-none transition placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:text-[var(--ink-muted)]/60 hover:border-[var(--border-strong)] focus:border-[var(--ink-primary)] focus:bg-[var(--bg-card)] focus:ring-2 focus:ring-[var(--ink-primary)]/10"
                          />
                          <span
                            aria-hidden="true"
                            className={`h-[2px] w-2.5 shrink-0 rounded-full transition-colors ${
                              canOpen
                                ? "bg-[var(--ink-primary)]"
                                : "bg-[var(--border-strong)]"
                            }`}
                          />
                          <input
                            ref={word2Ref}
                            type="text"
                            inputMode="text"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            placeholder={isZh ? "第二个词" : "second word"}
                            aria-label={isZh ? "第二个英文单词" : "Second word"}
                            value={word2}
                            onChange={(e) => handleWord2Change(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Backspace" && word2.length === 0) {
                                word1Ref.current?.focus();
                              } else if (
                                e.key === "ArrowLeft" &&
                                e.currentTarget.selectionStart === 0 &&
                                e.currentTarget.selectionEnd === 0
                              ) {
                                e.preventDefault();
                                word1Ref.current?.focus();
                                word1Ref.current?.setSelectionRange(word1.length, word1.length);
                              }
                            }}
                            className="font-mono-code h-11 w-full min-w-0 flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-center text-[15px] font-medium text-[var(--ink-primary)] outline-none transition placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:text-[var(--ink-muted)]/60 hover:border-[var(--border-strong)] focus:border-[var(--ink-primary)] focus:bg-[var(--bg-card)] focus:ring-2 focus:ring-[var(--ink-primary)]/10"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={!canOpen}
                          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-5 text-sm font-semibold text-[var(--accent-contrast)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <span>{isZh ? "进入快闪群" : "Join flock"}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                          {twelveWords.map((word, idx) => (
                            <div
                              key={idx}
                              className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 focus-within:border-[var(--ink-primary)] focus-within:bg-[var(--bg-card)] focus-within:ring-2 focus-within:ring-[var(--ink-primary)]/10"
                            >
                              <span className="font-mono-code w-4 shrink-0 select-none text-[10px] tabular-nums text-[var(--ink-muted)]">
                                {String(idx + 1).padStart(2, "0")}
                              </span>
                              <input
                                ref={(el) => {
                                  twelveWordRefs.current[idx] = el;
                                }}
                                type="text"
                                inputMode="text"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                aria-label={isZh ? `第 ${idx + 1} 个单词` : `Word ${idx + 1}`}
                                placeholder={isZh ? `词 ${idx + 1}` : `word ${idx + 1}`}
                                value={word}
                                onChange={(e) => handleTwelveWordChange(idx, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Backspace" && word.length === 0 && idx > 0) {
                                    e.preventDefault();
                                    twelveWordRefs.current[idx - 1]?.focus();
                                  } else if (
                                    e.key === "ArrowLeft" &&
                                    e.currentTarget.selectionStart === 0 &&
                                    e.currentTarget.selectionEnd === 0 &&
                                    idx > 0
                                  ) {
                                    e.preventDefault();
                                    const prevEl = twelveWordRefs.current[idx - 1];
                                    prevEl?.focus();
                                    const len = twelveWords[idx - 1]?.length ?? 0;
                                    prevEl?.setSelectionRange(len, len);
                                  } else if (
                                    e.key === "ArrowRight" &&
                                    e.currentTarget.selectionStart === word.length &&
                                    e.currentTarget.selectionEnd === word.length &&
                                    idx < SECRET_PHRASE_WORD_COUNT - 1
                                  ) {
                                    e.preventDefault();
                                    const nextEl = twelveWordRefs.current[idx + 1];
                                    nextEl?.focus();
                                    nextEl?.setSelectionRange(0, 0);
                                  }
                                }}
                                className="font-mono-code h-7 w-full min-w-0 bg-transparent text-xs font-medium text-[var(--ink-primary)] outline-none placeholder:font-sans placeholder:font-normal placeholder:text-[var(--ink-muted)]/50"
                              />
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[var(--ink-muted)]">
                            {isZh ? "支持在任意输入框直接粘贴整段 12 词" : "Tip: paste all 12 words into any box"}
                          </span>
                          <button
                            type="submit"
                            disabled={!canOpen}
                            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-4 text-xs font-semibold text-[var(--accent-contrast)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <span>{isZh ? "解锁并加入" : "Join flock"}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </form>
                )}

                {/* Optional expandable custom configuration tray (orthogonal settings + explicit submit) */}
                {showOptions && (
                  <div
                    id="cache-options"
                    className="animate-panel-enter mt-3.5 space-y-3.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)]/95 p-4 text-left shadow-[0_10px_30px_rgba(0,0,0,0.08)] backdrop-blur-md"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label htmlFor="cache-prompt" className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                          {isZh ? "开场话题（选填）" : "Topic or prompt (optional)"}
                        </label>
                        <input
                          ref={promptInputRef}
                          id="cache-prompt"
                          type="text"
                          maxLength={280}
                          placeholder={isZh ? "大家都在忙什么？" : "What is everyone working on?"}
                          value={prompt}
                          onChange={(e) => setPrompt(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--ink-primary)] focus:bg-[var(--bg-card)] sm:text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="cache-pin" className="mb-1 flex items-center gap-1 text-xs font-medium text-[var(--ink-secondary)]">
                          <Lock className="h-3 w-3" />
                          {isZh ? "访问口令（选填）" : "Optional PIN (4+ chars)"}
                        </label>
                        <input
                          id="cache-pin"
                          type="password"
                          autoComplete="new-password"
                          maxLength={16}
                          placeholder={isZh ? "留空则公开加入" : "Leave blank for open"}
                          value={pin}
                          onChange={(e) => setPin(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--ink-primary)] focus:bg-[var(--bg-card)] sm:text-sm"
                        />
                      </div>
                    </div>

                    {/* 12-word secret phrase toggle (mini BIP-32 style) */}
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-3">
                      <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-[var(--ink-secondary)]">
                        <span className="inline-flex items-center gap-1.5">
                          <KeyRound className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>{isZh ? "使用 12 词密语地址" : "Use a 12-word secret phrase"}</span>
                          <span className="font-mono-code rounded bg-[var(--bg-subtle)] px-1.5 py-px text-[10px] font-medium text-[var(--ink-muted)]">
                            mini BIP-32
                          </span>
                        </span>
                        <input
                          type="checkbox"
                          checked={useTwelveWords}
                          onChange={(e) => setUseTwelveWords(e.target.checked)}
                          className="h-3.5 w-3.5 accent-zinc-900 transition-all duration-150 dark:accent-zinc-100"
                        />
                      </label>
                      {useTwelveWords && (
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                          {isZh
                            ? "用 12 个随机英文单词替代双词地址（类似助记词），极难被猜中，无需额外口令即可私密分享。"
                            : "Generates a 12-word recovery-style phrase instead of 2 words — unguessable without needing a PIN."}
                        </p>
                      )}
                    </div>

                    {/* Independent starter poll toggle */}
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-3">
                      <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-[var(--ink-secondary)]">
                        <span className="inline-flex items-center gap-1.5">
                          <BarChart3 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                          {isZh ? "附带一条开场投票" : "Include a starter poll"}
                        </span>
                        <input
                          type="checkbox"
                          checked={includeStarterPoll}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setIncludeStarterPoll(next);
                            if (next) setVotingEnabled(true);
                          }}
                          className="h-3.5 w-3.5 accent-zinc-900 transition-all duration-150"
                        />
                      </label>

                      {includeStarterPoll && (
                        <div className="mt-2.5 space-y-2 border-t border-[var(--border-hairline)] pt-2.5">
                          <div>
                            <label
                              htmlFor="starter-poll-title"
                              className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                            >
                              {isZh ? "投票标题" : "Poll title"}
                            </label>
                            <input
                              ref={pollTitleInputRef}
                              id="starter-poll-title"
                              type="text"
                              maxLength={280}
                              value={pollTitle}
                              onChange={(e) => setPollTitle(e.target.value)}
                              placeholder={
                                isZh
                                  ? "例如：今天最想先讨论哪一项？"
                                  : "e.g. What should we focus on next?"
                              }
                              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1.5 text-base outline-none focus:border-[var(--ink-primary)] sm:text-xs"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="text-[11px] text-[var(--ink-muted)]">
                              {isZh ? "填写 2–4 个选项（每条投票每人限投 1 票，可改投）" : "Add 2–4 choices (1 vote per person per poll, switchable)"}
                            </span>
                            {pollOptionsDraft.length < 4 && (
                              <button
                                type="button"
                                onClick={() => setPollOptionsDraft((prev) => [...prev, ""])}
                                className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                              >
                                <Plus className="h-3 w-3" />
                                {isZh ? "添加选项" : "Add choice"}
                              </button>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            {pollOptionsDraft.map((choice, idx) => (
                              <div key={idx} className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={choice}
                                  onChange={(e) =>
                                    setPollOptionsDraft((prev) =>
                                      prev.map((item, i) => (i === idx ? e.target.value : item))
                                    )
                                  }
                                  placeholder={isZh ? `选项 ${idx + 1}` : `Choice ${idx + 1}`}
                                  aria-label={isZh ? `投票选项 ${idx + 1}` : `Poll choice ${idx + 1}`}
                                  className="min-w-0 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1.5 text-base outline-none focus:border-[var(--ink-primary)] sm:text-xs"
                                />
                                {pollOptionsDraft.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPollOptionsDraft((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    aria-label={isZh ? "移除该选项" : "Remove choice"}
                                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:h-7 sm:w-7"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                        <span className="text-xs text-[var(--ink-muted)]">
                          {isZh ? "自动锁定：" : "Locks after:"}
                        </span>
                        {(
                          [
                            { value: 1, label: isZh ? "1 小时" : "1h", proOnly: false },
                            { value: 6, label: isZh ? "6 小时" : "6h", proOnly: false },
                            { value: 24, label: isZh ? "24 小时" : "24h", proOnly: false },
                            { value: 168, label: isZh ? "7 天" : "7d", proOnly: true },
                            { value: "permanent", label: isZh ? "永久" : "Permanent", proOnly: true },
                          ] as const
                        ).map((opt) => {
                          const requiresPro =
                            (opt.proOnly ||
                              (typeof opt.value === "number" && opt.value > FREE_MAX_TTL_HOURS)) &&
                            !isPro;
                          const isSelected = ttlHours === opt.value;
                          return (
                            <button
                              key={String(opt.value)}
                              type="button"
                              onClick={() => {
                                if (requiresPro) {
                                  openUpgradeModal("lifespan");
                                  return;
                                }
                                setTtlHours(opt.value);
                              }}
                              aria-pressed={isSelected}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] ${
                                isSelected
                                  ? "border-transparent bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                                  : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                              }`}
                            >
                              {opt.value === "permanent" && (
                                <InfinityIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                              )}
                              <span>{opt.label}</span>
                              {requiresPro && (
                                <span className="rounded bg-amber-500/15 px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                                  Pro
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                        <input
                          type="checkbox"
                          checked={includeStarterPoll ? true : votingEnabled}
                          disabled={includeStarterPoll}
                          onChange={(e) => setVotingEnabled(e.target.checked)}
                          className="h-3.5 w-3.5 accent-zinc-900 transition-all duration-150 disabled:opacity-50 dark:accent-zinc-100"
                        />
                        {isZh ? "允许发起投票" : "Allow polls"}
                      </label>
                    </div>

                    <div className="flex items-center justify-end border-t border-[var(--border-hairline)] pt-3">
                      <button
                        type="button"
                        onClick={() => createFlock({ useCustomOptions: true })}
                        disabled={creating}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-4 text-xs font-semibold text-[var(--accent-contrast)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:opacity-90 disabled:opacity-50"
                      >
                        <span>
                          {creating
                            ? (isZh ? "正在创建快闪群…" : "Creating flock...")
                            : (isZh ? "按此配置开群" : "Create custom flock")}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {error && (
                  <p
                    role="alert"
                    className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-left text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
                  >
                    {error[locale]}
                  </p>
                )}
              </div>

              {/* Animated example conversations happening at each cache */}
              <div
                style={enterDelay(530)}
                className={`mt-6 ${stageClass("animate-hero-feed")}`}
              >
                <HeroCacheFeed
                  activeCacheSlug={activeCacheSlug}
                  onSelectCache={setActiveCacheSlug}
                  onSpeakerChange={handleSpeakerChange}
                  paused={!revealReady}
                />
              </div>

              {/* Mobile / tablet globe stage below feed */}
              {isDesktop === false && (
                <div
                  style={enterDelay(620)}
                  className={`mt-5 h-[330px] overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/65 sm:h-[380px] lg:hidden ${stageClass("animate-hero-feed")}`}
                >
                  <HeroGlobeCanvas
                    placement="mobile-stage"
                    revealReady={revealReady}
                    activeCacheSlug={activeCacheSlug}
                    speakerAgentIdRef={activeSpeakerAgentIdRef}
                    onSelectCache={setActiveCacheSlug}
                  />
                </div>
              )}
            </div>
          </div>
        </section>

        <LandingBelowFold
          creating={creating}
          onCreateFlock={handleCreateDefaultFlock}
          onFocusOpenLocation={handleFocusOpenLocation}
          onLaunchPoll={handleLaunchPoll}
          onOpenSetupForIntent={openSetupForIntent}
        />
      </main>

      <LandingFooter onOpenPrivacy={handleOpenPrivacy} />
    </div>
  );
}
