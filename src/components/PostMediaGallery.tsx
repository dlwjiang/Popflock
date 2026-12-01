"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { buildAttachmentMediaPath } from "@/lib/media-url";
import type { SlotAttachment } from "@/lib/types";

interface PostMediaGalleryProps {
  slug: string;
  attachments: SlotAttachment[];
  mediaToken?: string;
  onOpenLightbox: (items: { url: string; alt: string }[], startIndex: number) => void;
  isZh?: boolean;
}

export function PostMediaGallery({
  slug,
  attachments,
  mediaToken,
  onOpenLightbox,
  isZh = false,
}: PostMediaGalleryProps) {
  if (!attachments || attachments.length === 0) return null;

  const items = attachments.map((att, idx) => ({
    att,
    url: buildAttachmentMediaPath(slug, att.id, mediaToken),
    alt: att.alt || (isZh ? `截图 ${idx + 1}` : `Screenshot ${idx + 1}`),
  }));

  const lightboxItems = items.map(({ url, alt }) => ({ url, alt }));

  if (items.length === 1) {
    const single = items[0];
    return (
      <div className="mt-2.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenLightbox(lightboxItems, 0);
          }}
          className="group relative block max-w-full overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-left transition hover:border-[var(--border-strong)] focus:outline-none focus:ring-2 focus:ring-[var(--ink-primary)]/20"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={single.url}
            alt={single.alt}
            loading="lazy"
            decoding="async"
            className="block max-h-[380px] w-auto max-w-full object-contain transition duration-200 group-hover:opacity-[0.96]"
          />
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2.5 grid grid-cols-2 gap-1.5">
      {items.map((item, idx) => {
        const spanFull = items.length === 3 && idx === 0;
        return (
          <button
            key={item.att.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenLightbox(lightboxItems, idx);
            }}
            className={`group relative overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] transition hover:border-[var(--border-strong)] focus:outline-none focus:ring-2 focus:ring-[var(--ink-primary)]/20 ${
              spanFull ? "col-span-2 aspect-[16/9]" : "aspect-[4/3]"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.url}
              alt={item.alt}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.015]"
            />
          </button>
        );
      })}
    </div>
  );
}

export interface LightboxState {
  items: { url: string; alt: string }[];
  index: number;
}

interface ImageLightboxProps {
  state: LightboxState | null;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
  isZh?: boolean;
}

export function ImageLightbox({
  state,
  onClose,
  onChangeIndex,
  isZh = false,
}: ImageLightboxProps) {
  const gestureRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    axis: "x" | "y" | null;
  } | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!state) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft" && state.items.length > 1) {
        e.preventDefault();
        onChangeIndex((state.index - 1 + state.items.length) % state.items.length);
      } else if (e.key === "ArrowRight" && state.items.length > 1) {
        e.preventDefault();
        onChangeIndex((state.index + 1) % state.items.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [state, onClose, onChangeIndex]);

  if (!state || state.items.length === 0) return null;
  const current = state.items[state.index] ?? state.items[0];
  const hasMultiple = state.items.length > 1;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) {
      gestureRef.current = null;
      setDragging(false);
      setDragOffset({ x: 0, y: 0 });
      return;
    }
    const t = e.touches[0];
    gestureRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      lastX: t.clientX,
      lastY: t.clientY,
      axis: null,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const g = gestureRef.current;
    if (!g || e.touches.length !== 1) return;
    const t = e.touches[0];
    g.lastX = t.clientX;
    g.lastY = t.clientY;
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;

    if (!g.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) && hasMultiple) {
        g.axis = "x";
      } else if (dy > 0) {
        g.axis = "y";
      } else {
        return;
      }
      setDragging(true);
    }

    if (g.axis === "x") {
      setDragOffset({ x: dx * 0.45, y: 0 });
    } else if (g.axis === "y") {
      setDragOffset({ x: 0, y: Math.max(0, dy) });
    }
  };

  const handleTouchEnd = () => {
    const g = gestureRef.current;
    gestureRef.current = null;
    setDragging(false);
    setDragOffset({ x: 0, y: 0 });
    if (!g || !g.axis) return;

    const dx = g.lastX - g.startX;
    const dy = g.lastY - g.startY;

    if (g.axis === "x" && hasMultiple) {
      if (dx < -50) {
        onChangeIndex((state.index + 1) % state.items.length);
      } else if (dx > 50) {
        onChangeIndex((state.index - 1 + state.items.length) % state.items.length);
      }
    } else if (g.axis === "y" && dy > 85) {
      onClose();
    }
  };

  const backdropAlpha = Math.max(0.35, 0.82 - (dragOffset.y / 380) * 0.45);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm transition-colors duration-150"
      style={{ backgroundColor: `rgba(0, 0, 0, ${backdropAlpha.toFixed(2)})` }}
      role="dialog"
      aria-modal="true"
      aria-label={isZh ? "查看截图" : "Screenshot viewer"}
      onClick={onClose}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      <div
        className="relative flex max-h-[92vh] max-w-[94vw] flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex w-full items-center justify-between gap-3 text-white/85">
          <span className="truncate text-xs font-medium">
            {current.alt}
            {hasMultiple ? ` · ${state.index + 1}/${state.items.length}` : ""}
          </span>
          <div className="flex items-center gap-1.5">
            <a
              href={current.url}
              download
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-white/12 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-white/22"
            >
              <Download className="h-3.5 w-3.5" />
              {isZh ? "下载" : "Save"}
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label={isZh ? "关闭" : "Close"}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/12 text-white transition hover:bg-white/22"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="relative flex items-center justify-center">
          {hasMultiple && (
            <button
              type="button"
              onClick={() =>
                onChangeIndex((state.index - 1 + state.items.length) % state.items.length)
              }
              aria-label={isZh ? "上一张" : "Previous screenshot"}
              className="absolute -left-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur transition hover:bg-black/80 sm:-left-12"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={current.url}
            alt={current.alt}
            style={{
              transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
              transition: dragging ? "none" : "transform 180ms ease-out",
            }}
            className="max-h-[82vh] max-w-[90vw] touch-pan-y select-none rounded-xl border border-white/12 bg-black/40 object-contain shadow-2xl"
          />

          {hasMultiple && (
            <button
              type="button"
              onClick={() => onChangeIndex((state.index + 1) % state.items.length)}
              aria-label={isZh ? "下一张" : "Next screenshot"}
              className="absolute -right-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur transition hover:bg-black/80 sm:-right-12"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>

        {hasMultiple && (
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {state.items.map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 rounded-full transition-all ${
                  idx === state.index ? "w-4 bg-white" : "w-1.5 bg-white/40"
                }`}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
