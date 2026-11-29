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
    const minH = compact ? 72 : 120;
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

  return (
    <article
      data-slot-id={slot.id}
      className={`group relative flex flex-col overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] transition ${
        slot.isMine
          ? "shadow-[0_4px_20px_rgba(0,0,0,0.045)]"
          : "shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:border-[var(--border-strong)]"
      } ${slot.isHidden ? "opacity-55" : ""}`}
    >
      {/* Card Header — Archival tinted cap with solid immutable color badge */}
      <div
        className={`flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 ${
          compact ? "py-2" : "py-2.5"
        }`}
        style={{
          backgroundColor: `color-mix(in srgb, ${color.hex} ${slot.isMine ? "9%" : "5%"}, var(--bg-card))`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Immutable Author Color Swatch */}
          <span
            title={isZh
              ? `本次会话的固定颜色：${ZH_COLOR_LABELS[color.id]}`
              : `Fixed session color: ${color.label} (cannot be changed)`}
            style={{ backgroundColor: color.hex }}
            className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
          >
            {slot.isAgent ? (
              <Bot className="h-3.5 w-3.5" />
            ) : (
              <span>{initial}</span>
            )}
            {(isOnlineRemote || slot.isMine) && (
              <span
                className="absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-card)]"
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
              className="min-w-0 max-w-[170px] rounded border border-[var(--ink-primary)] bg-[var(--bg-card)] px-1.5 py-0.5 text-base font-semibold outline-none sm:text-sm"
            />
          ) : slot.isMine ? (
            <button
              type="button"
              disabled={isFrozen}
              onClick={() => setEditingName(true)}
              title={isZh ? "点击修改昵称，颜色保持固定" : "Click to rename yourself (your color stays fixed)"}
              className="inline-flex min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left text-sm font-semibold transition hover:bg-[var(--bg-subtle)] disabled:cursor-default"
            >
              <span className="truncate">{slot.displayName}</span>
              {!isFrozen && (
                <Pencil className="h-3 w-3 shrink-0 text-[var(--ink-muted)]" />
              )}
            </button>
          ) : (
            <span className="truncate text-sm font-semibold text-[var(--ink-primary)]">
              {slot.displayName}
            </span>
          )}

          {/* Role badges */}
          {slot.isMine && (
            <span
              style={{
                backgroundColor: `color-mix(in srgb, ${color.hex} 14%, transparent)`,
                color: color.hex,
              }}
              className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
            >
              {isZh ? "你" : "You"}
            </span>
          )}
          {slot.isAgent && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
              <Bot className="h-2.5 w-2.5" />
              {isZh ? "智能体" : "Agent"}
            </span>
          )}
          {slot.isHost && (
            <span
              title={isZh ? "空间主持人" : "Cache host"}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]"
            >
              <Crown className="h-2.5 w-2.5" />
              {isZh ? "主持" : "Host"}
            </span>
          )}
          {slot.isHidden && (
            <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
              {isZh ? "已隐藏" : "Hidden"}
            </span>
          )}
        </div>

        {/* Right Header Meta */}
        <div className="flex shrink-0 items-center gap-1.5">
          {!slot.isMine && isTypingRemote && (
            <span
              style={{ color: color.hex }}
              className="animate-subtle-pulse inline-flex items-center gap-1 text-[11px] font-medium"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: color.hex }}
              />
              {isZh ? "正在输入" : "writing"}
            </span>
          )}

          {slot.isMine ? (
            <div className="flex items-center gap-1">
              {!isFrozen && (
                <button
                  type="button"
                  onClick={() => setPreviewMode((v) => !v)}
                  className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)]"
                >
                  {previewMode ? (isZh ? "编辑" : "Write") : (isZh ? "预览" : "Preview")}
                </button>
              )}
              {saveStatus === "error" ? (
                <button
                  type="button"
                  onClick={() => onRetrySave?.()}
                  className="rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 hover:bg-red-200 dark:bg-red-950 dark:text-red-300"
                >
                  {isZh ? "重试保存" : "Retry save"}
                </button>
              ) : (
                <span className="text-[11px] text-[var(--ink-muted)]">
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
              className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]"
            >
              <span>{formatRelativeTime(slot.updatedAt, undefined, locale)}</span>
              <Lock className="h-3 w-3 opacity-70" />
            </span>
          )}
        </div>
      </div>

      {/* Card Body */}
      <div
        className={`flex-1 px-3.5 ${compact ? "py-2.5" : "py-3.5"} ${
          slot.isMine ? "bg-[var(--bg-card)]" : "bg-[var(--bg-canvas)]/30"
        }`}
      >
        {slot.isMine ? (
          isFrozen || previewMode ? (
            <div className="min-h-[96px]">
              {currentText.trim() ? (
                <SimpleMarkdown content={currentText} />
              ) : (
                <p className="text-sm italic text-[var(--ink-muted)]">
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
              placeholder={isZh ? "在你的专属泳道中记录想法…支持 Markdown、链接和代码。" : "Write in your protected lane… Markdown, links, code, or votes all work."}
              aria-label={isZh ? "编辑我的泳道" : "Edit my lane"}
              rows={compact ? 3 : 5}
              className="w-full resize-y bg-transparent text-base leading-relaxed text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/65 sm:text-sm"
            />
          )
        ) : slot.isMasked ? (
          <div className="flex min-h-[84px] flex-col justify-center gap-2 py-1">
            {maskedLineCount > 0 ? (
              <div className="space-y-2 select-none" aria-hidden="true">
                {Array.from({ length: maskedLineCount }).map((_, idx) => (
                  <div
                    key={idx}
                    style={{
                      width: `${idx === maskedLineCount - 1 ? 58 : 78 + ((idx * 11) % 20)}%`,
                    }}
                    className="h-3 rounded-full bg-[var(--bg-subtle)] blur-[1.5px]"
                  />
                ))}
              </div>
            ) : (
              <p className="text-xs italic text-[var(--ink-muted)]">
                {isZh ? "等待填写…" : "Waiting for entry…"}
              </p>
            )}
            <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
              <EyeOff className="h-3 w-3" />
              <span>{isZh ? "已封存，等待主持人揭晓" : "Sealed in barrier until host reveals"}</span>
            </div>
          </div>
        ) : (
          <div
            onDoubleClick={triggerBarrierNotice}
            className="min-h-[56px]"
          >
            {currentText.trim() ? (
              <SimpleMarkdown content={currentText} />
            ) : (
              <p className="text-sm italic text-[var(--ink-muted)]">
                {isTypingRemote ? (isZh ? "正在输入…" : "Typing…") : (isZh ? "暂无内容" : "Empty lane")}
              </p>
            )}
            {barrierFlash && (
              <p className="mt-2 inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                <Shield className="h-3 w-3" />
                {isZh
                  ? `此泳道受保护，仅「${slot.displayName}」可编辑。`
                  : `Protected lane. Only ${slot.displayName} can edit this card.`}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Card Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)]/70 bg-[var(--bg-canvas)]/55 px-3.5 py-1.5 text-xs">
        <div className="flex items-center gap-1.5">
          {votingEnabled && (
            <button
              type="button"
              disabled={voteDisabled}
              aria-pressed={slot.votedByMe}
              onClick={() => onToggleVote?.(slot.id)}
              title={
                isFrozen
                  ? (isZh ? "空间冻结期间无法投票" : "Voting locked while frozen")
                  : slot.isHidden
                    ? (isZh ? "隐藏的泳道无法投票" : "Voting is unavailable on hidden lanes")
                    : slot.isMasked
                      ? (isZh ? "揭晓后即可投票" : "Reveal lanes before voting")
                      : slot.votedByMe
                        ? (isZh ? "撤回点赞" : "Remove your vote")
                        : voteLimitReached
                          ? (isZh ? "点赞票已用完，请先撤回一票" : "Vote limit reached. Remove another vote first")
                          : (isZh ? "为这条泳道点赞" : "Upvote this lane")
              }
              style={
                slot.votedByMe
                  ? {
                      borderColor: color.hex,
                      backgroundColor: `color-mix(in srgb, ${color.hex} 14%, var(--bg-card))`,
                      color: color.hex,
                    }
                  : undefined
              }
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
            <span className="hidden items-center gap-1 text-[11px] text-[var(--ink-muted)] sm:inline-flex">
              <Shield className="h-3 w-3" />
              {textCount > 0
                ? (isZh ? `${textCount} 个字符` : `${textCount} ${textCount === 1 ? "word" : "words"}`)
                : (isZh ? "仅你可编辑" : "Only you can edit")}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {slot.isMine && !isFrozen && currentText.length > 0 && (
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

          {!slot.isMasked && currentText.trim().length > 0 && (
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
                  <span className="hidden sm:inline">{isZh ? "复制" : "Copy"}</span>
                </>
              )}
            </button>
          )}

          {isHostViewer && !slot.isMine && onToggleHide && (
            <button
              type="button"
              onClick={() => onToggleHide(slot.id, !slot.isHidden)}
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
    </article>
  );
}
