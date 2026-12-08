"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Check, Clock, CreditCard, Loader2, LogIn, Sparkles, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";
import { FREE_AI_CALLS_PER_FLOCK, FREE_MAX_TTL_HOURS } from "@/lib/plans";

export function UpgradeModalDialog() {
  const { isZh } = useLocale();
  const {
    user,
    profile,
    isPro,
    billingConfigured,
    hasBillingPortal,
    upgradeModalOpen,
    upgradeReason,
    closeUpgradeModal,
    openSignInModal,
    startCheckout,
    openBillingPortal,
  } = useAuth();

  const hasRecoverableBilling =
    hasBillingPortal &&
    (profile?.subscriptionStatus === "past_due" ||
      profile?.subscriptionStatus === "unpaid");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!upgradeModalOpen) {
      setBusy(false);
      setError(null);
      return;
    }

    const previousFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeUpgradeModal();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown, true);
      previousFocus?.focus?.();
    };
  }, [upgradeModalOpen, closeUpgradeModal]);

  if (!upgradeModalOpen || typeof document === "undefined") {
    return null;
  }

  const subtitle =
    upgradeReason === "ai"
      ? isZh
        ? `当前快闪群已用完 ${FREE_AI_CALLS_PER_FLOCK} 次免费 AI 摘要。`
        : `This flock has used all ${FREE_AI_CALLS_PER_FLOCK} free AI Recaps.`
      : upgradeReason === "lifespan"
        ? isZh
          ? `超过 ${FREE_MAX_TTL_HOURS} 小时的长期快闪群需要升级 Pro。`
          : `Flocks lasting over ${FREE_MAX_TTL_HOURS} hours require Popflock Pro.`
        : isZh
          ? "解锁更长的快闪群有效期与不限次数的 AI 摘要。"
          : "Keep flocks open longer and run unlimited AI Recaps.";

  const handleCheckout = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    const res = await startCheckout();
    if (res.error) {
      setError(res.error);
      setBusy(false);
    }
  };

  const handlePortal = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    const res = await openBillingPortal();
    if (res.error) {
      setError(res.error);
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
      onClick={closeUpgradeModal}
      role="dialog"
      aria-modal="true"
      aria-labelledby="popflock-upgrade-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-ink)] text-[var(--accent-contrast)]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="popflock-upgrade-title"
                className="text-base font-semibold tracking-tight text-[var(--ink-primary)]"
              >
                {isZh ? "Popflock Pro" : "Popflock Pro"}
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeUpgradeModal}
            aria-label={isZh ? "关闭" : "Close"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-2.5">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-start gap-2.5">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--ink-primary)]">
                  {isZh ? "超过 24 小时或永久开放的快闪群" : "Flocks over 24 hours & permanent rooms"}
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {isZh
                    ? "免费群最长保持 24 小时；升级 Pro 后可开设 7 天群、设为永久开放、多日续期，并随时重新开启已锁定的快闪群。"
                    : "Free flocks stay open up to 24h. Pro unlocks 7-day flocks, permanent never-expiring rooms, multi-day extensions, and reopening locked flocks."}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-start gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--ink-primary)]">
                  {isZh ? "不限次数 AI 摘要" : "Unlimited AI Recaps"}
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {isZh
                    ? `免费群每个快闪群包含 ${FREE_AI_CALLS_PER_FLOCK} 次实时 AI 摘要；升级 Pro 后你主持或加入的快闪群均可无限次使用。`
                    : `Free flocks include ${FREE_AI_CALLS_PER_FLOCK} live AI Recaps per flock. Pro gives unlimited recaps on every flock you host or join.`}
                </p>
              </div>
            </div>
          </div>
        </div>

        {!billingConfigured && !isPro && (
          <div className="mt-4 rounded-xl border border-amber-300/70 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
            {isZh
              ? "Stripe 结算尚未在此服务器配置，配置密钥后即可直接订阅。"
              : "Stripe billing isn't configured on this server yet. Add Stripe keys to enable checkout."}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-300/70 bg-rose-50/80 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/80 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="mt-5">
          {isPro ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <Check className="h-3.5 w-3.5" />
                <span>{isZh ? "你当前已是 Popflock Pro 会员" : "You're on Popflock Pro"}</span>
              </div>
              {hasBillingPortal && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePortal()}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 text-sm font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CreditCard className="h-4 w-4" />
                  )}
                  <span>{isZh ? "管理订阅与账单" : "Manage billing"}</span>
                </button>
              )}
            </div>
          ) : hasRecoverableBilling ? (
            <div className="space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePortal()}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-ink)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-[0.99] disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CreditCard className="h-4 w-4" />
                )}
                <span>{isZh ? "更新支付方式" : "Update billing"}</span>
              </button>
              <p className="text-center text-[11px] text-[var(--ink-muted)]">
                {isZh
                  ? "你的订阅续费未成功，请在 Stripe 账单门户更新卡片。"
                  : "Your subscription renewal needs attention. Update your card in Stripe."}
              </p>
            </div>
          ) : !user ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  closeUpgradeModal();
                  openSignInModal(null);
                }}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-ink)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-[0.99]"
              >
                <LogIn className="h-4 w-4" />
                <span>{isZh ? "先登录以升级 Pro" : "Sign in to upgrade"}</span>
              </button>
              <p className="text-center text-[11px] text-[var(--ink-muted)]">
                {isZh
                  ? "登录后 Pro 权益与主持人权限会自动同步到你的所有设备。"
                  : "Sign in first so Pro and host privileges follow you across devices."}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                disabled={busy || !billingConfigured}
                onClick={() => void handleCheckout()}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-ink)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>
                  {busy
                    ? isZh
                      ? "正在前往 Stripe…"
                      : "Redirecting to Stripe…"
                    : isZh
                      ? "升级到 Popflock Pro"
                      : "Upgrade to Popflock Pro"}
                </span>
              </button>
              <p className="text-center text-[11px] text-[var(--ink-muted)]">
                {isZh ? (
                  <>
                    通过 Stripe 安全结算，随时可取消 ·{" "}
                    <Link
                      href="/terms"
                      onClick={closeUpgradeModal}
                      className="underline underline-offset-2 hover:text-[var(--ink-primary)]"
                    >
                      服务条款
                    </Link>
                    {" · "}
                    <Link
                      href="/privacy"
                      onClick={closeUpgradeModal}
                      className="underline underline-offset-2 hover:text-[var(--ink-primary)]"
                    >
                      隐私政策
                    </Link>
                  </>
                ) : (
                  <>
                    Secure checkout via Stripe · Cancel anytime ·{" "}
                    <Link
                      href="/terms"
                      onClick={closeUpgradeModal}
                      className="underline underline-offset-2 hover:text-[var(--ink-primary)]"
                    >
                      Terms
                    </Link>
                    {" · "}
                    <Link
                      href="/privacy"
                      onClick={closeUpgradeModal}
                      className="underline underline-offset-2 hover:text-[var(--ink-primary)]"
                    >
                      Privacy
                    </Link>
                  </>
                )}
              </p>
            </div>
          )}
        </div>
        <div className="mt-4 flex justify-center border-t border-[var(--border-hairline)] pt-3">
          <Link
            href="/pricing"
            onClick={closeUpgradeModal}
            className="text-[11px] font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink-primary)]"
          >
            {isZh ? "查看完整价格与方案对比 →" : "Compare Free & Pro plans →"}
          </Link>
        </div>
      </div>
    </div>,
    document.body
  );
}
