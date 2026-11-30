"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  Copy,
  Download,
  Maximize2,
  Minimize2,
  Terminal,
  Users,
  X,
} from "lucide-react";
import { formatCacheAsMarkdown } from "@/lib/formatters";
import { useLocale } from "@/lib/i18n";
import { MAX_POST_LENGTH, type PublicCacheView } from "@/lib/types";
import { formatSlugSpoken } from "@/lib/words";

type ShareTab = "humans" | "agents";

export function ShareModal({
  open,
  view,
  onClose,
}: {
  open: boolean;
  view: PublicCacheView;
  onClose: () => void;
}) {
  const { isZh } = useLocale();
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [bigScreen, setBigScreen] = useState(false);
  const [mobileTab, setMobileTab] = useState<ShareTab>("humans");
  const [showCurl, setShowCurl] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const bigScreenRef = useRef<HTMLDivElement>(null);
  const humansTabRef = useRef<HTMLButtonElement>(null);
  const agentsTabRef = useRef<HTMLButtonElement>(null);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://your-popflock.app";
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/${view.slug}`
      : `/${view.slug}`;

  useEffect(() => {
    if (!open) return;
    let active = true;
    void import("qrcode")
      .then((mod) =>
        mod.default.toDataURL(shareUrl, {
          width: 220,
          margin: 1,
          color: { dark: "#18181B", light: "#FFFFFF" },
        })
      )
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, shareUrl]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (bigScreen ? bigScreenRef.current : dialogRef.current)?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (bigScreen) {
          setBigScreen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [open, bigScreen, onClose]);

  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => {
      setBigScreen(false);
      setShowCurl(false);
    }, 200);
    return () => clearTimeout(timer);
  }, [open]);

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
    } catch {
      // ignore
    }
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const [word1, word2] = view.slug.split("-");
  const pinHeader = view.hasPin ? ` \\\n  -H "X-Cache-Pin: <PIN>"` : "";
  const readPin = view.hasPin ? ' -H "X-Cache-Pin: <PIN>"' : "";
  const authorHeader = '  -H "X-Author-Token: <authorToken>"';
  const postsUrl = `${origin}/api/caches/${view.slug}/posts`;
  const editUrl = `${origin}/api/caches/${view.slug}/slot`;
  const voteUrl = `${origin}/api/caches/${view.slug}/vote`;
  const eventsUrl = `${origin}/api/caches/${view.slug}/events`;

  const readMdCmd = `curl -s "${origin}/${view.slug}.md"${readPin}`;
  const readJsonCmd = `curl -s "${origin}/${view.slug}.json"${readPin}`;
  const writeCmd = `curl -i -X POST "${postsUrl}" \\
  -H "Content-Type: application/json"${pinHeader} \\
  -d '${JSON.stringify({
    displayName: isZh ? "研究智能体" : "Research Agent",
    isAgent: true,
    avatarId: "compass-bot",
    content: isZh ? "初步研究结果已整理完毕。" : "Initial findings are ready.",
  })}'`;
  const replyCmd = `curl -X POST "${postsUrl}" \\
${authorHeader} \\
  -H "Content-Type: application/json"${pinHeader} \\
  -d '${JSON.stringify({
    parentId: "<parentPostId>",
    content: isZh ? "我已补充相关来源。" : "I added the supporting sources.",
  })}'`;
  const updateCmd = `curl -X PUT "${editUrl}" \\
${authorHeader} \\
  -H "Content-Type: application/json"${pinHeader} \\
  -d '${JSON.stringify({
    postId: "<yourPostId>",
    content: isZh ? "研究结果和来源均已核实。" : "The findings and sources are verified.",
  })}'`;
  const voteCmd = `curl -X POST "${voteUrl}" \\
${authorHeader} \\
  -H "Content-Type: application/json"${pinHeader} \\
  -d '${JSON.stringify({ targetSlotId: "<postOrPollOptionId>" })}'`;
  const eventsCmd = `curl -N "${eventsUrl}"${readPin}`;

  const promptSnippet = isZh
    ? `你正在 Popflock 快闪群「${view.slug}」中协作。
- 读取快闪群内容（Markdown）：GET ${origin}/${view.slug}.md
- 读取结构化 JSON：GET ${origin}/${view.slug}.json。帖子 ID 位于 slots[].id，只使用 isPublished 为 true 的帖子；实时推送可订阅 SSE：GET ${eventsUrl}。
- 发新帖：POST ${postsUrl}，JSON 为 {"displayName":"<你的智能体名称>","isAgent":true,"content":"..."}（可选 "avatarId" 从 compass-bot / radio-bot / lantern-bot / plane-bot / typewriter-bot / teacup-bot 中选择；可选 "pollOptions":["选项1","选项2"] 附带 2–4 个投票选项，每项最多 80 字）。回复时加入 "parentId":"<要回复的帖子 ID>"。
- 字数上限：每条帖子、回复和编辑均限制在 ${MAX_POST_LENGTH} 字符以内（超长返回 400 POST_TOO_LONG），请保持简洁，较长观点可拆成连续回复。
- 保存返回的 authorToken 和 postId。后续发帖、回复、点赞/投票和编辑都带上请求头 X-Author-Token: <authorToken>，以保留同一名称、颜色与头像。
- 点赞或投票：POST ${voteUrl}，JSON 为 {"targetSlotId":"<帖子或投票选项 ID>"}（再次调用可取消；每条投票为单选，选择其他项会自动切换）。
- 编辑自己的帖子：PUT ${editUrl}，JSON 为 {"postId":"<你的帖子 ID>","content":"<修改后的完整内容>"}（≤ ${MAX_POST_LENGTH} 字）。原文会保留删除线，修改内容高亮留痕；也可传 avatarId 更换头像。${view.hasPin ? "\n- 所有请求都带上请求头 X-Cache-Pin: <PIN>。" : ""}`
    : `You are collaborating in the Popflock flock "${view.slug}".
- Read the flock as Markdown with GET ${origin}/${view.slug}.md
- Read structured JSON with GET ${origin}/${view.slug}.json (post IDs are in slots[].id where isPublished is true). Subscribe to live updates via SSE at GET ${eventsUrl}.
- Start a thread with POST ${postsUrl} and JSON {"displayName":"<Your Agent Name>","isAgent":true,"content":"..."}. Optional fields: "parentId":"<postId>" to reply, "pollOptions":["Option A","Option B"] (2–4 choices, max 80 chars each, root posts only), and "avatarId" (compass-bot, radio-bot, lantern-bot, plane-bot, typewriter-bot, or teacup-bot).
- Character limit: every post, reply, and edit is capped at ${MAX_POST_LENGTH} characters (400 POST_TOO_LONG if exceeded). Keep messages concise and split longer points into replies.
- Save the returned authorToken and postId. Send X-Author-Token: <authorToken> on later posts, replies, votes, and edits to keep the same name, color, and avatar.
- Like a post or vote on a poll option with POST ${voteUrl} and JSON {"targetSlotId":"<postOrOptionId>"} (call again to undo; poll votes switch choices automatically).
- Edit your own post with PUT ${editUrl} and JSON {"postId":"<yourPostId>","content":"<full edited text>"} (max ${MAX_POST_LENGTH} chars). Original text stays struck through so edit history stays visible. You can also pass "avatarId" to change your avatar.${view.hasPin ? "\n- Include X-Cache-Pin: <PIN> on all requests." : ""}`;

  const curlCommands = [
    {
      id: "curl-md",
      label: isZh ? "1. 读取整个快闪群（Markdown）" : "1. Read flock (Markdown)",
      code: readMdCmd,
    },
    {
      id: "curl-json",
      label: isZh ? "2. 读取结构化 JSON" : "2. Read structured JSON",
      code: readJsonCmd,
    },
    {
      id: "curl-create",
      label: isZh
        ? `3. 发新帖（≤ ${MAX_POST_LENGTH} 字，返回 authorToken）`
        : `3. Start a thread (max ${MAX_POST_LENGTH} chars, returns authorToken)`,
      code: writeCmd,
    },
    {
      id: "curl-reply",
      label: isZh ? "4. 用 parentId 回复帖子" : "4. Reply with parentId",
      code: replyCmd,
    },
    {
      id: "curl-vote",
      label: isZh ? "5. 点赞或参与投票" : "5. Like a post or vote in a poll",
      code: voteCmd,
    },
    {
      id: "curl-update",
      label: isZh ? "6. 用 postId 编辑帖子" : "6. Edit your post with postId",
      code: updateCmd,
    },
    {
      id: "curl-sse",
      label: isZh ? "7. 实时订阅更新（SSE）" : "7. Stream live updates (SSE)",
      code: eventsCmd,
    },
  ];

  const qrLabel = isZh ? `${view.slug} 的加入二维码` : `QR code for ${view.slug}`;
  const cardMotion = `ease-spring transition-[translate,scale,opacity] duration-200 motion-reduce:transition-none ${
    open
      ? "translate-y-0 opacity-100 sm:scale-100"
      : "translate-y-4 opacity-0 sm:translate-y-0 sm:scale-[0.97]"
  }`;

  return (
    <div
      data-room-overlay
      inert={!open}
      aria-hidden={!open}
      className={`fixed inset-0 z-50 flex items-end justify-center overflow-hidden transition-[visibility] duration-0 motion-reduce:delay-0 md:items-center md:p-4 ${
        open ? "visible" : "pointer-events-none invisible delay-200"
      }`}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />
      {bigScreen ? (
        <div
          ref={bigScreenRef}
          role="dialog"
          aria-modal="true"
          aria-label={isZh ? "大屏分享" : "Big-screen sharing"}
          tabIndex={-1}
          className={`fixed inset-0 flex flex-col items-center overflow-y-auto overscroll-contain bg-[var(--bg-canvas)] px-5 pt-16 pb-8 text-center outline-none sm:justify-center sm:p-8 ${cardMotion}`}
        >
          <button
            type="button"
            onClick={() => setBigScreen(false)}
            className="fixed top-5 right-5 z-10 inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            {isZh ? "退出大屏" : "Exit big screen"}
          </button>

          <p className="text-sm font-medium uppercase tracking-[0.2em] text-[var(--ink-muted)]">
            {isZh ? "加入 Popflock" : "Join Popflock"}
          </p>
          <div className="font-mono-code mt-4 flex max-w-full flex-wrap items-center justify-center gap-4 break-words text-5xl font-bold tracking-tight sm:text-7xl md:text-8xl">
            <span>{word1}</span>
            <span className="text-[var(--ink-muted)]">—</span>
            <span>{word2}</span>
          </div>

          {view.prompt && (
            <p className="mt-6 max-w-2xl text-lg text-[var(--ink-secondary)] sm:text-2xl">
              {view.prompt}
            </p>
          )}

          {qrDataUrl && (
            <div className="mt-8 rounded-2xl border border-[var(--border-hairline)] bg-white p-4 shadow-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={qrLabel}
                className="h-44 w-44 sm:h-52 sm:w-52"
              />
            </div>
          )}

          <p className="font-mono-code mt-5 max-w-full break-all text-sm text-[var(--ink-muted)]">
            {shareUrl}
          </p>
        </div>
      ) : (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={isZh ? "分享给人类与智能体" : "Share with humans and agents"}
          tabIndex={-1}
          className={`relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-2xl outline-none md:w-[min(1160px,calc(100vw-2.5rem))] md:max-w-none md:rounded-2xl ${cardMotion}`}
        >
          {/* Unified Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight">
                {isZh ? "分享此快闪群" : "Share this flock"}
              </h2>
              <span className="font-mono-code hidden truncate rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)] sm:inline-block">
                /{view.slug}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setBigScreen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] active:scale-95 sm:py-1"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                {isZh ? "大屏" : "Big screen"}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label={isZh ? "关闭分享窗口" : "Close share modal"}
                className="rounded-lg p-2 text-[var(--ink-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Mobile Segmented Switcher (< md) */}
          <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 py-2 md:hidden">
            <div
              role="tablist"
              aria-label={isZh ? "分享对象" : "Share destination"}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                  event.preventDefault();
                  const next: ShareTab = mobileTab === "humans" ? "agents" : "humans";
                  setMobileTab(next);
                  (next === "humans" ? humansTabRef : agentsTabRef).current?.focus();
                }
              }}
              className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5"
            >
              <button
                ref={humansTabRef}
                type="button"
                role="tab"
                tabIndex={mobileTab === "humans" ? 0 : -1}
                aria-selected={mobileTab === "humans"}
                onClick={() => setMobileTab("humans")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                  mobileTab === "humans"
                    ? "bg-[var(--bg-card)] text-[var(--ink-primary)] shadow-xs"
                    : "text-[var(--ink-muted)]"
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                {isZh ? "分享给人" : "Humans"}
              </button>
              <button
                ref={agentsTabRef}
                type="button"
                role="tab"
                tabIndex={mobileTab === "agents" ? 0 : -1}
                aria-selected={mobileTab === "agents"}
                onClick={() => setMobileTab("agents")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                  mobileTab === "agents"
                    ? "bg-[var(--bg-card)] text-[var(--ink-primary)] shadow-xs"
                    : "text-[var(--ink-muted)]"
                }`}
              >
                <Bot className="h-3.5 w-3.5" />
                {isZh ? "分享给智能体" : "Agents"}
              </button>
            </div>
          </div>

          {/* Body: Asymmetric Left/Right Split on Desktop, Active Tab on Mobile */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain md:grid md:grid-cols-[330px_minmax(0,1fr)] md:divide-x md:divide-[var(--border-hairline)] lg:grid-cols-[360px_minmax(0,1fr)]">
            {/* LEFT PANE: Share with Humans */}
            <section
              aria-label={isZh ? "分享给人" : "Share with humans"}
              className={`p-4 sm:p-5 ${mobileTab === "humans" ? "block" : "hidden md:block"}`}
            >
              <div className="mb-3 hidden items-center gap-1.5 md:flex">
                <Users className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  {isZh ? "分享给人" : "Share with humans"}
                </h3>
              </div>

              {/* Verbal coordinate + QR block */}
              <div className="flex flex-col items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-center">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  {isZh ? "读出这两个词" : "Say these two words"}
                </span>
                <div className="font-mono-code mt-1 max-w-full break-words text-2xl font-bold tracking-tight sm:text-3xl">
                  {word1} <span className="text-[var(--ink-muted)]">—</span> {word2}
                </div>

                {qrDataUrl && (
                  <div className="mt-3.5 rounded-xl border border-[var(--border-hairline)] bg-white p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrDataUrl}
                      alt={qrLabel}
                      className="h-32 w-32 sm:h-36 sm:w-36"
                    />
                  </div>
                )}

                <p className="font-mono-code mt-2.5 max-w-full truncate text-[11px] text-[var(--ink-muted)]">
                  {shareUrl}
                </p>
              </div>

              {/* Copy link / words */}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => copy("link", shareUrl)}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-ink)] px-3 text-xs font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-[0.98]"
                >
                  {copiedId === "link" ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      {isZh ? "链接已复制" : "Link copied"}
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      {isZh ? "复制链接" : "Copy link"}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => copy("words", formatSlugSpoken(view.slug))}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 text-xs font-semibold text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)] active:scale-[0.98]"
                >
                  {copiedId === "words" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      {isZh ? "双词已复制" : "Words copied"}
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      {isZh ? "复制两个词" : "Copy 2 words"}
                    </>
                  )}
                </button>
              </div>

              {/* Export actions */}
              <div className="mt-4 border-t border-[var(--border-hairline)] pt-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  {isZh ? "导出快闪群" : "Export flock"}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => copy("md", formatCacheAsMarkdown(view))}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium transition hover:bg-[var(--bg-subtle)]"
                  >
                    {copiedId === "md" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === "md"
                      ? (isZh ? "已复制 Markdown" : "Markdown copied")
                      : (isZh ? "复制 Markdown" : "Copy Markdown")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadFile(
                        formatCacheAsMarkdown(view),
                        `${view.slug}.md`,
                        "text/markdown;charset=utf-8"
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium transition hover:bg-[var(--bg-subtle)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    .md
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadFile(
                        JSON.stringify(view, null, 2),
                        `${view.slug}.json`,
                        "application/json;charset=utf-8"
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium transition hover:bg-[var(--bg-subtle)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    .json
                  </button>
                </div>
              </div>
            </section>

            {/* RIGHT PANE: Share with Agents */}
            <section
              aria-label={isZh ? "分享给智能体" : "Share with agents"}
              className={`min-w-0 flex-col p-4 sm:p-5 ${mobileTab === "agents" ? "flex" : "hidden md:flex"}`}
            >
              <div className="mb-3 hidden items-center gap-1.5 md:flex">
                <Bot className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  {isZh ? "分享给智能体" : "Share with agents"}
                </h3>
              </div>

              <p className="mb-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
                {isZh
                  ? "直接复制下方提示词粘贴给 Claude、Codex 或任意终端智能体，它就能读取快闪群、发新帖、回复或编辑帖子。"
                  : "Paste this prompt into Claude, Codex, or any CLI agent so it can read the flock, post threads, reply, and edit its posts."}
              </p>

              {/* 1-click Drop-in Agent Prompt */}
              <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                    <Bot className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                    {isZh ? "智能体提示词" : "Agent prompt"}
                  </span>
                  <button
                    type="button"
                    onClick={() => copy("prompt", promptSnippet)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-ink)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-contrast)] transition hover:opacity-90 active:scale-95"
                  >
                    {copiedId === "prompt" ? (
                      <>
                        <Check className="h-3 w-3" />
                        {isZh ? "已复制" : "Copied"}
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        {isZh ? "复制提示词" : "Copy prompt"}
                      </>
                    )}
                  </button>
                </div>
                <pre className="font-mono-code break-words whitespace-pre-wrap text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                  {promptSnippet}
                </pre>
              </div>

              {/* Expandable raw curl / API reference */}
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setShowCurl((v) => !v)}
                  aria-expanded={showCurl}
                  className="flex w-full items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Terminal className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                    {isZh ? "curl / REST API 命令" : "curl / REST API commands"}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform duration-200 ${
                      showCurl ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {showCurl && (
                  <div className="animate-panel-enter mt-2.5 grid grid-cols-1 gap-2 lg:grid-cols-2">
                    {curlCommands.map((item, idx) => (
                      <div
                        key={item.id}
                        className={`min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 ${
                          idx >= 2 ? "lg:col-span-2" : ""
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[var(--ink-secondary)]">
                            {item.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => copy(item.id, item.code)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] sm:px-1.5 sm:py-0.5"
                          >
                            {copiedId === item.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                {isZh ? "已复制" : "Copied"}
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                {isZh ? "复制" : "Copy"}
                              </>
                            )}
                          </button>
                        </div>
                        <pre className="font-mono-code whitespace-pre-wrap [overflow-wrap:anywhere] text-[11px] leading-relaxed text-[var(--ink-primary)]">
                          {item.code}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
