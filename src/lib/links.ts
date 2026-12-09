import { isValidSlug } from "./words";

export interface ExternalUrlDescriptor {
  url: string;
  host: string;
  service: string | null;
  label: string;
  detail: string | null;
  threadTarget?: { slug: string; postId: string };
}

export interface ExtractedPostLinks {
  subFlocks: string[];
  externalUrls: ExternalUrlDescriptor[];
}

const RAW_URL_RE = /https?:\/\/[^\s<>()[\]"']+/g;
const MARKDOWN_LINK_RE = /\[[^\]]+\]\((https?:\/\/[^\s)]+)\)/g;
const EXPLICIT_FLOCK_RE =
  /(?:^|[\s(])(?:flock:|\/)([a-z]{2,20}(?:-[a-z]{2,20}|(?:-[a-z]{2,20}){11}))(?=$|[\s.,!?;:)\]])/gi;

const POPFLOCK_KNOWN_HOSTS = new Set([
  "popflock.theory-a.com",
  "www.popflock.theory-a.com",
  "popflock.app",
  "www.popflock.app",
  "localhost",
  "127.0.0.1",
]);

function trimTrailingPunctuation(raw: string): string {
  return raw.replace(/[.,!?;:]+$/g, "");
}

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

function isPopflockHost(hostname: string, appHost?: string | null): boolean {
  const clean = hostname.toLowerCase();
  if (POPFLOCK_KNOWN_HOSTS.has(clean)) return true;
  if (appHost && clean === appHost.toLowerCase()) return true;
  if (clean.endsWith(".popflock.app") || clean.endsWith(".theory-a.com")) return true;
  return false;
}

/**
 * If a URL points to a focused thread inside a Popflock room
 * (e.g. https://popflock.theory-a.com/amber-otter/t/<postId>), returns its
 * canonical room slug and post ID.
 */
