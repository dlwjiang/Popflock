"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Analytics } from "@vercel/analytics/next";
import {
  AlertTriangle,
  Check,
  Download,
  Loader2,
  Shield,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import {
  clearAllLocalBrowserData,
  exportLocalBrowserData,
} from "@/lib/client-storage";
import {
  resolveInitialConsent,
  saveStoredConsent,
  type BrowserPrivacySignals,
} from "@/lib/consent";
import { useLocale } from "@/lib/i18n";
import { getPrivacyContactEmail } from "@/lib/site";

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

function triggerJsonDownload(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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
      {hydrated && analyticsEnabled ? <Analytics /> : null}
      {hydrated && !decided && !isBot && !preferencesOpen ? <ConsentBanner /> : null}
      <PrivacyPreferencesModal
        open={preferencesOpen}
        initialSection={initialSection}
        onClose={closePreferences}
      />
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

function PrivacyPreferencesModal({
  open,
  initialSection,
  onClose,
}: {
  open: boolean;
  initialSection: PrivacyModalSection;
  onClose: () => void;
}) {
  const { isZh } = useLocale();
  const { user, profile, isPro, signOut, openSignInModal } = useAuth();
  const { analyticsEnabled, signals, setAnalyticsConsent } = useConsent();

  const dialogRef = useRef<HTMLDivElement>(null);
  const deleteSectionRef = useRef<HTMLDivElement>(null);

  const [localClearedCount, setLocalClearedCount] = useState<number | null>(null);
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);

  const [exportingAccount, setExportingAccount] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [showDeleteForm, setShowDeleteForm] = useState(false);
  const [erasePosts, setErasePosts] = useState(true);
  const [deleteHostedFlocks, setDeleteHostedFlocks] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSuccess, setDeleteSuccess] = useState(false);

  const privacyEmail = getPrivacyContactEmail();

  useEffect(() => {
    if (!open) {
      setConfirmClearLocal(false);
      setLocalClearedCount(null);
      setExportError(null);
      setExportStatus(null);
      setDeleteError(null);
      setDeleteConfirmText("");
      setDeleteSuccess(false);
      setShowDeleteForm(false);
      return;
    }

    setShowDeleteForm(initialSection === "delete");

    const previousFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    if (initialSection === "delete") {
      window.setTimeout(() => {
        deleteSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 60);
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown, true);
      previousFocus?.focus?.();
    };
  }, [open, initialSection, onClose]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const handleExportLocal = () => {
    const data = exportLocalBrowserData();
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(`popflock-local-browser-data-${dateStamp}.json`, data);
  };

  const handleClearLocal = () => {
    if (!confirmClearLocal) {
      setConfirmClearLocal(true);
      setLocalClearedCount(null);
      return;
    }
    const removedCount = clearAllLocalBrowserData({ preserveConsent: true });
    setConfirmClearLocal(false);
    setLocalClearedCount(removedCount);
  };

  const handleExportAccount = async () => {
    if (exportingAccount) return;
    setExportingAccount(true);
    setExportError(null);
    setExportStatus(null);
    try {
      const res = await fetch("/api/account/export", {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          body.error ||
            (isZh ? "导出账号数据失败，请稍后重试。" : "Failed to export account data.")
        );
      }
      const data = await res.json();
      const dateStamp = new Date().toISOString().slice(0, 10);
      triggerJsonDownload(`popflock-data-export-${dateStamp}.json`, data);
      setExportStatus(
        isZh
          ? "已开始下载你的账号数据 JSON 文件。"
          : "Your account data export has been downloaded."
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : isZh
            ? "导出失败，请稍后重试。"
            : "Export failed. Please try again."
      );
    } finally {
      setExportingAccount(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deletingAccount) return;
    if (deleteConfirmText.trim() !== "DELETE") {
      setDeleteError(
        isZh
          ? '请输入大写 "DELETE" 以确认永久删除。'
          : 'Type "DELETE" in all caps to confirm permanent deletion.'
      );
      return;
    }

    setDeletingAccount(true);
    setDeleteError(null);
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: "DELETE",
          erasePosts,
          deleteHostedFlocks,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(
          body.error ||
            (isZh ? "删除账号失败，请稍后重试。" : "Failed to delete account.")
        );
      }

      clearAllLocalBrowserData({ preserveConsent: true });
      setDeleteSuccess(true);
      await signOut();
      window.setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : isZh
            ? "删除账号失败，请稍后重试。"
            : "Account deletion failed. Please try again."
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  const hasActiveSubscription = Boolean(
    isPro ||
      (profile?.stripeSubscriptionId &&
        profile.subscriptionStatus &&
        profile.subscriptionStatus !== "canceled")
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[88] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="popflock-privacy-modal-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
              <Shield className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="popflock-privacy-modal-title"
                className="text-base font-semibold tracking-tight text-[var(--ink-primary)]"
              >
                {isZh ? "隐私与数据设置" : "Privacy & Data Settings"}
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                {isZh
                  ? "管理 Cookie 偏好、本地存储与 GDPR 数据权利"
                  : "Manage analytics consent, local storage, and GDPR data rights"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isZh ? "关闭" : "Close"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Section 1: Storage & Analytics Consent */}
        <div className="mt-5 space-y-2.5">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--ink-primary)]">
                  {isZh ? "必要存储与登录 Cookie" : "Strictly necessary storage & cookies"}
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {isZh
                    ? "用于保存你的房间凭证、昵称、主题、语言以及（仅登录时的）Supabase 会话 Cookie。"
                    : "Stores room tokens, display name, theme, language, and Supabase Auth session cookies (only when signed in)."}
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--ink-muted)]">
                {isZh ? "始终启用" : "Always on"}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--ink-primary)]">
                  {isZh ? "匿名产品统计（Vercel Analytics）" : "Aggregate analytics (Vercel Analytics)"}
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {isZh
                    ? "无跨站广告追踪；仅在你开启后加载，用于了解页面访问与性能表现。"
                    : "No ad tracking or cross-site profiles. Loads only when enabled to measure aggregate pageviews and reliability."}
                </p>
                {signals.gpc || signals.dnt ? (
                  <p className="mt-1.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                    {isZh
                      ? `已检测到浏览器隐私信号（${signals.gpc ? "GPC" : "DNT"}），默认关闭统计。`
                      : `Browser privacy signal detected (${signals.gpc ? "GPC" : "DNT"}) — analytics defaulted to off.`}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={analyticsEnabled}
                aria-label={isZh ? "开启匿名产品统计" : "Toggle aggregate analytics"}
                onClick={() => setAnalyticsConsent(!analyticsEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                  analyticsEnabled
                    ? "border-[var(--accent-ink)] bg-[var(--accent-ink)]"
                    : "border-[var(--border-strong)] bg-[var(--bg-subtle)]"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full transition-transform ${
                    analyticsEnabled
                      ? "translate-x-5 bg-[var(--accent-contrast)]"
                      : "translate-x-1 bg-[var(--ink-muted)]"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Section 2: Local Browser Data */}
        <div className="mt-5 border-t border-[var(--border-hairline)] pt-4">
          <h3 className="text-xs font-semibold text-[var(--ink-primary)]">
            {isZh ? "本设备浏览器数据" : "This browser's local data"}
          </h3>
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {isZh
              ? "游客身份仅通过本浏览器的 localStorage 维持。你可以导出摘要或一键清空本机保存的所有房间凭证与偏好。"
              : "Guest identity lives only in this browser's localStorage. Export a summary or wipe all saved room credentials and preferences here."}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportLocal}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isZh ? "导出本地记录" : "Export local summary"}</span>
            </button>

            <button
              type="button"
              onClick={handleClearLocal}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                confirmClearLocal
                  ? "border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>
                {confirmClearLocal
                  ? isZh
                    ? "再次点击确认清空"
                    : "Click again to confirm wipe"
                  : isZh
                    ? "清除本地数据"
                    : "Clear local data"}
              </span>
            </button>
          </div>

          {localClearedCount !== null ? (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isZh
                  ? `已清除 ${localClearedCount} 项本地存储记录（隐私偏好已保留）。`
                  : `Cleared ${localClearedCount} local browser item${localClearedCount === 1 ? "" : "s"} (consent preference preserved).`}
              </span>
            </p>
          ) : null}
        </div>

        {/* Section 3: Account GDPR Rights */}
        <div
          ref={deleteSectionRef}
          className="mt-5 border-t border-[var(--border-hairline)] pt-4"
        >
          <h3 className="text-xs font-semibold text-[var(--ink-primary)]">
            {isZh ? "账号数据与 GDPR 权利" : "Account data & GDPR rights"}
          </h3>

          {user ? (
            <div className="mt-2 space-y-3">
              <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {isZh
                  ? `当前登录账号：${user.email || user.displayName}。你可以随时下载完整的个人数据副本（GDPR 第 15/20 条），或永久删除账号（第 17 条）。`
                  : `Signed in as ${user.email || user.displayName}. Download a portable copy of your account data (GDPR Arts. 15 & 20) or permanently delete your account (Art. 17).`}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportAccount}
                  disabled={exportingAccount}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent-ink)] px-3.5 text-xs font-medium text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-60"
                >
                  {exportingAccount ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>{isZh ? "导出我的账号数据 (JSON)" : "Download my data (JSON)"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowDeleteForm((v) => !v)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/5 px-3 text-xs font-medium text-rose-600 transition hover:bg-rose-500/10 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{isZh ? "删除我的账号" : "Delete my account"}</span>
                </button>
              </div>

              {exportStatus ? (
                <p className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{exportStatus}</span>
                </p>
              ) : null}

              {exportError ? (
                <p className="text-[11px] text-rose-600 dark:text-rose-400">{exportError}</p>
              ) : null}

              {showDeleteForm ? (
                <form
                  onSubmit={handleDeleteAccount}
                  className="mt-2 space-y-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-3.5"
                >
                  <div className="flex items-start gap-2 text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-1 text-[11px] leading-relaxed">
                      <p className="font-semibold">
                        {isZh ? "此操作不可撤销" : "Permanent account deletion"}
                      </p>
                      <p className="text-[var(--ink-secondary)]">
                        {isZh
                          ? "将永久删除你的个人资料和登录账号。"
                          : "Your profile and authentication account will be permanently deleted."}
                        {hasActiveSubscription
                          ? isZh
                            ? " 你当前的 Popflock Pro 订阅也将立即取消。"
                            : " Your active Popflock Pro subscription will also be canceled immediately."
                          : ""}
                      </p>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-start gap-2 text-[11px] text-[var(--ink-primary)]">
                    <input
                      type="checkbox"
                      checked={erasePosts}
                      onChange={(e) => setErasePosts(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 rounded accent-[var(--accent-ink)]"
                    />
                    <span>
                      {isZh
                        ? "清除并匿名化我关联的所有发言内容及已上传图片"
                        : "Erase & anonymize my linked posts and delete their uploaded images"}
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-start gap-2 text-[11px] text-[var(--ink-primary)]">
                    <input
                      type="checkbox"
                      checked={deleteHostedFlocks}
                      onChange={(e) => setDeleteHostedFlocks(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 rounded accent-[var(--accent-ink)]"
                    />
                    <span>
                      {isZh
                        ? "同时永久删除我主持的全部快闪群及媒体（不勾选则保留房间并解除账号归属）"
                        : "Also permanently delete all flocks I host and their media (unchecked keeps rooms open without an owner)"}
                    </span>
                  </label>

                  <div>
                    <label
                      htmlFor="popflock-delete-confirm"
                      className="block text-[11px] font-medium text-[var(--ink-secondary)]"
                    >
                      {isZh
                        ? '请输入 "DELETE" 以确认：'
                        : 'Type "DELETE" to confirm:'}
                    </label>
                    <input
                      id="popflock-delete-confirm"
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder="DELETE"
                      autoComplete="off"
                      className="mt-1.5 h-9 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none focus:border-rose-500"
                    />
                  </div>

                  {deleteError ? (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">{deleteError}</p>
                  ) : null}

                  {deleteSuccess ? (
                    <p className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {isZh ? "账号已永久删除，正在退出登录…" : "Account deleted. Signing out…"}
                      </span>
                    </p>
                  ) : null}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteForm(false);
                        setDeleteConfirmText("");
                        setDeleteError(null);
                      }}
                      className="inline-flex h-8 items-center rounded-full px-3 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                    >
                      {isZh ? "取消" : "Cancel"}
                    </button>
                    <button
                      type="submit"
                      disabled={deletingAccount || deleteConfirmText.trim() !== "DELETE"}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-rose-600 px-3.5 text-xs font-medium text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {deletingAccount ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      <span>{isZh ? "永久删除账号" : "Delete account permanently"}</span>
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : (
            <div className="mt-2 space-y-2.5">
              <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {isZh
                  ? "你当前以游客身份浏览，我们未在服务器保存你的账号或邮箱。如果你已有账号，登录后可在此自助导出或删除全部数据。"
                  : "You are browsing as a guest — we do not hold an account or email for you. If you have an account, sign in to export or delete it directly."}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openSignInModal();
                }}
                className="inline-flex h-8 items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
              >
                {isZh ? "登录以管理账号数据" : "Sign in to manage account data"}
              </button>
            </div>
          )}
        </div>

        {/* Footer links */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4 text-[11px] text-[var(--ink-muted)]">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/privacy"
              onClick={onClose}
              className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
            >
              {isZh ? "隐私政策" : "Privacy Policy"}
            </Link>
            <Link
              href="/terms"
              onClick={onClose}
              className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
            >
              {isZh ? "服务条款" : "Terms of Service"}
            </Link>
            <a
              href={`mailto:${privacyEmail}`}
              className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
            >
              {privacyEmail}
            </a>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-full bg-[var(--bg-subtle)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition hover:opacity-85"
          >
            {isZh ? "完成" : "Done"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
