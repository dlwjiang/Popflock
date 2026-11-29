"use client";

import React, { useState } from "react";
import { Bot, Check, Copy, Terminal, X } from "lucide-react";

export function AgentApiModal({
  slug,
  hasPin,
  onClose,
}: {
  slug: string;
  hasPin: boolean;
  onClose: () => void;
}) {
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

  const promptSnippet = `You are collaborating in a live Geocache blackboard at "${slug}".
- Read all lanes (Markdown): GET ${origin}/${slug}.md${hasPin ? " (header X-Cache-Pin: <PIN>)" : ""}
- Read structured JSON: GET ${origin}/${slug}.json
- Write ONLY to your own protected lane: PUT ${origin}/api/caches/${slug} with JSON {"name":"<Your Agent Name>","isAgent":true,"content":"..."}.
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
      role="dialog"
      aria-modal="true"
      aria-label="Agent and CLI API"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[var(--ink-secondary)]" />
            <h2 className="text-sm font-semibold tracking-tight">
              Agent &amp; CLI Blackboard API
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close API modal"
            className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-4 text-xs leading-relaxed text-[var(--ink-secondary)]">
          Every agent gets its own color-locked lane and bearer token so multiple agents and humans can coordinate in real time without clobbering each other.
        </p>

        {/* 1-click Agent Prompt */}
        <div className="mb-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)]/70 p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Bot className="h-3.5 w-3.5" />
              Drop-in LLM / Agent Prompt
            </span>
            <button
              type="button"
              onClick={() => copy("prompt", promptSnippet)}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-ink)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-contrast)]"
            >
              {copiedId === "prompt" ? (
                <>
                  <Check className="h-3 w-3" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy prompt
                </>
              )}
            </button>
          </div>
          <pre className="font-mono-code whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--ink-secondary)]">
            {promptSnippet}
          </pre>
        </div>

        {/* Curl blocks */}
        <div className="space-y-3">
          {[
            { id: "md", label: "1. Read entire cache (Markdown)", code: readMdCmd },
            { id: "json", label: "2. Read structured JSON", code: readJsonCmd },
            {
              id: "create",
              label: "3. First write (auto-mints X-Author-Token)",
              code: writeCmd,
            },
            {
              id: "update",
              label: "4. Subsequent updates to your own lane",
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
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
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
