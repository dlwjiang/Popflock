"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Lock, Maximize2 } from "lucide-react";
import { PopflockQrCode } from "./PopflockQrCode";
import { useLocale } from "@/lib/i18n";
import { formatSlugShort, isTwelveWordSlug } from "@/lib/words";

export interface PortalJoinEvent {
  eventId: string;
  authorId: string;
  displayName: string;
  avatarId: string | null;
  isAgent: boolean;
  colorHex: string;
}

export function SidebarQrCard({
  slug,
  hasPin,
  portalOriginRef,
  portalActive = false,
  portalPulseKey = 0,
  recentJoinerName = null,
  onOpenBigScreen,
}: {
  slug: string;
  hasPin: boolean;
  portalOriginRef?: React.RefObject<HTMLButtonElement | null>;
  portalActive?: boolean;
  portalPulseKey?: number;
  recentJoinerName?: string | null;
  onOpenBigScreen: () => void;
}) {
  const { isZh } = useLocale();
  const [shareUrl, setShareUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setShareUrl(`${window.location.origin}/${slug}`);
  }, [slug]);

  const handleCopyLink = async () => {
    const target =
      shareUrl || (typeof window !== "undefined" ? `${window.location.origin}/${slug}` : `/${slug}`);
    try {
      await navigator.clipboard.writeText(target);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/95 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold tracking-tight text-[var(--ink-primary)]">
          {isZh ? "扫码加入" : "Scan to join"}
        </h2>
        <button
          type="button"
          onClick={onOpenBigScreen}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          title={isZh ? "全屏展示二维码" : "Show big-screen QR"}
        >
          <Maximize2 aria-hidden="true" className="h-3 w-3" />
          <span>{isZh ? "投屏" : "Big screen"}</span>
        </button>
      </div>

      <button
        ref={portalOriginRef}
        type="button"
        onClick={onOpenBigScreen}
        aria-label={isZh ? "放大二维码" : "Enlarge QR code"}
        title={isZh ? "点击放大二维码" : "Click to enlarge QR code"}
        className="relative mt-3 flex aspect-square w-full items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-white p-2 shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition hover:border-[var(--border-strong)] active:scale-[0.99]"
      >
        {shareUrl ? (
          <PopflockQrCode
            value={shareUrl}
            slug={slug}
            portalActive={portalActive}
            label={isZh ? `加入 /${slug} 的二维码` : `QR code to join /${slug}`}
            className="h-full w-full"
          />
        ) : (
          <div className="h-full w-full animate-pulse rounded-lg bg-zinc-100" />
        )}

        {/* Expanding portal ripples when a new member pops in */}
        {portalPulseKey > 0 && portalActive && (
          <span
            key={portalPulseKey}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl"
          >
            <span className="qr-portal-ripple absolute top-1/2 left-1/2 h-14 w-14 rounded-full border-2 border-[#24C99E]/75" />
            <span
              className="qr-portal-ripple absolute top-1/2 left-1/2 h-14 w-14 rounded-full border border-[#EB744A]/55"
              style={{ animationDelay: "120ms" }}
            />
          </span>
        )}
      </button>

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          {recentJoinerName ? (
            <p className="inline-flex max-w-full items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span className="truncate">
                {isZh ? `${recentJoinerName} 加入了` : `${recentJoinerName} popped in`}
              </span>
            </p>
          ) : (
            <p
              title={`/${slug}`}
              className="font-mono-code truncate text-xs font-semibold text-[var(--ink-primary)]"
            >
              /{formatSlugShort(slug)}
            </p>
          )}
          {!recentJoinerName && (isTwelveWordSlug(slug) || hasPin) && (
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-[var(--ink-secondary)]">
              {isTwelveWordSlug(slug) && (
                <span>{isZh ? "12 词私密" : "12-word secret"}</span>
              )}
              {hasPin && (
                <span className="inline-flex items-center gap-1">
                  <Lock aria-hidden="true" className="h-2.5 w-2.5" />
                  <span>{isZh ? "需访问口令" : "PIN protected"}</span>
                </span>
              )}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            void handleCopyLink();
          }}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] active:scale-[0.98]"
        >
          {copied ? (
            <>
              <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{isZh ? "已复制" : "Copied"}</span>
            </>
          ) : (
            <>
              <Copy aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <span>{isZh ? "复制链接" : "Copy link"}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
