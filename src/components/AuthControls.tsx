"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ChevronUp,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import { AvatarBadge } from "./AvatarBadge";
import { BrandMark } from "./BrandMark";
import { useConsent } from "./ConsentProvider";
import { useAuth } from "@/lib/auth-context";
import { hasRoomUnreadActivity } from "@/lib/client-storage";
import { useLocale } from "@/lib/i18n";
import type { OAuthProviderId } from "@/lib/types";

function GoogleIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function GitHubIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

function formatProviderLabel(provider: string | null): string {
  if (!provider) return "OAuth";
  const lower = provider.toLowerCase();
  if (lower === "google") return "Google";
  if (lower === "github") return "GitHub";
  return provider;
}

function formatAuthError(code: string, isZh: boolean): string {
  const lower = code.toLowerCase();
  if (lower === "auth_not_configured") {
    return isZh
      ? "当前站点暂未开启账号登录，你仍可以游客身份继续使用。"
      : "Sign-in isn't enabled on this server yet. You can keep using flocks as a guest.";
  }
  if (lower.includes("provider is not enabled") || lower.includes("unsupported provider")) {
    return isZh
      ? "该登录方式暂不可用，请稍后再试或换用其他方式。"
      : "This sign-in option isn't enabled yet. Try another option or continue as a guest.";
  }
  if (lower === "access_denied") {
    return isZh ? "已取消登录授权。" : "Sign-in was cancelled.";
  }
  if (lower === "exchange_failed" || lower === "missing_code") {
    return isZh
      ? "登录校验未能完成，请重试。"
      : "Could not complete sign-in. Please try again.";
  }
  return isZh ? `登录失败：${code}` : `Sign-in failed: ${code}`;
}

export function SignInModal() {
  const { isZh } = useLocale();
  const {
    authEnabled,
    user,
    authError,
    signInModalOpen,
    closeSignInModal,
    signInWithProvider,
  } = useAuth();

  const [busyProvider, setBusyProvider] = useState<OAuthProviderId | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const visible = signInModalOpen && !user;
  const activeError = localError ?? (authError ? formatAuthError(authError, isZh) : null);

  useEffect(() => {
    if (!visible) {
      setBusyProvider(null);
      setLocalError(null);
      return;
    }

    const previousFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeSignInModal();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown, true);
      previousFocus?.focus?.();
    };
  }, [visible, closeSignInModal]);

  if (!visible || typeof document === "undefined") {
    return null;
  }

  const handleOAuth = async (provider: OAuthProviderId) => {
    if (busyProvider) return;
    setLocalError(null);
    setBusyProvider(provider);
    const result = await signInWithProvider(provider);
    if (result.error) {
      setLocalError(formatAuthError(result.error, isZh));
      setBusyProvider(null);
    }
  };

  const providers: Array<{
    id: OAuthProviderId;
    labelEn: string;
    labelZh: string;
    icon: React.ReactNode;
  }> = [
    {
      id: "google",
      labelEn: "Continue with Google",
      labelZh: "使用 Google 继续",
      icon: <GoogleIcon className="h-4 w-4 shrink-0" />,
    },
    {
      id: "github",
      labelEn: "Continue with GitHub",
      labelZh: "使用 GitHub 继续",
      icon: <GitHubIcon className="h-4 w-4 shrink-0" />,
    },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
      onClick={closeSignInModal}
      role="dialog"
      aria-modal="true"
      aria-labelledby="popflock-signin-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-sm rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BrandMark size={28} />
            <div>
              <h2
                id="popflock-signin-title"
                className="text-base font-semibold tracking-tight text-[var(--ink-primary)]"
              >
                {isZh ? "登录 Popflock" : "Sign in to Popflock"}
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                {isZh ? "可选账号 · 匿名依然随时可用" : "Optional · guests can still post anytime"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeSignInModal}
            aria-label={isZh ? "关闭" : "Close"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
          {isZh
            ? "登录即可跨设备保留主持人权限、同步你的昵称与头像，并随时找回你的快闪群。"
            : "Keep host controls across devices, sync your handle and avatar, and jump back into your flocks."}
        </p>

        {!authEnabled && (
          <div className="mt-3 rounded-xl border border-amber-300/70 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200">
            {isZh
              ? "当前站点暂未开启账号登录，你仍可以游客身份继续创建和加入快闪群。"
              : "Sign-in isn't enabled on this server yet. You can still start and join flocks as a guest."}
          </div>
        )}

        {activeError && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-rose-300/70 bg-rose-50/80 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/80 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {activeError}
          </div>
        )}

        <div className="mt-4 space-y-2.5">
          {providers.map((provider) => {
            const isBusy = busyProvider === provider.id;
            return (
              <button
                key={provider.id}
                type="button"
                disabled={!authEnabled || busyProvider !== null}
                onClick={() => void handleOAuth(provider.id)}
                className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 text-sm font-medium text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--ink-muted)]" />
                ) : (
                  provider.icon
                )}
                <span>{isZh ? provider.labelZh : provider.labelEn}</span>
              </button>
            );
          })}
        </div>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-[var(--ink-muted)]">
          {isZh ? (
            <>
              我们仅保存你的显示名称、头像和快闪群关联，绝不发送垃圾邮件。继续即表示同意{" "}
              <Link
                href="/terms"
                onClick={closeSignInModal}
                className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
              >
                服务条款
              </Link>
              {" 与 "}
              <Link
                href="/privacy"
                onClick={closeSignInModal}
                className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
              >
                隐私政策
              </Link>
              。
            </>
          ) : (
            <>
              We only store your display name, avatar, and flock ownership. By continuing you agree
              to our{" "}
              <Link
                href="/terms"
                onClick={closeSignInModal}
                className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
              >
                Terms
              </Link>
              {" and "}
              <Link
                href="/privacy"
                onClick={closeSignInModal}
                className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
              >
                Privacy Policy
              </Link>
              .
            </>
          )}
        </p>
      </div>
    </div>,
    document.body
  );
}

