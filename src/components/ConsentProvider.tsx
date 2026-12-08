"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Shield, SlidersHorizontal } from "lucide-react";
import {
  resolveInitialConsent,
  saveStoredConsent,
  type BrowserPrivacySignals,
} from "@/lib/consent";
import { useLocale } from "@/lib/i18n";

const VercelAnalytics = dynamic(
  () => import("@vercel/analytics/next").then((m) => m.Analytics),
  { ssr: false }
);

const PrivacyPreferencesModal = dynamic(
  () => import("./PrivacyPreferencesModal").then((m) => m.PrivacyPreferencesModal),
  { ssr: false }
);

export type PrivacyModalSection = "overview" | "delete";

interface ConsentContextValue {
  analyticsEnabled: boolean;
  decided: boolean;
  signals: BrowserPrivacySignals;
  updatedAt: string | null;
  preferencesOpen: boolean;
  acceptAnalytics: () => void;
  rejectAnalytics: () => void;
  setAnalyticsConsent: (enabled: boolean) => void;
  openPreferences: (section?: PrivacyModalSection) => void;
  closePreferences: () => void;
}

const ConsentContext = createContext<ConsentContextValue>({
  analyticsEnabled: false,
  decided: true,
  signals: { gpc: false, dnt: false },
  updatedAt: null,
  preferencesOpen: false,
  acceptAnalytics: () => {},
  rejectAnalytics: () => {},
  setAnalyticsConsent: () => {},
  openPreferences: () => {},
  closePreferences: () => {},
});

const BOT_UA_RE = /bot|crawler|spider|slurp|lighthouse|headless|bingpreview|facebookexternalhit/i;

export function ConsentProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [isBot, setIsBot] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [decided, setDecided] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [signals, setSignals] = useState<BrowserPrivacySignals>({
    gpc: false,
    dnt: false,
  });
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [hasOpenedPreferences, setHasOpenedPreferences] = useState(false);
  const [initialSection, setInitialSection] = useState<PrivacyModalSection>("overview");

  useEffect(() => {
    const resolved = resolveInitialConsent();
    setAnalyticsEnabled(resolved.analyticsEnabled);
    setDecided(resolved.decided);
    setUpdatedAt(resolved.consent?.updatedAt ?? null);
    setSignals(resolved.signals);
    setIsBot(
      typeof navigator !== "undefined" &&
        BOT_UA_RE.test(navigator.userAgent || "")
    );
    setHydrated(true);
  }, []);

  const setAnalyticsConsent = useCallback((enabled: boolean) => {
    const saved = saveStoredConsent(enabled);
    setAnalyticsEnabled(saved.analytics);
    setDecided(true);
    setUpdatedAt(saved.updatedAt);
  }, []);

  const acceptAnalytics = useCallback(() => {
    setAnalyticsConsent(true);
  }, [setAnalyticsConsent]);

  const rejectAnalytics = useCallback(() => {
    setAnalyticsConsent(false);
  }, [setAnalyticsConsent]);

  const openPreferences = useCallback((section: PrivacyModalSection = "overview") => {
    setInitialSection(section);
    setHasOpenedPreferences(true);
    setPreferencesOpen(true);
  }, []);

  const closePreferences = useCallback(() => {
    setPreferencesOpen(false);
  }, []);

  const value = useMemo<ConsentContextValue>(
    () => ({
      analyticsEnabled,
      decided,
      signals,
      updatedAt,
      preferencesOpen,
      acceptAnalytics,
      rejectAnalytics,
      setAnalyticsConsent,
      openPreferences,
      closePreferences,
    }),
    [
      analyticsEnabled,
      decided,
      signals,
      updatedAt,
      preferencesOpen,
      acceptAnalytics,
      rejectAnalytics,
      setAnalyticsConsent,
      openPreferences,
      closePreferences,
    ]
  );

  return (
    <ConsentContext.Provider value={value}>
      {children}
      {hydrated && analyticsEnabled ? <VercelAnalytics /> : null}
      {hydrated && !decided && !isBot && !preferencesOpen ? <ConsentBanner /> : null}
      {hasOpenedPreferences ? (
        <PrivacyPreferencesModal
          open={preferencesOpen}
          initialSection={initialSection}
          onClose={closePreferences}
        />
      ) : null}
    </ConsentContext.Provider>
  );
}

export function useConsent(): ConsentContextValue {
  return useContext(ConsentContext);
}

function ConsentBanner() {
  const { isZh } = useLocale();
  const { acceptAnalytics, rejectAnalytics, openPreferences } = useConsent();

  return (
    <aside
      role="region"
      aria-label={isZh ? "隐私与 Cookie 偏好" : "Privacy and cookie preferences"}
      className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-2xl rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/95 p-4 shadow-xl backdrop-blur-md sm:bottom-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
            <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]" />
            <span>{isZh ? "隐私与统计设置" : "Privacy & analytics"}</span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
            {isZh ? (
              <>
                Popflock 仅在本地保存运行快闪群所需的必要数据（无广告追踪）。是否允许开启匿名访问统计（Vercel Analytics）以帮助改进产品？查看{" "}
                <Link
                  href="/privacy"
                  className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
                >
                  隐私政策
                </Link>
                。
              </>
            ) : (
              <>
                Popflock uses essential storage to run flocks with zero ad tracking. Allow
                privacy-friendly aggregate analytics (Vercel Analytics) to help improve the
                service? Read our{" "}
                <Link
                  href="/privacy"
                  className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
                >
                  Privacy Policy
                </Link>
                .
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <button
            type="button"
            onClick={() => openPreferences("overview")}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{isZh ? "自定义" : "Customize"}</span>
          </button>
          <button
            type="button"
            onClick={rejectAnalytics}
            className="inline-flex h-8 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
          >
            {isZh ? "仅保留必要" : "Essential only"}
          </button>
          <button
            type="button"
            onClick={acceptAnalytics}
            className="inline-flex h-8 items-center justify-center rounded-full bg-[var(--accent-ink)] px-3.5 text-xs font-medium text-[var(--accent-contrast)] transition hover:opacity-90"
          >
            {isZh ? "允许统计" : "Accept analytics"}
          </button>
        </div>
      </div>
    </aside>
  );
}
