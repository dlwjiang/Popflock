"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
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
  { id: "organize", label: ["Organize", "整理"], hint: ["Cluster themes & consensus", "归纳主题与共识"] },
  { id: "summary", label: ["Summary", "摘要"], hint: ["Crisp TL;DR + bullets", "提炼概要与要点"] },
  { id: "actions", label: ["Action Items", "行动事项"], hint: ["Decisions & next steps", "梳理决定与后续行动"] },
  { id: "handoff", label: ["Agent Brief", "智能体简报"], hint: ["Structured AI handoff", "生成结构化的智能体交接简报"] },
] as const;

export function AiOrganizePanel({
  activeSummary,
  mentions,
  isPinned,
  isHost,
  isBlind,
  aiConfigured,
  loading,
  error,
  onRun,
  onRevealAndRun,
  onPinCurrent,
  onUnpin,
  onClose,
}: {
  activeSummary: PinnedAiSummary | null;
  mentions?: readonly MentionTarget[];
  isPinned: boolean;
  isHost: boolean;
  isBlind: boolean;
  aiConfigured: boolean;
  loading: boolean;
  error: string | null;
  onRun: (mode: AiOrganizeMode, customPrompt: string, pinResult: boolean) => void;
  onRevealAndRun?: (mode: AiOrganizeMode) => void;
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
    <section className="animate-panel-enter mb-5 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[0_2px_10px_rgba(0,0,0,0.04)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <span className="text-sm font-semibold tracking-tight">{isZh ? "AI 整理" : "AI Organize"}</span>
          {isPinned && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
              <Pin className="h-2.5 w-2.5" />
              {isZh ? "已置顶" : "Pinned for room"}
            </span>
          )}
          {!aiConfigured && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
              {isZh ? "预览模式（请配置 OPENAI_API_KEY）" : "Preview (add OPENAI_API_KEY)"}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={isZh ? "关闭 AI 整理面板" : "Close AI Organize panel"}
          className="rounded-lg p-1 text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Controls */}
      <div className="space-y-3 border-b border-[var(--border-hairline)] px-4 py-3">
        {isBlind && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <EyeOff className="h-3.5 w-3.5" />
              {isZh ? "盲写模式下，其他泳道已封存。全部揭晓后，AI 才能整理所有内容。" : "Other lanes are sealed in Blind Mode. Reveal first so AI can organize all entries."}
            </span>
            {isHost && onRevealAndRun && (
              <button
                type="button"
                disabled={loading}
                onClick={() => onRevealAndRun(mode)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                <Eye className="h-3 w-3" />
                {isZh ? "揭晓并整理" : "Reveal & Organize"}
              </button>
            )}
          </div>
        )}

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
            aria-label={isZh ? "整理重点（可选）" : "Optional focus"}
            placeholder={isZh ? "可选：指定整理重点，例如按可行性选出前三个方案…" : "Optional focus (e.g. rank top 3 ideas by feasibility)…"}
            className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--ink-primary)] sm:text-xs"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-50 sm:flex-none"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {loading
                ? (isZh ? "整理中…" : "Organizing…")
                : activeSummary
                  ? (isZh ? "重新生成" : "Re-run")
                  : (isZh ? "整理" : "Organize")}
            </button>

            {isHost && (
              <button
                type="button"
                disabled={loading}
                onClick={() => onRun(mode, customPrompt, true)}
                title={isZh ? "生成整理结果并置顶，供所有人查看" : "Generate and pin this synthesis at the top for everyone"}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                <Pin className="h-3.5 w-3.5" />
                <span>{isZh ? "生成并置顶" : "Run & Pin"}</span>
              </button>
            )}
          </div>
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
        <div role="status" aria-label={isZh ? "正在生成整理结果" : "Generating synthesis"} className="px-4 py-3.5">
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
                ? `${activeSummary.slotCount} 条泳道`
                : `${activeSummary.slotCount} ${activeSummary.slotCount === 1 ? "lane" : "lanes"}`} ·{" "}
              <span className="font-mono-code">{activeSummary.model}</span> ·{" "}
              {formatRelativeTime(activeSummary.generatedAt, undefined, locale)}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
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
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                >
                  <Pin className="h-3 w-3" />
                  {isZh ? "置顶到空间" : "Pin for room"}
                </button>
              )}

              {isHost && isPinned && (
                <button
                  type="button"
                  onClick={onUnpin}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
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
            {isZh ? "AI 整理不会修改任何人的受保护泳道。" : "AI synthesis never alters anyone's protected lane."}
          </p>
        </div>
      )}
    </section>
  );
}
