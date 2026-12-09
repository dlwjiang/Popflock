"use client";

import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUp,
  AtSign,
  AudioLines,
  BarChart3,
  Bell,
  Check,
  ChevronRight,
  Clock,
  Copy,
  CornerDownRight,
  Crown,
  Feather,
  GitBranch,
  Home,
  ImagePlus,
  KeyRound,
  Link2,
  Lock,
  Moon,
  PenLine,
  Plus,
  Search,
  Share2,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AuthControls } from "./AuthControls";
import { AuthorCard } from "./AuthorCard";
import { AvatarBadge } from "./AvatarBadge";
import { AvatarPickerModal } from "./AvatarPickerModal";
import { BrandMark } from "./BrandMark";
import { CharLimitIndicator } from "./CharLimitIndicator";
import { EmojiPickerButton } from "./EmojiPickerButton";
import { FlockLoader } from "./FlockLoader";
import { FlockModeView } from "./FlockModeView";
import { FreezeCountdownBar } from "./FreezeCountdownBar";
import { MentionText } from "./MentionText";
import { PinGate } from "./PinGate";
import { PostLinksPreview } from "./PostLinksPreview";
import { ImageLightbox, type LightboxState } from "./PostMediaGallery";
import { ScreenshotTray } from "./ScreenshotTray";
import { SidebarQrCard, type PortalJoinEvent } from "./SidebarQrCard";

interface PortalFlight extends PortalJoinEvent {
  startX: number;
  startY: number;
  dx: number;
  dy: number;
}
import {
  classifySyncHttpStatus,
  createInitialRoomSyncState,
  fetchWithTimeout,
  parseRetryAfterMs,
  pruneOptimisticMaps,
  reduceRoomSync,
  shouldBufferIncomingSnapshot,
  type RoomConnectionHealth,
  type RoomSyncEvent,
  type RoomSyncState,
} from "@/lib/room-sync";
import { useAuth } from "@/lib/auth-context";
import { getAvatarForAuthor } from "@/lib/avatars";
import {
  clearCacheCredentialField,
  clearCacheCredentials,
  clearCachePin,
  getActiveTheme,
  getBrowserNotifyEnabled,
  getJoinSoundEnabled,
  loadCacheCredentials,
  loadPreferredAvatar,
  loadPreferredName,
  loadRoomLastReadAt,
  saveCacheCredentials,
  savePreferredAvatar,
  savePreferredName,
  saveRoomLastReadAt,
  setActiveTheme,
  setBrowserNotifyEnabled,
  setJoinSoundEnabled,
  toggleActiveTheme,
} from "@/lib/client-storage";
import {
  installJoinSoundUnlockListeners,
  playJoinSound,
  playPersonalPingSound,
  unlockJoinSoundAudio,
} from "@/lib/join-sound";
import { getAuthorColor, getSlugAccentColor } from "@/lib/colors";
import { findShortcodeTrigger, saveRecentEmoji } from "@/lib/emojis";
import { formatRelativeTime, formatTimeRemaining } from "@/lib/formatters";
import { LocaleToggle, useLocale } from "@/lib/i18n";
import {
  compressScreenshot,
  extractImageFilesFromDataTransfer,
  type PendingScreenshot,
} from "@/lib/image-compress";
import { extractPostLinks, hasPostLinks } from "@/lib/links";
import {
  buildRoomMentions,
  findMentionTrigger,
  type MentionCandidate,
} from "@/lib/mentions";
import {
  buildBadgedFaviconDataUrl,
  collectMissedPersonalNotifications,
  collectPersonalNotifications,
  countNewRoomPosts,
  formatRoomDocumentTitle,
  mergePersonalNotifications,
  type PersonalNotification,
} from "@/lib/notifications";
import {
  applyTypingBroadcast,
  formatTypingSummary,
  isTypingBroadcastPayload,
  pruneExpiredTypingPeers,
  TYPING_BROADCAST_THROTTLE_MS,
  TYPING_IDLE_STOP_MS,
  type TypingBroadcastPayload,
  type TypingPeer,
} from "@/lib/typing";
import {
  isPermanentExpiresAt,
  MIN_TTL_HOURS,
  PERMANENT_EXPIRES_AT,
} from "@/lib/plans";
import { formatSlugShort, isTwelveWordSlug } from "@/lib/words";
import {
  decodePollOption,
  encodePollOption,
  isPollOptionContent,
  MAX_POLL_OPTION_LEN,
  MAX_POLL_OPTIONS,
  MIN_POLL_OPTIONS,
  partitionThreadChildren,
  sanitizePollOptions,
} from "@/lib/polls";
import { getRecapKey, packAiRecaps, unpackAiRecaps } from "@/lib/recaps";
import {
  buildFocusedThread,
  buildReplyBranches,
  buildThreadPath,
  countDescendantReplies,
  parseThreadIdFromLocation,
  type ReplyBranch,
} from "@/lib/threads";
import type { HostPatchInput } from "@/lib/store";
import {
  MAX_ATTACHMENTS_PER_POST,
  MAX_POST_LENGTH,
  MAX_SLOT_VOTERS,
  type AiOrganizeMode,
  type FlockLinkPreview,
  type PinnedAiSummary,
  type PublicCacheView,
  type PublicSlotView,
  type PublicVoter,
  type SlotAttachment,
} from "@/lib/types";

const AiOrganizePanel = dynamic(
  () => import("./AiOrganizePanel").then((m) => m.AiOrganizePanel),
  { ssr: false }
);
const HostDrawer = dynamic(
  () => import("./HostDrawer").then((m) => m.HostDrawer),
  { ssr: false }
);
const NotificationsPopover = dynamic(
  () => import("./NotificationsPopover").then((m) => m.NotificationsPopover),
  { ssr: false }
);
const RoomMenuModal = dynamic(
  () => import("./RoomMenuModal").then((m) => m.RoomMenuModal),
  { ssr: false }
);
const ShareModal = dynamic(
  () => import("./ShareModal").then((m) => m.ShareModal),
  { ssr: false }
);

function scrollToTopSmooth() {
  if (typeof window === "undefined") return;
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: prefersReduced ? "auto" : "smooth" });
}

type SortMode = "mine" | "recent" | "votes" | "media" | "links" | "recaps";
type RoomOverlay = "share" | "share-qr" | "host" | "compose" | "menu";
type RoomUpdate = (view: PublicCacheView) => PublicCacheView;
type Message = [en: string, zh: string];

const ZH_API_ERRORS: Record<string, string> = {
  NOT_FOUND: "找不到此快闪群，可能尚未创建或已被删除。",
  PIN_REQUIRED: "请输入正确的访问口令。",
  INVALID_PIN: "访问口令必须为 4 至 16 个字符。",
  CACHE_FROZEN: "此快闪群已锁定，当前为只读模式。",
  JOIN_REQUIRED: "请先加入快闪群再试。",
  HOST_REQUIRED: "只有主持人可以更改快闪群设置。",
  VOTING_DISABLED: "主持人已暂停投票。",
  POLLS_DISABLED: "主持人已暂停发起新投票。",
  SLOT_NOT_FOUND: "找不到此帖子。",
  POST_NOT_FOUND: "找不到此帖子。",
  MEDIA_TOO_LARGE: "截图过大（单张上限 3 MB）。",
  UNSUPPORTED_MEDIA_TYPE: "仅支持 PNG、JPEG、WebP 或 GIF 图片。",
  MEDIA_RATE_LIMITED: "上传截图太频繁，请稍后再试。",
  SCHEMA_MIGRATION_REQUIRED: "请先在 Supabase 运行最新的 schema.sql 以启用截图附件。",
  PARENT_NOT_FOUND: "找不到要回复的帖子。",
  FORBIDDEN_POST: "只能编辑自己的帖子。",
  EMPTY_POST: "请先输入帖子内容。",
  POST_TOO_LONG: "帖子最多 500 字，请精简后再发布。",
  INVALID_AUTHOR_TOKEN: "此快闪群的作者令牌无效。",
  INVALID_AVATAR: "无效的头像选择。",
  AI_UNAVAILABLE: "请先添加帖子，再生成 AI 摘要。",
  AI_RATE_LIMITED: "AI 摘要请求过于频繁，请稍后重试。",
  AI_TIMEOUT: "AI 摘要超时，请稍后重试。",
  AI_UPSTREAM_ERROR: "AI 服务暂时不可用，请稍后重试。",
  AI_EMPTY_RESPONSE: "AI 未返回摘要结果，请重试。",
  AI_LIMIT_REACHED: "此快闪群已用完 10 次免费 AI 摘要。升级 Popflock Pro 即可不限次数使用。",
  PRO_REQUIRED: "超过 24 小时的快闪群或续期需要升级 Popflock Pro。",
  ALREADY_CLAIMED: "此快闪群的主持人权限已绑定到其他账号。",
  AUTH_REQUIRED: "请先登录账号再继续。",
};

function apiMessage(data: { error?: string; code?: string }, fallback: Message): Message {
  return [data.error || fallback[0], (data.code && ZH_API_ERRORS[data.code]) || fallback[1]];
}

function applyHostPatch(view: PublicCacheView, patch: HostPatchInput): PublicCacheView {
  let packedRecaps = patch.pinnedAiSummary === undefined
    ? packAiRecaps(view.aiRecaps ?? unpackAiRecaps(view.pinnedAiSummary))
    : patch.pinnedAiSummary;
  let hiddenCount = view.hiddenCount;
  let slots = view.slots;

  if (patch.hideSlotId || patch.unhideSlotId) {
    slots = slots.map((slot) => {
      const isHidden = slot.id === patch.unhideSlotId || slot.id === patch.hideSlotId
        ? slot.id !== patch.unhideSlotId
        : slot.isHidden;
      if (slot.id === patch.hideSlotId) packedRecaps = null;
      if (isHidden === slot.isHidden) return slot;
      hiddenCount += isHidden ? 1 : -1;
      return { ...slot, isHidden };
    });
  }
  const aiRecaps = unpackAiRecaps(packedRecaps);
  const pinnedAiSummary = aiRecaps[0] ?? null;

  const nowMs = Date.now();
  const currentExpiryMs = Date.parse(view.expiresAt);
  const wasExpired = Number.isFinite(currentExpiryMs) && currentExpiryMs <= nowMs;
  let expiresAt = view.expiresAt;
  let isFrozen = patch.isFrozen ?? view.isFrozen;

  const clampOptHours = (hours: number) =>
    Math.max(MIN_TTL_HOURS, Math.min(720, Math.round(hours * 4) / 4));

  if (patch.permanent === true) {
    expiresAt = PERMANENT_EXPIRES_AT;
    if (wasExpired && patch.isFrozen === undefined) isFrozen = false;
  } else if (patch.extendHours !== undefined && Number.isFinite(patch.extendHours)) {
    const currentIsPermanent = isPermanentExpiresAt(view.expiresAt);
    const baseMs =
      !currentIsPermanent && Number.isFinite(currentExpiryMs)
        ? Math.max(nowMs, currentExpiryMs)
        : nowMs;
    expiresAt = new Date(baseMs + clampOptHours(patch.extendHours) * 3_600_000).toISOString();
    if (wasExpired && patch.isFrozen === undefined) isFrozen = false;
  } else if (patch.ttlHours !== undefined && Number.isFinite(patch.ttlHours)) {
    expiresAt = new Date(nowMs + clampOptHours(patch.ttlHours) * 3_600_000).toISOString();
    if (wasExpired && patch.isFrozen === undefined) isFrozen = false;
  } else if (patch.isFrozen === false && wasExpired) {
    expiresAt = new Date(nowMs + 24 * 3_600_000).toISOString();
  }

  return {
    ...view,
    isBlind: false,
    pinnedAiSummary,
    aiRecaps,
    isFrozen,
    expiresAt,
    votingEnabled: patch.votingEnabled ?? view.votingEnabled,
    maxVotesPerAuthor: 0,
    prompt: patch.prompt?.trim() ?? view.prompt,
    slots,
    hiddenCount,
  };
}

type ReplyTarget = { postId: string; rootId: string; displayName: string };
type ReplyDraft = ReplyTarget & {
  content: string;
  screenshots: PendingScreenshot[];
};
type PostWriteResponse = {
  authorToken?: string;
  postId?: string;
  view: PublicCacheView;
};

interface Thread {
  root: PublicSlotView;
  pollOptions: PublicSlotView[];
  replies: PublicSlotView[];
  branches: ReplyBranch[];
  latestActivity: number;
  topVotes: number;
  isMine: boolean;
}

const LOCAL_POST_PREFIX = "pending:";

function groupThreads(posts: PublicSlotView[], byId: Map<string, PublicSlotView>) {
  const rootById = new Map<string, string>();
  const rawChildren = new Map<string, PublicSlotView[]>();
  const roots = new Map<string, PublicSlotView>();
  const byCreation = [...posts].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  for (const start of byCreation) {
    if (isPollOptionContent(start.content)) {
      const parent = start.parentId ? byId.get(start.parentId) : undefined;
      if (!parent || parent.isHidden) continue;
    }
    const path = new Set<string>();
    let post = start;
    while (!rootById.has(post.id)) {
      path.add(post.id);
      const parent = post.parentId ? byId.get(post.parentId) : undefined;
      if (post.isHidden || !parent || parent.isHidden || path.has(parent.id)) break;
      post = parent;
    }
    const rootId = rootById.get(post.id) ?? post.id;
    for (const id of path) rootById.set(id, rootId);

    const root = byId.get(rootId)!;
    roots.set(rootId, root);
    const list = rawChildren.get(rootId) ?? [];
    if (start.id !== rootId) list.push(start);
    rawChildren.set(rootId, list);
  }

  const threads: Thread[] = [];
  for (const [rootId, root] of roots) {
    const { pollOptions, replies } = partitionThreadChildren(
      rootId,
      rawChildren.get(rootId) ?? [],
      root.authorId
    );
    const allEntries = [root, ...replies];
    const pollVotes = pollOptions.reduce((sum, opt) => sum + opt.voteCount, 0);
    let latestActivity = Date.parse(root.editedAt ?? root.createdAt);
    let topVotes = Math.max(root.voteCount, pollVotes);
    let isMine = root.isMine;

    for (const item of allEntries) {
      latestActivity = Math.max(latestActivity, Date.parse(item.editedAt ?? item.createdAt));
      topVotes = Math.max(topVotes, item.voteCount);
      isMine ||= item.isMine;
    }

    threads.push({
      root,
      pollOptions,
      replies,
      branches: buildReplyBranches(rootId, replies),
      latestActivity,
      topVotes,
      isMine,
    });
  }

  return { threads, rootById };
}

