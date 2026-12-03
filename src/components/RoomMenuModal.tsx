"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ChevronRight,
  CreditCard,
  Crown,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Moon,
  Shield,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AvatarBadge } from "./AvatarBadge";
import { useConsent } from "./ConsentProvider";
import { useAuth } from "@/lib/auth-context";
import { hasRoomUnreadActivity } from "@/lib/client-storage";
import { LocaleToggle, useLocale } from "@/lib/i18n";

function formatProviderLabel(provider: string | null): string {
  if (!provider) return "OAuth";
  const lower = provider.toLowerCase();
  if (lower === "google") return "Google";
  if (lower === "github") return "GitHub";
  return provider;
}

export interface RoomMenuModalProps {
  open: boolean;
  currentSlug?: string;
  theme: "light" | "dark";
  onSelectTheme: (next: "light" | "dark") => void;
  joinSoundEnabled?: boolean;
  onSelectJoinSound?: (next: boolean) => void;
  isHost: boolean;
  hostNeedsBackup: boolean;
  myName: string;
  myAvatarId?: string;
  myColor: string;
  seed: string;
  isAgent: boolean;
  canChangeAvatar: boolean;
  onOpenHostControls: () => void;
  onOpenAvatarPicker: () => void;
  onAuthChange: () => void;
  onClose: () => void;
}

