"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Lock,
  Moon,
  PenLine,
  Plus,
  Search,
  Share2,
  Snowflake,
  Sparkles,
  Sun,
  Terminal,
  ThumbsUp,
} from "lucide-react";
import { AgentApiModal } from "./AgentApiModal";
import { AiOrganizePanel } from "./AiOrganizePanel";
import { AuthorCard } from "./AuthorCard";
import { BrandMark } from "./BrandMark";
import { HostDrawer } from "./HostDrawer";
import { PinGate } from "./PinGate";
import { ShareModal } from "./ShareModal";
import {
  clearCachePin,
  getActiveTheme,
  loadCacheCredentials,
  loadPreferredName,
  saveCacheCredentials,
  savePreferredName,
  toggleActiveTheme,
} from "@/lib/client-storage";
import { getAuthorColor } from "@/lib/colors";
import { formatTimeRemaining } from "@/lib/formatters";
import { LocaleToggle, useLocale } from "@/lib/i18n";
import type { HostPatchInput } from "@/lib/store";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import type {
  AiOrganizeMode,
  PinnedAiSummary,
  PublicCacheView,
  PublicSlotView,
} from "@/lib/types";

type SortMode = "mine" | "recent" | "votes";
type RoomOverlay = "share" | "host" | "api";
type RoomUpdate = (view: PublicCacheView) => PublicCacheView;
type Message = [en: string, zh: string];

const ZH_API_ERRORS: Record<string, string> = {
  NOT_FOUND: "此空间不存在或已过期。",
  PIN_REQUIRED: "请输入正确的 PIN。",
  INVALID_PIN: "PIN 必须为 4 至 16 个字符。",
  CACHE_FROZEN: "空间已冻结，暂时无法执行此操作。",
  JOIN_REQUIRED: "请先加入空间再试。",
  HOST_REQUIRED: "只有主持人可以更改空间设置。",
  VOTING_DISABLED: "主持人已关闭点赞投票。",
  VOTE_LIMIT_REACHED: "点赞票已用完。撤回一票后即可为此帖点赞。",
  SLOT_NOT_FOUND: "找不到此帖子。",
  POST_NOT_FOUND: "找不到此帖子。",
  PARENT_NOT_FOUND: "找不到要回复的帖子。",
  FORBIDDEN_POST: "只能编辑自己的帖子。",
  EMPTY_POST: "请先输入帖子内容。",
  INVALID_AUTHOR_TOKEN: "此空间的作者令牌无效。",
  BLIND_MODE_ACTIVE: "盲写模式下，揭晓后才能对此帖进行投票或回复。",
  AI_UNAVAILABLE: "请先添加可见的帖子，再运行 AI 整理。",
  AI_RATE_LIMITED: "AI 整理请求过于频繁，请稍后重试。",
  AI_TIMEOUT: "AI 整理超时，请稍后重试。",
  AI_UPSTREAM_ERROR: "AI 服务暂时不可用，请稍后重试。",
  AI_EMPTY_RESPONSE: "AI 未返回整理结果，请重试。",
};

function apiMessage(data: { error?: string; code?: string }, fallback: Message): Message {
  if (data.code === "AI_UNAVAILABLE" && data.error?.toLowerCase().includes("blind")) {
    return [
      data.error,
      "盲写模式下无法运行 AI 整理，请先由主持人揭晓所有帖子。",
    ];
  }
  return [data.error || fallback[0], (data.code && ZH_API_ERRORS[data.code]) || fallback[1]];
}

function applyHostPatch(view: PublicCacheView, patch: HostPatchInput): PublicCacheView {
  const isBlind = patch.isBlind ?? view.isBlind;
  let pinnedAiSummary = patch.pinnedAiSummary === undefined
    ? view.pinnedAiSummary
    : patch.pinnedAiSummary;
  let hiddenCount = view.hiddenCount;
  let slots = view.slots;

  if (patch.hideSlotId || patch.unhideSlotId) {
    slots = slots.map((slot) => {
      const isHidden = slot.id === patch.unhideSlotId || slot.id === patch.hideSlotId
        ? slot.id !== patch.unhideSlotId
        : slot.isHidden;
      if (slot.id === patch.hideSlotId) pinnedAiSummary = null;
      if (isHidden === slot.isHidden) return slot;
      hiddenCount += isHidden ? 1 : -1;
      return { ...slot, isHidden };
    });
  }

  return {
    ...view,
    isBlind,
    pinnedAiSummary: isBlind ? null : pinnedAiSummary,
    isFrozen: patch.isFrozen ?? view.isFrozen,
    votingEnabled: patch.votingEnabled ?? view.votingEnabled,
    maxVotesPerAuthor: patch.maxVotesPerAuthor ?? view.maxVotesPerAuthor,
    prompt: patch.prompt?.trim() ?? view.prompt,
    slots,
    hiddenCount,
  };
}

function maskBlindSlots(view: PublicCacheView): PublicCacheView {
  if (!view.isBlind) return view;
  return {
    ...view,
    slots: view.slots.map((slot) => {
      if (slot.isMine || slot.isMasked) return slot;
      const length = slot.contentLength;
      return {
        ...slot,
        content: "",
        originalContent: null,
        editedAt: null,
        contentLength: 0,
        isMasked: true,
        maskedSize: length === 0 ? "empty" : length <= 60 ? "short" : length <= 240 ? "medium" : "long",
      };
    }),
  };
}

type ReplyTarget = { postId: string; rootId: string; displayName: string };
type ReplyDraft = ReplyTarget & { content: string };
type PostWriteResponse = {
  authorToken?: string;
  postId?: string;
  view: PublicCacheView;
};

interface Thread {
  root: PublicSlotView;
  replies: PublicSlotView[];
  latestActivity: number;
  topVotes: number;
  isMine: boolean;
}

const LOCAL_POST_PREFIX = "pending:";
const replyRail = "ml-3 mt-2 space-y-2 border-l-2 border-[var(--border-hairline)] pl-2.5 sm:ml-4 sm:pl-3.5";

function groupThreads(posts: PublicSlotView[], byId: Map<string, PublicSlotView>) {
  const rootById = new Map<string, string>();
  const threads = new Map<string, Thread>();
  const byCreation = [...posts].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  for (const start of byCreation) {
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
    const thread = threads.get(rootId) ?? {
      root,
      replies: [],
      latestActivity: Date.parse(root.createdAt),
      topVotes: root.voteCount,
      isMine: root.isMine,
    };
    if (start.id !== rootId) thread.replies.push(start);
    thread.latestActivity = Math.max(thread.latestActivity, Date.parse(start.editedAt ?? start.createdAt));
    thread.topVotes = Math.max(thread.topVotes, start.voteCount);
    thread.isMine ||= start.isMine;
    threads.set(rootId, thread);
  }
  return { threads: Array.from(threads.values()), rootById };
}

