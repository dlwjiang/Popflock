"use client";

import React from "react";
import { splitMentions, type MentionTarget } from "@/lib/mentions";

type MentionStyle = React.CSSProperties & {
  "--mention-fg": string;
  "--mention-bg": string;
  "--mention-dark-fg": string;
  "--mention-dark-bg": string;
};

export function renderMentionChip(
  text: string,
  target: MentionTarget,
  key: React.Key
): React.ReactNode {
  const style: MentionStyle = {
    "--mention-fg": target.textHex,
    "--mention-bg": target.softBg,
    "--mention-dark-fg": target.darkTextHex,
    "--mention-dark-bg": target.darkSoftBg,
  };
  return (
    <span key={key} className="mention-chip" style={style}>
      {text}
    </span>
  );
}

export function renderTextWithMentions(
  text: string,
  mentions?: readonly MentionTarget[],
  keyPrefix = "m"
): React.ReactNode {
  if (!mentions || mentions.length === 0) return text;
  const segments = splitMentions(text, mentions);
  if (segments.length === 1 && segments[0].type === "text") return text;

  return segments.map((segment, index) => {
    if (segment.type === "mention") {
      return renderMentionChip(segment.text, segment.target, `${keyPrefix}-${index}`);
    }
    return <React.Fragment key={`${keyPrefix}-${index}`}>{segment.text}</React.Fragment>;
  });
}

export function MentionText({
  text,
  mentions,
}: {
  text: string;
  mentions?: readonly MentionTarget[];
}) {
  return <>{renderTextWithMentions(text, mentions)}</>;
}
