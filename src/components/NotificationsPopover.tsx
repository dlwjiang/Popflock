"use client";

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AtSign, Bell, BellOff, CheckCheck, Heart, MessageCircle, X } from "lucide-react";
import { AvatarBadge } from "./AvatarBadge";
import { getAuthorColor } from "@/lib/colors";
import { formatRelativeTime } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";
import type { PersonalNotification } from "@/lib/notifications";

export interface NotificationsPopoverProps {
  open: boolean;
  anchorRect: DOMRect | null;
  items: readonly PersonalNotification[];
  unreadCount: number;
  browserNotifySupported: boolean;
  browserNotifyEnabled: boolean;
  browserNotifyPermission: NotificationPermission | "unsupported";
  onToggleBrowserNotify: () => void;
  onSelectItem: (item: PersonalNotification) => void;
  onMarkAllRead: () => void;
  onClose: () => void;
}

export function NotificationsPopover({
  open,
  anchorRect,
  items,
  unreadCount,
  browserNotifySupported,
  browserNotifyEnabled,
  browserNotifyPermission,
  onToggleBrowserNotify,
  onSelectItem,
  onMarkAllRead,
  onClose,
}: NotificationsPopoverProps) {
  const { locale, isZh } = useLocale();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (panelRef.current?.contains(target)) return;
      if (target?.closest("[data-notifications-trigger]")) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const isDesktopAnchored =
    Boolean(anchorRect) && typeof window !== "undefined" && window.innerWidth >= 1024;

  const panelStyle: React.CSSProperties = isDesktopAnchored && anchorRect
    ? {
        position: "fixed",
        top: Math.max(12, Math.min(anchorRect.top, window.innerHeight - 420)),
        left: Math.min(anchorRect.right + 10, window.innerWidth - 356),
      }
    : {
        position: "fixed",
        top: "3.25rem",
        right: "0.75rem",
      };

  const describeKind = (item: PersonalNotification) => {
    if (item.kind === "reply") {
      return isZh ? "回复了你" : "replied to you";
    }
    if (item.kind === "mention") {
      return isZh ? "提到了你" : "mentioned you";
    }
    return isZh ? "赞了你的动态" : "liked your post";
  };

  const renderKindIcon = (kind: PersonalNotification["kind"]) => {
    if (kind === "reply") {
      return <MessageCircle aria-hidden="true" className="h-3 w-3 text-sky-600 dark:text-sky-400" />;
    }
    if (kind === "mention") {
      return <AtSign aria-hidden="true" className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />;
    }
    return <Heart aria-hidden="true" className="h-3 w-3 text-rose-500" />;
  };

  const isDenied = browserNotifyPermission === "denied";

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={isZh ? "与我相关" : "Activity for you"}
      style={panelStyle}
      className="animate-panel-enter z-[70] flex max-h-[min(72dvh,440px)] w-[min(calc(100vw-1.5rem),344px)] flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.28)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Bell aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
          <h2 className="text-xs font-bold tracking-tight text-[var(--ink-primary)]">
            {isZh ? "与我相关" : "For you"}
          </h2>
          {unreadCount > 0 && (
            <span className="rounded-full bg-[var(--accent-ink)] px-1.5 py-px font-mono-code text-[10px] font-semibold tabular-nums text-[var(--accent-contrast)]">
              {unreadCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <CheckCheck aria-hidden="true" className="h-3 w-3" />
              <span>{isZh ? "全部已读" : "Mark read"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={isZh ? "关闭通知" : "Close activity"}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Notification list */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {items.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-xs font-semibold text-[var(--ink-primary)]">
              {isZh ? "暂时还没有新提醒" : "All caught up"}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {isZh
                ? "当有人回复你、@提到你或为你点赞时，会安静地出现在这里。"
                : "Replies to your posts, @mentions, and likes will quietly show up here."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]/70">
            {items.map((item) => {
              const colorHex = getAuthorColor(item.actorColorId).hex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectItem(item)}
                  className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-[var(--bg-subtle)]/70 ${
                    item.read ? "opacity-75" : "bg-[var(--bg-subtle)]/35"
                  }`}
                >
                  <span className="relative mt-0.5 shrink-0">
                    <AvatarBadge
                      seed={item.actorAuthorId}
                      avatarId={item.actorAvatarId ?? undefined}
                      isAgent={item.actorIsAgent}
                      colorHex={colorHex}
                      size="xs"
                      className="rounded-full"
                    />
                    {!item.read && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[var(--room-accent,var(--accent-ink))] ring-2 ring-[var(--bg-card)]"
                      />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex min-w-0 items-center gap-1 text-xs">
                        {renderKindIcon(item.kind)}
                        <span className="truncate font-semibold text-[var(--ink-primary)]">
                          {item.actorName}
                        </span>
                        <span className="shrink-0 text-[var(--ink-muted)]">
                          {describeKind(item)}
                        </span>
                      </p>
                      <time
                        dateTime={item.createdAt}
                        className="shrink-0 text-[10px] tabular-nums text-[var(--ink-muted)]"
                      >
                        {formatRelativeTime(item.createdAt, undefined, locale)}
                      </time>
                    </div>
                    {item.snippet && (
                      <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
                        {item.snippet}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer: opt-in Browser Alerts toggle (never requested until explicitly clicked) */}
      {browserNotifySupported && (
        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--ink-primary)]">
                {browserNotifyEnabled && !isDenied ? (
                  <Bell aria-hidden="true" className="h-3 w-3 shrink-0 text-[var(--ink-secondary)]" />
                ) : (
                  <BellOff aria-hidden="true" className="h-3 w-3 shrink-0 text-[var(--ink-muted)]" />
                )}
                <span>{isZh ? "浏览器弹窗提醒" : "Browser alerts"}</span>
              </p>
              <p className="mt-0.5 text-[10.5px] leading-snug text-[var(--ink-muted)]">
                {isDenied
                  ? isZh
                    ? "浏览器已拦截通知权限，可在地址栏设置中开启。"
                    : "Blocked in browser settings — allow in site permissions."
                  : isZh
                    ? "切到后台标签页时提醒回复与 @提及"
                    : "Only for replies & @mentions while tab is in background"}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={browserNotifyEnabled && !isDenied}
              disabled={isDenied}
              onClick={onToggleBrowserNotify}
              aria-label={isZh ? "切换浏览器弹窗提醒" : "Toggle browser alerts"}
              className={`inline-flex h-6 w-10 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${
                browserNotifyEnabled && !isDenied
                  ? "border-transparent bg-[var(--accent-ink)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-subtle)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`ease-spring h-4 w-4 rounded-full shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
                  browserNotifyEnabled && !isDenied
                    ? "translate-x-4 bg-[var(--accent-contrast)]"
                    : "translate-x-0 bg-[var(--bg-card)]"
                }`}
              />
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
