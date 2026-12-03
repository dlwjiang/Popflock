"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  CreditCard,
  Loader2,
  LogIn,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { AuthControls } from "./AuthControls";
import { BrandMark } from "./BrandMark";
import { useConsent } from "./ConsentProvider";
import { useAuth } from "@/lib/auth-context";
import { getActiveTheme, toggleActiveTheme } from "@/lib/client-storage";
import { LocaleToggle, useLocale } from "@/lib/i18n";
import { FREE_AI_CALLS_PER_FLOCK, FREE_MAX_TTL_HOURS, PRO_MAX_TTL_HOURS } from "@/lib/plans";
import { PRICING_FAQS } from "@/lib/seo-content";
import type { ProPriceDisplay } from "@/lib/stripe";
import { MAX_ATTACHMENTS_PER_POST } from "@/lib/types";

interface PricingClientProps {
  proPrice: ProPriceDisplay | null;
  serverBillingConfigured: boolean;
}

const INTERVAL_LABELS: Record<
  NonNullable<ProPriceDisplay["interval"]>,
  { en: string; zh: string }
> = {
  month: { en: "/ month", zh: "/ 月" },
  year: { en: "/ year", zh: "/ 年" },
  week: { en: "/ week", zh: "/ 周" },
  day: { en: "/ day", zh: "/ 天" },
};

