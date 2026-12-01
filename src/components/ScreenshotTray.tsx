"use client";

import { X } from "lucide-react";
import { formatBytesCompact, type PendingScreenshot } from "@/lib/image-compress";

interface ScreenshotTrayProps {
  items: PendingScreenshot[];
  onRemove: (localId: string) => void;
  disabled?: boolean;
  isZh?: boolean;
}

export function ScreenshotTray({
  items,
  onRemove,
  disabled = false,
  isZh = false,
}: ScreenshotTrayProps) {
  if (items.length === 0) return null;

  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      {items.map((item) => (
        <div
          key={item.localId}
          className="group relative h-20 w-28 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={item.previewUrl}
            alt={isZh ? "待发送截图" : "Attached screenshot"}
            className="h-full w-full object-cover"
          />
          <span className="pointer-events-none absolute bottom-1 left-1 rounded-md bg-black/65 px-1.5 py-0.5 font-mono-code text-[9px] text-white/95 backdrop-blur-sm">
            {formatBytesCompact(item.sizeBytes)}
          </span>
          {!disabled && (
            <button
              type="button"
              onClick={() => onRemove(item.localId)}
              aria-label={isZh ? "移除截图" : "Remove screenshot"}
              className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-black"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
