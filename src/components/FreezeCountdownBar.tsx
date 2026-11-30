"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Snowflake } from "lucide-react";
import { formatFreezeCountdown } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";

interface FreezeCountdownBarProps {
  createdAt: string;
  expiresAt: string;
  isFrozen: boolean;
  isHost: boolean;
  onExtendClick?: () => void;
  onUnfreezeClick?: () => void;
  onExpire?: () => void;
}

export function FreezeCountdownBar({
  createdAt,
  expiresAt,
  isFrozen,
  isHost,
  onExtendClick,
  onUnfreezeClick,
  onExpire,
}: FreezeCountdownBarProps) {
  const { locale, isZh } = useLocale();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  const countdown = formatFreezeCountdown(expiresAt, nowMs, locale);
  const coarseTick = countdown.remainingMs > 3_600_000;

  useEffect(() => {
    setNowMs(Date.now());
  }, [expiresAt]);

  useEffect(() => {
    if (isFrozen || countdown.isExpired) return;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const tickMs = coarseTick ? 60_000 : 1_000;

    const start = () => {
      if (intervalId !== null) return;
      intervalId = setInterval(() => {
        setNowMs(Date.now());
      }, tickMs);
    };

    const stop = () => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stop();
      } else {
        setNowMs(Date.now());
        start();
      }
    };

    if (document.visibilityState !== "hidden") {
      start();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [isFrozen, countdown.isExpired, expiresAt, coarseTick]);

  // Retry onExpire up to 3 times with 2s backoff if server clock lags client clock
  useEffect(() => {
    if (isFrozen || !countdown.isExpired || !onExpireRef.current) return;
    let cancelled = false;
    let attempts = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const trigger = () => {
      if (cancelled || !onExpireRef.current) return;
      attempts += 1;
      onExpireRef.current();
      if (attempts < 3) {
        retryTimer = setTimeout(trigger, 2_000);
      }
    };

    trigger();
    return () => {
      cancelled = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
    };
  }, [isFrozen, countdown.isExpired, expiresAt]);

  const createdMs = Date.parse(createdAt);
  const expiresMs = Date.parse(expiresAt);
  const totalLifeMs =
    Number.isFinite(createdMs) && Number.isFinite(expiresMs)
      ? Math.max(1, expiresMs - createdMs)
      : 1;
  const fusePercent = isFrozen || countdown.isExpired
    ? 0
    : Math.min(100, Math.max(2, (countdown.remainingMs / totalLifeMs) * 100));

  const exactFreezeTime = useMemo(
    () =>
      Number.isFinite(expiresMs)
        ? new Date(expiresMs).toLocaleString(isZh ? "zh-CN" : "en-US", {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })
        : undefined,
    [expiresMs, isZh]
  );

  const isLocked = isFrozen || countdown.isExpired;
  const surfaceClass = isLocked
    ? "bg-sky-50/80 text-sky-900 dark:bg-sky-950/35 dark:text-sky-200"
    : countdown.isCritical
      ? "bg-rose-50/80 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      : countdown.isUrgent
        ? "bg-amber-50/80 text-amber-900 dark:bg-amber-950/35 dark:text-amber-200"
        : "bg-[var(--bg-canvas)]/75 text-[var(--ink-secondary)]";

  const iconClass = isLocked
    ? "text-sky-600 dark:text-sky-400"
    : countdown.isCritical
      ? "text-rose-600 dark:text-rose-400"
      : countdown.isUrgent
        ? "text-amber-600 dark:text-amber-400"
        : "text-[var(--ink-muted)]";

  const timeClass = isLocked
    ? "text-sky-900 dark:text-sky-100"
    : countdown.isCritical
      ? "text-rose-700 dark:text-rose-200"
      : countdown.isUrgent
        ? "text-amber-800 dark:text-amber-200"
        : "text-[var(--ink-primary)]";

  const fuseColor = countdown.isCritical
    ? "#E11D48"
    : countdown.isUrgent
      ? "#D97706"
      : "var(--room-accent)";

  const fuseOpacity = countdown.isCritical ? 0.9 : countdown.isUrgent ? 0.8 : 0.45;

  const label = isLocked
    ? isZh
      ? "快闪群已冻结 · 只读模式"
      : "Flock frozen · Read-only"
    : countdown.isCritical
      ? isZh
        ? "即将冻结"
        : "Freezing soon"
      : isZh
        ? "冻结倒计时"
        : "Freezes in";

  const tooltip = isLocked
    ? label
    : exactFreezeTime
      ? isZh
        ? `将于 ${exactFreezeTime} 冻结为只读`
        : `Freezes read-only ${exactFreezeTime}`
      : label;

  return (
    <div
      title={tooltip}
      aria-label={isLocked ? label : `${label} ${countdown.formatted}`}
      className={`relative flex h-8 items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 text-xs transition-colors sm:px-4 ${surfaceClass}`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {!isLocked && (countdown.isCritical || countdown.isUrgent) && (
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              countdown.isCritical
                ? "animate-pulse bg-rose-500 motion-reduce:animate-none"
                : "bg-amber-500"
            }`}
          />
        )}
        <Snowflake aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${iconClass}`} />
        <span className="truncate text-[11px] font-medium tracking-tight">{label}</span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {!isLocked && (
          <time
            dateTime={expiresAt}
            aria-live="off"
            className={`font-mono-code text-xs font-semibold tabular-nums tracking-tight ${timeClass}`}
          >
            {countdown.formatted}
          </time>
        )}

        {isHost && isLocked && onUnfreezeClick && (
          <button
            type="button"
            onClick={onUnfreezeClick}
            className="rounded-full border border-sky-300/80 bg-[var(--bg-card)] px-2.5 py-1 text-[11px] font-medium text-sky-800 transition hover:bg-sky-100/70 active:scale-[0.97] dark:border-sky-800 dark:text-sky-200 dark:hover:bg-sky-900/50 sm:px-2 sm:py-0.5"
          >
            {isZh ? "解除冻结" : "Unfreeze"}
          </button>
        )}

        {isHost && !isLocked && onExtendClick && (
          <button
            type="button"
            onClick={onExtendClick}
            className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)]/90 px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-[0.97] sm:px-2 sm:py-0.5"
          >
            {isZh ? "延长" : "Extend"}
          </button>
        )}
      </div>

      {/* Integrated 1.5px Ephemeral Lifespan Fuse */}
      {!isLocked && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 bottom-0 left-0 h-[1.5px] overflow-hidden bg-transparent"
        >
          <div
            className="h-full w-full origin-left transition-transform duration-700 ease-out motion-reduce:transition-none"
            style={{
              transform: `scaleX(${fusePercent / 100})`,
              backgroundColor: fuseColor,
              opacity: fuseOpacity,
            }}
          />
        </div>
      )}
    </div>
  );
}
