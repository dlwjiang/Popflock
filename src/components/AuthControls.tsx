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
} from "lucide-react";
import { AvatarBadge } from "./AvatarBadge";
import { useConsent } from "./ConsentProvider";
import { SignInModal } from "./SignInModal";
import { useAuth } from "@/lib/auth-context";
import { hasRoomUnreadActivity } from "@/lib/client-storage";
import { useLocale } from "@/lib/i18n";

export { SignInModal };

function formatProviderLabel(provider: string | null): string {
  if (!provider) return "OAuth";
  const lower = provider.toLowerCase();
  if (lower === "google") return "Google";
  if (lower === "github") return "GitHub";
  return provider;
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
