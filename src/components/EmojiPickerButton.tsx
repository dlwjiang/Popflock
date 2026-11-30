"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, Smile, X } from "lucide-react";
import {
  DEFAULT_QUICK_EMOJIS,
  EMOJI_CATEGORIES,
  loadRecentEmojis,
  saveRecentEmoji,
  searchEmojis,
  type EmojiCategoryId,
} from "@/lib/emojis";
import { useLocale } from "@/lib/i18n";

const EMOJI_LABELS = new Map<string, { labelEn: string; labelZh: string }>();
for (const cat of EMOJI_CATEGORIES) {
  for (const item of cat.items) {
    if (!EMOJI_LABELS.has(item.emoji)) {
      EMOJI_LABELS.set(item.emoji, { labelEn: item.labelEn, labelZh: item.labelZh });
    }
  }
}

const POPOVER_WIDTH = 280;
const POPOVER_EST_HEIGHT = 332;
const VIEWPORT_MARGIN = 16;
const TOP_CLEARANCE = 60;

interface EmojiPickerButtonProps {
  onSelect: (emoji: string) => void;
  disabled?: boolean;
  compact?: boolean;
  align?: "left" | "right";
}

export function EmojiPickerButton({
  onSelect,
  disabled = false,
  compact = false,
  align = "left",
}: EmojiPickerButtonProps) {
  const { isZh } = useLocale();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const [activeCategory, setActiveCategory] = useState<EmojiCategoryId>("faces");
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const computeCoords = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(POPOVER_WIDTH, vw - VIEWPORT_MARGIN * 2);
    const rawLeft = align === "right" ? rect.right - width : rect.left;
    const left = Math.max(VIEWPORT_MARGIN, Math.min(rawLeft, vw - width - VIEWPORT_MARGIN));

    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - TOP_CLEARANCE;
    const openUpward = spaceBelow < POPOVER_EST_HEIGHT && spaceAbove > spaceBelow;

    if (openUpward) {
      return { left, bottom: Math.max(VIEWPORT_MARGIN, vh - rect.top + 8) };
    }
    return { left, top: Math.max(TOP_CLEARANCE, rect.bottom + 8) };
  }, [align]);

  useEffect(() => {
    if (!open) return;
    setRecent(loadRecentEmojis());
    setCoords(computeCoords());

    const focusTimer = window.setTimeout(() => {
      searchRef.current?.focus({ preventScroll: true });
    }, 20);

    const onReposition = () => {
      setCoords(computeCoords());
    };

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown, { passive: true });
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, computeCoords]);

  const searchResults = useMemo(() => searchEmojis(query, 40), [query]);
  const currentCategory =
    EMOJI_CATEGORIES.find((c) => c.id === activeCategory) ?? EMOJI_CATEGORIES[0];

  const handlePick = (emoji: string) => {
    setRecent(saveRecentEmoji(emoji));
    onSelect(emoji);
    setOpen(false);
    setQuery("");
  };

  const quickBar = recent.length > 0 ? recent.slice(0, 8) : [...DEFAULT_QUICK_EMOJIS];

  const popover =
    open && coords && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={isZh ? "表情选择器" : "Emoji picker"}
            style={{
              left: coords.left,
              top: coords.top,
              bottom: coords.bottom,
            }}
            className="animate-panel-enter fixed z-[70] w-[280px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[0_14px_38px_rgba(0,0,0,0.16)]"
          >
            {/* Search Bar */}
            <div className="border-b border-[var(--border-hairline)] p-2">
              <div className="flex items-center gap-1.5 rounded-xl bg-[var(--bg-canvas)] px-2.5 py-1.5 ring-1 ring-[var(--border-hairline)] focus-within:ring-[var(--ink-primary)]">
                <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={isZh ? "搜索表情或 :fire…" : "Search emoji or :fire…"}
                  aria-label={isZh ? "搜索表情" : "Search emoji"}
                  className="min-w-0 flex-1 bg-transparent text-base text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)] sm:text-xs"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label={isZh ? "清空搜索" : "Clear search"}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:h-5 sm:w-5"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Quick / Recent Strip */}
            {!query.trim() && (
              <div className="border-b border-[var(--border-hairline)] px-2 py-1.5">
                <div className="mb-1 px-1 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  {recent.length > 0
                    ? (isZh ? "最近使用" : "Recent")
                    : (isZh ? "常用表情" : "Quick picks")}
                </div>
                <div className="grid grid-cols-8 gap-0.5">
                  {quickBar.map((emoji) => {
                    const meta = EMOJI_LABELS.get(emoji);
                    const label = meta ? (isZh ? meta.labelZh : meta.labelEn) : emoji;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        title={label}
                        aria-label={label}
                        onClick={() => handlePick(emoji)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[18px] leading-none transition hover:scale-110 hover:bg-[var(--bg-subtle)] active:scale-95"
                      >
                        {emoji}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Emoji Grid */}
            <div className="max-h-48 overflow-y-auto p-2">
              {query.trim() ? (
                searchResults.length > 0 ? (
                  <div className="grid grid-cols-8 gap-0.5">
                    {searchResults.map((item) => (
                      <button
                        key={`${item.shortcode}-${item.emoji}`}
                        type="button"
                        title={`${isZh ? item.labelZh : item.labelEn} (:${item.shortcode}:)`}
                        aria-label={isZh ? item.labelZh : item.labelEn}
                        onClick={() => handlePick(item.emoji)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[18px] leading-none transition hover:scale-110 hover:bg-[var(--bg-subtle)] active:scale-95"
                      >
                        {item.emoji}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                    {isZh ? "没有找到匹配的表情" : "No matching emojis"}
                  </p>
                )
              ) : (
                <div>
                  <div className="mb-1 px-1 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                    {isZh ? currentCategory.labelZh : currentCategory.labelEn}
                  </div>
                  <div className="grid grid-cols-8 gap-0.5">
                    {currentCategory.items.map((item) => (
                      <button
                        key={`${item.shortcode}-${item.emoji}`}
                        type="button"
                        title={`${isZh ? item.labelZh : item.labelEn} (:${item.shortcode}:)`}
                        aria-label={isZh ? item.labelZh : item.labelEn}
                        onClick={() => handlePick(item.emoji)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[18px] leading-none transition hover:scale-110 hover:bg-[var(--bg-subtle)] active:scale-95"
                      >
                        {item.emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Category Tabs */}
            {!query.trim() && (
              <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-1.5 py-1">
                {EMOJI_CATEGORIES.map((category) => {
                  const active = category.id === activeCategory;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => setActiveCategory(category.id)}
                      aria-pressed={active}
                      title={isZh ? category.labelZh : category.labelEn}
                      aria-label={isZh ? category.labelZh : category.labelEn}
                      className={`flex h-7 flex-1 items-center justify-center rounded-lg text-sm transition ${
                        active
                          ? "bg-[var(--bg-card)] shadow-xs ring-1 ring-[var(--border-hairline)]"
                          : "opacity-65 hover:bg-[var(--bg-subtle)] hover:opacity-100"
                      }`}
                    >
                      {category.icon}
                    </button>
                  );
                })}
              </div>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={isZh ? "插入表情" : "Insert emoji"}
        title={isZh ? "插入表情" : "Insert emoji"}
        className={`inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition active:scale-95 disabled:opacity-45 ${
          compact ? "h-9 px-2.5 text-xs sm:h-7 sm:px-2" : "h-9 px-2.5 text-xs sm:h-8"
        } ${
          open
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
            : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
        }`}
      >
        <Smile aria-hidden="true" className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
        {!compact && <span className="hidden sm:inline">{isZh ? "表情" : "Emoji"}</span>}
      </button>

      {popover}
    </div>
  );
}
