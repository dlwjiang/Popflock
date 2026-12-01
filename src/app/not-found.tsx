"use client";

import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";
import { LocaleToggle, useLocale } from "@/lib/i18n";

export default function NotFound() {
  const { isZh } = useLocale();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-[var(--bg-canvas)] px-5 py-10 text-center text-[var(--ink-primary)]">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
        <div className="mb-4 flex items-center justify-between">
          <span className="w-16" aria-hidden="true" />
          <BrandMark size={32} />
          <div className="flex w-16 justify-end">
            <LocaleToggle />
          </div>
        </div>
        <h1 className="text-lg font-semibold tracking-tight">
          {isZh ? "无效的快闪群地址" : "Invalid flock address"}
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          {isZh ? (
            <>
              快闪群地址由两个简单的英文单词组成，例如{" "}
              <span className="font-mono-code text-[var(--ink-primary)]">amber-otter</span>。
            </>
          ) : (
            <>
              Flock addresses use two simple English words, like{" "}
              <span className="font-mono-code text-[var(--ink-primary)]">amber-otter</span>.
            </>
          )}
        </p>
        <nav
          aria-label={isZh ? "页面导航" : "Recovery navigation"}
          className="mt-5 flex flex-col gap-2"
        >
          <Link
            href="/"
            className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--accent-ink)] px-4 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90"
          >
            {isZh ? "返回 Popflock" : "Return to Popflock"}
          </Link>
          <Link
            href="/pricing"
            className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
          >
            {isZh ? "查看方案与定价" : "View pricing"}
          </Link>
        </nav>
      </div>
    </main>
  );
}
