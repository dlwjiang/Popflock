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
import type { HostPatchInput } from "@/lib/store";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import type {
  AiOrganizeMode,
  PinnedAiSummary,
  PublicCacheView,
} from "@/lib/types";

type SortMode = "mine" | "recent" | "votes";

interface PresencePayload {
  slotId: string;
  isTyping: boolean;
}

export function CacheRoom({ slug }: { slug: string }) {
  const router = useRouter();
  const [view, setView] = useState<PublicCacheView | null>(null);
  const [status, setStatus] = useState<
    "loading" | "ready" | "not_found" | "pin_required" | "error"
  >("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinLoading, setPinLoading] = useState(false);
  const [claimingEmpty, setClaimingEmpty] = useState(false);

  // Local draft for the user's protected lane
  const [draftContent, setDraftContent] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const dirtyRef = useRef(false);
  const draftRef = useRef("");
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveVersionRef = useRef(0);
  const inFlightSaveRef = useRef(false);
  const queuedPatchRef = useRef<{ content?: string; displayName?: string } | null>(null);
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
  const [showShare, setShowShare] = useState(false);
  const [showHost, setShowHost] = useState(false);
  const [showAgentApi, setShowAgentApi] = useState(false);
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [editingPromptInline, setEditingPromptInline] = useState(false);
  const [inlinePromptDraft, setInlinePromptDraft] = useState("");
  const [localAiSummary, setLocalAiSummary] = useState<PinnedAiSummary | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [hostBusy, setHostBusy] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const mySlotRef = useRef<PublicCacheView["slots"][number] | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  useEffect(() => {
    setTheme(getActiveTheme());
  }, []);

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
      try {
        const res = await fetch(`/api/caches/${slug}`, {
          headers: buildAuthHeaders(opts?.overridePin),
          cache: "no-store",
        });

        if (res.status === 404) {
          setStatus("not_found");
          return null;
        }

        if (res.status === 401) {
          if (opts?.overridePin) {
            setPinError("Incorrect PIN. Try again.");
          } else {
            clearCachePin(slug);
          }
          setStatus("pin_required");
          return null;
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          setErrorMsg(errData.error || "Could not load cache.");
          setStatus("error");
          return null;
        }

        let data = (await res.json()) as PublicCacheView;

        if (opts?.overridePin) {
          saveCacheCredentials(slug, { pin: opts.overridePin });
          setPinError(null);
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
            saveCacheCredentials(slug, { authorToken: joined.authorToken });
            data = joined.view;
          }
        }

        setView(data);
        setStatus("ready");

        const mySlot = data.slots.find((s) => s.isMine);
        if (mySlot && !dirtyRef.current) {
          setDraftContent(mySlot.content);
          draftRef.current = mySlot.content;
        }

        if (data.pinnedAiSummary) {
          setShowAiPanel(true);
        }

        return data;
      } catch {
        setErrorMsg("Network error loading cache.");
        setStatus((curr) => (curr === "ready" ? curr : "error"));
        return null;
      }
    },
    [slug, buildAuthHeaders]
  );

  // Initial load + auto-join
  useEffect(() => {
    setStatus("loading");
    syncViewFromServer({ autoJoin: true });
  }, [syncViewFromServer]);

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

      const poll = setInterval(() => {
        if (document.visibilityState === "visible") {
          syncViewFromServer();
        }
      }, 10_000);

      return () => {
        clearInterval(poll);
        if (refreshTimer) clearTimeout(refreshTimer);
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

    const poll = setInterval(() => {
      if (document.visibilityState === "visible") {
        syncViewFromServer();
      }
    }, 3_500);

    return () => {
      clearInterval(poll);
      if (refreshTimer) clearTimeout(refreshTimer);
      es?.close();
    };
  }, [status, storageMode, hasPin, slug, mySlotId, syncViewFromServer]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowShare(false);
        setShowHost(false);
        setShowAgentApi(false);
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
    async (payload: { content?: string; displayName?: string }, version: number) => {
      // Serialize overlapping writes so an older PUT can never clobber a newer draft
      if (inFlightSaveRef.current) {
        queuedPatchRef.current = {
          ...(queuedPatchRef.current ?? {}),
          ...payload,
        };
        return;
      }

      inFlightSaveRef.current = true;
      setSaveStatus("saving");
      try {
        const res = await fetch(`/api/caches/${slug}/slot`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...buildAuthHeaders(),
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setSaveStatus("error");
          showToast(err.error || "Failed to save changes.");
          return;
        }
        const data = (await res.json()) as {
          authorToken: string;
          view: PublicCacheView;
        };
        saveCacheCredentials(slug, { authorToken: data.authorToken });

        const hasQueued = Boolean(queuedPatchRef.current);
        if (!hasQueued && version === saveVersionRef.current) {
          dirtyRef.current = false;
          setSaveStatus("saved");
          setView(data.view);
        }
      } catch {
        setSaveStatus("error");
      } finally {
        inFlightSaveRef.current = false;
        const nextQueued = queuedPatchRef.current;
        if (nextQueued) {
          queuedPatchRef.current = null;
          const nextVer = saveVersionRef.current;
          void persistSlot(nextQueued, nextVer);
        }
      }
    },
    [slug, buildAuthHeaders, showToast]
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

  const handleNameSave = async (nextName: string) => {
    savePreferredName(nextName);
    const nextVersion = ++saveVersionRef.current;
    await persistSlot({ displayName: nextName }, nextVersion);
    showToast(`Renamed to ${nextName}`);
  };

  const handleToggleVote = async (targetSlotId: string) => {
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
        showToast(data.error || "Could not update vote.");
        return;
      }
      setView(data.view);
    } catch {
      showToast("Network error while voting.");
    }
  };

  const handleHostPatch = async (patch: HostPatchInput) => {
    setHostBusy(true);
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
        showToast(data.error || "Host update failed.");
        return;
      }
      if (patch.pin !== undefined) {
        if (patch.pin) {
          saveCacheCredentials(slug, { pin: patch.pin });
          showToast("PIN updated.");
        } else {
          clearCachePin(slug);
          showToast("PIN removed.");
        }
      } else if (patch.isBlind === false) {
        showToast("All barriers revealed!");
      } else if (patch.isBlind === true) {
        showToast("Blind Mode enabled.");
      } else if (patch.isFrozen !== undefined) {
        showToast(patch.isFrozen ? "Cache frozen (read-only)." : "Cache unfrozen.");
      } else if (patch.prompt !== undefined) {
        showToast("Prompt updated.");
      } else if (patch.ttlHours !== undefined) {
        showToast("Expiration extended.");
      }
      setView(data.view);
    } catch {
      showToast("Network error updating settings.");
    } finally {
      setHostBusy(false);
    }
  };

  const handleRunAi = async (
    mode: AiOrganizeMode,
    customPrompt: string,
    pinResult: boolean
  ) => {
    setAiLoading(true);
    setAiError(null);
    try {
      // Flush any unsaved local draft first so the user's newest text is included
      if (dirtyRef.current) {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        const v = ++saveVersionRef.current;
        await persistSlot({ content: draftRef.current }, v);
      }

      const res = await fetch(`/api/caches/${slug}/ai`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ mode, customPrompt, pinResult }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiError(data.error || "AI Organize failed.");
        return;
      }
      setLocalAiSummary(data.summary);
      if (data.view) setView(data.view);
      if (data.pinned) showToast("AI synthesis pinned for everyone.");
    } catch {
      setAiError("Network error running AI Organize.");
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
        showToast(data.error || "Could not create a new cache.");
        setClaimingEmpty(false);
        return;
      }
      saveCacheCredentials(data.slug, {
        hostToken: data.hostToken,
        authorToken: data.authorToken,
      });
      router.push(`/${data.slug}`);
    } catch {
      showToast("Network error creating cache.");
      setClaimingEmpty(false);
    }
  };

  const handlePinSubmit = async (pin: string) => {
    setPinLoading(true);
    setPinError(null);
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

  const handleRevealAndRunAi = async (mode: AiOrganizeMode) => {
    await handleHostPatch({ isBlind: false });
    await handleRunAi(mode, "", false);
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

  // --- Non-ready states ---
  if (status === "loading") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-5">
        <BrandMark size={32} />
        <p className="font-mono-code text-sm text-[var(--ink-muted)]">
          Opening {slug}…
        </p>
      </div>
    );
  }

  if (status === "pin_required") {
    return (
      <PinGate
        slug={slug}
        error={pinError}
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
            This location is empty
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            No active cache exists at <span className="font-mono-code">{slug}</span> (it may have expired or hasn&apos;t been dropped yet).
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              disabled={claimingEmpty}
              onClick={handleCreateFreshCache}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {claimingEmpty ? "Creating…" : "Drop a new cache"}
            </button>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (status === "error" || !view) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center px-5 text-center">
        <p className="text-sm font-medium text-red-600">{errorMsg || "Error loading cache."}</p>
        <Link
          href="/"
          className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-4 py-2 text-xs font-medium"
        >
          Return Home
        </Link>
      </div>
    );
  }

  const activeAiSummary = localAiSummary ?? view.pinnedAiSummary;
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
    <div className="flex min-h-dvh flex-col pb-24 md:pb-10">
      {/* Sticky Minimal Top Chrome */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3.5 sm:px-6">
          {/* Left: Home + 2-Word Coordinate Pill */}
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/"
              aria-label="Geocache home"
              className="inline-flex items-center rounded-lg p-1 transition hover:bg-[var(--bg-subtle)]"
            >
              <BrandMark size={26} />
            </Link>

            <div className="flex items-center overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <button
                type="button"
                onClick={() => setShowShare(true)}
                title="Open Share, Big-Screen Verbal Mode & QR code"
                className="font-mono-code flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold tracking-tight transition hover:bg-[var(--bg-subtle)] sm:text-sm"
              >
                <span className="truncate">{view.slug}</span>
                {view.hasPin && <Lock className="h-3 w-3 text-[var(--ink-muted)]" />}
              </button>
              <button
                type="button"
                onClick={handleCopySlugLink}
                aria-label="Copy link"
                title="Copy cache link"
                className="border-l border-[var(--border-hairline)] px-2.5 py-1.5 text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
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
          <div className="flex items-center gap-1.5">
            {/* Presence color dots */}
            <div
              title={`${view.slots.length} ${view.slots.length === 1 ? "lane" : "lanes"} in this cache`}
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
              title="AI Organize (⌘.)"
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                showAiPanel || view.pinnedAiSummary
                  ? "border-[var(--ink-primary)] bg-[var(--accent-ink)] text-[var(--accent-contrast)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">AI Organize</span>
              <span className="sm:hidden">AI</span>
            </button>

            {/* Agent / API Button */}
            <button
              type="button"
              onClick={() => setShowAgentApi(true)}
              title="Agent & CLI API"
              className="hidden h-8 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] md:inline-flex"
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>API</span>
            </button>

            {/* Share Button (Desktop) */}
            <button
              type="button"
              onClick={() => setShowShare(true)}
              title="Share, Big-Screen & Export"
              className="hidden h-8 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] md:inline-flex"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>

            {/* Host Controls Button */}
            {view.isHost && (
              <button
                type="button"
                onClick={() => setShowHost(true)}
                title="Host controls (Blind Mode, Voting, Freeze, PIN)"
                className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <Crown className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span className="hidden sm:inline">Host</span>
              </button>
            )}

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setTheme(toggleActiveTheme())}
              aria-label="Toggle theme"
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
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-3.5 pt-4 sm:px-6 sm:pt-6">
        {/* Prompt & Active Mode Strip */}
        {(view.prompt || view.isHost || view.isBlind || view.isFrozen || view.votingEnabled) && (
          <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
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
                    placeholder="Set a question or topic for this cache…"
                    className="min-w-[200px] flex-1 rounded-lg border border-[var(--ink-primary)] bg-[var(--bg-card)] px-3 py-1.5 text-sm outline-none"
                  />
                  <button
                    type="submit"
                    disabled={hostBusy}
                    className="h-8 rounded-lg bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)]"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPromptInline(false)}
                    className="h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 text-xs text-[var(--ink-muted)]"
                  >
                    Cancel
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
                    title="Click to edit room prompt"
                    className="text-left text-base font-medium leading-snug tracking-tight text-[var(--ink-primary)] transition hover:opacity-75 sm:text-lg"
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
                  className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:underline"
                >
                  + Add a prompt or question for this cache
                </button>
              ) : null}
            </div>

            {/* Active Mode Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {view.isBlind && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/70 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                  <EyeOff className="h-3 w-3" />
                  <span>Blind Mode</span>
                  {view.isHost && (
                    <button
                      type="button"
                      disabled={hostBusy}
                      onClick={() => handleHostPatch({ isBlind: false })}
                      className="ml-1 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-emerald-700"
                    >
                      <Eye className="h-3 w-3" />
                      Reveal all
                    </button>
                  )}
                </div>
              )}

              {view.isFrozen && (
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-300/70 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-900 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200">
                  <Snowflake className="h-3 w-3" />
                  Frozen
                </span>
              )}

              {view.votingEnabled && view.maxVotesPerAuthor > 0 && mySlot && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                  <ThumbsUp className="h-3 w-3" />
                  {votesRemaining === 0
                    ? "0 votes left"
                    : `${votesRemaining}/${view.maxVotesPerAuthor} votes left`}
                </span>
              )}

              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] text-[var(--ink-muted)]">
                <Clock className="h-3 w-3" />
                {formatTimeRemaining(view.expiresAt)}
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
            error={aiError}
            onRun={handleRunAi}
            onRevealAndRun={view.isHost ? handleRevealAndRunAi : undefined}
            onUnpin={() => {
              setLocalAiSummary(null);
              handleHostPatch({ pinnedAiSummary: null });
            }}
            onClose={() => setShowAiPanel(false)}
          />
        )}

        {/* Minimal View / Sort / Search Toolbar (only when 2+ lanes) */}
        {view.slots.length > 1 && (
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "mine", label: "Mine first" },
                  { id: "recent", label: "Recent" },
                  ...(view.votingEnabled
                    ? [{ id: "votes" as const, label: "Top voted" }]
                    : []),
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortMode(opt.id)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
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
                    placeholder="Filter lanes…"
                    className="h-8 w-36 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] pl-8 pr-3 text-xs outline-none focus:w-48 focus:border-[var(--ink-primary)] transition-all sm:w-44"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => setCompact((v) => !v)}
                title={compact ? "Switch to spacious cards" : "Switch to compact list"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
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
              ? "mx-auto flex max-w-3xl flex-col gap-2.5"
              : "grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3"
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
          <div className="mt-6 flex flex-col items-center justify-between gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)]/60 p-5 text-center sm:flex-row sm:text-left">
            <div>
              <p className="text-sm font-medium">
                Waiting for others to join{" "}
                <span className="font-mono-code font-semibold">{view.slug}</span>
              </p>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Share the two words aloud, project the QR code, or connect an AI agent via curl.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setShowShare(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)]"
              >
                <Share2 className="h-3.5 w-3.5" />
                Share / Big screen
              </button>
              <button
                type="button"
                onClick={() => setShowAgentApi(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium"
              >
                <Terminal className="h-3.5 w-3.5" />
                Agent API
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Thumb-Friendly Bottom Dock */}
      <nav
        aria-label="Mobile quick actions"
        className="safe-pb fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 px-3 pt-2 backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={focusMyLane}
            disabled={!mySlot}
            className="flex flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] font-medium text-[var(--ink-primary)] active:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <PenLine className="h-4 w-4" />
            <span>My Lane</span>
          </button>

          <button
            type="button"
            onClick={handleToggleAiPanel}
            className="flex flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] font-medium text-[var(--ink-primary)] active:bg-[var(--bg-subtle)]"
          >
            <Sparkles className="h-4 w-4" />
            <span>Organize</span>
          </button>

          <button
            type="button"
            onClick={() => setShowShare(true)}
            className="flex flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] font-medium text-[var(--ink-primary)] active:bg-[var(--bg-subtle)]"
          >
            <Share2 className="h-4 w-4" />
            <span>Share</span>
          </button>

          <button
            type="button"
            onClick={() => (view.isHost ? setShowHost(true) : setShowAgentApi(true))}
            className="flex flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] font-medium text-[var(--ink-primary)] active:bg-[var(--bg-subtle)]"
          >
            {view.isHost ? (
              <>
                <Crown className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <span>Host</span>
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
      {showShare && (
        <ShareModal
          view={view}
          onOpenAgentApi={() => setShowAgentApi(true)}
          onClose={() => setShowShare(false)}
        />
      )}
      {showHost && view.isHost && (
        <HostDrawer
          view={view}
          busy={hostBusy}
          onPatch={handleHostPatch}
          onClose={() => setShowHost(false)}
        />
      )}
      {showAgentApi && (
        <AgentApiModal
          slug={view.slug}
          hasPin={view.hasPin}
          onClose={() => setShowAgentApi(false)}
        />
      )}

      {/* Subtle Floating Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[var(--accent-ink)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] shadow-lg md:bottom-6"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
