"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  ChevronUp,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  Shield,
  Trash2,
} from "lucide-react";
import { getAuthorColor } from "@/lib/colors";
import { formatRelativeTime } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";
import { SimpleMarkdown } from "@/lib/markdown";
import type { PublicSlotView } from "@/lib/types";

const ZH_COLOR_LABELS: Record<PublicSlotView["colorId"], string> = {
  terracotta: "陶土红",
  cobalt: "钴蓝",
  emerald: "祖母绿",
  amber: "琥珀色",
  plum: "梅紫",
  teal: "蓝绿色",
  crimson: "绯红",
  indigo: "靛蓝",
  olive: "橄榄绿",
  magenta: "品红",
  slate: "板岩灰",
  ochre: "赭石色",
};

interface AuthorCardProps {
  slot: PublicSlotView;
  isFrozen: boolean;
  isHostViewer: boolean;
  votingEnabled: boolean;
  canCastMoreVotes: boolean;
  isTypingRemote: boolean;
  isOnlineRemote: boolean;
  isTopVoted?: boolean;
  compact: boolean;
  saveStatus?: "idle" | "saving" | "saved" | "error";
  draftContent?: string;
  editorRef?: React.RefObject<HTMLTextAreaElement | null>;
  onDraftChange?: (nextContent: string) => void;
  onRetrySave?: () => void;
  onNameSave?: (nextName: string) => void;
  onToggleVote?: (targetSlotId: string) => void;
  onToggleHide?: (targetSlotId: string, hide: boolean) => void;
}

