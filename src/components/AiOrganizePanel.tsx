"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { formatRelativeTime } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";
import { SimpleMarkdown } from "@/lib/markdown";
import type { MentionTarget } from "@/lib/mentions";
import { getRecapKey } from "@/lib/recaps";
import type { AiOrganizeMode, PinnedAiSummary } from "@/lib/types";
import { MorphText } from "./MorphText";

const MODES = [
  { id: "organize", label: ["Themes", "主题归类"], hint: ["Cluster themes & consensus", "归纳主题与共识"] },
  { id: "summary", label: ["Summary", "精华摘要"], hint: ["Crisp TL;DR + bullets", "提炼概要与要点"] },
  { id: "actions", label: ["Action Items", "行动事项"], hint: ["Decisions & next steps", "梳理决定与后续行动"] },
  { id: "handoff", label: ["Agent Brief", "智能体简报"], hint: ["Structured AI handoff", "生成结构化的智能体交接简报"] },
] as const;

function modeShortLabel(mode: AiOrganizeMode, isZh: boolean): string {
  const found = MODES.find((m) => m.id === mode);
  return found ? found.label[isZh ? 1 : 0] : mode;
}

export function AiOrganizePanel({
  recaps,
  totalRecapCount,
  searchQuery,
  mentions,
  isHost,
  showGenerator,
  aiConfigured,
  aiCallsUsed = 0,
  aiCallsLimit = null,
  loading,
  error,
  onToggleGenerator,
  onRun,
  onDeleteRecap,
  onUpgrade,
}: {
  recaps: readonly PinnedAiSummary[];
  totalRecapCount?: number;
  searchQuery?: string;
  mentions?: readonly MentionTarget[];
  isHost: boolean;
  showGenerator: boolean;
  aiConfigured: boolean;
  aiCallsUsed?: number;
  aiCallsLimit?: number | null;
  loading: boolean;
  error: string | null;
  onToggleGenerator: (open: boolean) => void;
  onRun: (mode: AiOrganizeMode, customPrompt: string) => void;
  onDeleteRecap?: (recap: PinnedAiSummary) => void;
  onUpgrade?: () => void;
}) {
  const { locale, isZh } = useLocale();
  const [mode, setMode] = useState<AiOrganizeMode>(recaps[0]?.mode ?? "organize");
  const [customPrompt, setCustomPrompt] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [morphAfterLoad, setMorphAfterLoad] = useState(false);

  const totalCount = totalRecapCount ?? recaps.length;
  const remainingCalls =
    aiCallsLimit !== null ? Math.max(0, aiCallsLimit - aiCallsUsed) : null;
  const isQuotaExhausted = aiConfigured && remainingCalls === 0;
  const generatorVisible = isHost && (showGenerator || totalCount === 0);

  useEffect(() => {
    if (loading) {
      setMorphAfterLoad(true);
    } else if (morphAfterLoad) {
      setMorphAfterLoad(false);
    }
  }, [loading, morphAfterLoad]);

  const handleCopy = async (recap: PinnedAiSummary, key: string) => {
    try {
      await navigator.clipboard.writeText(recap.content);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <section
      aria-label={isZh ? "AI 摘要" : "AI Recaps"}
      className="animate-panel-enter"
    >
      {/* Tab Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-[var(--room-px)] py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <h2 className="text-sm font-semibold tracking-tight text-[var(--ink-primary)]">
            {isZh ? "AI 摘要" : "AI Recaps"}
          </h2>
          {totalCount > 0 && (
            <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 font-mono-code text-[10px] font-semibold tabular-nums text-[var(--ink-secondary)]">
              {totalCount}
            </span>
          )}
          <span className="text-[11px] text-[var(--ink-muted)]">
            {isZh ? "主持人发布 · 全员可见" : "By host · Public"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isHost && totalCount > 0 && (
            <button
              type="button"
              onClick={() => onToggleGenerator(!showGenerator)}
              aria-expanded={showGenerator}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                showGenerator
                  ? "border-[var(--ink-primary)] bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <Plus className={`h-3 w-3 transition-transform ${showGenerator ? "rotate-45" : ""}`} />
              <span>{isZh ? (showGenerator ? "收起生成" : "生成新摘要") : (showGenerator ? "Close" : "New recap")}</span>
            </button>
          )}
        </div>
      </div>

      {/* Host-only Generator Controls */}
      {generatorVisible && (
        <div className="space-y-3 border-b border-[var(--border-hairline)] bg-[var(--bg-card)] px-[var(--room-px)] py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  title={m.hint[isZh ? 1 : 0]}
                  aria-pressed={mode === m.id}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    mode === m.id
                      ? "border-[var(--ink-primary)] bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {m.label[isZh ? 1 : 0]}
                </button>
              ))}
            </div>

            {!aiConfigured ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                {isZh ? "快速大纲模式" : "Quick outline"}
              </span>
            ) : aiCallsLimit === null ? (
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
                {isZh ? "Pro · 不限次数" : "Pro · Unlimited"}
              </span>
            ) : (
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium tabular-nums ${
                  remainingCalls === 0
                    ? "border-rose-300/80 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                    : remainingCalls !== null && remainingCalls <= 2
                      ? "border-amber-300/80 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
                      : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-muted)]"
                }`}
              >
                {isZh
                  ? `剩余 ${remainingCalls}/${aiCallsLimit} 次免费摘要`
                  : `${remainingCalls}/${aiCallsLimit} free left`}
              </span>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (isQuotaExhausted) {
                onUpgrade?.();
                return;
              }
              if (!loading) {
                onRun(mode, customPrompt);
                setCustomPrompt("");
              }
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <input
              type="text"
              maxLength={300}
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              disabled={isQuotaExhausted}
              aria-label={isZh ? "总结重点（可选）" : "Optional focus"}
              placeholder={
                isZh
                  ? "可选：指定总结重点，例如按可行性选出前三个方案…"
                  : "Optional focus (e.g. rank top 3 ideas by feasibility)…"
              }
              className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--ink-primary)] disabled:opacity-50 sm:text-xs"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-50"
            >
              {isQuotaExhausted ? (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  {isZh ? "升级 Pro 解锁不限次" : "Upgrade for unlimited"}
                </>
              ) : (
                <>
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                  {loading
                    ? (isZh ? "生成中…" : "Generating…")
                    : (isZh ? "生成并公开发布" : "Generate & publish")}
                </>
              )}
            </button>
          </form>

          <p className="text-[11px] text-[var(--ink-muted)]">
            {isZh
              ? "仅主持人可生成；发布后的摘要将显示在此标签页中，供所有人查阅。"
              : "Host-only generation. Published recaps appear in this tab for everyone to read."}
          </p>

          {isQuotaExhausted && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/70 bg-amber-50/75 px-3 py-2 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100">
              <span>
                {isZh
                  ? `此快闪群的 ${aiCallsLimit} 次免费 AI 摘要已全部用完。升级 Pro 即可不限次数生成摘要。`
                  : `All ${aiCallsLimit} free AI Recaps for this flock have been used. Upgrade to Pro for unlimited recaps.`}
              </span>
              {onUpgrade && (
                <button
                  type="button"
                  onClick={onUpgrade}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent-ink)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-contrast)] transition hover:opacity-90"
                >
                  <Sparkles className="h-3 w-3" />
                  {isZh ? "升级 Pro" : "Upgrade to Pro"}
                </button>
              )}
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          )}
        </div>
      )}

      {/* Pending Recap Shimmer */}
      {loading && (
        <div
          role="status"
          aria-label={isZh ? "正在生成 AI 摘要" : "Generating AI recap"}
          className="border-b border-[var(--border-hairline)] px-[var(--room-px)] py-4"
        >
          <div
            aria-hidden="true"
            className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5"
          >
            <div className="animate-shimmer h-3 w-full rounded-full bg-[var(--bg-subtle)]" />
            <div className="animate-shimmer h-3 w-[88%] rounded-full bg-[var(--bg-subtle)]" />
            <div className="animate-shimmer h-3 w-[62%] rounded-full bg-[var(--bg-subtle)]" />
          </div>
        </div>
      )}

      {/* All Published Recaps Feed (newest first) */}
      {recaps.length > 0 ? (
        <>
          <div className="divide-y divide-[var(--border-hairline)]">
            {recaps.map((recap, idx) => {
              const key = getRecapKey(recap);
              const modeLabel = modeShortLabel(recap.mode, isZh);
              return (
                <article
                  key={key}
                  className="px-[var(--room-px)] py-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--ink-muted)]">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-primary)]">
                        {idx === 0 && (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                          />
                        )}
                        {modeLabel}
                      </span>
                      {idx === 0 && recaps.length > 1 && (
                        <span className="font-mono-code text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                          {isZh ? "最新" : "Latest"}
                        </span>
                      )}
                      <span>
                        {isZh
                          ? `${recap.slotCount} 条帖子`
                          : `${recap.slotCount} ${recap.slotCount === 1 ? "post" : "posts"}`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-code">{recap.model}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {formatRelativeTime(recap.generatedAt, undefined, locale)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopy(recap, key);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] sm:px-2 sm:py-1"
                      >
                        {copiedKey === key ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                            {isZh ? "已复制" : "Copied"}
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            {isZh ? "复制 Markdown" : "Copy MD"}
                          </>
                        )}
                      </button>

                      {isHost && onDeleteRecap && (
                        <button
                          type="button"
                          onClick={() => onDeleteRecap(recap)}
                          title={isZh ? "移除此摘要" : "Remove this recap"}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] transition hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 dark:hover:text-red-300 sm:px-2 sm:py-1"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{isZh ? "移除" : "Remove"}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <h3 className="text-[15px] font-semibold leading-snug text-[var(--ink-primary)]">
                      {recap.title}
                    </h3>
                    {recap.customPrompt && (
                      <span className="inline-flex max-w-full items-center truncate rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
                        “{recap.customPrompt}”
                      </span>
                    )}
                  </div>

                  <div className="mt-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/75 px-3.5 py-3">
                    {idx === 0 ? (
                      <MorphText
                        text={recap.content}
                        mentions={mentions}
                        animateOnMount={morphAfterLoad}
                      >
                        <SimpleMarkdown content={recap.content} mentions={mentions} />
                      </MorphText>
                    ) : (
                      <SimpleMarkdown content={recap.content} mentions={mentions} />
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <p className="border-t border-[var(--border-hairline)] px-[var(--room-px)] py-3 text-[11px] text-[var(--ink-muted)]">
            {isZh
              ? "AI 摘要不会修改任何人的原始帖子。"
              : "AI Recaps never alter anyone's original posts."}
          </p>
        </>
      ) : !loading ? (
        <div className="px-6 py-14 text-center">
          <p className="text-sm font-semibold text-[var(--ink-primary)]">
            {searchQuery?.trim()
              ? (isZh ? "没有匹配的 AI 摘要" : "No matching AI recaps")
              : (isZh ? "还没有发布 AI 摘要" : "No AI recaps yet")}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            {searchQuery?.trim()
              ? (isZh ? "试试换个关键词或清除搜索。" : "Try clearing your search query.")
              : isHost
                ? (isZh ? "在上方选择一个模式，为全员生成第一份摘要。" : "Pick a mode above to publish the first AI recap for everyone.")
                : (isZh ? "主持人发布 AI 摘要后会显示在这里。" : "Published AI recaps from the host will appear here.")}
          </p>
        </div>
      ) : null}
    </section>
  );
}
