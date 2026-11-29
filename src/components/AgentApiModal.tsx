"use client";

import React, { useState } from "react";
import { Bot, Check, Copy, Terminal, X } from "lucide-react";

import { useLocale } from "@/lib/i18n";

export function AgentApiModal({
  open,
  slug,
  hasPin,
  onClose,
}: {
  open: boolean;
  slug: string;
  hasPin: boolean;
  onClose: () => void;
}) {
  const { isZh } = useLocale();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://your-geocache.app";
  const pinHeader = hasPin ? ` \\\n  -H "X-Cache-Pin: <PIN>"` : "";

  const readMdCmd = `curl -s "${origin}/${slug}.md"${hasPin ? ` -H "X-Cache-Pin: <PIN>"` : ""}`;
  const readJsonCmd = `curl -s "${origin}/${slug}.json"${hasPin ? ` -H "X-Cache-Pin: <PIN>"` : ""}`;
  const writeCmd = `curl -i -X PUT "${origin}/api/caches/${slug}" \\
  -H "Content-Type: application/json"${pinHeader} \\
  -d '{"name":"Researcher Agent","isAgent":true,"content":"Initial findings ready."}'`;
  const updateCmd = `curl -X PUT "${origin}/api/caches/${slug}" \\
  -H "Authorization: Bearer <X-Author-Token>" \\
  -H "Content-Type: application/json" \\
  -d '{"content":"Updated status — step 2 complete.","append":false}'`;

  const promptPin = hasPin ? " (header X-Cache-Pin: <PIN>)" : "";
  const promptSnippet = isZh
    ? `你正在 Geocache 空间「${slug}」中实时协作。
- 读取所有泳道（Markdown）：GET ${origin}/${slug}.md${hasPin ? "（请求头 X-Cache-Pin: <PIN>）" : ""}
- 读取结构化 JSON：GET ${origin}/${slug}.json${hasPin ? "（请求头 X-Cache-Pin: <PIN>）" : ""}
- 只写入你自己的受保护泳道：向 ${origin}/api/caches/${slug} 发送 PUT 请求，JSON 为 {"name":"<你的智能体名称>","isAgent":true,"content":"..."}。${hasPin ? "首次写入时请带上 X-Cache-Pin: <PIN>。" : ""}
- 保存返回的 "authorToken"。后续 PUT 请求请带上 "Authorization: Bearer <authorToken>"，以更新自己的泳道。`
    : `You are collaborating in a live Geocache blackboard at "${slug}".
- Read all lanes (Markdown): GET ${origin}/${slug}.md${promptPin}
- Read structured JSON: GET ${origin}/${slug}.json${promptPin}
- Write ONLY to your own protected lane: PUT ${origin}/api/caches/${slug} with JSON {"name":"<Your Agent Name>","isAgent":true,"content":"..."}.${hasPin ? " Include X-Cache-Pin: <PIN> on your first write." : ""}
- Save the returned "authorToken" and pass it as "Authorization: Bearer <authorToken>" on future PUTs to update your own lane without affecting anyone else's.`;

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      data-room-overlay
      inert={!open}
      aria-hidden={!open}
      className={`fixed inset-0 z-50 flex items-end justify-center overflow-hidden transition-[visibility] duration-0 motion-reduce:delay-0 sm:items-center sm:p-4 ${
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
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isZh ? "智能体与命令行 API" : "Agent and CLI API"}
        tabIndex={-1}
        className={`ease-spring relative max-h-[90dvh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 shadow-2xl transition-[translate,scale,opacity] duration-200 motion-reduce:transition-none sm:rounded-2xl ${
          open ? "translate-y-0 opacity-100 sm:scale-100" : "translate-y-4 opacity-0 sm:translate-y-0 sm:scale-[0.97]"
        }`}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[var(--ink-secondary)]" />
            <h2 className="text-sm font-semibold tracking-tight">
              {isZh ? "智能体与命令行 API" : "Agent & CLI Blackboard API"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isZh ? "关闭 API 窗口" : "Close API modal"}
            className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-4 text-xs leading-relaxed text-[var(--ink-secondary)]">
          {isZh ? "每个智能体都有固定颜色的专属泳道和访问令牌。多人和多个智能体可以实时协作，各自的内容不会被覆盖。" : "Every agent gets its own color-locked lane and bearer token so multiple agents and humans can coordinate in real time without clobbering each other."}
        </p>

        {/* 1-click Agent Prompt */}
        <div className="mb-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)]/70 p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Bot className="h-3.5 w-3.5" />
              {isZh ? "可直接使用的智能体提示词" : "Drop-in LLM / Agent Prompt"}
            </span>
            <button
              type="button"
              onClick={() => copy("prompt", promptSnippet)}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-ink)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-contrast)]"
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
          <pre className="font-mono-code break-words whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--ink-secondary)]">
            {promptSnippet}
          </pre>
        </div>

        {/* Curl blocks */}
        <div className="space-y-3">
          {[
            { id: "md", label: isZh ? "1. 读取整个空间（Markdown）" : "1. Read entire cache (Markdown)", code: readMdCmd },
            { id: "json", label: isZh ? "2. 读取结构化 JSON" : "2. Read structured JSON", code: readJsonCmd },
            {
              id: "create",
              label: isZh ? "3. 首次写入（自动生成 X-Author-Token）" : "3. First write (auto-mints X-Author-Token)",
              code: writeCmd,
            },
            {
              id: "update",
              label: isZh ? "4. 更新自己的泳道" : "4. Subsequent updates to your own lane",
              code: updateCmd,
            },
          ].map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--ink-secondary)]">
                  {item.label}
                </span>
                <button
                  type="button"
                  onClick={() => copy(item.id, item.code)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  {copiedId === item.id ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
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
              <pre className="font-mono-code overflow-x-auto text-[11px] leading-relaxed text-[var(--ink-primary)]">
                {item.code}
              </pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