export function AuthorCard({
  slot,
  isFrozen,
  isHostViewer,
  votingEnabled,
  canCastMoreVotes,
  isTypingRemote,
  isOnlineRemote,
  isTopVoted = false,
  compact,
  saveStatus = "idle",
  draftContent,
  editorRef,
  onDraftChange,
  onRetrySave,
  onNameSave,
  onToggleVote,
  onToggleHide,
}: AuthorCardProps) {
  const { locale, isZh } = useLocale();
  const color = getAuthorColor(slot.colorId);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(slot.displayName);
  const [previewMode, setPreviewMode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [barrierFlash, setBarrierFlash] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const currentText = slot.isMine ? (draftContent ?? slot.content) : slot.content;
  const textCount = !currentText.trim()
    ? 0
    : isZh
      ? Array.from(currentText.replace(/\s/g, "")).length
      : currentText.trim().split(/\s+/).length;

  useEffect(() => {
    if (!slot.isMine || !editorRef?.current) return;
    const el = editorRef.current;
    el.style.height = "auto";
    const isNarrow = typeof window !== "undefined" && window.innerWidth < 640;
    const minH = isNarrow ? 44 : compact ? 72 : 120;
    el.style.height = `${Math.max(minH, Math.min(380, el.scrollHeight))}px`;
  }, [currentText, compact, previewMode, isFrozen, slot.isMine, editorRef]);

  useEffect(() => {
    if (!confirmClear) return;
    const timer = setTimeout(() => setConfirmClear(false), 2600);
    return () => clearTimeout(timer);
  }, [confirmClear]);

  useEffect(() => {
    if (!editingName) {
      setNameInput(slot.displayName);
    }
  }, [slot.displayName, editingName]);

  useEffect(() => {
    if (editingName) {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }
  }, [editingName]);

  const commitName = () => {
    setEditingName(false);
    const trimmed = nameInput.trim();
    if (trimmed && trimmed !== slot.displayName && onNameSave) {
      onNameSave(trimmed);
    } else {
      setNameInput(slot.displayName);
    }
  };

  const handleCopy = async () => {
    if (slot.isMasked || !currentText) return;
    try {
      await navigator.clipboard.writeText(currentText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const triggerBarrierNotice = () => {
    if (slot.isMine) return;
    setBarrierFlash(true);
    setTimeout(() => setBarrierFlash(false), 1800);
  };

  const voteDisabled = isFrozen || slot.isMasked || slot.isHidden;
  const voteLimitReached = !slot.votedByMe && !canCastMoreVotes;

  // Coarse frosted lines for Blind Mode (never leaks exact character count)
  const maskedLineCount =
    slot.maskedSize === "long"
      ? 5
      : slot.maskedSize === "medium"
        ? 3
        : slot.maskedSize === "short"
          ? 2
          : 0;

  const initial = (slot.displayName.trim()[0] || "?").toUpperCase();
  const hasCopyAction = !slot.isMasked && currentText.trim().length > 0;
  const hasClearAction = slot.isMine && !isFrozen && currentText.length > 0;
  const hasHostHideAction = Boolean(isHostViewer && !slot.isMine && onToggleHide);
  const hasDesktopFooter =
    votingEnabled || slot.isMine || hasCopyAction || hasHostHideAction;

  const voteTitle = isFrozen
    ? (isZh ? "空间冻结期间无法投票" : "Voting locked while frozen")
    : slot.isHidden
      ? (isZh ? "隐藏的泳道无法投票" : "Voting is unavailable on hidden lanes")
      : slot.isMasked
        ? (isZh ? "揭晓后即可投票" : "Reveal lanes before voting")
        : slot.votedByMe
          ? (isZh ? "撤回点赞" : "Remove your vote")
          : voteLimitReached
            ? (isZh ? "点赞票已用完，请先撤回一票" : "Vote limit reached. Remove another vote first")
            : (isZh ? "为这条泳道点赞" : "Upvote this lane");

  const voteButtonStyle = slot.votedByMe
    ? {
        borderColor: color.hex,
        backgroundColor: `color-mix(in srgb, ${color.hex} 14%, var(--bg-card))`,
        color: color.hex,
      }
    : undefined;

  return (
    <article
      data-slot-id={slot.id}
      className={`group relative flex flex-col overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] transition sm:rounded-xl ${
        slot.isMine
          ? "shadow-[0_2px_12px_rgba(0,0,0,0.04)] sm:shadow-[0_4px_20px_rgba(0,0,0,0.045)]"
          : "shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:border-[var(--border-strong)]"
      } ${slot.isHidden ? "opacity-55" : ""}`}
    >
      {/* Card Header — Archival tinted cap with solid immutable color badge */}
      <div
        className={`flex items-center justify-between gap-1.5 border-b border-[var(--border-hairline)] px-2.5 py-1.5 sm:gap-2 sm:px-3.5 ${
          compact ? "sm:py-2" : "sm:py-2.5"
        }`}
        style={{
          backgroundColor: `color-mix(in srgb, ${color.hex} ${slot.isMine ? "9%" : "5%"}, var(--bg-card))`,
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
          {/* Immutable Author Color Swatch */}
          <span
            title={isZh
              ? `本次会话的固定颜色：${ZH_COLOR_LABELS[color.id]}`
              : `Fixed session color: ${color.label} (cannot be changed)`}
            style={{ backgroundColor: color.hex }}
            className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[10px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] sm:h-6 sm:w-6 sm:rounded-md sm:text-[11px]"
          >
            {slot.isAgent ? (
              <Bot className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
            ) : (
              <span>{initial}</span>
            )}
            {(isOnlineRemote || slot.isMine) && (
              <span
                className="absolute -right-0.5 -bottom-0.5 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-[1.5px] ring-[var(--bg-card)] sm:h-2 sm:w-2 sm:ring-2"
                title={isZh ? "当前在线" : "Active now"}
              />
            )}
          </span>

          {/* Editable Name (ONLY on own card) */}
          {slot.isMine && editingName ? (
            <input
              ref={nameInputRef}
              type="text"
              maxLength={40}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitName();
                if (e.key === "Escape") {
                  setNameInput(slot.displayName);
                  setEditingName(false);
                }
              }}
              aria-label={isZh ? "编辑你的昵称" : "Edit your display name"}
              className="min-w-0 max-w-[150px] rounded border border-[var(--ink-primary)] bg-[var(--bg-card)] px-1.5 py-0.5 text-base font-semibold outline-none sm:max-w-[170px] sm:text-sm"
            />
          ) : slot.isMine ? (
            <button
              type="button"
              disabled={isFrozen}
              onClick={() => setEditingName(true)}
              title={isZh ? "点击修改昵称，颜色保持固定" : "Click to rename yourself (your color stays fixed)"}
              className="inline-flex min-w-0 items-center gap-1 rounded px-0.5 py-0 text-left text-[13px] font-semibold transition hover:bg-[var(--bg-subtle)] disabled:cursor-default sm:px-1 sm:py-0.5 sm:text-sm"
            >
              <span className="truncate">{slot.displayName}</span>
              {!isFrozen && (
                <Pencil className="h-2.5 w-2.5 shrink-0 text-[var(--ink-muted)] sm:h-3 sm:w-3" />
              )}
            </button>
          ) : (
            <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)] sm:text-sm">
              {slot.displayName}
            </span>
          )}

          {/* Role badges (ultra-minimal on mobile) */}
          {slot.isMine && (
            <span
              style={{
                backgroundColor: `color-mix(in srgb, ${color.hex} 14%, transparent)`,
                color: color.hex,
              }}
              className="shrink-0 rounded-full px-1 py-0 text-[9px] font-semibold uppercase tracking-wide sm:px-1.5 sm:py-0.5 sm:text-[10px]"
            >
              {isZh ? "你" : "You"}
            </span>
          )}
          {slot.isAgent && (
            <span className="hidden shrink-0 items-center gap-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)] sm:inline-flex">
              <Bot className="h-2.5 w-2.5" />
              {isZh ? "智能体" : "Agent"}
            </span>
          )}
          {slot.isHost && (
            <span
              title={isZh ? "空间主持人" : "Cache host"}
              className="inline-flex shrink-0 items-center gap-0.5 text-[var(--ink-muted)] sm:rounded-full sm:border sm:border-[var(--border-hairline)] sm:bg-[var(--bg-subtle)] sm:px-1.5 sm:py-0.5 sm:text-[10px] sm:font-medium sm:text-[var(--ink-secondary)]"
            >
              <Crown className="h-3 w-3 text-amber-600/80 sm:h-2.5 sm:w-2.5 sm:text-current" />
              <span className="hidden sm:inline">{isZh ? "主持" : "Host"}</span>
            </span>
          )}
          {slot.isHidden && (
            <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0 text-[9px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200 sm:py-0.5 sm:text-[10px]">
              {isZh ? "已隐藏" : "Hidden"}
            </span>
          )}
        </div>

        {/* Right Header Meta (mobile folds vote & icon actions inline so no footer bar is needed) */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          {!slot.isMine && isTypingRemote && (
            <span
              style={{ color: color.hex }}
              className="animate-subtle-pulse inline-flex items-center gap-1 text-[10px] font-medium sm:text-[11px]"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: color.hex }}
              />
              {isZh ? "输入中" : "writing"}
            </span>
          )}

          {slot.isMine ? (
            <div className="flex items-center gap-1">
              {!isFrozen && (currentText.trim().length > 0 || previewMode) && (
                <button
                  type="button"
                  onClick={() => setPreviewMode((v) => !v)}
                  className="rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] sm:rounded-md sm:px-2 sm:text-[11px]"
                >
                  {previewMode ? (isZh ? "编辑" : "Write") : (isZh ? "预览" : "Preview")}
                </button>
              )}
              {saveStatus === "error" ? (
                <button
                  type="button"
                  onClick={() => onRetrySave?.()}
                  className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-200 dark:bg-red-950 dark:text-red-300 sm:text-[11px]"
                >
                  {isZh ? "重试" : "Retry"}
                </button>
              ) : (
                <span className="text-[10px] text-[var(--ink-muted)] sm:text-[11px]">
                  {saveStatus === "saving"
                    ? (isZh ? "保存中…" : "Saving…")
                    : saveStatus === "saved"
                      ? (isZh ? "已保存" : "Saved")
                      : formatRelativeTime(slot.updatedAt, undefined, locale)}
                </span>
              )}
            </div>
          ) : (
            <span
              aria-label={isZh ? "已保护" : "Locked"}
              title={isZh
                ? `此泳道受保护，仅「${slot.displayName}」可编辑`
                : `Protected lane. Only ${slot.displayName} can edit it.`}
              className={`${isTypingRemote ? "hidden sm:inline-flex" : "inline-flex"} items-center gap-1 text-[10px] text-[var(--ink-muted)] sm:text-[11px]`}
            >
              <span>{formatRelativeTime(slot.updatedAt, undefined, locale)}</span>
              <Lock className="hidden h-3 w-3 opacity-70 sm:inline" />
            </span>
          )}

          {/* Mobile inline actions (replaces the footer bar on < sm) */}
          <div className="flex items-center gap-0.5 sm:hidden">
            {votingEnabled && (
              <button
                type="button"
                disabled={voteDisabled}
                aria-pressed={slot.votedByMe}
                onClick={() => onToggleVote?.(slot.id)}
                title={voteTitle}
                style={voteButtonStyle}
                className={`ml-0.5 inline-flex h-6 items-center gap-0.5 rounded-full border px-2 text-[11px] font-medium transition active:scale-[0.95] ${
                  slot.votedByMe
                    ? ""
                    : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)]"
                } ${voteLimitReached ? "opacity-55" : ""} disabled:cursor-not-allowed disabled:opacity-45`}
              >
                <ChevronUp className="h-3 w-3" />
                <span>{slot.voteCount}</span>
              </button>
            )}

            {hasClearAction && (
              confirmClear ? (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClear(false);
                    onDraftChange?.("");
                  }}
                  className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white"
                >
                  {isZh ? "清空？" : "Clear?"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (currentText.length > 40) {
                      setConfirmClear(true);
                    } else {
                      onDraftChange?.("");
                    }
                  }}
                  aria-label={isZh ? "清空你的泳道" : "Clear your lane"}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink-muted)] active:bg-[var(--bg-subtle)]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )
            )}

            {hasCopyAction && (
              <button
                type="button"
                onClick={handleCopy}
                aria-label={isZh ? "复制内容" : "Copy text"}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink-muted)] active:bg-[var(--bg-subtle)]"
              >
                {copied ? (
                  <Check className="h-3 w-3 text-emerald-600" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            )}

            {hasHostHideAction && (
              <button
                type="button"
                onClick={() => onToggleHide?.(slot.id, !slot.isHidden)}
                aria-label={slot.isHidden
                  ? (isZh ? "恢复已隐藏的泳道" : "Restore hidden lane")
                  : (isZh ? "在空间中隐藏此泳道" : "Hide lane from room")}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink-muted)] active:bg-[var(--bg-subtle)]"
              >
                {slot.isHidden ? (
                  <Eye className="h-3 w-3" />
                ) : (
                  <EyeOff className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Card Body */}
      <div
        className={`flex-1 px-2.5 py-2 sm:px-3.5 ${compact ? "sm:py-2.5" : "sm:py-3.5"} ${
          slot.isMine ? "bg-[var(--bg-card)]" : "bg-[var(--bg-canvas)]/30"
        }`}
      >
        {slot.isMine ? (
          isFrozen || previewMode ? (
            <div className="min-h-0 sm:min-h-[96px]">
              {currentText.trim() ? (
                <SimpleMarkdown content={currentText} />
              ) : (
                <p className="text-xs italic text-[var(--ink-muted)] sm:text-sm">
                  {isFrozen
                    ? (isZh ? "空间已冻结，仅可查看。" : "Cache is frozen (read-only).")
                    : (isZh ? "暂无内容可预览。" : "Nothing to preview yet.")}
                </p>
              )}
            </div>
          ) : (
            <textarea
              ref={editorRef}
              value={currentText}
              onChange={(e) => onDraftChange?.(e.target.value)}
              placeholder={isZh ? "在你的泳道中写下想法…" : "Write in your lane…"}
              aria-label={isZh ? "编辑我的泳道" : "Edit my lane"}
              rows={2}
              className="block w-full resize-none bg-transparent text-base leading-snug text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/60 sm:resize-y sm:text-sm sm:leading-relaxed"
            />
          )
        ) : slot.isMasked ? (
          <div className="flex min-h-0 flex-col justify-center gap-1.5 py-0.5 sm:min-h-[84px] sm:gap-2 sm:py-1">
            {maskedLineCount > 0 ? (
              <div className="space-y-1.5 select-none sm:space-y-2" aria-hidden="true">
                {Array.from({ length: maskedLineCount }).map((_, idx) => (
                  <div
                    key={idx}
                    style={{
                      width: `${idx === maskedLineCount - 1 ? 58 : 78 + ((idx * 11) % 20)}%`,
                    }}
                    className={`h-2 rounded-full bg-[var(--bg-subtle)] blur-[1.5px] sm:h-3 ${idx >= 3 ? "hidden sm:block" : ""}`}
                  />
                ))}
              </div>
            ) : (
              <p className="text-xs italic text-[var(--ink-muted)]">
                {isZh ? "等待填写…" : "Waiting for entry…"}
              </p>
            )}
            <div className="inline-flex items-center gap-1 text-[10px] text-[var(--ink-muted)] sm:mt-1 sm:gap-1.5 sm:text-[11px]">
              <EyeOff className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
              <span>{isZh ? "已封存，等待揭晓" : "Sealed until host reveals"}</span>
            </div>
          </div>
        ) : (
          <div
            onDoubleClick={triggerBarrierNotice}
            className="min-h-0 sm:min-h-[56px]"
          >
            {currentText.trim() ? (
              <SimpleMarkdown content={currentText} />
            ) : (
              <p className="text-xs italic text-[var(--ink-muted)] sm:text-sm">
                {isTypingRemote ? (isZh ? "正在输入…" : "Typing…") : (isZh ? "暂无内容" : "Empty lane")}
              </p>
            )}
            {barrierFlash && (
              <p className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)] sm:mt-2 sm:py-1">
                <Shield className="h-3 w-3" />
                {isZh
                  ? `此泳道受保护，仅「${slot.displayName}」可编辑。`
                  : `Protected lane. Only ${slot.displayName} can edit this card.`}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Card Footer (Desktop only — mobile actions live inline in the header for maximum density) */}
      {hasDesktopFooter && (
        <div className="hidden items-center justify-between gap-2 border-t border-[var(--border-hairline)]/70 bg-[var(--bg-canvas)]/55 px-3.5 py-1.5 text-xs sm:flex">
          <div className="flex items-center gap-1.5">
            {votingEnabled && (
              <button
                type="button"
                disabled={voteDisabled}
                aria-pressed={slot.votedByMe}
                onClick={() => onToggleVote?.(slot.id)}
                title={voteTitle}
                style={voteButtonStyle}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition active:scale-[0.97] ${
                  slot.votedByMe
                    ? ""
                    : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                } ${voteLimitReached ? "opacity-55" : ""} disabled:cursor-not-allowed disabled:opacity-45`}
              >
                <ChevronUp className="h-3.5 w-3.5" />
                <span>{slot.voteCount}</span>
                {isTopVoted && slot.voteCount > 0 && (
                  <span className="ml-0.5 text-[10px] font-semibold opacity-80">{isZh ? "最高" : "Top"}</span>
                )}
              </button>
            )}

            {slot.isMine && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                <Shield className="h-3 w-3" />
                {textCount > 0
                  ? (isZh ? `${textCount} 个字符` : `${textCount} ${textCount === 1 ? "word" : "words"}`)
                  : (isZh ? "仅你可编辑" : "Only you can edit")}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {hasClearAction && (
              confirmClear ? (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClear(false);
                    onDraftChange?.("");
                  }}
                  className="rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-red-700"
                >
                  {isZh ? "确认清空？" : "Clear?"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (currentText.length > 40) {
                      setConfirmClear(true);
                    } else {
                      onDraftChange?.("");
                    }
                  }}
                  title={isZh ? "清空你的泳道" : "Clear your lane"}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )
            )}

            {hasCopyAction && (
              <button
                type="button"
                onClick={handleCopy}
                title={isZh ? "复制内容" : "Copy text"}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    <span className="text-emerald-600">{isZh ? "已复制" : "Copied"}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>{isZh ? "复制" : "Copy"}</span>
                  </>
                )}
              </button>
            )}

            {hasHostHideAction && (
              <button
                type="button"
                onClick={() => onToggleHide?.(slot.id, !slot.isHidden)}
                title={slot.isHidden
                  ? (isZh ? "恢复已隐藏的泳道" : "Restore hidden lane")
                  : (isZh ? "在空间中隐藏此泳道" : "Hide lane from room")}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                {slot.isHidden ? (
                  <>
                    <Eye className="h-3 w-3" />
                    <span>{isZh ? "恢复" : "Restore"}</span>
                  </>
                ) : (
                  <EyeOff className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
