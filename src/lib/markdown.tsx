"use client";

import React from "react";
import { renderTextWithMentions } from "@/components/MentionText";
import type { MentionTarget } from "@/lib/mentions";

function renderInline(
  text: string,
  mentions?: readonly MentionTarget[]
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches: `code`, **bold**, *italic*, [label](https://...), or raw https:// URL
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <React.Fragment key={key++}>
          {renderTextWithMentions(text.slice(lastIndex, match.index), mentions, `t${key}`)}
        </React.Fragment>
      );
    }

    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      const inner = token.slice(1, -1);
      nodes.push(
        <code
          key={key++}
          className="font-mono-code rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[0.85em] text-[var(--ink-primary)]"
        >
          {renderTextWithMentions(inner, mentions, `c${key}`)}
        </code>
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key++} className="font-semibold text-[var(--ink-primary)]">
          {renderTextWithMentions(token.slice(2, -2), mentions, `b${key}`)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key++} className="italic">
          {renderTextWithMentions(token.slice(1, -1), mentions, `i${key}`)}
        </em>
      );
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (linkMatch) {
        nodes.push(
          <a
            key={key++}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink-primary)]"
          >
            {renderTextWithMentions(linkMatch[1], mentions, `l${key}`)}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith("http://") || token.startsWith("https://")) {
      nodes.push(
        <a
          key={key++}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink-primary)]"
        >
          {token}
        </a>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(
      <React.Fragment key={key++}>
        {renderTextWithMentions(text.slice(lastIndex), mentions, `e${key}`)}
      </React.Fragment>
    );
  }

  return nodes;
}

const HEADING_RE = /^(#{1,3})\s+(\S.*)$/;
const QUOTE_RE = /^\s*>\s/;
const UL_RE = /^\s*[-*]\s+\S/;
const OL_RE = /^\s*\d+\.\s+\S/;
const HR_RE = /^---+$/;

function isBlockStart(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed === "" ||
    trimmed.startsWith("```") ||
    HEADING_RE.test(line) ||
    QUOTE_RE.test(line) ||
    UL_RE.test(line) ||
    OL_RE.test(line) ||
    HR_RE.test(trimmed)
  );
}

export const SimpleMarkdown = React.memo(function SimpleMarkdown({
  content,
  className = "",
  mentions,
}: {
  content: string;
  className?: string;
  mentions?: readonly MentionTarget[];
}) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const startIndex = i;
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre
          key={key++}
          className="font-mono-code my-2 overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 text-xs leading-relaxed text-[var(--ink-primary)]"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Blank line
    if (line.trim() === "") {
      i++;
      continue;
    }

    // Heading
    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? "mt-3 mb-1.5 text-base font-semibold tracking-tight text-[var(--ink-primary)]"
          : level === 2
            ? "mt-3 mb-1 text-sm font-semibold tracking-tight text-[var(--ink-primary)]"
            : "mt-2.5 mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]";
      blocks.push(
        <div
          key={key++}
          role="heading"
          aria-level={Math.min(level + 2, 6)}
          className={cls}
        >
          {renderInline(text, mentions)}
        </div>
      );
      i++;
      continue;
    }

    // Blockquote
    if (QUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        quoteLines.push(lines[i].replace(QUOTE_RE, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="my-2 border-l-2 border-[var(--border-strong)] pl-3 text-sm text-[var(--ink-secondary)]"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx} className="leading-relaxed">
              {renderInline(ql, mentions)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line.trim())) {
      blocks.push(
        <hr key={key++} className="my-3 border-[var(--border-hairline)]" />
      );
      i++;
      continue;
    }

    // Unordered or checklist list
    if (UL_RE.test(line)) {
      const items: React.ReactNode[] = [];
      while (i < lines.length && UL_RE.test(lines[i])) {
        const rawItem = lines[i].replace(/^\s*[-*]\s+/, "");
        const checkMatch = /^\[( |x|X)\]\s+(.*)$/.exec(rawItem);
        if (checkMatch) {
          const checked = checkMatch[1].toLowerCase() === "x";
          items.push(
            <li key={i} className="flex items-start gap-2 leading-relaxed">
              <span
                aria-hidden="true"
                className={`mt-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border text-[10px] ${
                  checked
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-[var(--border-strong)]"
                }`}
              >
                {checked ? "✓" : ""}
              </span>
              <span className={checked ? "line-through opacity-70" : ""}>
                {renderInline(checkMatch[2], mentions)}
              </span>
            </li>
          );
        } else {
          items.push(
            <li key={i} className="ml-4 list-disc leading-relaxed">
              {renderInline(rawItem, mentions)}
            </li>
          );
        }
        i++;
      }
      blocks.push(
        <ul key={key++} className="my-1.5 space-y-1 text-sm">
          {items}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (OL_RE.test(line)) {
      const items: React.ReactNode[] = [];
      while (i < lines.length && OL_RE.test(lines[i])) {
        const rawItem = lines[i].replace(/^\s*\d+\.\s+/, "");
        items.push(
          <li key={i} className="ml-5 list-decimal leading-relaxed">
            {renderInline(rawItem, mentions)}
          </li>
        );
        i++;
      }
      blocks.push(
        <ol key={key++} className="my-1.5 space-y-1 text-sm">
          {items}
        </ol>
      );
      continue;
    }

    // Regular paragraph (always consumes at least one line to guarantee forward progress)
    const paraLines: string[] = [lines[i]];
    i++;
    while (i < lines.length && !isBlockStart(lines[i])) {
      paraLines.push(lines[i]);
      i++;
    }

    blocks.push(
      <p key={key++} className="my-1.5 whitespace-pre-wrap text-sm leading-relaxed">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl, mentions)}
          </React.Fragment>
        ))}
      </p>
    );

    if (i === startIndex) {
      i++;
    }
  }

  return (
    <div className={`text-[var(--ink-primary)] break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 ${className}`}>
      {blocks}
    </div>
  );
});
