"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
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
  mentions,
  isHost,
  showGenerator,
  expanded,
  aiConfigured,
  aiCallsUsed = 0,
  aiCallsLimit = null,
  loading,
  error,
  onToggleGenerator,
  onToggleExpanded,
  onRun,
  onDeleteRecap,
  onUpgrade,
  onCloseEmpty,
}: {
  recaps: readonly PinnedAiSummary[];
  mentions?: readonly MentionTarget[];
  isHost: boolean;
  showGenerator: boolean;
  expanded: boolean;
  aiConfigured: boolean;
  aiCallsUsed?: number;
  aiCallsLimit?: number | null;
  loading: boolean;
  error: string | null;
  onToggleGenerator: (open: boolean) => void;
  onToggleExpanded: (open: boolean) => void;
  onRun: (mode: AiOrganizeMode, customPrompt: string) => void;
  onDeleteRecap?: (recap: PinnedAiSummary) => void;
  onUpgrade?: () => void;
  onCloseEmpty?: () => void;
}) {
  const { locale, isZh } = useLocale();
  const [selectedKey, setSelectedKey] = useState<string | null>(
    recaps[0] ? getRecapKey(recaps[0]) : null
  );
  const [mode, setMode] = useState<AiOrganizeMode>(recaps[0]?.mode ?? "organize");
  const [customPrompt, setCustomPrompt] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [morphAfterLoad, setMorphAfterLoad] = useState(false);

  const newestKey = recaps[0] ? getRecapKey(recaps[0]) : null;
  const [lastNewestKey, setLastNewestKey] = useState<string | null>(newestKey);

  // Auto-select the newest recap whenever the host publishes a fresh one
  if (newestKey !== lastNewestKey) {
    setLastNewestKey(newestKey);
    if (newestKey) {
      setSelectedKey(newestKey);
    }
  }

  const activeIndex = Math.max(
    0,
    recaps.findIndex((r) => getRecapKey(r) === selectedKey)
  );
  const activeRecap = recaps[activeIndex] ?? recaps[0] ?? null;
  const activeKey = activeRecap ? getRecapKey(activeRecap) : null;

  const remainingCalls =
    aiCallsLimit !== null ? Math.max(0, aiCallsLimit - aiCallsUsed) : null;
  const isQuotaExhausted = aiConfigured && remainingCalls === 0;
  const generatorVisible = isHost && (showGenerator || recaps.length === 0);

  useEffect(() => {
    if (loading) {
      setMorphAfterLoad(true);
    } else if (morphAfterLoad) {
      setMorphAfterLoad(false);
    }
  }, [loading, morphAfterLoad]);

  const handleCopy = async () => {
    if (!activeRecap || !activeKey) return;
    try {
      await navigator.clipboard.writeText(activeRecap.content);
      setCopiedKey(activeKey);
      setTimeout(() => setCopiedKey((curr) => (curr === activeKey ? null : curr)), 1600);
    } catch {
      // ignore
    }
  };

  const handleStep = (delta: number) => {
    if (recaps.length <= 1) return;
    const nextIndex = (activeIndex + delta + recaps.length) % recaps.length;
    setSelectedKey(getRecapKey(recaps[nextIndex]));
    if (!expanded) onToggleExpanded(true);
  };

  return (
    <section
      aria-label={isZh ? "公开 AI 摘要" : "Public AI Recaps"}
      className="animate-panel-enter overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[0_2px_10px_rgba(0,0,0,0.03)]"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-subtle)]/55 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="text-sm font-semibold tracking-tight text-[var(--ink-primary)]">
            {isZh ? "AI 摘要" : recaps.length > 1 ? "AI Recaps" : "AI Recap"}
          </span>
          {recaps.length > 0 && (
            <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 font-mono-code text-[10px] font-semibold tabular-nums text-[var(--ink-secondary)]">
              {recaps.length}
            </span>
          )}
          {recaps.length > 0 && (
            <span className="text-[11px] text-[var(--ink-muted)]">
              {isZh ? "主持人发布 · 全员可见" : "By host · Public"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {recaps.length > 1 && (
            <div className="mr-0.5 inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] p-0.5">
              <button
                type="button"
                onClick={() => handleStep(-1)}
                aria-label={isZh ? "上一篇摘要" : "Newer recap"}
                className="rounded-full p-1 text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1.5 font-mono-code text-[10px] font-semibold tabular-nums text-[var(--ink-secondary)]">
                {activeIndex + 1}/{recaps.length}
              </span>
              <button
                type="button"
                onClick={() => handleStep(1)}
                aria-label={isZh ? "下一篇摘要" : "Older recap"}
                className="rounded-full p-1 text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {isHost && recaps.length > 0 && (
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

          {recaps.length > 0 ? (
            <button
              type="button"
              onClick={() => onToggleExpanded(!expanded)}
              aria-expanded={expanded}
              aria-label={expanded ? (isZh ? "折叠摘要内容" : "Collapse recap") : (isZh ? "展开摘要内容" : "Expand recap")}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            >
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          ) : isHost && onCloseEmpty ? (
            <button
              type="button"
              onClick={onCloseEmpty}
              aria-label={isZh ? "关闭 AI 摘要面板" : "Close AI Recap panel"}
              className="rounded-lg p-1.5 text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Browsable Recap Pills Strip (always accessible at the top when recaps exist) */}
      {recaps.length > 0 && (
        <div
          role="tablist"
          aria-label={isZh ? "浏览已发布的 AI 摘要" : "Browse published AI recaps"}
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-3.5 py-2 sm:px-4"
        >
          {recaps.map((recap, idx) => {
            const key = getRecapKey(recap);
            const isSelected = key === activeKey;
            const modeLabel = modeShortLabel(recap.mode, isZh);
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setSelectedKey(key);
                  if (!expanded) onToggleExpanded(true);
                }}
                title={recap.customPrompt ? `${recap.title} — ${recap.customPrompt}` : recap.title}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  isSelected
                    ? "border-[var(--ink-primary)] bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {idx === 0 && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isSelected ? "bg-[#24C99E]" : "bg-emerald-500/80"
                    }`}
                  />
                )}
                <span>{modeLabel}</span>
                {recap.customPrompt && (
                  <span
                    className={`max-w-[110px] truncate text-[10px] ${
                      isSelected ? "opacity-80" : "text-[var(--ink-muted)]"
                    }`}
                  >
                    · {recap.customPrompt}
                  </span>
                )}
                <span
                  className={`text-[10px] tabular-nums ${
                    isSelected ? "opacity-75" : "text-[var(--ink-muted)]"
                  }`}
                >
                  {formatRelativeTime(recap.generatedAt, undefined, locale)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Host-only Generator Controls */}
      {generatorVisible && (
        <div className="space-y-3 border-t border-[var(--border-hairline)] bg-[var(--bg-card)] px-3.5 py-3 sm:px-4">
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
              ? "仅主持人可生成；发布后的摘要将置顶公开，供所有人浏览切换。"
              : "Host-only generation. Published recaps appear publicly at the top for everyone to browse."}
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

      {/* Selected Recap Body */}
      {loading ? (
        <div
          role="status"
          aria-label={isZh ? "正在生成 AI 总结" : "Generating AI recap"}
          className="border-t border-[var(--border-hairline)] px-3.5 py-3.5 sm:px-4"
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
      ) : expanded && activeRecap ? (
        <div className="border-t border-[var(--border-hairline)] px-3.5 py-3.5 sm:px-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
              <strong className="font-semibold text-[var(--ink-secondary)]">
                {activeRecap.title}
              </strong>
              <span>·</span>
              <span>
                {isZh
                  ? `${activeRecap.slotCount} 条帖子`
                  : `${activeRecap.slotCount} ${activeRecap.slotCount === 1 ? "post" : "posts"}`}
              </span>
              <span>·</span>
              <span className="font-mono-code">{activeRecap.model}</span>
              <span>·</span>
              <span>{formatRelativeTime(activeRecap.generatedAt, undefined, locale)}</span>
              {activeRecap.customPrompt && (
                <span className="inline-flex max-w-full items-center truncate rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
                  “{activeRecap.customPrompt}”
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void handleCopy();
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] sm:px-2 sm:py-1"
              >
                {copiedKey === activeKey ? (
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
                  onClick={() => onDeleteRecap(activeRecap)}
                  title={isZh ? "移除此摘要" : "Remove this recap"}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] transition hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 dark:hover:text-red-300 sm:px-2 sm:py-1"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>{isZh ? "移除" : "Remove"}</span>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <MorphText
              text={activeRecap.content}
              mentions={mentions}
              animateOnMount={morphAfterLoad}
            >
              <SimpleMarkdown content={activeRecap.content} mentions={mentions} />
            </MorphText>
          </div>
          <p className="mt-2 text-[11px] text-[var(--ink-muted)]">
            {isZh
              ? "AI 摘要不会修改任何人的原始帖子。"
              : "AI Recaps never alter anyone's original posts."}
          </p>
        </div>
      ) : null}
    </section>
  );
}
