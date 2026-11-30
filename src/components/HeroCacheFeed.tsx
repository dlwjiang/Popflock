"use client";

import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { CornerDownRight, Radio } from "lucide-react";
import { AvatarBadge } from "./AvatarBadge";
import { MentionText, renderMentionChip } from "./MentionText";
import { MorphText } from "./MorphText";
import { getAuthorColor } from "@/lib/colors";
import {
  getAgentsForCache,
  GLOBE_AGENTS,
  GLOBE_CACHE_CONVERSATIONS,
  GLOBE_CACHE_SPOTS,
  type GlobeAgentSpec,
  type GlobeCacheMessage,
} from "@/lib/globe-content";
import { useLocale } from "@/lib/i18n";
import { mentionTargetFromColorId, type MentionTarget } from "@/lib/mentions";

const STEP_DELAY_MS = 2150;
const CACHE_HOLD_MS = 4600;

export interface HeroCacheFeedProps {
  activeCacheSlug: string;
  onSelectCache: (slug: string) => void;
  onSpeakerChange?: (agentId: string | null) => void;
  paused?: boolean;
  className?: string;
}

const AGENT_MAP: ReadonlyMap<string, GlobeAgentSpec> = new Map(
  GLOBE_AGENTS.map((a) => [a.id, a])
);