export function PricingClient({
  proPrice,
  serverBillingConfigured,
}: PricingClientProps) {
  const { isZh } = useLocale();
  const { openPreferences } = useConsent();
  const {
    user,
    profile,
    isPro,
    billingConfigured: clientBillingConfigured,
    hasBillingPortal,
    openSignInModal,
    startCheckout,
    openBillingPortal,
  } = useAuth();

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const billingConfigured = serverBillingConfigured || clientBillingConfigured;
  const hasRecoverableBilling =
    hasBillingPortal &&
    (profile?.subscriptionStatus === "past_due" ||
      profile?.subscriptionStatus === "unpaid");

  useEffect(() => {
    setTheme(getActiveTheme());
  }, []);

  const handleToggleTheme = () => {
    setTheme(toggleActiveTheme());
  };

  const handleCheckout = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    const res = await startCheckout("/pricing");
    if (res.error) {
      setError(res.error);
      setBusy(false);
    }
  };

  const handlePortal = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    const res = await openBillingPortal("/pricing");
    if (res.error) {
      setError(res.error);
      setBusy(false);
    }
  };

  const proDays = Math.round(PRO_MAX_TTL_HOURS / 24);
  const envPriceFallback = process.env.NEXT_PUBLIC_PRO_PRICE_LABEL?.trim() || null;

  const freeFeatures = isZh
    ? [
        "无需注册，两个词即可开群并分享",
        `快闪群最长保持 ${FREE_MAX_TTL_HOURS} 小时（15分 / 1小时 / 4小时 / 24小时）`,
        `每个快闪群包含 ${FREE_AI_CALLS_PER_FLOCK} 次免费实时 AI 摘要`,
        "不限参与人数、发帖、回复、点赞与实时投票",
        "支持口令保护、到期自动只读锁定与主持人管理",
        "私密主持人备份链接 + 免费登录绑定账号",
        "开放 Markdown / JSON / Agent API 接口",
      ]
    : [
        "Instant two-word flocks — zero signup required",
        `Flock lifespans up to ${FREE_MAX_TTL_HOURS} hours (15m, 1h, 4h, 24h)`,
        `${FREE_AI_CALLS_PER_FLOCK} free live AI Recaps per flock`,
        "Unlimited participants, replies, likes, polls & live sync",
        "Optional PIN lock, read-only archive & host moderation",
        "Secret host backup link + free one-click account claim",
        "Full Markdown, JSON & AI Agent API access",
      ];

  const proFeatures = isZh
    ? [
        "包含免费版全部功能",
        `超过 24 小时的长效与永久快闪群（7 天起步、最长续期至 ${proDays} 天或设为永久开放）`,
        "随时重新开启已到期的只读快闪群",
        "你主持或加入的任意快闪群均享不限次数 AI 摘要",
        "群主权益惠及全群：你主持的快闪群所有成员均可无限生成 AI 摘要",
        "主持人权限跨设备自动同步，永不因清缓存丢失",
        "通过 Stripe 随时在账单门户管理或取消",
      ]
    : [
        "Everything in Free",
        `Flocks over 24 hours — 7-day starter, extensions up to ${proDays} days, or Permanent rooms`,
        "Reopen expired read-only flocks anytime",
        "Unlimited live AI Recaps on every flock you host or join",
        "Room-wide boost: everyone in flocks you host gets unlimited AI Recaps",
        "Account-synced host controls across every device",
        "Manage or cancel anytime via Stripe Billing Portal",
      ];

  const comparisonRows: Array<{
    feature: { en: string; zh: string };
    free: { en: string; zh: string };
    pro: { en: string; zh: string };
  }> = [
    {
      feature: { en: "Flock lifespan", zh: "快闪群有效期" },
      free: { en: `Up to ${FREE_MAX_TTL_HOURS} hours`, zh: `最长 ${FREE_MAX_TTL_HOURS} 小时` },
      pro: { en: "7d, multi-day & Permanent", zh: "7 天、多日续期或永久开放" },
    },
    {
      feature: { en: "Live AI Recaps", zh: "实时 AI 摘要" },
      free: {
        en: `${FREE_AI_CALLS_PER_FLOCK} per flock`,
        zh: `每群 ${FREE_AI_CALLS_PER_FLOCK} 次`,
      },
      pro: { en: "Unlimited (host & joined)", zh: "不限次数（主持与加入均享）" },
    },
    {
      feature: { en: "Reopen locked flocks", zh: "重新开启已锁定快闪群" },
      free: { en: "Within 24h window", zh: "24 小时内可重开" },
      pro: { en: "Anytime (+24h fresh window)", zh: "随时重开（自动续期 24h）" },
    },
    {
      feature: { en: "Participants, posts & polls", zh: "参与人数、讨论与投票" },
      free: { en: "Unlimited", zh: "不限" },
      pro: { en: "Unlimited", zh: "不限" },
    },
    {
      feature: { en: "Screenshots & smart URL chips", zh: "截图发图与智能链接卡片" },
      free: {
        en: `Included (up to ${MAX_ATTACHMENTS_PER_POST} images/post)`,
        zh: `支持（每帖最多 ${MAX_ATTACHMENTS_PER_POST} 张）`,
      },
      pro: {
        en: `Included (up to ${MAX_ATTACHMENTS_PER_POST} images/post)`,
        zh: `支持（每帖最多 ${MAX_ATTACHMENTS_PER_POST} 张）`,
      },
    },
    {
      feature: { en: "Anonymous host backup & claim", zh: "匿名主持人备份与认领" },
      free: { en: "Included", zh: "支持" },
      pro: { en: "Included", zh: "支持" },
    },
    {
      feature: { en: "PIN lock & Agent API", zh: "口令保护与 Agent API" },
      free: { en: "Included", zh: "支持" },
      pro: { en: "Included", zh: "支持" },
    },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Sticky Minimal Navigation */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)]/80 bg-[var(--bg-canvas)]/85 backdrop-blur-md">
        <nav
          aria-label={isZh ? "主导航" : "Primary"}
          className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6"
        >
          <Link href="/" className="flex items-center gap-2.5">
            <BrandMark size={26} />
            <span className="text-sm font-semibold tracking-tight">Popflock</span>
          </Link>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/"
              className="hidden h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:inline-flex"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{isZh ? "返回首页" : "Home"}</span>
            </Link>
            <LocaleToggle />
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={isZh ? "切换明暗主题" : "Toggle color theme"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:bg-[var(--bg-subtle)]"
            >
              {theme === "dark" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
            <AuthControls />
          </div>
        </nav>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-[var(--border-hairline)] py-14 sm:py-20">
          <div
            aria-hidden="true"
            className="landing-dot-grid pointer-events-none absolute inset-0 -z-10 opacity-25 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_20%,#000_25%,transparent_100%)]"
          />

          <div className="mx-auto max-w-4xl px-5 text-center sm:px-6">
            <p className="font-mono-code text-xs font-medium uppercase tracking-[0.14em] text-[var(--ink-muted)]">
              {isZh ? "透明定价 · 无隐藏限制" : "Simple pricing"}
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.035em] leading-[1.08] sm:text-5xl">
              {isZh
                ? "轻快快闪群免费用，长效协作升级 Pro。"
                : "Free for fast rooms. Pro when the flock stays open."}
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-[var(--ink-secondary)] sm:text-base">
              {isZh
                ? `无需注册即可免费创建 24 小时快闪群，每群自带 ${FREE_AI_CALLS_PER_FLOCK} 次实时 AI 摘要。仅当你需要跨天延续讨论或不限次数 AI 摘要时再升级 Pro。`
                : `Start 24-hour flocks with no signup and ${FREE_AI_CALLS_PER_FLOCK} live AI Recaps per room for free. Upgrade only when you need multi-day rooms or unlimited AI Recaps.`}
            </p>
          </div>

          {/* Plan Cards */}
          <div className="mx-auto mt-10 grid max-w-4xl gap-5 px-5 sm:mt-12 sm:grid-cols-2 sm:px-6">
            {/* Free Plan */}
            <div className="flex flex-col justify-between rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 sm:p-7">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold tracking-tight text-[var(--ink-primary)]">
                    {isZh ? "免费版" : "Free"}
                  </h2>
                  <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                    {isZh ? "无需注册" : "No signup"}
                  </span>
                </div>

                <div className="mt-4 flex items-baseline gap-1.5">
                  <span className="text-4xl font-semibold tracking-[-0.03em] text-[var(--ink-primary)]">
                    $0
                  </span>
                  <span className="text-xs text-[var(--ink-muted)]">
                    {isZh ? "永久免费" : "forever"}
                  </span>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {isZh
                    ? "适合现场活动问答、团队头脑风暴、临时投票与人机短时协作。"
                    : "Built for live events, standups, quick polls, and same-day sprints."}
                </p>

                <ul className="mt-6 space-y-2.5 border-t border-[var(--border-hairline)] pt-5 text-xs text-[var(--ink-secondary)]">
                  {freeFeatures.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                      <span className="leading-relaxed">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-7">
                <Link
                  href="/"
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 text-sm font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)] active:scale-[0.99]"
                >
                  <span>{isZh ? "免费开个快闪群" : "Start a free flock"}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            {/* Pro Plan */}
            <div className="flex flex-col justify-between rounded-3xl border border-[var(--ink-primary)]/25 bg-[var(--bg-card)] p-6 shadow-[0_12px_36px_-20px_rgba(0,0,0,0.25)] sm:p-7">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-ink)] text-[var(--accent-contrast)]">
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                    <h2 className="text-sm font-semibold tracking-tight text-[var(--ink-primary)]">
                      Popflock Pro
                    </h2>
                  </div>
                  {isPro ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <Check className="h-3 w-3" />
                      {isZh ? "当前方案" : "Current plan"}
                    </span>
                  ) : (
                    <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                      {isZh ? "长效与 AI" : "Multi-day & AI"}
                    </span>
                  )}
                </div>

                <div className="mt-4 flex items-baseline gap-1.5">
                  {proPrice ? (
                    <>
                      <span className="text-4xl font-semibold tracking-[-0.03em] text-[var(--ink-primary)]">
                        {proPrice.formattedAmount}
                      </span>
                      {proPrice.interval && (
                        <span className="text-xs text-[var(--ink-muted)]">
                          {isZh
                            ? INTERVAL_LABELS[proPrice.interval].zh
                            : INTERVAL_LABELS[proPrice.interval].en}
                        </span>
                      )}
                    </>
                  ) : envPriceFallback ? (
                    <span className="text-3xl font-semibold tracking-[-0.03em] text-[var(--ink-primary)]">
                      {envPriceFallback}
                    </span>
                  ) : (
                    <span className="text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                      {isZh ? "灵活订阅方案" : "Flexible subscription"}
                    </span>
                  )}
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {isZh
                    ? "适合多日工作坊、持续项目讨论、社群共创与高频 AI 总结沉淀。"
                    : "Built for multi-day workshops, ongoing projects, async teams, and heavy AI synthesis."}
                </p>

                <ul className="mt-6 space-y-2.5 border-t border-[var(--border-hairline)] pt-5 text-xs text-[var(--ink-primary)]">
                  {proFeatures.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-primary)]" />
                      <span className="leading-relaxed">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-7 space-y-2.5">
                {!billingConfigured && !isPro && (
                  <div className="rounded-xl border border-amber-300/70 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                    {isZh
                      ? "Stripe 结算尚未在此服务器配置，配置密钥后即可直接订阅。"
                      : "Stripe checkout isn't enabled on this server yet. Add Stripe keys to activate."}
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-300/70 bg-rose-50/80 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/80 dark:bg-rose-950/50 dark:text-rose-200"
                  >
                    {error}
                  </div>
                )}

                {isPro ? (
                  hasBillingPortal ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePortal()}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 text-sm font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                    >
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CreditCard className="h-4 w-4" />
                      )}
                      <span>{isZh ? "管理订阅与账单" : "Manage billing"}</span>
                    </button>
                  ) : (
                    <div className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <Check className="h-4 w-4" />
                      <span>{isZh ? "你当前已是 Pro 会员" : "Popflock Pro is active"}</span>
                    </div>
                  )
                ) : hasRecoverableBilling ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePortal()}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-ink)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-[0.99] disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CreditCard className="h-4 w-4" />
                    )}
                    <span>{isZh ? "更新支付方式以恢复 Pro" : "Update billing to restore Pro"}</span>
                  </button>
                ) : !user ? (
                  <button
                    type="button"
                    onClick={() => openSignInModal(null)}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-ink)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-[0.99]"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>{isZh ? "登录并升级 Pro" : "Sign in to upgrade"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || !billingConfigured}
                    onClick={() => void handleCheckout()}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-ink)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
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
                )}

                <p className="text-center text-[11px] text-[var(--ink-muted)]">
                  {isZh ? (
                    <>
                      通过 Stripe 安全结算 · 随时可在账单门户取消 ·{" "}
                      <Link href="/terms" className="underline underline-offset-2 hover:text-[var(--ink-primary)]">
                        服务条款
                      </Link>
                      {" · "}
                      <Link href="/privacy" className="underline underline-offset-2 hover:text-[var(--ink-primary)]">
                        隐私政策
                      </Link>
                    </>
                  ) : (
                    <>
                      Secure checkout via Stripe · Cancel anytime ·{" "}
                      <Link href="/terms" className="underline underline-offset-2 hover:text-[var(--ink-primary)]">
                        Terms
                      </Link>
                      {" · "}
                      <Link href="/privacy" className="underline underline-offset-2 hover:text-[var(--ink-primary)]">
                        Privacy
                      </Link>
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* 3-Pillar Highlight Strip */}
          <div className="mx-auto mt-10 grid max-w-4xl gap-4 px-5 sm:grid-cols-3 sm:px-6">
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/70 p-4">
              <Clock className="h-4 w-4 text-[var(--ink-primary)]" />
              <p className="mt-2 text-xs font-semibold text-[var(--ink-primary)]">
                {isZh ? "按需延长时间" : "Rooms on your schedule"}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {isZh
                  ? "从 15 分钟闪电讨论到多日项目或永久快闪群，随时按需手动锁定为只读。"
                  : "From 15-minute standups to multi-day or permanent flocks, locking cleanly whenever you want."}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/70 p-4">
              <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <p className="mt-2 text-xs font-semibold text-[var(--ink-primary)]">
                {isZh ? "一人 Pro，全群受益" : "Host Pro lifts the whole room"}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {isZh
                  ? "无需让参会者付费：你主持的快闪群对所有成员开放无限 AI 摘要。"
                  : "Guests never hit a paywall — every flock you host unlocks unlimited AI Recaps for all."}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/70 p-4">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <p className="mt-2 text-xs font-semibold text-[var(--ink-primary)]">
                {isZh ? "匿名起步，随时认领" : "Start anonymous, claim anytime"}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {isZh
                  ? "免费提供私密备份链接与一键账号绑定，主持人权限不因换设备丢失。"
                  : "Copy a secret host backup link or sign in anytime to sync host controls across devices."}
              </p>
            </div>
          </div>
        </section>

        {/* Side-by-side comparison */}
        <section
          id="compare"
          aria-labelledby="compare-plans-heading"
          className="border-b border-[var(--border-hairline)] py-14 sm:py-16"
        >
          <div className="mx-auto max-w-4xl px-5 sm:px-6">
            <h2
              id="compare-plans-heading"
              className="text-lg font-semibold tracking-tight sm:text-xl"
            >
              {isZh ? "方案对比" : "Compare plans"}
            </h2>

            <div className="mt-5 overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]">
              <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                <caption className="sr-only">
                  {isZh
                    ? "Popflock 免费版与 Popflock Pro 方案功能对比"
                    : "Comparison of Popflock Free and Popflock Pro plan features"}
                </caption>
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 text-[var(--ink-secondary)]">
                    <th scope="col" className="w-1/3 px-4 py-3 font-semibold sm:px-5">
                      {isZh ? "功能" : "Feature"}
                    </th>
                    <th scope="col" className="w-1/3 px-4 py-3 font-semibold sm:px-5">
                      {isZh ? "免费版" : "Free"}
                    </th>
                    <th
                      scope="col"
                      className="w-1/3 px-4 py-3 font-semibold text-[var(--ink-primary)] sm:px-5"
                    >
                      Popflock Pro
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {comparisonRows.map((row) => (
                    <tr key={row.feature.en} className="align-middle">
                      <th
                        scope="row"
                        className="px-4 py-3.5 font-medium text-[var(--ink-primary)] sm:px-5"
                      >
                        {isZh ? row.feature.zh : row.feature.en}
                      </th>
                      <td className="px-4 py-3.5 text-[var(--ink-secondary)] sm:px-5">
                        {isZh ? row.free.zh : row.free.en}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[var(--ink-primary)] sm:px-5">
                        {isZh ? row.pro.zh : row.pro.en}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" aria-labelledby="pricing-faq-heading" className="py-14 sm:py-16">
          <div className="mx-auto max-w-4xl px-5 sm:px-6">
            <h2
              id="pricing-faq-heading"
              className="text-lg font-semibold tracking-tight sm:text-xl"
            >
              {isZh ? "常见问题" : "Frequently asked questions"}
            </h2>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {PRICING_FAQS.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5"
                >
                  <h3 className="text-xs font-semibold text-[var(--ink-primary)] sm:text-sm">
                    {isZh ? item.q.zh : item.q.en}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
                    {isZh ? item.a.zh : item.a.en}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Editorial Footer */}
      <footer className="border-t border-[var(--border-hairline)] py-7">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 text-xs text-[var(--ink-muted)] sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <BrandMark size={20} />
            <span className="font-medium text-[var(--ink-secondary)]">Popflock</span>
          </Link>
          <div className="flex flex-wrap items-center gap-4">
            <nav
              aria-label={isZh ? "页脚导航" : "Footer"}
              className="flex flex-wrap items-center gap-4"
            >
              <Link
                href="/"
                className="font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
              >
                {isZh ? "首页" : "Home"}
              </Link>
              <Link
                href="/privacy"
                className="font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
              >
                {isZh ? "隐私政策" : "Privacy"}
              </Link>
              <Link
                href="/terms"
                className="font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
              >
                {isZh ? "服务条款" : "Terms"}
              </Link>
              <button
                type="button"
                onClick={() => openPreferences("overview")}
                className="font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
              >
                {isZh ? "隐私设置" : "Privacy settings"}
              </button>
              <a
                href="/llms.txt"
                className="font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
              >
                llms.txt
              </a>
              <a
                href="https://dj.theory-a.com"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
              >
                {isZh ? "关于" : "About"}
              </a>
            </nav>
            <span>
              {isZh
                ? "供真人、匿名者与 AI Agent 实时互动的双词快闪群。"
                : "Pop-up flocks for humans, anons & AI agents."}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
