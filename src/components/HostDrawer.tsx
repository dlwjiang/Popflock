"use client";

import React, { useState } from "react";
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
import type { HostPatchInput } from "@/lib/store";
import type { PublicCacheView } from "@/lib/types";

export function HostDrawer({
  view,
  busy,
  onPatch,
  onClose,
}: {
  view: PublicCacheView;
  busy: boolean;
  onPatch: (patch: HostPatchInput) => Promise<void>;
  onClose: () => void;
}) {
  const [promptInput, setPromptInput] = useState(view.prompt);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);

  const handleSavePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    await onPatch({ prompt: promptInput });
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (pinInput.trim().length < 4) {
      setPinError("PIN must be at least 4 characters.");
      return;
    }
    await onPatch({ pin: pinInput.trim() });
    setPinInput("");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Host controls"
      className="fixed inset-0 z-50 flex items-end justify-end bg-black/40 backdrop-blur-[2px] sm:items-stretch"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full flex-col overflow-y-auto rounded-t-2xl border-l border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 shadow-2xl sm:max-h-dvh sm:max-w-sm sm:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Crown className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <h2 className="text-sm font-semibold tracking-tight">Host Controls</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close host controls"
            className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 text-sm">
          {/* Prompt */}
          <form onSubmit={handleSavePrompt} className="space-y-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Room Prompt
            </label>
            <textarea
              rows={2}
              maxLength={280}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder="Set a question or instructions shown at the top…"
              className="w-full resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs outline-none focus:border-[var(--ink-primary)]"
            />
            <button
              type="submit"
              disabled={busy || promptInput === view.prompt}
              className="h-8 rounded-lg bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] disabled:opacity-40"
            >
              Save prompt
            </button>
          </form>

          {/* Blind / Reveal */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  {view.isBlind ? (
                    <EyeOff className="h-3.5 w-3.5 text-amber-600" />
                  ) : (
                    <Eye className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  Blind Mode (Fog of War)
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  Everyone writes privately inside their barrier. Nothing leaks until you reveal.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => onPatch({ isBlind: !view.isBlind })}
              className={`mt-3 h-9 w-full rounded-lg text-xs font-semibold transition ${
                view.isBlind
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "border border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {view.isBlind ? "Reveal all barriers now" : "Enable Blind Mode"}
            </button>
          </div>

          {/* Voting */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <ThumbsUp className="h-3.5 w-3.5" />
                Dot-Voting (+1)
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onPatch({ votingEnabled: !view.votingEnabled })}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  view.votingEnabled
                    ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                    : "border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-muted)]"
                }`}
              >
                {view.votingEnabled ? "On" : "Off"}
              </button>
            </div>

            {view.votingEnabled && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  Votes per person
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
                      disabled={busy}
                      onClick={() => onPatch({ maxVotesPerAuthor: opt.value })}
                      className={`h-7 min-w-[28px] rounded-md px-2 text-xs font-medium ${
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
                Freeze cache
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                Lock all lanes read-only.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => onPatch({ isFrozen: !view.isFrozen })}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                view.isFrozen
                  ? "bg-sky-600 text-white"
                  : "border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)]"
              }`}
            >
              {view.isFrozen ? "Frozen" : "Active"}
            </button>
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
                PIN Protection
              </span>
              {view.hasPin && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onPatch({ pin: null })}
                  className="text-[11px] font-medium text-red-600 hover:underline"
                >
                  Remove PIN
                </button>
              )}
            </div>
            <form onSubmit={handleSetPin} className="flex gap-1.5">
              <input
                type="password"
                autoComplete="new-password"
                maxLength={16}
                placeholder={view.hasPin ? "Change PIN…" : "Set 4+ char PIN"}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--ink-primary)]"
              />
              <button
                type="submit"
                disabled={busy || !pinInput.trim()}
                className="rounded-lg bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] disabled:opacity-40"
              >
                Save
              </button>
            </form>
            <p className="text-[11px] text-[var(--ink-muted)]">
              Existing joined participants keep access; new visitors need the PIN.
            </p>
            {pinError && <p className="text-[11px] text-red-600">{pinError}</p>}
          </div>

          {/* TTL */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
              <Clock className="h-3.5 w-3.5" />
              Extend expiration
            </div>
            <div className="flex gap-1.5">
              {[
                { hours: 24, label: "24 hours" },
                { hours: 168, label: "7 days" },
                { hours: 720, label: "30 days" },
              ].map((opt) => (
                <button
                  key={opt.hours}
                  type="button"
                  disabled={busy}
                  onClick={() => onPatch({ ttlHours: opt.hours })}
                  className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
