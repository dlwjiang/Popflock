"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Clock, Infinity as InfinityIcon, Lock } from "lucide-react";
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

type FlipTone = "default" | "urgent" | "critical";

function FlipDigit({ digit, tone }: { digit: string; tone: FlipTone }) {
  const [state, setState] = useState(() => ({
    current: digit,
    prev: digit,
    flipId: 0,
  }));

  if (digit !== state.current) {
    setState({
      current: digit,
      prev: state.current,
      flipId: state.flipId + 1,
    });
  }

  const isFlipping = state.flipId > 0 && state.prev !== state.current;

  return (
    <span className="flip-clock-digit font-mono-code" data-tone={tone} aria-hidden="true">
      {/* Static upper half: always shows the target digit revealed as top flap folds down */}
      <span className="flip-half flip-half-top">
        <span className="flip-glyph">{state.current}</span>
      </span>

      {/* Static lower half: holds the previous digit until the bottom flap lands over it */}
      <span className="flip-half flip-half-bottom">
        <span className="flip-glyph">{isFlipping ? state.prev : state.current}</span>
      </span>

      {/* Mechanical top & bottom folding flaps */}
      {isFlipping && (
        <>
          <span key={`top-${state.flipId}`} className="flip-half flip-half-top flip-flap-top">
            <span className="flip-glyph">{state.prev}</span>
          </span>
          <span
            key={`bot-${state.flipId}`}
            className="flip-half flip-half-bottom flip-flap-bottom"
            onAnimationEnd={() =>
              setState((s) => (s.prev === s.current ? s : { ...s, prev: s.current }))
            }
          >
            <span className="flip-glyph">{state.current}</span>
          </span>
        </>
      )}
    </span>
  );
}

function FlipColon({ tone }: { tone: FlipTone }) {
  const dotClass =
    tone === "critical"
      ? "bg-rose-600/80 dark:bg-rose-400/80"
      : tone === "urgent"
        ? "bg-amber-600/80 dark:bg-amber-400/80"
        : "bg-[var(--ink-muted)]/70";
  return (
    <span className="flex flex-col items-center justify-center gap-[3px] px-0.5" aria-hidden="true">
      <span className={`h-[2.5px] w-[2.5px] rounded-full ${dotClass}`} />
      <span className={`h-[2.5px] w-[2.5px] rounded-full ${dotClass}`} />
    </span>
  );
}

