"use client";

import { useEffect } from "react";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { buildAttachmentMediaPath } from "@/lib/media-store";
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={isZh ? "查看截图" : "Screenshot viewer"}
      onClick={onClose}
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
            className="max-h-[82vh] max-w-[90vw] rounded-xl border border-white/12 bg-black/40 object-contain shadow-2xl"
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
      </div>
    </div>
  );
}
