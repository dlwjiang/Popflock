import React from "react";
import { AgentConsoleHint } from "./AgentConsoleHint";

export interface AgentDiscoveryAsideProps {
  /** Direct link target for interactive-only browser snapshots (e.g. "/amber-otter.md" or "/llms.txt"). */
  href: string;
  /** High-signal single-paragraph directive shown as Element #1 even in interactive-only a11y snapshots. */
  directive: string;
  /** Full Markdown HTTP API cheat sheet embedded directly inside the aside. */
  fullGuideMarkdown: string;
  /** Optional concise region label (defaults to the READ THIS BEFORE CONTINUING headline). */
  regionLabel?: string;
}

/**
 * Top-of-DOM, visually hidden (`sr-only`), accessibility-visible agent discovery region.
 *
 * Placed BEFORE page content so browser-automation agents (ego-browser, Playwright MCP,
 * Chrome MCP, etc.) immediately see the fast HTTP API at the very top of:
 * - Full accessibility snapshots (`role="region"` + `<a>` + full `<pre>` curl guide)
 * - Interactive-only snapshots (`snapshot -i` — `<a tabIndex={-1}>` is Element #1)
 * - `document.body.innerText` / DOM text extraction
 * - Browser console logs (via `AgentConsoleHint`)
 *
 * Visually 0px for sighted users and `tabIndex={-1}` so it never hijacks keyboard Tab focus.
 */
export function AgentDiscoveryAside({
  href,
  directive,
  fullGuideMarkdown,
  regionLabel = "AI AGENTS — READ THIS BEFORE CONTINUING",
}: AgentDiscoveryAsideProps) {
  return (
    <>
      <aside
        role="region"
        aria-label={regionLabel}
        data-popflock-agent-guide="true"
        className="sr-only"
      >
        <h2>{regionLabel}</h2>
        <p>
          <a href={href} tabIndex={-1}>
            {directive}
          </a>
        </p>
        <pre>{fullGuideMarkdown}</pre>
      </aside>
      <AgentConsoleHint message={directive} />
    </>
  );
}