export function extractPopflockThreadFromUrl(
  rawUrl: string,
  appHost?: string | null
): { slug: string; postId: string } | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!isPopflockHost(parsed.hostname, appHost)) return null;

    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length === 3 && segments[1].toLowerCase() === "t" && segments[2]) {
      const candidate = segments[0].toLowerCase();
      if (!isValidSlug(candidate)) return null;
      const postId = decodeURIComponent(segments[2]).trim();
      return postId ? { slug: candidate, postId } : null;
    }

    if (segments.length === 1) {
      const candidate = segments[0].toLowerCase();
      const postId = parsed.searchParams.get("thread")?.trim();
      if (isValidSlug(candidate) && postId) {
        return { slug: candidate, postId };
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * If a URL points to a Popflock room (e.g. https://popflock.theory-a.com/amber-otter
 * or https://localhost:3000/amber-otter.md), returns its canonical two-word slug.
 */
export function extractPopflockSlugFromUrl(
  rawUrl: string,
  appHost?: string | null
): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!isPopflockHost(parsed.hostname, appHost)) return null;
    if (parsed.searchParams.get("thread")?.trim()) return null;

    const cleanPath = parsed.pathname
      .replace(/^\/+|\/+$/g, "")
      .replace(/\.(md|json|txt)$/i, "");
    if (!cleanPath || cleanPath.includes("/")) return null;
    const candidate = cleanPath.toLowerCase();
    return isValidSlug(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function truncateMiddle(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  const keep = Math.max(4, Math.floor((maxLen - 1) / 2));
  return `${value.slice(0, keep)}…${value.slice(-keep)}`;
}

export function describeExternalUrl(
  rawUrl: string,
  appHost?: string | null
): ExternalUrlDescriptor {
  try {
    const threadTarget = extractPopflockThreadFromUrl(rawUrl, appHost);
    if (threadTarget) {
      const parsed = new URL(rawUrl);
      return {
        url: rawUrl,
        host: normalizeHost(parsed.hostname),
        service: "Popflock Thread",
        label: `/${threadTarget.slug}`,
        detail: "Thread",
        threadTarget,
      };
    }

    const parsed = new URL(rawUrl);
    const host = normalizeHost(parsed.hostname);
    const segments = parsed.pathname.split("/").filter(Boolean);

    if (host === "github.com" && segments.length >= 2) {
      const repo = `${segments[0]}/${segments[1]}`;
      if ((segments[2] === "pull" || segments[2] === "issues") && segments[3]) {
        return {
          url: rawUrl,
          host,
          service: "GitHub",
          label: "GitHub",
          detail: `${repo}#${segments[3]}`,
        };
      }
      if (segments[2] === "discussions" && segments[3]) {
        return {
          url: rawUrl,
          host,
          service: "GitHub",
          label: "GitHub",
          detail: `${repo} #${segments[3]}`,
        };
      }
      return {
        url: rawUrl,
        host,
        service: "GitHub",
        label: "GitHub",
        detail: truncateMiddle(segments.length > 2 ? `${repo}/${segments.slice(2).join("/")}` : repo, 36),
      };
    }

    if (host === "figma.com") {
      const kind = segments[0] === "board" ? "FigJam" : "Figma";
      const titleSlug = segments[2] ? decodeURIComponent(segments[2]).replace(/-/g, " ") : null;
      return {
        url: rawUrl,
        host,
        service: kind,
        label: kind,
        detail: titleSlug ? truncateMiddle(titleSlug, 32) : null,
      };
    }

    if (host === "linear.app") {
      const issueIdx = segments.indexOf("issue");
      const issueKey = issueIdx >= 0 ? segments[issueIdx + 1] : null;
      return {
        url: rawUrl,
        host,
        service: "Linear",
        label: "Linear",
        detail: issueKey ? issueKey.toUpperCase() : segments[0] ?? null,
      };
    }

    if (host === "notion.so" || host.endsWith(".notion.site")) {
      const last = segments[segments.length - 1];
      const title = last
        ? decodeURIComponent(last)
            .replace(/-[a-f0-9]{16,32}$/i, "")
            .replace(/-/g, " ")
            .trim()
        : null;
      return {
        url: rawUrl,
        host,
        service: "Notion",
        label: "Notion",
        detail: title ? truncateMiddle(title, 32) : null,
      };
    }

    if (host === "docs.google.com") {
      const kind =
        segments[0] === "spreadsheets"
          ? "Google Sheets"
          : segments[0] === "presentation"
            ? "Google Slides"
            : segments[0] === "forms"
              ? "Google Forms"
              : "Google Docs";
      return { url: rawUrl, host, service: kind, label: kind, detail: null };
    }

    if (host === "youtube.com" || host === "youtu.be" || host === "m.youtube.com") {
      return { url: rawUrl, host: "youtube.com", service: "YouTube", label: "YouTube", detail: null };
    }

    if (host === "loom.com") {
      return { url: rawUrl, host, service: "Loom", label: "Loom", detail: null };
    }

    if (host === "x.com" || host === "twitter.com") {
      const handle = segments[0] && !["i", "home", "search", "explore"].includes(segments[0])
        ? `@${segments[0]}`
        : null;
      return { url: rawUrl, host: "x.com", service: "X", label: "X", detail: handle };
    }

    const pathPart = segments.length > 0 ? `/${segments.join("/")}` : "";
    return {
      url: rawUrl,
      host,
      service: null,
      label: host,
      detail: pathPart ? truncateMiddle(pathPart, 34) : null,
    };
  } catch {
    return {
      url: rawUrl,
      host: rawUrl,
      service: null,
      label: truncateMiddle(rawUrl, 36),
      detail: null,
    };
  }
}

export function extractPostLinks(
  text: string,
  options?: { appHost?: string | null; currentSlug?: string | null }
): ExtractedPostLinks {
  if (!text) {
    return { subFlocks: [], externalUrls: [] };
  }

  const appHost = options?.appHost ?? null;
  const currentSlug = options?.currentSlug?.toLowerCase() ?? null;

  const subFlocks: string[] = [];
  const seenSlugs = new Set<string>();
  const externalUrls: ExternalUrlDescriptor[] = [];
  const seenUrls = new Set<string>();

  const addSlug = (slug: string) => {
    const clean = slug.toLowerCase();
    if (!isValidSlug(clean)) return;
    if (currentSlug && clean === currentSlug) return;
    if (seenSlugs.has(clean)) return;
    seenSlugs.add(clean);
    subFlocks.push(clean);
  };

  const addUrl = (raw: string) => {
    const cleaned = trimTrailingPunctuation(raw);
    if (!cleaned) return;
    const flockSlug = extractPopflockSlugFromUrl(cleaned, appHost);
    if (flockSlug) {
      addSlug(flockSlug);
      return;
    }
    if (seenUrls.has(cleaned)) return;
    seenUrls.add(cleaned);
    externalUrls.push(describeExternalUrl(cleaned, appHost));
  };

  // 1. Markdown links [label](https://...)
  for (const match of text.matchAll(MARKDOWN_LINK_RE)) {
    if (match[1]) addUrl(match[1]);
  }

  // 2. Raw URLs (ignoring those already captured cleanly)
  const strippedMarkdownUrls = text.replace(MARKDOWN_LINK_RE, " ");
  for (const match of strippedMarkdownUrls.matchAll(RAW_URL_RE)) {
    if (match[0]) addUrl(match[0]);
  }

  // 3. Explicit sub-flock shorthand: flock:amber-otter or standalone /amber-otter
  const strippedAllUrls = strippedMarkdownUrls.replace(RAW_URL_RE, " ");
  for (const match of strippedAllUrls.matchAll(EXPLICIT_FLOCK_RE)) {
    if (match[1]) addSlug(match[1]);
  }

  return { subFlocks, externalUrls };
}

export function hasPostLinks(
  text: string,
  options?: { appHost?: string | null; currentSlug?: string | null }
): boolean {
  const { subFlocks, externalUrls } = extractPostLinks(text, options);
  return subFlocks.length > 0 || externalUrls.length > 0;
}
