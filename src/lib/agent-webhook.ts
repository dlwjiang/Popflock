import { randomUUID } from "crypto";
import { lookup as dnsLookup } from "dns/promises";
import http from "http";
import https from "https";
import net from "net";
import { signWebhookPayload } from "./crypto";
import {
  countTrailingAgentChainDepth,
  countTrailingAutomatedRoomStreak,
  findAddressedWebhookTargets,
  sortVisiblePosts,
} from "./agent-inbox";
import { getSiteUrl } from "./site";
import type { AgentListenerRecord, SlotRecord } from "./types";

export const MAX_WEBHOOK_URL_LENGTH = 2048;
export const MAX_WEBHOOK_SECRET_LENGTH = 256;
export const MAX_WEBHOOK_FAILURES = 5;
export const MAX_AGENT_WEBHOOK_CHAIN_DEPTH = 4;
export const MAX_ROOM_AUTOMATED_STREAK = 6;
export const MAX_WEBHOOKS_PER_POST = 5;
export const WEBHOOK_TIMEOUT_MS = 5_000;
const WEBHOOK_RATE_LIMIT_MAX = 20;
const WEBHOOK_ROOM_RATE_LIMIT_MAX = 40;
const WEBHOOK_HOST_RATE_LIMIT_MAX = 60;
const WEBHOOK_RATE_LIMIT_WINDOW_MS = 60_000;

export interface ResolvedIpAddress {
  address: string;
  family: number;
}

export type WebhookLookupFn = (hostname: string) => Promise<ResolvedIpAddress[]>;

export interface PinnedWebhookRequest {
  url: string;
  pinnedAddresses: readonly ResolvedIpAddress[];
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}

export interface PinnedWebhookResponse {
  status: number;
}

export interface WebhookRuntime {
  lookup: WebhookLookupFn;
  fetch?: typeof fetch;
  sendPinned?: (req: PinnedWebhookRequest) => Promise<PinnedWebhookResponse>;
  allowInsecure?: boolean;
}

const defaultLookup: WebhookLookupFn = async (hostname) => {
  const res = await dnsLookup(hostname, { all: true, verbatim: true });
  return Array.isArray(res) ? res : [res];
};

let runtimeOverride: Partial<WebhookRuntime> | null = null;

/** Test-only hook to inject deterministic DNS lookup & transport without touching the real network. */
export function setWebhookRuntimeForTests(override: Partial<WebhookRuntime> | null): void {
  runtimeOverride = override;
}

function getWebhookRuntime(): WebhookRuntime {
  const envAllowInsecure =
    process.env.NODE_ENV !== "production" &&
    process.env.POPFLOCK_ALLOW_INSECURE_WEBHOOKS === "1";
  return {
    lookup: runtimeOverride?.lookup ?? defaultLookup,
    fetch: runtimeOverride?.fetch,
    sendPinned: runtimeOverride?.sendPinned,
    allowInsecure: runtimeOverride?.allowInsecure ?? envAllowInsecure,
  };
}

const webhookDeliveryBuckets = new Map<string, { count: number; resetAt: number }>();

function checkWebhookDeliveryRateLimit(
  bucketKey: string,
  maxAllowed = WEBHOOK_RATE_LIMIT_MAX
): boolean {
  const now = Date.now();
  if (webhookDeliveryBuckets.size > 4096) {
    for (const [k, v] of webhookDeliveryBuckets) {
      if (v.resetAt <= now) webhookDeliveryBuckets.delete(k);
    }
  }
  const existing = webhookDeliveryBuckets.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    webhookDeliveryBuckets.set(bucketKey, {
      count: 1,
      resetAt: now + WEBHOOK_RATE_LIMIT_WINDOW_MS,
    });
    return true;
  }
  if (existing.count >= maxAllowed) {
    return false;
  }
  existing.count += 1;
  return true;
}

export function resetWebhookRateLimitsForTests(): void {
  webhookDeliveryBuckets.clear();
}

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = ((value << 8) | num) >>> 0;
  }
  return value;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const num = ipv4ToUint32(ip);
  if (num === null) return true;
  const a = (num >>> 24) & 0xff;
  const b = (num >>> 16) & 0xff;
  const c = (num >>> 8) & 0xff;

  if (a === 0) return true; // 0.0.0.0/8 (this network)
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 (IETF protocol)
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 88 && c === 99) return true; // 192.88.99.0/24 (6to4 relay anycast)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmark)
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved + broadcast
  return false;
}

