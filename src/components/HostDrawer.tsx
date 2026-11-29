"use client";

import React, { useEffect, useState } from "react";
import {
  Clock,
  Crown,
  Eye,
  EyeOff,
  Lock,
  Snowflake,
  ThumbsUp,
  Unlock,
  X,
} from "lucide-react";
import { useLocale } from "@/lib/i18n";
import type { HostPatchInput } from "@/lib/store";
import type { PublicCacheView } from "@/lib/types";

function HostSwitch({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={onToggle}
      className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.97] ${
        checked
          ? "border-transparent bg-[var(--accent-ink)]"
          : "border-[var(--border-strong)] bg-[var(--bg-subtle)]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`ease-spring h-5 w-5 rounded-full shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
          checked ? "translate-x-5 bg-[var(--accent-contrast)]" : "translate-x-0 bg-[var(--bg-card)]"
        }`}
      />
    </button>
  );
}

export function HostDrawer({
  open,
  view,
  onPatch,
  onClose,
}: {
  open: boolean;
  view: PublicCacheView;
  onPatch: (patch: HostPatchInput) => Promise<boolean>;
  onClose: () => void;
}) {
  const { isZh } = useLocale();
  const [promptDraft, setPromptDraft] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState(false);
  const [pinPending, setPinPending] = useState(false);
  const [ttlPending, setTtlPending] = useState<number | null>(null);
  const promptInput = promptDraft ?? view.prompt;
  const blindLabel = isZh ? "盲写模式" : "Blind Mode";
  const votingLabel = isZh ? "点赞投票" : "Dot-Voting";
  const freezeLabel = isZh ? "冻结空间" : "Freeze cache";

  useEffect(() => {
    if (!open) {
      setPromptDraft(null);
      setPinInput("");
      setPinError(false);
    }
  }, [open]);

  const handleSavePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await onPatch({ prompt: promptInput })) {
      setPromptDraft((draft) => draft === promptInput ? null : draft);
    }
  };

  const updatePin = async (pin: string | null) => {
    setPinError(false);
    setPinPending(true);
    try {
      if (await onPatch({ pin })) {
        setPinInput((input) => input.trim() === pin ? "" : input);
      }
    } finally {
      setPinPending(false);
    }
  };

  const handleSetPin = (e: React.FormEvent) => {
    e.preventDefault();
    const pin = pinInput.trim();
    if (pin.length < 4) {
      setPinError(true);
      return;
    }
    void updatePin(pin);
  };

  const extendExpiration = async (ttlHours: number) => {
    setTtlPending(ttlHours);
    try {
      await onPatch({ ttlHours });
    } finally {
      setTtlPending(null);
    }
  };

  return (
    <div
      data-room-overlay
      inert={!open}
      aria-hidden={!open}
      className={`fixed inset-0 z-50 flex items-end justify-end overflow-hidden transition-[visibility] duration-0 motion-reduce:delay-0 sm:items-stretch ${
        open ? "visible" : "pointer-events-none invisible delay-300"
      }`}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isZh ? "主持人设置" : "Host controls"}
        tabIndex={-1}
        className={`ease-spring safe-pb relative flex max-h-[90dvh] w-full flex-col overflow-y-auto overscroll-contain rounded-t-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 shadow-2xl transition-transform duration-300 motion-reduce:transition-none sm:max-h-dvh sm:max-w-sm sm:rounded-none ${
          open ? "translate-y-0 sm:translate-x-0" : "translate-y-full sm:translate-x-full sm:translate-y-0"
        }`}
      >
        <div aria-hidden="true" className="mx-auto mb-4 -mt-2 h-1 w-9 shrink-0 rounded-full bg-[var(--border-strong)] sm:hidden" />

        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Crown className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <h2 className="text-sm font-semibold tracking-tight">{isZh ? "主持人设置" : "Host Controls"}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isZh ? "关闭主持人设置" : "Close host controls"}
            className="rounded-lg p-1.5 transition active:scale-[0.97] text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 text-sm">
          {/* Prompt */}
          <form onSubmit={handleSavePrompt} className="space-y-2">
            <label htmlFor="host-room-prompt" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              {isZh ? "空间主题" : "Room Prompt"}
            </label>
            <textarea
              id="host-room-prompt"
              rows={2}
              maxLength={280}
              value={promptInput}
              onChange={(e) => setPromptDraft(e.target.value)}
              placeholder={isZh ? "设置显示在顶部的问题或说明…" : "Set a question or instructions shown at the top…"}
              className="w-full resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--ink-primary)] sm:text-xs"
            />
            <button
              type="submit"
              disabled={promptInput.trim() === view.prompt}
              className="h-8 rounded-lg transition active:scale-[0.97] bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] disabled:opacity-40"
            >
              {isZh ? "保存主题" : "Save prompt"}
            </button>
          </form>

          {/* Blind / Reveal */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  {view.isBlind ? (
                    <EyeOff className="h-3.5 w-3.5 text-amber-600" />
                  ) : (
                    <Eye className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  {blindLabel}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {isZh
                    ? "揭晓之前，每个人只能看到自己的泳道内容。"
                    : "Everyone writes privately in their own lane until you reveal all lanes."}
                </p>
              </div>
              <HostSwitch
                label={blindLabel}
                checked={view.isBlind}
                onToggle={() => onPatch({ isBlind: !view.isBlind })}
              />
            </div>
          </div>

          {/* Voting */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <ThumbsUp className="h-3.5 w-3.5" />
                {votingLabel} (+1)
              </span>
              <HostSwitch
                label={votingLabel}
                checked={view.votingEnabled}
                onToggle={() => onPatch({ votingEnabled: !view.votingEnabled })}
              />
            </div>

            {view.votingEnabled && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {isZh ? "每人票数" : "Votes per person"}
                </span>
                <div className="flex items-center gap-1">
                  {[
                    { value: 1, label: "1" },
                    { value: 3, label: "3" },
                    { value: 5, label: "5" },
                    { value: 0, label: "∞" },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={view.maxVotesPerAuthor === opt.value}
                      aria-label={opt.value === 0 ? (isZh ? "不限票数" : "Unlimited votes") : undefined}
                      onClick={() => onPatch({ maxVotesPerAuthor: opt.value })}
                      className={`h-7 min-w-[28px] transition active:scale-[0.97] rounded-md px-2 text-xs font-medium ${
                        view.maxVotesPerAuthor === opt.value
                          ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                          : "border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Freeze */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Snowflake className="h-3.5 w-3.5 text-sky-600" />
                {freezeLabel}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                {isZh ? "将所有泳道设为只读。" : "Lock all lanes read-only."}
              </p>
            </div>
            <HostSwitch
              label={freezeLabel}
              checked={view.isFrozen}
              onToggle={() => onPatch({ isFrozen: !view.isFrozen })}
            />
          </div>

          {/* PIN */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                {view.hasPin ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Unlock className="h-3.5 w-3.5" />
                )}
                {isZh ? "PIN 保护" : "PIN Protection"}
              </span>
              {view.hasPin && (
                <button
                  type="button"
                  disabled={pinPending}
                  onClick={() => updatePin(null)}
                  className="text-[11px] font-medium text-red-600 hover:underline"
                >
                  {isZh ? "移除 PIN" : "Remove PIN"}
                </button>
              )}
            </div>
            <form onSubmit={handleSetPin} className="flex gap-1.5">
              <input
                type="password"
                autoComplete="new-password"
                aria-label={view.hasPin
                  ? (isZh ? "更改 PIN" : "Change PIN")
                  : (isZh ? "设置 PIN" : "Set PIN")}
                maxLength={16}
                placeholder={view.hasPin
                  ? (isZh ? "更改 PIN…" : "Change PIN…")
                  : (isZh ? "设置至少 4 个字符的 PIN" : "Set 4+ char PIN")}
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  setPinError(false);
                }}
                className="min-w-0 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1.5 text-base outline-none focus:border-[var(--ink-primary)] sm:text-xs"
              />
              <button
                type="submit"
                disabled={pinPending || !pinInput.trim()}
                className="rounded-lg bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] disabled:opacity-40"
              >
                {pinPending ? (isZh ? "保存中…" : "Saving…") : (isZh ? "保存" : "Save")}
              </button>
            </form>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {isZh ? "已加入的参与者可以继续访问，新访客需要输入 PIN。" : "Existing joined participants keep access; new visitors need the PIN."}
            </p>
            {pinError && (
              <p role="alert" className="text-[11px] text-red-600">
                {isZh ? "PIN 至少需要 4 个字符。" : "PIN must be at least 4 characters."}
              </p>
            )}
          </div>

          {/* TTL */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
              <Clock className="h-3.5 w-3.5" />
              {isZh ? "延长有效期" : "Extend expiration"}
            </div>
            <div className="flex gap-1.5">
              {[
                { hours: 24, label: isZh ? "24 小时" : "24 hours" },
                { hours: 168, label: isZh ? "7 天" : "7 days" },
                { hours: 720, label: isZh ? "30 天" : "30 days" },
              ].map((opt) => (
                <button
                  key={opt.hours}
                  type="button"
                  disabled={ttlPending !== null}
                  onClick={() => extendExpiration(opt.hours)}
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                >
                  {ttlPending === opt.hours ? (isZh ? "延长中…" : "Extending…") : opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