function FlipUnitGroup({
  value,
  unitKey,
  minDigits = 2,
  tone,
}: {
  value: number;
  unitKey: string;
  minDigits?: number;
  tone: FlipTone;
}) {
  const digits = String(Math.max(0, value)).padStart(minDigits, "0").split("");
  return (
    <span className="inline-flex items-center gap-[2px]">
      {digits.map((d, idx) => (
        <FlipDigit key={`${unitKey}-${digits.length - idx}`} digit={d} tone={tone} />
      ))}
    </span>
  );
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
      // Align right past the next exact second boundary so flips never skip or double-tick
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

  const createdMs = Date.parse(createdAt);
  const expiresMs = Date.parse(expiresAt);
  const totalLifeMs =
    Number.isFinite(createdMs) && Number.isFinite(expiresMs)
      ? Math.max(1, expiresMs - createdMs)
      : 1;
  const fusePercent = isFrozen || countdown.isExpired || countdown.isPermanent
    ? 0
    : Math.min(100, Math.max(2, (countdown.remainingMs / totalLifeMs) * 100));

  const exactFreezeTime = useMemo(
    () =>
      !countdown.isPermanent && Number.isFinite(expiresMs)
        ? new Date(expiresMs).toLocaleString(isZh ? "zh-CN" : "en-US", {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })
        : undefined,
    [countdown.isPermanent, expiresMs, isZh]
  );

  const isLocked = isFrozen || countdown.isExpired;
  const isPermanent = !isLocked && countdown.isPermanent;
  const surfaceClass = isLocked
    ? "bg-[var(--bg-subtle)] text-[var(--ink-primary)]"
    : countdown.isCritical
      ? "bg-rose-50/80 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      : countdown.isUrgent
        ? "bg-amber-50/80 text-amber-900 dark:bg-amber-950/35 dark:text-amber-200"
        : "bg-[var(--bg-canvas)]/75 text-[var(--ink-secondary)]";

  const iconClass = isLocked
    ? "text-[var(--ink-secondary)]"
    : countdown.isCritical
      ? "text-rose-600 dark:text-rose-400"
      : countdown.isUrgent
        ? "text-amber-600 dark:text-amber-400"
        : "text-[var(--ink-muted)]";

  const flipTone: FlipTone = countdown.isCritical
    ? "critical"
    : countdown.isUrgent
      ? "urgent"
      : "default";

  const dayUnitClass =
    flipTone === "critical"
      ? "text-rose-700/80 dark:text-rose-300/80"
      : flipTone === "urgent"
        ? "text-amber-800/80 dark:text-amber-300/80"
        : "text-[var(--ink-muted)]";

  const fuseColor = countdown.isCritical
    ? "#E11D48"
    : countdown.isUrgent
      ? "#D97706"
      : "var(--room-accent)";

  const fuseOpacity = countdown.isCritical ? 0.9 : countdown.isUrgent ? 0.8 : 0.45;

  const label = isLocked
    ? isZh
      ? "快闪群已锁定 · 只读模式"
      : "Flock locked · Read-only"
    : isPermanent
      ? isZh
        ? "永久开放 · 不会自动锁定"
        : "Permanent · Never auto-locks"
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

  return (
    <div
      title={tooltip}
      aria-label={isLocked || isPermanent ? label : `${label} ${countdown.formatted}`}
      className={`relative flex min-h-10 items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-1.5 text-xs transition-colors sm:px-4 ${surfaceClass}`}
    >
      <div className="flex min-w-0 items-center gap-2">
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
            <Lock aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${iconClass}`} />
          ) : isPermanent ? (
            <InfinityIcon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${iconClass}`} />
          ) : (
            <Clock aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${iconClass}`} />
          )}
          <span className="truncate text-[11px] font-medium tracking-tight">{label}</span>
        </div>

        {!isLocked && !isPermanent && (
          <time
            dateTime={expiresAt}
            aria-live="off"
            className="inline-flex shrink-0 items-center gap-0.5"
          >
            <span className="sr-only">{countdown.formatted}</span>
            {countdown.days > 0 && (
              <span className="mr-1 inline-flex items-baseline gap-0.5">
                <FlipUnitGroup value={countdown.days} unitKey="day" minDigits={1} tone={flipTone} />
                <span
                  aria-hidden="true"
                  className={`text-[10px] font-semibold leading-none ${dayUnitClass}`}
                >
                  {isZh ? "天" : "d"}
                </span>
              </span>
            )}
            {showHours && (
              <>
                <FlipUnitGroup value={countdown.hours} unitKey="hr" tone={flipTone} />
                <FlipColon tone={flipTone} />
              </>
            )}
            <FlipUnitGroup value={countdown.minutes} unitKey="min" tone={flipTone} />
            <FlipColon tone={flipTone} />
            <FlipUnitGroup value={countdown.seconds} unitKey="sec" tone={flipTone} />
          </time>
        )}
      </div>

      {isHost && ((isLocked && onUnfreezeClick) || (!isLocked && onExtendClick)) && (
        <div className="flex shrink-0 items-center">
          {isLocked && onUnfreezeClick && (
            <button
              type="button"
              onClick={onUnfreezeClick}
              className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-canvas)] active:scale-[0.97] sm:px-2 sm:py-0.5"
            >
              {isZh ? "解锁" : "Unlock"}
            </button>
          )}

          {!isLocked && onExtendClick && (
            <button
              type="button"
              onClick={onExtendClick}
              className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)]/90 px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-[0.97] sm:px-2 sm:py-0.5"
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

      {/* Integrated 1.5px Ephemeral Lifespan Fuse */}
      {!isLocked && !isPermanent && (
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
