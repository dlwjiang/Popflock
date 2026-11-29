"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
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
  const [pin, setPin] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) return;
    onSubmit(pin.trim());
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
        <div className="mb-5 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>
          <BrandMark size={24} />
        </div>

        <div className="mb-5 flex flex-col items-center text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
            <Lock className="h-5 w-5 text-[var(--ink-secondary)]" />
          </div>
          <p className="font-mono-code rounded-full bg-[var(--bg-subtle)] px-3 py-1 text-sm font-medium">
            {slug}
          </p>
          <h1 className="mt-3 text-lg font-semibold tracking-tight">
            PIN required
          </h1>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Enter the cache passcode to view and join this location.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            autoComplete="off"
            autoFocus
            placeholder="Enter PIN"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="font-mono-code w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-center text-base tracking-widest outline-none focus:border-[var(--ink-primary)]"
          />

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-center text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || !pin.trim()}
            className="h-11 w-full rounded-xl bg-[var(--accent-ink)] text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-45"
          >
            {loading ? "Unlocking..." : "Unlock cache"}
          </button>
        </form>
      </div>
    </div>
  );
}