export function AuthControls({
  compact = false,
  triggerVariant = "default",
  dropdownAlign = "right",
  dropdownDirection = "down",
  onOpenAvatarPicker,
  onAuthChange,
}: {
  compact?: boolean;
  triggerVariant?: "default" | "chevron" | "footer";
  dropdownAlign?: "left" | "right";
  dropdownDirection?: "up" | "down";
  onOpenAvatarPicker?: () => void;
  onAuthChange?: () => void;
}) {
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

  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const updatePopoverPosition = useCallback(() => {
    const rect = menuRef.current?.getBoundingClientRect();
    if (!rect) return;
    const POPOVER_WIDTH = 256;
    const MARGIN = 8;
    const rawLeft = dropdownAlign === "left" ? rect.left : rect.right - POPOVER_WIDTH;
    const maxLeft = Math.max(MARGIN, window.innerWidth - POPOVER_WIDTH - MARGIN);
    const left = Math.round(Math.min(Math.max(rawLeft, MARGIN), maxLeft));
    const next: React.CSSProperties = {
      position: "fixed",
      left,
      ...(dropdownDirection === "up"
        ? { bottom: Math.max(MARGIN, Math.round(window.innerHeight - rect.top + 8)) }
        : { top: Math.max(MARGIN, Math.round(rect.bottom + 8)) }),
    };
    setPopoverStyle((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.bottom === next.bottom
        ? prev
        : next
    );
  }, [dropdownDirection, dropdownAlign]);

  useLayoutEffect(() => {
    if (!menuOpen) {
      setPopoverStyle(null);
      return;
    }
    updatePopoverPosition();
  }, [menuOpen, updatePopoverPosition]);

  // Close dropdown on click-outside or Escape, and keep portal position synced
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    const handleScroll = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) {
        return;
      }
      updatePopoverPosition();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updatePopoverPosition);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updatePopoverPosition);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [menuOpen, updatePopoverPosition]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      setMenuOpen(false);
      onAuthChange?.();
    } finally {
      setSigningOut(false);
    }
  };

  const handleToggleMenu = () => {
    const next = !menuOpen;
    setMenuOpen(next);
    if (next) {
      void refreshAccount();
    }
  };

  const displayName = effectiveDisplayName || user?.displayName || (isZh ? "账号" : "Account");
  const initials = displayName.trim().slice(0, 1).toUpperCase() || "P";

  const renderUserAvatar = (size: "xs" | "sm") => {
    const px = size === "xs" ? "h-6 w-6 text-[10px]" : "h-9 w-9 text-xs";
    if (effectiveAvatarId) {
      return (
        <AvatarBadge
          seed={user?.id ?? "user"}
          avatarId={effectiveAvatarId}
          colorHex="#0F8B6D"
          size={size}
          className="rounded-full"
        />
      );
    }
    if (user?.avatarUrl) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={user.avatarUrl}
          alt={displayName}
          referrerPolicy="no-referrer"
          className={`${px} rounded-full object-cover`}
        />
      );
    }
    return (
      <span
        className={`${px} inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--accent-ink)] font-semibold text-[var(--accent-contrast)]`}
      >
        {initials}
      </span>
    );
  };

  if (user) {
    return (
      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={handleToggleMenu}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label={isZh ? "账号与我的快闪群" : "Account & flocks"}
          title={isZh ? "账号与我的快闪群" : "Account & flocks"}
          className={
            triggerVariant === "chevron"
              ? "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95"
              : `inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium text-[var(--ink-primary)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:bg-[var(--bg-subtle)] ${
                  compact ? "px-1.5" : "pr-2.5 pl-1.5"
                }`
          }
        >
          {triggerVariant === "chevron" ? (
            <ChevronUp
              className={`h-3.5 w-3.5 transition-transform duration-150 ${
                menuOpen ? "rotate-180" : ""
              }`}
            />
          ) : (
            <>
              {renderUserAvatar("xs")}
              {!compact && (
                <span className="hidden max-w-[96px] truncate sm:inline">{displayName}</span>
              )}
            </>
          )}
        </button>

        {menuOpen &&
          popoverStyle &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              ref={popoverRef}
              role="menu"
              style={popoverStyle}
              className="z-[70] w-64 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-2 shadow-xl"
            >
            <div className="flex items-center gap-2.5 px-2 py-2">
              {onOpenAvatarPicker ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenAvatarPicker();
                  }}
                  title={isZh ? "点击更换头像" : "Click to change avatar"}
                  aria-label={isZh ? "更换头像" : "Change your avatar"}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full transition hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] active:scale-95"
                >
                  {renderUserAvatar("sm")}
                </button>
              ) : (
                renderUserAvatar("sm")
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-xs font-semibold text-[var(--ink-primary)]">
                    {displayName}
                  </p>
                  {isPro && (
                    <span className="shrink-0 rounded-full bg-[var(--accent-ink)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--accent-contrast)]">
                      Pro
                    </span>
                  )}
                  <span className="shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                    {formatProviderLabel(user.provider)}
                  </span>
                </div>
                {user.email && (
                  <p className="truncate text-[11px] text-[var(--ink-muted)]">
                    {user.email}
                  </p>
                )}
              </div>
            </div>

            <div className="my-1 border-t border-[var(--border-hairline)]" />

            <div className="px-2 py-1.5">
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                {isZh ? "我的快闪群" : "Your flocks"}
              </p>
              {myCaches.length === 0 ? (
                <p className="py-1 text-xs text-[var(--ink-muted)]">
                  {isZh
                    ? "你创建或加入的快闪群会同步显示在这里。"
                    : "Flocks you start or join will appear here."}
                </p>
              ) : (
                <div className="max-h-44 space-y-0.5 overflow-y-auto">
                  {myCaches.map((item) => {
                    const isCurrentRoom =
                      typeof window !== "undefined" &&
                      (window.location.pathname === `/${item.slug}` ||
                        window.location.pathname.startsWith(`/${item.slug}/`));
                    const hasUnread =
                      !isCurrentRoom && hasRoomUnreadActivity(item.slug, item.updatedAt);
                    return (
                    <Link
                      key={item.slug}
                      role="menuitem"
                      href={`/${item.slug}`}
                      onClick={() => setMenuOpen(false)}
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
              )}
            </div>

            <div className="my-1 border-t border-[var(--border-hairline)]" />

            {hasBillingPortal && (isPro || profile?.subscriptionStatus === "past_due" || profile?.subscriptionStatus === "unpaid") ? (
              <button
                type="button"
                role="menuitem"
                disabled={openingPortal}
                onClick={async () => {
                  setOpeningPortal(true);
                  const res = await openBillingPortal();
                  if (res.error) setOpeningPortal(false);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50"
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
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  openUpgradeModal("general");
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span>{isZh ? "升级 Popflock Pro" : "Upgrade to Pro"}</span>
              </button>
            ) : null}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                openPreferences("overview");
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <Shield className="h-3.5 w-3.5" />
              <span>{isZh ? "隐私与数据" : "Privacy & data"}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={signingOut}
              onClick={handleSignOut}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50"
            >
              {signingOut ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogOut className="h-3.5 w-3.5" />
              )}
              <span>{isZh ? "退出登录" : "Sign out"}</span>
            </button>
          </div>,
            document.body
          )}
      </div>
    );
  }

  if (triggerVariant === "footer") {
    return (
      <button
        type="button"
        onClick={() => openSignInModal(null)}
        disabled={loading}
        aria-label={isZh ? "登录以同步快闪群" : "Sign in to sync"}
        className="flex w-full items-center gap-2 rounded-b-[15px] px-3 py-2 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-60"
      >
        <LogIn className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
        <span className="truncate">{isZh ? "登录以同步快闪群" : "Sign in to sync"}</span>
      </button>
    );
  }

  if (triggerVariant === "chevron") {
    return (
      <button
        type="button"
        onClick={() => openSignInModal(null)}
        disabled={loading}
        aria-label={isZh ? "登录" : "Sign in"}
        title={isZh ? "登录" : "Sign in"}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95 disabled:opacity-60"
      >
        <LogIn className="h-3.5 w-3.5 shrink-0" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => openSignInModal(null)}
      disabled={loading}
      aria-label={isZh ? "登录" : "Sign in"}
      className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium text-[var(--ink-secondary)] transition-all duration-150 ease-spring motion-safe:active:scale-[0.97] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-60 ${
        compact ? "w-8 px-0" : "px-2.5 sm:px-3"
      }`}
    >
      <LogIn className="h-3.5 w-3.5 shrink-0" />
      {!compact && (
        <span className="hidden whitespace-nowrap sm:inline">
          {isZh ? "登录" : "Sign in"}
        </span>
      )}
    </button>
  );
}