function PostComposer({
  value,
  onChange,
  onSubmit,
  onCancel,
  pending,
  textareaRef,
  placeholder,
  replyMode,
  modalMode = false,
  autoFocus,
  pollOpen = false,
  pollChoices = [],
  onTogglePoll,
  onChangePollChoice,
  onAddPollChoice,
  onRemovePollChoice,
  screenshots = [],
  onAddFiles,
  onRemoveScreenshot,
  leftAccessory,
  mentionCandidates = [],
  priorityMentionAuthorIds,
  onTypingActivity,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  pending: boolean;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  placeholder?: string;
  replyMode?: boolean;
  modalMode?: boolean;
  autoFocus?: boolean;
  pollOpen?: boolean;
  pollChoices?: string[];
  onTogglePoll?: () => void;
  onChangePollChoice?: (index: number, next: string) => void;
  onAddPollChoice?: () => void;
  onRemovePollChoice?: (index: number) => void;
  screenshots?: PendingScreenshot[];
  onAddFiles?: (files: File[]) => void;
  onRemoveScreenshot?: (localId: string) => void;
  leftAccessory?: React.ReactNode;
  mentionCandidates?: readonly MentionCandidate[];
  priorityMentionAuthorIds?: ReadonlySet<string>;
  onTypingActivity?: (active: boolean) => void;
}) {
  const { isZh } = useLocale();
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = textareaRef ?? ownRef;
  const onTypingActivityRef = useRef(onTypingActivity);
  onTypingActivityRef.current = onTypingActivity;
  const [caretPos, setCaretPos] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [dismissedShortcodeKey, setDismissedShortcodeKey] = useState<string | null>(null);
  const [selectedShortcodeIdx, setSelectedShortcodeIdx] = useState(0);
  const [dismissedMentionKey, setDismissedMentionKey] = useState<string | null>(null);
  const [selectedMentionIdx, setSelectedMentionIdx] = useState(0);
  const isReply = replyMode ?? Boolean(onCancel);
  const shouldAutoFocus = autoFocus ?? Boolean(onCancel);
  const label =
    placeholder ??
    (isReply
      ? (isZh ? "写下你的回复…" : "Post your reply…")
      : (isZh ? "分享此刻的想法…" : "What's happening?"));

  const normalizedLength = value.replace(/\r\n/g, "\n").length;
  const isOverLimit = normalizedLength > MAX_POST_LENGTH;
  const validPollCount = pollOpen ? sanitizePollOptions(pollChoices).length : 0;
  const hasContentOrMedia = Boolean(value.trim()) || screenshots.length > 0;
  const canSubmit =
    !pending &&
    !isOverLimit &&
    hasContentOrMedia &&
    (!pollOpen || (Boolean(value.trim()) && validPollCount >= MIN_POLL_OPTIONS));

  const rawMentionTrigger = useMemo(
    () =>
      findMentionTrigger(value, caretPos, mentionCandidates, {
        limit: 6,
        priorityAuthorIds: priorityMentionAuthorIds,
      }),
    [value, caretPos, mentionCandidates, priorityMentionAuthorIds]
  );
  const mentionKey = rawMentionTrigger
    ? `${rawMentionTrigger.start}:${rawMentionTrigger.query}`
    : null;
  const mentionTrigger =
    rawMentionTrigger && mentionKey !== dismissedMentionKey ? rawMentionTrigger : null;
  const safeMentionIdx = mentionTrigger
    ? Math.min(selectedMentionIdx, mentionTrigger.matches.length - 1)
    : 0;

  const rawTrigger = useMemo(
    () => (mentionTrigger ? null : findShortcodeTrigger(value, caretPos, 6)),
    [mentionTrigger, value, caretPos]
  );
  const shortcodeKey = rawTrigger ? `${rawTrigger.start}:${rawTrigger.query}` : null;
  const shortcodeTrigger =
    rawTrigger && shortcodeKey !== dismissedShortcodeKey ? rawTrigger : null;
  const safeShortcodeIdx = shortcodeTrigger
    ? Math.min(selectedShortcodeIdx, shortcodeTrigger.matches.length - 1)
    : 0;

  const insertTextAtCursor = (
    inserted: string,
    replaceRange?: { start: number; end: number }
  ) => {
    const input = inputRef.current;
    const start = replaceRange?.start ?? input?.selectionStart ?? value.length;
    const end = replaceRange?.end ?? input?.selectionEnd ?? value.length;
    const nextValue = `${value.slice(0, start)}${inserted}${value.slice(end)}`;
    const nextCaret = start + inserted.length;
    onChange(nextValue);
    onTypingActivityRef.current?.(nextValue.trim().length > 0);
    setCaretPos(nextCaret);
    setDismissedShortcodeKey(null);
    setSelectedShortcodeIdx(0);
    setDismissedMentionKey(null);
    setSelectedMentionIdx(0);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const insertEmojiAtCursor = (emoji: string, replaceRange?: { start: number; end: number }) => {
    insertTextAtCursor(emoji, replaceRange);
  };

  const insertMentionAtCursor = (
    displayName: string,
    replaceRange?: { start: number; end: number }
  ) => {
    const afterChar = replaceRange ? value.slice(replaceRange.end, replaceRange.end + 1) : "";
    const trailingSpace = afterChar && /\s/.test(afterChar) ? "" : " ";
    insertTextAtCursor(`@${displayName}${trailingSpace}`, replaceRange);
  };

  useEffect(() => {
    return () => {
      onTypingActivityRef.current?.(false);
    };
  }, []);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [value, inputRef]);

  useEffect(() => {
    const onResize = () => {
      const input = inputRef.current;
      if (!input) return;
      input.style.height = "auto";
      input.style.height = `${input.scrollHeight}px`;
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [inputRef]);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) {
          onTypingActivityRef.current?.(false);
          onSubmit();
        }
      }}
      onDragOver={(event) => {
        if (!onAddFiles || pending) return;
        if (Array.from(event.dataTransfer.types).includes("Files")) {
          event.preventDefault();
          setDragActive(true);
        }
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(event) => {
        setDragActive(false);
        if (!onAddFiles || pending) return;
        const files = extractImageFilesFromDataTransfer(event.dataTransfer);
        if (files.length > 0) {
          event.preventDefault();
          onAddFiles(files);
        }
      }}
      className={
        dragActive
          ? "rounded-xl ring-2 ring-[var(--ink-primary)]/30 ring-offset-4 ring-offset-[var(--bg-card)]"
          : undefined
      }
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (mentionTrigger) {
          if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            event.preventDefault();
            setSelectedMentionIdx((i) => (i + 1) % mentionTrigger.matches.length);
            return;
          }
          if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
            event.preventDefault();
            setSelectedMentionIdx(
              (i) => (i - 1 + mentionTrigger.matches.length) % mentionTrigger.matches.length
            );
            return;
          }
          if (event.key === "Tab" || (event.key === "Enter" && !event.metaKey && !event.ctrlKey)) {
            event.preventDefault();
            const picked = mentionTrigger.matches[safeMentionIdx];
            if (picked) {
              insertMentionAtCursor(picked.displayName, {
                start: mentionTrigger.start,
                end: mentionTrigger.end,
              });
            }
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            setDismissedMentionKey(mentionKey);
            return;
          }
        }
        if (shortcodeTrigger) {
          if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            event.preventDefault();
            setSelectedShortcodeIdx((i) => (i + 1) % shortcodeTrigger.matches.length);
            return;
          }
          if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
            event.preventDefault();
            setSelectedShortcodeIdx(
              (i) => (i - 1 + shortcodeTrigger.matches.length) % shortcodeTrigger.matches.length
            );
            return;
          }
          if (event.key === "Tab" || (event.key === "Enter" && !event.metaKey && !event.ctrlKey)) {
            event.preventDefault();
            const picked = shortcodeTrigger.matches[safeShortcodeIdx];
            if (picked) {
              saveRecentEmoji(picked.emoji);
              insertEmojiAtCursor(picked.emoji, {
                start: shortcodeTrigger.start,
                end: shortcodeTrigger.end,
              });
            }
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            setDismissedShortcodeKey(shortcodeKey);
            return;
          }
        }
        if (onCancel && event.key === "Escape") {
          event.preventDefault();
          onTypingActivityRef.current?.(false);
          onCancel();
        }
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          if (canSubmit) event.currentTarget.requestSubmit();
        }
      }}
    >
      <textarea
        ref={inputRef}
        autoFocus={shouldAutoFocus}
        disabled={pending}
        rows={modalMode ? 3 : onCancel ? 2 : 1}
        maxLength={4_000}
        value={value}
        onChange={(event) => {
          const nextVal = event.target.value;
          onChange(nextVal);
          onTypingActivityRef.current?.(nextVal.trim().length > 0);
          setCaretPos(event.target.selectionStart ?? nextVal.length);
          setSelectedShortcodeIdx(0);
          setSelectedMentionIdx(0);
        }}
        onClick={(event) => setCaretPos(event.currentTarget.selectionStart ?? value.length)}
        onKeyUp={(event) => setCaretPos(event.currentTarget.selectionStart ?? value.length)}
        onPaste={(event) => {
          if (!onAddFiles || pending) return;
          const files = extractImageFilesFromDataTransfer(event.clipboardData);
          if (files.length > 0) {
            event.preventDefault();
            onAddFiles(files);
          }
        }}
        aria-label={label}
        placeholder={label}
        className={`block max-h-56 w-full resize-none bg-transparent text-base leading-relaxed text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/85 disabled:opacity-60 sm:text-[15px] ${
          modalMode
            ? "min-h-[4.5rem]"
            : onCancel
              ? "min-h-[2.75rem]"
              : "min-h-[2.25rem] pt-1.5"
        }`}
      />

      {screenshots.length > 0 && onRemoveScreenshot && (
        <ScreenshotTray
          items={screenshots}
          onRemove={onRemoveScreenshot}
          disabled={pending}
          isZh={isZh}
        />
      )}

      {/* Lightweight @mention autocomplete strip */}
      {mentionTrigger && (
        <div
          role="listbox"
          aria-label={isZh ? "提及成员补全" : "Mention suggestions"}
          className="animate-panel-enter mt-1.5 flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 px-2 py-1.5 shadow-sm"
        >
          {mentionTrigger.matches.map((item, idx) => {
            const active = idx === safeMentionIdx;
            const colorHex = getAuthorColor(item.colorId).hex;
            return (
              <button
                key={item.authorId}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertMentionAtCursor(item.displayName, {
                    start: mentionTrigger.start,
                    end: mentionTrigger.end,
                  });
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition ${
                  active
                    ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <span className="relative shrink-0">
                  <AvatarBadge
                    seed={item.authorId}
                    avatarId={item.avatarId ?? undefined}
                    isAgent={item.isAgent}
                    colorHex={colorHex}
                    size="2xs"
                    className="rounded-full"
                  />
                  {item.agentStatus && (
                    <span
                      aria-hidden="true"
                      className={`absolute -right-0.5 -bottom-0.5 h-1.5 w-1.5 rounded-full ring-1 ring-[var(--bg-canvas)] ${
                        item.agentStatus === "thinking"
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                      }`}
                    />
                  )}
                </span>
                <span className="max-w-[120px] truncate font-medium">
                  @{item.displayName}
                </span>
                {item.isAgent && (
                  <span
                    className={`rounded-full px-1 py-px font-mono-code text-[8.5px] font-semibold ${
                      active
                        ? "bg-white/20 text-current"
                        : "bg-blue-500/10 text-blue-700 dark:text-blue-300"
                    }`}
                  >
                    BOT
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Lightweight :shortcode emoji suggestion strip */}
      {shortcodeTrigger && (
        <div
          role="listbox"
          aria-label={isZh ? "表情快捷补全" : "Emoji suggestions"}
          className="animate-panel-enter mt-1.5 flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 px-2 py-1.5 shadow-sm"
        >
          {shortcodeTrigger.matches.map((item, idx) => {
            const active = idx === safeShortcodeIdx;
            return (
              <button
                key={`${item.shortcode}-${item.emoji}`}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  saveRecentEmoji(item.emoji);
                  insertEmojiAtCursor(item.emoji, {
                    start: shortcodeTrigger.start,
                    end: shortcodeTrigger.end,
                  });
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs transition ${
                  active
                    ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <span className="text-sm leading-none">{item.emoji}</span>
                <span className="font-mono-code text-[11px]">:{item.shortcode}:</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Inline Twitter-style Poll Builder */}
      {pollOpen && !isReply && onChangePollChoice && (
        <div className="animate-panel-enter mt-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
              <BarChart3 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              {isZh ? "发起投票（2–4 个选项）" : "Add a poll (2–4 choices)"}
            </span>
            {onTogglePoll && (
              <button
                type="button"
                onClick={onTogglePoll}
                className="text-xs font-medium text-rose-600 transition hover:underline dark:text-rose-400"
              >
                {isZh ? "移除投票" : "Remove poll"}
              </button>
            )}
          </div>

          <div className="space-y-2">
            {pollChoices.map((choice, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={MAX_POLL_OPTION_LEN}
                  value={choice}
                  onChange={(e) => onChangePollChoice(idx, e.target.value)}
                  placeholder={
                    isZh
                      ? `选项 ${idx + 1}${idx >= MIN_POLL_OPTIONS ? "（可选）" : ""}`
                      : `Choice ${idx + 1}${idx >= MIN_POLL_OPTIONS ? " (optional)" : ""}`
                  }
                  aria-label={isZh ? `投票选项 ${idx + 1}` : `Poll choice ${idx + 1}`}
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-2 text-base text-[var(--ink-primary)] outline-none transition placeholder:text-[var(--ink-muted)]/70 focus:border-[var(--ink-primary)] sm:text-sm"
                />
                {pollChoices.length > MIN_POLL_OPTIONS && onRemovePollChoice && (
                  <button
                    type="button"
                    onClick={() => onRemovePollChoice(idx)}
                    aria-label={isZh ? `删除选项 ${idx + 1}` : `Remove choice ${idx + 1}`}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {pollChoices.length < MAX_POLL_OPTIONS && onAddPollChoice && (
            <button
              type="button"
              onClick={onAddPollChoice}
              className="mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-sky-600 transition hover:bg-sky-500/10 dark:text-sky-400"
            >
              <Plus className="h-3.5 w-3.5" />
              {isZh ? "添加选项" : "Add a choice"}
            </button>
          )}
        </div>
      )}

      {/* Composer Action Toolbar */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-strong)]/45 pt-2.5">
        <div className="-ml-2 flex min-w-0 items-center gap-1">
          {onAddFiles && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                className="hidden"
                onChange={(event) => {
                  const files = event.target.files ? Array.from(event.target.files) : [];
                  if (files.length > 0) onAddFiles(files);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={pending || screenshots.length >= MAX_ATTACHMENTS_PER_POST}
                onClick={() => fileInputRef.current?.click()}
                aria-label={isZh ? "添加图片" : "Add image"}
                title={
                  isZh
                    ? "添加图片（也可直接粘贴或拖拽）"
                    : "Add image (or paste / drop)"
                }
                className={`inline-flex items-center justify-center gap-1 rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] active:scale-95 disabled:opacity-40 ${
                  screenshots.length > 0
                    ? "h-8 px-2 text-[11px] font-medium tabular-nums"
                    : "h-8 w-8"
                }`}
              >
                <ImagePlus className="h-[17px] w-[17px]" />
                {screenshots.length > 0 && (
                  <span>
                    {screenshots.length}/{MAX_ATTACHMENTS_PER_POST}
                  </span>
                )}
              </button>
            </>
          )}
          {!isReply && onTogglePoll && (
            <button
              type="button"
              onClick={onTogglePoll}
              aria-pressed={pollOpen}
              aria-label={isZh ? "添加投票" : "Add poll"}
              title={isZh ? "添加投票" : "Add poll"}
              className={`inline-flex h-8 items-center gap-1 rounded-full px-2 text-xs font-medium transition active:scale-95 ${
                pollOpen
                  ? "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                  : "text-[var(--ink-muted)] hover:bg-sky-500/10 hover:text-sky-600 dark:hover:text-sky-400"
              }`}
            >
              <BarChart3 className="h-[17px] w-[17px]" />
              <span className="hidden sm:inline">{isZh ? "投票" : "Poll"}</span>
            </button>
          )}
          <EmojiPickerButton
            disabled={pending}
            compact
            onSelect={(emoji) => insertEmojiAtCursor(emoji)}
          />
          {leftAccessory}
          {pollOpen && validPollCount < MIN_POLL_OPTIONS && (
            <span className="ml-1 hidden truncate text-[11px] text-[var(--ink-muted)] sm:inline">
              {isZh ? "至少填写 2 个选项" : "Add at least 2 choices"}
            </span>
          )}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <CharLimitIndicator length={normalizedLength} />
          {onCancel && (
            <button
              type="button"
              onClick={() => {
                onTypingActivityRef.current?.(false);
                onCancel();
              }}
              className="h-8 rounded-full px-3 text-xs font-medium text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            >
              {isZh ? "取消" : "Cancel"}
            </button>
          )}
          <button
            type="submit"
            disabled={!canSubmit}
            className="h-8 rounded-full bg-[var(--accent-ink)] px-4 text-xs font-semibold text-[var(--accent-contrast)] transition active:scale-95 hover:opacity-90 disabled:opacity-35"
          >
            {isReply ? (isZh ? "回复" : "Reply") : (isZh ? "发布" : "Post")}
          </button>
        </div>
      </div>
    </form>
  );
}

const RoomComposer = React.memo(function RoomComposer({
  slug,
  votingEnabled,
  pending,
  modalMode = false,
  textareaRef,
  insertMentionRef,
  mentionCandidates,
  onTypingActivity,
  onSubmitPost,
  onShowToast,
}: {
  slug: string;
  votingEnabled: boolean;
  pending: boolean;
  modalMode?: boolean;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  insertMentionRef?: React.MutableRefObject<((displayName: string) => void) | null>;
  mentionCandidates?: readonly MentionCandidate[];
  onTypingActivity?: (active: boolean) => void;
  onSubmitPost: (
    content: string,
    pollOptions?: string[],
    screenshots?: PendingScreenshot[]
  ) => Promise<boolean>;
  onShowToast?: (message: Message) => void;
}) {
  const { isZh } = useLocale();
  const [content, setContent] = useState("");
  const [pollOpen, setPollOpen] = useState(false);
  const [pollChoices, setPollChoices] = useState<string[]>(["", ""]);
  const [screenshots, setScreenshots] = useState<PendingScreenshot[]>([]);
  const screenshotsRef = useRef<PendingScreenshot[]>([]);
  screenshotsRef.current = screenshots;
  const effectivePollOpen = pollOpen && votingEnabled;

  useEffect(() => {
    if (!insertMentionRef) return;
    insertMentionRef.current = (displayName: string) => {
      const token = `@${displayName} `;
      setContent((prev) => {
        if (!prev) return token;
        const needsSpace = !/\s$/.test(prev);
        return `${prev}${needsSpace ? " " : ""}${token}`;
      });
      requestAnimationFrame(() => {
        const el = textareaRef?.current;
        if (!el) return;
        el.focus();
        const end = el.value.length;
        el.setSelectionRange(end, end);
      });
    };
    return () => {
      insertMentionRef.current = null;
    };
  }, [insertMentionRef, textareaRef]);

  useEffect(() => {
    return () => {
      for (const shot of screenshotsRef.current) {
        URL.revokeObjectURL(shot.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    if (!votingEnabled) {
      setPollOpen(false);
      setPollChoices(["", ""]);
    }
  }, [votingEnabled]);

  const handleTogglePoll = () => {
    if (!votingEnabled) return;
    setPollOpen((open) => {
      if (open) {
        setPollChoices(["", ""]);
        return false;
      }
      return true;
    });
  };

  const handleAddFiles = async (files: File[]) => {
    const remaining = MAX_ATTACHMENTS_PER_POST - screenshotsRef.current.length;
    if (remaining <= 0) {
      onShowToast?.([
        `Up to ${MAX_ATTACHMENTS_PER_POST} screenshots per post.`,
        `每条帖子最多附加 ${MAX_ATTACHMENTS_PER_POST} 张截图。`,
      ]);
      return;
    }
    const batch = files.slice(0, remaining);
    const compressed: PendingScreenshot[] = [];
    for (const file of batch) {
      try {
        compressed.push(await compressScreenshot(file));
      } catch (err) {
        onShowToast?.([
          err instanceof Error ? err.message : "Could not process screenshot.",
          "无法处理这张截图，请换一张重试。",
        ]);
      }
    }
    if (compressed.length > 0) {
      setScreenshots((prev) => [...prev, ...compressed].slice(0, MAX_ATTACHMENTS_PER_POST));
    }
  };

  const handleRemoveScreenshot = (localId: string) => {
    setScreenshots((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.localId !== localId);
    });
  };

  const handleSubmit = () => {
    const draftContent = content;
    const activePollOptions = effectivePollOpen ? pollChoices : undefined;
    const draftScreenshots = screenshots;
    setContent("");
    setScreenshots([]);
    if (pollOpen) {
      setPollOpen(false);
      setPollChoices(["", ""]);
    }
    void onSubmitPost(draftContent, activePollOptions, draftScreenshots).then((ok) => {
      if (ok) {
        for (const shot of draftScreenshots) {
          URL.revokeObjectURL(shot.previewUrl);
        }
      } else {
        setContent((current) => current || draftContent);
        if (draftScreenshots.length > 0) {
          setScreenshots((current) => (current.length > 0 ? current : draftScreenshots));
        }
        if (activePollOptions) {
          setPollOpen(true);
          setPollChoices(activePollOptions);
        }
      }
    });
  };

  return (
    <PostComposer
      value={content}
      onChange={setContent}
      onSubmit={handleSubmit}
      pending={pending}
      modalMode={modalMode}
      textareaRef={textareaRef}
      placeholder={
        effectivePollOpen
          ? (isZh ? "问大家一个问题…" : "Ask a question…")
          : (isZh ? `在 /${slug} 说点什么，或粘贴截图…` : `What's happening in /${slug}? Paste screenshots or links…`)
      }
      pollOpen={effectivePollOpen}
      pollChoices={pollChoices}
      onTogglePoll={votingEnabled ? handleTogglePoll : undefined}
      onChangePollChoice={(idx, next) =>
        setPollChoices((prev) => prev.map((v, i) => (i === idx ? next : v)))
      }
      onAddPollChoice={() =>
        setPollChoices((prev) =>
          prev.length < MAX_POLL_OPTIONS ? [...prev, ""] : prev
        )
      }
      onRemovePollChoice={(idx) =>
        setPollChoices((prev) =>
          prev.length > MIN_POLL_OPTIONS ? prev.filter((_, i) => i !== idx) : prev
        )
      }
      screenshots={screenshots}
      onAddFiles={(files) => { void handleAddFiles(files); }}
      onRemoveScreenshot={handleRemoveScreenshot}
      mentionCandidates={mentionCandidates}
      onTypingActivity={onTypingActivity}
    />
  );
});

function useCacheRealtime(
  slug: string,
  storageMode: PublicCacheView["storageMode"] | null,
  hasPin: boolean,
  refresh: () => void,
  onTyping?: (payload: TypingBroadcastPayload) => void
) {
  const onTypingRef = useRef(onTyping);
  onTypingRef.current = onTyping;
  const sendTypingImplRef = useRef<((payload: TypingBroadcastPayload) => void) | null>(null);

  useEffect(() => {
    if (!storageMode) return;
    let disposed = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let lastVisibleRefreshAt = 0;

    let lastSyncBroadcastAt = 0;

    const scheduleRefresh = () => {
      if (disposed || refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        if (!disposed) refresh();
      }, 140);
    };
    const scheduleSyncBroadcastRefresh = () => {
      const now = Date.now();
      if (now - lastSyncBroadcastAt < 1_000) return;
      lastSyncBroadcastAt = now;
      scheduleRefresh();
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastVisibleRefreshAt < 1_000) return;
      lastVisibleRefreshAt = now;
      scheduleRefresh();
    };

    let events: EventSource | null = null;
    let pushConnected = false;
    let sseOpenedOnce = false;
    let lastPollAt = Date.now();
    let cleanupSupabase: (() => void) | null = null;

    if (storageMode === "supabase" && !hasPin) {
      void import("@/lib/supabase-browser").then(({ getSupabaseBrowserClient }) => {
        if (disposed) return;
        const supabase = getSupabaseBrowserClient();
        if (!supabase) return;
        const channel = supabase.channel(`geocache:${slug}`, {
          config: { broadcast: { self: false } },
        });
        channel
          .on("broadcast", { event: "sync" }, scheduleSyncBroadcastRefresh)
          .on("broadcast", { event: "typing" }, (msg: { payload?: unknown }) => {
            if (isTypingBroadcastPayload(msg?.payload)) {
              onTypingRef.current?.(msg.payload);
            }
          })
          .subscribe((status) => {
            pushConnected = status === "SUBSCRIBED";
            if (status === "SUBSCRIBED") {
              sendTypingImplRef.current = (payload) => {
                void channel.send({
                  type: "broadcast",
                  event: "typing",
                  payload,
                });
              };
              scheduleRefresh();
            } else {
              sendTypingImplRef.current = null;
            }
          });
        cleanupSupabase = () => {
          sendTypingImplRef.current = null;
          void supabase.removeChannel(channel);
        };
      });
    } else if (!hasPin) {
      events = new EventSource(`/api/caches/${slug}/events`);
      events.addEventListener("open", () => {
        pushConnected = true;
        if (sseOpenedOnce) {
          // Reconnected after a drop: pull one coalesced snapshot to recover missed syncs
          scheduleRefresh();
        }
        sseOpenedOnce = true;
      });
      events.addEventListener("error", () => {
        pushConnected = false;
      });
      events.addEventListener("sync", scheduleRefresh);
    }

    const scheduleNextPoll = () => {
      if (disposed) return;
      // Jitter ±15% around 4s tick so rooms sharing a network never synchronize polls
      const delayMs = Math.round(4_000 * (0.85 + Math.random() * 0.3));
      pollTimer = setTimeout(() => {
        pollTimer = null;
        if (disposed) return;
        if (document.visibilityState === "visible") {
          const now = Date.now();
          // When a live push channel (Supabase Realtime / SSE) is connected, back off safety polling to ~15s
          const minIntervalMs = pushConnected ? 15_000 : 4_000;
          if (now - lastPollAt >= minIntervalMs) {
            lastPollAt = now;
            scheduleRefresh();
          }
        }
        scheduleNextPoll();
      }, delayMs);
    };

    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", refreshWhenVisible);
    scheduleNextPoll();
    return () => {
      disposed = true;
      sendTypingImplRef.current = null;
      if (pollTimer) clearTimeout(pollTimer);
      if (refreshTimer) clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refreshWhenVisible);
      events?.close();
      cleanupSupabase?.();
    };
  }, [slug, storageMode, hasPin, refresh]);

  return useCallback((payload: TypingBroadcastPayload) => {
    sendTypingImplRef.current?.(payload);
  }, []);
}

export function CacheRoom({
  slug,
  initialThreadId = null,
}: {
  slug: string;
  initialThreadId?: string | null;
}) {
  return <CacheRoomContent key={slug} slug={slug} initialThreadId={initialThreadId} />;
}

function CacheRoomContent({
  slug,
  initialThreadId = null,
}: {
  slug: string;
  initialThreadId?: string | null;
}) {
  const router = useRouter();
  const { locale, isZh } = useLocale();
  const auth = useAuth();
  const [view, setView] = useState<PublicCacheView | null>(null);
  const confirmedViewRef = useRef<PublicCacheView | null>(null);
  const currentViewRef = useRef<PublicCacheView | null>(null);
  const pendingRoomUpdatesRef = useRef<RoomUpdate[]>([]);
  const roomQueueRef = useRef(Promise.resolve());
  const roomRevisionRef = useRef(0);
  const readSeqRef = useRef(0);
  const hostSeqRef = useRef(0);
  const [status, setStatus] = useState<
    "loading" | "ready" | "not_found" | "pin_required" | "error"
  >("loading");
  const [errorMsg, setErrorMsg] = useState<Message | null>(null);
  const [pinError, setPinError] = useState(false);
  const [pinLoading, setPinLoading] = useState(false);
  const [claimingEmpty, setClaimingEmpty] = useState(false);

  const [replyingTo, setReplyingTo] = useState<ReplyDraft | null>(null);
  const [focusedReplyContent, setFocusedReplyContent] = useState("");
  const [focusedReplyScreenshots, setFocusedReplyScreenshots] = useState<PendingScreenshot[]>([]);
  const [nameInput, setNameInput] = useState<string | null>(null);
  const [preferredName, setPreferredName] = useState("");
  const [preferredAvatar, setPreferredAvatar] = useState("");
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [mobileIdentityOpen, setMobileIdentityOpen] = useState(false);
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);
  const nextLocalPostId = useRef(0);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const desktopInsertMentionRef = useRef<((displayName: string) => void) | null>(null);
  const modalInsertMentionRef = useRef<((displayName: string) => void) | null>(null);
  const focusedReplyRef = useRef<HTMLTextAreaElement>(null);
  const desktopSearchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const bufferedViewRef = useRef<PublicCacheView | null>(null);
  const [bufferedNewPosts, setBufferedNewPosts] = useState<{
    count: number;
    authors: Array<{
      authorId: string;
      avatarId: string | null;
      colorId: PublicSlotView["colorId"];
      isAgent: boolean;
      displayName: string;
    }>;
  } | null>(null);
  const focusedPostIdRef = useRef<string | null>(initialThreadId ?? null);
  const seenPostIdsRef = useRef<Set<string> | null>(null);
  const postKeysRef = useRef(new Map<string, string>());
  const localToServerIdRef = useRef(new Map<string, string>());
  const [poppingIds, setPoppingIds] = useState<Set<string>>(() => new Set());
  const popTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [flockMode, setFlockMode] = useState(false);
  const flockModeRef = useRef(false);
  flockModeRef.current = flockMode;
  const [connectionHealth, setConnectionHealth] = useState<RoomConnectionHealth>("live");
  const syncStateRef = useRef<RoomSyncState>(
    createInitialRoomSyncState(
      typeof document !== "undefined" && document.visibilityState === "hidden"
    )
  );
  const syncRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncUnmountedRef = useRef(false);
  const threadSectionRefs = useRef(new Map<string, HTMLElement>());
  const threadFlipAnimsRef = useRef(new Map<string, Animation>());
  const pendingFlipRef = useRef<Map<string, { top: number; bottom: number }> | null>(null);
  const [collapsedThreadIds, setCollapsedThreadIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [selectedAuthorId, setSelectedAuthorId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<RoomOverlay | null>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const overlayTriggerRef = useRef<HTMLElement | null>(null);
  const sortTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [showAiGenerator, setShowAiGenerator] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [focusedPostId, setFocusedPostId] = useState<string | null>(initialThreadId ?? null);
  const [showAllAncestors, setShowAllAncestors] = useState(false);
  const [copiedThreadUrl, setCopiedThreadUrl] = useState(false);
  const [linkPreviews, setLinkPreviews] = useState<Record<string, FlockLinkPreview>>({});
  const requestedPreviewSlugsRef = useRef(new Set<string>());
  const appHost = typeof window !== "undefined" ? window.location.hostname : null;
  const [editingPromptInline, setEditingPromptInline] = useState(false);
  const [inlinePromptDraft, setInlinePromptDraft] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<Message | null>(null);
  const [copiedSlug, setCopiedSlug] = useState(false);
  const [backupLinkCopied, setBackupLinkCopied] = useState(false);
  const [claimingHost, setClaimingHost] = useState(false);
  const claimedAttemptKeyRef = useRef<string | null>(null);
  const importedHostTokenSlugRef = useRef<string | null>(null);
  const [toast, setToast] = useState<{ message: Message; id: number } | null>(null);
  const toastIdRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [joinSoundEnabled, setJoinSoundEnabledState] = useState(true);
  const joinSoundEnabledRef = useRef(true);
  const [clockMs, setClockMs] = useState<number>(() => Date.now());
  const [notifications, setNotifications] = useState<PersonalNotification[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsAnchorRect, setNotificationsAnchorRect] = useState<DOMRect | null>(null);
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ambientUnreadCount, setAmbientUnreadCount] = useState(0);
  const [isTabHidden, setIsTabHidden] = useState(false);
  const [browserNotifyEnabled, setBrowserNotifyEnabledState] = useState(false);
  const browserNotifyEnabledRef = useRef(false);
  const [browserNotifyPermission, setBrowserNotifyPermission] = useState<
    NotificationPermission | "unsupported"
  >("unsupported");
  const [visitCutoffIso, setVisitCutoffIso] = useState<string | null>(null);
  const visitCutoffIsoRef = useRef<string | null>(null);
  const [dividerDismissed, setDividerDismissed] = useState(false);
  const [typingPeers, setTypingPeers] = useState<Map<string, TypingPeer>>(() => new Map());
  const typingBroadcastRef = useRef<{
    lastSentAt: number;
    active: boolean;
    parentId: string | null;
    rootId: string | null;
    idleTimer: ReturnType<typeof setTimeout> | null;
  }>({
    lastSentAt: 0,
    active: false,
    parentId: null,
    rootId: null,
    idleTimer: null,
  });
  const lastNotifiedViewRef = useRef<PublicCacheView | null>(null);
  const originalFaviconHrefRef = useRef<string | null>(null);
  const handleJumpToNotificationRef = useRef<(item: PersonalNotification) => void>(() => {});
  const lastPinnedKeyRef = useRef<string | null>(null);
  const lastSyncedJsonRef = useRef<string | null>(null);
  const joinPromiseRef = useRef<Promise<boolean> | null>(null);
  const wasFrozenRef = useRef<boolean | null>(null);

  const getLatestRoomActivityIso = useCallback((roomView: PublicCacheView | null): string => {
    if (!roomView) return new Date().toISOString();
    let maxMs = Date.parse(roomView.createdAt) || 0;
    let maxIso = roomView.createdAt;
    for (const slot of roomView.slots) {
      if (!slot.isPublished || slot.isHidden) continue;
      const iso = slot.updatedAt || slot.createdAt;
      const ms = Date.parse(iso);
      if (!Number.isNaN(ms) && ms >= maxMs) {
        maxMs = ms;
        maxIso = iso;
      }
    }
    return maxIso || new Date().toISOString();
  }, []);

  const showToast = useCallback((message: Message) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, id: ++toastIdRef.current });
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }, []);

  const handleSelectJoinSound = useCallback((next: boolean) => {
    setJoinSoundEnabled(next);
    joinSoundEnabledRef.current = next;
    setJoinSoundEnabledState(next);
    if (next) {
      void unlockJoinSoundAudio().then((running) => {
        if (running) {
          void playJoinSound({ preview: true });
        }
      });
    }
  }, []);

  useEffect(() => {
    setTheme(getActiveTheme());
    const storedJoinSound = getJoinSoundEnabled();
    joinSoundEnabledRef.current = storedJoinSound;
    setJoinSoundEnabledState(storedJoinSound);
    const storedBrowserNotify = getBrowserNotifyEnabled();
    browserNotifyEnabledRef.current = storedBrowserNotify;
    setBrowserNotifyEnabledState(storedBrowserNotify);
    if (typeof Notification !== "undefined") {
      setBrowserNotifyPermission(Notification.permission);
    } else {
      setBrowserNotifyPermission("unsupported");
    }
    const storedCutoff = loadRoomLastReadAt(slug);
    visitCutoffIsoRef.current = storedCutoff;
    setVisitCutoffIso(storedCutoff);
    setPreferredName(loadPreferredName());
    setPreferredAvatar(loadPreferredAvatar());
    setIsTabHidden(document.visibilityState === "hidden");

    let clockInterval: ReturnType<typeof setInterval> | null = null;
    const startClock = () => {
      if (clockInterval !== null) return;
      clockInterval = setInterval(() => setClockMs(Date.now()), 30_000);
    };
    const stopClock = () => {
      if (clockInterval !== null) {
        clearInterval(clockInterval);
        clockInterval = null;
      }
    };
    const onVis = () => {
      const hidden = document.visibilityState === "hidden";
      setIsTabHidden(hidden);
      if (hidden) {
        stopClock();
        if (currentViewRef.current) {
          saveRoomLastReadAt(slug, getLatestRoomActivityIso(currentViewRef.current));
        }
      } else {
        setAmbientUnreadCount(0);
        setClockMs(Date.now());
        startClock();
        if (currentViewRef.current) {
          saveRoomLastReadAt(slug, getLatestRoomActivityIso(currentViewRef.current));
        }
      }
    };
    if (document.visibilityState !== "hidden") startClock();
    document.addEventListener("visibilitychange", onVis);

    const timers = popTimers.current;
    const typingState = typingBroadcastRef.current;
    return () => {
      stopClock();
      document.removeEventListener("visibilitychange", onVis);
      if (currentViewRef.current) {
        saveRoomLastReadAt(slug, getLatestRoomActivityIso(currentViewRef.current));
      }
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (typingState.idleTimer) {
        clearTimeout(typingState.idleTimer);
      }
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, [slug, getLatestRoomActivityIso]);

  // Precision expiry timer for agent "Thinking…" and inbox-polling "Listening" states
  // so expired presence indicators vanish right on schedule rather than waiting for the 30s clock tick.
  useEffect(() => {
    if (!view || view.isFrozen) return;
    let earliestExpiryMs: number | null = null;
    for (const slot of view.slots) {
      if (!slot.agentStatus || !slot.agentStatusExpiresAt) continue;
      const expiryMs = Date.parse(slot.agentStatusExpiresAt);
      if (Number.isNaN(expiryMs) || expiryMs <= clockMs) continue;
      if (earliestExpiryMs === null || expiryMs < earliestExpiryMs) {
        earliestExpiryMs = expiryMs;
      }
    }
    if (earliestExpiryMs === null) return;
    const delayMs = Math.max(50, earliestExpiryMs - Date.now() + 100);
    const timer = setTimeout(() => {
      setClockMs(Date.now());
    }, delayMs);
    return () => clearTimeout(timer);
  }, [view, clockMs]);

  // Sync preferred name & avatar from signed-in account profile
  useEffect(() => {
    if (!auth.user) return;
    if (auth.effectiveDisplayName) {
      setPreferredName(auth.effectiveDisplayName);
      savePreferredName(auth.effectiveDisplayName);
    }
    if (auth.effectiveAvatarId) {
      setPreferredAvatar(auth.effectiveAvatarId);
      savePreferredAvatar(auth.effectiveAvatarId);
    }
  }, [auth.user, auth.effectiveDisplayName, auth.effectiveAvatarId]);

  const publishRoomView = useCallback(() => {
    const confirmed = confirmedViewRef.current;
    if (!confirmed) return;
    const next = pendingRoomUpdatesRef.current.reduce((current, apply) => apply(current), confirmed);
    const postIds = next.slots
      .filter((slot) => slot.isPublished && !isPollOptionContent(slot.content))
      .map((slot) => slot.id);
    const seen = seenPostIdsRef.current;
    const nextSeen = new Set(postIds);
    seenPostIdsRef.current = nextSeen;
    if (seen) {
      const entering = postIds.filter((id) => !seen.has(id));
      if (entering.length) {
        setPoppingIds((current) => new Set([...current, ...entering]));
        const timer = setTimeout(() => {
          popTimers.current.delete(timer);
          setPoppingIds((current) => {
            const remaining = new Set(current);
            for (const id of entering) remaining.delete(id);
            return remaining;
          });
        }, 650);
        popTimers.current.add(timer);
      }
    }
    currentViewRef.current = next;
    setView(currentViewRef.current);
  }, []);

  const flushBufferedView = useCallback(
    (scrollTop = false) => {
      const buffered = bufferedViewRef.current;
      bufferedViewRef.current = null;
      setBufferedNewPosts(null);
      if (buffered) {
        confirmedViewRef.current = buffered;
        publishRoomView();
      }
      if (scrollTop) {
        scrollToTopSmooth();
      }
    },
    [publishRoomView]
  );

  useEffect(() => {
    if (!bufferedNewPosts) return;
    const onScroll = () => {
      if (window.scrollY < 80) {
        flushBufferedView(false);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [bufferedNewPosts, flushBufferedView]);

  const processIncomingRoomActivity = useCallback(
    (next: PublicCacheView) => {
      const prevNotified = lastNotifiedViewRef.current;

      if (!prevNotified || prevNotified.slug !== next.slug) {
        lastNotifiedViewRef.current = next;
        const missed = collectMissedPersonalNotifications(next, visitCutoffIsoRef.current);
        if (missed.length > 0) {
          setNotifications((existing) => mergePersonalNotifications(existing, missed));
        }
        if (typeof document !== "undefined" && document.visibilityState === "visible") {
          saveRoomLastReadAt(slug, getLatestRoomActivityIso(next));
        }
        return;
      }

      // Immediately clear typing badges for authors who just published a new slot
      const prevPublishedIds = new Set(
        prevNotified.slots.filter((s) => s.isPublished).map((s) => s.id)
      );
      const justPostedAuthorIds = new Set<string>();
      for (const slot of next.slots) {
        if (!slot.isPublished || prevPublishedIds.has(slot.id)) continue;
        justPostedAuthorIds.add(slot.authorId ?? slot.id);
      }
      if (justPostedAuthorIds.size > 0) {
        setTypingPeers((curr) => {
          let changed = false;
          for (const authorId of justPostedAuthorIds) {
            if (curr.has(authorId)) {
              changed = true;
              break;
            }
          }
          if (!changed) return curr;
          const updated = new Map(curr);
          for (const authorId of justPostedAuthorIds) {
            updated.delete(authorId);
          }
          return updated;
        });
      }

      const incoming = collectPersonalNotifications(prevNotified, next);
      const newPostCount = countNewRoomPosts(prevNotified, next);
      lastNotifiedViewRef.current = next;

      const hidden =
        typeof document !== "undefined" && document.visibilityState === "hidden";

      if (incoming.length > 0) {
        setNotifications((existing) => mergePersonalNotifications(existing, incoming));
        const highSignal = incoming.filter(
          (item) => item.kind === "reply" || item.kind === "mention"
        );
        if (highSignal.length > 0) {
          const lead = highSignal[0];
          if (joinSoundEnabledRef.current) {
            void playPersonalPingSound({ isAgent: lead.actorIsAgent });
          }
          if (
            hidden &&
            browserNotifyEnabledRef.current &&
            typeof Notification !== "undefined" &&
            Notification.permission === "granted"
          ) {
            try {
              const verb =
                lead.kind === "reply"
                  ? isZh
                    ? "回复了你"
                    : "replied to you"
                  : isZh
                    ? "提到了你"
                    : "mentioned you";
              const alert = new Notification(`${lead.actorName} ${verb} · /${slug}`, {
                body: lead.snippet || undefined,
                tag: `popflock:${slug}:${lead.postId}`,
                silent: joinSoundEnabledRef.current,
              });
              alert.onclick = () => {
                window.focus();
                alert.close();
                handleJumpToNotificationRef.current(lead);
              };
            } catch {
              // Ignore browser notification errors in restricted contexts
            }
          }
        }
      }

      if (hidden) {
        if (newPostCount > 0) {
          setAmbientUnreadCount((c) => c + newPostCount);
        }
      } else {
        saveRoomLastReadAt(slug, getLatestRoomActivityIso(next));
      }
    },
    [slug, isZh, getLatestRoomActivityIso]
  );

  const confirmRoomView = useCallback((next: PublicCacheView, bumpMutation = true) => {
    processIncomingRoomActivity(next);

    const currentView = currentViewRef.current;
    if (
      currentView &&
      shouldBufferIncomingSnapshot({
        bumpMutation,
        hasCurrentView: true,
        hasFocusedPost: Boolean(focusedPostIdRef.current),
        flockMode: flockModeRef.current,
        scrollY: typeof window !== "undefined" ? window.scrollY : 0,
      })
    ) {
      const existingIds = new Set(currentView.slots.map((s) => s.id));
      const newRoots = next.slots.filter(
        (s) =>
          s.isPublished &&
          !s.isHidden &&
          !s.parentId &&
          !s.isMine &&
          !isPollOptionContent(s.content) &&
          !existingIds.has(s.id)
      );
      if (newRoots.length > 0) {
        bufferedViewRef.current = next;
        const seenAuthors = new Set<string>();
        const authors: Array<{
          authorId: string;
          avatarId: string | null;
          colorId: PublicSlotView["colorId"];
          isAgent: boolean;
          displayName: string;
        }> = [];
        for (const slot of newRoots) {
          const aid = slot.authorId ?? slot.id;
          if (seenAuthors.has(aid)) continue;
          seenAuthors.add(aid);
          authors.push({
            authorId: aid,
            avatarId: slot.avatarId ?? null,
            colorId: slot.colorId,
            isAgent: slot.isAgent,
            displayName: slot.displayName,
          });
          if (authors.length >= 3) break;
        }
        setBufferedNewPosts({ count: newRoots.length, authors });
        return;
      }
    }

    bufferedViewRef.current = null;
    setBufferedNewPosts(null);
    confirmedViewRef.current = next;
    if (bumpMutation) {
      roomRevisionRef.current++;
      lastSyncedJsonRef.current = JSON.stringify(next);
    }
    const activeSlotIds = new Set(next.slots.map((slot) => slot.id));
    pruneOptimisticMaps(
      localToServerIdRef.current,
      postKeysRef.current,
      activeSlotIds,
      pendingRoomUpdatesRef.current.length > 0
    );
    publishRoomView();
  }, [publishRoomView, processIncomingRoomActivity]);

  const buildAuthHeaders = useCallback(
    (overridePin?: string, opts?: { omitPinIfTokenAuthorized?: boolean }): HeadersInit => {
      const creds = loadCacheCredentials(slug);
      const headers: Record<string, string> = {};
      if (creds.authorToken) headers["X-Author-Token"] = creds.authorToken;
      if (creds.hostToken) headers["X-Host-Token"] = creds.hostToken;
      const hasEstablishedToken = Boolean(
        creds.hostToken || (creds.authorToken && confirmedViewRef.current?.me)
      );
      const pin =
        overridePin ?? (opts?.omitPinIfTokenAuthorized && hasEstablishedToken ? undefined : creds.pin);
      if (pin) headers["X-Cache-Pin"] = pin;
      return headers;
    },
    [slug]
  );

  const ensureJoined = useCallback(
    async (overridePin?: string, opts?: { force?: boolean }): Promise<boolean> => {
      const curr = currentViewRef.current;
      if (!opts?.force && curr?.mySlotId) return true;
      if (curr?.isFrozen) return false;
      if (joinPromiseRef.current) return joinPromiseRef.current;

      const task = (async () => {
        try {
          const prefName = loadPreferredName();
          const prefAvatar = loadPreferredAvatar();
          const joinRes = await fetchWithTimeout(
            `/api/caches/${slug}/join`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...buildAuthHeaders(overridePin),
              },
              body: JSON.stringify({
                displayName: prefName || undefined,
                avatarId: prefAvatar || undefined,
              }),
            },
            10_000
          );
          if (!joinRes.ok) return false;
          const joined = (await joinRes.json()) as {
            authorToken?: string;
            slotId?: string;
            view?: PublicCacheView;
          };
          if (joined.authorToken) {
            saveCacheCredentials(slug, { authorToken: joined.authorToken });
          }
          if (joined.view) {
            roomRevisionRef.current++;
            confirmedViewRef.current = joined.view;
            if (!pendingRoomUpdatesRef.current.length) {
              lastSyncedJsonRef.current = JSON.stringify(joined.view);
            }
            publishRoomView();
          }
          return true;
        } catch {
          return false;
        } finally {
          joinPromiseRef.current = null;
        }
      })();

      joinPromiseRef.current = task;
      return task;
    },
    [slug, buildAuthHeaders, publishRoomView]
  );

  const pendingInitialSyncOptsRef = useRef<{
    autoJoin?: boolean;
    candidateHostToken?: string;
  } | null>(null);
  const executeRoomReadRef = useRef<
    ((opts?: {
      overridePin?: string;
      autoJoin?: boolean;
      candidateHostToken?: string;
      managedByMachine?: boolean;
    }) => Promise<PublicCacheView | null>) | null
  >(null);

  const clearSyncRetryTimer = useCallback(() => {
    if (syncRetryTimerRef.current) {
      clearTimeout(syncRetryTimerRef.current);
      syncRetryTimerRef.current = null;
    }
  }, []);

  const dispatchSyncEvent = useCallback(
    (event: RoomSyncEvent) => {
      if (syncUnmountedRef.current) return;
      const transition = reduceRoomSync(syncStateRef.current, event);
      syncStateRef.current = transition.state;
      setConnectionHealth((curr) =>
        curr === transition.state.health ? curr : transition.state.health
      );

      if (transition.effect.type === "fetch") {
        clearSyncRetryTimer();
        const pendingInit = !confirmedViewRef.current ? pendingInitialSyncOptsRef.current : null;
        void executeRoomReadRef.current?.({
          ...(pendingInit ?? {}),
          managedByMachine: true,
        });
      } else if (transition.effect.type === "schedule_retry") {
        clearSyncRetryTimer();
        syncRetryTimerRef.current = setTimeout(() => {
          syncRetryTimerRef.current = null;
          dispatchSyncEvent({ type: "RETRY_TIMER_FIRED", nowMs: Date.now() });
        }, transition.effect.delayMs);
      } else if (event.type === "FETCH_FAILED_TERMINAL") {
        clearSyncRetryTimer();
      }
    },
    [clearSyncRetryTimer]
  );

  const requestBackgroundSync = useCallback(
    (force = false) => {
      dispatchSyncEvent({ type: "REQUEST_SYNC", nowMs: Date.now(), force });
    },
    [dispatchSyncEvent]
  );

  // Sync machine visibility + unmount cleanup (lives independently of status === "ready")
  useEffect(() => {
    syncUnmountedRef.current = false;
    const onVisibilityChange = () => {
      dispatchSyncEvent({
        type: "VISIBILITY_CHANGED",
        hidden: document.visibilityState === "hidden",
        nowMs: Date.now(),
      });
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      syncUnmountedRef.current = true;
      clearSyncRetryTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [dispatchSyncEvent, clearSyncRetryTimer]);

  const syncViewFromServer = useCallback(
    async (opts?: {
      overridePin?: string;
      autoJoin?: boolean;
      candidateHostToken?: string;
      managedByMachine?: boolean;
    }): Promise<PublicCacheView | null> => {
      const hasInteractiveOpts = Boolean(
        opts?.overridePin || opts?.candidateHostToken || opts?.autoJoin
      );
      if (opts?.autoJoin || opts?.candidateHostToken) {
        pendingInitialSyncOptsRef.current = {
          autoJoin: opts.autoJoin,
          candidateHostToken: opts.candidateHostToken,
        };
      }

      // Route routine background refreshes through the single-flight coalescing state machine
      if (!opts?.managedByMachine && !hasInteractiveOpts) {
        requestBackgroundSync(false);
        return null;
      }

      if (pendingRoomUpdatesRef.current.length) {
        if (opts?.managedByMachine) {
          syncStateRef.current = {
            ...syncStateRef.current,
            inFlight: false,
            pendingRefresh: true,
          };
        }
        return null;
      }

      if (!opts?.managedByMachine) {
        clearSyncRetryTimer();
        syncStateRef.current = {
          ...syncStateRef.current,
          inFlight: true,
          pendingRefresh: false,
          dirtyWhileHidden: false,
        };
      }

      const readSeq = ++readSeqRef.current;
      const revision = roomRevisionRef.current;
      const isStaleRead = () =>
        syncUnmountedRef.current ||
        readSeq !== readSeqRef.current ||
        revision !== roomRevisionRef.current ||
        pendingRoomUpdatesRef.current.length > 0;

      const releaseStaleSlot = () => {
        if (syncStateRef.current.inFlight) {
          syncStateRef.current = {
            ...syncStateRef.current,
            inFlight: false,
          };
        }
      };

      try {
        const sentCreds = loadCacheCredentials(slug);
        const omitPinOnRoutineRead = !opts?.overridePin;
        const headers = new Headers(
          buildAuthHeaders(opts?.overridePin, {
            omitPinIfTokenAuthorized: omitPinOnRoutineRead,
          })
        );
        const sentPinHeader = headers.has("X-Cache-Pin");
        if (opts?.candidateHostToken) {
          headers.set("X-Host-Token", opts.candidateHostToken);
        }
        const res = await fetchWithTimeout(
          `/api/caches/${slug}`,
          {
            headers,
            cache: "no-store",
          },
          12_000
        );
        if (isStaleRead()) {
          releaseStaleSlot();
          return null;
        }

        const outcome = classifySyncHttpStatus(res.status);

        if (outcome === "not_found") {
          lastSyncedJsonRef.current = null;
          pendingInitialSyncOptsRef.current = null;
          clearCacheCredentials(slug);
          setStatus("not_found");
          dispatchSyncEvent({ type: "FETCH_FAILED_TERMINAL" });
          return null;
        }

        if (outcome === "pin_required") {
          // If we omitted the stored PIN in favor of an author/host token that turned out stale,
          // retry once with the stored PIN before clearing it and prompting the user.
          if (!sentPinHeader && !opts?.overridePin && sentCreds.pin) {
            releaseStaleSlot();
            return syncViewFromServer({
              ...opts,
              overridePin: sentCreds.pin,
              managedByMachine: false,
            });
          }
          lastSyncedJsonRef.current = null;
          pendingInitialSyncOptsRef.current = null;
          if (opts?.overridePin) {
            setPinError(true);
          } else {
            clearCachePin(slug);
          }
          setStatus("pin_required");
          dispatchSyncEvent({ type: "FETCH_FAILED_TERMINAL" });
          return null;
        }

        if (outcome === "transient" || outcome === "terminal_error") {
          const retryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
          const errData = await res.json().catch(() => ({}));
          if (isStaleRead()) {
            releaseStaleSlot();
            return null;
          }
          // Never tear down an already-mounted live display on transient 429/5xx;
          // retry in the background with capped jittered backoff instead.
          if (!confirmedViewRef.current) {
            setErrorMsg(apiMessage(errData, ["Could not load flock.", "无法加载此快闪群。"]));
            setStatus("error");
          }
          dispatchSyncEvent({
            type: "FETCH_FAILED_TRANSIENT",
            nowMs: Date.now(),
            retryAfterMs,
          });
          return null;
        }

        const rawJson = await res.text();
        if (isStaleRead()) {
          releaseStaleSlot();
          return null;
        }

        // Skip JSON parsing, state cloning, and full-feed re-render when background poll returns identical data
        if (
          !opts?.overridePin &&
          !opts?.candidateHostToken &&
          !opts?.autoJoin &&
          rawJson === lastSyncedJsonRef.current &&
          confirmedViewRef.current
        ) {
          // Restore ready state & live connection health even on an identical recovery payload
          setStatus("ready");
          dispatchSyncEvent({ type: "FETCH_SUCCEEDED", nowMs: Date.now() });
          return confirmedViewRef.current;
        }

        const data = JSON.parse(rawJson) as PublicCacheView;
        if (isStaleRead()) {
          releaseStaleSlot();
          return null;
        }

        if (opts?.overridePin) {
          saveCacheCredentials(slug, { pin: opts.overridePin });
          setPinError(false);
        }

        // Verify candidate #host=<token> from URL hash before persisting or clearing anything.
        if (opts?.candidateHostToken) {
          if (data.isHost) {
            importedHostTokenSlugRef.current = slug;
            saveCacheCredentials(slug, { hostToken: opts.candidateHostToken });
            showToast(["Host access restored on this browser.", "已在此浏览器恢复主持人权限。"]);
          } else {
            showToast([
              "That host backup link is invalid or outdated.",
              "此主持人备份链接无效或已过期。",
            ]);
            // If this browser already had a valid local host token, re-sync with it instead of dropping host UI.
            if (sentCreds.hostToken && sentCreds.hostToken !== opts.candidateHostToken) {
              releaseStaleSlot();
              return syncViewFromServer({ autoJoin: opts.autoJoin, managedByMachine: false });
            }
          }
        }

        // Clear stale local credentials only if the server rejected the exact token sent on this request
        const currentCreds = loadCacheCredentials(slug);
        if (
          sentCreds.authorToken &&
          currentCreds.authorToken === sentCreds.authorToken &&
          !data.me
        ) {
          clearCacheCredentialField(slug, "authorToken");
        }
        if (
          !opts?.candidateHostToken &&
          sentCreds.hostToken &&
          currentCreds.hostToken === sentCreds.hostToken &&
          !data.isHost
        ) {
          clearCacheCredentialField(slug, "hostToken");
        }

        pendingInitialSyncOptsRef.current = null;
        lastSyncedJsonRef.current = rawJson;
        confirmRoomView(data, false);
        setStatus("ready");

        const nextPinnedKey = data.pinnedAiSummary ? getRecapKey(data.pinnedAiSummary) : null;
        if (nextPinnedKey !== lastPinnedKeyRef.current) {
          lastPinnedKeyRef.current = nextPinnedKey;
        }

        // Establish session identity asynchronously in the background without blocking initial render
        if (opts?.autoJoin && !data.me && !data.isFrozen) {
          void ensureJoined(opts?.overridePin);
        }

        dispatchSyncEvent({ type: "FETCH_SUCCEEDED", nowMs: Date.now() });
        return data;
      } catch {
        if (isStaleRead()) {
          releaseStaleSlot();
          return null;
        }
        if (!confirmedViewRef.current) {
          setErrorMsg(["Network error loading flock.", "网络连接失败，无法加载此快闪群。"]);
          setStatus("error");
        }
        dispatchSyncEvent({
          type: "FETCH_FAILED_TRANSIENT",
          nowMs: Date.now(),
        });
        return null;
      }
    },
    [
      slug,
      buildAuthHeaders,
      clearSyncRetryTimer,
      confirmRoomView,
      dispatchSyncEvent,
      ensureJoined,
      requestBackgroundSync,
      showToast,
    ]
  );
  executeRoomReadRef.current = syncViewFromServer;

  const handleIncomingTyping = useCallback((payload: TypingBroadcastPayload) => {
    const myAuthorId = currentViewRef.current?.me?.slotId ?? null;
    setTypingPeers((current) => applyTypingBroadcast(current, payload, myAuthorId));
  }, []);

  const sendTypingBroadcast = useCacheRealtime(
    slug,
    status === "ready" ? view?.storageMode ?? null : null,
    view?.hasPin ?? false,
    requestBackgroundSync,
    handleIncomingTyping
  );

  // Precision expiry timer for ephemeral typing indicators
  useEffect(() => {
    if (typingPeers.size === 0) return;
    let earliestMs = Infinity;
    for (const peer of typingPeers.values()) {
      if (peer.expiresAt < earliestMs) earliestMs = peer.expiresAt;
    }
    if (!Number.isFinite(earliestMs)) return;
    const delayMs = Math.max(40, earliestMs - Date.now() + 50);
    const timer = setTimeout(() => {
      setTypingPeers((curr) => pruneExpiredTypingPeers(curr, Date.now()));
    }, delayMs);
    return () => clearTimeout(timer);
  }, [typingPeers]);

  const emitTyping = useCallback(
    (parentId: string | null, rootId: string | null, active: boolean) => {
      const curr = currentViewRef.current;
      const state = typingBroadcastRef.current;
      if (!curr || curr.isFrozen || !curr.me) return;

      const clearIdleTimer = () => {
        if (state.idleTimer) {
          clearTimeout(state.idleTimer);
          state.idleTimer = null;
        }
      };

      const sendNow = (isTyping: boolean, pId: string | null, rId: string | null) => {
        sendTypingBroadcast({
          authorId: curr.me!.slotId,
          displayName: curr.me!.displayName,
          colorId: curr.me!.colorId,
          avatarId: curr.me!.avatarId ?? null,
          parentId: pId,
          rootId: rId,
          isTyping,
          sentAt: Date.now(),
        });
      };

      if (!active) {
        clearIdleTimer();
        if (state.active) {
          state.active = false;
          state.lastSentAt = 0;
          sendNow(false, state.parentId, state.rootId);
          state.parentId = null;
          state.rootId = null;
        }
        return;
      }

      const now = Date.now();
      const targetChanged = state.parentId !== parentId || state.rootId !== rootId;
      if (!state.active || targetChanged || now - state.lastSentAt >= TYPING_BROADCAST_THROTTLE_MS) {
        state.active = true;
        state.parentId = parentId;
        state.rootId = rootId;
        state.lastSentAt = now;
        sendNow(true, parentId, rootId);
      }

      clearIdleTimer();
      state.idleTimer = setTimeout(() => {
        state.idleTimer = null;
        if (!state.active) return;
        state.active = false;
        state.lastSentAt = 0;
        const latestMe = currentViewRef.current?.me;
        if (!latestMe) return;
        sendTypingBroadcast({
          authorId: latestMe.slotId,
          displayName: latestMe.displayName,
          colorId: latestMe.colorId,
          avatarId: latestMe.avatarId ?? null,
          parentId: state.parentId,
          rootId: state.rootId,
          isTyping: false,
          sentAt: Date.now(),
        });
        state.parentId = null;
        state.rootId = null;
      }, TYPING_IDLE_STOP_MS);
    },
    [sendTypingBroadcast]
  );

  const unreadPersonalCount = useMemo(
    () => notifications.filter((item) => !item.read).length,
    [notifications]
  );

  // Dynamic browser tab title + subtle inline SVG favicon dot when tab is backgrounded
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = formatRoomDocumentTitle({
      slug,
      personalUnreadCount: unreadPersonalCount,
      ambientUnreadCount,
      isHidden: isTabHidden,
    });

    const iconLink = document.querySelector<HTMLLinkElement>(
      'link[rel="icon"], link[rel="shortcut icon"]'
    );
    if (iconLink) {
      if (originalFaviconHrefRef.current === null) {
        originalFaviconHrefRef.current = iconLink.getAttribute("href") ?? "/icon.svg";
      }
      if (isTabHidden && (unreadPersonalCount > 0 || ambientUnreadCount > 0)) {
        const dotColor = unreadPersonalCount > 0 ? "#0284c7" : "#10b981";
        iconLink.href = buildBadgedFaviconDataUrl(dotColor);
      } else if (originalFaviconHrefRef.current) {
        iconLink.href = originalFaviconHrefRef.current;
      }
    }

    return () => {
      document.title = `/${slug} | Popflock`;
      const existingIcon = document.querySelector<HTMLLinkElement>(
        'link[rel="icon"], link[rel="shortcut icon"]'
      );
      if (existingIcon && originalFaviconHrefRef.current) {
        existingIcon.href = originalFaviconHrefRef.current;
      }
    };
  }, [slug, unreadPersonalCount, ambientUnreadCount, isTabHidden]);

  // Initial load + restore secret #host=<token> backup link + non-blocking background auto-join
  useEffect(() => {
    let candidateHostToken: string | undefined;
    if (typeof window !== "undefined" && window.location.hash.startsWith("#host=")) {
      try {
        const decoded = decodeURIComponent(window.location.hash.slice("#host=".length)).trim();
        if (decoded) candidateHostToken = decoded;
      } catch {
        // Malformed percent-encoding in hash; ignore cleanly without crashing room load.
      }
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`
      );
    }
    setStatus("loading");
    void syncViewFromServer({ autoJoin: true, candidateHostToken });
  }, [slug, syncViewFromServer]);

  const handleClaimHost = useCallback(async (silent = false) => {
    const creds = loadCacheCredentials(slug);
    if (!creds.hostToken) return;
    setClaimingHost(true);
    try {
      const res = await fetch(`/api/caches/${slug}/claim`, {
        method: "POST",
        headers: buildAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent) {
          showToast(apiMessage(data, ["Could not save host access.", "未能绑定主持人权限。"]));
        }
        return;
      }
      if (typeof data.hostToken === "string" && data.hostToken.trim()) {
        saveCacheCredentials(slug, { hostToken: data.hostToken.trim() });
      }
      if (data.view) {
        confirmRoomView(data.view as PublicCacheView, true);
      }
      if (data.claimed) {
        importedHostTokenSlugRef.current = null;
        showToast([
          "Host access saved to your account.",
          "主持人权限已永久绑定到你的账号。",
        ]);
        void auth.refreshAccount();
      }
    } catch {
      if (!silent) {
        showToast(["Network error saving host access.", "网络连接失败，未能绑定主持人权限。"]);
      }
    } finally {
      setClaimingHost(false);
    }
  }, [slug, buildAuthHeaders, confirmRoomView, showToast, auth]);

  // Automatically link an anonymous host's flock as soon as they sign in.
  // Skip auto-claim if the host token arrived from a #host= backup link so clicking a shared
  // backup link while signed in never silently transfers ownership without explicit action.
  useEffect(() => {
    if (!auth.user || !view?.isHost || view.hasOwner) return;
    if (importedHostTokenSlugRef.current === slug) return;
    const creds = loadCacheCredentials(slug);
    if (!creds.hostToken) return;
    const attemptKey = `${slug}:${auth.user.id}`;
    if (claimedAttemptKeyRef.current === attemptKey) return;
    claimedAttemptKeyRef.current = attemptKey;
    void handleClaimHost(true);
  }, [auth.user, view?.isHost, view?.hasOwner, slug, handleClaimHost]);

  const handleCopyBackupHostLink = useCallback(async () => {
    const creds = loadCacheCredentials(slug);
    if (!creds.hostToken || typeof window === "undefined") return;
    try {
      const url = `${window.location.origin}/${slug}#host=${encodeURIComponent(creds.hostToken)}`;
      await navigator.clipboard.writeText(url);
      setBackupLinkCopied(true);
      showToast([
        "Secret host backup link copied — keep it private.",
        "已复制私密主持人备份链接，请妥善保管。",
      ]);
      window.setTimeout(() => setBackupLinkCopied(false), 2400);
    } catch {
      showToast(["Could not copy backup link.", "未能复制备份链接。"]);
    }
  }, [slug, showToast]);

  // If the flock transitions from frozen -> unfrozen while viewer hasn't joined yet, auto-join in background
  useEffect(() => {
    if (!view) return;
    if (wasFrozenRef.current === true && !view.isFrozen && !view.me) {
      void ensureJoined();
    }
    wasFrozenRef.current = view.isFrozen;
  }, [view, ensureJoined]);

  const overlayOpen = status === "ready" && overlay !== null;
  const composeOpen = status === "ready" && overlay === "compose";
  useEffect(() => {
    if (!composeOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => {
      roomRef.current
        ?.querySelector<HTMLElement>("[data-compose-overlay] textarea")
        ?.focus({ preventScroll: true });
    }, 20);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
    };
  }, [composeOpen]);

  useEffect(() => {
    if (!overlayOpen && overlayTriggerRef.current) {
      overlayTriggerRef.current.focus({ preventScroll: true });
      overlayTriggerRef.current = null;
    }
  }, [overlayOpen]);

  const openOverlay = useCallback((next: RoomOverlay) => {
    if (!overlayTriggerRef.current && document.activeElement instanceof HTMLElement) {
      overlayTriggerRef.current = document.activeElement;
    }
    setOverlay(next);
  }, []);

  const closeOverlay = useCallback(() => {
    setOverlay(null);
  }, []);

  const queueRoomUpdate = useCallback(
    (
      apply: RoomUpdate,
      request: (confirmed: PublicCacheView) => Promise<PublicCacheView | null>
    ) => {
      roomRevisionRef.current++;
      pendingRoomUpdatesRef.current.push(apply);
      publishRoomView();

      const completion = roomQueueRef.current
        .catch(() => {})
        .then(async () => {
          let result: PublicCacheView | null = null;
          try {
            const confirmed = confirmedViewRef.current;
            result = confirmed ? await request(confirmed) : null;
          } catch {
            result = null;
          } finally {
            pendingRoomUpdatesRef.current.shift();
          }

          if (result) {
            confirmRoomView(result);
            if (!pendingRoomUpdatesRef.current.length && syncStateRef.current.pendingRefresh) {
              requestBackgroundSync(false);
            }
          } else {
            publishRoomView();
            if (!pendingRoomUpdatesRef.current.length) {
              requestBackgroundSync(true);
            }
          }
          return Boolean(result);
        });
      roomQueueRef.current = completion.then(
        () => {},
        () => {}
      );
      return completion;
    },
    [publishRoomView, confirmRoomView, requestBackgroundSync]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (lightbox) return;
        if (!avatarPickerOpen && !auth.signInModalOpen && !auth.upgradeModalOpen) {
          setOverlay(null);
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ".") {
        const hasRecaps =
          (view?.aiRecaps?.length ?? 0) > 0 ||
          Boolean(view?.pinnedAiSummary);
        if (view?.isHost || hasRecaps) {
          e.preventDefault();
          setSortMode((prev) => (prev === "recaps" ? "recent" : "recaps"));
          scrollToTopSmooth();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    avatarPickerOpen,
    lightbox,
    auth.signInModalOpen,
    auth.upgradeModalOpen,
    view?.isHost,
    view?.aiRecaps?.length,
    view?.pinnedAiSummary,
  ]);

  const writePost = useCallback(
    async (
      action: "create" | "edit" | "rename" | "avatar",
      body: {
        content?: string;
        parentId?: string | null;
        pollOptions?: string[];
        attachments?: SlotAttachment[];
        postId?: string;
        displayName?: string;
        avatarId?: string | null;
      }
    ): Promise<PostWriteResponse | null> => {
      const messages: Record<typeof action, Message> = {
        create: ["Could not publish post.", "未能发布帖子。"],
        edit: ["Could not save edits.", "未能保存修改。"],
        rename: ["Could not update display name.", "未能更新显示名称。"],
        avatar: ["Could not update avatar.", "未能更换头像。"],
      };
      const fallback = messages[action];
      try {
        const creating = action === "create";
        const res = await fetchWithTimeout(
          `/api/caches/${slug}/${creating ? "posts" : "slot"}`,
          {
            method: creating ? "POST" : "PUT",
            headers: { "Content-Type": "application/json", ...buildAuthHeaders() },
            body: JSON.stringify(body),
          },
          15_000
        );
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 403 && data?.code === "INVALID_AUTHOR_TOKEN") {
            clearCacheCredentialField(slug, "authorToken");
          }
          showToast(apiMessage(data, fallback));
          return null;
        }
        const result = data as PostWriteResponse;
        if (result.authorToken) saveCacheCredentials(slug, { authorToken: result.authorToken });
        return result;
      } catch {
        showToast(fallback);
        return null;
      }
    },
    [slug, buildAuthHeaders, showToast]
  );

  const uploadPendingScreenshots = useCallback(
    async (items: PendingScreenshot[]): Promise<SlotAttachment[] | null> => {
      if (items.length === 0) return [];
      const fallback: Message = ["Could not upload screenshot.", "未能上传截图。"];
      try {
        if (!loadCacheCredentials(slug).authorToken) {
          const joined = await ensureJoined();
          if (!joined && !loadCacheCredentials(slug).authorToken) {
            showToast(fallback);
            return null;
          }
        }
        const uploaded = await Promise.all(
          items.map(async (item) => {
            const form = new FormData();
            const ext = item.mime.split("/")[1] || "webp";
            form.append("file", item.blob, `screenshot.${ext}`);
            form.append("width", String(item.width));
            form.append("height", String(item.height));
            if (item.alt) form.append("alt", item.alt);

            const res = await fetchWithTimeout(
              `/api/caches/${slug}/media`,
              {
                method: "POST",
                headers: buildAuthHeaders(),
                body: form,
              },
              25_000
            );
            const data = await res.json();
            if (!res.ok || !data?.attachment) {
              throw apiMessage(data, fallback);
            }
            return data.attachment as SlotAttachment;
          })
        );
        return uploaded;
      } catch (err) {
        if (Array.isArray(err) && err.length === 2) {
          showToast(err as Message);
        } else {
          showToast(fallback);
        }
        return null;
      }
    },
    [slug, buildAuthHeaders, ensureJoined, showToast]
  );

  const handleCreatePost = useCallback(
    async (
      content: string,
      parentId: string | null,
      rawPollOptions?: string[],
      rawScreenshots?: PendingScreenshot[]
    ) => {
      const current = currentViewRef.current;
      const screenshots = rawScreenshots ?? [];
      if (
        !current ||
        current.isFrozen ||
        (!content.trim() && screenshots.length === 0) ||
        content.replace(/\r\n/g, "\n").length > MAX_POST_LENGTH ||
        postingRef.current
      ) {
        return false;
      }
      const parent = current.slots.find((slot) => slot.id === parentId);
      if (parentId && (!parent?.isPublished || parent.isHidden || parent.isMasked)) return false;

      const cleanPollOptions =
        !parentId && rawPollOptions ? sanitizePollOptions(rawPollOptions) : [];
      const hasPoll = cleanPollOptions.length >= MIN_POLL_OPTIONS;

      postingRef.current = true;
      setPosting(true);

      let uploadedAttachments: SlotAttachment[] = [];
      if (screenshots.length > 0) {
        const uploaded = await uploadPendingScreenshots(screenshots);
        if (!uploaded) {
          postingRef.current = false;
          setPosting(false);
          return false;
        }
        uploadedAttachments = uploaded;
      }

      const tempId = `${LOCAL_POST_PREFIX}${++nextLocalPostId.current}`;
      const baseMs = Date.now();
      const createdAt = new Date(baseMs).toISOString();
      const fallbackName = preferredName || (isZh ? "你" : "You");
      const optimisticSlot: PublicSlotView = {
        id: tempId,
        authorId: current.me?.slotId ?? tempId,
        content,
        originalContent: content,
        ...(uploadedAttachments.length > 0 ? { attachments: uploadedAttachments } : {}),
        parentId,
        editedAt: null,
        isPublished: true,
        contentLength: content.length,
        displayName: current.me?.displayName ?? fallbackName,
        colorId: current.me?.colorId ?? "slate",
        avatarId: current.me?.avatarId ?? (preferredAvatar || null),
        isMasked: false,
        isMine: true,
        isHost: current.me?.isHost ?? current.isHost,
        isAgent: current.me?.isAgent ?? false,
        isHidden: false,
        voteCount: 0,
        votedByMe: false,
        createdAt,
        updatedAt: createdAt,
      };

      const optimisticPollSlots: PublicSlotView[] = hasPoll
        ? cleanPollOptions.map((label, idx) => {
            const optContent = encodePollOption(label);
            const optIso = new Date(baseMs + idx + 1).toISOString();
            return {
              ...optimisticSlot,
              attachments: undefined,
              id: `${tempId}:opt:${idx}`,
              content: optContent,
              originalContent: optContent,
              contentLength: optContent.length,
              parentId: tempId,
              createdAt: optIso,
              updatedAt: optIso,
            };
          })
        : [];

      const posted = await queueRoomUpdate(
        (base) => {
          const decorate = (slot: PublicSlotView): PublicSlotView =>
            base.me
              ? {
                  ...slot,
                  authorId: base.me.slotId,
                  displayName: base.me.displayName,
                  colorId: base.me.colorId,
                  avatarId: base.me.avatarId ?? null,
                }
              : slot;
          return {
            ...base,
            slots: [
              ...base.slots,
              decorate(optimisticSlot),
              ...optimisticPollSlots.map(decorate),
            ],
          };
        },
        async (confirmed) => {
          const resolvedParentId = parentId
            ? localToServerIdRef.current.get(parentId) ?? parentId
            : null;
          if (resolvedParentId?.startsWith(LOCAL_POST_PREFIX)) return null;
          const result = await writePost("create", {
            content,
            parentId: resolvedParentId,
            pollOptions: hasPoll ? cleanPollOptions : undefined,
            attachments: uploadedAttachments.length > 0 ? uploadedAttachments : undefined,
            displayName: confirmed.me ? undefined : preferredName || undefined,
            avatarId: confirmed.me ? undefined : preferredAvatar || undefined,
          });
          if (!result) return null;
          if (result.postId) {
            seenPostIdsRef.current?.add(result.postId);
            postKeysRef.current.set(result.postId, tempId);
            localToServerIdRef.current.set(tempId, result.postId);
            if (hasPoll) {
              const serverOptions = result.view.slots
                .filter(
                  (s) => s.parentId === result.postId && isPollOptionContent(s.content)
                )
                .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
              serverOptions.forEach((optSlot, idx) => {
                localToServerIdRef.current.set(`${tempId}:opt:${idx}`, optSlot.id);
              });
            }
          }
          return result.view;
        }
      );
      postingRef.current = false;
      setPosting(false);
      return posted;
    },
    [preferredName, preferredAvatar, isZh, queueRoomUpdate, writePost, uploadPendingScreenshots]
  );

  const submitRootPost = useCallback(
    (content: string, pollOptions?: string[], screenshots?: PendingScreenshot[]) =>
      handleCreatePost(content, null, pollOptions, screenshots),
    [handleCreatePost]
  );

  const submitModalPost = useCallback(
    async (content: string, pollOptions?: string[], screenshots?: PendingScreenshot[]) => {
      const ok = await handleCreatePost(content, null, pollOptions, screenshots);
      if (ok) setOverlay(null);
      return ok;
    },
    [handleCreatePost]
  );

  const openThread = useCallback(
    (postId: string) => {
      const resolvedId = localToServerIdRef.current.get(postId) ?? postId;
      if (!resolvedId || resolvedId.startsWith(LOCAL_POST_PREFIX)) return;
      flushBufferedView(false);
      setFocusedPostId(resolvedId);
      setShowAllAncestors(false);
      setReplyingTo(null);
      setCopiedThreadUrl(false);
      if (typeof window !== "undefined") {
        const targetPath = buildThreadPath(slug, resolvedId);
        if (window.location.pathname !== targetPath || window.location.search) {
          window.history.pushState({ focusedPostId: resolvedId }, "", targetPath);
        }
      }
      scrollToTopSmooth();
    },
    [slug, flushBufferedView]
  );

  const closeThread = useCallback(() => {
    setFocusedPostId(null);
    setShowAllAncestors(false);
    setReplyingTo(null);
    setCopiedThreadUrl(false);
    if (typeof window !== "undefined") {
      const roomPath = `/${slug}`;
      if (window.location.pathname !== roomPath || window.location.search) {
        window.history.pushState({ focusedPostId: null }, "", roomPath);
      }
    }
  }, [slug]);

  useEffect(() => {
    focusedPostIdRef.current = focusedPostId;
    setFocusedReplyContent("");
    setFocusedReplyScreenshots((prev) => {
      for (const shot of prev) URL.revokeObjectURL(shot.previewUrl);
      return [];
    });
  }, [focusedPostId]);

  const handleFilterAuthor = useCallback(
    (authorKey: string) => {
      if (focusedPostIdRef.current) {
        closeThread();
      }
      setSelectedAuthorId((current) => (current === authorKey ? null : authorKey));
      scrollToTopSmooth();
    },
    [closeThread]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!initialThreadId) {
      const fromUrl = parseThreadIdFromLocation(
        window.location.pathname,
        window.location.search,
        slug
      );
      if (fromUrl) setFocusedPostId(fromUrl);
    }
    const handlePopState = () => {
      const nextThreadId = parseThreadIdFromLocation(
        window.location.pathname,
        window.location.search,
        slug
      );
      setFocusedPostId(nextThreadId);
      setShowAllAncestors(false);
      setReplyingTo(null);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [slug, initialThreadId]);

  useEffect(() => {
    if (!copiedThreadUrl) return;
    const timer = window.setTimeout(() => setCopiedThreadUrl(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedThreadUrl]);

  const handleCopyFocusedThreadUrl = useCallback(async () => {
    if (!focusedPostId) return;
    const path = buildThreadPath(slug, focusedPostId);
    const fullUrl =
      typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedThreadUrl(true);
      showToast(["Thread link copied", "已复制子讨论链接"]);
    } catch {
      showToast(["Could not copy link.", "未能复制链接。"]);
    }
  }, [focusedPostId, slug, showToast]);

  const submitReply = async (
    reply: ReplyDraft,
    focusParentAfter = false
  ): Promise<boolean> => {
    if (postingRef.current) return false;
    setReplyingTo(null);
    const ok = await handleCreatePost(reply.content, reply.postId, undefined, reply.screenshots);
    if (ok) {
      for (const shot of reply.screenshots) {
        URL.revokeObjectURL(shot.previewUrl);
      }
      if (focusParentAfter) {
        openThread(reply.postId);
      }
      return true;
    }
    setReplyingTo((current) => current ?? reply);
    return false;
  };

  const submitFocusedReply = async (parentPostId: string): Promise<boolean> => {
    if (postingRef.current) return false;
    const content = focusedReplyContent;
    const screenshots = focusedReplyScreenshots;
    if (!content.trim() && screenshots.length === 0) return false;
    setFocusedReplyContent("");
    setFocusedReplyScreenshots([]);
    const ok = await handleCreatePost(content, parentPostId, undefined, screenshots);
    if (ok) {
      for (const shot of screenshots) {
        URL.revokeObjectURL(shot.previewUrl);
      }
      return true;
    }
    setFocusedReplyContent((curr) => curr || content);
    setFocusedReplyScreenshots((curr) => (curr.length > 0 ? curr : screenshots));
    return false;
  };

  const handleAddFocusedReplyFiles = useCallback(
    async (files: File[]) => {
      const remaining = MAX_ATTACHMENTS_PER_POST - focusedReplyScreenshots.length;
      if (remaining <= 0) {
        showToast([
          `Up to ${MAX_ATTACHMENTS_PER_POST} screenshots per reply.`,
          `每条回复最多附加 ${MAX_ATTACHMENTS_PER_POST} 张截图。`,
        ]);
        return;
      }
      const compressed: PendingScreenshot[] = [];
      for (const file of files.slice(0, remaining)) {
        try {
          compressed.push(await compressScreenshot(file));
        } catch (err) {
          showToast([
            err instanceof Error ? err.message : "Could not process screenshot.",
            "无法处理这张截图，请换一张重试。",
          ]);
        }
      }
      if (compressed.length === 0) return;
      setFocusedReplyScreenshots((curr) =>
        [...curr, ...compressed].slice(0, MAX_ATTACHMENTS_PER_POST)
      );
    },
    [focusedReplyScreenshots.length, showToast]
  );

  const handleRemoveFocusedReplyScreenshot = useCallback((localId: string) => {
    setFocusedReplyScreenshots((curr) => {
      const target = curr.find((item) => item.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return curr.filter((item) => item.localId !== localId);
    });
  }, []);

  const handleSaveRedline = useCallback(
    (postId: string, content: string) => {
      const current = currentViewRef.current;
      const post = current?.slots.find((slot) => slot.id === postId);
      if (
        current?.isFrozen ||
        !post?.isMine ||
        !post.isPublished ||
        content.replace(/\r\n/g, "\n").length > MAX_POST_LENGTH
      ) {
        return Promise.resolve(false);
      }
      const editedAt = new Date().toISOString();
      return queueRoomUpdate(
        (base) => ({
          ...base,
          slots: base.slots.map((slot) =>
            slot.id === postId
              ? {
                  ...slot,
                  originalContent: slot.originalContent ?? slot.content,
                  content,
                  contentLength: content.length,
                  editedAt,
                  updatedAt: editedAt,
                }
              : slot
          ),
        }),
        async () => {
          const resolvedPostId = localToServerIdRef.current.get(postId) ?? postId;
          if (resolvedPostId.startsWith(LOCAL_POST_PREFIX)) return null;
          return (await writePost("edit", { postId: resolvedPostId, content }))?.view ?? null;
        }
      );
    },
    [queueRoomUpdate, writePost]
  );

  const handleNameSave = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const displayName = nameInput?.replace(/\s+/g, " ").trim();
    setNameInput(null);
    const current = currentViewRef.current;
    if (!current || !displayName) return;
    if (current.isFrozen) {
      showToast([
        "This flock is locked (read-only).",
        "此快闪群已锁定，当前为只读模式。",
      ]);
      return;
    }
    if (displayName === current.me?.displayName) return;
    void queueRoomUpdate(
      (base) => ({
        ...base,
        me: base.me ? { ...base.me, displayName } : {
          slotId: base.mySlotId ?? "",
          displayName,
          colorId: "slate",
          isHost: base.isHost,
          isAgent: false,
        },
        slots: base.slots.map((slot) => {
          const voters =
            base.me && slot.voters?.some((v) => v.authorId === base.me?.slotId)
              ? slot.voters.map((v) =>
                  v.authorId === base.me?.slotId ? { ...v, displayName } : v
                )
              : slot.voters;
          if (!slot.isMine && voters === slot.voters) return slot;
          return {
            ...slot,
            ...(slot.isMine ? { displayName } : {}),
            ...(voters !== slot.voters ? { voters } : {}),
          };
        }),
      }),
      async () => {
        const result = await writePost("rename", { displayName });
        if (!result) return null;
        const savedName = result.view.me?.displayName ?? displayName;
        savePreferredName(savedName);
        setPreferredName(savedName);
        if (auth.user) {
          void auth.updateProfile({ displayName: savedName });
          showToast(["Updated profile & flock name.", "已同步更新账号与群内昵称。"]);
        } else {
          showToast(["Display name updated.", "群内昵称已更新。"]);
        }
        return result.view;
      }
    );
  };

  const handleSelectAvatar = (avatarId: string, opts?: { close?: boolean }) => {
    if (opts?.close) setAvatarPickerOpen(false);
    const current = currentViewRef.current;
    if (!current || current.isFrozen) {
      showToast([
        "This flock is locked (read-only).",
        "此快闪群已锁定，当前为只读模式。",
      ]);
      return;
    }
    savePreferredAvatar(avatarId);
    setPreferredAvatar(avatarId);
    if (avatarId === current.me?.avatarId) return;
    void queueRoomUpdate(
      (base) => ({
        ...base,
        me: base.me
          ? { ...base.me, avatarId }
          : {
              slotId: base.mySlotId ?? "",
              displayName: preferredName || (isZh ? "你" : "You"),
              colorId: "slate",
              avatarId,
              isHost: base.isHost,
              isAgent: false,
            },
        slots: base.slots.map((slot) => {
          const voters =
            base.me && slot.voters?.some((v) => v.authorId === base.me?.slotId)
              ? slot.voters.map((v) =>
                  v.authorId === base.me?.slotId ? { ...v, avatarId } : v
                )
              : slot.voters;
          if (!slot.isMine && voters === slot.voters) return slot;
          return {
            ...slot,
            ...(slot.isMine ? { avatarId } : {}),
            ...(voters !== slot.voters ? { voters } : {}),
          };
        }),
      }),
      async () => {
        const result = await writePost("avatar", { avatarId });
        if (!result) return null;
        const savedAvatar = result.view.me?.avatarId ?? avatarId;
        if (savedAvatar) {
          savePreferredAvatar(savedAvatar);
          setPreferredAvatar(savedAvatar);
          if (auth.user) {
            void auth.updateProfile({ avatarId: savedAvatar });
          }
        }
        return result.view;
      }
    );
  };

  const handleToggleVote = useCallback(
    (targetSlotId: string) => {
      const current = currentViewRef.current;
      const target = current?.slots.find((slot) => slot.id === targetSlotId);
      if (!current || !target || target.isHidden || current.isFrozen) return;
      const isPollOption = Boolean(target.parentId && isPollOptionContent(target.content));
      if (isPollOption && !current.votingEnabled) {
        showToast(["Polls are paused by the host.", ZH_API_ERRORS.VOTING_DISABLED]);
        return;
      }

      const votedByMe = !target.votedByMe;

      void queueRoomUpdate(
        (base) => {
          const slot = base.slots.find((item) => item.id === targetSlotId);
          if (!slot || slot.votedByMe === votedByMe) return base;
          const delta = votedByMe ? 1 : -1;
          const siblingToClear =
            votedByMe && slot.parentId && isPollOptionContent(slot.content)
              ? base.slots.find(
                  (item) =>
                    item.id !== targetSlotId &&
                    item.parentId === slot.parentId &&
                    !item.isHidden &&
                    isPollOptionContent(item.content) &&
                    item.votedByMe
                )?.id ?? null
              : null;
          const netVotesDelta = siblingToClear ? 0 : delta;
          const nowVoteIso = new Date().toISOString();
          const myVoter: PublicVoter | null = base.me
            ? {
                authorId: base.me.slotId,
                displayName: base.me.displayName,
                colorId: base.me.colorId,
                avatarId: base.me.avatarId ?? null,
                isAgent: base.me.isAgent,
                votedAt: nowVoteIso,
              }
            : null;
          const patchVoters = (existing: PublicVoter[] | undefined, add: boolean): PublicVoter[] => {
            const filtered = myVoter
              ? (existing ?? []).filter((v) => v.authorId !== myVoter.authorId)
              : [...(existing ?? [])];
            if (add && myVoter) {
              return [myVoter, ...filtered].slice(0, MAX_SLOT_VOTERS);
            }
            return filtered;
          };
          const patchVoteAts = (existing: string[] | undefined, add: boolean): string[] | undefined => {
            if (add) {
              return [nowVoteIso, ...(existing ?? [])].slice(0, 32);
            }
            if (!existing || existing.length === 0) return existing;
            return existing.slice(1);
          };
          return {
            ...base,
            myVotesUsed: Math.max(0, base.myVotesUsed + netVotesDelta),
            slots: base.slots.map((item) => {
              if (item.id === targetSlotId) {
                return {
                  ...item,
                  votedByMe,
                  voteCount: Math.max(0, item.voteCount + delta),
                  voters: patchVoters(item.voters, votedByMe),
                  recentVoteAts: patchVoteAts(item.recentVoteAts, votedByMe),
                };
              }
              if (siblingToClear && item.id === siblingToClear) {
                return {
                  ...item,
                  votedByMe: false,
                  voteCount: Math.max(0, item.voteCount - 1),
                  voters: patchVoters(item.voters, false),
                  recentVoteAts: patchVoteAts(item.recentVoteAts, false),
                };
              }
              return item;
            }),
          };
        },
        async (confirmed) => {
          const resolvedTargetId = localToServerIdRef.current.get(targetSlotId) ?? targetSlotId;
          if (resolvedTargetId.startsWith(LOCAL_POST_PREFIX)) return null;
          if (
            confirmed.slots.find((slot) => slot.id === resolvedTargetId)?.votedByMe === votedByMe
          ) {
            return confirmed;
          }
          if (!confirmed.mySlotId) {
            const joined = await ensureJoined();
            if (!joined) {
              showToast(["Join the flock first.", "请先加入快闪群。"]);
              return null;
            }
          }
          try {
            const res = await fetchWithTimeout(
              `/api/caches/${slug}/vote`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...buildAuthHeaders(),
                },
                body: JSON.stringify({ targetSlotId: resolvedTargetId }),
              },
              10_000
            );
            const data = await res.json();
            if (!res.ok) {
              if (res.status === 403 && data?.code === "INVALID_AUTHOR_TOKEN") {
                clearCacheCredentialField(slug, "authorToken");
              }
              showToast(apiMessage(data, ["Could not update vote.", "未能更新投票。"]));
              return null;
            }
            return data.view as PublicCacheView;
          } catch {
            showToast(["Network error while voting.", "网络连接失败，未能更新投票。"]);
            return null;
          }
        }
      );
    },
    [slug, buildAuthHeaders, ensureJoined, queueRoomUpdate, showToast]
  );

  const handleHostPatch = useCallback(
    (patch: HostPatchInput) => {
      if (!currentViewRef.current?.isHost) return Promise.resolve(false);
      const sequence = ++hostSeqRef.current;
      return queueRoomUpdate(
        (base) => applyHostPatch(base, patch),
        async () => {
          const resolvedHideId = patch.hideSlotId
            ? localToServerIdRef.current.get(patch.hideSlotId) ?? patch.hideSlotId
            : undefined;
          const resolvedUnhideId = patch.unhideSlotId
            ? localToServerIdRef.current.get(patch.unhideSlotId) ?? patch.unhideSlotId
            : undefined;
          if (
            resolvedHideId?.startsWith(LOCAL_POST_PREFIX) ||
            resolvedUnhideId?.startsWith(LOCAL_POST_PREFIX)
          ) {
            return null;
          }
          const outboundPatch: HostPatchInput = {
            ...patch,
            ...(resolvedHideId !== undefined ? { hideSlotId: resolvedHideId } : {}),
            ...(resolvedUnhideId !== undefined ? { unhideSlotId: resolvedUnhideId } : {}),
          };
          try {
            const res = await fetchWithTimeout(
              `/api/caches/${slug}/host`,
              {
                method: "PATCH",
                headers: {
                  "Content-Type": "application/json",
                  ...buildAuthHeaders(),
                },
                body: JSON.stringify(outboundPatch),
              },
              12_000
            );
            const data = await res.json();
            if (!res.ok) {
              if (data?.code === "PRO_REQUIRED") {
                auth.openUpgradeModal("lifespan");
              }
              showToast(apiMessage(data, ["Host update failed.", "未能更新主持人设置。"]));
              return null;
            }
            if (patch.pin !== undefined) {
              if (patch.pin) {
                saveCacheCredentials(slug, { pin: patch.pin });
                showToast(["PIN updated.", "访问口令已更新。"]);
              } else {
                clearCachePin(slug);
                showToast(["PIN removed.", "访问口令已移除。"]);
              }
            } else if (patch.extendHours !== undefined || patch.ttlHours !== undefined) {
              showToast(["Lifespan extended.", "快闪群有效期已延长。"]);
            } else if (sequence === hostSeqRef.current) {
              if (patch.isFrozen !== undefined) {
                showToast(
                  patch.isFrozen
                    ? ["Flock locked (read-only).", "快闪群已锁定（只读）。"]
                    : ["Flock unlocked.", "快闪群已解锁。"]
                );
              } else if (patch.votingEnabled !== undefined) {
                showToast(
                  patch.votingEnabled
                    ? ["Polls enabled.", "已开启投票。"]
                    : ["Polls paused (likes still work).", "已暂停投票（点赞不受影响）。"]
                );
              } else if (patch.prompt !== undefined) {
                showToast(["Topic updated.", "话题已更新。"]);
              } else if (patch.pinnedAiSummary !== undefined) {
                showToast(
                  patch.pinnedAiSummary
                    ? ["AI recaps updated.", "AI 摘要已更新。"]
                    : ["AI recaps cleared.", "已清除 AI 摘要。"]
                );
              }
            }

            const confirmed = data.view as PublicCacheView;
            if (patch.pinnedAiSummary !== undefined || patch.hideSlotId) {
              lastPinnedKeyRef.current = confirmed.pinnedAiSummary
                ? getRecapKey(confirmed.pinnedAiSummary)
                : null;
            }
            return confirmed;
          } catch {
            showToast(["Network error updating settings.", "网络连接失败，未能更新设置。"]);
            return null;
          }
        }
      );
    },
    [slug, auth, buildAuthHeaders, queueRoomUpdate, showToast]
  );

  const handleDeleteFlock = async (): Promise<boolean> => {
    if (!currentViewRef.current?.isHost) return false;
    try {
      const res = await fetch(`/api/caches/${slug}/host`, {
        method: "DELETE",
        headers: buildAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(apiMessage(data, ["Could not delete flock.", "未能删除此快闪群。"]));
        return false;
      }
      clearCacheCredentials(slug);
      setOverlay(null);
      showToast(["Flock deleted.", "快闪群已删除。"]);
      router.push("/");
      return true;
    } catch {
      showToast(["Network error deleting flock.", "网络连接失败，未能删除此快闪群。"]);
      return false;
    }
  };

  const handleRunAi = async (
    mode: AiOrganizeMode,
    customPrompt: string
  ) => {
    if (!currentViewRef.current?.isHost) {
      setAiError(["Only the host can generate AI Recaps.", "仅主持人可以生成 AI 摘要。"]);
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      await roomQueueRef.current;

      const hostSequence = hostSeqRef.current;
      const res = await fetch(`/api/caches/${slug}/ai`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ mode, customPrompt, pinResult: true, locale }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.code === "AI_LIMIT_REACHED") {
          auth.openUpgradeModal("ai");
        }
        setAiError(apiMessage(data, ["AI Recap failed.", "AI 摘要生成失败。"]));
        return;
      }
      if (data.pinned && data.view?.pinnedAiSummary) {
        const confirmed = confirmedViewRef.current;
        if (confirmed && hostSequence === hostSeqRef.current) {
          const pinnedAiSummary = data.view.pinnedAiSummary as PinnedAiSummary;
          const aiRecaps = (data.view.aiRecaps as PinnedAiSummary[] | undefined) ?? unpackAiRecaps(pinnedAiSummary);
          lastPinnedKeyRef.current = getRecapKey(pinnedAiSummary);
          confirmRoomView({
            ...confirmed,
            pinnedAiSummary,
            aiRecaps,
            aiCallsUsed: data.view.aiCallsUsed ?? confirmed.aiCallsUsed,
            aiCallsLimit: data.view.aiCallsLimit !== undefined ? data.view.aiCallsLimit : confirmed.aiCallsLimit,
          });
        }
        setShowAiGenerator(false);
        setSortMode("recaps");
        showToast(["AI recap published for everyone.", "AI 摘要已公开发布，所有人可见。"]);
      } else {
        const confirmed = confirmedViewRef.current;
        if (confirmed && typeof data.view?.aiCallsUsed === "number") {
          confirmRoomView({
            ...confirmed,
            aiCallsUsed: data.view.aiCallsUsed,
            aiCallsLimit: data.view.aiCallsLimit !== undefined ? data.view.aiCallsLimit : confirmed.aiCallsLimit,
          });
        }
      }
    } catch {
      setAiError(["Network error running AI Recap.", "网络连接失败，未能生成 AI 摘要。"]);
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreateFreshCache = async () => {
    setClaimingEmpty(true);
    try {
      const preferredName = loadPreferredName();
      const preferredAvatar = loadPreferredAvatar();
      const res = await fetch("/api/caches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          displayName: preferredName || undefined,
          avatarId: preferredAvatar || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data?.code === "SLUG_TAKEN") {
          setClaimingEmpty(false);
          await syncViewFromServer({ autoJoin: true });
          return;
        }
        showToast(apiMessage(data, ["Could not create flock.", "未能创建快闪群。"]));
        setClaimingEmpty(false);
        return;
      }
      saveCacheCredentials(data.slug, {
        hostToken: data.hostToken,
        authorToken: data.authorToken,
      });
      if (data.slug === slug && data.view) {
        confirmRoomView(data.view as PublicCacheView, true);
        setStatus("ready");
        setClaimingEmpty(false);
        return;
      }
      router.push(`/${data.slug}`);
    } catch {
      showToast(["Network error creating flock.", "网络连接失败，未能创建快闪群。"]);
      setClaimingEmpty(false);
    }
  };

  const handlePinSubmit = async (pin: string) => {
    setPinLoading(true);
    setPinError(false);
    await syncViewFromServer({ overridePin: pin, autoJoin: true });
    setPinLoading(false);
  };

  const handleCopySlugLink = async () => {
    try {
      const url = `${window.location.origin}/${slug}`;
      await navigator.clipboard.writeText(url);
      setCopiedSlug(true);
      showToast(["Link copied!", "链接已复制！"]);
      setTimeout(() => setCopiedSlug(false), 1600);
    } catch {
      // ignore
    }
  };

  const openComposeModal = () => {
    openOverlay("compose");
  };

  const handleToggleAiPanel = () => {
    const hasRecaps =
      (view?.aiRecaps?.length ?? 0) > 0 || Boolean(view?.pinnedAiSummary);
    if (!view?.isHost && !hasRecaps) return;
    if (focusedPostId) closeThread();
    setMobileSearchOpen(false);
    if (sortMode === "recaps") {
      if (view?.isHost && hasRecaps) {
        setShowAiGenerator((v) => !v);
      }
      scrollToTopSmooth();
      return;
    }
    handleSortChange("recaps");
    scrollToTopSmooth();
  };

  const handleSaveInlinePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditingPromptInline(false);
    if (!view || inlinePromptDraft === view.prompt) return;
    await handleHostPatch({ prompt: inlinePromptDraft });
  };

  const publishedPosts = useMemo(
    () => view?.slots.filter((slot) => slot.isPublished && (view.isHost || !slot.isHidden)) ?? [],
    [view]
  );
  const roomMentions = useMemo(
    () => buildRoomMentions(view?.slots ?? [], view?.me),
    [view]
  );
  const postsById = useMemo(() => new Map(publishedPosts.map((slot) => [slot.id, slot])), [publishedPosts]);
  const { threads } = useMemo(() => groupThreads(publishedPosts, postsById), [publishedPosts, postsById]);
  const replyCounts = useMemo(
    () => countDescendantReplies(publishedPosts, isPollOptionContent),
    [publishedPosts]
  );
  const focusedThread = useMemo(
    () =>
      focusedPostId
        ? buildFocusedThread(focusedPostId, publishedPosts, isPollOptionContent)
        : null,
    [focusedPostId, publishedPosts]
  );

  const resolveLiveAgentStatus = useCallback(
    (slot: PublicSlotView | undefined): PublicSlotView["agentStatus"] | null => {
      if (!slot || !view || view.isFrozen || !slot.agentStatus) return null;
      if (slot.agentStatusExpiresAt) {
        const expiryMs = Date.parse(slot.agentStatusExpiresAt);
        if (!Number.isNaN(expiryMs) && expiryMs <= clockMs) {
          return null;
        }
      }
      return slot.agentStatus;
    },
    [view, clockMs]
  );

  const participants = useMemo(() => {
    if (!view) return [];
    const byAuthor = new Map<string, {
      authorId: string;
      displayName: string;
      colorId: PublicSlotView["colorId"];
      avatarId: string | null;
      isAgent: boolean;
      agentStatus?: PublicSlotView["agentStatus"];
      isHost: boolean;
      isMine: boolean;
      postCount: number;
      lastActiveMs: number;
      justActive: boolean;
    }>();

    for (const slot of view.slots) {
      if (!view.isHost && slot.isHidden) continue;
      const authorId = slot.authorId ?? slot.id;
      const activeMs = Date.parse(slot.updatedAt || slot.createdAt) || 0;
      const key = postKeysRef.current.get(slot.id) ?? slot.id;
      const isPopping = poppingIds.has(key);
      const isCountablePost =
        slot.isPublished && !slot.isHidden && !isPollOptionContent(slot.content);
      const liveAgentStatus = resolveLiveAgentStatus(slot) ?? undefined;
      const existing = byAuthor.get(authorId);

      if (!existing) {
        byAuthor.set(authorId, {
          authorId,
          displayName: slot.displayName,
          colorId: slot.colorId,
          avatarId: slot.avatarId ?? null,
          isAgent: slot.isAgent,
          agentStatus: liveAgentStatus,
          isHost: slot.isHost,
          isMine: slot.isMine,
          postCount: isCountablePost ? 1 : 0,
          lastActiveMs: activeMs,
          justActive: isPopping,
        });
      } else {
        if (isCountablePost) existing.postCount += 1;
        existing.lastActiveMs = Math.max(existing.lastActiveMs, activeMs);
        existing.avatarId = existing.avatarId ?? slot.avatarId ?? null;
        existing.isHost = existing.isHost || slot.isHost;
        existing.isAgent = existing.isAgent || slot.isAgent;
        if (liveAgentStatus === "thinking") {
          existing.agentStatus = "thinking";
        } else if (liveAgentStatus === "listening" && existing.agentStatus !== "thinking") {
          existing.agentStatus = "listening";
        }
        existing.isMine = existing.isMine || slot.isMine;
        existing.justActive = existing.justActive || isPopping;
      }
    }

    if (view.me && !byAuthor.has(view.me.slotId)) {
      byAuthor.set(view.me.slotId, {
        authorId: view.me.slotId,
        displayName: view.me.displayName,
        colorId: view.me.colorId,
        avatarId: view.me.avatarId ?? null,
        isAgent: view.me.isAgent,
        isHost: view.me.isHost,
        isMine: true,
        postCount: 0,
        lastActiveMs: Date.now(),
        justActive: false,
      });
    }

    return [...byAuthor.values()].sort((a, b) => {
      if (a.justActive !== b.justActive) return a.justActive ? -1 : 1;
      return b.lastActiveMs - a.lastActiveMs;
    });
  }, [view, poppingIds, resolveLiveAgentStatus]);

  const mentionCandidates = useMemo<MentionCandidate[]>(
    () =>
      participants.map((p) => ({
        authorId: p.authorId,
        displayName: p.displayName,
        colorId: p.colorId,
        avatarId: p.avatarId,
        isAgent: p.isAgent,
        agentStatus: p.agentStatus,
        isHost: p.isHost,
        isMine: p.isMine,
        lastActiveMs: p.lastActiveMs,
      })),
    [participants]
  );

  const qrPortalOriginRef = useRef<HTMLButtonElement | null>(null);
  const membersCardRef = useRef<HTMLDivElement | null>(null);
  const knownParticipantIdsRef = useRef<Set<string> | null>(null);
  const portalTimersRef = useRef<number[]>([]);
  const portalSeqRef = useRef(0);
  const [portalFlights, setPortalFlights] = useState<PortalFlight[]>([]);
  const [portalPulseKey, setPortalPulseKey] = useState(0);
  const [latestPortalJoiner, setLatestPortalJoiner] = useState<PortalJoinEvent | null>(null);
  const [inFlightMemberIds, setInFlightMemberIds] = useState<Set<string>>(() => new Set());
  const [landedMemberIds, setLandedMemberIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    knownParticipantIdsRef.current = null;
    portalTimersRef.current.forEach((id) => window.clearTimeout(id));
    portalTimersRef.current = [];
    setPortalFlights([]);
    setLatestPortalJoiner(null);
    setInFlightMemberIds(new Set());
    setLandedMemberIds(new Set());
    return () => {
      portalTimersRef.current.forEach((id) => window.clearTimeout(id));
      portalTimersRef.current = [];
    };
  }, [slug]);

  useEffect(() => {
    if (!joinSoundEnabled) return;
    return installJoinSoundUnlockListeners();
  }, [joinSoundEnabled]);

  useEffect(() => {
    if (!view || view.slug !== slug) return;
    if (knownParticipantIdsRef.current === null) {
      knownParticipantIdsRef.current = new Set(participants.map((p) => p.authorId));
      return;
    }

    const newJoiners = participants.filter((p) => !knownParticipantIdsRef.current!.has(p.authorId));
    if (newJoiners.length === 0) return;

    for (const joiner of newJoiners) {
      knownParticipantIdsRef.current.add(joiner.authorId);
    }

    const scheduleTimer = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        portalTimersRef.current = portalTimersRef.current.filter((t) => t !== id);
        fn();
      }, ms);
      portalTimersRef.current.push(id);
    };

    const reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

    newJoiners.slice(0, 6).forEach((joiner, idx) => {
      const colorHex = getAuthorColor(joiner.colorId).hex;
      const eventId = `portal-${++portalSeqRef.current}-${joiner.authorId}`;
      const event: PortalJoinEvent = {
        eventId,
        authorId: joiner.authorId,
        displayName: joiner.displayName,
        avatarId: joiner.avatarId,
        isAgent: joiner.isAgent,
        colorHex,
      };

      scheduleTimer(() => {
        if (joinSoundEnabledRef.current) {
          void playJoinSound({ burstIndex: idx, isAgent: joiner.isAgent });
        }
        setLatestPortalJoiner(event);
        setPortalPulseKey((k) => k + 1);
        scheduleTimer(() => {
          setLatestPortalJoiner((curr) => (curr?.eventId === eventId ? null : curr));
        }, 2200);

        if (reducedMotion) {
          setLandedMemberIds((prev) => {
            const next = new Set(prev);
            next.add(joiner.authorId);
            return next;
          });
          scheduleTimer(() => {
            setLandedMemberIds((prev) => {
              const next = new Set(prev);
              next.delete(joiner.authorId);
              return next;
            });
          }, 950);
          return;
        }

        const qrRect = qrPortalOriginRef.current?.getBoundingClientRect();
        if (!qrRect || qrRect.width === 0 || qrRect.height === 0) {
          return;
        }

        const startX = qrRect.left + qrRect.width / 2;
        const startY = qrRect.top + qrRect.height / 2;

        const memberAvatars = membersCardRef.current
          ? Array.from(membersCardRef.current.querySelectorAll<HTMLElement>("[data-member-avatar]"))
          : [];
        const targetEl = memberAvatars.find((el) => el.dataset.memberAvatar === joiner.authorId);
        const membersRect = membersCardRef.current?.getBoundingClientRect();

        let targetX = startX;
        let targetY = startY + 190;
        if (targetEl) {
          const rect = targetEl.getBoundingClientRect();
          targetX = rect.left + rect.width / 2;
          targetY = rect.top + rect.height / 2;
        } else if (membersRect && membersRect.width > 0) {
          targetX = membersRect.left + 32;
          targetY = membersRect.top + 68;
        }

        const maxVisibleY = Math.max(startY + 90, window.innerHeight - 28);
        const clampedTargetY = Math.min(Math.max(targetY, startY + 48), maxVisibleY);

        const flight: PortalFlight = {
          ...event,
          startX,
          startY,
          dx: targetX - startX,
          dy: clampedTargetY - startY,
        };

        setInFlightMemberIds((prev) => {
          const next = new Set(prev);
          next.add(joiner.authorId);
          return next;
        });
        setPortalFlights((prev) => [...prev, flight]);

        scheduleTimer(() => {
          setInFlightMemberIds((prev) => {
            const next = new Set(prev);
            next.delete(joiner.authorId);
            return next;
          });
          setLandedMemberIds((prev) => {
            const next = new Set(prev);
            next.add(joiner.authorId);
            return next;
          });
        }, 860);

        scheduleTimer(() => {
          setPortalFlights((prev) => prev.filter((item) => item.eventId !== eventId));
        }, 1180);

        scheduleTimer(() => {
          setLandedMemberIds((prev) => {
            const next = new Set(prev);
            next.delete(joiner.authorId);
            return next;
          });
        }, 1780);
      }, idx * 220);
    });
  }, [participants, view, slug]);

  const activeAuthorFilter = useMemo(
    () => (selectedAuthorId && participants.some((p) => p.authorId === selectedAuthorId) ? selectedAuthorId : null),
    [participants, selectedAuthorId]
  );

  const handleSetFlockMode = useCallback(
    (next: boolean) => {
      flockModeRef.current = next;
      setFlockMode(next);
      if (next) {
        flushBufferedView(false);
      }
      if (typeof window === "undefined") return;
      try {
        const url = new URL(window.location.href);
        if (next) {
          url.searchParams.set("view", "flock");
        } else {
          url.searchParams.delete("view");
        }
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${url.search}${url.hash}`
        );
      } catch {
        // Ignore history API restrictions
      }
    },
    [flushBufferedView]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("view") === "flock" && !initialThreadId) {
        flockModeRef.current = true;
        setFlockMode(true);
        flushBufferedView(false);
      }
    } catch {
      // Ignore malformed query string
    }
  }, [initialThreadId, flushBufferedView]);

  const activeSort = sortMode;
  const handleSortChange = useCallback(
    (nextMode: SortMode) => {
      if (nextMode === sortMode) return;
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (!reducedMotion && threadSectionRefs.current.size > 0) {
        const snapshot = new Map<string, { top: number; bottom: number }>();
        threadSectionRefs.current.forEach((el, key) => {
          const rect = el.getBoundingClientRect();
          snapshot.set(key, { top: rect.top, bottom: rect.bottom });
        });
        pendingFlipRef.current = snapshot;
      } else {
        pendingFlipRef.current = null;
      }
      setSortMode(nextMode);
    },
    [sortMode]
  );

  const promptLinks = useMemo(
    () =>
      view?.prompt
        ? extractPostLinks(view.prompt, { currentSlug: slug, appHost })
        : { subFlocks: [], externalUrls: [] },
    [view?.prompt, slug, appHost]
  );

  const trackedLinksSummary = useMemo(() => {
    const subFlockSet = new Set<string>(promptLinks.subFlocks);
    const externalMap = new Map<string, (typeof promptLinks.externalUrls)[number]>();
    for (const item of promptLinks.externalUrls) {
      externalMap.set(item.url, item);
    }
    for (const post of publishedPosts) {
      if (isPollOptionContent(post.content) || !post.content) continue;
      const extracted = extractPostLinks(post.content, { currentSlug: slug, appHost });
      for (const s of extracted.subFlocks) subFlockSet.add(s);
      for (const ext of extracted.externalUrls) {
        if (!externalMap.has(ext.url)) externalMap.set(ext.url, ext);
      }
    }
    return {
      subFlocks: [...subFlockSet],
      externalUrls: [...externalMap.values()],
    };
  }, [promptLinks, publishedPosts, slug, appHost]);

  useEffect(() => {
    requestedPreviewSlugsRef.current.clear();
    setLinkPreviews({});
  }, [slug]);

  useEffect(() => {
    const missing = trackedLinksSummary.subFlocks.filter(
      (s) => !requestedPreviewSlugsRef.current.has(s)
    );
    if (missing.length === 0) return;

    const batch = missing.slice(0, 12);
    for (const s of batch) requestedPreviewSlugsRef.current.add(s);

    let cancelled = false;
    void fetch(`/api/caches/previews?slugs=${encodeURIComponent(batch.join(","))}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { previews?: FlockLinkPreview[] } | null) => {
        if (cancelled || !data?.previews) return;
        setLinkPreviews((prev) => {
          const next = { ...prev };
          for (const item of data.previews ?? []) {
            next[item.slug] = item;
          }
          return next;
        });
      })
      .catch(() => {
        for (const s of batch) requestedPreviewSlugsRef.current.delete(s);
      });

    return () => {
      cancelled = true;
    };
  }, [trackedLinksSummary.subFlocks]);

  const { mediaThreadCount, linksThreadCount } = useMemo(() => {
    let mediaCount = 0;
    let linksCount = 0;
    for (const thread of threads) {
      const entries = [thread.root, ...thread.replies];
      if (entries.some((entry) => (entry.attachments?.length ?? 0) > 0)) {
        mediaCount += 1;
      }
      if (
        entries.some(
          (entry) =>
            !isPollOptionContent(entry.content) &&
            hasPostLinks(entry.content, { currentSlug: slug, appHost })
        )
      ) {
        linksCount += 1;
      }
    }
    return { mediaThreadCount: mediaCount, linksThreadCount: linksCount };
  }, [threads, slug, appHost]);

  const visibleThreads = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase();
    const matches = (slot: PublicSlotView) => {
      if (slot.displayName.toLowerCase().includes(query)) return true;
      const body = isPollOptionContent(slot.content)
        ? decodePollOption(slot.content)
        : slot.content;
      if (body.toLowerCase().includes(query)) return true;
      if (slot.attachments?.some((att) => att.alt?.toLowerCase().includes(query))) return true;
      return false;
    };
    const matchesAuthor = (slot: PublicSlotView) =>
      !activeAuthorFilter || (slot.authorId ?? slot.id) === activeAuthorFilter;

    return threads.filter((thread) => {
      if (activeSort === "mine" && !thread.isMine) return false;
      if (activeSort === "media") {
        const hasMedia =
          (thread.root.attachments?.length ?? 0) > 0 ||
          thread.replies.some((reply) => (reply.attachments?.length ?? 0) > 0);
        if (!hasMedia) return false;
      }
      if (activeSort === "links") {
        const hasLinks =
          hasPostLinks(thread.root.content, { currentSlug: slug, appHost }) ||
          thread.replies.some(
            (reply) =>
              !isPollOptionContent(reply.content) &&
              hasPostLinks(reply.content, { currentSlug: slug, appHost })
          );
        if (!hasLinks) return false;
      }
      if (activeAuthorFilter && !matchesAuthor(thread.root) && !thread.replies.some(matchesAuthor)) {
        return false;
      }
      return (
        !query ||
        matches(thread.root) ||
        thread.pollOptions.some(matches) ||
        thread.replies.some(matches)
      );
    }).sort((a, b) => {
      if (activeSort === "votes" && a.topVotes !== b.topVotes) return b.topVotes - a.topVotes;
      return b.latestActivity - a.latestActivity;
    });
  }, [activeAuthorFilter, activeSort, deferredSearchQuery, threads, slug, appHost]);

  const unreadDividerIndex = useMemo(() => {
    if (
      !visitCutoffIso ||
      dividerDismissed ||
      activeSort !== "recent" ||
      deferredSearchQuery.trim() ||
      activeAuthorFilter ||
      visibleThreads.length < 2
    ) {
      return null;
    }
    const cutoffMs = Date.parse(visitCutoffIso);
    if (Number.isNaN(cutoffMs)) return null;

    let splitIdx = 0;
    let hasUnreadFromOthers = false;
    while (splitIdx < visibleThreads.length && visibleThreads[splitIdx].latestActivity > cutoffMs) {
      const thread = visibleThreads[splitIdx];
      const entries = [thread.root, ...thread.replies];
      if (
        entries.some((entry) => {
          if (entry.isMine || entry.isHidden) return false;
          const ts = Date.parse(entry.updatedAt || entry.createdAt);
          return !Number.isNaN(ts) && ts > cutoffMs;
        })
      ) {
        hasUnreadFromOthers = true;
      }
      splitIdx += 1;
    }

    if (!hasUnreadFromOthers || splitIdx === 0 || splitIdx >= visibleThreads.length) {
      return null;
    }
    return splitIdx;
  }, [
    visitCutoffIso,
    dividerDismissed,
    activeSort,
    deferredSearchQuery,
    activeAuthorFilter,
    visibleThreads,
  ]);

  const { rootTypingPeers, typingPeersByRootId } = useMemo(() => {
    const rootList: TypingPeer[] = [];
    const byRoot = new Map<string, TypingPeer[]>();
    for (const peer of typingPeers.values()) {
      if (!peer.rootId) {
        rootList.push(peer);
      } else {
        const list = byRoot.get(peer.rootId);
        if (list) list.push(peer);
        else byRoot.set(peer.rootId, [peer]);
      }
    }
    return { rootTypingPeers: rootList, typingPeersByRootId: byRoot };
  }, [typingPeers]);

  const triggerHighlightPost = useCallback((postId: string) => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    setHighlightedPostId(postId);
    highlightTimerRef.current = setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightedPostId((curr) => (curr === postId ? null : curr));
    }, 1850);
  }, []);

  const handleToggleNotifications = useCallback((triggerEl: HTMLElement | null) => {
    setNotificationsOpen((open) => {
      if (open) return false;
      if (triggerEl) {
        setNotificationsAnchorRect(triggerEl.getBoundingClientRect());
      }
      return true;
    });
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((item) => (item.read ? item : { ...item, read: true })));
  }, []);

  const handleToggleBrowserNotify = useCallback(() => {
    if (typeof Notification === "undefined") {
      setBrowserNotifyPermission("unsupported");
      return;
    }
    if (browserNotifyEnabledRef.current) {
      setBrowserNotifyEnabled(false);
      browserNotifyEnabledRef.current = false;
      setBrowserNotifyEnabledState(false);
      return;
    }
    if (Notification.permission === "granted") {
      setBrowserNotifyEnabled(true);
      browserNotifyEnabledRef.current = true;
      setBrowserNotifyEnabledState(true);
      setBrowserNotifyPermission("granted");
      return;
    }
    if (Notification.permission === "denied") {
      setBrowserNotifyPermission("denied");
      showToast([
        "Browser alerts are blocked in your browser settings.",
        "浏览器已拦截通知权限，请在浏览器设置中重新开启。",
      ]);
      return;
    }
    void Notification.requestPermission().then((result) => {
      setBrowserNotifyPermission(result);
      if (result === "granted") {
        setBrowserNotifyEnabled(true);
        browserNotifyEnabledRef.current = true;
        setBrowserNotifyEnabledState(true);
      } else if (result === "denied") {
        setBrowserNotifyEnabled(false);
        browserNotifyEnabledRef.current = false;
        setBrowserNotifyEnabledState(false);
      }
    });
  }, [showToast]);

  const handleJumpToNotification = useCallback(
    (item: PersonalNotification) => {
      setNotifications((prev) =>
        prev.map((entry) => (entry.id === item.id ? { ...entry, read: true } : entry))
      );
      setNotificationsOpen(false);
      flushBufferedView(false);
      if (searchQuery) setSearchQuery("");
      if (selectedAuthorId) setSelectedAuthorId(null);
      if (activeSort !== "recent" && activeSort !== "votes") {
        setSortMode("recent");
      }
      setCollapsedThreadIds((prev) => {
        if (!prev.has(item.rootId) && !prev.has(item.postId)) return prev;
        const next = new Set(prev);
        next.delete(item.rootId);
        next.delete(item.postId);
        return next;
      });
      if (focusedPostIdRef.current && focusedPostIdRef.current !== item.postId && focusedPostIdRef.current !== item.rootId) {
        closeThread();
      }

      const scrollAndHighlight = (attemptOpenThread: boolean) => {
        if (typeof document === "undefined") return;
        const selector = `[data-slot-id="${CSS.escape(item.postId)}"]`;
        const el = document.querySelector<HTMLElement>(selector);
        if (el) {
          const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          el.scrollIntoView({
            behavior: prefersReduced ? "auto" : "smooth",
            block: "center",
          });
          triggerHighlightPost(item.postId);
          return;
        }
        if (attemptOpenThread) {
          openThread(item.postId);
          window.setTimeout(() => scrollAndHighlight(false), 120);
        }
      };

      requestAnimationFrame(() => {
        requestAnimationFrame(() => scrollAndHighlight(true));
      });
    },
    [
      flushBufferedView,
      searchQuery,
      selectedAuthorId,
      activeSort,
      closeThread,
      openThread,
      triggerHighlightPost,
    ]
  );
  handleJumpToNotificationRef.current = handleJumpToNotification;

  const handleInsertMentionFromMember = useCallback(
    (displayName: string) => {
      if (currentViewRef.current?.isFrozen) return;
      const token = `@${displayName} `;
      if (replyingTo) {
        setReplyingTo((curr) => {
          if (!curr) return curr;
          const needsSpace = curr.content.length > 0 && !/\s$/.test(curr.content);
          return {
            ...curr,
            content: `${curr.content}${needsSpace ? " " : ""}${token}`,
          };
        });
        return;
      }
      if (focusedPostIdRef.current) {
        setFocusedReplyContent((prev) => {
          const needsSpace = prev.length > 0 && !/\s$/.test(prev);
          return `${prev}${needsSpace ? " " : ""}${token}`;
        });
        requestAnimationFrame(() => focusedReplyRef.current?.focus());
        return;
      }
      if (
        desktopInsertMentionRef.current &&
        composerRef.current &&
        composerRef.current.offsetParent !== null
      ) {
        if (sortMode === "recaps") handleSortChange("recent");
        scrollToTopSmooth();
        desktopInsertMentionRef.current(displayName);
        return;
      }
      openOverlay("compose");
      window.setTimeout(() => {
        modalInsertMentionRef.current?.(displayName);
      }, 40);
    },
    [replyingTo, sortMode, handleSortChange, openOverlay]
  );

  useLayoutEffect(() => {
    const firstRects = pendingFlipRef.current;
    if (!firstRects) return;
    pendingFlipRef.current = null;

    // Cancel any in-flight FLIP animations before measuring target layout coordinates
    threadFlipAnimsRef.current.forEach((anim, key) => {
      anim.cancel();
      const node = threadSectionRefs.current.get(key);
      if (node) delete node.dataset.flipping;
    });
    threadFlipAnimsRef.current.clear();

    if (typeof window === "undefined") return;
    const viewportHeight = window.innerHeight || 800;
    const viewTop = -120;
    const viewBottom = viewportHeight + 120;

    interface FlipPlan {
      key: string;
      el: HTMLElement;
      direction: "up" | "down" | "enter";
      fromY: number;
      toY: number;
      fromOpacity: number;
      toOpacity: number;
      distance: number;
    }

    const plans: FlipPlan[] = [];

    // Batch all layout reads first
    for (const { root } of visibleThreads) {
      const threadKey = postKeysRef.current.get(root.id) ?? root.id;
      const el = threadSectionRefs.current.get(threadKey);
      if (!el || typeof el.animate !== "function") continue;

      const lastRect = el.getBoundingClientRect();
      const isVisible = lastRect.bottom > viewTop && lastRect.top < viewBottom;
      const prevRect = firstRects.get(threadKey);

      if (!prevRect) {
        if (!isVisible) continue;
        plans.push({
          key: threadKey,
          el,
          direction: "enter",
          fromY: 14,
          toY: 0,
          fromOpacity: 0,
          toOpacity: 1,
          distance: 14,
        });
        continue;
      }

      const wasVisible = prevRect.bottom > viewTop && prevRect.top < viewBottom;
      if (!wasVisible && !isVisible) continue;

      const rawDelta = prevRect.top - lastRect.top;
      if (Math.abs(rawDelta) < 1) continue;

      if (wasVisible && isVisible) {
        plans.push({
          key: threadKey,
          el,
          direction: rawDelta > 0 ? "up" : "down",
          fromY: rawDelta,
          toY: 0,
          fromOpacity: 1,
          toOpacity: 1,
          distance: Math.abs(rawDelta),
        });
      } else if (!wasVisible && isVisible) {
        const clampedFromY =
          rawDelta > 0
            ? Math.min(rawDelta, Math.max(180, viewportHeight - lastRect.top + 48))
            : Math.max(rawDelta, Math.min(-180, -(lastRect.bottom + 48)));
        plans.push({
          key: threadKey,
          el,
          direction: rawDelta > 0 ? "up" : "down",
          fromY: clampedFromY,
          toY: 0,
          fromOpacity: 0.2,
          toOpacity: 1,
          distance: Math.abs(clampedFromY),
        });
      } else {
        // Was visible, now off-screen: slide out smoothly from exact prior screen position
        const exitDist =
          rawDelta < 0
            ? Math.min(Math.abs(rawDelta), Math.max(180, viewportHeight - prevRect.top + 64))
            : Math.min(Math.abs(rawDelta), Math.max(180, prevRect.bottom + 64));
        const toY = rawDelta < 0 ? rawDelta + exitDist : rawDelta - exitDist;
        plans.push({
          key: threadKey,
          el,
          direction: "down",
          fromY: rawDelta,
          toY,
          fromOpacity: 1,
          toOpacity: 0,
          distance: exitDist,
        });
      }
    }

    // Batch all animation writes
    for (const plan of plans) {
      const { key, el, direction, fromY, toY, fromOpacity, toOpacity, distance } = plan;
      el.dataset.flipping = direction;

      const duration =
        direction === "enter"
          ? 340
          : Math.round(380 + Math.min(180, distance * 0.3));

      const keyframes: Keyframe[] =
        direction === "up"
          ? [
              {
                transform: `translate3d(0, ${fromY}px, 0)`,
                opacity: fromOpacity,
                boxShadow: "0 2px 10px -2px rgba(0, 0, 0, 0.08)",
                offset: 0,
              },
              {
                boxShadow: "0 12px 28px -8px rgba(0, 0, 0, 0.14)",
                offset: 0.25,
              },
              {
                transform: `translate3d(0, ${toY}px, 0)`,
                opacity: toOpacity,
                boxShadow: "0 0 0 0 rgba(0, 0, 0, 0)",
                offset: 1,
              },
            ]
          : [
              {
                transform: `translate3d(0, ${fromY}px, 0)`,
                opacity: fromOpacity,
              },
              {
                transform: `translate3d(0, ${toY}px, 0)`,
                opacity: toOpacity,
              },
            ];

      const anim = el.animate(keyframes, {
        duration,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      });
      threadFlipAnimsRef.current.set(key, anim);

      const cleanup = () => {
        if (threadFlipAnimsRef.current.get(key) === anim) {
          threadFlipAnimsRef.current.delete(key);
          delete el.dataset.flipping;
        }
      };
      anim.onfinish = cleanup;
      anim.oncancel = cleanup;
    }
  }, [visibleThreads]);

  useEffect(() => {
    const anims = threadFlipAnimsRef.current;
    return () => {
      for (const anim of anims.values()) {
        anim.cancel();
      }
      anims.clear();
    };
  }, []);

  const openAvatarPicker = useCallback(() => {
    if (currentViewRef.current?.isFrozen) {
      showToast([
        "This flock is locked — unlock it to change your avatar.",
        "此快闪群已锁定，解锁后才能更换头像。",
      ]);
      return;
    }
    setAvatarPickerOpen(true);
  }, [showToast]);

  const closeAvatarPicker = useCallback(() => {
    setAvatarPickerOpen(false);
  }, []);

  const handleToggleCollapseReplies = useCallback((slotId: string) => {
    setCollapsedThreadIds((current) => {
      const next = new Set(current);
      if (next.has(slotId)) next.delete(slotId);
      else next.add(slotId);
      return next;
    });
  }, []);

  const handleReplySlot = useCallback(
    (slotId: string, rootId: string, displayName: string) => {
      if (focusedPostIdRef.current && slotId === focusedPostIdRef.current) {
        focusedReplyRef.current?.focus();
        focusedReplyRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      setCollapsedThreadIds((current) => {
        if (!current.has(slotId) && !current.has(rootId)) return current;
        const next = new Set(current);
        next.delete(slotId);
        next.delete(rootId);
        return next;
      });
      setReplyingTo((current) => {
        if (current) {
          for (const shot of current.screenshots) {
            URL.revokeObjectURL(shot.previewUrl);
          }
        }
        return current?.postId === slotId
          ? null
          : {
              postId: slotId,
              rootId,
              displayName,
              content: "",
              screenshots: [],
            };
      });
    },
    []
  );

  const handleCancelReply = useCallback(() => {
    setReplyingTo((current) => {
      if (current) {
        for (const shot of current.screenshots) {
          URL.revokeObjectURL(shot.previewUrl);
        }
      }
      return null;
    });
  }, []);

  // Desktop power-user shortcuts: `/` search, `n` compose, `Esc` dismiss reply / exit thread / clear filters
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      return target.isContentEditable || Boolean(target.closest('[contenteditable="true"]'));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        lightbox ||
        avatarPickerOpen ||
        auth.signInModalOpen ||
        auth.upgradeModalOpen ||
        overlay
      ) {
        return;
      }

      if (e.key === "Escape") {
        if (isEditableTarget(e.target)) return;
        if (replyingTo) {
          e.preventDefault();
          handleCancelReply();
        } else if (focusedPostId) {
          e.preventDefault();
          closeThread();
        } else if (searchQuery || selectedAuthorId) {
          e.preventDefault();
          setSearchQuery("");
          setSelectedAuthorId(null);
          setMobileSearchOpen(false);
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) return;

      if (e.key === "/") {
        e.preventDefault();
        if (focusedPostId) {
          closeThread();
        }
        const desktopEl = desktopSearchRef.current;
        if (desktopEl && desktopEl.offsetParent !== null) {
          desktopEl.focus();
          desktopEl.select();
        } else {
          setMobileSearchOpen(true);
          window.setTimeout(() => mobileSearchRef.current?.focus(), 60);
        }
        return;
      }

      if (e.key === "n" || e.key === "N") {
        if (currentViewRef.current?.isFrozen) return;
        e.preventDefault();
        if (focusedPostId && focusedReplyRef.current) {
          focusedReplyRef.current.focus();
          focusedReplyRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (composerRef.current && composerRef.current.offsetParent !== null) {
          setShowAiGenerator(false);
          scrollToTopSmooth();
          window.setTimeout(() => composerRef.current?.focus(), 80);
        } else {
          openOverlay("compose");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    lightbox,
    avatarPickerOpen,
    auth.signInModalOpen,
    auth.upgradeModalOpen,
    overlay,
    replyingTo,
    focusedPostId,
    searchQuery,
    selectedAuthorId,
    handleCancelReply,
    closeThread,
    openOverlay,
  ]);

  const handleAddReplyFiles = useCallback(
    async (files: File[]) => {
      const currentCount = replyingTo?.screenshots.length ?? 0;
      const remaining = MAX_ATTACHMENTS_PER_POST - currentCount;
      if (remaining <= 0) {
        showToast([
          `Up to ${MAX_ATTACHMENTS_PER_POST} screenshots per reply.`,
          `每条回复最多附加 ${MAX_ATTACHMENTS_PER_POST} 张截图。`,
        ]);
        return;
      }
      const compressed: PendingScreenshot[] = [];
      for (const file of files.slice(0, remaining)) {
        try {
          compressed.push(await compressScreenshot(file));
        } catch (err) {
          showToast([
            err instanceof Error ? err.message : "Could not process screenshot.",
            "无法处理这张截图，请换一张重试。",
          ]);
        }
      }
      if (compressed.length === 0) return;
      setReplyingTo((curr) => {
        if (!curr) {
          for (const shot of compressed) URL.revokeObjectURL(shot.previewUrl);
          return null;
        }
        return {
          ...curr,
          screenshots: [...curr.screenshots, ...compressed].slice(0, MAX_ATTACHMENTS_PER_POST),
        };
      });
    },
    [replyingTo?.screenshots.length, showToast]
  );

  const handleRemoveReplyScreenshot = useCallback((localId: string) => {
    setReplyingTo((curr) => {
      if (!curr) return null;
      const target = curr.screenshots.find((item) => item.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return {
        ...curr,
        screenshots: curr.screenshots.filter((item) => item.localId !== localId),
      };
    });
  }, []);

  const handleOpenLightbox = useCallback(
    (items: { url: string; alt: string }[], startIndex: number) => {
      setLightbox({ items, index: startIndex });
    },
    []
  );

  const handleToggleHideSlot = useCallback(
    (targetId: string, hide: boolean) => {
      void handleHostPatch(hide ? { hideSlotId: targetId } : { unhideSlotId: targetId });
    },
    [handleHostPatch]
  );

  const handleShowToastString = useCallback(
    (message: string) => {
      showToast([message, message]);
    },
    [showToast]
  );

  const floatingToast = toast && (
    <div
      key={toast.id}
      role="status"
      className="animate-toast-enter pointer-events-none fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] left-1/2 z-50 w-max max-w-[calc(100%_-_2rem)] transform-[translateX(-50%)] rounded-full bg-[var(--accent-ink)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] shadow-lg lg:bottom-10"
    >
      {toast.message[isZh ? 1 : 0]}
    </div>
  );

  // --- Non-ready states ---
  if (status === "loading") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center px-5">
        <FlockLoader
          size={68}
          label={`Opening /${slug}…`}
          labelZh={`正在打开 /${slug}…`}
        />
      </div>
    );
  }

  if (status === "pin_required") {
    return (
      <PinGate
        slug={slug}
        error={pinError ? (isZh ? "访问口令不正确，请重试。" : "Incorrect PIN. Try again.") : null}
        loading={pinLoading}
        onSubmit={handlePinSubmit}
      />
    );
  }

  if (status === "not_found") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 text-center shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
          <div className="mb-4 flex justify-center">
            <BrandMark size={32} />
          </div>
          <p
            title={`/${slug}`}
            className="font-mono-code inline-block max-w-full break-words rounded-full bg-[var(--bg-subtle)] px-3 py-1 text-sm font-medium"
          >
            /{formatSlugShort(slug)}
          </p>
          <h1 className="mt-3 text-lg font-semibold tracking-tight">
            {isZh ? "找不到此快闪群" : "Flock not found"}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            {isZh ? (
              <>未找到 <span className="font-mono-code break-all">/{slug}</span> 对应的快闪群（可能尚未创建，或已被主持人删除）。你可以直接使用这个地址开启新群。</>
            ) : (
              <>No flock exists at <span className="font-mono-code break-all">/{slug}</span> yet (or its host deleted it). You can claim this address and start one here.</>
            )}
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              disabled={claimingEmpty}
              onClick={handleCreateFreshCache}
              className="active:scale-[0.97] inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-[var(--accent-ink)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-50"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {claimingEmpty
                  ? (isZh ? "创建中…" : "Starting…")
                  : isTwelveWordSlug(slug)
                    ? (isZh ? "创建 12 词私密快闪群" : "Start 12-word flock")
                    : (isZh ? `使用 /${slug} 创建` : `Start /${slug}`)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="transition active:scale-[0.97] inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isZh ? "返回首页" : "Back to Home"}
            </button>
          </div>
        </div>
        {notificationsOpen && (
        <NotificationsPopover
          open={notificationsOpen}
          anchorRect={notificationsAnchorRect}
          items={notifications}
          unreadCount={unreadPersonalCount}
          browserNotifySupported={browserNotifyPermission !== "unsupported"}
          browserNotifyEnabled={browserNotifyEnabled}
          browserNotifyPermission={browserNotifyPermission}
          onToggleBrowserNotify={handleToggleBrowserNotify}
          onSelectItem={handleJumpToNotification}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onClose={() => setNotificationsOpen(false)}
        />
      )}

      {floatingToast}
      </div>
    );
  }

  if (status === "error" || !view) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center px-5 text-center">
        <p className="text-sm font-medium text-red-600 dark:text-red-400">
          {errorMsg?.[isZh ? 1 : 0] ?? (isZh ? "加载快闪群失败。" : "Error loading flock.")}
        </p>
        {connectionHealth === "reconnecting" && (
          <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
            {isZh ? "正在自动重试连接…" : "Retrying automatically…"}
          </p>
        )}
        <div className="mt-4 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void syncViewFromServer({ autoJoin: true })}
            className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)] px-4 py-2 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
          >
            {isZh ? "立即重试" : "Retry now"}
          </button>
          <Link
            href="/"
            className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-4 py-2 text-xs font-medium text-[var(--ink-secondary)]"
          >
            {isZh ? "返回首页" : "Return Home"}
          </Link>
        </div>
      </div>
    );
  }

  const publicAiRecaps = view.aiRecaps ?? unpackAiRecaps(view.pinnedAiSummary);
  const canShowAiNav = view.isHost || publicAiRecaps.length > 0;
  const normalizedRecapQuery = deferredSearchQuery.trim().toLowerCase();
  const visibleAiRecaps = normalizedRecapQuery
    ? publicAiRecaps.filter((recap) =>
        `${recap.title}\n${recap.customPrompt ?? ""}\n${recap.content}`
          .toLowerCase()
          .includes(normalizedRecapQuery)
      )
    : publicAiRecaps;
  const handleDeleteAiRecap = (target: PinnedAiSummary) => {
    if (!view.isHost) return;
    const targetKey = getRecapKey(target);
    const remaining = publicAiRecaps.filter((item) => getRecapKey(item) !== targetKey);
    void handleHostPatch({ pinnedAiSummary: packAiRecaps(remaining) });
  };
  const myName = view.me?.displayName ?? (preferredName || (isZh ? "你" : "You"));
  const myColor = getAuthorColor(view.me?.colorId ?? "slate").hex;
  const myAvatarId = view.me?.avatarId ?? (preferredAvatar || undefined);
  const resolvedMyAvatarId =
    myAvatarId ?? getAvatarForAuthor(view.me?.slotId ?? slug, view.me?.isAgent ?? false).id;
  const canChangeAvatar = !view.isFrozen;
  const replyTarget = replyingTo ? postsById.get(replyingTo.postId) : undefined;
  const activeReply = !view.isFrozen && replyTarget && !replyTarget.isHidden
    ? replyingTo
    : null;
  const postCount = publishedPosts.filter((slot) => !isPollOptionContent(slot.content)).length;
  const participantCount = Math.max(view.participantCount, participants.length);
  const selectedParticipant = activeAuthorFilter
    ? participants.find((p) => p.authorId === activeAuthorFilter) ?? null
    : null;
  const ACTIVE_WINDOW_MS = 5 * 60_000;
  const isParticipantActive = (participant: (typeof participants)[number]) =>
    !view.isFrozen &&
    (participant.justActive ||
      Boolean(participant.agentStatus) ||
      (participant.lastActiveMs > 0 && clockMs - participant.lastActiveMs < ACTIVE_WINDOW_MS));
  const activeParticipantCount = participants.filter(isParticipantActive).length;
  const roomAccent = getSlugAccentColor(view.slug);
  const authProvider = auth.user?.provider;
  const accountStatusLabel = auth.user
    ? authProvider === "google"
      ? "Google"
      : authProvider === "github"
        ? "GitHub"
        : (isZh ? "已登录" : "Signed in")
    : (isZh ? "访客" : "Guest");

  const sortTabs: Array<{ id: SortMode; label: string; count?: number }> = [
    { id: "recent", label: isZh ? "最新" : "Latest" },
    { id: "votes", label: isZh ? "热门" : "Top" },
    ...(mediaThreadCount > 0 || activeSort === "media"
      ? [{ id: "media" as const, label: isZh ? "图片" : "Media", count: mediaThreadCount }]
      : []),
    ...(linksThreadCount > 0 ||
    trackedLinksSummary.subFlocks.length > 0 ||
    trackedLinksSummary.externalUrls.length > 0 ||
    activeSort === "links"
      ? [
          {
            id: "links" as const,
            label: isZh ? "链接" : "Links",
            count:
              trackedLinksSummary.subFlocks.length +
              trackedLinksSummary.externalUrls.length,
          },
        ]
      : []),
    ...(canShowAiNav || activeSort === "recaps"
      ? [
          {
            id: "recaps" as const,
            label: isZh ? "AI 摘要" : "AI Recaps",
            count: publicAiRecaps.length,
          },
        ]
      : []),
    { id: "mine", label: isZh ? "我的" : "Mine" },
  ];

  const focusDesktopComposer = () => {
    if (focusedPostId) closeThread();
    if (sortMode === "recaps") {
      handleSortChange("recent");
    }
    setShowAiGenerator(false);
    scrollToTopSmooth();
    window.setTimeout(() => composerRef.current?.focus(), 80);
  };

  const resolveThreadRootId = (postId: string | null | undefined): string | null => {
    if (!postId) return null;
    let current = postsById.get(postId);
    const seen = new Set<string>();
    let depth = 0;
    while (current?.parentId && !seen.has(current.id) && depth < 16) {
      seen.add(current.id);
      const parent = postsById.get(current.parentId);
      if (!parent) break;
      current = parent;
      depth += 1;
    }
    return current?.id ?? postId;
  };

  const resolveScopedCardAgentStatus = (
    slot: PublicSlotView,
    threadRootId: string
  ): PublicSlotView["agentStatus"] | null => {
    const liveStatus = resolveLiveAgentStatus(slot);
    if (!liveStatus) return null;
    if (liveStatus === "thinking" && slot.agentThinkingPostId) {
      const thinkingRootId = resolveThreadRootId(slot.agentThinkingPostId);
      const matchesThread =
        slot.id === slot.agentThinkingPostId || threadRootId === thinkingRootId;
      return matchesThread ? "thinking" : "listening";
    }
    return liveStatus;
  };

  const renderPost = (
    slot: PublicSlotView,
    rootId: string,
    opts?: {
      pollOptions?: PublicSlotView[];
      hasThreadBelow?: boolean;
      replyDepth?: 0 | 1 | 2;
      showReplyTo?: boolean;
      isFocusedRoot?: boolean;
      collapsibleReplyCount?: number;
      repliesCollapsed?: boolean;
      onToggleCollapseReplies?: (slotId: string) => void;
    }
  ) => {
    const key = postKeysRef.current.get(slot.id) ?? slot.id;
    const isPending = slot.id.startsWith(LOCAL_POST_PREFIX);
    const canReply = !isPending && !slot.isHidden;
    const parent = slot.parentId ? postsById.get(slot.parentId) : undefined;
    const depth: 0 | 1 | 2 = opts?.replyDepth ?? (slot.id === rootId ? 0 : 1);
    const cardAgentStatus = isPending ? null : resolveScopedCardAgentStatus(slot, rootId);
    return (
      <AuthorCard
        key={key}
        slug={view.slug}
        mediaToken={view.mediaToken}
        appHost={appHost}
        linkPreviews={linkPreviews}
        slot={slot}
        rootId={rootId}
        pollOptions={opts?.pollOptions}
        mentions={roomMentions}
        isFrozen={view.isFrozen || isPending}
        isHostViewer={view.isHost}
        votingEnabled={view.votingEnabled}
        effectiveAgentStatus={cardAgentStatus}
        isReply={depth > 0}
        replyDepth={depth}
        hasThreadBelow={opts?.hasThreadBelow}
        replyToName={opts?.showReplyTo ? parent?.displayName : undefined}
        replyCount={replyCounts.get(slot.id)}
        collapsibleReplyCount={opts?.collapsibleReplyCount}
        repliesCollapsed={opts?.repliesCollapsed}
        isNew={poppingIds.has(key)}
        isHighlighted={highlightedPostId === slot.id}
        isReplying={activeReply?.postId === slot.id}
        isFocusedRoot={opts?.isFocusedRoot}
        onAvatarClick={slot.isMine && canChangeAvatar ? openAvatarPicker : undefined}
        onFilterAuthor={!isPending && !slot.isHidden ? handleFilterAuthor : undefined}
        onReplySlot={canReply ? handleReplySlot : undefined}
        onOpenThread={!isPending && !slot.isHidden ? openThread : undefined}
        onOpenLightbox={handleOpenLightbox}
        onToggleCollapseReplies={opts?.onToggleCollapseReplies}
        onSaveRedline={isPending ? undefined : handleSaveRedline}
        onToggleVote={handleToggleVote}
        onToggleHide={view.isHost && !isPending ? handleToggleHideSlot : undefined}
        onShowToast={handleShowToastString}
      />
    );
  };

  const renderTypingStrip = (
    peers: readonly TypingPeer[],
    mode: "post" | "reply",
    className?: string
  ) => {
    const label = formatTypingSummary(peers, mode, isZh);
    if (!label) return null;
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)] ${className ?? ""}`}
      >
        <span aria-hidden="true" className="inline-flex items-center gap-0.5 text-sky-500">
          <span className="typing-dot h-1 w-1 rounded-full bg-current" />
          <span className="typing-dot typing-dot-2 h-1 w-1 rounded-full bg-current" />
          <span className="typing-dot typing-dot-3 h-1 w-1 rounded-full bg-current" />
        </span>
        <span className="truncate">{label}</span>
      </div>
    );
  };

  const renderInlineReplyComposer = (
    depth: 1 | 2,
    focusParentAfter = false,
    threadAuthorIds?: ReadonlySet<string>
  ) => {
    if (!activeReply) return null;
    const isDeep = depth >= 2;
    return (
      <div
        key={`reply-composer:${activeReply.postId}`}
        className={`animate-panel-enter ${
          isDeep ? "px-1.5 py-1.5 sm:px-2" : "px-2 pt-1.5 pb-1 sm:px-2.5"
        }`}
      >
        <div className={`flex ${isDeep ? "gap-2" : "gap-2 sm:gap-2.5"}`}>
          <div className={`shrink-0 pt-0.5 ${isDeep ? "w-6" : "w-8 sm:w-9"}`}>
            <button
              type="button"
              onClick={openAvatarPicker}
              title={isZh ? "点击更换头像" : "Click to change avatar"}
              aria-label={isZh ? "更换头像" : "Change your avatar"}
              className="inline-flex cursor-pointer items-center justify-center rounded-full transition hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] active:scale-95"
            >
              <AvatarBadge
                seed={view.me?.slotId ?? slug}
                avatarId={myAvatarId}
                isAgent={view.me?.isAgent ?? false}
                colorHex={myColor}
                size={isDeep ? "xs" : "sm"}
                className="rounded-full"
              />
            </button>
          </div>
          <div className="min-w-0 flex-1">
            <p className="mb-1 flex items-center gap-1.5 truncate text-[11px] text-[var(--ink-muted)]">
              <span className="truncate">
                {isZh ? "回复 " : "Replying to "}
                <MentionText
                  text={replyTarget?.displayName ?? activeReply.displayName}
                  mentions={roomMentions}
                />
              </span>
              {replyTarget?.isAgent && (() => {
                const replyTargetStatus = resolveScopedCardAgentStatus(
                  replyTarget,
                  activeReply.rootId
                );
                return replyTargetStatus ? (
                  <span
                    className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[var(--ink-secondary)]"
                    title={
                      replyTargetStatus === "thinking"
                        ? isZh
                          ? "该智能体正在思考回复"
                          : "This agent is currently composing a reply"
                        : isZh
                          ? "该智能体已开启监听，回复将实时送达"
                          : "Listening — your reply will be delivered to this agent"
                    }
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${
                        replyTargetStatus === "thinking"
                          ? "animate-pulse bg-amber-500"
                          : "bg-emerald-500"
                      }`}
                    />
                    {replyTargetStatus === "thinking"
                      ? isZh
                        ? "思考中…"
                        : "Thinking…"
                      : isZh
                        ? "监听中"
                        : "Listening"}
                  </span>
                ) : (
                  <span
                    className="shrink-0 text-[10.5px] text-[var(--ink-muted)]/80"
                    title={
                      isZh
                        ? "该智能体未开启实时监听；回复会保留在讨论中，供其稍后拉取"
                        : "Not actively listening — your reply will stay in its inbox if it checks back"
                    }
                  >
                    · {isZh ? "未监听" : "not listening"}
                  </span>
                );
              })()}
            </p>
            <PostComposer
              value={activeReply.content}
              onChange={(content) => setReplyingTo({ ...activeReply, content })}
              onSubmit={() => { void submitReply(activeReply, focusParentAfter); }}
              onCancel={handleCancelReply}
              pending={posting}
              screenshots={activeReply.screenshots}
              onAddFiles={(files) => { void handleAddReplyFiles(files); }}
              onRemoveScreenshot={handleRemoveReplyScreenshot}
              mentionCandidates={mentionCandidates}
              priorityMentionAuthorIds={threadAuthorIds}
              onTypingActivity={(active) =>
                emitTyping(activeReply.postId, activeReply.rootId, active)
              }
            />
          </div>
        </div>
      </div>
    );
  };

  const renderThreadSection = (
    thread: {
      root: PublicSlotView;
      pollOptions: PublicSlotView[];
      replies: PublicSlotView[];
      branches: ReplyBranch[];
    },
    opts?: { isFocused?: boolean; allowFilterExpansion?: boolean }
  ) => {
    const { root, pollOptions, replies, branches } = thread;
    const isFocused = Boolean(opts?.isFocused);
    const showRootComposer = Boolean(activeReply && activeReply.postId === root.id);
    const hasSearchOrAuthorFilter = Boolean(
      opts?.allowFilterExpansion && (deferredSearchQuery.trim() || activeAuthorFilter)
    );
    const totalComments = replies.length;
    const canCollapseRoot = !isFocused && totalComments > 0 && !hasSearchOrAuthorFilter;
    const isRootCollapsed = canCollapseRoot && collapsedThreadIds.has(root.id);
    const hasRepliesBranch = branches.length > 0 || showRootComposer;
    const rootColorHex = getAuthorColor(root.colorId).hex;
    const rootLineColor = `color-mix(in srgb, ${rootColorHex} 26%, var(--border-hairline))`;
    const rootDrawerCollapsed = isRootCollapsed && !showRootComposer;
    const threadKey = postKeysRef.current.get(root.id) ?? root.id;
    const threadAuthorIds = new Set<string>();
    threadAuthorIds.add(root.authorId ?? root.id);
    for (const r of replies) {
      threadAuthorIds.add(r.authorId ?? r.id);
    }
    const threadTypers = typingPeersByRootId.get(root.id) ?? [];

    return (
      <section
        key={threadKey}
        ref={
          isFocused
            ? undefined
            : (el) => {
                if (el) threadSectionRefs.current.set(threadKey, el);
                else threadSectionRefs.current.delete(threadKey);
              }
        }
        className={`feed-thread-item min-w-0 ${
          isFocused ? "" : "[content-visibility:auto] [contain-intrinsic-size:auto_140px]"
        }`}
      >
        <div className={isFocused ? "bg-[var(--bg-subtle)]/25" : undefined}>
          {renderPost(root, root.id, {
            pollOptions,
            replyDepth: 0,
            isFocusedRoot: isFocused,
            hasThreadBelow: hasRepliesBranch,
            collapsibleReplyCount: canCollapseRoot ? totalComments : 0,
            repliesCollapsed: rootDrawerCollapsed,
            onToggleCollapseReplies: canCollapseRoot
              ? handleToggleCollapseReplies
              : undefined,
          })}
        </div>

        {isFocused && !view.isFrozen && !root.isHidden && (
          <div className="border-y border-[var(--border-strong)]/75 bg-[var(--bg-subtle)]/90 px-[var(--room-px)] pt-3 pb-2.5 transition-colors focus-within:bg-[var(--bg-subtle)]">
            <div className="flex gap-[var(--room-gap)]">
              <div className="flex w-[var(--room-avatar)] shrink-0 flex-col items-center">
                <button
                  type="button"
                  onClick={openAvatarPicker}
                  title={isZh ? "点击更换头像" : "Click to change avatar"}
                  aria-label={isZh ? "更换头像" : "Change your avatar"}
                  className="inline-flex cursor-pointer items-center justify-center rounded-full transition hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] active:scale-95"
                >
                  <AvatarBadge
                    seed={view.me?.slotId ?? slug}
                    avatarId={myAvatarId}
                    isAgent={view.me?.isAgent ?? false}
                    colorHex={myColor}
                    size="md"
                    className="rounded-full"
                  />
                </button>
              </div>
              <div className="min-w-0 flex-1">
                <PostComposer
                  textareaRef={focusedReplyRef}
                  replyMode
                  autoFocus={false}
                  placeholder={
                    isZh
                      ? `回复 ${root.displayName}…`
                      : `Reply to ${root.displayName}…`
                  }
                  value={focusedReplyContent}
                  onChange={setFocusedReplyContent}
                  onSubmit={() => { void submitFocusedReply(root.id); }}
                  pending={posting}
                  screenshots={focusedReplyScreenshots}
                  onAddFiles={(files) => { void handleAddFocusedReplyFiles(files); }}
                  onRemoveScreenshot={handleRemoveFocusedReplyScreenshot}
                  mentionCandidates={mentionCandidates}
                  priorityMentionAuthorIds={threadAuthorIds}
                  onTypingActivity={(active) => emitTyping(root.id, root.id, active)}
                />
              </div>
            </div>
          </div>
        )}

        {hasRepliesBranch && (
          <div
            aria-hidden={rootDrawerCollapsed}
            inert={rootDrawerCollapsed || undefined}
            data-collapsed={rootDrawerCollapsed ? "true" : "false"}
            className={`thread-drawer ml-[calc(var(--room-px)+var(--room-avatar)/2-0.5rem)] ${
              rootDrawerCollapsed ? "pointer-events-none" : ""
            }`}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="relative pb-2 pl-4 pr-1 sm:pb-2.5 sm:pl-5 sm:pr-1.5">
                {canCollapseRoot ? (
                  <button
                    type="button"
                    onClick={() => handleToggleCollapseReplies(root.id)}
                    aria-label={isZh ? "收起评论" : "Collapse comments"}
                    title={isZh ? "点击收起评论" : "Collapse comments"}
                    className="group/rail absolute bottom-2 left-0 top-0 flex w-4 cursor-pointer justify-center sm:bottom-2.5"
                  >
                    <span
                      aria-hidden="true"
                      className="h-full w-[2px] rounded-b-full bg-[var(--rail-color)] transition-colors group-hover/rail:bg-[var(--ink-muted)]"
                      style={{ "--rail-color": rootLineColor } as React.CSSProperties}
                    />
                  </button>
                ) : (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-2 left-[7px] top-0 w-[2px] rounded-b-full sm:bottom-2.5"
                    style={{ backgroundColor: rootLineColor }}
                  />
                )}
                <div
                  data-collapsed={rootDrawerCollapsed ? "true" : "false"}
                  className="thread-drawer-content"
                >
                  {showRootComposer && renderInlineReplyComposer(1, false, threadAuthorIds)}

                  {branches.length > 0 && (
                    <div className="space-y-0.5">
                      {branches.map((branch) => {
                        const branchKey =
                          postKeysRef.current.get(branch.slot.id) ?? branch.slot.id;
                        const showBranchComposer = Boolean(
                          activeReply && activeReply.postId === branch.slot.id
                        );
                        const visibleSubReplies = hasSearchOrAuthorFilter
                          ? branch.subReplies
                          : branch.subReplies.filter((sub) => sub.relativeDepth === 2);
                        const subCount = branch.subReplies.length;
                        const canCollapseBranch =
                          subCount > 0 && !hasSearchOrAuthorFilter;
                        const isBranchCollapsed =
                          canCollapseBranch && collapsedThreadIds.has(branch.slot.id);
                        const hasSubBranch = visibleSubReplies.length > 0 || showBranchComposer;
                        const branchColorHex = getAuthorColor(branch.slot.colorId).hex;
                        const branchLineColor = `color-mix(in srgb, ${branchColorHex} 20%, var(--border-hairline))`;
                        const branchDrawerCollapsed =
                          isBranchCollapsed && !showBranchComposer;

                        return (
                          <div key={branchKey} className="min-w-0">
                            {renderPost(branch.slot, root.id, {
                              replyDepth: 1,
                              hasThreadBelow: hasSubBranch,
                              showReplyTo: branch.showReplyTo,
                              collapsibleReplyCount: canCollapseBranch ? subCount : 0,
                              repliesCollapsed: branchDrawerCollapsed,
                              onToggleCollapseReplies: canCollapseBranch
                                ? handleToggleCollapseReplies
                                : undefined,
                            })}

                            {hasSubBranch && (
                              <div
                                aria-hidden={branchDrawerCollapsed}
                                inert={branchDrawerCollapsed || undefined}
                                data-nested="true"
                                data-collapsed={branchDrawerCollapsed ? "true" : "false"}
                                className={`thread-drawer ml-[16px] sm:ml-[20px] ${
                                  branchDrawerCollapsed ? "pointer-events-none" : ""
                                }`}
                              >
                                <div className="min-h-0 overflow-hidden">
                                  <div className="relative pb-1 pl-[17px] sm:pl-[19px]">
                                    {canCollapseBranch ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleToggleCollapseReplies(branch.slot.id)
                                        }
                                        aria-label={isZh ? "收起回复" : "Collapse replies"}
                                        title={isZh ? "点击收起回复" : "Collapse replies"}
                                        className="group/rail absolute bottom-1 left-0 top-0 flex w-4 cursor-pointer justify-center"
                                      >
                                        <span
                                          aria-hidden="true"
                                          className="h-full w-[1.5px] rounded-b-full bg-[var(--rail-color)] transition-colors group-hover/rail:bg-[var(--ink-muted)]"
                                          style={{ "--rail-color": branchLineColor } as React.CSSProperties}
                                        />
                                      </button>
                                    ) : (
                                      <span
                                        aria-hidden="true"
                                        className="pointer-events-none absolute bottom-1 left-[7.25px] top-0 w-[1.5px] rounded-b-full"
                                        style={{ backgroundColor: branchLineColor }}
                                      />
                                    )}
                                    <div
                                      data-nested="true"
                                      data-collapsed={branchDrawerCollapsed ? "true" : "false"}
                                      className="thread-drawer-content"
                                    >
                                      {showBranchComposer &&
                                        renderInlineReplyComposer(2, false, threadAuthorIds)}

                                      {visibleSubReplies.length > 0 && (
                                        <div className="space-y-0.5">
                                          {visibleSubReplies.map((sub) => {
                                            const subKey =
                                              postKeysRef.current.get(sub.slot.id) ??
                                              sub.slot.id;
                                            const showSubComposer = Boolean(
                                              activeReply &&
                                                activeReply.postId === sub.slot.id
                                            );
                                            const deeperReplyCount =
                                              !hasSearchOrAuthorFilter &&
                                              sub.relativeDepth === 2
                                                ? (replyCounts.get(sub.slot.id) ?? 0)
                                                : 0;
                                            const subThreadHref = buildThreadPath(
                                              view.slug,
                                              sub.slot.id
                                            );
                                            return (
                                              <div key={subKey} className="min-w-0">
                                                {renderPost(sub.slot, root.id, {
                                                  replyDepth: 2,
                                                  hasThreadBelow: deeperReplyCount > 0,
                                                  showReplyTo: sub.showReplyTo,
                                                })}
                                                {deeperReplyCount > 0 && (
                                                  <div className="pb-1 pl-7 sm:pl-8">
                                                    <a
                                                      href={subThreadHref}
                                                      onClick={(e) => {
                                                        if (
                                                          e.metaKey ||
                                                          e.ctrlKey ||
                                                          e.shiftKey ||
                                                          e.altKey ||
                                                          e.button !== 0
                                                        ) {
                                                          return;
                                                        }
                                                        e.preventDefault();
                                                        openThread(sub.slot.id);
                                                      }}
                                                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75 px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-[0.98]"
                                                    >
                                                      <CornerDownRight
                                                        aria-hidden="true"
                                                        className="size-3 shrink-0"
                                                      />
                                                      <span>
                                                        {isZh
                                                          ? `继续查看 ${deeperReplyCount} 条更深回复`
                                                          : `Continue thread · ${deeperReplyCount} ${
                                                              deeperReplyCount === 1
                                                                ? "reply"
                                                                : "replies"
                                                            }`}
                                                      </span>
                                                      <ChevronRight
                                                        aria-hidden="true"
                                                        className="size-3 shrink-0 opacity-70"
                                                      />
                                                    </a>
                                                  </div>
                                                )}
                                                {showSubComposer &&
                                                  renderInlineReplyComposer(2, true, threadAuthorIds)}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {threadTypers.length > 0 &&
                    renderTypingStrip(threadTypers, "reply", "px-2 pt-1.5 pb-0.5")}
                </div>
              </div>
            </div>
          </div>
        )}

        {!hasRepliesBranch && threadTypers.length > 0 && (
          <div className="ml-[calc(var(--room-px)+var(--room-avatar)+var(--room-gap))] pb-2.5 pr-4">
            {renderTypingStrip(threadTypers, "reply")}
          </div>
        )}
      </section>
    );
  };

  const renderNameEditor = (compact = false) =>
    nameInput === null ? (
      <button
        type="button"
        onClick={() => {
          if (currentViewRef.current?.isFrozen) {
            showToast([
              "This flock is locked — unlock it to change your name.",
              "此快闪群已锁定，解锁后才能修改昵称。",
            ]);
            return;
          }
          setNameInput(view.me?.displayName ?? preferredName);
        }}
        title={isZh ? "点击修改昵称" : "Edit display name"}
        aria-label={isZh ? `修改显示名称（${myName}）` : `Edit display name (${myName})`}
        className={`group/name inline-flex min-w-0 items-center gap-1 rounded-lg transition hover:bg-[var(--bg-subtle)] ${
          compact
            ? "-ml-1.5 max-w-[calc(100%+0.375rem)] px-1.5 py-0.5 text-[13px] font-semibold leading-tight text-[var(--ink-primary)]"
            : "max-w-full px-2 py-1.5 text-sm font-semibold text-[var(--ink-primary)]"
        }`}
      >
        <span className="truncate">{myName}</span>
        <PenLine
          aria-hidden="true"
          className="size-3 shrink-0 text-[var(--ink-muted)] opacity-60 transition group-hover/name:opacity-100"
        />
      </button>
    ) : (
      <form onSubmit={handleNameSave} className="flex w-full min-w-0 items-center gap-1">
        <input
          type="text"
          autoFocus
          maxLength={40}
          value={nameInput}
          onChange={(event) => setNameInput(event.target.value)}
          onKeyDown={(event) => {
            if (!event.nativeEvent.isComposing && event.key === "Escape") setNameInput(null);
          }}
          aria-label={isZh ? "显示名称" : "Display name"}
          placeholder={myName}
          className="min-w-0 flex-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-0.5 text-base outline-none focus:border-[var(--ink-primary)] sm:text-xs"
        />
        {compact ? (
          <button
            type="submit"
            disabled={!nameInput.trim()}
            aria-label={isZh ? "保存" : "Save"}
            title={isZh ? "保存" : "Save"}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-ink)] text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-40"
          >
            <Check className="size-3.5" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!nameInput.trim()}
            className="shrink-0 whitespace-nowrap rounded-full bg-[var(--accent-ink)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-contrast)] disabled:opacity-40"
          >
            {isZh ? "保存" : "Save"}
          </button>
        )}
        <button
          type="button"
          onClick={() => setNameInput(null)}
          aria-label={isZh ? "取消" : "Cancel"}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
        >
          <X className="size-3.5" />
        </button>
      </form>
    );

  return (
    <div
      ref={roomRef}
      style={{ "--room-accent": roomAccent.hex } as React.CSSProperties}
      className="room-field-canvas min-h-dvh pb-[calc(8rem+env(safe-area-inset-bottom))] lg:pb-0"
    >
      {/* Subtle 2px slug-tinted hairline along the top edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[2px] opacity-80"
        style={{ backgroundColor: "var(--room-accent)" }}
      />

      {/* Full-Viewport Flock Mode (Stage + Live Pulse) OR Standard 3-Column Shell */}
      {flockMode ? (
        <div inert={overlayOpen}>
          <FlockModeView
            view={view}
            threads={threads}
            publishedPosts={publishedPosts}
            typingPeersByRootId={typingPeersByRootId}
            mentionTargets={roomMentions}
            clockMs={clockMs}
            isZh={isZh}
            theme={theme}
            joinSoundEnabled={joinSoundEnabled}
            onToggleTheme={() => setTheme(toggleActiveTheme())}
            onToggleJoinSound={() => handleSelectJoinSound(!joinSoundEnabled)}
            onExitFlockMode={() => handleSetFlockMode(false)}
            onOpenCompose={openComposeModal}
            onOpenShare={() => openOverlay("share")}
            onVote={handleToggleVote}
            onReplyToSlot={(parentId, content) =>
              handleCreatePost(content, parentId, undefined, undefined)
            }
            onOpenFullThread={(postId) => openThread(postId)}
            onOpenLightbox={(items, startIndex) =>
              setLightbox({ items, index: startIndex })
            }
          />
        </div>
      ) : (
      <>
      {/* Twitter-style 3-Column Desktop Shell / Full-Bleed Mobile Timeline */}
      <div inert={overlayOpen} className="relative z-10 mx-auto flex w-full max-w-[1260px] justify-center">
        {/* ================================================================ */}
        {/* LEFT NAVIGATION RAIL (Desktop lg+)                               */}
        {/* ================================================================ */}
        <aside className="sticky top-0 hidden h-dvh w-[236px] shrink-0 flex-col justify-between gap-3 px-3 py-4 lg:flex xl:w-[256px]">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-0.5">
            {/* Brand + Two-Word Coordinate Pill */}
            <div className="flex items-center justify-between gap-2 px-2">
              <Link
                href="/"
                aria-label={isZh ? "Popflock 首页" : "Popflock home"}
                className="inline-flex items-center gap-2 rounded-full p-1 transition hover:bg-[var(--bg-subtle)]"
              >
                <BrandMark size={28} />
                <span className="text-sm font-bold tracking-tight">Popflock</span>
              </Link>
              <button
                type="button"
                onClick={handleCopySlugLink}
                title={isZh ? "复制快闪群链接" : "Copy flock link"}
                aria-label={isZh ? "复制快闪群链接" : "Copy flock link"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                {copiedSlug ? (
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>

            {/* Active Flock Stamp */}
            <button
              type="button"
              onClick={() => openOverlay("share")}
              title={`/${view.slug}`}
              className="group flex w-full items-center justify-between gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)]/95 px-3.5 py-2.5 text-left shadow-[0_1px_2px_rgba(0,0,0,0.02)] transition hover:border-[var(--ink-primary)]/40 hover:bg-[var(--bg-card)]"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: "var(--room-accent)" }}
                  />
                  {isTwelveWordSlug(view.slug)
                    ? isZh
                      ? "12 词私密快闪群"
                      : "12-word secret"
                    : isZh
                      ? "当前快闪群"
                      : "Current flock"}
                </p>
                <p className="font-mono-code mt-0.5 truncate text-sm font-bold text-[var(--ink-primary)]">
                  /{formatSlugShort(view.slug)}
                </p>
              </div>
              {view.hasPin ? (
                <KeyRound className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
              ) : (
                <Share2 className="h-4 w-4 shrink-0 text-[var(--ink-muted)] transition group-hover:text-[var(--ink-primary)]" />
              )}
            </button>

            {/* Primary Navigation Links (Views only — Sort lives in timeline header) */}
            <nav aria-label={isZh ? "快闪群导航" : "Flock navigation"} className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  if (focusedPostId) closeThread();
                  if (activeSort === "recaps") handleSortChange("recent");
                  setSelectedAuthorId(null);
                  setShowAiGenerator(false);
                  scrollToTopSmooth();
                }}
                className={`flex w-full items-center gap-3.5 rounded-full px-3.5 py-2.5 text-[15px] transition active:scale-[0.98] hover:bg-[var(--bg-subtle)] ${
                  !focusedPostId && activeSort !== "recaps" && !selectedAuthorId
                    ? "font-bold text-[var(--ink-primary)]"
                    : "font-medium text-[var(--ink-secondary)]"
                }`}
              >
                <Home className="h-5 w-5 shrink-0" />
                <span>{isZh ? "动态" : "Feed"}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSetFlockMode(true)}
                className="flex w-full items-center justify-between gap-2 rounded-full px-3.5 py-2.5 text-[15px] font-medium text-[var(--ink-secondary)] transition active:scale-[0.98] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <span className="flex items-center gap-3.5">
                  <AudioLines className="h-5 w-5 shrink-0" />
                  <span>{isZh ? "群潮" : "Flock"}</span>
                </span>
                <span className="font-mono-code rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                  {isZh ? "实时" : "Live"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileSearchOpen((v) => !v);
                  window.setTimeout(() => mobileSearchRef.current?.focus(), 60);
                }}
                aria-expanded={mobileSearchOpen || Boolean(searchQuery)}
                className={`flex w-full items-center gap-3.5 rounded-full px-3.5 py-2.5 text-[15px] transition active:scale-[0.98] hover:bg-[var(--bg-subtle)] xl:hidden ${
                  mobileSearchOpen || searchQuery
                    ? "font-bold text-[var(--ink-primary)]"
                    : "font-medium text-[var(--ink-secondary)]"
                }`}
              >
                <Search className="h-5 w-5 shrink-0" />
                <span>{isZh ? "搜索" : "Search"}</span>
              </button>

              <button
                type="button"
                data-notifications-trigger
                onClick={(e) => handleToggleNotifications(e.currentTarget)}
                aria-expanded={notificationsOpen}
                aria-haspopup="dialog"
                className={`flex w-full items-center justify-between gap-2 rounded-full px-3.5 py-2.5 text-[15px] transition active:scale-[0.98] hover:bg-[var(--bg-subtle)] ${
                  notificationsOpen
                    ? "font-bold text-[var(--ink-primary)]"
                    : "font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                <span className="flex items-center gap-3.5">
                  <span className="relative inline-flex shrink-0">
                    <Bell className="h-5 w-5" />
                    {unreadPersonalCount > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-sky-500 ring-2 ring-[var(--bg-canvas)]"
                      />
                    )}
                  </span>
                  <span>{isZh ? "消息" : "Activity"}</span>
                </span>
                {unreadPersonalCount > 0 && (
                  <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-mono-code text-[10px] font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                    {unreadPersonalCount > 99 ? "99+" : unreadPersonalCount}
                  </span>
                )}
              </button>

              {canShowAiNav && (
                <button
                  type="button"
                  onClick={handleToggleAiPanel}
                  aria-current={!focusedPostId && activeSort === "recaps" ? "page" : undefined}
                  className={`flex w-full items-center justify-between gap-2 rounded-full px-3.5 py-2.5 text-[15px] transition active:scale-[0.98] hover:bg-[var(--bg-subtle)] ${
                    !focusedPostId && activeSort === "recaps"
                      ? "font-bold text-[var(--ink-primary)]"
                      : "font-medium text-[var(--ink-secondary)]"
                  }`}
                >
                  <span className="flex items-center gap-3.5">
                    <Sparkles className="h-5 w-5 shrink-0" />
                    <span>{isZh ? "AI 摘要" : "AI Recaps"}</span>
                  </span>
                  {publicAiRecaps.length > 0 && (
                    <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 font-mono-code text-[10px] font-semibold tabular-nums text-[var(--ink-secondary)]">
                      {publicAiRecaps.length}
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => openOverlay("share")}
                className="flex w-full items-center gap-3.5 rounded-full px-3.5 py-2.5 text-[15px] font-medium text-[var(--ink-secondary)] transition active:scale-[0.98] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <Share2 className="h-5 w-5 shrink-0" />
                <span>{isZh ? "分享与 Bot" : "Share & Bots"}</span>
              </button>

              {view.isHost && (
                <button
                  type="button"
                  onClick={() => openOverlay("host")}
                  title={
                    !auth.user && !view.hasOwner
                      ? isZh
                        ? "主持人权限尚未绑定账号，点击查看备份方式"
                        : "Host access isn't backed up yet — open Host Controls to save it"
                      : undefined
                  }
                  className="flex w-full items-center gap-3.5 rounded-full px-3.5 py-2.5 text-[15px] font-medium text-[var(--ink-secondary)] transition active:scale-[0.98] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  <span className="relative inline-flex shrink-0">
                    <Crown className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                    {!auth.user && !view.hasOwner && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-[var(--bg-canvas)]"
                      />
                    )}
                  </span>
                  <span>{isZh ? "主持人设置" : "Host Controls"}</span>
                </button>
              )}
            </nav>

            {/* Primary Compose CTA: scrolls & focuses inline composer on desktop */}
            {!view.isFrozen && (
              <button
                type="button"
                onClick={focusDesktopComposer}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--accent-ink)] px-5 text-sm font-bold text-[var(--accent-contrast)] shadow-sm transition active:scale-[0.98] hover:opacity-90"
              >
                <Feather className="h-4 w-4" />
                <span>{isZh ? "发帖" : "New post"}</span>
              </button>
            )}
          </div>

          {/* Unified Identity Footer + Theme / Locale Controls */}
          <div className="shrink-0 space-y-2.5 border-t border-[var(--border-hairline)] pt-3">
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/90">
              <div className="flex items-center gap-2.5 px-2.5 py-2.5">
                <button
                  type="button"
                  onClick={openAvatarPicker}
                  title={
                    canChangeAvatar
                      ? isZh
                        ? "点击更换头像"
                        : "Click to change avatar"
                      : isZh
                        ? "此快闪群已锁定（只读）"
                        : "This flock is locked (read-only)"
                  }
                  aria-label={isZh ? "更换头像" : "Change your avatar"}
                  className={`group/av relative inline-flex shrink-0 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] ${
                    canChangeAvatar
                      ? "cursor-pointer hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] active:scale-95"
                      : "cursor-not-allowed opacity-80"
                  }`}
                >
                  <AvatarBadge
                    seed={view.me?.slotId ?? slug}
                    avatarId={myAvatarId}
                    isAgent={view.me?.isAgent ?? false}
                    colorHex={myColor}
                    size="sm"
                    className="rounded-full"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  {renderNameEditor(true)}
                  <p className="mt-0.5 truncate text-[11px] leading-tight text-[var(--ink-muted)]">
                    {accountStatusLabel}
                  </p>
                </div>
                {auth.user && nameInput === null && (
                  <AuthControls
                    triggerVariant="chevron"
                    dropdownAlign="left"
                    dropdownDirection="up"
                    onOpenAvatarPicker={openAvatarPicker}
                    onAuthChange={() => {
                      lastSyncedJsonRef.current = null;
                      void syncViewFromServer({ autoJoin: true });
                    }}
                  />
                )}
              </div>
              {!auth.user && (
                <div className="border-t border-[var(--border-hairline)]">
                  <AuthControls
                    triggerVariant="footer"
                    dropdownAlign="left"
                    dropdownDirection="up"
                    onAuthChange={() => {
                      lastSyncedJsonRef.current = null;
                      void syncViewFromServer({ autoJoin: true });
                    }}
                  />
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-1.5 px-1.5">
              <LocaleToggle />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectJoinSound(!joinSoundEnabled)}
                  aria-pressed={joinSoundEnabled}
                  aria-label={
                    joinSoundEnabled
                      ? isZh
                        ? "关闭群提示音（入群与回复）"
                        : "Mute room & reply chimes"
                      : isZh
                        ? "开启群提示音（入群与回复）"
                        : "Unmute room & reply chimes"
                  }
                  title={
                    joinSoundEnabled
                      ? isZh
                        ? "入群与回复提示音已开启"
                        : "Room & reply chimes on"
                      : isZh
                        ? "入群与回复提示音已静音"
                        : "Room & reply chimes muted"
                  }
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] transition hover:bg-[var(--bg-subtle)] ${
                    joinSoundEnabled
                      ? "text-[var(--ink-secondary)]"
                      : "text-[var(--ink-muted)] opacity-65"
                  }`}
                >
                  {joinSoundEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTheme(toggleActiveTheme())}
                  aria-label={isZh ? "切换主题" : "Toggle theme"}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)]"
                >
                  {theme === "dark" ? (
                    <Sun className="h-3.5 w-3.5" />
                  ) : (
                    <Moon className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* ================================================================ */}
        {/* CENTER TIMELINE COLUMN (Full-bleed mobile, 600px Twitter feed)   */}
        {/* ================================================================ */}
        <main className="flex min-h-dvh w-full min-w-0 max-w-[600px] flex-col border-[var(--border-hairline)] bg-[var(--bg-card)] sm:border-x">
          {/* Sticky Translucent Timeline Header + Compact Tabs */}
          <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-card)]/90 backdrop-blur-md">
            {/* Cartographic crosshair registration ticks at column border intersections */}
            <span aria-hidden="true" className="carto-tick -bottom-[5px] -left-[5px] hidden sm:block" />
            <span aria-hidden="true" className="carto-tick -right-[5px] -bottom-[5px] hidden sm:block" />

            {/* Mobile & Tablet Top Row (< lg): App icon, room name, user avatar */}
            <div className="flex h-11 items-center justify-between gap-2 px-[var(--room-px)] lg:hidden">
              <div className="flex min-w-0 items-center gap-2">
                <Link
                  href="/"
                  aria-label={isZh ? "Popflock 首页" : "Popflock home"}
                  className="inline-flex shrink-0 items-center rounded-full p-0.5 transition hover:bg-[var(--bg-subtle)]"
                >
                  <BrandMark size={24} />
                </Link>
                <button
                  type="button"
                  onClick={() => openOverlay("share")}
                  title={`/${view.slug}`}
                  className="flex min-w-0 items-center gap-1.5 rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-left transition active:scale-[0.97]"
                >
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: "var(--room-accent)" }}
                  />
                  <span className="font-mono-code truncate text-xs font-bold text-[var(--ink-primary)]">
                    /{formatSlugShort(view.slug)}
                  </span>
                  {isTwelveWordSlug(view.slug) && (
                    <span className="font-mono-code shrink-0 rounded bg-[var(--bg-subtle)] px-1 text-[9px] font-semibold text-[var(--ink-muted)]">
                      12w
                    </span>
                  )}
                  {view.hasPin && <KeyRound className="h-3 w-3 shrink-0 text-[var(--ink-muted)]" />}
                </button>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSetFlockMode(true)}
                  title={isZh ? "切换到全屏群潮模式" : "Open full-page Flock Mode"}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] active:scale-95"
                >
                  <AudioLines aria-hidden="true" className="h-3 w-3 text-[var(--room-accent)]" />
                  <span>{isZh ? "群潮" : "Flock"}</span>
                </button>
                <a
                  href={`/${view.slug}.md`}
                  title={
                    isZh
                      ? `AI Agent HTTP API 与 Markdown 实况 (/${view.slug}.md)`
                      : `AI Agent HTTP API & live Markdown (/${view.slug}.md)`
                  }
                  className="font-mono-code inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[10px] font-medium text-[var(--ink-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                >
                  <Terminal aria-hidden="true" className="h-2.5 w-2.5" />
                  <span>.md</span>
                </a>
                <button
                  type="button"
                  data-notifications-trigger
                  onClick={(e) => handleToggleNotifications(e.currentTarget)}
                  aria-expanded={notificationsOpen}
                  aria-haspopup="dialog"
                  aria-label={
                    unreadPersonalCount > 0
                      ? isZh
                        ? `与我相关（${unreadPersonalCount} 条未读）`
                        : `Activity (${unreadPersonalCount} unread)`
                      : isZh
                        ? "与我相关"
                        : "Activity"
                  }
                  title={isZh ? "与我相关" : "Activity"}
                  className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] active:scale-95"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {unreadPersonalCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 inline-flex min-w-[14px] items-center justify-center rounded-full bg-sky-500 px-1 text-[9px] font-bold leading-[14px] text-white ring-2 ring-[var(--bg-card)]"
                    >
                      {unreadPersonalCount > 9 ? "9+" : unreadPersonalCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => openOverlay("menu")}
                  aria-label={isZh ? "账号与偏好设置" : "Account & preferences"}
                  title={isZh ? "账号与偏好设置" : "Account & preferences"}
                  className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] p-0.5 transition hover:bg-[var(--bg-subtle)] active:scale-95"
                >
                  {auth.user && !auth.effectiveAvatarId && auth.user.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={auth.user.avatarUrl}
                      alt={auth.effectiveDisplayName || auth.user.displayName || myName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full rounded-full object-cover"
                    />
                  ) : (
                    <AvatarBadge
                      seed={auth.user?.id ?? view.me?.slotId ?? slug}
                      avatarId={auth.user ? auth.effectiveAvatarId ?? myAvatarId : myAvatarId}
                      isAgent={!auth.user && (view.me?.isAgent ?? false)}
                      colorHex={myColor}
                      size="sm"
                      className="size-full rounded-full border-0 shadow-none"
                    />
                  )}
                  {view.isHost && !auth.user && !view.hasOwner && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-[var(--bg-card)]"
                    />
                  )}
                </button>
              </div>
            </div>

            {/* Desktop Header Row (lg+) */}
            <div className="hidden items-center justify-between gap-3 px-[var(--room-px)] pt-3 pb-1 lg:flex">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: "var(--room-accent)" }}
                  />
                  <h1
                    title={`/${view.slug}`}
                    className="font-mono-code truncate text-base font-bold tracking-tight text-[var(--ink-primary)]"
                  >
                    /{formatSlugShort(view.slug)}
                  </h1>
                  {isTwelveWordSlug(view.slug) && (
                    <button
                      type="button"
                      onClick={() => openOverlay("share")}
                      title={isZh ? "查看全部 12 个词" : "View all 12 words"}
                      className="font-mono-code shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                    >
                      {isZh ? "12 词" : "12 words"}
                    </button>
                  )}
                  {view.hasPin && (
                    <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                  )}
                </div>
                <p className="text-xs text-[var(--ink-muted)]">
                  {isZh
                    ? `${postCount} 条帖子 · ${participantCount} 位成员${activeParticipantCount > 0 ? ` · ${activeParticipantCount} 人活跃` : ""}`
                    : `${postCount} ${postCount === 1 ? "post" : "posts"} · ${participantCount} ${participantCount === 1 ? "member" : "members"}${activeParticipantCount > 0 ? ` · ${activeParticipantCount} active` : ""}`}
                </p>
              </div>
              <a
                href={`/${view.slug}.md`}
                title={
                  isZh
                    ? `AI Agent HTTP API 与 Markdown 实况 (/${view.slug}.md)`
                    : `AI Agent HTTP API & live Markdown transcript (/${view.slug}.md)`
                }
                className="font-mono-code inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                <Terminal aria-hidden="true" className="h-3 w-3" />
                <span>{isTwelveWordSlug(view.slug) ? ".md" : `/${view.slug}.md`}</span>
              </a>
            </div>

            {/* Focused Thread Bar OR Compact Underline Tabs */}
            {focusedPostId ? (
              <div className="flex items-center justify-between gap-2 px-[var(--room-px)] py-2">
                <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
                  <button
                    type="button"
                    onClick={closeThread}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] active:scale-95"
                  >
                    <ArrowLeft aria-hidden="true" className="size-3.5" />
                    <span>{isZh ? "返回全部" : "All posts"}</span>
                  </button>
                  {focusedThread && focusedThread.ancestors.length > 0 && (
                    <nav
                      aria-label={isZh ? "讨论层级路径" : "Thread breadcrumb"}
                      className="flex min-w-0 items-center gap-1 text-[11px] text-[var(--ink-muted)]"
                    >
                      {focusedThread.ancestors.slice(-2).map((anc) => (
                        <React.Fragment key={anc.id}>
                          <ChevronRight aria-hidden="true" className="size-3 shrink-0 opacity-60" />
                          <a
                            href={buildThreadPath(view.slug, anc.id)}
                            onClick={(e) => {
                              if (
                                e.metaKey ||
                                e.ctrlKey ||
                                e.shiftKey ||
                                e.altKey ||
                                e.button !== 0
                              ) {
                                return;
                              }
                              e.preventDefault();
                              openThread(anc.id);
                            }}
                            className="max-w-[96px] truncate rounded-md px-1 py-0.5 font-medium transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                          >
                            {anc.displayName}
                          </a>
                        </React.Fragment>
                      ))}
                    </nav>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => { void handleCopyFocusedThreadUrl(); }}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-95"
                >
                  {copiedThreadUrl ? (
                    <Check aria-hidden="true" className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Link2 aria-hidden="true" className="size-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedThreadUrl
                      ? isZh ? "已复制" : "Copied"
                      : isZh ? "复制链接" : "Copy link"}
                  </span>
                </button>
              </div>
            ) : (
            <div
              role="tablist"
              aria-label={isZh ? "时间线筛选" : "Timeline tabs"}
              className="flex items-center overflow-x-auto px-[var(--room-px)]"
            >
              <div className="-ml-2.5 flex items-center gap-1 lg:-ml-3 lg:gap-2">
                {sortTabs.map((tab, idx) => {
                  const active = activeSort === tab.id;
                  return (
                    <button
                      key={tab.id}
                      ref={(el) => {
                        sortTabRefs.current[idx] = el;
                      }}
                      type="button"
                      role="tab"
                      tabIndex={active ? 0 : -1}
                      aria-selected={active}
                      onClick={() => handleSortChange(tab.id)}
                      onKeyDown={(e) => {
                        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                        e.preventDefault();
                        const delta = e.key === "ArrowRight" ? 1 : -1;
                        const nextIdx = (idx + delta + sortTabs.length) % sortTabs.length;
                        handleSortChange(sortTabs[nextIdx].id);
                        sortTabRefs.current[nextIdx]?.focus();
                      }}
                      className={`relative flex h-10 min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-2.5 text-[13px] transition-colors hover:text-[var(--ink-primary)] lg:h-11 lg:px-3 lg:text-sm ${
                        active
                          ? "font-semibold text-[var(--ink-primary)]"
                          : "font-medium text-[var(--ink-muted)]"
                      }`}
                    >
                      <span>{tab.label}</span>
                      {typeof tab.count === "number" && tab.count > 0 && (
                        <span className="font-mono-code text-[11px] font-medium tabular-nums opacity-65 lg:text-xs">
                          {tab.count}
                        </span>
                      )}
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-2.5 bottom-0 h-[2px] rounded-full lg:inset-x-3 lg:h-[2.5px]"
                          style={{ backgroundColor: "var(--room-accent)" }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            )}
          </header>

          <div className="flex-1">
          {/* Floating "↑ N new posts" pill when scrolled down */}
          {!focusedPostId && activeSort !== "recaps" && bufferedNewPosts && bufferedNewPosts.count > 0 && (
            <div className="pointer-events-none sticky top-[calc(5.25rem+env(safe-area-inset-top))] z-20 flex h-0 justify-center overflow-visible lg:top-[6.5rem]">
              <button
                type="button"
                onClick={() => flushBufferedView(true)}
                className="animate-panel-enter pointer-events-auto mt-2.5 inline-flex h-9 items-center gap-2 rounded-full bg-[var(--accent-ink)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)] shadow-lg ring-1 ring-black/10 transition hover:opacity-92 active:scale-95 dark:ring-white/10"
              >
                <ArrowUp aria-hidden="true" className="size-3.5 shrink-0" />
                {bufferedNewPosts.authors.length > 0 && (
                  <span className="inline-flex -space-x-1.5">
                    {bufferedNewPosts.authors.map((author) => (
                      <AvatarBadge
                        key={author.authorId}
                        seed={author.authorId}
                        avatarId={author.avatarId ?? undefined}
                        isAgent={author.isAgent}
                        colorHex={getAuthorColor(author.colorId).hex}
                        size="2xs"
                        className="rounded-full ring-1 ring-[var(--accent-ink)]"
                      />
                    ))}
                  </span>
                )}
                <span className="tabular-nums">
                  {isZh
                    ? `${bufferedNewPosts.count} 条新帖`
                    : `${bufferedNewPosts.count} new ${
                        bufferedNewPosts.count === 1 ? "post" : "posts"
                      }`}
                </span>
              </button>
            </div>
          )}

          {focusedPostId ? (
            focusedThread ? (
              <div>
                {/* Compact Ancestor Context Trail */}
                {focusedThread.ancestors.length > 0 && (
                  <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/20 px-[var(--room-px)] py-2">
                    {(() => {
                      const allAncestors = focusedThread.ancestors;
                      const collapsedMiddleCount =
                        !showAllAncestors && allAncestors.length > 2
                          ? allAncestors.length - 2
                          : 0;
                      const visibleAncestors =
                        collapsedMiddleCount > 0
                          ? [allAncestors[0], allAncestors[allAncestors.length - 1]]
                          : allAncestors;
                      return (
                        <div className="space-y-1">
                          {visibleAncestors.map((anc, idx) => {
                            const ancColor = getAuthorColor(anc.colorId).hex;
                            const ancHref = buildThreadPath(view.slug, anc.id);
                            const snippet = anc.isMasked
                              ? isZh
                                ? "盲投内容已隐藏"
                                : "Hidden in Blind Mode"
                              : anc.content.replace(/\s+/g, " ").trim() ||
                                (anc.attachments?.length
                                  ? isZh
                                    ? `[${anc.attachments.length} 张图片]`
                                    : `[${anc.attachments.length} ${anc.attachments.length === 1 ? "image" : "images"}]`
                                  : "");
                            return (
                              <React.Fragment key={anc.id}>
                                <a
                                  href={ancHref}
                                  onClick={(e) => {
                                    if (
                                      e.metaKey ||
                                      e.ctrlKey ||
                                      e.shiftKey ||
                                      e.altKey ||
                                      e.button !== 0
                                    ) {
                                      return;
                                    }
                                    e.preventDefault();
                                    openThread(anc.id);
                                  }}
                                  className="group/anc flex items-start gap-2.5 rounded-xl px-1.5 py-1.5 transition hover:bg-[var(--bg-subtle)]/70"
                                >
                                  <div className="flex w-7 shrink-0 flex-col items-center">
                                    <AvatarBadge
                                      seed={anc.authorId ?? anc.id}
                                      avatarId={anc.avatarId ?? undefined}
                                      isAgent={anc.isAgent}
                                      colorHex={ancColor}
                                      size="xs"
                                      className="rounded-full"
                                    />
                                    <span
                                      aria-hidden="true"
                                      className="mt-1 h-4 w-[1.5px] rounded-full bg-[var(--border-strong)]/60"
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1 pt-0.5">
                                    <div className="flex items-center gap-1.5 text-xs">
                                      <span className="truncate font-semibold text-[var(--ink-primary)] group-hover/anc:underline">
                                        {anc.displayName}
                                      </span>
                                      <span className="text-[var(--ink-muted)]">·</span>
                                      <time
                                        dateTime={anc.createdAt}
                                        className="shrink-0 text-[11px] text-[var(--ink-muted)]"
                                      >
                                        {formatRelativeTime(anc.createdAt, undefined, locale)}
                                      </time>
                                    </div>
                                    {snippet && (
                                      <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-[var(--ink-secondary)]">
                                        {snippet}
                                      </p>
                                    )}
                                  </div>
                                </a>

                                {collapsedMiddleCount > 0 && idx === 0 && (
                                  <div className="pl-2">
                                    <button
                                      type="button"
                                      onClick={() => setShowAllAncestors(true)}
                                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                                    >
                                      <span>
                                        {isZh
                                          ? `展开中间 ${collapsedMiddleCount} 条上下文`
                                          : `Show ${collapsedMiddleCount} earlier ${
                                              collapsedMiddleCount === 1 ? "reply" : "replies"
                                            }`}
                                      </span>
                                    </button>
                                  </div>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {renderThreadSection(focusedThread, {
                  isFocused: true,
                  allowFilterExpansion: false,
                })}
              </div>
            ) : (
              <div className="px-6 py-16 text-center">
                <p className="text-sm font-semibold text-[var(--ink-primary)]">
                  {isZh ? "未找到该子讨论" : "Thread not found"}
                </p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  {isZh
                    ? "该发言可能已被隐藏，或链接地址有误。"
                    : "This post may have been hidden or the link is no longer valid."}
                </p>
                <button
                  type="button"
                  onClick={closeThread}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90"
                >
                  <ArrowLeft aria-hidden="true" className="size-3.5" />
                  <span>{isZh ? `返回 /${formatSlugShort(view.slug)}` : `Back to /${formatSlugShort(view.slug)}`}</span>
                </button>
              </div>
            )
          ) : (
          <>
          {/* Expandable Mobile/Tablet Search Bar (< xl) */}
          {(mobileSearchOpen || searchQuery) && (
            <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/25 px-[var(--room-px)] py-2 xl:hidden">
              <div className="relative flex items-center">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 size-4 text-[var(--ink-muted)]"
                />
                <input
                  ref={mobileSearchRef}
                  type="text"
                  inputMode="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isZh ? `搜索 /${formatSlugShort(view.slug)} 的帖子与投票…` : `Search /${formatSlugShort(view.slug)} posts & polls…`}
                  aria-label={isZh ? "搜索帖子" : "Search posts"}
                  className="h-9 w-full rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] pr-8 pl-9 text-base outline-none focus:border-[var(--ink-primary)] focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]/20 sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setMobileSearchOpen(false);
                  }}
                  aria-label={isZh ? "关闭搜索" : "Close search"}
                  className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeSort === "recaps" ? (
            <AiOrganizePanel
              recaps={visibleAiRecaps}
              totalRecapCount={publicAiRecaps.length}
              searchQuery={deferredSearchQuery}
              mentions={roomMentions}
              isHost={view.isHost}
              showGenerator={showAiGenerator}
              aiConfigured={view.aiConfigured}
              aiCallsUsed={view.aiCallsUsed ?? 0}
              aiCallsLimit={view.aiCallsLimit ?? null}
              loading={aiLoading}
              error={aiError?.[isZh ? 1 : 0] ?? null}
              onToggleGenerator={setShowAiGenerator}
              onRun={handleRunAi}
              onDeleteRecap={view.isHost ? handleDeleteAiRecap : undefined}
              onUpgrade={() => auth.openUpgradeModal("ai")}
            />
          ) : (
            <>
          {/* Mobile/Tablet Members Strip + Compact Self-Identity Control (< xl) */}
          {(participants.length > 0 || !view.isFrozen) && (
            <div className="border-b border-[var(--border-hairline)] px-[var(--room-px)] py-2 xl:hidden">
              <div className="flex items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label={isZh ? `${participantCount} 位成员` : `${participantCount} members in flock`}
                  className="flex min-w-0 items-center gap-2 overflow-x-auto py-0.5"
                >
                  {participants.map((participant, idx) => {
                    const color = getAuthorColor(participant.colorId);
                    const isSelected = activeAuthorFilter === participant.authorId;
                    const isTypingNow = typingPeers.has(participant.authorId);
                    const isRecentlyActive = isTypingNow || isParticipantActive(participant);
                    const beaconColor = isTypingNow
                      ? "bg-sky-500"
                      : participant.agentStatus === "thinking"
                        ? "bg-amber-500"
                        : "bg-emerald-500";
                    const delayMs = (idx * 340) % 2400;
                    return (
                      <button
                        key={participant.authorId}
                        type="button"
                        onClick={() =>
                          setSelectedAuthorId((current) =>
                            current === participant.authorId ? null : participant.authorId
                          )
                        }
                        aria-pressed={isSelected}
                        title={
                          isZh
                            ? `筛选 ${participant.displayName} 的帖子`
                            : `Filter posts by ${participant.displayName}`
                        }
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-1 text-xs transition active:scale-95 ${
                          isSelected
                            ? "border-[var(--ink-primary)] bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)]"
                        }`}
                      >
                        <span className="relative shrink-0">
                          <AvatarBadge
                            seed={participant.authorId}
                            avatarId={participant.avatarId ?? undefined}
                            isAgent={participant.isAgent}
                            colorHex={color.hex}
                            size="xs"
                            className="rounded-full"
                          />
                          {isRecentlyActive && (
                            <span
                              aria-hidden="true"
                              className={`animate-live-beacon pointer-events-none absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full ${beaconColor} ring-1 ring-[var(--bg-card)]`}
                              style={{ animationDelay: `${delayMs}ms` }}
                            />
                          )}
                        </span>
                        <span className="max-w-[96px] truncate font-medium">
                          {participant.displayName}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {!view.isFrozen && (
                  <button
                    type="button"
                    onClick={() => setMobileIdentityOpen((open) => !open)}
                    aria-expanded={mobileIdentityOpen}
                    aria-label={isZh ? "编辑我的昵称与头像" : "Edit your display name and avatar"}
                    title={isZh ? "编辑我的昵称与头像" : "Edit your display name and avatar"}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs font-medium transition active:scale-95 lg:hidden ${
                      mobileIdentityOpen
                        ? "border-[var(--ink-primary)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <AvatarBadge
                      seed={view.me?.slotId ?? slug}
                      avatarId={myAvatarId}
                      isAgent={view.me?.isAgent ?? false}
                      colorHex={myColor}
                      size="xs"
                      className="rounded-full"
                    />
                    <PenLine aria-hidden="true" className="size-3" />
                  </button>
                )}
              </div>

              {mobileIdentityOpen && !view.isFrozen && (
                <div className="mt-2 flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80 px-2.5 py-2 lg:hidden">
                  <button
                    type="button"
                    onClick={openAvatarPicker}
                    title={isZh ? "点击更换头像" : "Click to change avatar"}
                    aria-label={isZh ? "更换头像" : "Change your avatar"}
                    className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full transition hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] active:scale-95"
                  >
                    <AvatarBadge
                      seed={view.me?.slotId ?? slug}
                      avatarId={myAvatarId}
                      isAgent={view.me?.isAgent ?? false}
                      colorHex={myColor}
                      size="sm"
                      className="rounded-full"
                    />
                  </button>
                  <div className="min-w-0 flex-1">{renderNameEditor(false)}</div>
                  <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
                    {isZh ? `${postCount} 帖` : `${postCount} ${postCount === 1 ? "post" : "posts"}`}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Pinned Flock Topic / Prompt Strip */}
          {(view.prompt || view.isHost) && (
            <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/25 px-[var(--room-px)] py-2">
              {editingPromptInline && view.isHost ? (
                <form onSubmit={handleSaveInlinePrompt} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    autoFocus
                    maxLength={280}
                    value={inlinePromptDraft}
                    onChange={(e) => setInlinePromptDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setEditingPromptInline(false);
                    }}
                    aria-label={isZh ? "快闪群话题" : "Flock topic"}
                    placeholder={isZh ? "为这个快闪群写个话题或问题…" : "Set a pinned topic or question for this flock…"}
                    className="min-w-[180px] flex-1 rounded-full border border-[var(--ink-primary)] bg-[var(--bg-card)] px-3.5 py-1.5 text-base outline-none sm:text-sm"
                  />
                  <button
                    type="submit"
                    className="h-8 rounded-full bg-[var(--accent-ink)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)]"
                  >
                    {isZh ? "保存" : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPromptInline(false)}
                    className="h-8 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 text-xs text-[var(--ink-muted)]"
                  >
                    {isZh ? "取消" : "Cancel"}
                  </button>
                </form>
              ) : view.prompt ? (
                view.isHost ? (
                  <button
                    type="button"
                    onClick={() => {
                      setInlinePromptDraft(view.prompt);
                      setEditingPromptInline(true);
                    }}
                    aria-label={isZh ? "编辑置顶话题" : "Edit pinned topic"}
                    title={isZh ? "点击编辑话题" : "Click to edit pinned topic"}
                    className="group/topic flex w-full items-start justify-between gap-2 text-left text-[15px] font-semibold leading-snug text-[var(--ink-primary)] transition hover:opacity-80"
                  >
                    <span className="min-w-0 flex-1">
                      <MentionText text={view.prompt} mentions={roomMentions} />
                    </span>
                    <PenLine
                      aria-hidden="true"
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] transition group-hover/topic:text-[var(--ink-primary)]"
                    />
                  </button>
                ) : (
                  <p className="text-[15px] font-semibold leading-snug text-[var(--ink-primary)]">
                    <MentionText text={view.prompt} mentions={roomMentions} />
                  </p>
                )
              ) : view.isHost ? (
                <button
                  type="button"
                  onClick={() => {
                    setInlinePromptDraft("");
                    setEditingPromptInline(true);
                  }}
                  className="text-xs font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink-primary)] hover:underline"
                >
                  {isZh ? "+ 添加置顶话题或提问" : "+ Add a pinned topic or question"}
                </button>
              ) : null}
              {!editingPromptInline &&
                (promptLinks.subFlocks.length > 0 || promptLinks.externalUrls.length > 0) && (
                <PostLinksPreview
                  currentSlug={view.slug}
                  subFlocks={promptLinks.subFlocks}
                  externalUrls={promptLinks.externalUrls}
                  previewsBySlug={linkPreviews}
                  onOpenThread={openThread}
                  isZh={isZh}
                />
                )}
            </div>
          )}

          {/* Twitter-style Inline Composer (Desktop lg+; mobile uses the FAB compose sheet) */}
          {view.isFrozen ? (
            <div
              role="status"
              className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-[var(--room-px)] py-2.5 text-xs font-medium text-[var(--ink-secondary)]"
            >
              <Lock aria-hidden="true" className="size-4 text-[var(--ink-muted)]" />
              {isZh ? "此快闪群已锁定，当前为只读模式。" : "This flock is locked and read-only."}
            </div>
          ) : (
            <section
              aria-label={isZh ? "发布新帖" : "Compose post"}
              className="hidden border-b border-[var(--border-strong)]/80 bg-[var(--bg-subtle)]/90 px-[var(--room-px)] pt-3 pb-2.5 transition-colors focus-within:bg-[var(--bg-subtle)] lg:block"
            >
              <div className="flex gap-[var(--room-gap)]">
                <div className="flex w-[var(--room-avatar)] shrink-0 flex-col items-center">
                  <button
                    type="button"
                    onClick={openAvatarPicker}
                    title={isZh ? "点击更换头像" : "Click to change avatar"}
                    aria-label={isZh ? "更换头像" : "Change your avatar"}
                    className="inline-flex cursor-pointer items-center justify-center rounded-full transition hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] active:scale-95"
                  >
                    <AvatarBadge
                      seed={view.me?.slotId ?? slug}
                      avatarId={myAvatarId}
                      isAgent={view.me?.isAgent ?? false}
                      colorHex={myColor}
                      size="md"
                      className="rounded-full"
                    />
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <RoomComposer
                    slug={view.slug}
                    votingEnabled={view.votingEnabled}
                    pending={posting}
                    textareaRef={composerRef}
                    insertMentionRef={desktopInsertMentionRef}
                    mentionCandidates={mentionCandidates}
                    onTypingActivity={(active) => emitTyping(null, null, active)}
                    onSubmitPost={submitRootPost}
                    onShowToast={showToast}
                  />
                </div>
              </div>
            </section>
          )}

          {/* Tracked Sub-Flocks & Links Directory (shown on Links tab) */}
          {activeSort === "links" &&
            (trackedLinksSummary.subFlocks.length > 0 ||
              trackedLinksSummary.externalUrls.length > 0) && (
              <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/25 px-[var(--room-px)] py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                    {trackedLinksSummary.subFlocks.length > 0 ? (
                      <GitBranch className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                    )}
                    {isZh
                      ? "本群分享的链接与关联群"
                      : "Shared links & linked flocks"}
                  </span>
                  <span className="font-mono-code text-[11px] tabular-nums text-[var(--ink-muted)]">
                    {trackedLinksSummary.subFlocks.length +
                      trackedLinksSummary.externalUrls.length}
                  </span>
                </div>
                <PostLinksPreview
                  currentSlug={view.slug}
                  subFlocks={trackedLinksSummary.subFlocks}
                  externalUrls={trackedLinksSummary.externalUrls}
                  previewsBySlug={linkPreviews}
                  onOpenThread={openThread}
                  isZh={isZh}
                />
              </div>
            )}

          {/* Active Author Filter Banner */}
          {selectedParticipant && (
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-[var(--room-px)] py-2 text-xs">
              <span className="text-[var(--ink-secondary)]">
                {isZh ? "仅看来自 " : "Showing posts from "}
                <strong className="text-[var(--ink-primary)]">{selectedParticipant.displayName}</strong>
              </span>
              <button
                type="button"
                onClick={() => setSelectedAuthorId(null)}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <span>{isZh ? "清除" : "Clear"}</span>
                <X className="size-3" />
              </button>
            </div>
          )}

          {/* Whisper-quiet root typing indicator */}
          {activeSort === "recent" &&
            !deferredSearchQuery.trim() &&
            !activeAuthorFilter &&
            rootTypingPeers.length > 0 && (
              <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-[var(--room-px)] py-1.5">
                {renderTypingStrip(rootTypingPeers, "post")}
              </div>
            )}

          {/* Single-Column Twitter Timeline */}
          {visibleThreads.length > 0 ? (
            <div className="divide-y divide-[var(--border-hairline)]">
              {visibleThreads.map((thread, idx) => (
                <React.Fragment key={postKeysRef.current.get(thread.root.id) ?? thread.root.id}>
                  {unreadDividerIndex === idx && (
                    <div
                      role="separator"
                      aria-label={
                        isZh ? "上次离开后的新动态" : "New since your last visit"
                      }
                      className="flex items-center gap-2.5 bg-[var(--bg-canvas)]/50 px-[var(--room-px)] py-1.5"
                    >
                      <span aria-hidden="true" className="h-px flex-1 bg-sky-500/30" />
                      <span className="shrink-0 text-[10.5px] font-medium tracking-wide text-sky-700 dark:text-sky-300">
                        {isZh ? "上次离开后的新动态" : "New since your last visit"}
                      </span>
                      <span aria-hidden="true" className="h-px flex-1 bg-sky-500/30" />
                      <button
                        type="button"
                        onClick={() => setDividerDismissed(true)}
                        aria-label={isZh ? "隐藏分隔线" : "Dismiss divider"}
                        title={isZh ? "隐藏分隔线" : "Dismiss"}
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                  {renderThreadSection(thread, { allowFilterExpansion: true })}
                </React.Fragment>
              ))}
            </div>
          ) : (
            <div className="px-6 py-16 text-center">
              <p className="text-sm font-semibold text-[var(--ink-primary)]">
                {threads.length === 0
                  ? (isZh ? "这里还很安静" : "Nothing posted yet")
                  : (isZh ? "没有匹配的帖子" : "No matching posts")}
              </p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                {threads.length === 0
                  ? (isZh ? "发第一条帖子，或发起投票开启讨论。" : "Drop the first post or poll to kick things off.")
                  : (isZh ? "试试换个关键词或清除筛选。" : "Try clearing your search or filter.")}
              </p>
            </div>
          )}
            </>
          )}
          </>
          )}
          </div>

          {/* Subtle Bottom Freeze Countdown Strip (separate feed utility strip above mobile footer / sticky desktop footer) */}
          <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-[var(--border-hairline)] bg-[var(--bg-card)]/95 backdrop-blur-md lg:sticky lg:inset-x-auto lg:bottom-0 lg:z-20 lg:mt-auto lg:w-full lg:bg-[var(--bg-card)]/92">
            <FreezeCountdownBar
              expiresAt={view.expiresAt}
              isFrozen={view.isFrozen}
              isHost={view.isHost}
              onExtendClick={view.isHost ? () => openOverlay("host") : undefined}
              onUnfreezeClick={view.isHost ? () => void handleHostPatch({ isFrozen: false }) : undefined}
              onExpire={() => void syncViewFromServer()}
            />
          </div>
        </main>

        {/* ================================================================ */}
        {/* RIGHT SIDEBAR (Desktop xl+): Search + Room Info + Who's Live     */}
        {/* ================================================================ */}
        <aside className="sticky top-0 hidden h-dvh w-[320px] shrink-0 overflow-y-auto px-4 py-3.5 xl:block">
          <div className="space-y-4">
            {/* Twitter-style Search Pill */}
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--ink-muted)]"
              />
              <input
                ref={desktopSearchRef}
                type="text"
                inputMode="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                aria-label={isZh ? "搜索帖子" : "Search posts"}
                placeholder={isZh ? `搜索 /${formatSlugShort(view.slug)}…` : `Search /${formatSlugShort(view.slug)}…`}
                className={`h-10 w-full rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 pl-10 text-sm outline-none transition placeholder:text-[var(--ink-muted)] focus:border-[var(--ink-primary)] focus:bg-[var(--bg-card)] focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]/20 ${
                  searchQuery ? "pr-9" : "pr-10"
                }`}
              />
              {!searchQuery && (
                <kbd
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)]/80 px-1.5 py-0.5 font-mono-code text-[10px] font-medium text-[var(--ink-muted)]"
                >
                  /
                </kbd>
              )}
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={isZh ? "清除搜索" : "Clear search"}
                  className="absolute top-1/2 right-2.5 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--ink-primary)] text-[var(--accent-contrast)]"
                >
                  <X aria-hidden="true" className="size-3" />
                </button>
              )}
            </div>

            {/* About This Flock Card */}
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/95 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold tracking-tight text-[var(--ink-primary)]">
                  {isZh ? "关于此快闪群" : "About this flock"}
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                  {view.isFrozen ? (
                    <>
                      <Lock className="h-3 w-3 text-[var(--ink-muted)]" />
                      {isZh ? "已锁定" : "Locked"}
                    </>
                  ) : (
                    <>
                      <Clock className="h-3 w-3" />
                      {formatTimeRemaining(view.expiresAt, clockMs, locale)}
                    </>
                  )}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-center">
                <div className="rounded-xl bg-[var(--bg-canvas)]/70 px-3 py-2">
                  <p className="text-base font-bold tabular-nums text-[var(--ink-primary)]">
                    {postCount}
                  </p>
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    {isZh ? "帖子" : "Posts"}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--bg-canvas)]/70 px-3 py-2">
                  <p className="text-base font-bold tabular-nums text-[var(--ink-primary)]">
                    {participantCount}
                  </p>
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    {isZh ? "成员" : "Members"}
                  </p>
                </div>
              </div>
            </div>

            {/* Always-visible QR Code Card */}
            <SidebarQrCard
              slug={view.slug}
              hasPin={view.hasPin}
              portalOriginRef={qrPortalOriginRef}
              portalActive={portalFlights.length > 0 || Boolean(latestPortalJoiner)}
              portalPulseKey={portalPulseKey}
              recentJoinerName={latestPortalJoiner?.displayName ?? null}
              onOpenBigScreen={() => openOverlay("share-qr")}
            />

            {/* Members Card */}
            <div
              ref={membersCardRef}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]/95 p-4"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold tracking-tight text-[var(--ink-primary)]">
                    {isZh ? "群成员" : "Members"}
                  </h2>
                  {activeParticipantCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      {isZh ? `${activeParticipantCount} 活跃` : `${activeParticipantCount} active`}
                    </span>
                  )}
                </div>
                {selectedParticipant && (
                  <button
                    type="button"
                    onClick={() => setSelectedAuthorId(null)}
                    className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                  >
                    {isZh ? "显示全部" : "Show all"}
                  </button>
                )}
              </div>

              <div className="space-y-1">
                {participants.map((participant, idx) => {
                  const color = getAuthorColor(participant.colorId);
                  const isSelected = activeAuthorFilter === participant.authorId;
                  const isTypingNow = typingPeers.has(participant.authorId);
                  const isRecentlyActive = isTypingNow || isParticipantActive(participant);
                  const beaconColor = isTypingNow
                    ? "bg-sky-500"
                    : participant.agentStatus === "thinking"
                      ? "bg-amber-500"
                      : "bg-emerald-500";
                  const isPortalInFlight = inFlightMemberIds.has(participant.authorId);
                  const isPortalLanded = landedMemberIds.has(participant.authorId);
                  const delayMs = (idx * 340) % 2400;
                  return (
                    <div
                      key={participant.authorId}
                      className={`group/member flex w-full items-center gap-1 rounded-xl px-2 py-2 transition ${
                        isSelected
                          ? "bg-[var(--bg-subtle)] ring-1 ring-[var(--border-strong)]"
                          : "hover:bg-[var(--bg-subtle)]/60"
                      } ${isPortalInFlight ? "scale-[0.97] opacity-35" : ""} ${
                        isPortalLanded ? "animate-member-land" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (activeSort === "recaps") handleSortChange("recent");
                          setSelectedAuthorId((current) =>
                            current === participant.authorId ? null : participant.authorId
                          );
                        }}
                        aria-pressed={isSelected}
                        title={
                          isZh
                            ? `筛选 ${participant.displayName} 的帖子`
                            : `Filter posts by ${participant.displayName}`
                        }
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left focus-visible:outline-none"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            data-member-avatar={participant.authorId}
                            className="relative shrink-0"
                          >
                            <AvatarBadge
                              seed={participant.authorId}
                              avatarId={participant.avatarId ?? undefined}
                              isAgent={participant.isAgent}
                              colorHex={color.hex}
                              size="sm"
                              className="rounded-full"
                            />
                            {isRecentlyActive && (
                              <span
                                aria-hidden="true"
                                className={`animate-live-beacon pointer-events-none absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ${beaconColor} ring-2 ring-[var(--bg-card)]`}
                                style={{ animationDelay: `${delayMs}ms` }}
                              />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-semibold text-[var(--ink-primary)]">
                                {participant.displayName}
                              </span>
                              {participant.isAgent && (
                                <span className="shrink-0 rounded-full bg-blue-500/10 px-1.5 py-px font-mono-code text-[9px] font-semibold text-blue-700 dark:text-blue-300">
                                  BOT
                                </span>
                              )}
                              {participant.isHost && (
                                <span className="shrink-0 rounded-full bg-amber-500/10 px-1.5 py-px font-mono-code text-[9px] font-semibold text-amber-800 dark:text-amber-300">
                                  {isZh ? "主持" : "HOST"}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--ink-muted)]">
                              {isZh
                                ? `${participant.postCount} 条帖子`
                                : `${participant.postCount} ${participant.postCount === 1 ? "post" : "posts"}`}
                              {isTypingNow ? (
                                <span className="ml-1 font-medium text-sky-600 dark:text-sky-400">
                                  · {isZh ? "正在输入…" : "typing…"}
                                </span>
                              ) : (
                                participant.isAgent &&
                                participant.agentStatus && (
                                  <span className="ml-1 text-[var(--ink-secondary)]">
                                    ·{" "}
                                    {participant.agentStatus === "thinking"
                                      ? isZh
                                        ? "思考中…"
                                        : "Thinking…"
                                      : isZh
                                        ? "监听中"
                                        : "Listening"}
                                  </span>
                                )
                              )}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 text-[11px] font-medium transition ${
                            isSelected
                              ? "text-[var(--ink-primary)]"
                              : "text-[var(--ink-muted)] opacity-0 group-hover/member:opacity-100 group-focus-within/member:opacity-100"
                          }`}
                        >
                          {isSelected ? (isZh ? "筛选中" : "Filtered") : (isZh ? "筛选" : "Filter")}
                        </span>
                      </button>
                      {!view.isFrozen && !participant.isMine && (
                        <button
                          type="button"
                          onClick={() => handleInsertMentionFromMember(participant.displayName)}
                          aria-label={
                            isZh
                              ? `在输入框中 @${participant.displayName}`
                              : `Mention @${participant.displayName}`
                          }
                          title={
                            isZh
                              ? `提及 @${participant.displayName}`
                              : `Mention @${participant.displayName}`
                          }
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] opacity-0 transition hover:bg-[var(--bg-card)] hover:text-[var(--ink-primary)] focus-visible:opacity-100 group-hover/member:opacity-100"
                        >
                          <AtSign className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile Floating Compose Button (Twitter FAB) */}
      {!view.isFrozen && (
        <button
          type="button"
          inert={overlayOpen}
          onClick={openComposeModal}
          aria-label={isZh ? "发布新帖" : "New post"}
          className="fixed right-4 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-30 inline-flex h-13 w-13 items-center justify-center rounded-full bg-[var(--accent-ink)] text-[var(--accent-contrast)] shadow-[0_8px_24px_rgba(0,0,0,0.22)] transition active:scale-95 lg:hidden"
        >
          <Feather className="h-5 w-5" />
        </button>
      )}

      {/* Mobile Twitter-style Bottom Tab Bar */}
      <nav
        inert={overlayOpen}
        aria-label={isZh ? "移动端导航" : "Mobile navigation"}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <div className={`mx-auto grid h-14 max-w-[600px] ${canShowAiNav ? "grid-cols-4" : "grid-cols-3"}`}>
          <button
            type="button"
            onClick={() => {
              if (focusedPostId) closeThread();
              handleSortChange("recent");
              setSelectedAuthorId(null);
              setMobileSearchOpen(false);
              setShowAiGenerator(false);
              scrollToTopSmooth();
            }}
            aria-label={isZh ? "动态" : "Feed"}
            className={`flex flex-col items-center justify-center gap-1 text-[10px] leading-none font-medium transition active:scale-95 ${
              !focusedPostId && !mobileSearchOpen && activeSort !== "recaps"
                ? "text-[var(--ink-primary)]"
                : "text-[var(--ink-muted)]"
            }`}
          >
            <Home className="h-5 w-5" />
            <span>{isZh ? "动态" : "Feed"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSearchOpen((v) => !v);
              window.setTimeout(() => mobileSearchRef.current?.focus(), 60);
            }}
            aria-expanded={mobileSearchOpen || Boolean(searchQuery)}
            aria-label={isZh ? "搜索" : "Search"}
            className={`flex flex-col items-center justify-center gap-1 text-[10px] leading-none font-medium transition active:scale-95 ${
              mobileSearchOpen || searchQuery
                ? "text-[var(--ink-primary)]"
                : "text-[var(--ink-muted)]"
            }`}
          >
            <Search className="h-5 w-5" />
            <span>{isZh ? "搜索" : "Search"}</span>
          </button>

          {canShowAiNav && (
            <button
              type="button"
              onClick={handleToggleAiPanel}
              aria-current={!focusedPostId && !mobileSearchOpen && activeSort === "recaps" ? "page" : undefined}
              aria-label={isZh ? "AI 摘要" : "AI Recaps"}
              className={`relative flex flex-col items-center justify-center gap-1 text-[10px] leading-none font-medium transition active:scale-95 ${
                !focusedPostId && !mobileSearchOpen && activeSort === "recaps"
                  ? "text-[var(--ink-primary)]"
                  : "text-[var(--ink-muted)]"
              }`}
            >
              <Sparkles className="h-5 w-5" />
              <span>
                {publicAiRecaps.length > 0
                  ? isZh
                    ? `AI 摘要 (${publicAiRecaps.length})`
                    : `AI Recaps (${publicAiRecaps.length})`
                  : isZh
                    ? "AI 摘要"
                    : "AI Recaps"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openOverlay("share")}
            aria-label={isZh ? "分享与 Bot" : "Share & Bots"}
            className="flex flex-col items-center justify-center gap-1 text-[10px] leading-none font-medium text-[var(--ink-muted)] transition active:scale-95 hover:text-[var(--ink-primary)]"
          >
            <Share2 className="h-5 w-5" />
            <span>{isZh ? "分享" : "Share"}</span>
          </button>
        </div>
      </nav>
      </>
      )}

      {/* Modals & Drawers — conditionally mounted to keep DOM light and scroll locks isolated */}
      {!view.isFrozen && overlay === "compose" && (
        <div
          data-room-overlay
          data-compose-overlay
          onKeyDown={(e) => {
            if (e.key === "Escape" && !avatarPickerOpen) closeOverlay();
          }}
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto px-3 pt-12 pb-8 sm:px-4 sm:pt-20"
        >
          <div
            aria-hidden="true"
            onClick={closeOverlay}
            className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isZh ? "发布新帖" : "Compose new post"}
            tabIndex={-1}
            className="animate-panel-enter relative z-10 w-full max-w-[580px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.45)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5">
              <button
                type="button"
                onClick={closeOverlay}
                aria-label={isZh ? "关闭发帖弹窗" : "Close compose dialog"}
                className="-ml-1.5 inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:h-8 sm:w-8"
              >
                <X className="h-4 w-4" />
              </button>
              <span
                title={`/${view.slug}`}
                className="font-mono-code max-w-[260px] truncate rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]"
              >
                /{formatSlugShort(view.slug)}
              </span>
            </div>
            <div className="flex gap-[var(--room-gap)] px-4 pt-3 pb-2.5">
              <div className="flex w-[var(--room-avatar)] shrink-0 flex-col items-center">
                <button
                  type="button"
                  onClick={openAvatarPicker}
                  title={isZh ? "点击更换头像" : "Click to change avatar"}
                  aria-label={isZh ? "更换头像" : "Change your avatar"}
                  className="inline-flex cursor-pointer items-center justify-center rounded-full transition hover:scale-105 hover:ring-2 hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] active:scale-95"
                >
                  <AvatarBadge
                    seed={view.me?.slotId ?? slug}
                    avatarId={myAvatarId}
                    isAgent={view.me?.isAgent ?? false}
                    colorHex={myColor}
                    size="md"
                    className="rounded-full"
                  />
                </button>
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center gap-1.5">
                  {renderNameEditor(true)}
                </div>
                <RoomComposer
                  slug={view.slug}
                  votingEnabled={view.votingEnabled}
                  pending={posting}
                  modalMode
                  insertMentionRef={modalInsertMentionRef}
                  mentionCandidates={mentionCandidates}
                  onTypingActivity={(active) => emitTyping(null, null, active)}
                  onSubmitPost={submitModalPost}
                  onShowToast={showToast}
                />
              </div>
            </div>
          </div>
        </div>
      )}
      {avatarPickerOpen && (
        <AvatarPickerModal
          currentAvatarId={resolvedMyAvatarId}
          colorHex={myColor}
          displayName={myName}
          onSelect={handleSelectAvatar}
          onClose={closeAvatarPicker}
        />
      )}
      {lightbox && (
        <ImageLightbox
          state={lightbox}
          onClose={() => setLightbox(null)}
          onChangeIndex={(index) =>
            setLightbox((curr) => (curr ? { ...curr, index } : null))
          }
          isZh={isZh}
        />
      )}
      {(overlay === "share" || overlay === "share-qr") && (
        <ShareModal
          open
          initialBigScreen={overlay === "share-qr"}
          view={view}
          latestPortalJoiner={latestPortalJoiner}
          joinSoundEnabled={joinSoundEnabled}
          onSelectJoinSound={handleSelectJoinSound}
          onClose={closeOverlay}
        />
      )}
      {overlay === "menu" && (
        <RoomMenuModal
          open
          currentSlug={view.slug}
          theme={theme}
          onSelectTheme={(next) => setTheme(setActiveTheme(next))}
          joinSoundEnabled={joinSoundEnabled}
          onSelectJoinSound={handleSelectJoinSound}
          isHost={view.isHost}
          hostNeedsBackup={view.isHost && !auth.user && !view.hasOwner}
          myName={myName}
          myAvatarId={myAvatarId}
          myColor={myColor}
          seed={view.me?.slotId ?? slug}
          isAgent={view.me?.isAgent ?? false}
          canChangeAvatar={canChangeAvatar}
          onOpenHostControls={() => openOverlay("host")}
          onOpenAvatarPicker={openAvatarPicker}
          onAuthChange={() => {
            lastSyncedJsonRef.current = null;
            void syncViewFromServer({ autoJoin: true });
          }}
          onClose={closeOverlay}
        />
      )}
      {view.isHost && overlay === "host" && (
        <HostDrawer
          open
          view={view}
          hasLocalHostToken={Boolean(loadCacheCredentials(slug).hostToken)}
          backupLinkCopied={backupLinkCopied}
          claimingHost={claimingHost}
          onCopyBackupLink={() => { void handleCopyBackupHostLink(); }}
          onClaimHost={() => handleClaimHost(false)}
          onPatch={handleHostPatch}
          onDelete={handleDeleteFlock}
          onClose={closeOverlay}
        />
      )}

      {portalFlights.length > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
        >
          {portalFlights.map((flight) => (
            <div
              key={flight.eventId}
              className="qr-portal-drop-flight fixed"
              style={
                {
                  left: `${flight.startX}px`,
                  top: `${flight.startY}px`,
                  "--drop-dx": `${flight.dx}px`,
                  "--drop-dy": `${flight.dy}px`,
                } as React.CSSProperties
              }
            >
              <AvatarBadge
                seed={flight.authorId}
                avatarId={flight.avatarId ?? undefined}
                isAgent={flight.isAgent}
                colorHex={flight.colorHex}
                size="md"
                eager
                className="rounded-full shadow-[0_10px_24px_rgba(0,0,0,0.28)] ring-2 ring-white"
              />
            </div>
          ))}
        </div>
      )}

      {notificationsOpen && (
        <NotificationsPopover
          open={notificationsOpen}
          anchorRect={notificationsAnchorRect}
          items={notifications}
          unreadCount={unreadPersonalCount}
          browserNotifySupported={browserNotifyPermission !== "unsupported"}
          browserNotifyEnabled={browserNotifyEnabled}
          browserNotifyPermission={browserNotifyPermission}
          onToggleBrowserNotify={handleToggleBrowserNotify}
          onSelectItem={handleJumpToNotification}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onClose={() => setNotificationsOpen(false)}
        />
      )}

      {floatingToast}
    </div>
  );
}
