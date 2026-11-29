"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  LayoutGrid,
  List,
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
} from "@/lib/types";

type SortMode = "mine" | "recent" | "votes";
type RoomOverlay = "share" | "host" | "api";
type RoomUpdate = (view: PublicCacheView) => PublicCacheView;
type Message = [en: string, zh: string];
type SlotPatch = { content?: string; displayName?: string };

const ZH_API_ERRORS: Record<string, string> = {
  NOT_FOUND: "此空间不存在或已过期。",
  PIN_REQUIRED: "请输入正确的 PIN。",
  INVALID_PIN: "PIN 必须为 4 至 16 个字符。",
  CACHE_FROZEN: "空间已冻结，暂时无法执行此操作。",
  JOIN_REQUIRED: "请先加入空间再试。",
  HOST_REQUIRED: "只有主持人可以更改空间设置。",
  VOTING_DISABLED: "主持人已关闭点赞投票。",
  VOTE_LIMIT_REACHED: "点赞票已用完。撤回一票后即可投给此泳道。",
  SLOT_NOT_FOUND: "找不到此泳道。",
  BLIND_MODE_ACTIVE: "揭晓后才能为封存的泳道投票。",
  AI_UNAVAILABLE: "请先添加可见的泳道内容，再运行 AI 整理。",
  AI_RATE_LIMITED: "AI 整理请求过于频繁，请稍后重试。",
  AI_TIMEOUT: "AI 整理超时，请稍后重试。",
  AI_UPSTREAM_ERROR: "AI 服务暂时不可用，请稍后重试。",
  AI_EMPTY_RESPONSE: "AI 未返回整理结果，请重试。",
};

function apiMessage(data: { error?: string; code?: string }, fallback: Message): Message {
  if (data.code === "AI_UNAVAILABLE" && data.error?.toLowerCase().includes("blind")) {
    return [
      data.error,
      "盲写模式下无法运行 AI 整理，请先由主持人揭晓所有泳道。",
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
        contentLength: 0,
        isMasked: true,
        maskedSize: length === 0 ? "empty" : length <= 60 ? "short" : length <= 240 ? "medium" : "long",
      };
    }),
  };
}

interface PresencePayload {
  slotId: string;
  isTyping: boolean;
}