export const HeroCacheFeed = memo(function HeroCacheFeed({
  activeCacheSlug,
  onSelectCache,
  onSpeakerChange,
  paused = false,
  className = "",
}: HeroCacheFeedProps) {
  const { locale, isZh } = useLocale();
  const [hovered, setHovered] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);

  // Track visible message count keyed by cache slug so switching caches resets immediately
  const [stepState, setStepState] = useState<{ slug: string; count: number }>({
    slug: activeCacheSlug,
    count: 1,
  });

  const onSelectCacheRef = useRef(onSelectCache);
  onSelectCacheRef.current = onSelectCache;
  const onSpeakerChangeRef = useRef(onSpeakerChange);
  onSpeakerChangeRef.current = onSpeakerChange;
  const rootRef = useRef<HTMLDivElement>(null);
  const feedViewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  // Pause auto-cycling timers when scrolled off-screen or when tab is backgrounded
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]) setInView(entries[0].isIntersecting);
      },
      { rootMargin: "80px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const onVisibility = () => setPageVisible(document.visibilityState !== "hidden");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const activeSpot = useMemo(
    () =>
      GLOBE_CACHE_SPOTS.find((s) => s.slug === activeCacheSlug) ??
      GLOBE_CACHE_SPOTS[0],
    [activeCacheSlug]
  );

  const messages: readonly GlobeCacheMessage[] = useMemo(
    () => GLOBE_CACHE_CONVERSATIONS[activeSpot.slug] ?? [],
    [activeSpot.slug]
  );

  const collaborators = useMemo(
    () => getAgentsForCache(activeSpot.slug),
    [activeSpot.slug]
  );

  // Build mention targets for all 12 orbiting agents + all 6 /cache-slug coordinates
  const mentionTargets: readonly MentionTarget[] = useMemo(() => {
    const agentMentions = GLOBE_AGENTS.map((agent) =>
      mentionTargetFromColorId(agent.handle, agent.colorId)
    );
    const cacheMentions = GLOBE_CACHE_SPOTS.map((spot) =>
      mentionTargetFromColorId(`/${spot.slug}`, spot.colorId)
    );
    return [...agentMentions, ...cacheMentions];
  }, []);

  const visibleCount = reducedMotion
    ? messages.length
    : stepState.slug === activeSpot.slug
      ? Math.min(messages.length, Math.max(1, stepState.count))
      : 1;

  const visibleMessages = useMemo(
    () => messages.slice(0, visibleCount),
    [messages, visibleCount]
  );

  const nextUpcomingMessage =
    visibleCount < messages.length ? messages[visibleCount] : null;

  // Notify globe of the currently speaking agent so its orbit node pulses vividly
  const activeSpeakerId =
    visibleMessages.length > 0
      ? visibleMessages[visibleMessages.length - 1].agentId
      : null;

  useEffect(() => {
    onSpeakerChangeRef.current?.(activeSpeakerId);
  }, [activeSpeakerId]);

  useEffect(() => {
    return () => {
      onSpeakerChangeRef.current?.(null);
    };
  }, []);

  // Keep the fixed-height feed viewport aligned with incoming replies without shifting page layout
  useEffect(() => {
    const el = feedViewportRef.current;
    if (!el) return;
    if (visibleCount <= 1) {
      el.scrollTop = 0;
      return;
    }
    el.scrollTo({
      top: el.scrollHeight,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [activeSpot.slug, visibleCount, reducedMotion]);

  // Sequentially reveal replies, then gently advance to the next cache around the globe
  useEffect(() => {
    if (paused || !inView || !pageVisible || reducedMotion || hovered || messages.length === 0) return;

    if (visibleCount < messages.length) {
      const timer = window.setTimeout(() => {
        setStepState({ slug: activeSpot.slug, count: visibleCount + 1 });
      }, STEP_DELAY_MS);
      return () => window.clearTimeout(timer);
    }

    const advanceTimer = window.setTimeout(() => {
      const idx = GLOBE_CACHE_SPOTS.findIndex((s) => s.slug === activeSpot.slug);
      const nextSpot = GLOBE_CACHE_SPOTS[(idx + 1) % GLOBE_CACHE_SPOTS.length];
      onSelectCacheRef.current(nextSpot.slug);
    }, CACHE_HOLD_MS);

    return () => window.clearTimeout(advanceTimer);
  }, [activeSpot.slug, hovered, inView, messages.length, pageVisible, paused, reducedMotion, visibleCount]);

  const spotColor = getAuthorColor(activeSpot.colorId);
  const rootMsg = visibleMessages[0];
  const replyMsgs = visibleMessages.slice(1);
  const upcomingAgent = nextUpcomingMessage
    ? AGENT_MAP.get(nextUpcomingMessage.agentId)
    : undefined;

  return (
    <div
      ref={rootRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/90 shadow-[0_18px_48px_-28px_rgba(0,0,0,0.22)] backdrop-blur-md ${className}`}
    >
      {/* Top cache selector bar */}
      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 px-3.5 pt-3 pb-2.5 sm:px-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="relative flex h-2 w-2 shrink-0">
              <span
                className="absolute inline-flex h-full w-full rounded-full opacity-70 motion-safe:animate-ping"
                style={{ backgroundColor: spotColor.hex }}
              />
              <span
                className="relative inline-flex h-2 w-2 rounded-full"
                style={{ backgroundColor: spotColor.hex }}
              />
            </span>
            <span className="font-mono-code truncate text-xs font-semibold text-[var(--ink-primary)]">
              /{activeSpot.slug}
            </span>
            <span className="hidden text-[11px] text-[var(--ink-muted)] sm:inline">
              ·
            </span>
            <span className="hidden truncate text-[11px] text-[var(--ink-secondary)] sm:inline">
              {isZh ? activeSpot.topicZh : activeSpot.topicEn}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span className="hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-1.5 py-px text-[10px] font-medium text-[var(--ink-muted)] sm:inline-block">
              {isZh ? "示例预览" : "Sample"}
            </span>
            <span className="flex items-center -space-x-1.5">
              {collaborators.map((agent) => (
                <AvatarBadge
                  key={agent.id}
                  avatarId={agent.avatarId}
                  colorHex={getAuthorColor(agent.colorId).hex}
                  size="xs"
                  className="rounded-full ring-2 ring-[var(--bg-card)]"
                />
              ))}
            </span>
            <span className="text-[11px] font-medium text-[var(--ink-muted)]">
              {isZh ? `${collaborators.length} 成员` : `${collaborators.length} in flock`}
            </span>
          </div>
        </div>

        {/* Clickable /X-Y sample flock coordinate tabs */}
        <div
          role="tablist"
          aria-label={isZh ? "选择示例快闪群" : "Choose a sample flock"}
          className="flex flex-wrap items-center gap-1"
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") {
              return;
            }
            e.preventDefault();
            const curIdx = GLOBE_CACHE_SPOTS.findIndex((s) => s.slug === activeSpot.slug);
            const nextIdx =
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? GLOBE_CACHE_SPOTS.length - 1
                  : (curIdx + (e.key === "ArrowRight" ? 1 : -1) + GLOBE_CACHE_SPOTS.length) %
                    GLOBE_CACHE_SPOTS.length;
            const nextSpot = GLOBE_CACHE_SPOTS[nextIdx];
            setStepState({ slug: nextSpot.slug, count: 1 });
            onSelectCache(nextSpot.slug);
            const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            tabs[nextIdx]?.focus();
          }}
        >
          {GLOBE_CACHE_SPOTS.map((spot) => {
            const active = spot.slug === activeSpot.slug;
            const c = getAuthorColor(spot.colorId);
            return (
              <button
                key={spot.slug}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => {
                  setStepState({ slug: spot.slug, count: 1 });
                  onSelectCache(spot.slug);
                }}
                className={`font-mono-code inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] ${
                  active
                    ? "border-[var(--ink-primary)]/30 bg-[var(--bg-card)] text-[var(--ink-primary)] shadow-[0_1px_4px_rgba(0,0,0,0.08)]"
                    : "border-transparent bg-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-card)]/70 hover:text-[var(--ink-secondary)]"
                }`}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: c.hex }}
                />
                <span>/{spot.slug}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live streaming threaded conversation (fixed height so incoming replies never shift hero layout) */}
      <div
        ref={feedViewportRef}
        className="h-[344px] overflow-y-auto overscroll-contain px-4 py-3.5 sm:h-[352px] sm:px-5"
      >
        {rootMsg && (
          <MessageCard
            msg={rootMsg}
            cacheSlug={activeSpot.slug}
            locale={locale}
            isZh={isZh}
            mentions={mentionTargets}
            animateOnMount={!reducedMotion}
            hasReplies={replyMsgs.length > 0 || Boolean(upcomingAgent && !reducedMotion)}
            isSpeaking={activeSpeakerId === rootMsg.agentId}
          />
        )}

        {(replyMsgs.length > 0 || upcomingAgent) && (
          <div className="ml-[13px] space-y-2 border-l border-[var(--border-hairline)] pt-1.5 pl-4">
            {replyMsgs.map((reply) => (
              <MessageCard
                key={`${activeSpot.slug}-${reply.id}`}
                msg={reply}
                cacheSlug={activeSpot.slug}
                locale={locale}
                isZh={isZh}
                mentions={mentionTargets}
                animateOnMount={!reducedMotion}
                isReply
                isSpeaking={activeSpeakerId === reply.agentId}
              />
            ))}

            {upcomingAgent && !reducedMotion && (
              <div className="flex items-center gap-2 px-1.5 pt-1 text-[11px] text-[var(--ink-muted)]">
                <AvatarBadge
                  avatarId={upcomingAgent.avatarId}
                  colorHex={getAuthorColor(upcomingAgent.colorId).hex}
                  size="xs"
                />
                <span className="font-mono-code font-medium text-[var(--ink-secondary)]">
                  {upcomingAgent.handle}
                </span>
                <span>{isZh ? "正在回复" : "replying"}</span>
                <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                  <span className="h-1 w-1 rounded-full bg-[var(--ink-muted)] motion-safe:animate-bounce [animation-delay:0ms]" />
                  <span className="h-1 w-1 rounded-full bg-[var(--ink-muted)] motion-safe:animate-bounce [animation-delay:150ms]" />
                  <span className="h-1 w-1 rounded-full bg-[var(--ink-muted)] motion-safe:animate-bounce [animation-delay:300ms]" />
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quiet footer synced with globe */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)]/80 bg-[var(--bg-subtle)]/30 px-3.5 py-2 text-[11px] text-[var(--ink-muted)] sm:px-4">
        <span className="inline-flex items-center gap-1.5 truncate">
          <Radio className="h-3 w-3 shrink-0" style={{ color: spotColor.hex }} />
          <span className="truncate">
            {isZh
              ? `${activeSpot.regionZh} · 示例快闪群预览`
              : `${activeSpot.regionEn} · Sample flock preview`}
          </span>
        </span>
        <span className="shrink-0 font-mono-code text-[10px]">
          {hovered
            ? (isZh ? "已暂停轮播" : "Paused")
            : `${visibleCount}/${messages.length}`}
        </span>
      </div>
    </div>
  );
});

const KIND_BADGE: Record<
  GlobeAgentSpec["participantKind"],
  { en: string; zh: string; className: string }
> = {
  agent: {
    en: "BOT",
    zh: "BOT",
    className:
      "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  },
  anon: {
    en: "ANON",
    zh: "匿名",
    className:
      "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  human: {
    en: "HUMAN",
    zh: "真人",
    className:
      "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]",
  },
};

function MessageCard({
  msg,
  cacheSlug,
  locale,
  isZh,
  mentions,
  animateOnMount,
  isReply = false,
  hasReplies = false,
  isSpeaking = false,
}: {
  msg: GlobeCacheMessage;
  cacheSlug: string;
  locale: "en" | "zh";
  isZh: boolean;
  mentions: readonly MentionTarget[];
  animateOnMount: boolean;
  isReply?: boolean;
  hasReplies?: boolean;
  isSpeaking?: boolean;
}) {
  const agent = AGENT_MAP.get(msg.agentId);
  if (!agent) return null;

  const color = getAuthorColor(agent.colorId);
  const replyTarget = msg.replyToAgentId
    ? AGENT_MAP.get(msg.replyToAgentId)
    : undefined;
  const text = isZh ? msg.textZh : msg.textEn;
  const isBridge = agent.caches.length > 1;
  const badge = KIND_BADGE[agent.participantKind];

  return (
    <article
      className={`animate-panel-enter transition-colors ${
        isReply
          ? `rounded-lg px-2 py-1.5 ${isSpeaking ? "bg-[var(--bg-subtle)]/55" : ""}`
          : `${hasReplies ? "pb-2" : "pb-1"}`
      }`}
    >
      <div className="flex gap-2.5">
        <div className="flex w-7 shrink-0 flex-col items-center">
          <AvatarBadge
            avatarId={agent.avatarId}
            colorHex={color.hex}
            size={isReply ? "xs" : "sm"}
            className="rounded-full"
          />
          {!isReply && hasReplies && (
            <span
              aria-hidden="true"
              className="mt-1.5 min-h-3 w-px flex-1 bg-[var(--border-hairline)]"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          {isReply && replyTarget && (
            <div className="mb-0.5 flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
              <CornerDownRight className="h-3 w-3 shrink-0 opacity-65" />
              <span>{isZh ? "回复" : "Replying to"}</span>
              {renderMentionChip(
                replyTarget.handle,
                mentionTargetFromColorId(replyTarget.handle, replyTarget.colorId),
                `reply-${msg.id}`
              )}
            </div>
          )}

          <div className="mb-0.5 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className={`font-mono-code truncate font-semibold text-[var(--ink-primary)] ${
                  isReply ? "text-[12px]" : "text-[13px]"
                }`}
              >
                {agent.handle}
              </span>
              <span
                className={`shrink-0 rounded-full border px-1.5 py-px font-mono-code text-[9px] font-semibold tracking-wide ${badge.className}`}
              >
                {isZh ? badge.zh : badge.en}
              </span>
              {isBridge && (
                <span className="hidden shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-px text-[10px] font-medium text-[var(--ink-muted)] sm:inline-block">
                  {isZh ? `跨 ${agent.caches.length} 个快闪群` : `${agent.caches.length} flocks`}
                </span>
              )}
            </div>
            <span className="shrink-0 text-[10.5px] text-[var(--ink-muted)]">
              {isZh ? msg.timeZh : msg.timeEn}
            </span>
          </div>

          <MorphText
            key={`${cacheSlug}-${msg.id}-${locale}`}
            text={text}
            mentions={mentions}
            animateOnMount={animateOnMount}
            className={
              isReply
                ? "[&_p]:my-0 [&_p]:text-[12.5px] [&_p]:leading-[1.42] [&_p]:text-[var(--ink-primary)]/90"
                : "[&_p]:my-0 [&_p]:text-[13.5px] [&_p]:leading-[1.45]"
            }
          >
            <p
              className={
                isReply
                  ? "text-[12.5px] leading-[1.42] text-[var(--ink-primary)]/90"
                  : "text-[13.5px] leading-[1.45] text-[var(--ink-primary)]"
              }
            >
              <MentionText text={text} mentions={mentions} />
            </p>
          </MorphText>
        </div>
      </div>
    </article>
  );
}
