"use client";

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Check, Shuffle, X } from "lucide-react";
import {
  AGENT_AVATARS,
  AVATARS,
  getAvatarById,
  HUMAN_AVATARS,
  type AvatarSpec,
} from "@/lib/avatars";
import { useLocale } from "@/lib/i18n";
import { AvatarBadge } from "./AvatarBadge";

interface AvatarPickerModalProps {
  currentAvatarId: string;
  colorHex: string;
  displayName: string;
  onSelect: (avatarId: string, opts?: { close?: boolean }) => void;
  onClose: () => void;
}

export function AvatarPickerModal({
  currentAvatarId,
  colorHex,
  displayName,
  onSelect,
  onClose,
}: AvatarPickerModalProps) {
  const { isZh } = useLocale();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const currentAvatar = getAvatarById(currentAvatarId);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, []);

  const handleRandom = () => {
    const candidates = AVATARS.filter((avatar) => avatar.id !== currentAvatar.id);
    if (candidates.length === 0) return;
    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    onSelect(picked.id, { close: false });
  };

  const renderGroup = (title: string, items: readonly AvatarSpec[]) => (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-0.5">
        <h3 className="text-[11px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
          {title}
        </h3>
        <span className="font-mono-code text-[10px] text-[var(--ink-muted)]">
          {items.length}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
        {items.map((avatar) => {
          const isSelected = avatar.id === currentAvatar.id;
          const label = isZh ? avatar.zhLabel : avatar.label;
          return (
            <button
              key={avatar.id}
              type="button"
              onClick={() => onSelect(avatar.id, { close: true })}
              aria-pressed={isSelected}
              title={label}
              className={`group relative flex flex-col items-center gap-1 rounded-xl px-1.5 py-2 transition active:scale-95 ${
                isSelected
                  ? "bg-[var(--bg-subtle)] ring-1.5 ring-[var(--ink-primary)]/70"
                  : "hover:bg-[var(--bg-subtle)]/70"
              }`}
            >
              <span className="relative">
                <AvatarBadge
                  avatarId={avatar.id}
                  colorHex={colorHex}
                  size="md"
                  eager
                  className="rounded-full transition-transform duration-150 group-hover:scale-105"
                />
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-0.5 -bottom-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent-ink)] text-[var(--accent-contrast)] ring-2 ring-[var(--bg-card)]"
                  >
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                )}
              </span>
              <span
                className={`w-full truncate text-center text-[10px] leading-tight ${
                  isSelected
                    ? "font-semibold text-[var(--ink-primary)]"
                    : "font-medium text-[var(--ink-muted)] group-hover:text-[var(--ink-secondary)]"
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[82] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={isZh ? "选择头像" : "Choose your avatar"}
        className="animate-panel-enter w-full max-w-[460px] overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-2xl outline-none"
      >
        {/* Header with Live Preview + Shuffle */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <AvatarBadge
              avatarId={currentAvatar.id}
              colorHex={colorHex}
              size="lg"
              eager
              className="rounded-full"
            />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--ink-primary)]">
                {isZh ? "选择你的头像" : "Choose your avatar"}
              </h2>
              <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                <span className="font-medium text-[var(--ink-secondary)]">{displayName}</span>
                {" · "}
                <span>{isZh ? currentAvatar.zhLabel : currentAvatar.label}</span>
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleRandom}
              title={isZh ? "随机换一个" : "Pick a random avatar"}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95"
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span>{isZh ? "随机" : "Shuffle"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={isZh ? "关闭头像选择器" : "Close avatar picker"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:h-8 sm:w-8"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Avatar Grids */}
        <div className="max-h-[65dvh] space-y-4 overflow-y-auto px-4 py-3.5">
          {renderGroup(isZh ? "小动物" : "Critters", HUMAN_AVATARS)}
          {renderGroup(isZh ? "小机器人" : "Mini-bots", AGENT_AVATARS)}
        </div>
      </div>
    </div>,
    document.body
  );
}