export function RoomMenuModal({
  open,
  currentSlug,
  theme,
  onSelectTheme,
  joinSoundEnabled = true,
  onSelectJoinSound,
  isHost,
  hostNeedsBackup,
  myName,
  myAvatarId,
  myColor,
  seed,
  isAgent,
  canChangeAvatar,
  onOpenHostControls,
  onOpenAvatarPicker,
  onAuthChange,
  onClose,
}: RoomMenuModalProps) {
  const { isZh } = useLocale();
  const { openPreferences } = useConsent();
  const {
    loading,
    user,
    profile,
    isPro,
    hasBillingPortal,
    myCaches,
    effectiveDisplayName,
    effectiveAvatarId,
    openSignInModal,
    openUpgradeModal,
    openBillingPortal,
    signOut,
    refreshAccount,
  } = useAuth();

  const [signingOut, setSigningOut] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    if (user) {
      void refreshAccount();
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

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
    };
  }, [open, user, refreshAccount, onClose]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const displayName =
    (user ? effectiveDisplayName || user.displayName : myName) ||
    (isZh ? "游客" : "Guest");

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      onClose();
      onAuthChange();
    } finally {
      setSigningOut(false);
    }
  };

  const renderHeaderAvatar = () => {
    if (user && !effectiveAvatarId && user.avatarUrl) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={user.avatarUrl}
          alt={displayName}
          referrerPolicy="no-referrer"
          className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-[var(--border-hairline)]"
        />
      );
    }
    return (
      <AvatarBadge
        seed={user?.id ?? seed}
        avatarId={user ? effectiveAvatarId ?? myAvatarId : myAvatarId}
        isAgent={!user && isAgent}
        colorHex={myColor}
        size="md"
        className="rounded-full"
      />
    );
  };

  return createPortal(
    <div
      data-room-overlay
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="popflock-room-menu-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="animate-panel-enter w-full max-w-sm overflow-hidden rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-2xl outline-none"
      >
        {/* Identity Header */}
        <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
          <div className="flex min-w-0 items-center gap-3">
            {renderHeaderAvatar()}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2
                  id="popflock-room-menu-title"
                  className="truncate text-sm font-semibold tracking-tight text-[var(--ink-primary)]"
                >
                  {displayName}
                </h2>
                {isPro && (
                  <span className="shrink-0 rounded-full bg-[var(--accent-ink)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--accent-contrast)]">
                    Pro
                  </span>
                )}
                {user && (
                  <span className="shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                    {formatProviderLabel(user.provider)}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                {user
                  ? user.email || (isZh ? "已登录账号" : "Signed in")
                  : isZh
                    ? "当前为游客身份"
                    : "Browsing as guest"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isZh ? "关闭" : "Close"}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Host Controls (only shown when current user is host) */}
        {isHost && (
          <div className="border-t border-[var(--border-hairline)] px-3 py-2.5">
            <button
              type="button"
              onClick={onOpenHostControls}
              className="flex w-full items-center justify-between gap-3 rounded-2xl px-2.5 py-2.5 text-left transition hover:bg-[var(--bg-subtle)] active:scale-[0.99]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-amber-600 dark:text-amber-400">
                  <Crown className="h-4 w-4" />
                  {hostNeedsBackup && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 right-0 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-[var(--bg-card)]"
                    />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--ink-primary)]">
                    {isZh ? "主持人设置" : "Host controls"}
                  </p>
                  <p className="truncate text-[11px] text-[var(--ink-muted)]">
                    {hostNeedsBackup
                      ? isZh
                        ? "权限尚未备份 · 主题、口令与锁定"
                        : "Back up access · Topic, PIN & lock"
                      : isZh
                        ? "主题、口令、锁定与有效期"
                        : "Topic, PIN, lock & lifespan"}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
            </button>
          </div>
        )}

        {/* Preferences: Language, Appearance, Room Avatar */}
        <div className="divide-y divide-[var(--border-hairline)]/70 border-t border-[var(--border-hairline)] px-5">
          <div className="flex items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-2.5 text-xs font-medium text-[var(--ink-primary)]">
              <Globe className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
              <span>{isZh ? "语言" : "Language"}</span>
            </div>
            <LocaleToggle />
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-2.5 text-xs font-medium text-[var(--ink-primary)]">
              {theme === "dark" ? (
                <Moon className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
              ) : (
                <Sun className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
              )}
              <span>{isZh ? "外观" : "Appearance"}</span>
            </div>
            <div
              role="group"
              aria-label={isZh ? "切换主题" : "Theme"}
              className="inline-flex h-8 items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] p-0.5 text-[11px] font-medium"
            >
              <button
                type="button"
                onClick={() => onSelectTheme("light")}
                aria-pressed={theme === "light"}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition-all duration-150 active:scale-95 ${
                  theme === "light"
                    ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                }`}
              >
                <Sun className="h-3 w-3" />
                <span>{isZh ? "浅色" : "Light"}</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectTheme("dark")}
                aria-pressed={theme === "dark"}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition-all duration-150 active:scale-95 ${
                  theme === "dark"
                    ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                }`}
              >
                <Moon className="h-3 w-3" />
                <span>{isZh ? "深色" : "Dark"}</span>
              </button>
            </div>
          </div>

          {onSelectJoinSound && (
            <div className="flex items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-2.5 text-xs font-medium text-[var(--ink-primary)]">
                {joinSoundEnabled ? (
                  <Volume2 className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                ) : (
                  <VolumeX className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                )}
                <span>{isZh ? "入群提示音" : "Join sound"}</span>
              </div>
              <div
                role="group"
                aria-label={isZh ? "入群提示音" : "Join sound"}
                className="inline-flex h-8 items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] p-0.5 text-[11px] font-medium"
              >
                <button
                  type="button"
                  onClick={() => onSelectJoinSound(true)}
                  aria-pressed={joinSoundEnabled}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition-all duration-150 active:scale-95 ${
                    joinSoundEnabled
                      ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <Volume2 className="h-3 w-3" />
                  <span>{isZh ? "开启" : "On"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectJoinSound(false)}
                  aria-pressed={!joinSoundEnabled}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition-all duration-150 active:scale-95 ${
                    !joinSoundEnabled
                      ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <VolumeX className="h-3 w-3" />
                  <span>{isZh ? "静音" : "Off"}</span>
                </button>
              </div>
            </div>
          )}

          {canChangeAvatar && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAvatarPicker();
              }}
              className="flex w-full items-center justify-between gap-3 py-3 text-left transition hover:opacity-80"
            >
              <div className="flex items-center gap-2.5 text-xs font-medium text-[var(--ink-primary)]">
                <AvatarBadge
                  seed={seed}
                  avatarId={myAvatarId}
                  isAgent={isAgent}
                  colorHex={myColor}
                  size="2xs"
                  className="rounded-full"
                />
                <span>{isZh ? "更换群头像" : "Change room avatar"}</span>
              </div>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
            </button>
          )}
        </div>

        {/* Your Flocks (Signed-in users) */}
        {user && myCaches.length > 0 && (
          <div className="border-t border-[var(--border-hairline)] px-3 py-2.5">
            <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              {isZh ? "我的快闪群" : "Your flocks"}
            </p>
            <div className="max-h-36 space-y-0.5 overflow-y-auto">
              {myCaches.map((item) => {
                const hasUnread =
                  item.slug !== currentSlug && hasRoomUnreadActivity(item.slug, item.updatedAt);
                return (
                <Link
                  key={item.slug}
                  href={`/${item.slug}`}
                  onClick={onClose}
                  className="group flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left transition hover:bg-[var(--bg-subtle)]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {hasUnread && (
                        <span
                          title={isZh ? "有新动态" : "New activity since last visit"}
                          aria-label={isZh ? "有新动态" : "Unread activity"}
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500"
                        />
                      )}
                      <span className="font-mono-code truncate text-xs font-semibold text-[var(--ink-primary)]">
                        /{item.slug}
                      </span>
                      {item.isHost && (
                        <Crown
                          className="h-3 w-3 shrink-0 text-amber-500"
                          aria-label={isZh ? "主持人" : "Host"}
                        />
                      )}
                      {item.isFrozen && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--bg-subtle)] px-1.5 py-px text-[9px] font-medium text-[var(--ink-secondary)]">
                          <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                          {isZh ? "已锁定" : "Locked"}
                        </span>
                      )}
                    </div>
                    {item.prompt && (
                      <p className="truncate text-[11px] text-[var(--ink-muted)]">
                        {item.prompt}
                      </p>
                    )}
                  </div>
                  <ExternalLink className="h-3 w-3 shrink-0 text-[var(--ink-muted)] opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100" />
                </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Account Actions */}
        <div className="border-t border-[var(--border-hairline)] px-3 py-2.5">
          {user ? (
            <div className="space-y-0.5">
              {hasBillingPortal &&
              (isPro ||
                profile?.subscriptionStatus === "past_due" ||
                profile?.subscriptionStatus === "unpaid") ? (
                <button
                  type="button"
                  disabled={openingPortal}
                  onClick={async () => {
                    setOpeningPortal(true);
                    const res = await openBillingPortal();
                    if (res.error) setOpeningPortal(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                >
                  {openingPortal ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CreditCard className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {!isPro
                      ? isZh
                        ? "更新支付方式"
                        : "Update billing"
                      : isZh
                        ? "管理 Pro 订阅"
                        : "Manage Pro billing"}
                  </span>
                </button>
              ) : !isPro ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openUpgradeModal("general");
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  <span>{isZh ? "升级 Popflock Pro" : "Upgrade to Pro"}</span>
                </button>
              ) : null}

              <button
                type="button"
                disabled={signingOut}
                onClick={handleSignOut}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50"
              >
                {signingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                <span>{isZh ? "退出登录" : "Sign out"}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                onClose();
                openSignInModal(null);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-hover)] active:scale-[0.99] disabled:opacity-50"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{isZh ? "登录以同步快闪群" : "Sign in to sync flocks"}</span>
            </button>
          )}

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5 text-[11px] text-[var(--ink-muted)]">
            <button
              type="button"
              onClick={() => {
                onClose();
                openPreferences("overview");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <Shield className="h-3 w-3" />
              <span>{isZh ? "隐私与数据" : "Privacy & data"}</span>
            </button>
            <div className="flex items-center gap-2.5 px-1">
              <Link
                href="/privacy"
                onClick={onClose}
                className="transition hover:text-[var(--ink-primary)]"
              >
                {isZh ? "隐私" : "Privacy"}
              </Link>
              <Link
                href="/terms"
                onClick={onClose}
                className="transition hover:text-[var(--ink-primary)]"
              >
                {isZh ? "条款" : "Terms"}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