function PostComposer({
  value,
  onChange,
  onSubmit,
  onCancel,
  pending,
  textareaRef,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  pending: boolean;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const { isZh } = useLocale();
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const inputRef = textareaRef ?? ownRef;
  const isReply = Boolean(onCancel);
  const label = isReply
    ? (isZh ? "写下回复…" : "Write a reply…")
    : (isZh ? "写下新帖…" : "Write a new post…");

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const resize = () => {
      input.style.height = "auto";
      input.style.height = `${input.scrollHeight}px`;
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [value, inputRef]);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending && value.trim()) onSubmit();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (onCancel && event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }
      }}
    >
      <textarea
        ref={inputRef}
        autoFocus={isReply}
        disabled={pending}
        rows={2}
        maxLength={64_000}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        placeholder={label}
        className="block max-h-48 w-full resize-none rounded-md bg-transparent text-base leading-relaxed text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)] focus-visible:ring-1 focus-visible:ring-[var(--border-strong)] disabled:opacity-60 sm:text-sm"
      />
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {isZh ? "发布即锁定 · 修改标红" : "Locks on post · edits show in red"}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {onCancel && (
            <button type="button" onClick={onCancel} className="rounded-md px-2 py-1.5 text-xs font-medium text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)]">
              {isZh ? "取消" : "Cancel"}
            </button>
          )}
          <button
            type="submit"
            disabled={pending || !value.trim()}
            className="rounded-lg bg-[var(--accent-ink)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-contrast)] shadow-sm transition active:scale-95 disabled:opacity-45"
          >
            {isReply ? (isZh ? "回复" : "Reply") : (isZh ? "发布" : "Post")}
          </button>
        </div>
      </div>
    </form>
  );
}

function useCacheRealtime(
  slug: string,
  storageMode: PublicCacheView["storageMode"] | null,
  hasPin: boolean,
  refresh: () => Promise<PublicCacheView | null>
) {
  const channelRef = useRef<ReturnType<NonNullable<ReturnType<typeof getSupabaseBrowserClient>>["channel"]> | null>(null);

  useEffect(() => {
    if (!storageMode) return;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void refresh();
      }, 140);
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") scheduleRefresh();
    };

    const supabase = storageMode === "supabase" ? getSupabaseBrowserClient() : null;
    const channel = supabase?.channel(`geocache:${slug}`, { config: { broadcast: { self: false } } });
    let events: EventSource | null = null;
    if (channel) {
      channelRef.current = channel;
      channel.on("broadcast", { event: "sync" }, scheduleRefresh).subscribe((status) => {
        if (status === "SUBSCRIBED") scheduleRefresh();
      });
    } else if (!hasPin) {
      events = new EventSource(`/api/caches/${slug}/events`);
      events.addEventListener("sync", scheduleRefresh);
    }

    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", refreshWhenVisible);
    const poll = setInterval(refreshWhenVisible, 4_000);
    return () => {
      clearInterval(poll);
      if (refreshTimer) clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refreshWhenVisible);
      events?.close();
      if (channel) {
        channelRef.current = null;
        void supabase?.removeChannel(channel);
      }
    };
  }, [slug, storageMode, hasPin, refresh]);

  return useCallback(() => {
    void channelRef.current?.send({
      type: "broadcast",
      event: "sync",
      payload: { type: "sync", slug, updatedAt: new Date().toISOString() },
    });
  }, [slug]);
}

export function CacheRoom({ slug }: { slug: string }) {
  return <CacheRoomContent key={slug} slug={slug} />;
}

