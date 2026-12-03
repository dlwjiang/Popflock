"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Moon, Shield, Sun } from "lucide-react";
import { AuthControls } from "./AuthControls";
import { BrandMark } from "./BrandMark";
import { useConsent } from "./ConsentProvider";
import { getActiveTheme, toggleActiveTheme } from "@/lib/client-storage";
import { LocaleToggle, useLocale } from "@/lib/i18n";
import { LEGAL_EFFECTIVE_DATE, SITE_OPERATOR } from "@/lib/site";

interface LegalPageShellProps {
  activePage: "privacy" | "terms";
  eyebrow: { en: string; zh: string };
  title: { en: string; zh: string };
  subtitle: { en: string; zh: string };
  toc: Array<{ id: string; label: { en: string; zh: string } }>;
  children: React.ReactNode;
}

export function LegalPageShell({
  activePage,
  eyebrow,
  title,
  subtitle,
  toc,
  children,
}: LegalPageShellProps) {
  const { isZh } = useLocale();
  const { openPreferences } = useConsent();
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    setTheme(getActiveTheme());
  }, []);

  const handleToggleTheme = () => {
    setTheme(toggleActiveTheme());
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/85 backdrop-blur-md">
        <nav
          aria-label={isZh ? "主导航" : "Primary"}
          className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:h-16 sm:px-6"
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
              <span>{isZh ? "首页" : "Home"}</span>
            </Link>
            <Link
              href="/pricing"
              className="hidden h-8 items-center rounded-full px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:inline-flex"
            >
              {isZh ? "定价" : "Pricing"}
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
        {/* Editorial Hero */}
        <section className="relative overflow-hidden border-b border-[var(--border-hairline)] py-12 sm:py-16">
          <div
            aria-hidden="true"
            className="landing-dot-grid pointer-events-none absolute inset-0 -z-10 opacity-20 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_20%,#000_25%,transparent_100%)]"
          />

          <div className="mx-auto max-w-4xl px-5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-mono-code text-xs font-medium uppercase tracking-[0.14em] text-[var(--ink-muted)]">
                {isZh ? eyebrow.zh : eyebrow.en}
              </p>
              <div className="flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] p-1 text-xs">
                <Link
                  href="/privacy"
                  className={`rounded-full px-3 py-1 font-medium transition ${
                    activePage === "privacy"
                      ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {isZh ? "隐私政策" : "Privacy"}
                </Link>
                <Link
                  href="/terms"
                  className={`rounded-full px-3 py-1 font-medium transition ${
                    activePage === "terms"
                      ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {isZh ? "服务条款" : "Terms"}
                </Link>
              </div>
            </div>

            <h1 className="mt-4 text-3xl font-semibold tracking-[-0.03em] leading-[1.1] sm:text-4xl">
              {isZh ? title.zh : title.en}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--ink-secondary)] sm:text-base">
              {isZh ? subtitle.zh : subtitle.en}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--ink-muted)]">
              <span>
                {isZh ? "生效日期：" : "Effective date: "}
                <time dateTime={LEGAL_EFFECTIVE_DATE} className="font-mono text-[var(--ink-secondary)]">
                  {LEGAL_EFFECTIVE_DATE}
                </time>
              </span>
              <span>
                {isZh ? "运营主体：" : "Operator: "}
                <span className="text-[var(--ink-secondary)]">{SITE_OPERATOR.name}</span>
              </span>
            </div>

            {toc.length > 0 ? (
              <nav
                aria-label={isZh ? "目录" : "On this page"}
                className="mt-6 flex flex-wrap gap-1.5"
              >
                {toc.map((item) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-1 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                  >
                    {isZh ? item.label.zh : item.label.en}
                  </a>
                ))}
              </nav>
            ) : null}
          </div>
        </section>

        {/* Body */}
        <article className="mx-auto max-w-4xl px-5 py-10 sm:px-6 sm:py-14">
          {children}
        </article>
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--border-hairline)] py-7">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 text-xs text-[var(--ink-muted)] sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <BrandMark size={20} />
            <span className="font-medium text-[var(--ink-secondary)]">Popflock</span>
          </Link>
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
              href="/pricing"
              className="font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
            >
              {isZh ? "定价" : "Pricing"}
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
              className="inline-flex items-center gap-1 font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
            >
              <Shield className="h-3 w-3" />
              <span>{isZh ? "隐私设置" : "Privacy settings"}</span>
            </button>
          </nav>
        </div>
      </footer>
    </div>
  );
}