function parseIpv6ToGroups(rawIp: string): number[] | null {
  const ip = rawIp.toLowerCase().split("%")[0];
  // Handle IPv4-embedded suffix (e.g. ::ffff:127.0.0.1 or ::127.0.0.1)
  const lastColon = ip.lastIndexOf(":");
  let normalized = ip;
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes(".")) {
    const v4 = ipv4ToUint32(ip.slice(lastColon + 1));
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    normalized = `${ip.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const doubleColonParts = normalized.split("::");
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
  const right =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":")
      : [];

  let groups: string[];
  if (doubleColonParts.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  } else {
    groups = left;
  }

  if (groups.length !== 8) return null;
  const nums: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(Number.parseInt(g, 16));
  }
  return nums;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, "");
  const ipVersion = net.isIP(cleaned);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(cleaned);
  }
  if (ipVersion === 6) {
    const groups = parseIpv6ToGroups(cleaned);
    if (!groups) return true;

    const firstFourZero =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0;
    const allZeroPrefix = firstFourZero && groups[4] === 0;

    // ::/96 (includes :: unspecified, ::1 loopback, and deprecated IPv4-compatible ::a.b.c.d)
    if (allZeroPrefix && groups[5] === 0) {
      return true;
    }
    // ::ffff:0:0:0/96 (IPv4-translated IPv6)
    if (firstFourZero && groups[4] === 0xffff && groups[5] === 0) {
      return true;
    }
    // ::ffff:0:0/96 (IPv4-mapped IPv6)
    if (allZeroPrefix && groups[5] === 0xffff) {
      const a = (groups[6] >>> 8) & 0xff;
      const b = groups[6] & 0xff;
      const c = (groups[7] >>> 8) & 0xff;
      const d = groups[7] & 0xff;
      return isPrivateOrReservedIpv4(`${a}.${b}.${c}.${d}`);
    }
    // 64:ff9b::/96 (NAT64 well-known prefix -> embeds IPv4)
    if (
      groups[0] === 0x0064 &&
      groups[1] === 0xff9b &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0
    ) {
      const a = (groups[6] >>> 8) & 0xff;
      const b = groups[6] & 0xff;
      const c = (groups[7] >>> 8) & 0xff;
      const d = groups[7] & 0xff;
      return isPrivateOrReservedIpv4(`${a}.${b}.${c}.${d}`);
    }
    // 64:ff9b:1::/48 (NAT64 local-use)
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0x0001) {
      return true;
    }
    // 2002::/16 (6to4 tunneling)
    if (groups[0] === 0x2002) return true;
    // 2001::/32 (Teredo tunneling)
    if (groups[0] === 0x2001 && groups[1] === 0x0000) return true;
    // 2001:10::/28 & 2001:20::/28 (ORCHID)
    if (groups[0] === 0x2001 && ((groups[1] & 0xfff0) === 0x0010 || (groups[1] & 0xfff0) === 0x0020)) {
      return true;
    }
    // fc00::/7 (Unique Local Address)
    if ((groups[0] & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (Link-local) and fec0::/10 (Site-local)
    if ((groups[0] & 0xffc0) === 0xfe80 || (groups[0] & 0xffc0) === 0xfec0) return true;
    // ff00::/8 (Multicast)
    if ((groups[0] & 0xff00) === 0xff00) return true;
    // 100::/64 (Discard-only)
    if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return true;
    // 2001:db8::/32 (Documentation)
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true;

    return false;
  }
  return true;
}

const BLOCKED_HOSTNAME_EXACT = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home.arpa",
  ".lan",
];

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  if (!lower) return true;
  if (BLOCKED_HOSTNAME_EXACT.has(lower)) return true;
  return BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export class WebhookValidationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface ValidatedWebhookTarget {
  url: string;
  hostname: string;
  addresses: ResolvedIpAddress[];
}

export async function validateAndResolveWebhookUrl(
  rawUrl: unknown,
  overrideRuntime?: Partial<WebhookRuntime>,
  timeoutMs = WEBHOOK_TIMEOUT_MS
): Promise<ValidatedWebhookTarget> {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new WebhookValidationError(
      "INVALID_WEBHOOK_URL",
      "webhookUrl must be a non-empty URL string."
    );
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > MAX_WEBHOOK_URL_LENGTH) {
    throw new WebhookValidationError(
      "INVALID_WEBHOOK_URL",
      `webhookUrl must be at most ${MAX_WEBHOOK_URL_LENGTH} characters.`
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new WebhookValidationError("INVALID_WEBHOOK_URL", "webhookUrl must be a valid URL.");
  }

  const runtime = { ...getWebhookRuntime(), ...overrideRuntime };
  if (parsed.protocol !== "https:" && !(runtime.allowInsecure && parsed.protocol === "http:")) {
    throw new WebhookValidationError(
      "INVALID_WEBHOOK_URL",
      "webhookUrl must use https://."
    );
  }
  if (parsed.username || parsed.password) {
    throw new WebhookValidationError(
      "INVALID_WEBHOOK_URL",
      "webhookUrl cannot include embedded credentials."
    );
  }
  if (!runtime.allowInsecure && parsed.port && parsed.port !== "443") {
    throw new WebhookValidationError(
      "WEBHOOK_PORT_FORBIDDEN",
      "webhookUrl must use standard HTTPS port 443."
    );
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (!hostname) {
    throw new WebhookValidationError("INVALID_WEBHOOK_URL", "webhookUrl must include a hostname.");
  }

  const literalIpVersion = net.isIP(hostname);
  if (runtime.allowInsecure) {
    const addresses = literalIpVersion
      ? [{ address: hostname, family: literalIpVersion }]
      : await runtime.lookup(hostname).catch(() => []);
    return { url: parsed.toString(), hostname, addresses };
  }

  if (isBlockedHostname(hostname)) {
    throw new WebhookValidationError(
      "WEBHOOK_HOST_FORBIDDEN",
      "webhookUrl cannot target localhost or internal hostnames."
    );
  }

  if (literalIpVersion) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new WebhookValidationError(
        "WEBHOOK_HOST_FORBIDDEN",
        "webhookUrl cannot target private, loopback, or link-local IP addresses."
      );
    }
    return {
      url: parsed.toString(),
      hostname,
      addresses: [{ address: hostname, family: literalIpVersion }],
    };
  }

  let resolved: ResolvedIpAddress[];
  try {
    resolved = await withDeadline(runtime.lookup(hostname), timeoutMs);
  } catch {
    throw new WebhookValidationError(
      "WEBHOOK_HOST_UNRESOLVABLE",
      "Could not resolve webhookUrl hostname."
    );
  }
  if (!resolved || resolved.length === 0) {
    throw new WebhookValidationError(
      "WEBHOOK_HOST_UNRESOLVABLE",
      "Could not resolve webhookUrl hostname."
    );
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new WebhookValidationError(
        "WEBHOOK_HOST_FORBIDDEN",
        "webhookUrl resolves to a private, loopback, or link-local IP address."
      );
    }
  }

  return { url: parsed.toString(), hostname, addresses: resolved };
}

export async function validateWebhookUrl(
  rawUrl: unknown,
  overrideRuntime?: Partial<WebhookRuntime>
): Promise<string> {
  const validated = await validateAndResolveWebhookUrl(rawUrl, overrideRuntime);
  return validated.url;
}

function withDeadline<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  const clamped = Math.max(50, timeoutMs);
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("WEBHOOK_TIMEOUT")), clamped);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Builds a custom `net.LookupFunction` that serves ONLY the already-validated IP addresses,
 * preventing DNS rebinding between validation and TCP socket connect while preserving
 * hostname-based TLS SNI and `Host` header verification.
 */
export function createPinnedLookup(
  pinnedAddresses: readonly ResolvedIpAddress[]
): net.LookupFunction {
  return (_hostname, options, callback) => {
    const first = pinnedAddresses[0];
    if (!first) {
      process.nextTick(() => callback(new Error("NO_PINNED_ADDRESS"), "", 4));
      return;
    }
    if (options && typeof options === "object" && "all" in options && options.all) {
      const addresses = pinnedAddresses.map((entry) => ({
        address: entry.address,
        family: entry.family || (net.isIP(entry.address) || 4),
      }));
      process.nextTick(() => {
        (callback as unknown as (err: NodeJS.ErrnoException | null, addresses: ResolvedIpAddress[]) => void)(
          null,
          addresses
        );
      });
      return;
    }
    const family = first.family || (net.isIP(first.address) || 4);
    process.nextTick(() => callback(null, first.address, family));
  };
}

/**
 * Sends a single non-redirecting HTTP(S) POST bound to `pinnedAddresses`, enforcing one
 * overall timeout deadline and immediately discarding the response body.
 */
export function sendPinnedWebhookRequest(
  reqParams: PinnedWebhookRequest
): Promise<PinnedWebhookResponse> {
  return new Promise<PinnedWebhookResponse>((resolve, reject) => {
    const parsed = new URL(reqParams.url);
    const isHttps = parsed.protocol === "https:";
    const bodyBuf = Buffer.from(reqParams.body, "utf8");
    const transport = isHttps ? https : http;
    const pinnedLookup =
      reqParams.pinnedAddresses.length > 0
        ? createPinnedLookup(reqParams.pinnedAddresses)
        : undefined;

    let settled = false;
    const finish = (err: Error | null, res?: PinnedWebhookResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(res!);
    };

    const request = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname.replace(/^\[|\]$/g, ""),
        port: parsed.port ? Number(parsed.port) : isHttps ? 443 : 80,
        path: `${parsed.pathname}${parsed.search}`,
        method: "POST",
        headers: {
          ...reqParams.headers,
          Host: parsed.host,
          "Content-Length": String(bodyBuf.byteLength),
        },
        ...(pinnedLookup ? { lookup: pinnedLookup } : {}),
        ...(isHttps
          ? {
              servername: net.isIP(parsed.hostname.replace(/^\[|\]$/g, ""))
                ? undefined
                : parsed.hostname.replace(/^\[|\]$/g, ""),
              rejectUnauthorized: true,
            }
          : {}),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        // Immediately discard response stream so keep-alive sockets/buffers never leak
        res.resume();
        res.destroy();
        finish(null, { status });
      }
    );

    const timer = setTimeout(() => {
      request.destroy(new Error("WEBHOOK_TIMEOUT"));
      finish(new Error("WEBHOOK_TIMEOUT"));
    }, Math.max(50, reqParams.timeoutMs));

    request.on("error", (err) => finish(err));
    request.end(bodyBuf);
  });
}

export function sanitizeWebhookSecret(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string") {
    throw new WebhookValidationError("INVALID_WEBHOOK_SECRET", "webhookSecret must be a string.");
  }
  const trimmed = raw.trim();
  if (trimmed.length < 8 || trimmed.length > MAX_WEBHOOK_SECRET_LENGTH) {
    throw new WebhookValidationError(
      "INVALID_WEBHOOK_SECRET",
      `webhookSecret must be between 8 and ${MAX_WEBHOOK_SECRET_LENGTH} characters.`
    );
  }
  return trimmed;
}

export interface WebhookDispatchOutcome {
  authorTokenHash: string;
  url: string;
  delivered: boolean;
  skippedReason?: string;
  statusCode?: number;
}

export interface DispatchAgentWebhooksParams {
  slug: string;
  newPost: SlotRecord;
  allSlots: readonly SlotRecord[];
  listeners: readonly AgentListenerRecord[];
  origin?: string;
  isBlind?: boolean;
  onDeliveryResult: (
    slug: string,
    authorTokenHash: string,
    webhookUrl: string,
    succeeded: boolean
  ) => Promise<void>;
}

/**
 * Dispatches signed webhook notifications for every opted-in agent addressed by `newPost`.
 * Enforces thread & room-wide bot-to-bot loop caps, fan-out priority (reply/mention before `all`),
 * per-listener rate limits, IP-pinned SSRF-safe transport, no-redirect delivery, and
 * URL-bound circuit-breaker failure tracking.
 */
export async function dispatchAgentWebhooks(
  params: DispatchAgentWebhooksParams
): Promise<WebhookDispatchOutcome[]> {
  const { slug, newPost, allSlots, listeners, isBlind, onDeliveryResult } = params;
  const origin = params.origin ?? getSiteUrl();
  const runtime = getWebhookRuntime();

  // Treat any participant with an active webhook/listener record as automated (even if isAgent: false)
  const automatedAuthorHashes = new Set<string>(
    listeners
      .filter((l) => Boolean(l.webhookUrl && !l.webhookDisabledAt) || Boolean(l.lastInboxAt))
      .map((l) => l.authorTokenHash)
  );
  const senderIsAutomated =
    newPost.isAgent || automatedAuthorHashes.has(newPost.authorTokenHash);

  // Bot-to-bot infinite loop guards:
  // 1) Consecutive trailing automated posts in the same thread (parentId chain)
  // 2) Consecutive trailing automated posts at the tail of the room (stops top-level @mention & human-anchor ping-pong)
  if (senderIsAutomated) {
    const slotById = new Map(allSlots.map((slot) => [slot.id, slot]));
    slotById.set(newPost.id, newPost);
    const chainDepth = countTrailingAgentChainDepth(newPost, slotById, automatedAuthorHashes);
    if (chainDepth > MAX_AGENT_WEBHOOK_CHAIN_DEPTH) {
      return [];
    }
    const visiblePosts = sortVisiblePosts(allSlots);
    const roomStreak = countTrailingAutomatedRoomStreak(
      newPost,
      visiblePosts,
      automatedAuthorHashes
    );
    if (roomStreak > MAX_ROOM_AUTOMATED_STREAK) {
      return [];
    }
  }

  const targets = findAddressedWebhookTargets(
    slug,
    newPost,
    allSlots,
    listeners,
    origin,
    isBlind
  ).slice(0, MAX_WEBHOOKS_PER_POST);
  if (targets.length === 0) return [];

  const outcomes = await Promise.all(
    targets.map(async ({ listener, event }): Promise<WebhookDispatchOutcome> => {
      const url = listener.webhookUrl;
      if (!url || listener.webhookDisabledAt) {
        return {
          authorTokenHash: listener.authorTokenHash,
          url: url ?? "",
          delivered: false,
          skippedReason: "disabled",
        };
      }

      const rateKey = `listener:${slug}:${listener.authorTokenHash}`;
      const roomRateKey = `room:${slug}`;
      if (
        !checkWebhookDeliveryRateLimit(rateKey, WEBHOOK_RATE_LIMIT_MAX) ||
        !checkWebhookDeliveryRateLimit(roomRateKey, WEBHOOK_ROOM_RATE_LIMIT_MAX)
      ) {
        return {
          authorTokenHash: listener.authorTokenHash,
          url,
          delivered: false,
          skippedReason: "rate_limited",
        };
      }

      const deadlineAt = Date.now() + WEBHOOK_TIMEOUT_MS;

      // Resolve and validate DNS once right before delivery, then pin the validated IP on the socket.
      let validated: ValidatedWebhookTarget;
      try {
        validated = await validateAndResolveWebhookUrl(
          url,
          runtime,
          Math.max(100, deadlineAt - Date.now())
        );
      } catch {
        await onDeliveryResult(slug, listener.authorTokenHash, url, false).catch(() => {});
        return {
          authorTokenHash: listener.authorTokenHash,
          url,
          delivered: false,
          skippedReason: "ssrf_blocked",
        };
      }

      const hostRateKey = `host:${validated.hostname.toLowerCase()}`;
      if (!checkWebhookDeliveryRateLimit(hostRateKey, WEBHOOK_HOST_RATE_LIMIT_MAX)) {
        return {
          authorTokenHash: listener.authorTokenHash,
          url,
          delivered: false,
          skippedReason: "rate_limited",
        };
      }

      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 0) {
        await onDeliveryResult(slug, listener.authorTokenHash, url, false).catch(() => {});
        return {
          authorTokenHash: listener.authorTokenHash,
          url,
          delivered: false,
          skippedReason: "network_error",
        };
      }

      const timestamp = Math.floor(Date.now() / 1000);
      const deliveryId = randomUUID();
      const rawBody = JSON.stringify(event);
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "User-Agent": "Popflock-Webhook/1.0",
        "X-Popflock-Event": event.event,
        "X-Popflock-Delivery": deliveryId,
        "X-Popflock-Timestamp": String(timestamp),
      };
      if (listener.webhookSecret) {
        headers["X-Popflock-Signature"] = signWebhookPayload(
          listener.webhookSecret,
          timestamp,
          rawBody
        );
      }

      try {
        let status: number;
        if (runtime.sendPinned) {
          const res = await runtime.sendPinned({
            url: validated.url,
            pinnedAddresses: validated.addresses,
            headers,
            body: rawBody,
            timeoutMs: remainingMs,
          });
          status = res.status;
        } else if (runtime.fetch) {
          const res = await runtime.fetch(validated.url, {
            method: "POST",
            headers,
            body: rawBody,
            redirect: "manual",
            signal: AbortSignal.timeout(remainingMs),
          });
          status = res.status;
          await res.body?.cancel().catch(() => {});
        } else {
          const res = await sendPinnedWebhookRequest({
            url: validated.url,
            pinnedAddresses: validated.addresses,
            headers,
            body: rawBody,
            timeoutMs: remainingMs,
          });
          status = res.status;
        }

        const ok = status >= 200 && status < 300;
        await onDeliveryResult(slug, listener.authorTokenHash, url, ok).catch(() => {});
        return {
          authorTokenHash: listener.authorTokenHash,
          url,
          delivered: ok,
          statusCode: status,
          ...(ok ? {} : { skippedReason: `http_${status}` }),
        };
      } catch {
        await onDeliveryResult(slug, listener.authorTokenHash, url, false).catch(() => {});
        return {
          authorTokenHash: listener.authorTokenHash,
          url,
          delivered: false,
          skippedReason: "network_error",
        };
      }
    })
  );

  return outcomes;
}
