"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Clock, Infinity as InfinityIcon, Lock } from "lucide-react";
import { formatFreezeCountdown } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";

interface FreezeCountdownBarProps {
  expiresAt: string;
  isFrozen: boolean;
  isHost: boolean;
  onExtendClick?: () => void;
  onUnfreezeClick?: () => void;
  onExpire?: () => void;
}

function pad2(n: number): string {
  return String(Math.max(0, n)).padStart(2, "0");
}

export function FreezeCountdownBar({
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

  useEffect(() => {
    setNowMs(Date.now());
  }, [expiresAt]);

  useEffect(() => {
    if (isFrozen || countdown.isExpired || countdown.isPermanent) return;
    const expiresMsLocal = Date.parse(expiresAt);
    if (!Number.isFinite(expiresMsLocal)) return;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const clear = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      clear();
      if (disposed || document.visibilityState === "hidden") return;
      const now = Date.now();
      const remaining = expiresMsLocal - now;
      if (remaining <= 0) {
        setNowMs(now);
        return;
      }
      // Align right past the next exact second boundary so ticks never skip or double-tick
      const remainder = remaining % 1_000;
      const delayMs = Math.min(1_050, Math.max(40, (remainder === 0 ? 1_000 : remainder) + 15));
      timerId = setTimeout(() => {
        timerId = null;
        if (disposed) return;
        setNowMs(Date.now());
        scheduleNext();
      }, delayMs);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        clear();
      } else {
        setNowMs(Date.now());
        scheduleNext();
      }
    };

    if (document.visibilityState !== "hidden") {
      scheduleNext();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      disposed = true;
      clear();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [isFrozen, countdown.isExpired, countdown.isPermanent, expiresAt]);

  // Retry onExpire up to 3 times with 2s backoff if server clock lags client clock
  useEffect(() => {
    if (isFrozen || countdown.isPermanent || !countdown.isExpired || !onExpireRef.current) return;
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
  }, [isFrozen, countdown.isPermanent, countdown.isExpired, expiresAt]);

  const isLocked = isFrozen || countdown.isExpired;
  const isPermanent = !isLocked && countdown.isPermanent;

  const exactFreezeTime = useMemo(() => {
    const expiresMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiresMs)) return "";
    try {
      return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(expiresMs));
    } catch {
      return "";
    }
  }, [expiresAt, locale]);

  const toneTextClass = isLocked
    ? "text-[var(--ink-secondary)]"
    : countdown.isCritical
      ? "text-rose-700 dark:text-rose-300"
      : countdown.isUrgent
        ? "text-amber-700 dark:text-amber-300"
        : "text-[var(--ink-muted)]";

  const iconClass = isLocked
    ? "text-[var(--ink-muted)]"
    : countdown.isCritical
      ? "text-rose-600/90 dark:text-rose-400/90"
      : countdown.isUrgent
        ? "text-amber-600/90 dark:text-amber-400/90"
        : "text-[var(--ink-muted)]/75";

  const timeClass = countdown.isCritical
    ? "text-rose-700 dark:text-rose-300"
    : countdown.isUrgent
      ? "text-amber-700 dark:text-amber-300"
      : "text-[var(--ink-secondary)]";

  const label = isLocked
    ? isZh
      ? "已锁定 · 只读"
      : "Locked · Read-only"
    : isPermanent
      ? isZh
        ? "永久开放"
        : "Permanent"
      : countdown.isCritical
        ? isZh
          ? "即将锁定"
          : "Locking soon"
        : isZh
          ? "锁定倒计时"
          : "Locks in";

  const tooltip = isLocked
    ? label
    : isPermanent
      ? isZh
        ? "此快闪群为永久开放状态，直到主持人手动锁定"
        : "Permanent flock — stays open until manually locked by the host"
      : exactFreezeTime
        ? isZh
          ? `将于 ${exactFreezeTime} 锁定为只读`
          : `Locks read-only ${exactFreezeTime}`
        : label;

  const showHours = countdown.days > 0 || countdown.hours > 0;
  const compactClock = `${countdown.days > 0 ? `${countdown.days}${isZh ? "天 " : "d "}` : ""}${
    showHours ? `${pad2(countdown.hours)}:` : ""
  }${pad2(countdown.minutes)}:${pad2(countdown.seconds)}`;

  return (
    <div
      title={tooltip}
      aria-label={isLocked || isPermanent ? label : `${label} ${countdown.formatted}`}
      className={`mx-auto flex h-8 w-full max-w-[600px] items-center justify-between gap-2 px-[var(--room-px)] text-[11px] transition-colors ${toneTextClass}`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {!isLocked && !isPermanent && (countdown.isCritical || countdown.isUrgent) && (
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              countdown.isCritical
                ? "animate-pulse bg-rose-500 motion-reduce:animate-none"
                : "bg-amber-500"
            }`}
          />
        )}
        {isLocked ? (
          <Lock aria-hidden="true" className={`h-3 w-3 shrink-0 ${iconClass}`} />
        ) : isPermanent ? (
          <InfinityIcon aria-hidden="true" className={`h-3 w-3 shrink-0 ${iconClass}`} />
        ) : (
          <Clock aria-hidden="true" className={`h-3 w-3 shrink-0 ${iconClass}`} />
        )}
        <span className="truncate font-normal tracking-tight">{label}</span>

        {!isLocked && !isPermanent && (
          <time
            dateTime={expiresAt}
            aria-live="off"
            className={`font-mono-code shrink-0 font-medium tabular-nums tracking-tight ${timeClass}`}
          >
            <span className="sr-only">{countdown.formatted}</span>
            <span aria-hidden="true">{compactClock}</span>
          </time>
        )}
      </div>

      {isHost && ((isLocked && onUnfreezeClick) || (!isLocked && onExtendClick)) && (
        <div className="flex shrink-0 items-center">
          {isLocked && onUnfreezeClick && (
            <button
              type="button"
              onClick={onUnfreezeClick}
              className="-mr-2 rounded-full px-2 py-1 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-[0.97]"
            >
              {isZh ? "解锁" : "Unlock"}
            </button>
          )}

          {!isLocked && onExtendClick && (
            <button
              type="button"
              onClick={onExtendClick}
              className="-mr-2 rounded-full px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-[0.97]"
            >
              {isPermanent
                ? isZh
                  ? "有效期"
                  : "Lifespan"
                : isZh
                  ? "延长"
                  : "Extend"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
