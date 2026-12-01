"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Check,
  Clock,
  Crown,
  Infinity as InfinityIcon,
  KeyRound,
  Link2,
  Lock,
  LogIn,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";
import { FREE_MAX_TTL_HOURS, isPermanentExpiresAt } from "@/lib/plans";
import type { HostPatchInput } from "@/lib/store";
import type { PublicCacheView } from "@/lib/types";

function HostSwitch({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={onToggle}
      className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.97] ${
        checked
          ? "border-transparent bg-[var(--accent-ink)]"
          : "border-[var(--border-strong)] bg-[var(--bg-subtle)]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`ease-spring h-5 w-5 rounded-full shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
          checked ? "translate-x-5 bg-[var(--accent-contrast)]" : "translate-x-0 bg-[var(--bg-card)]"
        }`}
      />
    </button>
  );
}

export function HostDrawer({
  open,
  view,
  hasLocalHostToken = false,
  backupLinkCopied = false,
  claimingHost = false,
  onCopyBackupLink,
  onClaimHost,
  onPatch,
  onDelete,
  onClose,
}: {
  open: boolean;
  view: PublicCacheView;
  hasLocalHostToken?: boolean;
  backupLinkCopied?: boolean;
  claimingHost?: boolean;
  onCopyBackupLink?: () => void;
  onClaimHost?: () => Promise<void>;
  onPatch: (patch: HostPatchInput) => Promise<boolean>;
  onDelete?: () => Promise<boolean>;
  onClose: () => void;
}) {
  const { isZh } = useLocale();
  const { user, isPro, openSignInModal, openUpgradeModal } = useAuth();
  const [promptDraft, setPromptDraft] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState(false);
  const [pinPending, setPinPending] = useState(false);
  const [ttlPending, setTtlPending] = useState<number | "permanent" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const promptInput = promptDraft ?? view.prompt;
  const pollsLabel = isZh ? "允许投票" : "Allow polls";
  const lockLabel = isZh ? "锁定快闪群" : "Lock flock";
  const isFlockPro = isPro || Boolean(view.ownerIsPro);
  const isPermanent = isPermanentExpiresAt(view.expiresAt);

  const wouldExceedFreeCap = (extendHours: number): boolean => {
    if (isFlockPro) return false;
    const nowMs = Date.now();
    const createdAtMs = Date.parse(view.createdAt);
    const currentExpiryMs = Date.parse(view.expiresAt);
    const maxFreeMs =
      (Number.isFinite(createdAtMs) ? createdAtMs : nowMs) + FREE_MAX_TTL_HOURS * 3_600_000;
    const baseMs = Number.isFinite(currentExpiryMs) ? Math.max(nowMs, currentExpiryMs) : nowMs;
    return baseMs + extendHours * 3_600_000 > maxFreeMs + 5_000;
  };

  useEffect(() => {
    if (!open) {
      setPromptDraft(null);
      setPinInput("");
      setPinError(false);
      setConfirmDelete(false);
      setDeletePending(false);
      return;
    }

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  const handleSavePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await onPatch({ prompt: promptInput })) {
      setPromptDraft((draft) => draft === promptInput ? null : draft);
    }
  };

  const updatePin = async (pin: string | null) => {
    setPinError(false);
    setPinPending(true);
    try {
      if (await onPatch({ pin })) {
        setPinInput((input) => input.trim() === pin ? "" : input);
      }
    } finally {
      setPinPending(false);
    }
  };

  const handleSetPin = (e: React.FormEvent) => {
    e.preventDefault();
    const pin = pinInput.trim();
    if (pin.length < 4) {
      setPinError(true);
      return;
    }
    void updatePin(pin);
  };

  const extendFreeze = async (extendHours: number) => {
    setTtlPending(extendHours);
    try {
      await onPatch(isPermanent ? { ttlHours: extendHours } : { extendHours });
    } finally {
      setTtlPending(null);
    }
  };

  const makePermanent = async () => {
    setTtlPending("permanent");
    try {
      await onPatch({ permanent: true });
    } finally {
      setTtlPending(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDelete || deletePending) return;
    setDeletePending(true);
    const ok = await onDelete();
    if (!ok) {
      setDeletePending(false);
    }
  };

  return (
    <div
      data-room-overlay
      inert={!open}
      aria-hidden={!open}
      className={`fixed inset-0 z-50 flex items-end justify-end overflow-hidden transition-[visibility] duration-0 motion-reduce:delay-0 sm:items-stretch ${
        open ? "visible" : "pointer-events-none invisible delay-300"
      }`}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isZh ? "主持人设置" : "Host controls"}
        tabIndex={-1}
        className={`ease-spring safe-pb relative flex max-h-[90dvh] w-full flex-col overflow-y-auto overscroll-contain rounded-t-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 shadow-2xl outline-none transition-transform duration-300 motion-reduce:transition-none sm:max-h-dvh sm:max-w-sm sm:rounded-none ${
          open ? "translate-y-0 sm:translate-x-0" : "translate-y-full sm:translate-x-full sm:translate-y-0"
        }`}
      >
        <div aria-hidden="true" className="mx-auto mb-4 -mt-2 h-1 w-9 shrink-0 rounded-full bg-[var(--border-strong)] sm:hidden" />

        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Crown className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <h2 className="text-sm font-semibold tracking-tight">{isZh ? "主持人设置" : "Host Controls"}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isZh ? "关闭主持人设置" : "Close host controls"}
            className="rounded-lg p-2 transition active:scale-[0.97] text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] sm:p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 text-sm">
          {/* Host Access Protection / Claim */}
          {!view.hasOwner && !user ? (
            <div className="rounded-xl border border-amber-300/80 bg-amber-50/75 p-3.5 dark:border-amber-800/70 dark:bg-amber-950/35">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-amber-950 dark:text-amber-100">
                    {isZh ? "主持人权限仅保存在当前浏览器" : "Host access is only saved in this browser"}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-900/85 dark:text-amber-200/85">
                    {isZh
                      ? "清除浏览器数据、使用无痕模式或更换设备会永久失去主持人权限。登录账号可自动永久绑定，或先复制备份链接。"
                      : "Clearing browser data, using private mode, or switching devices will permanently lock you out of host controls. Save it now:"}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openSignInModal(null);
                  }}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-[0.98]"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>{isZh ? "登录以永久保留主持人权限" : "Sign in to keep host access"}</span>
                </button>
                {hasLocalHostToken && onCopyBackupLink && (
                  <button
                    type="button"
                    onClick={onCopyBackupLink}
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300/90 bg-[var(--bg-card)] px-3 text-xs font-medium text-amber-950 transition hover:bg-amber-100/70 active:scale-[0.98] dark:border-amber-800/80 dark:text-amber-100 dark:hover:bg-amber-950/60"
                  >
                    {backupLinkCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>{isZh ? "已复制主持人备份链接" : "Backup host link copied"}</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" />
                        <span>{isZh ? "复制私密主持人备份链接" : "Copy secret host backup link"}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
              {hasLocalHostToken && onCopyBackupLink && (
                <p className="mt-2 text-[10px] leading-snug text-amber-900/75 dark:text-amber-200/70">
                  {isZh
                    ? "请妥善保管该链接，任何打开此链接的人都会获得本群主持人权限。"
                    : "Keep this link private — anyone who opens it receives host controls."}
                </p>
              )}
            </div>
          ) : !view.hasOwner && user && hasLocalHostToken && onClaimHost ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="text-xs font-semibold text-[var(--ink-primary)]">
                    {isZh ? "将此快闪群绑定到你的账号" : "Link host access to your account"}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                    {isZh
                      ? "绑定后即可在任意设备上管理此快闪群，无需担心浏览器数据被清除。"
                      : "Keep host controls synced across devices even if you clear browser data."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={claimingHost}
                onClick={() => void onClaimHost()}
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-50"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>
                  {claimingHost
                    ? isZh
                      ? "正在绑定…"
                      : "Saving…"
                    : isZh
                      ? "绑定到当前账号"
                      : "Save to my account"}
                </span>
              </button>
            </div>
          ) : view.hasOwner ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isZh
                  ? "主持人权限已绑定到账号，可跨设备管理。"
                  : "Host access is saved to an account across devices."}
              </span>
            </div>
          ) : null}

          {/* Topic / Prompt */}
          <form onSubmit={handleSavePrompt} className="space-y-2">
            <label htmlFor="host-room-prompt" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              {isZh ? "快闪群话题" : "Flock Topic"}
            </label>
            <textarea
              id="host-room-prompt"
              rows={2}
              maxLength={280}
              value={promptInput}
              onChange={(e) => setPromptDraft(e.target.value)}
              placeholder={isZh ? "设置显示在顶部的问题或说明…" : "Set a question or instructions shown at the top…"}
              className="w-full resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--ink-primary)] sm:text-xs"
            />
            <button
              type="submit"
              disabled={promptInput.trim() === view.prompt}
              className="h-8 rounded-lg transition active:scale-[0.97] bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] disabled:opacity-40"
            >
              {isZh ? "保存话题" : "Save topic"}
            </button>
          </form>

          {/* Allow Polls (independent of Likes) */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <BarChart3 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  {pollsLabel}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {isZh
                    ? "点赞不受影响；关闭后暂停发起新投票及投票表态。"
                    : "Likes stay on independently. Turning this off pauses new polls and poll votes."}
                </p>
              </div>
              <HostSwitch
                label={pollsLabel}
                checked={view.votingEnabled}
                onToggle={() => onPatch({ votingEnabled: !view.votingEnabled })}
              />
            </div>
          </div>

          {/* PIN */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <KeyRound className="h-3.5 w-3.5" />
                {isZh ? "访问口令" : "PIN Protection"}
              </span>
              {view.hasPin && (
                <button
                  type="button"
                  disabled={pinPending}
                  onClick={() => updatePin(null)}
                  className="text-[11px] font-medium text-red-600 hover:underline dark:text-red-400"
                >
                  {isZh ? "移除口令" : "Remove PIN"}
                </button>
              )}
            </div>
            <form onSubmit={handleSetPin} className="flex gap-1.5">
              <input
                type="password"
                autoComplete="new-password"
                aria-label={view.hasPin
                  ? (isZh ? "更改口令" : "Change PIN")
                  : (isZh ? "设置口令" : "Set PIN")}
                maxLength={16}
                placeholder={view.hasPin
                  ? (isZh ? "更改口令…" : "Change PIN…")
                  : (isZh ? "设置至少 4 个字符的口令" : "Set 4+ char PIN")}
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  setPinError(false);
                }}
                className="min-w-0 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1.5 text-base outline-none focus:border-[var(--ink-primary)] sm:text-xs"
              />
              <button
                type="submit"
                disabled={pinPending || !pinInput.trim()}
                className="rounded-lg bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] disabled:opacity-40"
              >
                {pinPending ? (isZh ? "保存中…" : "Saving…") : (isZh ? "保存" : "Save")}
              </button>
            </form>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {isZh ? "已加入的成员可继续访问，新访客需要输入口令。" : "Existing members keep access; new visitors need the PIN."}
            </p>
            {pinError && (
              <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">
                {isZh ? "口令至少需要 4 个字符。" : "PIN must be at least 4 characters."}
              </p>
            )}
          </div>

          {/* Lifespan (additive extend or permanent) */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-2.5">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                {isPermanent ? (
                  <InfinityIcon className="h-3.5 w-3.5" />
                ) : (
                  <Clock className="h-3.5 w-3.5" />
                )}
                {isPermanent
                  ? isZh
                    ? "有效期（永久开放）"
                    : "Flock lifespan (Permanent)"
                  : isZh
                    ? "延长锁定时间"
                    : "Extend before lock"}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {isPermanent
                  ? isZh
                    ? "此快闪群不会自动锁定；你随时可以手动锁定，或切换回倒计时锁定。"
                    : "This flock never auto-locks. Lock it manually anytime, or pick a timer below to switch back."
                  : isZh
                    ? "在当前锁定时间基础上顺延；到期后快闪群会自动转为只读档案。"
                    : "Adds time to the current lock deadline. Expired flocks stay readable as a locked archive."}
              </p>
            </div>

            {isPermanent && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)]">
                <span className="inline-flex items-center gap-1.5">
                  <InfinityIcon className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{isZh ? "永久开放 · 不自动锁定" : "Permanent · Never auto-locks"}</span>
                </span>
                <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-secondary)]">
                  Pro
                </span>
              </div>
            )}

            {isPermanent && (
              <p className="text-[10px] font-medium text-[var(--ink-muted)]">
                {isZh ? "或切换为倒计时锁定：" : "Or switch to an auto-lock timer:"}
              </p>
            )}

            <div className="grid grid-cols-4 gap-1.5">
              {[
                {
                  hours: 0.25,
                  extendLabel: isZh ? "+15分" : "+15m",
                  setLabel: isZh ? "15分" : "15m",
                },
                {
                  hours: 1,
                  extendLabel: isZh ? "+1小时" : "+1h",
                  setLabel: isZh ? "1小时" : "1h",
                },
                {
                  hours: 24,
                  extendLabel: isZh ? "+24小时" : "+24h",
                  setLabel: isZh ? "24小时" : "24h",
                },
                {
                  hours: 168,
                  extendLabel: isZh ? "+7天" : "+7d",
                  setLabel: isZh ? "7天" : "7d",
                },
              ].map((opt) => {
                const requiresPro = isPermanent
                  ? opt.hours > FREE_MAX_TTL_HOURS && !isFlockPro
                  : wouldExceedFreeCap(opt.hours);
                const label = isPermanent ? opt.setLabel : opt.extendLabel;
                return (
                  <button
                    key={opt.hours}
                    type="button"
                    disabled={ttlPending !== null}
                    onClick={() => {
                      if (requiresPro) {
                        onClose();
                        openUpgradeModal("lifespan");
                        return;
                      }
                      void extendFreeze(opt.hours);
                    }}
                    className="flex min-w-0 flex-col items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] py-1.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                  >
                    <span>
                      {ttlPending === opt.hours
                        ? isZh
                          ? "保存中…"
                          : "Saving…"
                        : label}
                    </span>
                    {requiresPro && (
                      <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                        Pro
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {!isPermanent && (
              <button
                type="button"
                disabled={ttlPending !== null}
                onClick={() => {
                  if (!isFlockPro) {
                    onClose();
                    openUpgradeModal("lifespan");
                    return;
                  }
                  void makePermanent();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5">
                  <InfinityIcon className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
                  <span>
                    {ttlPending === "permanent"
                      ? isZh
                        ? "设置中…"
                        : "Saving…"
                      : isZh
                        ? "设为永久开放（不自动锁定）"
                        : "Make permanent (never auto-locks)"}
                  </span>
                </span>
                {!isFlockPro && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    Pro
                  </span>
                )}
              </button>
            )}

            {!isFlockPro && (
              <p className="text-[10px] text-[var(--ink-muted)]">
                {isZh
                  ? `免费快闪群总时长上限为 ${FREE_MAX_TTL_HOURS} 小时；升级 Pro 可续期至 30 天或设为永久开放。`
                  : `Free flocks can stay open up to ${FREE_MAX_TTL_HOURS}h total. Pro unlocks multi-day extensions or permanent flocks.`}
              </p>
            )}
          </div>

          {/* Lock */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                {view.isFrozen ? (
                  <Lock className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
                ) : (
                  <Unlock className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
                )}
                {lockLabel}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                {isZh ? "锁定后全群只读，随时可解锁。" : "Lock the flock read-only. You can unlock anytime."}
              </p>
            </div>
            <HostSwitch
              label={lockLabel}
              checked={view.isFrozen}
              onToggle={() => onPatch({ isFrozen: !view.isFrozen })}
            />
          </div>

          {/* Delete flock */}
          {onDelete && (
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-3.5 dark:border-rose-900/50 dark:bg-rose-950/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                <Trash2 className="h-3.5 w-3.5" />
                {isZh ? "删除快闪群" : "Delete flock"}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {isZh
                  ? "永久删除这个快闪群及其所有帖子与投票记录，操作不可撤销。"
                  : "Permanently remove this flock, its posts, and its votes. This cannot be undone."}
              </p>

              {confirmDelete ? (
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deletePending}
                    onClick={() => void handleConfirmDelete()}
                    className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white transition hover:bg-rose-700 active:scale-[0.98] disabled:opacity-50"
                  >
                    {deletePending
                      ? (isZh ? "正在删除…" : "Deleting…")
                      : (isZh ? "确认永久删除" : "Delete permanently")}
                  </button>
                  <button
                    type="button"
                    disabled={deletePending}
                    onClick={() => setConfirmDelete(false)}
                    className="inline-flex h-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    {isZh ? "取消" : "Cancel"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-300/80 bg-[var(--bg-card)] px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 active:scale-[0.98] dark:border-rose-800/80 dark:text-rose-300 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {isZh ? "删除此快闪群" : "Delete this flock"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