function CacheRoomContent({ slug }: { slug: string }) {
  const router = useRouter();
  const { locale, isZh } = useLocale();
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

  const [composerContent, setComposerContent] = useState("");
  const [replyingTo, setReplyingTo] = useState<ReplyDraft | null>(null);
  const [nameInput, setNameInput] = useState<string | null>(null);
  const [preferredName, setPreferredName] = useState("");
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);
  const nextLocalPostId = useRef(0);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const seenPostIdsRef = useRef<Set<string> | null>(null);
  const postKeysRef = useRef(new Map<string, string>());
  const [poppingIds, setPoppingIds] = useState<Set<string>>(() => new Set());
  const popTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [searchQuery, setSearchQuery] = useState("");
  const [overlay, setOverlay] = useState<RoomOverlay | null>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const overlayTriggerRef = useRef<HTMLElement | null>(null);
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [editingPromptInline, setEditingPromptInline] = useState(false);
  const [inlinePromptDraft, setInlinePromptDraft] = useState("");
  const [localAiResult, setLocalAiResult] = useState<{
    summary: PinnedAiSummary;
    isBlind: boolean;
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<Message | null>(null);
  const [copiedSlug, setCopiedSlug] = useState(false);
  const [toast, setToast] = useState<{ message: Message; id: number } | null>(null);
  const toastIdRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const lastPinnedKeyRef = useRef<string | null>(null);

  const showToast = useCallback((message: Message) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, id: ++toastIdRef.current });
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    setTheme(getActiveTheme());
    setPreferredName(loadPreferredName());
    const timers = popTimers.current;
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const publishRoomView = useCallback(() => {
    const confirmed = confirmedViewRef.current;
    if (!confirmed) return;
    const next = pendingRoomUpdatesRef.current.reduce((current, apply) => apply(current), confirmed);
    const postIds = next.slots.filter((slot) => slot.isPublished).map((slot) => slot.id);
    const seen = seenPostIdsRef.current;
    if (!seen) {
      seenPostIdsRef.current = new Set(postIds);
    } else {
      const entering = postIds.filter((id) => !seen.has(id));
      for (const id of entering) seen.add(id);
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
    currentViewRef.current = maskBlindSlots(next);
    setView(currentViewRef.current);
  }, []);

  const confirmRoomView = useCallback((next: PublicCacheView, bumpMutation = true) => {
    confirmedViewRef.current = next;
    if (bumpMutation) roomRevisionRef.current++;
    publishRoomView();
  }, [publishRoomView]);

  const buildAuthHeaders = useCallback(
    (overridePin?: string): HeadersInit => {
      const creds = loadCacheCredentials(slug);
      const headers: Record<string, string> = {};
      if (creds.authorToken) headers["X-Author-Token"] = creds.authorToken;
      if (creds.hostToken) headers["X-Host-Token"] = creds.hostToken;
      const pin = overridePin ?? creds.pin;
      if (pin) headers["X-Cache-Pin"] = pin;
      return headers;
    },
    [slug]
  );

  const syncViewFromServer = useCallback(
    async (opts?: { overridePin?: string; autoJoin?: boolean }) => {
      if (pendingRoomUpdatesRef.current.length) return null;
      const readSeq = ++readSeqRef.current;
      const revision = roomRevisionRef.current;
      const isStaleRead = () =>
        readSeq !== readSeqRef.current ||
        revision !== roomRevisionRef.current ||
        pendingRoomUpdatesRef.current.length > 0;
      try {
        const res = await fetch(`/api/caches/${slug}`, {
          headers: buildAuthHeaders(opts?.overridePin),
          cache: "no-store",
        });
        if (isStaleRead()) return null;

        if (res.status === 404) {
          setStatus("not_found");
          return null;
        }

        if (res.status === 401) {
          if (opts?.overridePin) {
            setPinError(true);
          } else {
            clearCachePin(slug);
          }
          setStatus("pin_required");
          return null;
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          if (isStaleRead()) return null;
          setErrorMsg(apiMessage(errData, ["Could not load cache.", "无法加载空间。"]));
          setStatus("error");
          return null;
        }

        let data = (await res.json()) as PublicCacheView;
        if (isStaleRead()) return null;

        if (opts?.overridePin) {
          saveCacheCredentials(slug, { pin: opts.overridePin });
          setPinError(false);
        }

        // Establish the session identity and its room color before composing.
        if (opts?.autoJoin && !data.me && !data.isFrozen) {
          const preferredName = loadPreferredName();
          const joinRes = await fetch(`/api/caches/${slug}/join`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...buildAuthHeaders(opts?.overridePin),
            },
            body: JSON.stringify({
              displayName: preferredName || undefined,
            }),
          });
          if (joinRes.ok) {
            const joined = (await joinRes.json()) as {
              authorToken: string;
              slotId: string;
              view: PublicCacheView;
            };
            if (isStaleRead()) return null;
            saveCacheCredentials(slug, { authorToken: joined.authorToken });
            data = joined.view;
          }
        }

        if (isStaleRead()) return null;
        const prevHiddenCount = confirmedViewRef.current?.hiddenCount ?? 0;
        confirmRoomView(data, false);
        setStatus("ready");
        if (data.hiddenCount > prevHiddenCount) {
          setLocalAiResult(null);
        }

        const nextPinnedKey = data.pinnedAiSummary?.generatedAt ?? null;
        const prevPinnedKey = lastPinnedKeyRef.current;
        if (nextPinnedKey !== prevPinnedKey) {
          lastPinnedKeyRef.current = nextPinnedKey;
          if (nextPinnedKey) {
            // A newly pinned summary supersedes any older local run and opens for the room
            setLocalAiResult(null);
            setShowAiPanel(true);
          } else if (prevPinnedKey) {
            setLocalAiResult((curr) =>
              curr?.summary.generatedAt === prevPinnedKey ? null : curr
            );
          }
        }

        return data;
      } catch {
        if (isStaleRead()) return null;
        setErrorMsg(["Network error loading cache.", "网络连接失败，无法加载空间。"]);
        setStatus((curr) => (curr === "ready" ? curr : "error"));
        return null;
      }
    },
    [slug, buildAuthHeaders, confirmRoomView]
  );

  const broadcastRoomSync = useCacheRealtime(
    slug,
    status === "ready" ? view?.storageMode ?? null : null,
    view?.hasPin ?? false,
    syncViewFromServer
  );

  // Initial load + auto-join
  useEffect(() => {
    setStatus("loading");
    syncViewFromServer({ autoJoin: true });
  }, [syncViewFromServer]);

  const overlayOpen = status === "ready" && overlay !== null;
  useEffect(() => {
    if (!overlayOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [overlayOpen]);

  useEffect(() => {
    if (overlayOpen) {
      roomRef.current
        ?.querySelector<HTMLElement>("[data-room-overlay]:not([inert]) [role=dialog]")
        ?.focus({ preventScroll: true });
    } else {
      overlayTriggerRef.current?.focus({ preventScroll: true });
      overlayTriggerRef.current = null;
    }
  }, [overlay, overlayOpen]);

  const openOverlay = (next: RoomOverlay) => {
    if (!overlayOpen && document.activeElement instanceof HTMLElement) {
      overlayTriggerRef.current = document.activeElement;
    }
    setOverlay(next);
  };

  const queueRoomUpdate = (
    apply: RoomUpdate,
    request: (confirmed: PublicCacheView) => Promise<PublicCacheView | null>
  ) => {
    roomRevisionRef.current++;
    pendingRoomUpdatesRef.current.push(apply);
    publishRoomView();

    // Send writes in order so each response can be rebased under the remaining optimistic changes.
    const completion = roomQueueRef.current.then(async () => {
      const confirmed = confirmedViewRef.current;
      const result = confirmed && await request(confirmed);
      pendingRoomUpdatesRef.current.shift();
      if (result) confirmRoomView(result);
      else publishRoomView();

      if (!pendingRoomUpdatesRef.current.length) void syncViewFromServer();
      return Boolean(result);
    });
    roomQueueRef.current = completion.then(() => {});
    return completion;
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOverlay(null);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ".") {
        e.preventDefault();
        setShowAiPanel((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const writePost = async (
    action: "create" | "edit" | "rename",
    body: { content?: string; parentId?: string | null; postId?: string; displayName?: string }
  ): Promise<PostWriteResponse | null> => {
    const messages: Record<typeof action, Message> = {
      create: ["Could not publish post.", "未能发布帖子。"],
      edit: ["Could not save edits.", "未能保存修改。"],
      rename: ["Could not update display name.", "未能更新显示名称。"],
    };
    const fallback = messages[action];
    try {
      const creating = action === "create";
      const res = await fetch(`/api/caches/${slug}/${creating ? "posts" : "slot"}`, {
        method: creating ? "POST" : "PUT",
        headers: { "Content-Type": "application/json", ...buildAuthHeaders() },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(apiMessage(data, fallback));
        return null;
      }
      const result = data as PostWriteResponse;
      if (result.authorToken) saveCacheCredentials(slug, { authorToken: result.authorToken });
      broadcastRoomSync();
      return result;
    } catch {
      showToast(fallback);
      return null;
    }
  };

  const handleCreatePost = async (content: string, parentId: string | null) => {
    const current = currentViewRef.current;
    if (!current || current.isFrozen || !content.trim() || postingRef.current) return false;
    const parent = current.slots.find((slot) => slot.id === parentId);
    if (parentId && (!parent?.isPublished || parent.isHidden || parent.isMasked)) return false;

    postingRef.current = true;
    setPosting(true);
    const tempId = `${LOCAL_POST_PREFIX}${++nextLocalPostId.current}`;
    const createdAt = new Date().toISOString();
    const fallbackName = preferredName || (isZh ? "你" : "You");
    const optimisticSlot: PublicSlotView = {
      id: tempId,
      content,
      originalContent: content,
      parentId,
      editedAt: null,
      isPublished: true,
      contentLength: content.length,
      displayName: current.me?.displayName ?? fallbackName,
      colorId: current.me?.colorId ?? "slate",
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

    const posted = await queueRoomUpdate(
      (base) => ({
        ...base,
        slots: [
          ...base.slots,
          base.me ? {
            ...optimisticSlot,
            displayName: base.me.displayName,
            colorId: base.me.colorId,
          } : optimisticSlot,
        ],
      }),
      async (confirmed) => {
        const result = await writePost("create", {
          content,
          parentId,
          displayName: confirmed.me ? undefined : preferredName || undefined,
        });
        if (!result) return null;
        if (result.postId) {
          seenPostIdsRef.current?.add(result.postId);
          // Keep the same card mounted when the temporary ID is replaced by the server ID.
          postKeysRef.current.set(result.postId, tempId);
        }
        return result.view;
      }
    );
    postingRef.current = false;
    setPosting(false);
    return posted;
  };

  const submitPost = async (reply?: ReplyDraft) => {
    if (postingRef.current) return;
    const content = reply?.content ?? composerContent;
    if (reply) setReplyingTo(null);
    else setComposerContent("");

    if (await handleCreatePost(content, reply?.postId ?? null)) return;
    if (reply) setReplyingTo((current) => current ?? reply);
    else setComposerContent((current) => current || content);
  };

  const handleSaveRedline = (postId: string, content: string) => {
    const current = currentViewRef.current;
    const post = current?.slots.find((slot) => slot.id === postId);
    if (current?.isFrozen || !post?.isMine || !post.isPublished) return Promise.resolve(false);
    const editedAt = new Date().toISOString();
    return queueRoomUpdate(
      (base) => ({
        ...base,
        slots: base.slots.map((slot) => slot.id === postId ? {
          ...slot,
          originalContent: slot.originalContent ?? slot.content,
          content,
          contentLength: content.length,
          editedAt,
          updatedAt: editedAt,
        } : slot),
      }),
      async () => (await writePost("edit", { postId, content }))?.view ?? null
    );
  };

  const handleNameSave = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const displayName = nameInput?.replace(/\s+/g, " ").trim();
    setNameInput(null);
    const current = currentViewRef.current;
    if (!current || current.isFrozen || !displayName || displayName === current.me?.displayName) return;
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
        slots: base.slots.map((slot) => slot.isMine ? { ...slot, displayName } : slot),
      }),
      async () => {
        const result = await writePost("rename", { displayName });
        if (!result) return null;
        const savedName = result.view.me?.displayName ?? displayName;
        savePreferredName(savedName);
        setPreferredName(savedName);
        return result.view;
      }
    );
  };

  const handleToggleVote = (targetSlotId: string) => {
    const current = currentViewRef.current;
    const target = current?.slots.find((slot) => slot.id === targetSlotId);
    if (!current || !target || target.isMasked || target.isHidden || current.isFrozen || !current.votingEnabled) return;
    if (!current.mySlotId) {
      showToast(["Join the cache before voting.", "请先加入空间再投票。"]);
      return;
    }

    const votedByMe = !target.votedByMe;
    if (votedByMe && current.maxVotesPerAuthor > 0 && current.myVotesUsed >= current.maxVotesPerAuthor) {
      showToast(["Vote limit reached. Remove another vote first.", ZH_API_ERRORS.VOTE_LIMIT_REACHED]);
      return;
    }

    void queueRoomUpdate(
      (base) => {
        const slot = base.slots.find((item) => item.id === targetSlotId);
        if (!slot || slot.votedByMe === votedByMe) return base;
        const delta = votedByMe ? 1 : -1;
        return {
          ...base,
          myVotesUsed: base.myVotesUsed + delta,
          slots: base.slots.map((item) => item.id === targetSlotId
            ? { ...item, votedByMe, voteCount: item.voteCount + delta }
            : item
          ),
        };
      },
      async (confirmed) => {
        if (confirmed.slots.find((slot) => slot.id === targetSlotId)?.votedByMe === votedByMe) {
          return confirmed;
        }
        try {
          const res = await fetch(`/api/caches/${slug}/vote`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...buildAuthHeaders(),
            },
            body: JSON.stringify({ targetSlotId }),
          });
          const data = await res.json();
          if (!res.ok) {
            showToast(apiMessage(data, ["Could not update vote.", "未能更新点赞。"]));
            return null;
          }
          broadcastRoomSync();
          return data.view as PublicCacheView;
        } catch {
          showToast(["Network error while voting.", "网络连接失败，未能更新点赞。"]);
          return null;
        }
      }
    );
  };

  const handleHostPatch = (patch: HostPatchInput) => {
    if (!currentViewRef.current?.isHost) return Promise.resolve(false);
    const sequence = ++hostSeqRef.current;
    return queueRoomUpdate(
      (base) => applyHostPatch(base, patch),
      async () => {
        try {
          const res = await fetch(`/api/caches/${slug}/host`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              ...buildAuthHeaders(),
            },
            body: JSON.stringify(patch),
          });
          const data = await res.json();
          if (!res.ok) {
            showToast(apiMessage(data, ["Host update failed.", "未能更新主持人设置。"]));
            return null;
          }
          if (patch.pin !== undefined) {
            if (patch.pin) {
              saveCacheCredentials(slug, { pin: patch.pin });
              showToast(["PIN updated.", "PIN 已更新。"]);
            } else {
              clearCachePin(slug);
              showToast(["PIN removed.", "PIN 已移除。"]);
            }
          } else if (patch.ttlHours !== undefined) {
            showToast(["Expiration extended.", "空间有效期已延长。"]);
          } else if (sequence === hostSeqRef.current) {
            if (patch.isBlind === false) {
              showToast(["All posts revealed.", "所有帖子已揭晓。"]);
            } else if (patch.isBlind === true) {
              showToast(["Blind Mode enabled.", "盲写模式已开启。"]);
            } else if (patch.isFrozen !== undefined) {
              showToast(patch.isFrozen
                ? ["Cache frozen (read-only).", "空间已冻结，仅可查看。"]
                : ["Cache unfrozen.", "空间已解除冻结。"]);
            } else if (patch.prompt !== undefined) {
              showToast(["Prompt updated.", "主题已更新。"]);
            } else if (patch.pinnedAiSummary !== undefined) {
              showToast(patch.pinnedAiSummary
                ? ["AI synthesis pinned for everyone.", "AI 整理结果已置顶，所有人可见。"]
                : ["AI synthesis unpinned.", "已取消置顶 AI 整理结果。"]);
            }
          }

          const confirmed = data.view as PublicCacheView;
          if (patch.pinnedAiSummary !== undefined || patch.isBlind || patch.hideSlotId) {
            lastPinnedKeyRef.current = confirmed.pinnedAiSummary?.generatedAt ?? null;
            setLocalAiResult(null);
          }
          broadcastRoomSync();
          return confirmed;
        } catch {
          showToast(["Network error updating settings.", "网络连接失败，未能更新设置。"]);
          return null;
        }
      }
    );
  };

  const handleRunAi = async (
    mode: AiOrganizeMode,
    customPrompt: string,
    pinResult: boolean,
    reveal = false
  ) => {
    setAiLoading(true);
    setAiError(null);
    try {
      if (reveal && !(await handleHostPatch({ isBlind: false }))) return;
      await roomQueueRef.current;
      if (reveal && currentViewRef.current?.isBlind) return;

      const hostSequence = hostSeqRef.current;
      const res = await fetch(`/api/caches/${slug}/ai`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ mode, customPrompt, pinResult, locale }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiError(apiMessage(data, ["AI Organize failed.", "AI 整理失败。"]));
        return;
      }
      if (data.pinned && data.view?.pinnedAiSummary) {
        const confirmed = confirmedViewRef.current;
        if (confirmed && hostSequence === hostSeqRef.current) {
          const pinnedAiSummary = data.view.pinnedAiSummary as PinnedAiSummary;
          lastPinnedKeyRef.current = pinnedAiSummary.generatedAt;
          setLocalAiResult(null);
          confirmRoomView({ ...confirmed, pinnedAiSummary });
        }
        broadcastRoomSync();
        showToast(["AI synthesis pinned for everyone.", "AI 整理结果已置顶，所有人可见。"]);
      } else {
        setLocalAiResult({ summary: data.summary, isBlind: Boolean(data.view?.isBlind) });
      }
    } catch {
      setAiError(["Network error running AI Organize.", "网络连接失败，未能完成 AI 整理。"]);
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreateFreshCache = async () => {
    setClaimingEmpty(true);
    try {
      const preferredName = loadPreferredName();
      const res = await fetch("/api/caches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: preferredName || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(apiMessage(data, ["Could not create a new cache.", "未能创建新空间。"]));
        setClaimingEmpty(false);
        return;
      }
      saveCacheCredentials(data.slug, {
        hostToken: data.hostToken,
        authorToken: data.authorToken,
      });
      router.push(`/${data.slug}`);
    } catch {
      showToast(["Network error creating cache.", "网络连接失败，未能创建空间。"]);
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
      setTimeout(() => setCopiedSlug(false), 1600);
    } catch {
      // ignore
    }
  };

  const focusComposer = () => {
    composerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    composerRef.current?.focus({ preventScroll: true });
  };

  const handleToggleAiPanel = () => {
    setShowAiPanel((v) => !v);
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
  const postsById = useMemo(() => new Map(publishedPosts.map((slot) => [slot.id, slot])), [publishedPosts]);
  const { threads, rootById } = useMemo(() => groupThreads(publishedPosts, postsById), [publishedPosts, postsById]);
  const replyCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of publishedPosts) {
      if (post.parentId && !post.isHidden) counts.set(post.parentId, (counts.get(post.parentId) ?? 0) + 1);
    }
    return counts;
  }, [publishedPosts]);
  const activeSort = sortMode === "votes" && !view?.votingEnabled ? "recent" : sortMode;
  const visibleThreads = useMemo(() => {
    const query = threads.length > 3 ? searchQuery.trim().toLowerCase() : "";
    const matches = (slot: PublicSlotView) =>
      slot.displayName.toLowerCase().includes(query) ||
      (!slot.isMasked && slot.content.toLowerCase().includes(query));

    return threads.filter((thread) => {
      if (activeSort === "mine" && !thread.isMine) return false;
      return !query || matches(thread.root) || thread.replies.some(matches);
    }).sort((a, b) => {
      if (activeSort === "votes" && a.topVotes !== b.topVotes) return b.topVotes - a.topVotes;
      return b.latestActivity - a.latestActivity;
    });
  }, [activeSort, searchQuery, threads]);

  const floatingToast = toast && (
    <div
      key={toast.id}
      role="status"
      className="animate-toast-enter pointer-events-none fixed bottom-20 left-1/2 z-50 w-max max-w-[calc(100%_-_2rem)] transform-[translateX(-50%)] rounded-full bg-[var(--accent-ink)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] shadow-lg md:bottom-6"
    >
      {toast.message[isZh ? 1 : 0]}
    </div>
  );

  // --- Non-ready states ---
  if (status === "loading") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-5">
        <BrandMark size={32} />
        <p className="font-mono-code text-sm text-[var(--ink-muted)]">
          {isZh ? `正在打开 ${slug}…` : `Opening ${slug}…`}
        </p>
      </div>
    );
  }

  if (status === "pin_required") {
    return (
      <PinGate
        slug={slug}
        error={pinError ? (isZh ? "PIN 不正确，请重试。" : "Incorrect PIN. Try again.") : null}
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
          <p className="font-mono-code inline-block rounded-full bg-[var(--bg-subtle)] px-3 py-1 text-sm font-medium">
            {slug}
          </p>
          <h1 className="mt-3 text-lg font-semibold tracking-tight">
            {isZh ? "此坐标暂无空间" : "This location is empty"}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            {isZh ? (
              <>坐标 <span className="font-mono-code">{slug}</span> 的空间已过期或尚未创建。</>
            ) : (
              <>No active cache exists at <span className="font-mono-code">{slug}</span> (it may have expired or hasn&apos;t been dropped yet).</>
            )}
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              disabled={claimingEmpty}
              onClick={handleCreateFreshCache}
              className="active:scale-[0.97] inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {claimingEmpty
                ? (isZh ? "创建中…" : "Creating…")
                : (isZh ? "创建新空间" : "Drop a new cache")}
            </button>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="transition active:scale-[0.97] inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isZh ? "返回首页" : "Back to Home"}
            </button>
          </div>
        </div>
        {floatingToast}
      </div>
    );
  }

  if (status === "error" || !view) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center px-5 text-center">
        <p className="text-sm font-medium text-red-600">{errorMsg?.[isZh ? 1 : 0] ?? (isZh ? "加载空间失败。" : "Error loading cache.")}</p>
        <Link
          href="/"
          className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-4 py-2 text-xs font-medium"
        >
          {isZh ? "返回首页" : "Return Home"}
        </Link>
      </div>
    );
  }

  const activeAiSummary =
    (localAiResult && (!view.isBlind || localAiResult.isBlind) ? localAiResult.summary : null)
    ?? view.pinnedAiSummary;
  const isAiSummaryPinned = Boolean(
    view.pinnedAiSummary &&
      activeAiSummary &&
      view.pinnedAiSummary.generatedAt === activeAiSummary.generatedAt
  );
  const votesRemaining = view.maxVotesPerAuthor === 0
    ? null
    : Math.max(0, view.maxVotesPerAuthor - view.myVotesUsed);
  const myName = view.me?.displayName ?? (preferredName || (isZh ? "你" : "You"));
  const myColor = getAuthorColor(view.me?.colorId ?? "slate").hex;
  const replyTarget = replyingTo ? postsById.get(replyingTo.postId) : undefined;
  const activeReply = !view.isFrozen && replyTarget && !replyTarget.isHidden && !replyTarget.isMasked
    ? replyingTo
    : null;
  const activeReplyRootId = activeReply ? rootById.get(activeReply.postId) ?? activeReply.rootId : null;
  const postCount = publishedPosts.length;
  const participantCount = view.participantCount;
  const roomSubtitle = isZh
    ? `${postCount} 条帖子 · ${participantCount} 人参与`
    : `${postCount} ${postCount === 1 ? "post" : "posts"} · ${participantCount} ${participantCount === 1 ? "participant" : "participants"}`;
  const renderPost = (slot: PublicSlotView, rootId: string) => {
    const key = postKeysRef.current.get(slot.id) ?? slot.id;
    const isPending = slot.id.startsWith(LOCAL_POST_PREFIX);
    const canReply = !isPending && !slot.isHidden && !slot.isMasked;
    const parent = slot.parentId ? postsById.get(slot.parentId) : undefined;
    return (
      <AuthorCard
        key={key}
        slot={slot}
        isFrozen={view.isFrozen || isPending}
        isHostViewer={view.isHost}
        votingEnabled={view.votingEnabled}
        votesRemaining={votesRemaining}
        isReply={slot.id !== rootId}
        replyToName={parent?.displayName}
        replyCount={replyCounts.get(slot.id)}
        isNew={poppingIds.has(key)}
        isReplying={activeReply?.postId === slot.id}
        onReplyClick={canReply ? () => {
          setReplyingTo((current) => current?.postId === slot.id ? null : {
            postId: slot.id,
            rootId,
            displayName: slot.displayName,
            content: "",
          });
        } : undefined}
        onSaveRedline={isPending ? undefined : handleSaveRedline}
        onToggleVote={handleToggleVote}
        onToggleHide={view.isHost && !isPending ? (targetId, hide) => {
          void handleHostPatch(hide ? { hideSlotId: targetId } : { unhideSlotId: targetId });
        } : undefined}
        onShowToast={(message) => showToast([message, message])}
      />
    );
  };

  return (
    <div ref={roomRef} className="flex min-h-dvh flex-col pb-16 md:pb-10">
      {/* Sticky Minimal Top Chrome */}
      <header inert={overlayOpen} className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-2xl items-center justify-between gap-2 px-2.5 sm:h-14 sm:px-6">
          {/* Left: Home + 2-Word Coordinate Pill */}
          <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <Link
              href="/"
              aria-label={isZh ? "Geocache 首页" : "Geocache home"}
              className="inline-flex shrink-0 items-center rounded-lg p-1 transition hover:bg-[var(--bg-subtle)]"
            >
              <BrandMark size={26} />
            </Link>

            <div className="min-w-0">
              <div className="flex min-w-0 items-center overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <button
                  type="button"
                  onClick={() => openOverlay("share")}
                  title={isZh ? "打开分享、大屏和二维码" : "Open Share, Big-Screen Verbal Mode & QR code"}
                  className="active:scale-[0.97] font-mono-code flex min-w-0 items-center gap-1.5 px-2 py-1.5 sm:px-3 text-xs font-semibold tracking-tight transition hover:bg-[var(--bg-subtle)] sm:text-sm"
                >
                  <span className="truncate">{view.slug}</span>
                  {view.hasPin && <Lock className="h-3 w-3 shrink-0 text-[var(--ink-muted)]" />}
                </button>
                <button
                  type="button"
                  onClick={handleCopySlugLink}
                  aria-label={isZh ? "复制链接" : "Copy link"}
                  title={isZh ? "复制空间链接" : "Copy cache link"}
                  className="active:scale-[0.97] hidden shrink-0 border-l border-[var(--border-hairline)] px-2.5 py-1.5 min-[380px]:block text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  {copiedSlug ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <p className="mt-px truncate pl-1.5 text-[10px] leading-tight text-[var(--ink-muted)]" title={roomSubtitle}>
                {roomSubtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {/* AI Organize Button */}
            <button
              type="button"
              onClick={handleToggleAiPanel}
              aria-label={isZh ? "AI 整理" : "AI Organize"}
              aria-expanded={showAiPanel}
              title={isZh ? "AI 整理（⌘.）" : "AI Organize (⌘.)"}
              className={`active:scale-[0.97] inline-flex h-8 items-center gap-1.5 rounded-full border px-2 text-xs sm:px-3 font-semibold transition ${
                showAiPanel || view.pinnedAiSummary
                  ? "border-[var(--ink-primary)] bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <Sparkles className="hidden h-3.5 w-3.5 sm:block" />
              <span className="hidden sm:inline">{isZh ? "AI 整理" : "AI Organize"}</span>
              <span className="sm:hidden">AI</span>
            </button>

            {/* Agent / API Button */}
            <button
              type="button"
              onClick={() => openOverlay("api")}
              title={isZh ? "智能体与命令行 API" : "Agent & CLI API"}
              className="active:scale-[0.97] hidden h-8 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] md:inline-flex"
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>API</span>
            </button>

            {/* Share Button (Desktop) */}
            <button
              type="button"
              onClick={() => openOverlay("share")}
              title={isZh ? "分享、大屏和导出" : "Share, Big-Screen & Export"}
              className="active:scale-[0.97] hidden h-8 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] md:inline-flex"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{isZh ? "分享" : "Share"}</span>
            </button>

            {/* Host Controls Button */}
            {view.isHost && (
              <button
                type="button"
                onClick={() => openOverlay("host")}
                aria-label={isZh ? "主持人设置" : "Host controls"}
                title={isZh ? "主持人设置（盲写、投票、冻结和 PIN）" : "Host controls (Blind Mode, Voting, Freeze, PIN)"}
                className="active:scale-[0.97] inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <Crown className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span className="hidden sm:inline">{isZh ? "主持" : "Host"}</span>
              </button>
            )}

            <LocaleToggle className="shrink-0" />

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setTheme(toggleActiveTheme())}
              aria-label={isZh ? "切换主题" : "Toggle theme"}
              className="active:scale-[0.97] inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)]"
            >
              {theme === "dark" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main inert={overlayOpen} className="mx-auto w-full max-w-2xl flex-1 px-2.5 pt-2.5 sm:px-6 sm:pt-6">
        {/* Prompt & Active Mode Strip */}
        {(view.prompt || view.isHost || view.isBlind || view.isFrozen || view.votingEnabled) && (
          <div className="mb-2.5 flex flex-col gap-1.5 sm:mb-4 sm:flex-row sm:items-center sm:justify-between sm:gap-2.5">
            <div className="min-w-0 flex-1">
              {editingPromptInline && view.isHost ? (
                <form
                  onSubmit={handleSaveInlinePrompt}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    autoFocus
                    maxLength={280}
                    value={inlinePromptDraft}
                    onChange={(e) => setInlinePromptDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setEditingPromptInline(false);
                    }}
                    aria-label={isZh ? "空间主题" : "Room prompt"}
                    placeholder={isZh ? "为此空间设置一个问题或主题…" : "Set a question or topic for this cache…"}
                    className="min-w-[200px] flex-1 rounded-lg border border-[var(--ink-primary)] bg-[var(--bg-card)] px-3 py-1.5 text-base outline-none sm:text-sm"
                  />
                  <button
                    type="submit"
                    className="transition active:scale-[0.97] h-8 rounded-lg bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)]"
                  >
                    {isZh ? "保存" : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPromptInline(false)}
                    className="transition active:scale-[0.97] h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs text-[var(--ink-muted)]"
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
                    title={isZh ? "点击编辑空间主题" : "Click to edit room prompt"}
                    className="active:scale-[0.97] text-left text-base font-medium leading-snug tracking-tight text-[var(--ink-primary)] transition hover:opacity-75 sm:text-lg"
                  >
                    {view.prompt}
                  </button>
                ) : (
                  <p className="text-base font-medium leading-snug tracking-tight text-[var(--ink-primary)] sm:text-lg">
                    {view.prompt}
                  </p>
                )
              ) : view.isHost ? (
                <button
                  type="button"
                  onClick={() => {
                    setInlinePromptDraft("");
                    setEditingPromptInline(true);
                  }}
                  className="transition active:scale-[0.97] text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:underline"
                >
                  {isZh ? "+ 添加空间主题或问题" : "+ Add a prompt or question for this cache"}
                </button>
              ) : null}
            </div>

            {/* Active Mode Pills */}
            <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
              {view.isBlind && (
                <div className="inline-flex items-center gap-1 rounded-full border border-amber-300/70 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200 sm:gap-1.5 sm:px-2.5 sm:py-1 sm:text-xs">
                  <EyeOff className="h-3 w-3" />
                  <span>{isZh ? "盲写模式" : "Blind Mode"}</span>
                  {view.isHost && (
                    <button
                      type="button"
                      onClick={() => handleHostPatch({ isBlind: false })}
                      className="active:scale-[0.97] ml-0.5 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white transition hover:bg-emerald-700 sm:ml-1 sm:text-[11px]"
                    >
                      <Eye className="h-3 w-3" />
                      {isZh ? "全部揭晓" : "Reveal all"}
                    </button>
                  )}
                </div>
              )}

              {view.votingEnabled && votesRemaining !== null && view.me && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)] sm:px-2.5 sm:py-1 sm:text-[11px]">
                  <ThumbsUp className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                  {isZh
                    ? `剩余 ${votesRemaining}/${view.maxVotesPerAuthor} 票`
                    : votesRemaining === 0
                      ? "0 votes left"
                      : `${votesRemaining}/${view.maxVotesPerAuthor} ${votesRemaining === 1 ? "vote" : "votes"} left`}
                </span>
              )}

              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] text-[var(--ink-muted)] sm:px-2.5 sm:py-1 sm:text-[11px]">
                <Clock className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                {formatTimeRemaining(view.expiresAt, undefined, locale)}
              </span>
            </div>
          </div>
        )}

        {view.isFrozen ? (
          <div role="status" className="mb-3 flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--ink-secondary)]">
            <Snowflake aria-hidden="true" className="size-3.5" />
            {isZh ? "空间已冻结，仅可查看。" : "This room is frozen and read-only."}
          </div>
        ) : (
          <section
            aria-label={isZh ? "发布新帖" : "New post"}
            className="mb-3 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[var(--shadow-card,0_1px_2px_rgba(0,0,0,0.06))]"
          >
            <div
              className="flex min-h-9 items-center gap-2 border-b border-[var(--border-hairline)] px-2.5 py-1.5 sm:px-3.5 sm:py-2"
              style={{ backgroundColor: `color-mix(in srgb, ${myColor} 7%, var(--bg-card))` }}
            >
              <span aria-hidden="true" className="size-5 shrink-0 rounded-[4px]" style={{ backgroundColor: myColor }} />
              {nameInput === null ? (
                <button
                  type="button"
                  onClick={() => setNameInput(view.me?.displayName ?? preferredName)}
                  title={isZh ? "编辑显示名称" : "Edit display name"}
                  aria-label={isZh ? `编辑显示名称（${myName}）` : `Edit display name (${myName})`}
                  className="inline-flex min-w-0 items-center gap-1.5 rounded-md text-sm font-semibold text-[var(--ink-primary)] transition hover:text-[var(--ink-secondary)]"
                >
                  <span className="truncate">{myName}</span>
                  <PenLine aria-hidden="true" className="size-3 shrink-0 text-[var(--ink-muted)]" />
                </button>
              ) : (
                <form onSubmit={handleNameSave} className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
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
                    className="w-40 max-w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2 py-0.5 text-base outline-none focus:border-[var(--border-strong)] sm:text-sm"
                  />
                  <button type="submit" disabled={!nameInput.trim()} className="rounded-md px-2 py-1 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-40">
                    {isZh ? "保存" : "Save"}
                  </button>
                  <button type="button" onClick={() => setNameInput(null)} className="rounded-md px-2 py-1 text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]">
                    {isZh ? "取消" : "Cancel"}
                  </button>
                </form>
              )}
            </div>
            <div className="px-2.5 py-2 sm:px-3.5 sm:py-2.5">
              <PostComposer
                value={composerContent}
                onChange={setComposerContent}
                onSubmit={() => { void submitPost(); }}
                pending={posting}
                textareaRef={composerRef}
              />
            </div>
          </section>
        )}

        {/* Collapsible AI Organize Panel */}
        {showAiPanel && (
          <AiOrganizePanel
            activeSummary={activeAiSummary}
            isPinned={isAiSummaryPinned}
            isHost={view.isHost}
            isBlind={view.isBlind}
            aiConfigured={view.aiConfigured}
            loading={aiLoading}
            error={aiError?.[isZh ? 1 : 0] ?? null}
            onRun={handleRunAi}
            onRevealAndRun={view.isHost ? (mode) => handleRunAi(mode, "", false, true) : undefined}
            onPinCurrent={
              view.isHost
                ? (summary) => handleHostPatch({ pinnedAiSummary: summary })
                : undefined
            }
            onUnpin={() => { void handleHostPatch({ pinnedAiSummary: null }); }}
            onClose={() => setShowAiPanel(false)}
          />
        )}

        {threads.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
            <div role="group" aria-label={isZh ? "帖子排序和筛选" : "Thread sorting and filters"} className="flex items-center gap-1">
              {([
                { id: "recent", label: isZh ? "最新" : "Latest" },
                ...(view.votingEnabled
                  ? [{ id: "votes" as const, label: isZh ? "最高点赞" : "Top voted" }]
                  : []),
                { id: "mine", label: isZh ? "我的" : "Mine" },
              ] as const).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={activeSort === option.id}
                  onClick={() => setSortMode(option.id)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition active:scale-95 ${activeSort === option.id
                    ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                    : "text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"}`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            {threads.length > 3 && (
              <div className="relative min-w-0 grow sm:grow-0">
                <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  aria-label={isZh ? "搜索帖子" : "Search threads"}
                  placeholder={isZh ? "搜索帖子…" : "Search threads…"}
                  className="h-8 w-full min-w-24 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] pr-2 pl-8 text-base outline-none focus:border-[var(--border-strong)] sm:w-40 sm:text-sm"
                />
              </div>
            )}
          </div>
        )}

        <div className="space-y-2.5 sm:space-y-3">
          {visibleThreads.map(({ root, replies }) => {
            const showReply = activeReply && activeReplyRootId === root.id;
            return (
              <section key={postKeysRef.current.get(root.id) ?? root.id}>
                {renderPost(root, root.id)}
                {(replies.length > 0 || showReply) && (
                  <div className={replyRail}>
                    {replies.map((reply) => renderPost(reply, root.id))}
                    {showReply && (
                      <div
                        key={activeReply.postId}
                        className="animate-panel-enter rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-2 sm:px-3.5 sm:py-2.5"
                      >
                        <p className="mb-1 truncate text-[11px] text-[var(--ink-muted)]">
                          {isZh
                            ? `↳ 回复 ${replyTarget?.displayName ?? activeReply.displayName}`
                            : `↳ Replying to ${replyTarget?.displayName ?? activeReply.displayName}`}
                        </p>
                        <PostComposer
                          value={activeReply.content}
                          onChange={(content) => setReplyingTo({ ...activeReply, content })}
                          onSubmit={() => { void submitPost(activeReply); }}
                          onCancel={() => setReplyingTo(null)}
                          pending={posting}
                        />
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {!visibleThreads.length && (
          <p className="py-5 text-center text-xs text-[var(--ink-muted)]">
            {threads.length === 0
              ? (isZh ? "还没有帖子。" : "No posts yet.")
              : (isZh ? "没有符合条件的帖子。" : "No matching threads.")}
          </p>
        )}
      </main>

      {/* Mobile Thumb-Friendly Bottom Dock */}
      <nav
        inert={overlayOpen}
        aria-label={isZh ? "移动端快捷操作" : "Mobile quick actions"}
        className="safe-pb fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 px-2 pt-1 backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
          <button
            type="button"
            onClick={focusComposer}
            disabled={view.isFrozen}
            className="transition active:scale-[0.97] flex flex-col items-center gap-0.5 rounded-lg py-1 text-[10px] font-medium text-[var(--ink-primary)] active:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
            <span>{isZh ? "发新帖" : "New Post"}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleAiPanel}
            className="transition active:scale-[0.97] flex flex-col items-center gap-0.5 rounded-lg py-1 text-[10px] font-medium text-[var(--ink-primary)] active:bg-[var(--bg-subtle)]"
          >
            <Sparkles className="h-4 w-4" />
            <span>{isZh ? "整理" : "Organize"}</span>
          </button>

          <button
            type="button"
            onClick={() => openOverlay("share")}
            className="transition active:scale-[0.97] flex flex-col items-center gap-0.5 rounded-lg py-1 text-[10px] font-medium text-[var(--ink-primary)] active:bg-[var(--bg-subtle)]"
          >
            <Share2 className="h-4 w-4" />
            <span>{isZh ? "分享" : "Share"}</span>
          </button>

          <button
            type="button"
            onClick={() => (view.isHost ? openOverlay("host") : openOverlay("api"))}
            className="transition active:scale-[0.97] flex flex-col items-center gap-0.5 rounded-lg py-1 text-[10px] font-medium text-[var(--ink-primary)] active:bg-[var(--bg-subtle)]"
          >
            {view.isHost ? (
              <>
                <Crown className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <span>{isZh ? "主持" : "Host"}</span>
              </>
            ) : (
              <>
                <Terminal className="h-4 w-4" />
                <span>API</span>
              </>
            )}
          </button>
        </div>
      </nav>

      {/* Modals & Drawers */}
      <ShareModal
        open={overlay === "share"}
        view={view}
        onOpenAgentApi={() => openOverlay("api")}
        onClose={() => setOverlay(null)}
      />
      {view.isHost && (
        <HostDrawer
          open={overlay === "host"}
          view={view}
          onPatch={handleHostPatch}
          onClose={() => setOverlay(null)}
        />
      )}
      <AgentApiModal
        open={overlay === "api"}
        slug={view.slug}
        hasPin={view.hasPin}
        onClose={() => setOverlay(null)}
      />

      {floatingToast}
    </div>
  );
}
