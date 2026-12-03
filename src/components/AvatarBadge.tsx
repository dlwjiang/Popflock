"use client";

import React from "react";
import { getAvatarById, getAvatarForAuthor, type AvatarSpec } from "@/lib/avatars";

export type AvatarBadgeSize = "2xs" | "xs" | "sm" | "md" | "lg";

interface AvatarBadgeProps {
  /** Deterministic author seed (e.g. author anchor slotId). */
  seed?: string;
  /** Explicit avatar ID (overrides seed lookup). */
  avatarId?: string;
  isAgent?: boolean;
  /** Author mineral hex color for subtle background tint & border ring. */
  colorHex: string;
  size?: AvatarBadgeSize;
  eager?: boolean;
  className?: string;
  title?: string;
}

const SIZE_CLASSES: Record<AvatarBadgeSize, string> = {
  "2xs": "size-5",
  xs: "size-6",
  sm: "size-8 sm:size-9",
  md: "size-11",
  lg: "size-14 sm:size-16",
};

export function AvatarBadge({
  seed,
  avatarId,
  isAgent = false,
  colorHex,
  size = "sm",
  eager = false,
  className = "",
  title,
}: AvatarBadgeProps) {
  const avatar: AvatarSpec = avatarId
    ? getAvatarById(avatarId)
    : getAvatarForAuthor(seed ?? "geocache", isAgent);

  return (
    <span
      aria-hidden={title ? undefined : true}
      title={title}
      className={`inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full border shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] ${SIZE_CLASSES[size]} ${className}`}
      style={{
        backgroundColor: `color-mix(in srgb, ${colorHex} 16%, var(--bg-card))`,
        borderColor: `color-mix(in srgb, ${colorHex} 38%, var(--border-hairline))`,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={avatar.src}
        alt=""
        width={64}
        height={64}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        draggable={false}
        className="h-full w-full object-cover"
      />
    </span>
  );
}
