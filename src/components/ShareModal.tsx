"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  Copy,
  Download,
  Maximize2,
  Minimize2,
  Terminal,
  X,
} from "lucide-react";
import { formatCacheAsMarkdown } from "@/lib/formatters";
import type { PublicCacheView } from "@/lib/types";
import { formatSlugSpoken } from "@/lib/words";

export function ShareModal({
  view,
  onOpenAgentApi,
  onClose,
}: {
  view: PublicCacheView;
  onOpenAgentApi?: () => void;
  onClose: () => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [bigScreen, setBigScreen] = useState(false);
  const [copiedWhat, setCopiedWhat] = useState<"link" | "words" | "md" | null>(null);

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/${view.slug}`
      : `/${view.slug}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 220,
      margin: 1,
      color: { dark: "#18181B", light: "#FFFFFF" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [shareUrl]);

  const copy = async (text: string, kind: "link" | "words" | "md") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhat(kind);
      setTimeout(() => setCopiedWhat(null), 1600);
    } catch {
      // ignore
    }
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const [word1, word2] = view.slug.split("-");

  if (bigScreen) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--bg-canvas)] p-8 text-center">
        <button
          type="button"
          onClick={() => setBigScreen(false)}
          className="fixed top-5 right-5 inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
        >
          <Minimize2 className="h-3.5 w-3.5" />
          Exit big screen
        </button>

        <p className="text-sm font-medium uppercase tracking-[0.2em] text-[var(--ink-muted)]">
          Join Geocache
        </p>
        <div className="font-mono-code mt-4 flex flex-wrap items-center justify-center gap-4 text-5xl font-bold tracking-tight sm:text-7xl md:text-8xl">
          <span>{word1}</span>
          <span className="text-[var(--ink-muted)]">—</span>
          <span>{word2}</span>
        </div>

        {view.prompt && (
          <p className="mt-6 max-w-2xl text-lg text-[var(--ink-secondary)] sm:text-2xl">
            {view.prompt}
          </p>
        )}

        {qrDataUrl && (
          <div className="mt-8 rounded-2xl border border-[var(--border-hairline)] bg-white p-4 shadow-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrDataUrl}
              alt={`QR code for ${view.slug}`}
              className="h-44 w-44 sm:h-52 sm:w-52"
            />
          </div>
        )}

        <p className="font-mono-code mt-5 text-sm text-[var(--ink-muted)]">
          {shareUrl}
        </p>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share and export cache"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight">Share &amp; Export</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setBigScreen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Big screen
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Verbal coordinate block */}
        <div className="flex flex-col items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 text-center">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
            Say these two words
          </span>
          <div className="font-mono-code mt-1.5 text-3xl font-bold tracking-tight">
            {word1} <span className="text-[var(--ink-muted)]">—</span> {word2}
          </div>

          {qrDataUrl && (
            <div className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-white p-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={`QR code for ${view.slug}`}
                className="h-36 w-36"
              />
            </div>
          )}

          <p className="font-mono-code mt-3 max-w-full truncate text-xs text-[var(--ink-muted)]">
            {shareUrl}
          </p>
        </div>

        {/* Copy actions */}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => copy(shareUrl, "link")}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] hover:opacity-90"
          >
            {copiedWhat === "link" ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Link copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy link
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => copy(formatSlugSpoken(view.slug), "words")}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            {copiedWhat === "words" ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Words copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy 2 words
              </>
            )}
          </button>
        </div>

        {/* Export actions */}
        <div className="mt-3 border-t border-[var(--border-hairline)] pt-3">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
            Export entire cache
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => copy(formatCacheAsMarkdown(view), "md")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              {copiedWhat === "md" ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Copy all as Markdown
            </button>
            <button
              type="button"
              onClick={() =>
                downloadFile(
                  formatCacheAsMarkdown(view),
                  `${view.slug}.md`,
                  "text/markdown;charset=utf-8"
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              <Download className="h-3.5 w-3.5" />
              .md
            </button>
            <button
              type="button"
              onClick={() =>
                downloadFile(
                  JSON.stringify(view, null, 2),
                  `${view.slug}.json`,
                  "application/json;charset=utf-8"
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              <Download className="h-3.5 w-3.5" />
              .json
            </button>
          </div>

          {onOpenAgentApi && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAgentApi();
              }}
              className="mt-3 flex w-full items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5" />
                Connect an AI Agent or CLI (curl)
              </span>
              <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
