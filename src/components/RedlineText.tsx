"use client";

import React, { useMemo } from "react";
import { renderTextWithMentions } from "@/components/MentionText";
import { SimpleMarkdown } from "@/lib/markdown";
import type { MentionTarget } from "@/lib/mentions";
import { computeRedlineDiff, hasRedlineEdits } from "@/lib/redline";

interface RedlineTextProps {
  originalContent: string | null;
  content: string;
  mentions?: readonly MentionTarget[];
  className?: string;
}

export const RedlineText = React.memo(function RedlineText({
  originalContent,
  content,
  mentions,
  className = "",
}: RedlineTextProps) {
  const showDiff = hasRedlineEdits(originalContent, content);
  const segments = useMemo(
    () => (showDiff ? computeRedlineDiff(originalContent ?? "", content) : null),
    [showDiff, originalContent, content]
  );

  if (!showDiff || !segments) {
    return <SimpleMarkdown content={content} mentions={mentions} className={className} />;
  }

  return (
    <div className={`whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-[var(--ink,var(--ink-primary))] sm:text-sm ${className}`}>
      {segments.map((segment, index) => {
        if (segment.type === "del") {
          return (
            <del key={index} className="text-[var(--ink-muted)]/75 line-through decoration-red-500/75 decoration-[1.5px]">
              {segment.text}
            </del>
          );
        }
        if (segment.type === "ins") {
          return (
            <ins key={index} className="rounded-[2px] bg-red-500/[0.07] px-[1px] font-medium text-red-600 no-underline dark:text-red-400">
              {segment.text}
            </ins>
          );
        }
        return (
          <span key={index}>
            {renderTextWithMentions(segment.text, mentions, `rl-${index}`)}
          </span>
        );
      })}
    </div>
  );
});
