"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { LocaleToggle, useLocale } from "@/lib/i18n";
import { formatSlugShort } from "@/lib/words";
import { BrandMark } from "./BrandMark";

export function PinGate({
  slug,
  error,
  loading,
  onSubmit,
}: {
  slug: string;
  error: string | null;
  loading: boolean;
  onSubmit: (pin: string) => void;
}) {
  const { isZh } = useLocale();
  const [pin, setPin] = useState("");
  const errorMessage =
    error || (isZh ? "暂时无法解锁，请重试。" : "Could not unlock this flock. Try again.");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !pin.trim()) return;
    onSubmit(pin.trim());
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
        <div className="mb-5 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] transition-all duration-150 hover:text-[var(--ink-primary)] motion-safe:active:scale-[0.97]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {isZh ? "首页" : "Home"}
          </Link>
          <div className="flex items-center gap-3">
            <LocaleToggle />
            <BrandMark size={24} />
          </div>
        </div>

        <div className="mb-5 flex flex-col items-center text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
            <Lock className="h-5 w-5 text-[var(--ink-secondary)]" />
          </div>
          <p
            title={`/${slug}`}
            className="font-mono-code max-w-full break-words rounded-full bg-[var(--bg-subtle)] px-3 py-1 text-sm font-medium"
          >
            /{formatSlugShort(slug)}
          </p>
          <h1 className="mt-3 text-lg font-semibold tracking-tight">
            {isZh ? "需要访问口令" : "PIN required"}
          </h1>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            {isZh
              ? "输入访问口令，即可查看并加入这个快闪群。"
              : "Enter the flock PIN to view and join."}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            autoComplete="off"
            autoFocus
            aria-label={isZh ? "访问口令" : "Flock PIN"}
            aria-invalid={error !== null}
            aria-describedby={error !== null ? "pin-error" : undefined}
            placeholder={isZh ? "输入访问口令" : "Enter PIN"}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="font-mono-code w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-center text-base tracking-widest outline-none focus:border-[var(--ink-primary)]"
          />

          {error !== null && (
            <p
              id="pin-error"
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-center text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              {errorMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || !pin.trim()}
            className="h-11 w-full rounded-xl bg-[var(--accent-ink)] text-sm font-semibold text-[var(--accent-contrast)] transition-all duration-150 ease-spring hover:opacity-90 disabled:opacity-45 motion-safe:active:scale-[0.98]"
          >
            {loading
              ? (isZh ? "正在解锁…" : "Unlocking...")
              : (isZh ? "解锁并加入" : "Unlock flock")}
          </button>
        </form>
      </div>
    </div>
  );
}