export function CacheRoom({ slug }: { slug: string }) {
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
  const voteSeqRef = useRef(0);
  const pendingNameRef = useRef<string | null>(null);
  const refreshAfterQueueRef = useRef(false);
  const [status, setStatus] = useState<
    "loading" | "ready" | "not_found" | "pin_required" | "error"
  >("loading");
  const [errorMsg, setErrorMsg] = useState<Message | null>(null);
  const [pinError, setPinError] = useState(false);
  const [pinLoading, setPinLoading] = useState(false);
  const [claimingEmpty, setClaimingEmpty] = useState(false);

  // Local draft for the user's protected lane
  const [draftContent, setDraftContent] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const dirtyRef = useRef(false);
  const draftRef = useRef("");
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveVersionRef = useRef(0);
  const inFlightSaveRef = useRef<Promise<void> | null>(null);
  const queuedSaveRef = useRef<{ patch: SlotPatch; version: number } | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  // Realtime presence (online & typing)
  const [onlineSlotIds, setOnlineSlotIds] = useState<Set<string>>(new Set());
  const [typingSlotIds, setTypingSlotIds] = useState<Set<string>>(new Set());
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const realtimeChannelRef = useRef<ReturnType<
    NonNullable<ReturnType<typeof getSupabaseBrowserClient>>["channel"]
  > | null>(null);

  // UI controls & drawers
  const [sortMode, setSortMode] = useState<SortMode>("mine");
  const [compact, setCompact] = useState(false);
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
  const mySlotRef = useRef<PublicCacheView["slots"][number] | null>(null);
  const lastPinnedKeyRef = useRef<string | null>(null);

  const broadcastRoomSync = useCallback(() => {
    const channel = realtimeChannelRef.current;
    if (!channel) return;
    void channel.send({
      type: "broadcast",
      event: "sync",
      payload: { type: "sync", slug, updatedAt: new Date().toISOString() },
    });
  }, [slug]);

  const showToast = useCallback((message: Message) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, id: ++toastIdRef.current });
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    setTheme(getActiveTheme());
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const publishRoomView = useCallback(() => {
    const confirmed = confirmedViewRef.current;
    if (!confirmed) return;
    let next = pendingRoomUpdatesRef.current.reduce((current, apply) => apply(current), confirmed);
    const pendingName = pendingNameRef.current;
    if (pendingName !== null) {
      next = {
        ...next,
        slots: next.slots.map((slot) => slot.isMine ? { ...slot, displayName: pendingName } : slot),
      };
    }
    currentViewRef.current = maskBlindSlots(next);
    setView(currentViewRef.current);
  }, []);

  const confirmRoomView = useCallback((next: PublicCacheView, publish = true, bumpMutation = true) => {
    confirmedViewRef.current = next;
    if (bumpMutation) roomRevisionRef.current++;
    if (publish) publishRoomView();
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

        // Auto-join so every visitor immediately gets their own color-locked lane
        if (opts?.autoJoin && !data.mySlotId && !data.isFrozen) {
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
            broadcastRoomSync();
          }
        }

        if (isStaleRead()) return null;
        const prevHiddenCount = confirmedViewRef.current?.hiddenCount ?? 0;
        confirmRoomView(data, true, false);
        setStatus("ready");
        if (data.hiddenCount > prevHiddenCount) {
          setLocalAiResult(null);
        }

        const mySlot = data.slots.find((s) => s.isMine);
        if (mySlot && !dirtyRef.current) {
          setDraftContent(mySlot.content);
          draftRef.current = mySlot.content;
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
    [slug, buildAuthHeaders, broadcastRoomSync, confirmRoomView]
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
    request: (confirmed: PublicCacheView) => Promise<PublicCacheView | null>,
    isLatest: () => boolean
  ) => {
    roomRevisionRef.current++;
    pendingRoomUpdatesRef.current.push(apply);
    publishRoomView();

    // The vote endpoint toggles server state. Send mutations in click order.
    const completion = roomQueueRef.current.then(async () => {
      const confirmed = confirmedViewRef.current;
      const result = confirmed && await request(confirmed);
      pendingRoomUpdatesRef.current.shift();
      if (!result) {
        refreshAfterQueueRef.current = true;
        publishRoomView();
      } else {
        const savedLane = confirmedViewRef.current?.slots.find((slot) => slot.isMine);
        const slots = result.slots.map((slot) =>
          savedLane?.id === slot.id && savedLane.updatedAt > slot.updatedAt
            ? {
              ...slot,
              content: savedLane.content,
              contentLength: savedLane.contentLength,
              displayName: savedLane.displayName,
              updatedAt: savedLane.updatedAt,
            }
            : slot
        );
        // Keep the confirmed snapshot for rollback while newer local intent stays visible.
        confirmRoomView({ ...result, slots }, isLatest());
      }
      if (refreshAfterQueueRef.current && !pendingRoomUpdatesRef.current.length) {
        refreshAfterQueueRef.current = false;
        void syncViewFromServer();
      }
      return Boolean(result);
    });
    roomQueueRef.current = completion.then(() => {});
    return completion;
  };

  // Realtime sync: Supabase Realtime Broadcast + Presence OR SSE fallback
  const mySlot = useMemo(
    () => view?.slots.find((s) => s.isMine) ?? null,
    [view]
  );
  const storageMode = view?.storageMode ?? null;
  const hasPin = view?.hasPin ?? false;
  const mySlotId = mySlot?.id ?? null;

  useEffect(() => {
    mySlotRef.current = mySlot;
  }, [mySlot]);

  useEffect(() => {
    if (status !== "ready" || !storageMode) return;

    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        syncViewFromServer();
      }, 140);
    };

    const sb = getSupabaseBrowserClient();
    if (sb && storageMode === "supabase") {
      const presenceKey = mySlotId ?? `viewer-${Math.random().toString(36).slice(2, 8)}`;
      const channel = sb.channel(`geocache:${slug}`, {
        config: {
          presence: { key: presenceKey },
          broadcast: { self: false },
        },
      });

      channel
        .on("broadcast", { event: "sync" }, () => {
          scheduleRefresh();
        })
        .on("presence", { event: "sync" }, () => {
          const state = channel.presenceState<PresencePayload>();
          const online = new Set<string>();
          const typing = new Set<string>();
          for (const entries of Object.values(state)) {
            for (const entry of entries) {
              if (entry.slotId) {
                online.add(entry.slotId);
                if (entry.isTyping) typing.add(entry.slotId);
              }
            }
          }
          setOnlineSlotIds(online);
          setTypingSlotIds(typing);
        })
        .subscribe(async (subStatus) => {
          const activeSlot = mySlotRef.current;
          if (subStatus === "SUBSCRIBED" && activeSlot && !hasPin) {
            await channel.track({
              slotId: activeSlot.id,
              isTyping: false,
            } satisfies PresencePayload);
          }
        });

      realtimeChannelRef.current = channel;

      const onVisibilityOrFocus = () => {
        if (document.visibilityState === "visible") {
          scheduleRefresh();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityOrFocus);
      window.addEventListener("focus", onVisibilityOrFocus);

      const poll = setInterval(() => {
        if (document.visibilityState === "visible") {
          syncViewFromServer();
        }
      }, 4_000);

      return () => {
        clearInterval(poll);
        if (refreshTimer) clearTimeout(refreshTimer);
        document.removeEventListener("visibilitychange", onVisibilityOrFocus);
        window.removeEventListener("focus", onVisibilityOrFocus);
        realtimeChannelRef.current = null;
        sb.removeChannel(channel);
      };
    }

    // Local fallback: SSE (open rooms only — never put PINs in URLs) + header-authenticated poll
    let es: EventSource | null = null;
    if (!hasPin) {
      es = new EventSource(`/api/caches/${slug}/events`);
      es.addEventListener("sync", () => {
        scheduleRefresh();
      });
    }

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        scheduleRefresh();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);

    const poll = setInterval(() => {
      if (document.visibilityState === "visible") {
        syncViewFromServer();
      }
    }, 3_500);

    return () => {
      clearInterval(poll);
      if (refreshTimer) clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
      es?.close();
    };
  }, [status, storageMode, hasPin, slug, mySlotId, syncViewFromServer]);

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

  const broadcastTyping = useCallback(
    (isTyping: boolean) => {
      const channel = realtimeChannelRef.current;
      if (!channel || !mySlot || hasPin) return;
      channel.track({
        slotId: mySlot.id,
        isTyping,
      } satisfies PresencePayload);
    },
    [mySlot, hasPin]
  );

  const persistSlot = useCallback(
    (payload: SlotPatch, version: number) => {
      // Combine pending edits while a save is in flight, retaining the latest draft version.
      const inFlight = inFlightSaveRef.current;
      if (inFlight) {
        const queued = queuedSaveRef.current;
        queuedSaveRef.current = {
          patch: { ...queued?.patch, ...payload },
          version: payload.content === undefined ? queued?.version ?? version : version,
        };
        return inFlight;
      }

      const save = async (patch: SlotPatch, draftVersion: number) => {
        if (patch.content !== undefined) {
          setSaveStatus("saving");
        }
        try {
          const res = await fetch(`/api/caches/${slug}/slot`, {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              ...buildAuthHeaders(),
            },
            body: JSON.stringify(patch),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            if (patch.content !== undefined) setSaveStatus("error");
            showToast(apiMessage(err, ["Failed to save changes.", "未能保存更改。"]));
            return;
          }
          const data = (await res.json()) as {
            authorToken: string;
            view: PublicCacheView;
          };
          saveCacheCredentials(slug, { authorToken: data.authorToken });

          const saved = data.view.slots.find((slot) => slot.isMine);
          const confirmed = confirmedViewRef.current;
          if (saved && confirmed) {
            if (patch.displayName !== undefined && pendingNameRef.current === patch.displayName) {
              pendingNameRef.current = null;
              showToast([`Renamed to ${saved.displayName}`, `昵称已改为「${saved.displayName}」`]);
            }
            confirmRoomView({
              ...confirmed,
              slots: confirmed.slots.map((slot) =>
                slot.id === saved.id && slot.updatedAt <= saved.updatedAt
                  ? {
                      ...slot,
                      displayName: saved.displayName,
                      content: saved.content,
                      contentLength: saved.contentLength,
                      updatedAt: saved.updatedAt,
                    }
                  : slot
              ),
            });
          }

          if (patch.content !== undefined && draftVersion === saveVersionRef.current) {
            dirtyRef.current = false;
          }
          if (!dirtyRef.current && !queuedSaveRef.current) setSaveStatus("saved");
          broadcastRoomSync();
        } catch {
          if (patch.content !== undefined) setSaveStatus("error");
          showToast(["Network error saving changes.", "网络连接失败，未能保存更改。"]);
        } finally {
          if (
            patch.displayName !== undefined &&
            pendingNameRef.current === patch.displayName &&
            queuedSaveRef.current?.patch.displayName !== patch.displayName
          ) {
            pendingNameRef.current = null;
            publishRoomView();
          }
        }
      };

      const drain = async () => {
        let next: { patch: SlotPatch; version: number } | null = { patch: payload, version };
        while (next) {
          await save(next.patch, next.version);
          next = queuedSaveRef.current;
          queuedSaveRef.current = null;
        }
        inFlightSaveRef.current = null;
      };
      const completion = drain();
      inFlightSaveRef.current = completion;
      return completion;
    },
    [slug, buildAuthHeaders, showToast, broadcastRoomSync, confirmRoomView, publishRoomView]
  );

  // Flush dirty draft before page unload
  useEffect(() => {
    const flush = () => {
      if (!dirtyRef.current) return;
      const creds = loadCacheCredentials(slug);
      if (!creds.authorToken) return;
      fetch(`/api/caches/${slug}/slot`, {
        method: "PUT",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          "X-Author-Token": creds.authorToken,
          ...(creds.pin ? { "X-Cache-Pin": creds.pin } : {}),
        },
        body: JSON.stringify({ content: draftRef.current }),
      }).catch(() => {});
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [slug]);

  const handleDraftChange = (nextContent: string) => {
    setDraftContent(nextContent);
    draftRef.current = nextContent;
    dirtyRef.current = true;
    setSaveStatus("saving");

    broadcastTyping(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => broadcastTyping(false), 1800);

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const nextVersion = ++saveVersionRef.current;
    saveTimerRef.current = setTimeout(() => {
      persistSlot({ content: nextContent }, nextVersion);
    }, 450);
  };

  const handleNameSave = (nextName: string) => {
    const name = nextName.replace(/\s+/g, " ").trim();
    if (!name || name === currentViewRef.current?.slots.find((slot) => slot.isMine)?.displayName) return;
    savePreferredName(name);
    pendingNameRef.current = name;
    publishRoomView();
    void persistSlot({ displayName: name }, saveVersionRef.current);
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

    const sequence = ++voteSeqRef.current;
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
      },
      () => sequence === voteSeqRef.current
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
              showToast(["All lanes revealed.", "所有泳道已揭晓。"]);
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
      },
      () => sequence === hostSeqRef.current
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

      // Flush any unsaved local draft first so the user's newest text is included
      if (dirtyRef.current) {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        const v = ++saveVersionRef.current;
        await persistSlot({ content: draftRef.current }, v);
      }

      await roomQueueRef.current;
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

  const focusMyLane = () => {
    if (!mySlot) return;
    const card = document.querySelector(`[data-slot-id="${mySlot.id}"]`);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => editorRef.current?.focus(), 250);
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

  const topVoteCount = useMemo(() => {
    if (!view) return 0;
    return view.slots.reduce((max, s) => Math.max(max, s.voteCount), 0);
  }, [view]);

  // Filtered & sorted lanes
  const visibleSlots = useMemo(() => {
    if (!view) return [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = view.slots.filter((slot) => {
      if (!q) return true;
      return (
        slot.displayName.toLowerCase().includes(q) ||
        (!slot.isMasked && slot.content.toLowerCase().includes(q))
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortMode === "mine") {
        if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      if (sortMode === "votes") {
        if (b.voteCount !== a.voteCount) return b.voteCount - a.voteCount;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [view, searchQuery, sortMode]);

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
  const votesRemaining =
    view.maxVotesPerAuthor === 0
      ? Infinity
      : Math.max(0, view.maxVotesPerAuthor - view.myVotesUsed);

  return (
    <div ref={roomRef} className="flex min-h-dvh flex-col pb-16 md:pb-10">
      {/* Sticky Minimal Top Chrome */}
      <header inert={overlayOpen} className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-2 px-2.5 sm:h-14 sm:px-6">
          {/* Left: Home + 2-Word Coordinate Pill */}
          <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <Link
              href="/"
              aria-label={isZh ? "Geocache 首页" : "Geocache home"}
              className="inline-flex shrink-0 items-center rounded-lg p-1 transition hover:bg-[var(--bg-subtle)]"
            >
              <BrandMark size={26} />
            </Link>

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
          </div>

          {/* Right: Presence + Action Buttons */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {/* Presence color dots */}
            <div
              title={isZh
                ? `此空间有 ${view.slots.length} 条泳道`
                : `${view.slots.length} ${view.slots.length === 1 ? "lane" : "lanes"} in this cache`}
              className="hidden items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1 sm:flex"
            >
              <div className="flex -space-x-1">
                {view.slots.slice(0, 6).map((slot) => {
                  const c = getAuthorColor(slot.colorId);
                  return (
                    <span
                      key={slot.id}
                      title={slot.displayName}
                      style={{ backgroundColor: c.hex }}
                      className="h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg-card)]"
                    />
                  );
                })}
              </div>
              <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                {view.slots.length}
              </span>
            </div>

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
      <main inert={overlayOpen} className="mx-auto w-full max-w-6xl flex-1 px-2.5 pt-2.5 sm:px-6 sm:pt-6">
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

              {view.isFrozen && (
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-300/70 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-900 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 sm:px-2.5 sm:py-1 sm:text-xs">
                  <Snowflake className="h-3 w-3" />
                  {isZh ? "已冻结" : "Frozen"}
                </span>
              )}

              {view.votingEnabled && view.maxVotesPerAuthor > 0 && mySlot && (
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

        {/* Minimal View / Sort / Search Toolbar (only when 2+ lanes) */}
        {view.slots.length > 1 && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 sm:mb-3.5 sm:gap-2">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "mine", label: isZh ? "我的优先" : "Mine first" },
                  { id: "recent", label: isZh ? "最新更新" : "Recent" },
                  ...(view.votingEnabled
                    ? [{ id: "votes" as const, label: isZh ? "最高点赞" : "Top voted" }]
                    : []),
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortMode(opt.id)}
                  className={`active:scale-[0.97] rounded-full px-2.5 py-1 text-xs font-medium transition ${
                    sortMode === opt.id
                      ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                      : "text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {view.slots.length > 3 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label={isZh ? "筛选泳道" : "Filter lanes"}
                    placeholder={isZh ? "筛选泳道…" : "Filter lanes…"}
                    className="h-8 w-36 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] pl-8 pr-3 text-base outline-none focus:w-48 focus:border-[var(--ink-primary)] transition-all sm:w-44 sm:text-xs"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => setCompact((v) => !v)}
                title={compact
                  ? (isZh ? "切换到宽松卡片视图" : "Switch to spacious cards")
                  : (isZh ? "切换到紧凑列表视图" : "Switch to compact list")}
                className="transition active:scale-[0.97] inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                {compact ? (
                  <LayoutGrid className="h-3.5 w-3.5" />
                ) : (
                  <List className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        )}

        {/* Protected Barrier Grid */}
        <div
          className={
            compact
              ? "mx-auto flex max-w-3xl flex-col gap-1.5 sm:gap-2.5"
              : "grid grid-cols-1 gap-2 sm:gap-3.5 md:grid-cols-2 xl:grid-cols-3"
          }
        >
          {visibleSlots.map((slot) => (
            <AuthorCard
              key={slot.id}
              slot={slot}
              isFrozen={view.isFrozen}
              isHostViewer={view.isHost}
              votingEnabled={view.votingEnabled}
              canCastMoreVotes={votesRemaining > 0}
              isTypingRemote={typingSlotIds.has(slot.id)}
              isOnlineRemote={onlineSlotIds.has(slot.id)}
              isTopVoted={
                topVoteCount > 0 && slot.voteCount === topVoteCount && view.slots.length > 1
              }
              compact={compact}
              saveStatus={slot.isMine ? saveStatus : "idle"}
              draftContent={slot.isMine ? draftContent : undefined}
              editorRef={slot.isMine ? editorRef : undefined}
              onDraftChange={slot.isMine ? handleDraftChange : undefined}
              onRetrySave={
                slot.isMine
                  ? () => {
                      const v = ++saveVersionRef.current;
                      persistSlot({ content: draftRef.current }, v);
                    }
                  : undefined
              }
              onNameSave={slot.isMine ? handleNameSave : undefined}
              onToggleVote={handleToggleVote}
              onToggleHide={
                view.isHost
                  ? (targetId, hide) =>
                      handleHostPatch(
                        hide ? { hideSlotId: targetId } : { unhideSlotId: targetId }
                      )
                  : undefined
              }
            />
          ))}
        </div>

        {/* Helpful invitation footer when solo */}
        {view.slots.length === 1 && (
          <div className="mt-3 flex flex-col items-center justify-between gap-2.5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)]/60 p-3.5 text-center sm:mt-6 sm:flex-row sm:gap-3 sm:rounded-2xl sm:p-5 sm:text-left">
            <div>
              <p className="text-sm font-medium">
                {isZh ? "正在等待其他人加入" : "Waiting for others to join"}{" "}
                <span className="font-mono-code font-semibold">{view.slug}</span>
              </p>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                {isZh ? "可以口头分享两个坐标词、投屏展示二维码，或通过 curl 接入 AI 智能体。" : "Share the two words aloud, project the QR code, or connect an AI agent via curl."}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => openOverlay("share")}
                className="transition active:scale-[0.97] inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)]"
              >
                <Share2 className="h-3.5 w-3.5" />
                {isZh ? "分享 / 大屏" : "Share / Big screen"}
              </button>
              <button
                type="button"
                onClick={() => openOverlay("api")}
                className="transition active:scale-[0.97] inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium"
              >
                <Terminal className="h-3.5 w-3.5" />
                {isZh ? "智能体 API" : "Agent API"}
              </button>
            </div>
          </div>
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
            onClick={focusMyLane}
            disabled={!mySlot}
            className="transition active:scale-[0.97] flex flex-col items-center gap-0.5 rounded-lg py-1 text-[10px] font-medium text-[var(--ink-primary)] active:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <PenLine className="h-4 w-4" />
            <span>{isZh ? "我的泳道" : "My Lane"}</span>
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
