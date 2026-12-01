"use client";

import { useState } from "react";
import { GitBranch, Loader2, Lock, X } from "lucide-react";

interface SpinOffFlockModalProps {
  sourceAuthor: string;
  initialPrompt: string;
  parentHasPin: boolean;
  canInheritPin: boolean;
  defaultTtlHours: number;
  maxTtlHours: number;
  isZh: boolean;
  onClose: () => void;
  onSubmit: (options: {
    prompt: string;
    ttlHours: number;
    inheritPin: boolean;
  }) => Promise<void>;
}

export function SpinOffFlockModal({
  sourceAuthor,
  initialPrompt,
  parentHasPin,
  canInheritPin,
  defaultTtlHours,
  maxTtlHours,
  isZh,
  onClose,
  onSubmit,
}: SpinOffFlockModalProps) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [ttlHours, setTtlHours] = useState(
    Math.max(1, Math.min(maxTtlHours, defaultTtlHours))
  );
  const [inheritPin, setInheritPin] = useState(parentHasPin && canInheritPin);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ttlChoices = [6, 24, 72].filter((h) => h <= maxTtlHours);
  if (!ttlChoices.includes(ttlHours) && ttlHours <= maxTtlHours) {
    ttlChoices.unshift(ttlHours);
    ttlChoices.sort((a, b) => a - b);
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ prompt: prompt.trim(), ttlHours, inheritPin });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isZh
            ? "创建子讨论失败。"
            : "Could not create sub-flock."
      );
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={isZh ? "开启子讨论" : "Spin off sub-flock"}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
              <GitBranch className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-[15px] font-bold text-[var(--ink-primary)]">
                {isZh ? "开启子讨论群" : "Spin off sub-flock"}
              </h3>
              <p className="text-[12px] text-[var(--ink-muted)]">
                {isZh
                  ? `基于 ${sourceAuthor} 的发言，并在此帖子下自动附带链接`
                  : `Branch from ${sourceAuthor}'s note and link it back here`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isZh ? "关闭" : "Close"}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="spinoff-prompt"
              className="mb-1.5 block text-[12px] font-semibold text-[var(--ink-secondary)]"
            >
              {isZh ? "子讨论主题" : "Sub-flock topic"}
            </label>
            <textarea
              id="spinoff-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={400}
              rows={3}
              placeholder={
                isZh
                  ? "描述这个子讨论要聚焦的问题..."
                  : "What should this breakout flock focus on?"
              }
              className="w-full resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--border-strong)] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
              {isZh ? "有效时长" : "Duration"}
            </span>
            <div className="flex items-center gap-1.5">
              {ttlChoices.map((hours) => (
                <button
                  key={hours}
                  type="button"
                  onClick={() => setTtlHours(hours)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    ttlHours === hours
                      ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                      : "border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {hours >= 24 ? `${Math.round(hours / 24)}d` : `${hours}h`}
                </button>
              ))}
            </div>
          </div>

          {parentHasPin && canInheritPin && (
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3 py-2.5 text-[12px]">
              <span className="flex items-center gap-2 font-medium text-[var(--ink-primary)]">
                <Lock className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                {isZh ? "沿用当前群的 PIN 密码" : "Keep this room's PIN"}
              </span>
              <input
                type="checkbox"
                checked={inheritPin}
                onChange={(e) => setInheritPin(e.target.checked)}
                className="h-4 w-4 accent-[var(--ink-primary)]"
              />
            </label>
          )}

          {error && (
            <p className="rounded-lg bg-red-500/10 px-3 py-2 text-[12px] text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)]"
            >
              {isZh ? "取消" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-ink)] px-4 py-1.5 text-[12px] font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <GitBranch className="h-3.5 w-3.5" />
              )}
              {isZh ? "创建并关联" : "Create & link"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
