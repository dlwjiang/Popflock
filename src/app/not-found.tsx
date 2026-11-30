"use client";

import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";
import { LocaleToggle, useLocale } from "@/lib/i18n";

export default function NotFound() {
  const { isZh } = useLocale();
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10 text-center">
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
        <Link
          href="/"
          className="mt-5 inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--accent-ink)] px-4 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90"
        >
          {isZh ? "返回 Popflock" : "Return to Popflock"}
        </Link>
      </div>
    </div>
  );
}
