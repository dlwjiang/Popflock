"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Pin,
  PinOff,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { formatRelativeTime } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";
import { SimpleMarkdown } from "@/lib/markdown";
import type { MentionTarget } from "@/lib/mentions";
import type { AiOrganizeMode, PinnedAiSummary } from "@/lib/types";
import { MorphText } from "./MorphText";

const MODES = [
  { id: "organize", label: ["Themes", "主题归类"], hint: ["Cluster themes & consensus", "归纳主题与共识"] },
  { id: "summary", label: ["Summary", "精华摘要"], hint: ["Crisp TL;DR + bullets", "提炼概要与要点"] },
  { id: "actions", label: ["Action Items", "行动事项"], hint: ["Decisions & next steps", "梳理决定与后续行动"] },
  { id: "handoff", label: ["Agent Brief", "智能体简报"], hint: ["Structured AI handoff", "生成结构化的智能体交接简报"] },
] as const;

export function AiOrganizePanel({
  activeSummary,
  mentions,
  isPinned,
  isHost,
  aiConfigured,
  loading,
  error,
  onRun,
  onPinCurrent,
  onUnpin,
  onClose,
}: {
  activeSummary: PinnedAiSummary | null;
  mentions?: readonly MentionTarget[];
  isPinned: boolean;
  isHost: boolean;
  aiConfigured: boolean;
  loading: boolean;
  error: string | null;
  onRun: (mode: AiOrganizeMode, customPrompt: string, pinResult: boolean) => void;
  onPinCurrent?: (summary: PinnedAiSummary) => void;
  onUnpin: () => void;
  onClose: () => void;
}) {
  const { locale, isZh } = useLocale();
  const [mode, setMode] = useState<AiOrganizeMode>(activeSummary?.mode ?? "organize");
  const [customPrompt, setCustomPrompt] = useState("");
  const [copied, setCopied] = useState(false);
  const [morphAfterLoad, setMorphAfterLoad] = useState(false);

  useEffect(() => {
    if (loading) {
      setMorphAfterLoad(true);
    } else if (morphAfterLoad) {
      setMorphAfterLoad(false);
    }
  }, [loading, morphAfterLoad]);

  const handleCopy = async () => {
    if (!activeSummary) return;
    try {
      await navigator.clipboard.writeText(activeSummary.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <section className="animate-panel-enter overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[0_2px_10px_rgba(0,0,0,0.04)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <span className="text-sm font-semibold tracking-tight">{isZh ? "AI 摘要" : "AI Recap"}</span>
          {isPinned ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
              <Pin className="h-2.5 w-2.5" />
              {isZh ? "已置顶至快闪群" : "Pinned for flock"}
            </span>
          ) : activeSummary ? (
            <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
              {isZh ? "仅你可见的预览" : "Private preview · only visible to you"}
            </span>
          ) : null}
          {!aiConfigured && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
              {isZh ? "快速大纲模式" : "Quick outline"}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={isZh ? "关闭 AI 摘要面板" : "Close AI Recap panel"}
          className="rounded-lg p-2 text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] sm:p-1"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Controls */}
      <div className="space-y-3 border-b border-[var(--border-hairline)] px-4 py-3">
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

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!loading) onRun(mode, customPrompt, false);
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            maxLength={300}
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            aria-label={isZh ? "总结重点（可选）" : "Optional focus"}
            placeholder={isZh ? "可选：指定总结重点，例如按可行性选出前三个方案…" : "Optional focus (e.g. rank top 3 ideas by feasibility)…"}
            className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--ink-primary)] sm:text-xs"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading
              ? (isZh ? "生成中…" : "Generating…")
              : activeSummary
                ? (isZh ? "重新生成" : "Re-run")
                : (isZh ? "生成摘要" : "Generate recap")}
          </button>
        </form>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </p>
        )}
      </div>

      {/* Output */}
      {loading ? (
        <div role="status" aria-label={isZh ? "正在生成 AI 总结" : "Generating AI recap"} className="px-4 py-3.5">
          <div aria-hidden="true" className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="animate-shimmer h-3 w-full rounded-full bg-[var(--bg-subtle)]" />
            <div className="animate-shimmer h-3 w-[88%] rounded-full bg-[var(--bg-subtle)]" />
            <div className="animate-shimmer h-3 w-[62%] rounded-full bg-[var(--bg-subtle)]" />
          </div>
        </div>
      ) : activeSummary && (
        <div className="px-4 py-3.5">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
            <span>
              <strong className="font-semibold text-[var(--ink-secondary)]">
                {activeSummary.title}
              </strong>{" "}
              · {isZh
                ? `${activeSummary.slotCount} 条帖子`
                : `${activeSummary.slotCount} ${activeSummary.slotCount === 1 ? "post" : "posts"}`} ·{" "}
              <span className="font-mono-code">{activeSummary.model}</span> ·{" "}
              {formatRelativeTime(activeSummary.generatedAt, undefined, locale)}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] sm:px-2 sm:py-1"
              >
                {copied ? (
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

              {isHost && !isPinned && onPinCurrent && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onPinCurrent(activeSummary)}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 sm:px-2 sm:py-1"
                >
                  <Pin className="h-3 w-3" />
                  {isZh ? "置顶给大家" : "Pin for flock"}
                </button>
              )}

              {isHost && isPinned && (
                <button
                  type="button"
                  onClick={onUnpin}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] sm:px-2 sm:py-1"
                >
                  <PinOff className="h-3 w-3" />
                  {isZh ? "取消置顶" : "Unpin"}
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <MorphText
              text={activeSummary.content}
              mentions={mentions}
              animateOnMount={morphAfterLoad}
            >
              <SimpleMarkdown content={activeSummary.content} mentions={mentions} />
            </MorphText>
          </div>
          <p className="mt-2 text-[11px] text-[var(--ink-muted)]">
            {isZh ? "AI 摘要不会修改任何人的原始帖子。" : "AI Recap never alters anyone's original posts."}
          </p>
        </div>
      )}
    </section>
  );
}
