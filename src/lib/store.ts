import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  collectInboxEvents,
  DEFAULT_THINKING_TTL_SECONDS,
  InvalidInboxCursorError,
  isListenerActive,
  MAX_THINKING_TTL_SECONDS,
  MIN_THINKING_TTL_SECONDS,
  resolveAgentPresence,
  resolveAgentPresenceDetail,
  sanitizeListenMode,
} from "./agent-inbox";
import {
  dispatchAgentWebhooks,
  MAX_WEBHOOK_FAILURES,
  sanitizeWebhookSecret,
  validateWebhookUrl,
  WebhookValidationError,
  type WebhookDispatchOutcome,
} from "./agent-webhook";
import { isAiConfigured } from "./ai";
import { sanitizeAvatarId } from "./avatars";
import { pickNextColorId } from "./colors";
import {
  generateToken,
  generateWebhookSecret,
  hashPin,
  hashSecret,
  safeHashEqual,
  signMediaToken,
  verifyMediaToken,
  verifyPinHash,
} from "./crypto";
import {
  deleteCacheMediaAttachments,
  deleteCacheMediaFolder,
  sanitizeAttachments,
} from "./media-store";
import {
  DEFAULT_TTL_HOURS,
  FREE_AI_CALLS_PER_FLOCK,
  FREE_MAX_TTL_HOURS,
  isPermanentExpiresAt,
  isProfilePro,
  MIN_TTL_HOURS,
  PERMANENT_EXPIRES_AT,
  PRO_MAX_TTL_HOURS,
} from "./plans";
import {
  encodePollOption,
  isPollOptionContent,
  MIN_POLL_OPTIONS,
  sanitizePollOptions,
} from "./polls";
import { MAX_PUBLIC_AI_RECAPS, packAiRecaps, unpackAiRecaps } from "./recaps";
import { getSiteUrl } from "./site";
import {
  MAX_POST_LENGTH,
  MAX_SLOT_VOTERS,
  type AgentInboxEvent,
  type AgentListenMode,
  type AgentListenerRecord,
  type AgentPresenceState,
  type AgentReplyChannelHint,
  type AgentWebhookConfigView,
  type AuthorColorId,
  type CacheRecord,
  type FlockLinkPreview,
  type MediaRecord,
  type PinnedAiSummary,
  type PublicCacheView,
  type PublicSlotView,
  type PublicVoter,
  type SlotAttachment,
  type SlotRecord,
  type UserCacheSummary,
  type UserPlan,
  type UserProfileRecord,
  type VoteRecord,
} from "./types";
import {
  generateDefaultAuthorName,
  generateFlockSlug,
  isValidSlug,
  normalizeSlug,
  type SlugWordCount,
} from "./words";

export class ApiError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(status: number, code: string, message: string, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface AuthContext {
  authorToken?: string | null;
  hostToken?: string | null;
  pin?: string | null;
  userId?: string | null;
}

export interface CreateCacheInput {
  slug?: string;
  wordCount?: SlugWordCount;
  prompt?: string;
  pollTitle?: string;
  pollOptions?: string[];
  pin?: string;
  ttlHours?: number;
  permanent?: boolean;
  displayName?: string;
  avatarId?: string;
  isAgent?: boolean;
  isBlind?: boolean;
  votingEnabled?: boolean;
  maxVotesPerAuthor?: number;
  ownerUserId?: string | null;
}

export interface CreateCacheResult {
  slug: string;
  hostToken: string;
  authorToken: string;
  view: PublicCacheView;
}

export interface JoinCacheInput {
  displayName?: string;
  avatarId?: string | null;
  isAgent?: boolean;
  webhookUrl?: string | null;
  webhookSecret?: string | null;
  listenMode?: AgentListenMode;
}

export interface JoinCacheResult {
  authorToken: string;
  slotId: string;
  view: PublicCacheView;
  webhook?: AgentWebhookConfigView;
  webhookSecret?: string;
  webhookError?: string;
  _replyChannel?: AgentReplyChannelHint;
  _agentWarning?: string;
}

export interface UpdateSlotInput {
  displayName?: string;
  avatarId?: string | null;
  content?: string;
  isAgent?: boolean;
  append?: boolean;
  postId?: string;
}

export interface UpdateSlotResult {
  authorToken: string;
  slotId: string;
  created: boolean;
  newlyPublishedPostId?: string;
  view: PublicCacheView;
}

export interface CreatePostInput extends JoinCacheInput {
  content: string;
  parentId?: string | null;
  pollOptions?: string[];
  attachments?: SlotAttachment[];
}

export interface CreatePostResult extends UpdateSlotResult {
  postId: string;
  webhook?: AgentWebhookConfigView;
  webhookSecret?: string;
  webhookError?: string;
  _replyChannel?: AgentReplyChannelHint;
  _agentWarning?: string;
}

export interface HostPatchInput {
  prompt?: string;
  isBlind?: boolean;
  isFrozen?: boolean;
  votingEnabled?: boolean;
  maxVotesPerAuthor?: number;
  pin?: string | null;
  ttlHours?: number;
  extendHours?: number;
  permanent?: boolean;
  hideSlotId?: string;
  unhideSlotId?: string;
  pinnedAiSummary?: PinnedAiSummary | null;
}

export type GetCacheViewResult =
  | { status: "not_found" }
  | { status: "pin_required"; slug: string; hasPin: true }
  | { status: "ok"; view: PublicCacheView };

interface RawCacheBundle {
  cache: CacheRecord;
  slots: SlotRecord[];
  votes: VoteRecord[];
  agentListeners: AgentListenerRecord[];
}

type AgentListenerPatch = Partial<
  Pick<
    AgentListenerRecord,
    | "listenMode"
    | "webhookUrl"
    | "webhookSecret"
    | "webhookFailureCount"
    | "webhookDisabledAt"
    | "lastInboxAt"
    | "thinkingUntil"
    | "thinkingPostId"
  >
>;

interface PatchAgentListenerOptions {
  /** Only apply the patch if the existing listener currently has a non-null `lastInboxAt`. */
  onlyIfHasLastInboxAt?: boolean;
}

type SlotPatch = Partial<
  Pick<
    SlotRecord,
    "content" | "originalContent" | "attachments" | "parentId" | "editedAt" |
      "isAgent" | "isHidden" | "createdAt" | "updatedAt"
  >
>;

type SlotVersion = Pick<SlotRecord, "updatedAt" | "originalContent" | "editedAt">;

export interface UserBillingPatch {
  plan?: UserPlan;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: string | null;
}

export interface ClaimCacheResult {
  claimed: boolean;
  alreadyOwned: boolean;
  hostToken?: string;
  view: PublicCacheView;
}

export interface CacheAuthHeader {
  slug: string;
  hostTokenHash: string;
  ownerUserId: string | null;
  pinHash: string | null;
  isFrozen: boolean;
  expiresAt: string;
}

export type StripeWebhookEventDecision = "process" | "duplicate" | "stale";

export const MAX_SLOTS_PER_ROOM = 2_000;
export const MAX_PARTICIPANTS_PER_ROOM = 500;
export const MAX_THREAD_DEPTH = 12;
export const MAX_WEBHOOK_LISTENERS_PER_ROOM = 25;
export const MAX_MEDIA_FILES_PER_ROOM = 200;
export const MAX_MEDIA_BYTES_PER_ROOM = 100 * 1024 * 1024;

export interface ConsumeAiCallResult {
  allowed: boolean;
  aiCallCount: number;
}

export interface ExportedFlockRecord {
  slug: string;
  prompt: string;
  hasPin: boolean;
  isBlind: boolean;
  isFrozen: boolean;
  votingEnabled: boolean;
  maxVotesPerAuthor: number;
  aiCallCount: number;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedPostRecord {
  id: string;
  cacheSlug: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId: string | null;
  content: string;
  originalContent: string | null;
  attachments: SlotAttachment[];
  parentId: string | null;
  isHost: boolean;
  isAgent: boolean;
  isHidden: boolean;
  editedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedVoteRecord {
  cacheSlug: string;
  voterSlotId: string;
  targetSlotId: string;
  createdAt: string;
}

export interface UserDataExport {
  schemaVersion: 1;
  exportedAt: string;
  userId: string;
  profile: UserProfileRecord | null;
  hostedFlocks: ExportedFlockRecord[];
  posts: ExportedPostRecord[];
  votes: ExportedVoteRecord[];
}

export interface DeleteUserDataOptions {
  deleteHostedFlocks?: boolean;
  erasePosts?: boolean;
}

export interface DeleteUserDataResult {
  deletedHostedFlocks: number;
  detachedHostedFlocks: number;
  erasedPosts: number;
  unlinkedPosts: number;
  deletedProfile: boolean;
  deletedAuthUser: boolean;
}

interface CacheBackend {
  mode: "supabase" | "local";
  slugExists(slug: string): Promise<boolean>;
  getCacheAuthHeader(slug: string): Promise<CacheAuthHeader | null>;
  getBundle(slug: string): Promise<RawCacheBundle | null>;
  deleteCache(slug: string): Promise<void>;
  insertCache(cache: CacheRecord, initialSlot: SlotRecord): Promise<void>;
  insertSlot(slot: SlotRecord): Promise<void>;
  insertSlots(slots: SlotRecord[]): Promise<void>;
  updateSlotRow(
    slotId: string,
    patch: SlotPatch,
    expectedVersion?: SlotVersion
  ): Promise<boolean>;
  updateAuthorDisplayName(
    slug: string,
    authorTokenHash: string,
    displayName: string,
    updatedAt: string
  ): Promise<void>;
  updateAuthorAvatar(
    slug: string,
    authorTokenHash: string,
    colorId: AuthorColorId,
    avatarId: string | null,
    updatedAt: string
  ): Promise<void>;
  updateAuthorVerifiedPinHash(
    slug: string,
    authorTokenHash: string,
    verifiedPinHash: string | null
  ): Promise<void>;
  updateCacheRow(
    slug: string,
    patch: Partial<
      Pick<
        CacheRecord,
        | "prompt"
        | "hostTokenHash"
        | "ownerUserId"
        | "pinHash"
        | "isBlind"
        | "isFrozen"
        | "votingEnabled"
        | "maxVotesPerAuthor"
        | "pinnedAiSummary"
        | "aiCallCount"
        | "expiresAt"
        | "updatedAt"
      >
    >
  ): Promise<void>;
  claimCacheOwner(
    slug: string,
    userId: string,
    newHostTokenHash: string,
    updatedAt: string
  ): Promise<boolean>;
  linkAuthorSlotsToUser(
    slug: string,
    authorTokenHash: string,
    userId: string
  ): Promise<void>;
  consumeAiCall(slug: string, limit: number): Promise<ConsumeAiCallResult>;
  refundAiCall(slug: string): Promise<number>;
  addVote(vote: VoteRecord): Promise<void>;
  removeVote(slug: string, voterSlotId: string, targetSlotId: string): Promise<void>;
  replaceVote(
    slug: string,
    voterSlotIds: string[],
    removeTargetIds: string[],
    vote: VoteRecord
  ): Promise<void>;
  recordMediaUpload(record: MediaRecord): Promise<void>;
  getRoomMediaUsage(slug: string): Promise<{ count: number; totalBytes: number }>;
  getMediaRecords(slug: string, ids: string[]): Promise<MediaRecord[] | null>;
  bindMediaToSlot(slug: string, ids: string[], slotId: string): Promise<void>;
  recordStripeWebhookEventIfFresh(
    eventId: string,
    customerId: string | null,
    subscriptionId: string | null,
    eventCreated: number
  ): Promise<StripeWebhookEventDecision>;
  getAgentListener(slug: string, authorTokenHash: string): Promise<AgentListenerRecord | null>;
  patchAgentListener(
    slug: string,
    authorTokenHash: string,
    patch: AgentListenerPatch,
    nowIso: string,
    options?: PatchAgentListenerOptions
  ): Promise<AgentListenerRecord | null>;
  deleteAgentListener(slug: string, authorTokenHash: string): Promise<void>;
  recordWebhookDelivery(
    slug: string,
    authorTokenHash: string,
    webhookUrl: string,
    succeeded: boolean,
    nowIso: string
  ): Promise<{ disabledNow: boolean }>;
  getRoomPollMarker(slug: string): Promise<string | null>;
  listUserCaches(userId: string): Promise<UserCacheSummary[]>;
  getUserProfile(userId: string): Promise<UserProfileRecord | null>;
  getUserProfiles(userIds: string[]): Promise<Map<string, UserProfileRecord>>;
  findUserProfileByStripeCustomerId(customerId: string): Promise<UserProfileRecord | null>;
  findUserProfileByStripeSubscriptionId(subscriptionId: string): Promise<UserProfileRecord | null>;
  upsertUserProfile(
    userId: string,
    patch: { displayName?: string | null; avatarId?: string | null }
  ): Promise<UserProfileRecord | null>;
  updateUserBilling(
    userId: string,
    patch: UserBillingPatch
  ): Promise<UserProfileRecord | null>;
  exportUserData(userId: string): Promise<UserDataExport>;
  deleteUserData(
    userId: string,
    options: Required<DeleteUserDataOptions>
  ): Promise<DeleteUserDataResult>;
}

const MAX_NAME_LEN = 40;
const MAX_PROMPT_LEN = 280;
const MAX_AI_SUMMARY_CONTENT_LEN = 24_000;
const ALLOWED_AI_MODES = new Set(["organize", "summary", "actions", "handoff"]);

function sanitizeName(raw: unknown, fallback: string): string {
  if (raw !== undefined && typeof raw !== "string") {
    throw new ApiError(400, "INVALID_DISPLAY_NAME", "displayName must be a string.");
  }
  const cleaned = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LEN);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizePrompt(raw: unknown): string {
  if (raw !== undefined && typeof raw !== "string") {
    throw new ApiError(400, "INVALID_PROMPT", "prompt must be a string.");
  }
  return (raw ?? "").trim().slice(0, MAX_PROMPT_LEN);
}

function sanitizeContent(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new ApiError(400, "INVALID_CONTENT", "content must be a string.");
  }
  const normalized = raw.replace(/\r\n/g, "\n");
  if (normalized.length > MAX_POST_LENGTH) {
    throw new ApiError(
      400,
      "POST_TOO_LONG",
      `Posts are limited to ${MAX_POST_LENGTH} characters.`
    );
  }
  return normalized;
}

function rejectPollOptionPrefix(content: string): void {
  if (isPollOptionContent(content)) {
    throw new ApiError(
      400,
      "INVALID_CONTENT",
      "Post content cannot start with the reserved poll option marker."
    );
  }
}

function sanitizeSingleAiSummary(raw: unknown): PinnedAiSummary {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ApiError(400, "INVALID_AI_SUMMARY", "pinnedAiSummary must be an object or null.");
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.mode !== "string" || !ALLOWED_AI_MODES.has(obj.mode)) {
    throw new ApiError(400, "INVALID_AI_SUMMARY", "Invalid AI summary mode.");
  }
  if (typeof obj.title !== "string" || !obj.title.trim()) {
    throw new ApiError(400, "INVALID_AI_SUMMARY", "AI summary title must be a non-empty string.");
  }
  if (typeof obj.content !== "string" || !obj.content.trim()) {
    throw new ApiError(400, "INVALID_AI_SUMMARY", "AI summary content must be a non-empty string.");
  }
  if (obj.content.length > MAX_AI_SUMMARY_CONTENT_LEN) {
    throw new ApiError(400, "INVALID_AI_SUMMARY", "AI summary content exceeds maximum size.");
  }
  if (typeof obj.generatedAt !== "string" || !Number.isFinite(Date.parse(obj.generatedAt))) {
    throw new ApiError(400, "INVALID_AI_SUMMARY", "AI summary generatedAt must be a valid ISO timestamp.");
  }
  if (typeof obj.model !== "string" || !obj.model.trim()) {
    throw new ApiError(400, "INVALID_AI_SUMMARY", "AI summary model must be a non-empty string.");
  }
  if (typeof obj.slotCount !== "number" || !Number.isFinite(obj.slotCount) || obj.slotCount < 0) {
    throw new ApiError(400, "INVALID_AI_SUMMARY", "AI summary slotCount must be a non-negative number.");
  }
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 80) : undefined;
  const customPrompt =
    typeof obj.customPrompt === "string" && obj.customPrompt.trim()
      ? obj.customPrompt.trim().slice(0, 300)
      : undefined;
  return {
    ...(id ? { id } : {}),
    mode: obj.mode as PinnedAiSummary["mode"],
    title: obj.title.trim().slice(0, 160),
    content: obj.content,
    generatedAt: obj.generatedAt,
    model: obj.model.trim().slice(0, 80),
    slotCount: Math.floor(obj.slotCount),
    ...(customPrompt ? { customPrompt } : {}),
    ...(typeof obj.isFallback === "boolean" ? { isFallback: obj.isFallback } : {}),
  };
}

function sanitizePinnedAiSummary(raw: unknown): PinnedAiSummary | null {
  if (raw === null) return null;
  const head = sanitizeSingleAiSummary(raw);
  const obj = raw as Record<string, unknown>;
  if (obj.history === undefined) {
    return head;
  }
  if (!Array.isArray(obj.history)) {
    throw new ApiError(400, "INVALID_AI_SUMMARY", "AI summary history must be an array.");
  }
  const older = obj.history
    .slice(0, MAX_PUBLIC_AI_RECAPS - 1)
    .map((entry) => sanitizeSingleAiSummary(entry));
  return packAiRecaps([head, ...older]);
}

function clampTtlHours(hours: number | undefined): number {
  if (typeof hours !== "number" || !Number.isFinite(hours)) return DEFAULT_TTL_HOURS;
  return Math.max(MIN_TTL_HOURS, Math.min(PRO_MAX_TTL_HOURS, Math.round(hours * 4) / 4));
}

function validatePinOrThrow(pin: unknown): string {
  if (typeof pin !== "string") {
    throw new ApiError(400, "INVALID_PIN", "PIN must be a string of 4 to 16 characters.");
  }
  const trimmed = pin.trim();
  if (trimmed.length < 4 || trimmed.length > 16) {
    throw new ApiError(400, "INVALID_PIN", "PIN must be 4 to 16 characters.");
  }
  return trimmed;
}

export function isSupabaseServerConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

// ============================================================================
// Local File Backend (zero-config fallback & isolated test backend)
// ============================================================================

interface LocalStripeEventRecord {
  eventId: string;
  customerId: string | null;
  subscriptionId: string | null;
  eventCreated: number;
  processedAt: string;
}

interface LocalStoreFile {
  caches: Record<string, CacheRecord>;
  slots: Record<string, SlotRecord[]>;
  votes: Record<string, VoteRecord[]>;
  agentListeners?: Record<string, AgentListenerRecord[]>;
  profiles?: Record<string, UserProfileRecord>;
  media?: Record<string, MediaRecord[]>;
  stripeEvents?: Record<string, LocalStripeEventRecord>;
}

let localWriteQueue: Promise<unknown> = Promise.resolve();

function getLocalFilePath(): string {
  if (process.env.GEOCACHE_LOCAL_STORE_PATH?.trim()) {
    return process.env.GEOCACHE_LOCAL_STORE_PATH.trim();
  }
  return path.join(process.cwd(), ".geocache-local.json");
}

async function readLocalStore(): Promise<LocalStoreFile> {
  const filePath = getLocalFilePath();
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalStoreFile>;
    return {
      caches: parsed.caches ?? {},
      slots: parsed.slots ?? {},
      votes: parsed.votes ?? {},
      agentListeners: parsed.agentListeners ?? {},
      profiles: parsed.profiles ?? {},
      media: parsed.media ?? {},
      stripeEvents: parsed.stripeEvents ?? {},
    };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return {
        caches: {},
        slots: {},
        votes: {},
        agentListeners: {},
        profiles: {},
        media: {},
        stripeEvents: {},
      };
    }
    throw err;
  }
}

async function mutateLocalStore<T>(fn: (data: LocalStoreFile) => T): Promise<T> {
  const run = localWriteQueue.then(async () => {
    const data = await readLocalStore();
    const result = fn(data);
    const filePath = getLocalFilePath();
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmpPath, filePath);
    return result;
  });
  localWriteQueue = run.catch(() => {});
  return run;
}

class LocalFileCacheBackend implements CacheBackend {
  readonly mode = "local" as const;

  async slugExists(slug: string): Promise<boolean> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    return Boolean(data.caches[slug]);
  }

  async getCacheAuthHeader(slug: string): Promise<CacheAuthHeader | null> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    const cache = data.caches[slug];
    if (!cache) return null;
    return {
      slug: cache.slug,
      hostTokenHash: cache.hostTokenHash,
      ownerUserId: cache.ownerUserId ?? null,
      pinHash: cache.pinHash,
      isFrozen: cache.isFrozen,
      expiresAt: cache.expiresAt,
    };
  }

  async getBundle(slug: string): Promise<RawCacheBundle | null> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    const cache = data.caches[slug];
    if (!cache) return null;
    return {
      cache,
      slots: (data.slots[slug] ?? []).map((slot) => ({
        ...slot,
        avatarId: sanitizeAvatarId(slot.avatarId),
        originalContent: slot.originalContent ?? null,
        parentId: slot.parentId ?? null,
        editedAt: slot.editedAt ?? null,
      })),
      votes: data.votes[slug] ?? [],
      agentListeners: data.agentListeners?.[slug] ?? [],
    };
  }

  async deleteCache(slug: string): Promise<void> {
    await mutateLocalStore((data) => {
      delete data.caches[slug];
      delete data.slots[slug];
      delete data.votes[slug];
      if (data.agentListeners) {
        delete data.agentListeners[slug];
      }
      if (data.media) {
        delete data.media[slug];
      }
    });
  }

  async insertCache(cache: CacheRecord, initialSlot: SlotRecord): Promise<void> {
    await mutateLocalStore((data) => {
      const existing = data.caches[cache.slug];
      if (existing) {
        throw new ApiError(409, "SLUG_TAKEN", "That two-word flock already exists.");
      }
      data.caches[cache.slug] = cache;
      data.slots[cache.slug] = [initialSlot];
      data.votes[cache.slug] = [];
    });
  }

  async insertSlot(slot: SlotRecord): Promise<void> {
    await this.insertSlots([slot]);
  }

  async insertSlots(slots: SlotRecord[]): Promise<void> {
    if (slots.length === 0) return;
    await mutateLocalStore((data) => {
      for (const slot of slots) {
        const list = data.slots[slot.cacheSlug] ?? [];
        const author = list.find((entry) => entry.authorTokenHash === slot.authorTokenHash);
        list.push(
          author
            ? {
                ...slot,
                displayName: author.displayName,
                avatarId: author.avatarId ?? slot.avatarId ?? null,
              }
            : slot
        );
        data.slots[slot.cacheSlug] = list;
        if (data.caches[slot.cacheSlug]) {
          data.caches[slot.cacheSlug].updatedAt = slot.updatedAt;
        }
      }
    });
  }

  async updateSlotRow(
    slotId: string,
    patch: SlotPatch,
    expectedVersion?: SlotVersion
  ): Promise<boolean> {
    return mutateLocalStore((data) => {
      for (const [slug, list] of Object.entries(data.slots)) {
        const slot = list.find((s) => s.id === slotId);
        if (!slot) continue;
        if (
          expectedVersion &&
          (slot.updatedAt !== expectedVersion.updatedAt ||
            (slot.originalContent ?? null) !== expectedVersion.originalContent ||
            (slot.editedAt ?? null) !== expectedVersion.editedAt)
        ) {
          return false;
        }

        Object.assign(slot, patch);
        if (patch.updatedAt !== undefined && data.caches[slug]) {
          data.caches[slug].updatedAt = patch.updatedAt;
        }
        return true;
      }
      return false;
    });
  }

  async updateAuthorDisplayName(
    slug: string,
    authorTokenHash: string,
    displayName: string,
    updatedAt: string
  ): Promise<void> {
    await mutateLocalStore((data) => {
      for (const slot of data.slots[slug] ?? []) {
        if (slot.authorTokenHash === authorTokenHash) {
          Object.assign(slot, { displayName, updatedAt });
        }
      }
    });
  }

  async updateAuthorAvatar(
    slug: string,
    authorTokenHash: string,
    _colorId: AuthorColorId,
    avatarId: string | null,
    updatedAt: string
  ): Promise<void> {
    await mutateLocalStore((data) => {
      for (const slot of data.slots[slug] ?? []) {
        if (slot.authorTokenHash === authorTokenHash) {
          Object.assign(slot, { avatarId, updatedAt });
        }
      }
    });
  }

  async updateAuthorVerifiedPinHash(
    slug: string,
    authorTokenHash: string,
    verifiedPinHash: string | null
  ): Promise<void> {
    await mutateLocalStore((data) => {
      for (const slot of data.slots[slug] ?? []) {
        if (slot.authorTokenHash === authorTokenHash) {
          slot.verifiedPinHash = verifiedPinHash;
        }
      }
    });
  }

  async updateCacheRow(
    slug: string,
    patch: Partial<
      Pick<
        CacheRecord,
        | "prompt"
        | "hostTokenHash"
        | "ownerUserId"
        | "pinHash"
        | "isBlind"
        | "isFrozen"
        | "votingEnabled"
        | "maxVotesPerAuthor"
        | "pinnedAiSummary"
        | "aiCallCount"
        | "expiresAt"
        | "updatedAt"
      >
    >
  ): Promise<void> {
    await mutateLocalStore((data) => {
      const cache = data.caches[slug];
      if (!cache) return;
      Object.assign(cache, patch);
    });
  }

  async claimCacheOwner(
    slug: string,
    userId: string,
    newHostTokenHash: string,
    updatedAt: string
  ): Promise<boolean> {
    return mutateLocalStore((data) => {
      const cache = data.caches[slug];
      if (!cache) return false;
      if (cache.ownerUserId && cache.ownerUserId !== userId) {
        return false;
      }
      cache.ownerUserId = userId;
      cache.hostTokenHash = newHostTokenHash;
      cache.updatedAt = updatedAt;
      return true;
    });
  }

  async linkAuthorSlotsToUser(
    slug: string,
    authorTokenHash: string,
    userId: string
  ): Promise<void> {
    await mutateLocalStore((data) => {
      const slots = data.slots[slug] ?? [];
      for (const slot of slots) {
        if (!slot.userId && safeHashEqual(slot.authorTokenHash, authorTokenHash)) {
          slot.userId = userId;
        }
      }
    });
  }

  async consumeAiCall(slug: string, limit: number): Promise<ConsumeAiCallResult> {
    return mutateLocalStore((data) => {
      const cache = data.caches[slug];
      if (!cache) return { allowed: false, aiCallCount: 0 };
      const current = cache.aiCallCount ?? 0;
      if (limit > 0 && current >= limit) {
        return { allowed: false, aiCallCount: current };
      }
      const next = current + 1;
      cache.aiCallCount = next;
      return { allowed: true, aiCallCount: next };
    });
  }

  async refundAiCall(slug: string): Promise<number> {
    return mutateLocalStore((data) => {
      const cache = data.caches[slug];
      if (!cache) return 0;
      const next = Math.max(0, (cache.aiCallCount ?? 0) - 1);
      cache.aiCallCount = next;
      return next;
    });
  }

  async addVote(vote: VoteRecord): Promise<void> {
    await mutateLocalStore((data) => {
      const list = data.votes[vote.cacheSlug] ?? [];
      const exists = list.some(
        (v) => v.voterSlotId === vote.voterSlotId && v.targetSlotId === vote.targetSlotId
      );
      if (!exists) {
        list.push(vote);
        data.votes[vote.cacheSlug] = list;
      }
    });
  }

  async removeVote(slug: string, voterSlotId: string, targetSlotId: string): Promise<void> {
    await mutateLocalStore((data) => {
      const list = data.votes[slug] ?? [];
      data.votes[slug] = list.filter(
        (v) => !(v.voterSlotId === voterSlotId && v.targetSlotId === targetSlotId)
      );
    });
  }

  async recordMediaUpload(record: MediaRecord): Promise<void> {
    await mutateLocalStore((data) => {
      const map = data.media ?? (data.media = {});
      const list = map[record.cacheSlug] ?? [];
      list.push(record);
      map[record.cacheSlug] = list;
    });
  }

  async getRoomMediaUsage(slug: string): Promise<{ count: number; totalBytes: number }> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    const list = data.media?.[slug] ?? [];
    let totalBytes = 0;
    for (const item of list) {
      totalBytes += item.sizeBytes;
    }
    return { count: list.length, totalBytes };
  }

  async getMediaRecords(slug: string, ids: string[]): Promise<MediaRecord[] | null> {
    if (ids.length === 0) return [];
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    const idSet = new Set(ids);
    return (data.media?.[slug] ?? []).filter((item) => idSet.has(item.id));
  }

  async bindMediaToSlot(slug: string, ids: string[], slotId: string): Promise<void> {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    await mutateLocalStore((data) => {
      for (const item of data.media?.[slug] ?? []) {
        if (idSet.has(item.id)) {
          item.slotId = slotId;
        }
      }
    });
  }

  async recordStripeWebhookEventIfFresh(
    eventId: string,
    customerId: string | null,
    subscriptionId: string | null,
    eventCreated: number
  ): Promise<StripeWebhookEventDecision> {
    return mutateLocalStore((data) => {
      const events = data.stripeEvents ?? (data.stripeEvents = {});
      if (events[eventId]) {
        return "duplicate";
      }
      for (const existing of Object.values(events)) {
        const sameSub = Boolean(subscriptionId && existing.subscriptionId === subscriptionId);
        const sameCustomer = Boolean(customerId && existing.customerId === customerId);
        if ((sameSub || sameCustomer) && existing.eventCreated > eventCreated) {
          return "stale";
        }
      }
      events[eventId] = {
        eventId,
        customerId,
        subscriptionId,
        eventCreated,
        processedAt: new Date().toISOString(),
      };
      return "process";
    });
  }

  async getAgentListener(
    slug: string,
    authorTokenHash: string
  ): Promise<AgentListenerRecord | null> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    const list = data.agentListeners?.[slug] ?? [];
    const found = list.find((item) => safeHashEqual(item.authorTokenHash, authorTokenHash));
    return found ? { ...found } : null;
  }

  async patchAgentListener(
    slug: string,
    authorTokenHash: string,
    patch: AgentListenerPatch,
    nowIso: string,
    options?: PatchAgentListenerOptions
  ): Promise<AgentListenerRecord | null> {
    return mutateLocalStore((data) => {
      const map = data.agentListeners ?? (data.agentListeners = {});
      const list = map[slug] ?? [];
      const idx = list.findIndex((item) =>
        safeHashEqual(item.authorTokenHash, authorTokenHash)
      );
      const existing = idx >= 0 ? list[idx] : null;
      if (options?.onlyIfHasLastInboxAt && (!existing || !existing.lastInboxAt)) {
        return null;
      }
      const next: AgentListenerRecord = {
        cacheSlug: slug,
        authorTokenHash,
        listenMode: patch.listenMode ?? existing?.listenMode ?? "replies_and_mentions",
        webhookUrl:
          patch.webhookUrl !== undefined ? patch.webhookUrl : (existing?.webhookUrl ?? null),
        webhookSecret:
          patch.webhookSecret !== undefined
            ? patch.webhookSecret
            : (existing?.webhookSecret ?? null),
        webhookFailureCount:
          patch.webhookFailureCount !== undefined
            ? patch.webhookFailureCount
            : (existing?.webhookFailureCount ?? 0),
        webhookDisabledAt:
          patch.webhookDisabledAt !== undefined
            ? patch.webhookDisabledAt
            : (existing?.webhookDisabledAt ?? null),
        lastInboxAt:
          patch.lastInboxAt !== undefined ? patch.lastInboxAt : (existing?.lastInboxAt ?? null),
        thinkingUntil:
          patch.thinkingUntil !== undefined
            ? patch.thinkingUntil
            : (existing?.thinkingUntil ?? null),
        thinkingPostId:
          patch.thinkingPostId !== undefined
            ? patch.thinkingPostId
            : (existing?.thinkingPostId ?? null),
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      if (idx >= 0) {
        list[idx] = next;
      } else {
        list.push(next);
      }
      map[slug] = list;
      return { ...next };
    });
  }

  async deleteAgentListener(slug: string, authorTokenHash: string): Promise<void> {
    await mutateLocalStore((data) => {
      if (!data.agentListeners?.[slug]) return;
      data.agentListeners[slug] = data.agentListeners[slug].filter(
        (item) => !safeHashEqual(item.authorTokenHash, authorTokenHash)
      );
    });
  }

  async recordWebhookDelivery(
    slug: string,
    authorTokenHash: string,
    webhookUrl: string,
    succeeded: boolean,
    nowIso: string
  ): Promise<{ disabledNow: boolean }> {
    return mutateLocalStore((data) => {
      const list = data.agentListeners?.[slug];
      if (!list) return { disabledNow: false };
      const existing = list.find((item) =>
        safeHashEqual(item.authorTokenHash, authorTokenHash)
      );
      if (!existing || !existing.webhookUrl || existing.webhookUrl !== webhookUrl) {
        return { disabledNow: false };
      }

      if (succeeded) {
        // Never re-enable a disabled circuit breaker on a late success; require explicit reconfiguration.
        if (existing.webhookDisabledAt) {
          return { disabledNow: false };
        }
        existing.webhookFailureCount = 0;
        existing.updatedAt = nowIso;
        return { disabledNow: false };
      }

      const nextCount = (existing.webhookFailureCount ?? 0) + 1;
      existing.webhookFailureCount = nextCount;
      existing.updatedAt = nowIso;
      if (nextCount >= MAX_WEBHOOK_FAILURES && !existing.webhookDisabledAt) {
        existing.webhookDisabledAt = nowIso;
        return { disabledNow: true };
      }
      return { disabledNow: false };
    });
  }

  async getRoomPollMarker(slug: string): Promise<string | null> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    return data.caches[slug]?.updatedAt ?? null;
  }

  async replaceVote(
    slug: string,
    voterSlotIds: string[],
    removeTargetIds: string[],
    vote: VoteRecord
  ): Promise<void> {
    const voterSet = new Set(voterSlotIds);
    const removeSet = new Set(removeTargetIds);
    await mutateLocalStore((data) => {
      const list = (data.votes[slug] ?? []).filter(
        (v) => !(voterSet.has(v.voterSlotId) && removeSet.has(v.targetSlotId))
      );
      const exists = list.some(
        (v) => v.voterSlotId === vote.voterSlotId && v.targetSlotId === vote.targetSlotId
      );
      if (!exists) {
        list.push(vote);
      }
      data.votes[slug] = list;
    });
  }

  async listUserCaches(userId: string): Promise<UserCacheSummary[]> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    const results: UserCacheSummary[] = [];

    for (const cache of Object.values(data.caches)) {
      const isHost = Boolean(cache.ownerUserId && cache.ownerUserId === userId);
      const participated = (data.slots[cache.slug] ?? []).some(
        (slot) => slot.userId && slot.userId === userId
      );
      if (!isHost && !participated) continue;
      results.push({
        slug: cache.slug,
        prompt: cache.prompt,
        isHost,
        isFrozen: isEffectivelyFrozen(cache),
        expiresAt: cache.expiresAt,
        updatedAt: cache.updatedAt,
      });
    }

    return results
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, 12);
  }

  async getUserProfile(userId: string): Promise<UserProfileRecord | null> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    return data.profiles?.[userId] ?? null;
  }

  async getUserProfiles(userIds: string[]): Promise<Map<string, UserProfileRecord>> {
    const result = new Map<string, UserProfileRecord>();
    if (userIds.length === 0) return result;
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    for (const id of userIds) {
      const profile = data.profiles?.[id];
      if (profile) result.set(id, profile);
    }
    return result;
  }

  async findUserProfileByStripeCustomerId(customerId: string): Promise<UserProfileRecord | null> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    for (const profile of Object.values(data.profiles ?? {})) {
      if (profile.stripeCustomerId === customerId) return profile;
    }
    return null;
  }

  async findUserProfileByStripeSubscriptionId(
    subscriptionId: string
  ): Promise<UserProfileRecord | null> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    for (const profile of Object.values(data.profiles ?? {})) {
      if (profile.stripeSubscriptionId === subscriptionId) return profile;
    }
    return null;
  }

  async upsertUserProfile(
    userId: string,
    patch: { displayName?: string | null; avatarId?: string | null }
  ): Promise<UserProfileRecord | null> {
    return mutateLocalStore((data) => {
      if (!data.profiles) data.profiles = {};
      const existing = data.profiles[userId];
      const next: UserProfileRecord = {
        id: userId,
        displayName:
          patch.displayName !== undefined
            ? patch.displayName
            : existing?.displayName ?? null,
        avatarId:
          patch.avatarId !== undefined ? patch.avatarId : existing?.avatarId ?? null,
        plan: existing?.plan ?? "free",
        stripeCustomerId: existing?.stripeCustomerId ?? null,
        stripeSubscriptionId: existing?.stripeSubscriptionId ?? null,
        subscriptionStatus: existing?.subscriptionStatus ?? null,
        currentPeriodEnd: existing?.currentPeriodEnd ?? null,
        updatedAt: new Date().toISOString(),
      };
      data.profiles[userId] = next;
      return next;
    });
  }

  async updateUserBilling(
    userId: string,
    patch: UserBillingPatch
  ): Promise<UserProfileRecord | null> {
    return mutateLocalStore((data) => {
      if (!data.profiles) data.profiles = {};
      const existing = data.profiles[userId];
      const next: UserProfileRecord = {
        id: userId,
        displayName: existing?.displayName ?? null,
        avatarId: existing?.avatarId ?? null,
        plan: patch.plan !== undefined ? patch.plan : existing?.plan ?? "free",
        stripeCustomerId:
          patch.stripeCustomerId !== undefined
            ? patch.stripeCustomerId
            : existing?.stripeCustomerId ?? null,
        stripeSubscriptionId:
          patch.stripeSubscriptionId !== undefined
            ? patch.stripeSubscriptionId
            : existing?.stripeSubscriptionId ?? null,
        subscriptionStatus:
          patch.subscriptionStatus !== undefined
            ? patch.subscriptionStatus
            : existing?.subscriptionStatus ?? null,
        currentPeriodEnd:
          patch.currentPeriodEnd !== undefined
            ? patch.currentPeriodEnd
            : existing?.currentPeriodEnd ?? null,
        updatedAt: new Date().toISOString(),
      };
      data.profiles[userId] = next;
      return next;
    });
  }

  async exportUserData(userId: string): Promise<UserDataExport> {
    await localWriteQueue.catch(() => {});
    const data = await readLocalStore();
    const profile = data.profiles?.[userId] ?? null;

    const hostedFlocks: ExportedFlockRecord[] = Object.values(data.caches)
      .filter((cache) => cache.ownerUserId === userId)
      .map((cache) => ({
        slug: cache.slug,
        prompt: cache.prompt,
        hasPin: Boolean(cache.pinHash),
        isBlind: cache.isBlind,
        isFrozen: cache.isFrozen,
        votingEnabled: cache.votingEnabled,
        maxVotesPerAuthor: cache.maxVotesPerAuthor,
        aiCallCount: cache.aiCallCount ?? 0,
        expiresAt: cache.expiresAt,
        createdAt: cache.createdAt,
        updatedAt: cache.updatedAt,
      }))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

    const posts: ExportedPostRecord[] = [];
    const userSlotIds = new Set<string>();
    for (const slots of Object.values(data.slots)) {
      for (const slot of slots) {
        if (slot.userId === userId) {
          userSlotIds.add(slot.id);
          posts.push({
            id: slot.id,
            cacheSlug: slot.cacheSlug,
            displayName: slot.displayName,
            colorId: slot.colorId,
            avatarId: sanitizeAvatarId(slot.avatarId),
            content: slot.content,
            originalContent: slot.originalContent ?? null,
            attachments: sanitizeAttachments(slot.attachments),
            parentId: slot.parentId ?? null,
            isHost: slot.isHost,
            isAgent: slot.isAgent,
            isHidden: slot.isHidden,
            editedAt: slot.editedAt ?? null,
            createdAt: slot.createdAt,
            updatedAt: slot.updatedAt,
          });
        }
      }
    }
    posts.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const votes: ExportedVoteRecord[] = [];
    if (userSlotIds.size > 0) {
      for (const cacheVotes of Object.values(data.votes)) {
        for (const vote of cacheVotes) {
          if (userSlotIds.has(vote.voterSlotId)) {
            votes.push({
              cacheSlug: vote.cacheSlug,
              voterSlotId: vote.voterSlotId,
              targetSlotId: vote.targetSlotId,
              createdAt: vote.createdAt,
            });
          }
        }
      }
    }
    votes.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      userId,
      profile,
      hostedFlocks,
      posts,
      votes,
    };
  }

  async deleteUserData(
    userId: string,
    options: Required<DeleteUserDataOptions>
  ): Promise<DeleteUserDataResult> {
    const nowIso = new Date().toISOString();
    const deletedFlockSlugs: string[] = [];
    const attachmentsBySlug = new Map<string, SlotAttachment[]>();

    const summary = await mutateLocalStore((data) => {
      let deletedHostedFlocks = 0;
      let detachedHostedFlocks = 0;
      let erasedPosts = 0;
      let unlinkedPosts = 0;

      for (const [slug, cache] of Object.entries(data.caches)) {
        if (cache.ownerUserId !== userId) continue;
        if (options.deleteHostedFlocks) {
          delete data.caches[slug];
          delete data.slots[slug];
          delete data.votes[slug];
          if (data.agentListeners) {
            delete data.agentListeners[slug];
          }
          if (data.media) {
            delete data.media[slug];
          }
          deletedFlockSlugs.push(slug);
          deletedHostedFlocks += 1;
        } else {
          cache.ownerUserId = null;
          cache.updatedAt = nowIso;
          detachedHostedFlocks += 1;
        }
      }

      const deletedListenerHashesBySlug = new Map<string, Set<string>>();
      const erasedSlugs = new Set<string>();
      for (const [slug, slots] of Object.entries(data.slots)) {
        for (const slot of slots) {
          if (slot.userId !== userId) continue;
          let hashSet = deletedListenerHashesBySlug.get(slug);
          if (!hashSet) {
            hashSet = new Set<string>();
            deletedListenerHashesBySlug.set(slug, hashSet);
          }
          hashSet.add(slot.authorTokenHash);

          if (options.erasePosts) {
            const existingAttachments = sanitizeAttachments(slot.attachments);
            if (existingAttachments.length > 0) {
              const list = attachmentsBySlug.get(slug) ?? [];
              list.push(...existingAttachments);
              attachmentsBySlug.set(slug, list);
            }
            slot.userId = null;
            slot.displayName = "Deleted user";
            slot.avatarId = null;
            slot.content = "[Removed by user]";
            slot.originalContent = null;
            slot.attachments = undefined;
            slot.editedAt = nowIso;
            slot.updatedAt = nowIso;
            erasedPosts += 1;
            erasedSlugs.add(slug);
          } else {
            slot.userId = null;
            unlinkedPosts += 1;
          }
        }
      }

      // Prevent cross-user media deletion: never delete an object still referenced by another slot.
      for (const [slug, candidates] of attachmentsBySlug.entries()) {
        const remainingIds = new Set<string>();
        for (const slot of data.slots[slug] ?? []) {
          for (const att of sanitizeAttachments(slot.attachments)) {
            remainingIds.add(att.id);
          }
        }
        const safeToDelete = candidates.filter((att) => !remainingIds.has(att.id));
        if (safeToDelete.length === 0) {
          attachmentsBySlug.delete(slug);
        } else {
          attachmentsBySlug.set(slug, safeToDelete);
          if (data.media?.[slug]) {
            const safeIds = new Set(safeToDelete.map((att) => att.id));
            data.media[slug] = data.media[slug].filter((m) => !safeIds.has(m.id));
          }
        }
      }

      // Clear cached AI summaries on rooms where posts were erased so removed text does not persist.
      for (const slug of erasedSlugs) {
        if (data.caches[slug]) {
          data.caches[slug].pinnedAiSummary = null;
          data.caches[slug].updatedAt = nowIso;
        }
      }

      if (data.agentListeners && deletedListenerHashesBySlug.size > 0) {
        for (const [slug, hashes] of deletedListenerHashesBySlug.entries()) {
          const list = data.agentListeners[slug];
          if (!list) continue;
          data.agentListeners[slug] = list.filter(
            (listener) => !Array.from(hashes).some((h) => safeHashEqual(listener.authorTokenHash, h))
          );
        }
      }

      let deletedProfile = false;
      if (data.profiles && userId in data.profiles) {
        delete data.profiles[userId];
        deletedProfile = true;
      }

      return {
        deletedHostedFlocks,
        detachedHostedFlocks,
        erasedPosts,
        unlinkedPosts,
        deletedProfile,
        deletedAuthUser: false,
      };
    });

    await Promise.all([
      ...deletedFlockSlugs.map((slug) => deleteCacheMediaFolder(slug)),
      ...Array.from(attachmentsBySlug.entries()).map(([slug, atts]) =>
        deleteCacheMediaAttachments(slug, atts)
      ),
    ]);

    return summary;
  }
}

// ============================================================================
// Supabase Postgres Backend
// ============================================================================

interface DbCacheRow {
  slug: string;
  prompt: string;
  host_token_hash: string;
  owner_user_id?: string | null;
  pin_hash: string | null;
  is_blind: boolean;
  is_frozen: boolean;
  voting_enabled: boolean;
  max_votes_per_author: number;
  pinned_ai_summary: PinnedAiSummary | null;
  ai_call_count?: number;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

interface DbSlotRow {
  id: string;
  cache_slug: string;
  author_token_hash: string;
  user_id?: string | null;
  verified_pin_hash?: string | null;
  display_name: string;
  color_id: string;
  content: string;
  original_content: string | null;
  attachments?: SlotAttachment[] | null;
  parent_id: string | null;
  edited_at: string | null;
  is_host: boolean;
  is_agent: boolean;
  is_hidden: boolean;
  created_at: string;
  updated_at: string;
}

interface DbProfileRow {
  id: string;
  display_name: string | null;
  avatar_id: string | null;
  plan?: UserPlan | null;
  stripe_customer_id?: string | null;
  stripe_subscription_id?: string | null;
  subscription_status?: string | null;
  current_period_end?: string | null;
  updated_at: string;
}

function mapDbProfile(row: DbProfileRow): UserProfileRecord {
  return {
    id: row.id,
    displayName: row.display_name,
    avatarId: sanitizeAvatarId(row.avatar_id),
    plan: row.plan === "pro" ? "pro" : "free",
    stripeCustomerId: row.stripe_customer_id ?? null,
    stripeSubscriptionId: row.stripe_subscription_id ?? null,
    subscriptionStatus: row.subscription_status ?? null,
    currentPeriodEnd: row.current_period_end ?? null,
    updatedAt: row.updated_at,
  };
}

function isMissingSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (
    err.code === "42703" ||
    err.code === "42P01" ||
    err.code === "PGRST204" ||
    err.code === "PGRST205"
  ) {
    return true;
  }
  const msg = err.message ?? "";
  return (
    msg.includes("does not exist") ||
    msg.includes("Could not find the") ||
    msg.includes("schema cache")
  );
}

function encodeDbColorAvatar(colorId: AuthorColorId, avatarId?: string | null): string {
  const cleanAvatar = sanitizeAvatarId(avatarId);
  return cleanAvatar ? `${colorId}|${cleanAvatar}` : colorId;
}

function decodeDbColorAvatar(raw: string): { colorId: AuthorColorId; avatarId: string | null } {
  const sep = raw.indexOf("|");
  if (sep === -1) {
    return { colorId: raw as AuthorColorId, avatarId: null };
  }
  const rawColor = raw.slice(0, sep);
  const rawAvatar = raw.slice(sep + 1);
  return {
    colorId: (rawColor || "terracotta") as AuthorColorId,
    avatarId: sanitizeAvatarId(rawAvatar),
  };
}

interface DbVoteRow {
  cache_slug: string;
  voter_slot_id: string;
  target_slot_id: string;
  created_at: string;
}

interface DbAgentListenerRow {
  cache_slug: string;
  author_token_hash: string;
  listen_mode: string;
  webhook_url: string | null;
  webhook_secret: string | null;
  webhook_failure_count: number;
  webhook_disabled_at: string | null;
  last_inbox_at: string | null;
  thinking_until: string | null;
  thinking_post_id: string | null;
  created_at: string;
  updated_at: string;
}

function mapDbAgentListener(row: DbAgentListenerRow): AgentListenerRecord {
  return {
    cacheSlug: row.cache_slug,
    authorTokenHash: row.author_token_hash,
    listenMode: row.listen_mode === "all" ? "all" : "replies_and_mentions",
    webhookUrl: row.webhook_url ?? null,
    webhookSecret: row.webhook_secret ?? null,
    webhookFailureCount:
      typeof row.webhook_failure_count === "number" ? row.webhook_failure_count : 0,
    webhookDisabledAt: row.webhook_disabled_at ?? null,
    lastInboxAt: row.last_inbox_at ?? null,
    thinkingUntil: row.thinking_until ?? null,
    thinkingPostId: row.thinking_post_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDbCache(row: DbCacheRow): CacheRecord {
  return {
    slug: row.slug,
    prompt: row.prompt,
    hostTokenHash: row.host_token_hash,
    ownerUserId: row.owner_user_id ?? null,
    pinHash: row.pin_hash,
    isBlind: row.is_blind,
    isFrozen: row.is_frozen,
    votingEnabled: row.voting_enabled,
    maxVotesPerAuthor: row.max_votes_per_author,
    pinnedAiSummary: row.pinned_ai_summary,
    aiCallCount: typeof row.ai_call_count === "number" ? row.ai_call_count : 0,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDbSlot(row: DbSlotRow): SlotRecord {
  const { colorId, avatarId } = decodeDbColorAvatar(row.color_id);
  const attachments = sanitizeAttachments(row.attachments);
  return {
    id: row.id,
    cacheSlug: row.cache_slug,
    authorTokenHash: row.author_token_hash,
    userId: row.user_id ?? null,
    ...(row.verified_pin_hash !== undefined ? { verifiedPinHash: row.verified_pin_hash } : {}),
    displayName: row.display_name,
    colorId,
    avatarId,
    content: row.content,
    originalContent: row.original_content ?? null,
    ...(attachments.length > 0 ? { attachments } : {}),
    parentId: row.parent_id ?? null,
    editedAt: row.edited_at ?? null,
    isHost: row.is_host,
    isAgent: row.is_agent,
    isHidden: row.is_hidden,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toDbSlot(
  slot: SlotRecord,
  includeUserId = true,
  includeAttachments = true,
  includeVerifiedPinHash = true
): DbSlotRow {
  const row: DbSlotRow = {
    id: slot.id,
    cache_slug: slot.cacheSlug,
    author_token_hash: slot.authorTokenHash,
    display_name: slot.displayName,
    color_id: encodeDbColorAvatar(slot.colorId, slot.avatarId),
    content: slot.content,
    original_content: slot.originalContent,
    parent_id: slot.parentId,
    edited_at: slot.editedAt,
    is_host: slot.isHost,
    is_agent: slot.isAgent,
    is_hidden: slot.isHidden,
    created_at: slot.createdAt,
    updated_at: slot.updatedAt,
  };
  if (includeUserId && slot.userId) {
    row.user_id = slot.userId;
  }
  if (includeAttachments && slot.attachments && slot.attachments.length > 0) {
    row.attachments = slot.attachments;
  }
  if (includeVerifiedPinHash && slot.verifiedPinHash) {
    row.verified_pin_hash = slot.verifiedPinHash;
  }
  return row;
}

function mapDbVote(row: DbVoteRow): VoteRecord {
  return {
    cacheSlug: row.cache_slug,
    voterSlotId: row.voter_slot_id,
    targetSlotId: row.target_slot_id,
    createdAt: row.created_at,
  };
}

let cachedSupabaseClient: SupabaseClient | null = null;

function getSupabaseServerClient(): SupabaseClient {
  if (cachedSupabaseClient) return cachedSupabaseClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  cachedSupabaseClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedSupabaseClient;
}

const CACHE_COLUMNS =
  "slug, prompt, host_token_hash, owner_user_id, pin_hash, is_blind, is_frozen, voting_enabled, max_votes_per_author, pinned_ai_summary, ai_call_count, expires_at, created_at, updated_at";
const CACHE_COLUMNS_NO_AI =
  "slug, prompt, host_token_hash, owner_user_id, pin_hash, is_blind, is_frozen, voting_enabled, max_votes_per_author, pinned_ai_summary, expires_at, created_at, updated_at";
const CACHE_COLUMNS_LEGACY =
  "slug, prompt, host_token_hash, pin_hash, is_blind, is_frozen, voting_enabled, max_votes_per_author, pinned_ai_summary, expires_at, created_at, updated_at";
const PROFILE_COLUMNS =
  "id, display_name, avatar_id, plan, stripe_customer_id, stripe_subscription_id, subscription_status, current_period_end, updated_at";
const PROFILE_COLUMNS_LEGACY = "id, display_name, avatar_id, updated_at";
const SLOT_COLUMNS =
  "id, cache_slug, author_token_hash, user_id, verified_pin_hash, display_name, color_id, content, original_content, attachments, parent_id, edited_at, is_host, is_agent, is_hidden, created_at, updated_at";
const SLOT_COLUMNS_NO_PIN_HASH =
  "id, cache_slug, author_token_hash, user_id, display_name, color_id, content, original_content, attachments, parent_id, edited_at, is_host, is_agent, is_hidden, created_at, updated_at";
const SLOT_COLUMNS_NO_ATTACHMENTS =
  "id, cache_slug, author_token_hash, user_id, display_name, color_id, content, original_content, parent_id, edited_at, is_host, is_agent, is_hidden, created_at, updated_at";
const SLOT_COLUMNS_LEGACY =
  "id, cache_slug, author_token_hash, display_name, color_id, content, original_content, parent_id, edited_at, is_host, is_agent, is_hidden, created_at, updated_at";
const VOTE_COLUMNS = "cache_slug, voter_slot_id, target_slot_id, created_at";
const AGENT_LISTENER_COLUMNS =
  "cache_slug, author_token_hash, listen_mode, webhook_url, webhook_secret, webhook_failure_count, webhook_disabled_at, last_inbox_at, thinking_until, thinking_post_id, created_at, updated_at";

class SupabaseCacheBackend implements CacheBackend {
  readonly mode = "supabase" as const;

  private get db(): SupabaseClient {
    return getSupabaseServerClient();
  }

  async slugExists(slug: string): Promise<boolean> {
    const { data, error } = await this.db
      .from("geocache_caches")
      .select("slug")
      .eq("slug", slug)
      .maybeSingle();
    if (error) {
      throw new ApiError(500, "DB_ERROR", `Supabase error: ${error.message}`);
    }
    return data !== null;
  }

  async getCacheAuthHeader(slug: string): Promise<CacheAuthHeader | null> {
    let { data, error } = await this.db
      .from("geocache_caches")
      .select("slug, host_token_hash, owner_user_id, pin_hash, is_frozen, expires_at")
      .eq("slug", slug)
      .maybeSingle();

    if (error && isMissingSchemaError(error)) {
      const retry = await this.db
        .from("geocache_caches")
        .select("slug, host_token_hash, pin_hash, is_frozen, expires_at")
        .eq("slug", slug)
        .maybeSingle();
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) {
      throw new ApiError(500, "DB_ERROR", `Supabase error: ${error.message}`);
    }
    if (!data) return null;
    const row = data as unknown as {
      slug: string;
      host_token_hash: string;
      owner_user_id?: string | null;
      pin_hash: string | null;
      is_frozen: boolean;
      expires_at: string;
    };
    return {
      slug: row.slug,
      hostTokenHash: row.host_token_hash,
      ownerUserId: row.owner_user_id ?? null,
      pinHash: row.pin_hash,
      isFrozen: row.is_frozen,
      expiresAt: row.expires_at,
    };
  }

  async getBundle(slug: string): Promise<RawCacheBundle | null> {
    let { data: cacheRow, error: cacheErr } = await this.db
      .from("geocache_caches")
      .select(CACHE_COLUMNS)
      .eq("slug", slug)
      .maybeSingle();

    if (cacheErr && isMissingSchemaError(cacheErr)) {
      const retryNoAi = await this.db
        .from("geocache_caches")
        .select(CACHE_COLUMNS_NO_AI)
        .eq("slug", slug)
        .maybeSingle();
      cacheRow = retryNoAi.data as typeof cacheRow;
      cacheErr = retryNoAi.error;
    }

    if (cacheErr && isMissingSchemaError(cacheErr)) {
      const retry = await this.db
        .from("geocache_caches")
        .select(CACHE_COLUMNS_LEGACY)
        .eq("slug", slug)
        .maybeSingle();
      cacheRow = retry.data as typeof cacheRow;
      cacheErr = retry.error;
    }

    if (cacheErr) {
      throw new ApiError(500, "DB_ERROR", `Supabase error: ${cacheErr.message}`);
    }
    if (!cacheRow) return null;

    const fetchAllSlots = async (): Promise<DbSlotRow[]> => {
      const pageSize = 1000;
      const rows: DbSlotRow[] = [];
      let columns = SLOT_COLUMNS;
      for (let from = 0; ; from += pageSize) {
        let { data, error } = await this.db
          .from("geocache_slots")
          .select(columns)
          .eq("cache_slug", slug)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + pageSize - 1);
        if (error && columns === SLOT_COLUMNS && isMissingSchemaError(error)) {
          columns = SLOT_COLUMNS_NO_PIN_HASH;
          const retry0 = await this.db
            .from("geocache_slots")
            .select(columns)
            .eq("cache_slug", slug)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, from + pageSize - 1);
          data = retry0.data;
          error = retry0.error;
        }
        if (error && columns === SLOT_COLUMNS_NO_PIN_HASH && isMissingSchemaError(error)) {
          columns = SLOT_COLUMNS_NO_ATTACHMENTS;
          const retry1 = await this.db
            .from("geocache_slots")
            .select(columns)
            .eq("cache_slug", slug)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, from + pageSize - 1);
          data = retry1.data;
          error = retry1.error;
          if (error && isMissingSchemaError(error)) {
            columns = SLOT_COLUMNS_LEGACY;
            const retry2 = await this.db
              .from("geocache_slots")
              .select(columns)
              .eq("cache_slug", slug)
              .order("created_at", { ascending: true })
              .order("id", { ascending: true })
              .range(from, from + pageSize - 1);
            data = retry2.data;
            error = retry2.error;
          }
        }
        if (error) {
          throw new ApiError(500, "DB_ERROR", `Supabase slot error: ${error.message}`);
        }
        const batch = (data ?? []) as unknown as DbSlotRow[];
        rows.push(...batch);
        if (batch.length < pageSize) break;
      }
      return rows;
    };

    const fetchAllVotes = async (): Promise<DbVoteRow[]> => {
      const pageSize = 1000;
      const rows: DbVoteRow[] = [];
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await this.db
          .from("geocache_votes")
          .select(VOTE_COLUMNS)
          .eq("cache_slug", slug)
          .order("created_at", { ascending: true })
          .order("voter_slot_id", { ascending: true })
          .order("target_slot_id", { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) {
          throw new ApiError(500, "DB_ERROR", `Supabase vote error: ${error.message}`);
        }
        const batch = (data ?? []) as unknown as DbVoteRow[];
        rows.push(...batch);
        if (batch.length < pageSize) break;
      }
      return rows;
    };

    const fetchAllAgentListeners = async (): Promise<DbAgentListenerRow[]> => {
      const pageSize = 1000;
      const rows: DbAgentListenerRow[] = [];
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await this.db
          .from("geocache_agent_listeners")
          .select(AGENT_LISTENER_COLUMNS)
          .eq("cache_slug", slug)
          .order("created_at", { ascending: true })
          .order("author_token_hash", { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) {
          if (isMissingSchemaError(error)) {
            return [];
          }
          throw new ApiError(500, "DB_ERROR", `Supabase listener error: ${error.message}`);
        }
        const batch = (data ?? []) as unknown as DbAgentListenerRow[];
        rows.push(...batch);
        if (batch.length < pageSize) break;
      }
      return rows;
    };

    const [slotRows, voteRows, listenerRows] = await Promise.all([
      fetchAllSlots(),
      fetchAllVotes(),
      fetchAllAgentListeners(),
    ]);

    return {
      cache: mapDbCache(cacheRow as unknown as DbCacheRow),
      slots: slotRows.map(mapDbSlot),
      votes: voteRows.map(mapDbVote),
      agentListeners: listenerRows.map(mapDbAgentListener),
    };
  }

  async deleteCache(slug: string): Promise<void> {
    const { error } = await this.db
      .from("geocache_caches")
      .delete()
      .eq("slug", slug);
    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to delete flock: ${error.message}`);
    }
  }

  async insertCache(cache: CacheRecord, initialSlot: SlotRecord): Promise<void> {
    const baseCacheRow: Record<string, unknown> = {
      slug: cache.slug,
      prompt: cache.prompt,
      host_token_hash: cache.hostTokenHash,
      pin_hash: cache.pinHash,
      is_blind: cache.isBlind,
      is_frozen: cache.isFrozen,
      voting_enabled: cache.votingEnabled,
      max_votes_per_author: cache.maxVotesPerAuthor,
      pinned_ai_summary: cache.pinnedAiSummary,
      expires_at: cache.expiresAt,
      created_at: cache.createdAt,
      updated_at: cache.updatedAt,
    };
    const cacheRowWithOwner = cache.ownerUserId
      ? { ...baseCacheRow, owner_user_id: cache.ownerUserId }
      : baseCacheRow;

    let { error: cacheErr } = await this.db
      .from("geocache_caches")
      .insert(cacheRowWithOwner);

    // Gracefully fall back if the live Supabase DB hasn't run the owner_user_id migration yet.
    if (cacheErr && cache.ownerUserId && isMissingSchemaError(cacheErr)) {
      const retry = await this.db.from("geocache_caches").insert(baseCacheRow);
      cacheErr = retry.error;
    }

    if (cacheErr) {
      if (cacheErr.code === "23505") {
        throw new ApiError(409, "SLUG_TAKEN", "That flock address already exists.");
      }
      if (
        cacheErr.code === "23514" &&
        cacheErr.message.includes("geocache_caches_slug_check")
      ) {
        throw new ApiError(
          500,
          "SCHEMA_MIGRATION_REQUIRED",
          "Run the latest supabase/schema.sql migration to allow 12-word flock slugs on geocache_caches."
        );
      }
      throw new ApiError(500, "DB_ERROR", `Failed to create cache: ${cacheErr.message}`);
    }

    let { error: slotErr } = await this.db
      .from("geocache_slots")
      .insert(toDbSlot(initialSlot, true, true, true));

    if (slotErr && isMissingSchemaError(slotErr)) {
      const retryNoPin = await this.db
        .from("geocache_slots")
        .insert(toDbSlot(initialSlot, true, true, false));
      slotErr = retryNoPin.error;
    }

    if (slotErr && initialSlot.userId && isMissingSchemaError(slotErr)) {
      const retry = await this.db
        .from("geocache_slots")
        .insert(toDbSlot(initialSlot, false, true, false));
      slotErr = retry.error;
    }

    if (slotErr) {
      await this.db.from("geocache_caches").delete().eq("slug", cache.slug);
      throw new ApiError(500, "DB_ERROR", `Failed to create host slot: ${slotErr.message}`);
    }
  }

  async insertSlot(slot: SlotRecord): Promise<void> {
    await this.insertSlots([slot]);
  }

  async insertSlots(slots: SlotRecord[]): Promise<void> {
    if (slots.length === 0) return;
    const hasAnyAttachments = slots.some((s) => (s.attachments?.length ?? 0) > 0);
    const rowsWithUser = slots.map((slot) => toDbSlot(slot, true, true, true));
    let { error } = await this.db.from("geocache_slots").insert(rowsWithUser);

    if (error && isMissingSchemaError(error)) {
      if (hasAnyAttachments && error.message.includes("attachments")) {
        throw new ApiError(
          500,
          "SCHEMA_MIGRATION_REQUIRED",
          "Run the latest supabase/schema.sql migration to add the attachments column on geocache_slots."
        );
      }
      const retryNoPin = await this.db
        .from("geocache_slots")
        .insert(slots.map((slot) => toDbSlot(slot, true, hasAnyAttachments, false)));
      error = retryNoPin.error;

      if (error && isMissingSchemaError(error) && slots.some((s) => s.userId)) {
        const retry = await this.db
          .from("geocache_slots")
          .insert(slots.map((slot) => toDbSlot(slot, false, hasAnyAttachments, false)));
        error = retry.error;
      }
    }

    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to insert slot(s): ${error.message}`);
    }

    const latest = slots[slots.length - 1];
    const { error: cacheErr } = await this.db
      .from("geocache_caches")
      .update({ updated_at: latest.updatedAt })
      .eq("slug", latest.cacheSlug);
    if (cacheErr) {
      throw new ApiError(500, "DB_ERROR", `Failed to touch flock timestamp: ${cacheErr.message}`);
    }
  }

  async updateSlotRow(
    slotId: string,
    patch: SlotPatch,
    expectedVersion?: SlotVersion
  ): Promise<boolean> {
    const dbPatch: Record<string, unknown> = {};
    if (patch.content !== undefined) dbPatch.content = patch.content;
    if (patch.originalContent !== undefined) dbPatch.original_content = patch.originalContent;
    if (patch.attachments !== undefined) {
      dbPatch.attachments = patch.attachments.length > 0 ? patch.attachments : null;
    }
    if (patch.parentId !== undefined) dbPatch.parent_id = patch.parentId;
    if (patch.editedAt !== undefined) dbPatch.edited_at = patch.editedAt;
    if (patch.isAgent !== undefined) dbPatch.is_agent = patch.isAgent;
    if (patch.isHidden !== undefined) dbPatch.is_hidden = patch.isHidden;
    if (patch.createdAt !== undefined) dbPatch.created_at = patch.createdAt;
    if (patch.updatedAt !== undefined) dbPatch.updated_at = patch.updatedAt;

    let query = this.db
      .from("geocache_slots")
      .update(dbPatch)
      .eq("id", slotId);
    if (expectedVersion) {
      query = query.eq("updated_at", expectedVersion.updatedAt);
      query =
        expectedVersion.originalContent === null
          ? query.is("original_content", null)
          : query.eq("original_content", expectedVersion.originalContent);
      query = expectedVersion.editedAt === null
        ? query.is("edited_at", null)
        : query.eq("edited_at", expectedVersion.editedAt);
    }
    const { data, error } = await query.select("id, cache_slug").maybeSingle();

    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to update slot: ${error.message}`);
    }
    if (data && patch.updatedAt !== undefined && typeof data.cache_slug === "string") {
      await this.db
        .from("geocache_caches")
        .update({ updated_at: patch.updatedAt })
        .eq("slug", data.cache_slug);
    }
    return data !== null;
  }

  async updateAuthorDisplayName(
    slug: string,
    authorTokenHash: string,
    displayName: string,
    updatedAt: string
  ): Promise<void> {
    const { error } = await this.db
      .from("geocache_slots")
      .update({ display_name: displayName, updated_at: updatedAt })
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash);

    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to rename author: ${error.message}`);
    }
  }

  async updateAuthorAvatar(
    slug: string,
    authorTokenHash: string,
    colorId: AuthorColorId,
    avatarId: string | null,
    updatedAt: string
  ): Promise<void> {
    const { error } = await this.db
      .from("geocache_slots")
      .update({
        color_id: encodeDbColorAvatar(colorId, avatarId),
        updated_at: updatedAt,
      })
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash);

    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to update avatar: ${error.message}`);
    }
  }

  async updateAuthorVerifiedPinHash(
    slug: string,
    authorTokenHash: string,
    verifiedPinHash: string | null
  ): Promise<void> {
    const { error } = await this.db
      .from("geocache_slots")
      .update({ verified_pin_hash: verifiedPinHash })
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash);

    if (error && !isMissingSchemaError(error)) {
      throw new ApiError(500, "DB_ERROR", `Failed to update verified PIN state: ${error.message}`);
    }
  }

  async updateCacheRow(
    slug: string,
    patch: Partial<
      Pick<
        CacheRecord,
        | "prompt"
        | "hostTokenHash"
        | "ownerUserId"
        | "pinHash"
        | "isBlind"
        | "isFrozen"
        | "votingEnabled"
        | "maxVotesPerAuthor"
        | "pinnedAiSummary"
        | "aiCallCount"
        | "expiresAt"
        | "updatedAt"
      >
    >
  ): Promise<void> {
    const dbPatch: Record<string, unknown> = {};
    if (patch.prompt !== undefined) dbPatch.prompt = patch.prompt;
    if (patch.hostTokenHash !== undefined) dbPatch.host_token_hash = patch.hostTokenHash;
    if (patch.ownerUserId !== undefined) dbPatch.owner_user_id = patch.ownerUserId;
    if (patch.pinHash !== undefined) dbPatch.pin_hash = patch.pinHash;
    if (patch.isBlind !== undefined) dbPatch.is_blind = patch.isBlind;
    if (patch.isFrozen !== undefined) dbPatch.is_frozen = patch.isFrozen;
    if (patch.votingEnabled !== undefined) dbPatch.voting_enabled = patch.votingEnabled;
    if (patch.maxVotesPerAuthor !== undefined) {
      dbPatch.max_votes_per_author = patch.maxVotesPerAuthor;
    }
    if (patch.pinnedAiSummary !== undefined) {
      dbPatch.pinned_ai_summary = patch.pinnedAiSummary;
    }
    if (patch.aiCallCount !== undefined) dbPatch.ai_call_count = patch.aiCallCount;
    if (patch.expiresAt !== undefined) dbPatch.expires_at = patch.expiresAt;
    if (patch.updatedAt !== undefined) dbPatch.updated_at = patch.updatedAt;

    const { error } = await this.db
      .from("geocache_caches")
      .update(dbPatch)
      .eq("slug", slug);

    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to update cache: ${error.message}`);
    }
  }

  async claimCacheOwner(
    slug: string,
    userId: string,
    newHostTokenHash: string,
    updatedAt: string
  ): Promise<boolean> {
    const { data, error } = await this.db
      .from("geocache_caches")
      .update({
        owner_user_id: userId,
        host_token_hash: newHostTokenHash,
        updated_at: updatedAt,
      })
      .eq("slug", slug)
      .is("owner_user_id", null)
      .select("slug")
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) {
        throw new ApiError(
          503,
          "SCHEMA_MIGRATION_REQUIRED",
          "Account host claiming requires running supabase/schema.sql first."
        );
      }
      throw new ApiError(500, "DB_ERROR", `Failed to claim flock host: ${error.message}`);
    }
    return data !== null;
  }

  async linkAuthorSlotsToUser(
    slug: string,
    authorTokenHash: string,
    userId: string
  ): Promise<void> {
    const { error } = await this.db
      .from("geocache_slots")
      .update({ user_id: userId })
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash)
      .is("user_id", null);

    if (error && !isMissingSchemaError(error)) {
      throw new ApiError(500, "DB_ERROR", `Failed to link slots to account: ${error.message}`);
    }
  }

  async consumeAiCall(slug: string, limit: number): Promise<ConsumeAiCallResult> {
    const { data, error } = await this.db.rpc("geocache_consume_ai_call", {
      p_cache_slug: slug,
      p_limit: limit,
    });

    if (!error && data) {
      const row = (Array.isArray(data) ? data[0] : data) as
        | { allowed?: boolean; ai_call_count?: number }
        | undefined;
      if (row && typeof row.allowed === "boolean") {
        return {
          allowed: row.allowed,
          aiCallCount: typeof row.ai_call_count === "number" ? row.ai_call_count : 0,
        };
      }
    }

    // Fallback if RPC isn't migrated yet: optimistic read-then-update on ai_call_count
    if (error && !isMissingSchemaError(error)) {
      throw new ApiError(500, "DB_ERROR", `Failed to consume AI call: ${error.message}`);
    }

    const { data: currentRow, error: readErr } = await this.db
      .from("geocache_caches")
      .select("ai_call_count")
      .eq("slug", slug)
      .maybeSingle();

    if (readErr) {
      if (isMissingSchemaError(readErr)) {
        throw new ApiError(
          503,
          "SCHEMA_MIGRATION_REQUIRED",
          "AI quota tracking requires running the latest supabase/schema.sql migration."
        );
      }
      throw new ApiError(500, "DB_ERROR", `Failed to read AI call count: ${readErr.message}`);
    }

    const current =
      typeof (currentRow as { ai_call_count?: number } | null)?.ai_call_count === "number"
        ? (currentRow as { ai_call_count: number }).ai_call_count
        : 0;
    if (limit > 0 && current >= limit) {
      return { allowed: false, aiCallCount: current };
    }
    const next = current + 1;
    const { error: updateErr } = await this.db
      .from("geocache_caches")
      .update({ ai_call_count: next })
      .eq("slug", slug);

    if (updateErr && !isMissingSchemaError(updateErr)) {
      throw new ApiError(500, "DB_ERROR", `Failed to update AI call count: ${updateErr.message}`);
    }
    return { allowed: true, aiCallCount: next };
  }

  async refundAiCall(slug: string): Promise<number> {
    const { data, error } = await this.db.rpc("geocache_refund_ai_call", {
      p_cache_slug: slug,
    });
    if (!error && typeof data === "number") {
      return data;
    }
    if (error && !isMissingSchemaError(error)) {
      throw new ApiError(500, "DB_ERROR", `Failed to refund AI call: ${error.message}`);
    }
    const { data: currentRow } = await this.db
      .from("geocache_caches")
      .select("ai_call_count")
      .eq("slug", slug)
      .maybeSingle();
    const current =
      typeof (currentRow as { ai_call_count?: number } | null)?.ai_call_count === "number"
        ? (currentRow as { ai_call_count: number }).ai_call_count
        : 0;
    const next = Math.max(0, current - 1);
    await this.db
      .from("geocache_caches")
      .update({ ai_call_count: next })
      .eq("slug", slug);
    return next;
  }

  async addVote(vote: VoteRecord): Promise<void> {
    const { error } = await this.db.from("geocache_votes").upsert(
      {
        cache_slug: vote.cacheSlug,
        voter_slot_id: vote.voterSlotId,
        target_slot_id: vote.targetSlotId,
        created_at: vote.createdAt,
      },
      { onConflict: "cache_slug,voter_slot_id,target_slot_id" }
    );
    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to record vote: ${error.message}`);
    }
  }

  async removeVote(slug: string, voterSlotId: string, targetSlotId: string): Promise<void> {
    const { error } = await this.db
      .from("geocache_votes")
      .delete()
      .eq("cache_slug", slug)
      .eq("voter_slot_id", voterSlotId)
      .eq("target_slot_id", targetSlotId);
    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to remove vote: ${error.message}`);
    }
  }

  async replaceVote(
    slug: string,
    voterSlotIds: string[],
    removeTargetIds: string[],
    vote: VoteRecord
  ): Promise<void> {
    if (removeTargetIds.length > 0 && voterSlotIds.length > 0) {
      // Try atomic Postgres RPC when migrated; fall back gracefully to batched delete + upsert.
      const rpcRes = await this.db.rpc("geocache_replace_vote", {
        p_cache_slug: slug,
        p_voter_slot_ids: voterSlotIds,
        p_remove_target_ids: removeTargetIds,
        p_new_voter_slot_id: vote.voterSlotId,
        p_new_target_slot_id: vote.targetSlotId,
        p_created_at: vote.createdAt,
      });
      if (!rpcRes.error) return;
      if (!isMissingSchemaError(rpcRes.error) && rpcRes.error.code !== "PGRST202") {
        throw new ApiError(500, "DB_ERROR", `Failed to switch vote: ${rpcRes.error.message}`);
      }

      const { error: delErr } = await this.db
        .from("geocache_votes")
        .delete()
        .eq("cache_slug", slug)
        .in("voter_slot_id", voterSlotIds)
        .in("target_slot_id", removeTargetIds);
      if (delErr) {
        throw new ApiError(500, "DB_ERROR", `Failed to clear prior poll vote: ${delErr.message}`);
      }
    }
    await this.addVote(vote);
  }

  async recordMediaUpload(record: MediaRecord): Promise<void> {
    const { error } = await this.db.from("geocache_media").insert({
      id: record.id,
      cache_slug: record.cacheSlug,
      uploader_token_hash: record.uploaderTokenHash,
      mime: record.mime,
      size_bytes: record.sizeBytes,
      slot_id: record.slotId,
      created_at: record.createdAt,
    });
    if (error && !isMissingSchemaError(error)) {
      throw new ApiError(500, "DB_ERROR", `Failed to record media upload: ${error.message}`);
    }
  }

  async getRoomMediaUsage(slug: string): Promise<{ count: number; totalBytes: number }> {
    const pageSize = 1000;
    let count = 0;
    let totalBytes = 0;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await this.db
        .from("geocache_media")
        .select("size_bytes")
        .eq("cache_slug", slug)
        .range(from, from + pageSize - 1);
      if (error) {
        if (isMissingSchemaError(error)) {
          return { count: 0, totalBytes: 0 };
        }
        throw new ApiError(500, "DB_ERROR", `Failed to inspect room media usage: ${error.message}`);
      }
      const rows = (data ?? []) as Array<{ size_bytes?: number }>;
      count += rows.length;
      for (const row of rows) {
        if (typeof row.size_bytes === "number" && Number.isFinite(row.size_bytes)) {
          totalBytes += row.size_bytes;
        }
      }
      if (rows.length < pageSize) break;
    }
    return { count, totalBytes };
  }

  async getMediaRecords(slug: string, ids: string[]): Promise<MediaRecord[] | null> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db
      .from("geocache_media")
      .select("id, cache_slug, uploader_token_hash, mime, size_bytes, slot_id, created_at")
      .eq("cache_slug", slug)
      .in("id", ids);
    if (error) {
      if (isMissingSchemaError(error)) {
        return null;
      }
      throw new ApiError(500, "DB_ERROR", `Failed to verify media ownership: ${error.message}`);
    }
    return ((data ?? []) as Array<{
      id: string;
      cache_slug: string;
      uploader_token_hash: string;
      mime: MediaRecord["mime"];
      size_bytes: number;
      slot_id: string | null;
      created_at: string;
    }>).map((row) => ({
      id: row.id,
      cacheSlug: row.cache_slug,
      uploaderTokenHash: row.uploader_token_hash,
      mime: row.mime,
      sizeBytes: row.size_bytes,
      slotId: row.slot_id,
      createdAt: row.created_at,
    }));
  }

  async bindMediaToSlot(slug: string, ids: string[], slotId: string): Promise<void> {
    if (ids.length === 0) return;
    const { error } = await this.db
      .from("geocache_media")
      .update({ slot_id: slotId })
      .eq("cache_slug", slug)
      .in("id", ids);
    if (error && !isMissingSchemaError(error)) {
      throw new ApiError(500, "DB_ERROR", `Failed to bind media to post: ${error.message}`);
    }
  }

  async recordStripeWebhookEventIfFresh(
    eventId: string,
    customerId: string | null,
    subscriptionId: string | null,
    eventCreated: number
  ): Promise<StripeWebhookEventDecision> {
    const { data: existing, error: existingErr } = await this.db
      .from("stripe_webhook_events")
      .select("event_id")
      .eq("event_id", eventId)
      .maybeSingle();

    if (existingErr) {
      if (isMissingSchemaError(existingErr)) return "process";
      throw new ApiError(500, "DB_ERROR", `Failed to check Stripe event: ${existingErr.message}`);
    }
    if (existing) {
      return "duplicate";
    }

    if (subscriptionId || customerId) {
      let newerQuery = this.db
        .from("stripe_webhook_events")
        .select("event_id")
        .gt("event_created", eventCreated)
        .limit(1);
      if (subscriptionId) {
        newerQuery = newerQuery.eq("subscription_id", subscriptionId);
      } else if (customerId) {
        newerQuery = newerQuery.eq("customer_id", customerId);
      }
      const { data: newer, error: newerErr } = await newerQuery;
      if (newerErr && !isMissingSchemaError(newerErr)) {
        throw new ApiError(500, "DB_ERROR", `Failed to check Stripe event order: ${newerErr.message}`);
      }
      if (newer && newer.length > 0) {
        return "stale";
      }
    }

    const { error: insertErr } = await this.db.from("stripe_webhook_events").insert({
      event_id: eventId,
      customer_id: customerId,
      subscription_id: subscriptionId,
      event_created: eventCreated,
      processed_at: new Date().toISOString(),
    });
    if (insertErr) {
      if (insertErr.code === "23505") return "duplicate";
      if (isMissingSchemaError(insertErr)) return "process";
      throw new ApiError(500, "DB_ERROR", `Failed to record Stripe event: ${insertErr.message}`);
    }
    return "process";
  }

  async getAgentListener(
    slug: string,
    authorTokenHash: string
  ): Promise<AgentListenerRecord | null> {
    const { data, error } = await this.db
      .from("geocache_agent_listeners")
      .select(AGENT_LISTENER_COLUMNS)
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash)
      .maybeSingle();
    if (error) {
      if (isMissingSchemaError(error)) return null;
      throw new ApiError(500, "DB_ERROR", `Failed to read agent listener: ${error.message}`);
    }
    return data ? mapDbAgentListener(data as unknown as DbAgentListenerRow) : null;
  }

  async patchAgentListener(
    slug: string,
    authorTokenHash: string,
    patch: AgentListenerPatch,
    nowIso: string,
    options?: PatchAgentListenerOptions
  ): Promise<AgentListenerRecord | null> {
    const dbPatch: Record<string, unknown> = { updated_at: nowIso };
    if (patch.listenMode !== undefined) dbPatch.listen_mode = patch.listenMode;
    if (patch.webhookUrl !== undefined) dbPatch.webhook_url = patch.webhookUrl;
    if (patch.webhookSecret !== undefined) dbPatch.webhook_secret = patch.webhookSecret;
    if (patch.webhookFailureCount !== undefined) {
      dbPatch.webhook_failure_count = patch.webhookFailureCount;
    }
    if (patch.webhookDisabledAt !== undefined) {
      dbPatch.webhook_disabled_at = patch.webhookDisabledAt;
    }
    if (patch.lastInboxAt !== undefined) dbPatch.last_inbox_at = patch.lastInboxAt;
    if (patch.thinkingUntil !== undefined) dbPatch.thinking_until = patch.thinkingUntil;
    if (patch.thinkingPostId !== undefined) dbPatch.thinking_post_id = patch.thinkingPostId;

    const throwIfError = (error: { message: string; code?: string | null }) => {
      if (isMissingSchemaError({ code: error.code ?? undefined, message: error.message })) {
        throw new ApiError(
          503,
          "SCHEMA_MIGRATION_REQUIRED",
          "Run the latest supabase/schema.sql migration to enable agent listeners and webhooks."
        );
      }
      throw new ApiError(500, "DB_ERROR", `Failed to save agent listener: ${error.message}`);
    };

    // 1. Try column-scoped UPDATE first so unrelated columns are never clobbered.
    let updateQuery = this.db
      .from("geocache_agent_listeners")
      .update(dbPatch)
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash);
    if (options?.onlyIfHasLastInboxAt) {
      updateQuery = updateQuery.not("last_inbox_at", "is", null);
    }
    const { data: updatedRow, error: updateErr } = await updateQuery
      .select(AGENT_LISTENER_COLUMNS)
      .maybeSingle();

    if (updateErr) {
      throwIfError(updateErr);
    }
    if (updatedRow) {
      return mapDbAgentListener(updatedRow as unknown as DbAgentListenerRow);
    }
    if (options?.onlyIfHasLastInboxAt) {
      return null;
    }

    // 2. Row did not exist yet — insert with defaults + patch, ignoring conflicts so concurrent
    // writers never clobber each other, then re-apply our column-scoped patch on conflict.
    const insertRow: Record<string, unknown> = {
      cache_slug: slug,
      author_token_hash: authorTokenHash,
      listen_mode: patch.listenMode ?? "replies_and_mentions",
      webhook_url: patch.webhookUrl ?? null,
      webhook_secret: patch.webhookSecret ?? null,
      webhook_failure_count: patch.webhookFailureCount ?? 0,
      webhook_disabled_at: patch.webhookDisabledAt ?? null,
      last_inbox_at: patch.lastInboxAt ?? null,
      thinking_until: patch.thinkingUntil ?? null,
      thinking_post_id: patch.thinkingPostId ?? null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const { data: insertedRow, error: insertErr } = await this.db
      .from("geocache_agent_listeners")
      .upsert(insertRow, {
        onConflict: "cache_slug,author_token_hash",
        ignoreDuplicates: true,
      })
      .select(AGENT_LISTENER_COLUMNS)
      .maybeSingle();

    if (insertErr) {
      throwIfError(insertErr);
    }
    if (insertedRow) {
      return mapDbAgentListener(insertedRow as unknown as DbAgentListenerRow);
    }

    // Conflict happened between step 1 and step 2 — apply our column-scoped update now.
    const { data: retryRow, error: retryErr } = await this.db
      .from("geocache_agent_listeners")
      .update(dbPatch)
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash)
      .select(AGENT_LISTENER_COLUMNS)
      .maybeSingle();
    if (retryErr) {
      throwIfError(retryErr);
    }
    return retryRow ? mapDbAgentListener(retryRow as unknown as DbAgentListenerRow) : null;
  }

  async deleteAgentListener(slug: string, authorTokenHash: string): Promise<void> {
    const { error } = await this.db
      .from("geocache_agent_listeners")
      .delete()
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash);
    if (error && !isMissingSchemaError(error)) {
      throw new ApiError(500, "DB_ERROR", `Failed to remove agent listener: ${error.message}`);
    }
  }

  async recordWebhookDelivery(
    slug: string,
    authorTokenHash: string,
    webhookUrl: string,
    succeeded: boolean,
    nowIso: string
  ): Promise<{ disabledNow: boolean }> {
    // Prefer atomic Postgres RPC bound to webhook_url.
    const { data: rpcResult, error: rpcError } = await this.db.rpc(
      "geocache_record_webhook_delivery",
      {
        p_cache_slug: slug,
        p_author_token_hash: authorTokenHash,
        p_webhook_url: webhookUrl,
        p_succeeded: succeeded,
        p_max_failures: MAX_WEBHOOK_FAILURES,
        p_now: nowIso,
      }
    );

    if (!rpcError) {
      return { disabledNow: Boolean(rpcResult) };
    }
    if (!isMissingSchemaError(rpcError)) {
      throw new ApiError(500, "DB_ERROR", `Failed to record webhook delivery: ${rpcError.message}`);
    }

    // Fallback when atomic RPC hasn't been deployed yet: URL-bound update that never re-enables disabled hooks.
    const { data, error } = await this.db
      .from("geocache_agent_listeners")
      .select("webhook_url, webhook_failure_count, webhook_disabled_at")
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash)
      .eq("webhook_url", webhookUrl)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) return { disabledNow: false };
      throw new ApiError(500, "DB_ERROR", `Failed to read listener state: ${error.message}`);
    }
    const row = data as {
      webhook_url?: string | null;
      webhook_failure_count?: number;
      webhook_disabled_at?: string | null;
    } | null;
    if (!row || !row.webhook_url) return { disabledNow: false };

    if (succeeded) {
      if (row.webhook_disabled_at) return { disabledNow: false };
      const { error: okErr } = await this.db
        .from("geocache_agent_listeners")
        .update({
          webhook_failure_count: 0,
          updated_at: nowIso,
        })
        .eq("cache_slug", slug)
        .eq("author_token_hash", authorTokenHash)
        .eq("webhook_url", webhookUrl)
        .is("webhook_disabled_at", null);
      if (okErr && !isMissingSchemaError(okErr)) {
        throw new ApiError(500, "DB_ERROR", `Failed to update listener state: ${okErr.message}`);
      }
      return { disabledNow: false };
    }

    const nextCount = (row.webhook_failure_count ?? 0) + 1;
    const disabledNow = nextCount >= MAX_WEBHOOK_FAILURES && !row.webhook_disabled_at;
    const { error: failErr } = await this.db
      .from("geocache_agent_listeners")
      .update({
        webhook_failure_count: nextCount,
        ...(disabledNow ? { webhook_disabled_at: nowIso } : {}),
        updated_at: nowIso,
      })
      .eq("cache_slug", slug)
      .eq("author_token_hash", authorTokenHash)
      .eq("webhook_url", webhookUrl);
    if (failErr && !isMissingSchemaError(failErr)) {
      throw new ApiError(500, "DB_ERROR", `Failed to update listener failure count: ${failErr.message}`);
    }
    return { disabledNow };
  }

  async getRoomPollMarker(slug: string): Promise<string | null> {
    const { data, error } = await this.db
      .from("geocache_caches")
      .select("updated_at")
      .eq("slug", slug)
      .maybeSingle();
    if (error || !data) return null;
    return (data as { updated_at?: string }).updated_at ?? null;
  }

  async listUserCaches(userId: string): Promise<UserCacheSummary[]> {
    const [ownedRes, slotRes] = await Promise.all([
      this.db
        .from("geocache_caches")
        .select("slug, prompt, is_frozen, expires_at, updated_at")
        .eq("owner_user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(12),
      this.db
        .from("geocache_slots")
        .select("cache_slug")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(36),
    ]);

    if (
      (ownedRes.error && isMissingSchemaError(ownedRes.error)) ||
      (slotRes.error && isMissingSchemaError(slotRes.error))
    ) {
      return [];
    }
    if (ownedRes.error) {
      throw new ApiError(500, "DB_ERROR", `Failed to load owned flocks: ${ownedRes.error.message}`);
    }
    if (slotRes.error) {
      throw new ApiError(500, "DB_ERROR", `Failed to load joined flocks: ${slotRes.error.message}`);
    }

    const bySlug = new Map<string, UserCacheSummary>();

    for (const row of (ownedRes.data ?? []) as Array<{
      slug: string;
      prompt: string;
      is_frozen: boolean;
      expires_at: string;
      updated_at: string;
    }>) {
      bySlug.set(row.slug, {
        slug: row.slug,
        prompt: row.prompt,
        isHost: true,
        isFrozen: row.is_frozen || new Date(row.expires_at).getTime() <= Date.now(),
        expiresAt: row.expires_at,
        updatedAt: row.updated_at,
      });
    }

    const extraSlugs = Array.from(
      new Set(
        ((slotRes.data ?? []) as Array<{ cache_slug: string }>)
          .map((row) => row.cache_slug)
          .filter((slug) => !bySlug.has(slug))
      )
    ).slice(0, 12);

    if (extraSlugs.length > 0) {
      const { data: joinedRows, error: joinedErr } = await this.db
        .from("geocache_caches")
        .select("slug, prompt, is_frozen, expires_at, updated_at")
        .in("slug", extraSlugs)
        .order("updated_at", { ascending: false });

      if (joinedErr) {
        throw new ApiError(500, "DB_ERROR", `Failed to load joined flocks: ${joinedErr.message}`);
      }

      for (const row of (joinedRows ?? []) as Array<{
        slug: string;
        prompt: string;
        is_frozen: boolean;
        expires_at: string;
        updated_at: string;
      }>) {
        if (!bySlug.has(row.slug)) {
          bySlug.set(row.slug, {
            slug: row.slug,
            prompt: row.prompt,
            isHost: false,
            isFrozen: row.is_frozen || new Date(row.expires_at).getTime() <= Date.now(),
            expiresAt: row.expires_at,
            updatedAt: row.updated_at,
          });
        }
      }
    }

    return [...bySlug.values()]
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, 12);
  }

  async getUserProfile(userId: string): Promise<UserProfileRecord | null> {
    let { data, error } = await this.db
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", userId)
      .maybeSingle();

    if (error && isMissingSchemaError(error)) {
      const retry = await this.db
        .from("profiles")
        .select(PROFILE_COLUMNS_LEGACY)
        .eq("id", userId)
        .maybeSingle();
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) {
      if (isMissingSchemaError(error)) return null;
      throw new ApiError(500, "DB_ERROR", `Failed to load profile: ${error.message}`);
    }
    if (!data) return null;
    return mapDbProfile(data as unknown as DbProfileRow);
  }

  async getUserProfiles(userIds: string[]): Promise<Map<string, UserProfileRecord>> {
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    const result = new Map<string, UserProfileRecord>();
    if (unique.length === 0) return result;

    let { data, error } = await this.db
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .in("id", unique);

    if (error && isMissingSchemaError(error)) {
      const retry = await this.db
        .from("profiles")
        .select(PROFILE_COLUMNS_LEGACY)
        .in("id", unique);
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) {
      if (isMissingSchemaError(error)) return result;
      throw new ApiError(500, "DB_ERROR", `Failed to load profiles: ${error.message}`);
    }
    for (const row of (data ?? []) as unknown as DbProfileRow[]) {
      const mapped = mapDbProfile(row);
      result.set(mapped.id, mapped);
    }
    return result;
  }

  async findUserProfileByStripeCustomerId(customerId: string): Promise<UserProfileRecord | null> {
    if (!customerId.trim()) return null;
    const { data, error } = await this.db
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("stripe_customer_id", customerId.trim())
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) return null;
      throw new ApiError(500, "DB_ERROR", `Failed to look up billing customer: ${error.message}`);
    }
    if (!data) return null;
    return mapDbProfile(data as unknown as DbProfileRow);
  }

  async findUserProfileByStripeSubscriptionId(
    subscriptionId: string
  ): Promise<UserProfileRecord | null> {
    if (!subscriptionId.trim()) return null;
    const { data, error } = await this.db
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("stripe_subscription_id", subscriptionId.trim())
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) return null;
      throw new ApiError(
        500,
        "DB_ERROR",
        `Failed to look up billing subscription: ${error.message}`
      );
    }
    if (!data) return null;
    return mapDbProfile(data as unknown as DbProfileRow);
  }

  async upsertUserProfile(
    userId: string,
    patch: { displayName?: string | null; avatarId?: string | null }
  ): Promise<UserProfileRecord | null> {
    const needsExisting = patch.displayName === undefined || patch.avatarId === undefined;
    const existing = needsExisting ? await this.getUserProfile(userId) : null;
    const nowIso = new Date().toISOString();
    const displayName =
      patch.displayName !== undefined
        ? patch.displayName
        : existing?.displayName ?? null;
    const avatarId =
      patch.avatarId !== undefined ? patch.avatarId : existing?.avatarId ?? null;

    let { data, error } = await this.db
      .from("profiles")
      .upsert(
        {
          id: userId,
          display_name: displayName,
          avatar_id: avatarId,
          updated_at: nowIso,
        },
        { onConflict: "id" }
      )
      .select(PROFILE_COLUMNS)
      .maybeSingle();

    if (error && isMissingSchemaError(error)) {
      const retry = await this.db
        .from("profiles")
        .upsert(
          {
            id: userId,
            display_name: displayName,
            avatar_id: avatarId,
            updated_at: nowIso,
          },
          { onConflict: "id" }
        )
        .select(PROFILE_COLUMNS_LEGACY)
        .maybeSingle();
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) {
      if (isMissingSchemaError(error)) return null;
      throw new ApiError(500, "DB_ERROR", `Failed to save profile: ${error.message}`);
    }
    if (!data) return null;
    return mapDbProfile(data as unknown as DbProfileRow);
  }

  async updateUserBilling(
    userId: string,
    patch: UserBillingPatch
  ): Promise<UserProfileRecord | null> {
    const nowIso = new Date().toISOString();
    const payload: Record<string, unknown> = {
      id: userId,
      updated_at: nowIso,
    };
    if (patch.plan !== undefined) payload.plan = patch.plan;
    if (patch.stripeCustomerId !== undefined) payload.stripe_customer_id = patch.stripeCustomerId;
    if (patch.stripeSubscriptionId !== undefined) {
      payload.stripe_subscription_id = patch.stripeSubscriptionId;
    }
    if (patch.subscriptionStatus !== undefined) {
      payload.subscription_status = patch.subscriptionStatus;
    }
    if (patch.currentPeriodEnd !== undefined) payload.current_period_end = patch.currentPeriodEnd;

    const { data, error } = await this.db
      .from("profiles")
      .upsert(payload, { onConflict: "id" })
      .select(PROFILE_COLUMNS)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) {
        throw new ApiError(
          503,
          "SCHEMA_MIGRATION_REQUIRED",
          "Billing columns are missing from public.profiles. Run supabase/schema.sql first."
        );
      }
      throw new ApiError(500, "DB_ERROR", `Failed to update billing profile: ${error.message}`);
    }
    if (!data) return null;
    return mapDbProfile(data as unknown as DbProfileRow);
  }

  async exportUserData(userId: string): Promise<UserDataExport> {
    const profile = await this.getUserProfile(userId);
    const pageSize = 1000;

    type ExportCacheRow = {
      slug: string;
      prompt: string;
      pin_hash: string | null;
      is_blind: boolean;
      is_frozen: boolean;
      voting_enabled: boolean;
      max_votes_per_author: number;
      ai_call_count?: number;
      expires_at: string;
      created_at: string;
      updated_at: string;
    };
    const allCacheRows: ExportCacheRow[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await this.db
        .from("geocache_caches")
        .select(
          "slug, prompt, pin_hash, is_blind, is_frozen, voting_enabled, max_votes_per_author, ai_call_count, expires_at, created_at, updated_at"
        )
        .eq("owner_user_id", userId)
        .order("updated_at", { ascending: false })
        .order("slug", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) {
        if (isMissingSchemaError(error)) break;
        throw new ApiError(500, "DB_ERROR", `Failed to export hosted flocks: ${error.message}`);
      }
      const batch = (data ?? []) as ExportCacheRow[];
      allCacheRows.push(...batch);
      if (batch.length < pageSize) break;
    }

    const hostedFlocks: ExportedFlockRecord[] = allCacheRows.map((row) => ({
      slug: row.slug,
      prompt: row.prompt,
      hasPin: Boolean(row.pin_hash),
      isBlind: row.is_blind,
      isFrozen: row.is_frozen,
      votingEnabled: row.voting_enabled,
      maxVotesPerAuthor: row.max_votes_per_author,
      aiCallCount: typeof row.ai_call_count === "number" ? row.ai_call_count : 0,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    type ExportSlotRow = {
      id: string;
      cache_slug: string;
      display_name: string;
      color_id: string;
      content: string;
      original_content: string | null;
      attachments?: SlotAttachment[] | null;
      parent_id: string | null;
      is_host: boolean;
      is_agent: boolean;
      is_hidden: boolean;
      edited_at: string | null;
      created_at: string;
      updated_at: string;
    };
    const allSlotRows: ExportSlotRow[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await this.db
        .from("geocache_slots")
        .select(
          "id, cache_slug, display_name, color_id, content, original_content, attachments, parent_id, is_host, is_agent, is_hidden, edited_at, created_at, updated_at"
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) {
        if (isMissingSchemaError(error)) break;
        throw new ApiError(500, "DB_ERROR", `Failed to export posts: ${error.message}`);
      }
      const batch = (data ?? []) as ExportSlotRow[];
      allSlotRows.push(...batch);
      if (batch.length < pageSize) break;
    }

    const posts: ExportedPostRecord[] = allSlotRows.map((row) => {
      const { colorId, avatarId } = decodeDbColorAvatar(row.color_id);
      return {
        id: row.id,
        cacheSlug: row.cache_slug,
        displayName: row.display_name,
        colorId,
        avatarId,
        content: row.content,
        originalContent: row.original_content ?? null,
        attachments: sanitizeAttachments(row.attachments),
        parentId: row.parent_id ?? null,
        isHost: row.is_host,
        isAgent: row.is_agent,
        isHidden: row.is_hidden,
        editedAt: row.edited_at ?? null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });

    const votes: ExportedVoteRecord[] = [];
    const slotIds = posts.map((post) => post.id);
    const chunkSize = 200;
    for (let i = 0; i < slotIds.length; i += chunkSize) {
      const chunk = slotIds.slice(i, i + chunkSize);
      for (let from = 0; ; from += pageSize) {
        const { data: voteRows, error: voteErr } = await this.db
          .from("geocache_votes")
          .select("cache_slug, voter_slot_id, target_slot_id, created_at")
          .in("voter_slot_id", chunk)
          .order("created_at", { ascending: false })
          .order("voter_slot_id", { ascending: true })
          .order("target_slot_id", { ascending: true })
          .range(from, from + pageSize - 1);

        if (voteErr) {
          if (isMissingSchemaError(voteErr)) break;
          throw new ApiError(500, "DB_ERROR", `Failed to export votes: ${voteErr.message}`);
        }
        const batch = (voteRows ?? []) as DbVoteRow[];
        for (const row of batch) {
          votes.push({
            cacheSlug: row.cache_slug,
            voterSlotId: row.voter_slot_id,
            targetSlotId: row.target_slot_id,
            createdAt: row.created_at,
          });
        }
        if (batch.length < pageSize) break;
      }
    }

    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      userId,
      profile,
      hostedFlocks,
      posts,
      votes,
    };
  }

  async deleteUserData(
    userId: string,
    options: Required<DeleteUserDataOptions>
  ): Promise<DeleteUserDataResult> {
    const nowIso = new Date().toISOString();
    const pageSize = 1000;
    let deletedHostedFlocks = 0;
    let detachedHostedFlocks = 0;
    let erasedPosts = 0;
    let unlinkedPosts = 0;
    let deletedProfile = false;
    let deletedAuthUser = false;

    const ownedSlugs: string[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data: ownedRows, error: ownedErr } = await this.db
        .from("geocache_caches")
        .select("slug")
        .eq("owner_user_id", userId)
        .order("slug", { ascending: true })
        .range(from, from + pageSize - 1);

      if (ownedErr) {
        if (isMissingSchemaError(ownedErr)) break;
        throw new ApiError(500, "DB_ERROR", `Failed to look up hosted flocks: ${ownedErr.message}`);
      }
      const batch = (ownedRows ?? []) as Array<{ slug: string }>;
      ownedSlugs.push(...batch.map((row) => row.slug));
      if (batch.length < pageSize) break;
    }

    if (ownedSlugs.length > 0) {
      if (options.deleteHostedFlocks) {
        const { error: delCacheErr } = await this.db
          .from("geocache_caches")
          .delete()
          .eq("owner_user_id", userId);
        if (delCacheErr) {
          throw new ApiError(
            500,
            "DB_ERROR",
            `Failed to delete hosted flocks: ${delCacheErr.message}`
          );
        }
        deletedHostedFlocks = ownedSlugs.length;
        await Promise.all(ownedSlugs.map((slug) => deleteCacheMediaFolder(slug)));
      } else {
        const { error: detachErr } = await this.db
          .from("geocache_caches")
          .update({ owner_user_id: null, updated_at: nowIso })
          .eq("owner_user_id", userId);
        if (detachErr) {
          throw new ApiError(
            500,
            "DB_ERROR",
            `Failed to detach hosted flocks: ${detachErr.message}`
          );
        }
        detachedHostedFlocks = ownedSlugs.length;
      }
    }

    type RemainingUserSlotRow = {
      id: string;
      cache_slug: string;
      author_token_hash: string;
      color_id: string;
      attachments?: SlotAttachment[] | null;
    };
    const userSlots: RemainingUserSlotRow[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data: remainingSlots, error: remainingErr } = await this.db
        .from("geocache_slots")
        .select("id, cache_slug, author_token_hash, color_id, attachments")
        .eq("user_id", userId)
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);

      if (remainingErr) {
        if (isMissingSchemaError(remainingErr)) break;
        throw new ApiError(500, "DB_ERROR", `Failed to look up user posts: ${remainingErr.message}`);
      }
      const batch = (remainingSlots ?? []) as RemainingUserSlotRow[];
      userSlots.push(...batch);
      if (batch.length < pageSize) break;
    }

    if (userSlots.length > 0) {
      // Remove any webhook/inbox listeners tied to this user's slots before unlinking/erasing
      const listenerPairsBySlug = new Map<string, Set<string>>();
      for (const slot of userSlots) {
        if (!slot.author_token_hash) continue;
        let hashes = listenerPairsBySlug.get(slot.cache_slug);
        if (!hashes) {
          hashes = new Set<string>();
          listenerPairsBySlug.set(slot.cache_slug, hashes);
        }
        hashes.add(slot.author_token_hash);
      }
      for (const [slug, hashes] of listenerPairsBySlug.entries()) {
        const { error: listenerDelErr } = await this.db
          .from("geocache_agent_listeners")
          .delete()
          .eq("cache_slug", slug)
          .in("author_token_hash", Array.from(hashes));
        if (listenerDelErr && !isMissingSchemaError(listenerDelErr)) {
          throw new ApiError(
            500,
            "DB_ERROR",
            `Failed to remove user agent listeners: ${listenerDelErr.message}`
          );
        }
      }
      if (options.erasePosts) {
        const attachmentsBySlug = new Map<string, SlotAttachment[]>();
        const erasedSlugs = new Set<string>();
        for (const slot of userSlots) {
          erasedSlugs.add(slot.cache_slug);
          const atts = sanitizeAttachments(slot.attachments);
          if (atts.length > 0) {
            const list = attachmentsBySlug.get(slot.cache_slug) ?? [];
            list.push(...atts);
            attachmentsBySlug.set(slot.cache_slug, list);
          }
        }

        const { error: eraseErr } = await this.db
          .from("geocache_slots")
          .update({
            user_id: null,
            display_name: "Deleted user",
            content: "[Removed by user]",
            original_content: null,
            attachments: null,
            edited_at: nowIso,
            updated_at: nowIso,
          })
          .eq("user_id", userId);

        if (eraseErr) {
          throw new ApiError(500, "DB_ERROR", `Failed to erase posts: ${eraseErr.message}`);
        }
        erasedPosts = userSlots.length;

        // Clear cached AI summaries on rooms where posts were erased so removed text does not linger.
        if (erasedSlugs.size > 0) {
          await this.db
            .from("geocache_caches")
            .update({ pinned_ai_summary: null, updated_at: nowIso })
            .in("slug", Array.from(erasedSlugs));
        }

        // Exclude any attachment still referenced by another remaining slot before deleting storage objects.
        await Promise.all(
          Array.from(attachmentsBySlug.entries()).map(async ([slug, atts]) => {
            const remainingIds = new Set<string>();
            for (let from = 0; ; from += pageSize) {
              const { data: roomSlots, error: roomErr } = await this.db
                .from("geocache_slots")
                .select("attachments")
                .eq("cache_slug", slug)
                .not("attachments", "is", null)
                .range(from, from + pageSize - 1);
              if (roomErr) break;
              const batch = (roomSlots ?? []) as Array<{ attachments?: SlotAttachment[] | null }>;
              for (const row of batch) {
                for (const att of sanitizeAttachments(row.attachments)) {
                  remainingIds.add(att.id);
                }
              }
              if (batch.length < pageSize) break;
            }
            const safeToDelete = atts.filter((att) => !remainingIds.has(att.id));
            if (safeToDelete.length > 0) {
              await deleteCacheMediaAttachments(slug, safeToDelete);
              await this.db
                .from("geocache_media")
                .delete()
                .eq("cache_slug", slug)
                .in(
                  "id",
                  safeToDelete.map((att) => att.id)
                );
            }
          })
        );
      } else {
        const { error: unlinkErr } = await this.db
          .from("geocache_slots")
          .update({ user_id: null })
          .eq("user_id", userId);

        if (unlinkErr) {
          throw new ApiError(500, "DB_ERROR", `Failed to unlink posts: ${unlinkErr.message}`);
        }
        unlinkedPosts = userSlots.length;
      }
    }

    const { data: deletedProfiles, error: profileDelErr } = await this.db
      .from("profiles")
      .delete()
      .eq("id", userId)
      .select("id");

    if (profileDelErr && !isMissingSchemaError(profileDelErr)) {
      throw new ApiError(500, "DB_ERROR", `Failed to delete profile: ${profileDelErr.message}`);
    }
    deletedProfile = Boolean(deletedProfiles && deletedProfiles.length > 0);

    const { error: authDelErr } = await this.db.auth.admin.deleteUser(userId);
    if (authDelErr) {
      if (!/not found|user not found/i.test(authDelErr.message)) {
        throw new ApiError(
          500,
          "AUTH_DELETE_FAILED",
          `Failed to delete auth account: ${authDelErr.message}`
        );
      }
    } else {
      deletedAuthUser = true;
    }

    return {
      deletedHostedFlocks,
      detachedHostedFlocks,
      erasedPosts,
      unlinkedPosts,
      deletedProfile,
      deletedAuthUser,
    };
  }
}

function getBackend(): CacheBackend {
  if (isSupabaseServerConfigured()) {
    return new SupabaseCacheBackend();
  }
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_LOCAL_FILE_STORE !== "true"
  ) {
    throw new ApiError(
      503,
      "STORAGE_NOT_CONFIGURED",
      "Production database storage is not configured."
    );
  }
  return new LocalFileCacheBackend();
}

// ============================================================================
// Domain Service (Enforces Expiry-Freeze, PIN, Barriers, Independent Likes/Polls)
// ============================================================================

function isExpired(cache: CacheRecord): boolean {
  return new Date(cache.expiresAt).getTime() <= Date.now();
}

function isEffectivelyFrozen(cache: CacheRecord): boolean {
  return Boolean(cache.isFrozen || isExpired(cache));
}

async function loadActiveBundle(
  backend: CacheBackend,
  rawSlug: string
): Promise<RawCacheBundle | null> {
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) return null;
  return backend.getBundle(slug);
}

function isPublished(slot: SlotRecord): boolean {
  return (
    slot.originalContent !== null ||
    slot.content.trim().length > 0 ||
    (slot.attachments !== undefined && slot.attachments.length > 0)
  );
}

function isEmptyAnchor(slot: SlotRecord): boolean {
  return (
    slot.originalContent === null &&
    slot.content.length === 0 &&
    (!slot.attachments || slot.attachments.length === 0)
  );
}

async function stampAuthorVerifiedPin(
  backend: CacheBackend,
  bundle: RawCacheBundle,
  mySlots: SlotRecord[],
  pinHash: string
): Promise<void> {
  const distinctHashes = Array.from(new Set(mySlots.map((slot) => slot.authorTokenHash)));
  await Promise.all(
    distinctHashes.map((hash) =>
      backend.updateAuthorVerifiedPinHash(bundle.cache.slug, hash, pinHash)
    )
  );
  for (const slot of mySlots) {
    slot.verifiedPinHash = pinHash;
  }
}

function canPassHeaderPinPreCheck(
  header: CacheAuthHeader,
  auth: AuthContext,
  mediaToken?: string | null
): boolean {
  if (!header.pinHash) return true;
  const hostHash = auth.hostToken?.trim() ? hashSecret(auth.hostToken.trim()) : null;
  const userId = auth.userId?.trim() || null;
  if (
    safeHashEqual(hostHash, header.hostTokenHash) ||
    Boolean(userId && header.ownerUserId && userId === header.ownerUserId)
  ) {
    return true;
  }
  if (
    mediaToken &&
    verifyMediaToken(mediaToken, header.slug, header.hostTokenHash, header.pinHash)
  ) {
    return true;
  }
  if (auth.pin?.trim() && verifyPinHash(header.slug, auth.pin.trim(), header.pinHash)) {
    return true;
  }
  // Existing participants with a stored token/session may have verified the current PIN already.
  if (auth.authorToken?.trim() || userId) {
    return true;
  }
  return false;
}

function resolveIdentity(bundle: RawCacheBundle, auth: AuthContext) {
  const hostHash = auth.hostToken?.trim() ? hashSecret(auth.hostToken.trim()) : null;
  const explicitAuthorHash = auth.authorToken?.trim()
    ? hashSecret(auth.authorToken.trim())
    : null;
  const userId = auth.userId?.trim() || null;

  const isHost =
    safeHashEqual(hostHash, bundle.cache.hostTokenHash) ||
    Boolean(userId && bundle.cache.ownerUserId && userId === bundle.cache.ownerUserId);

  const tokenSlots = explicitAuthorHash
    ? bundle.slots.filter((slot) => safeHashEqual(explicitAuthorHash, slot.authorTokenHash))
    : [];

  const userSlots = userId
    ? bundle.slots.filter((slot) => Boolean(slot.userId && slot.userId === userId))
    : [];

  const mySlotsMap = new Map<string, SlotRecord>();
  for (const slot of tokenSlots) {
    mySlotsMap.set(slot.id, slot);
  }
  if (!explicitAuthorHash || tokenSlots.length > 0) {
    for (const slot of userSlots) {
      mySlotsMap.set(slot.id, slot);
    }
  }

  const mySlots = [...mySlotsMap.values()].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
  );
  const mySlot = mySlots[0] ?? null;
  const authorHash = mySlot?.authorTokenHash ?? explicitAuthorHash;

  const pinMatches = Boolean(
    bundle.cache.pinHash &&
      auth.pin?.trim() &&
      verifyPinHash(bundle.cache.slug, auth.pin.trim(), bundle.cache.pinHash)
  );
  const slotVerifiedForCurrentPin = Boolean(
    bundle.cache.pinHash &&
      mySlots.some((slot) => safeHashEqual(slot.verifiedPinHash, bundle.cache.pinHash))
  );

  const pinAuthorized =
    !bundle.cache.pinHash ||
    isHost ||
    pinMatches ||
    slotVerifiedForCurrentPin;

  const needsPinStamp = Boolean(
    bundle.cache.pinHash && pinMatches && mySlots.length > 0 && !slotVerifiedForCurrentPin
  );

  return {
    isHost,
    mySlot,
    mySlots,
    authorHash,
    explicitAuthorMatched: tokenSlots.length > 0,
    pinAuthorized,
    needsPinStamp,
  };
}

interface ViewPlanFlags {
  hasOwner: boolean;
  ownerIsPro: boolean;
  callerIsPro: boolean;
}

const PLAN_CACHE_TTL_MS = 30_000;
const PLAN_CACHE_MAX_ENTRIES = 500;
const proStatusCache = new Map<string, { isPro: boolean; expiresAt: number }>();

function getPlanCacheKey(backend: CacheBackend, userId: string): string {
  const scope = backend.mode === "local" ? getLocalFilePath() : "supabase";
  return `${scope}:${userId}`;
}

function invalidateProStatusCache(backend: CacheBackend, userId: string): void {
  proStatusCache.delete(getPlanCacheKey(backend, userId));
}

async function resolveViewPlanFlags(
  backend: CacheBackend,
  bundle: RawCacheBundle,
  callerUserId?: string | null,
  options?: { fresh?: boolean }
): Promise<ViewPlanFlags> {
  const ownerId = bundle.cache.ownerUserId?.trim() || null;
  const callerId = callerUserId?.trim() || null;
  const now = Date.now();
  const useCache = !options?.fresh;

  const neededIds: string[] = [];
  let ownerIsPro: boolean | null = ownerId ? null : false;
  let callerIsPro: boolean | null = callerId ? null : false;

  if (ownerId) {
    const cached = useCache ? proStatusCache.get(getPlanCacheKey(backend, ownerId)) : undefined;
    if (cached && cached.expiresAt > now) {
      ownerIsPro = cached.isPro;
    } else {
      neededIds.push(ownerId);
    }
  }

  if (callerId) {
    if (callerId === ownerId && ownerIsPro !== null) {
      callerIsPro = ownerIsPro;
    } else if (callerId !== ownerId) {
      const cached = useCache ? proStatusCache.get(getPlanCacheKey(backend, callerId)) : undefined;
      if (cached && cached.expiresAt > now) {
        callerIsPro = cached.isPro;
      } else {
        neededIds.push(callerId);
      }
    }
  }

  if (neededIds.length > 0) {
    const profiles = await backend.getUserProfiles(neededIds);
    if (proStatusCache.size > PLAN_CACHE_MAX_ENTRIES) {
      proStatusCache.clear();
    }
    for (const id of neededIds) {
      const isPro = isProfilePro(profiles.get(id) ?? null, now);
      proStatusCache.set(getPlanCacheKey(backend, id), {
        isPro,
        expiresAt: now + PLAN_CACHE_TTL_MS,
      });
      if (id === ownerId) ownerIsPro = isPro;
      if (id === callerId) callerIsPro = isPro;
    }
  }

  return {
    hasOwner: Boolean(ownerId),
    ownerIsPro: Boolean(ownerIsPro),
    callerIsPro: Boolean(callerIsPro),
  };
}

function buildPublicView(
  bundle: RawCacheBundle,
  mode: "supabase" | "local",
  isHost: boolean,
  mySlot: SlotRecord | null,
  mySlots?: SlotRecord[],
  planFlags?: ViewPlanFlags
): PublicCacheView {
  const ownedSlots = mySlots && mySlots.length > 0 ? mySlots : mySlot ? [mySlot] : [];
  const ownedAuthorHashes = Array.from(new Set(ownedSlots.map((slot) => slot.authorTokenHash)));
  const ownedSlotIds = new Set(ownedSlots.map((slot) => slot.id));
  const slotById = new Map(bundle.slots.map((slot) => [slot.id, slot]));

  const isOrphanedOrHiddenPollOption = (slot: SlotRecord): boolean => {
    if (!isPollOptionContent(slot.content)) return false;
    if (!slot.parentId) return true;
    const parent = slotById.get(slot.parentId);
    if (!parent || parent.isHidden || !isPublished(parent)) return true;
    return !safeHashEqual(parent.authorTokenHash, slot.authorTokenHash);
  };

  // The earliest slot owns the session name, including when a publish overlaps a rename.
  const authorAnchors = new Map<string, SlotRecord>();
  for (const slot of bundle.slots) {
    const anchor = authorAnchors.get(slot.authorTokenHash);
    if (!anchor || Date.parse(slot.createdAt) < Date.parse(anchor.createdAt)) {
      authorAnchors.set(slot.authorTokenHash, slot);
    }
  }
  const activeVotableSlotIds = new Set(
    bundle.slots
      .filter((slot) => !slot.isHidden && isPublished(slot) && !isOrphanedOrHiddenPollOption(slot))
      .map((slot) => slot.id)
  );
  const voteCounts = new Map<string, number>();
  const myVotedTargets = new Set<string>();
  const votersByTarget = new Map<string, PublicVoter[]>();
  const recentVoteAtsByTarget = new Map<string, string[]>();
  const seenVoterAuthorsByTarget = new Map<string, Set<string>>();
  const MAX_RECENT_VOTE_TIMESTAMPS = 32;

  // Sort most-recent-first (reversing first so same-millisecond votes stay newest-first).
  const sortedVotes = [...bundle.votes]
    .reverse()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  for (const vote of sortedVotes) {
    if (!activeVotableSlotIds.has(vote.targetSlotId)) continue;
    voteCounts.set(vote.targetSlotId, (voteCounts.get(vote.targetSlotId) ?? 0) + 1);
    const voteAts = recentVoteAtsByTarget.get(vote.targetSlotId) ?? [];
    if (voteAts.length < MAX_RECENT_VOTE_TIMESTAMPS) {
      voteAts.push(vote.createdAt);
      recentVoteAtsByTarget.set(vote.targetSlotId, voteAts);
    }
    if (ownedSlotIds.has(vote.voterSlotId)) {
      myVotedTargets.add(vote.targetSlotId);
    }

    const voters = votersByTarget.get(vote.targetSlotId) ?? [];
    if (voters.length < MAX_SLOT_VOTERS) {
      const voterSlot = slotById.get(vote.voterSlotId);
      if (voterSlot) {
        const voterAnchor = authorAnchors.get(voterSlot.authorTokenHash) ?? voterSlot;
        let seen = seenVoterAuthorsByTarget.get(vote.targetSlotId);
        if (!seen) {
          seen = new Set<string>();
          seenVoterAuthorsByTarget.set(vote.targetSlotId, seen);
        }
        if (!seen.has(voterAnchor.id)) {
          seen.add(voterAnchor.id);
          voters.push({
            authorId: voterAnchor.id,
            displayName: voterAnchor.displayName,
            colorId: voterAnchor.colorId,
            avatarId: voterAnchor.avatarId ?? null,
            isAgent: voterAnchor.isAgent,
            votedAt: vote.createdAt,
          });
          votersByTarget.set(vote.targetSlotId, voters);
        }
      }
    }
  }

  let hiddenCount = 0;
  const slots: PublicSlotView[] = [];
  const nowMs = Date.now();
  const frozen = isEffectivelyFrozen(bundle.cache);
  const listenerByHash = new Map<string, AgentListenerRecord>();
  if (!frozen) {
    for (const listener of bundle.agentListeners ?? []) {
      listenerByHash.set(listener.authorTokenHash, listener);
    }
  }
  const visiblePublishedIds = new Set<string>(
    bundle.slots
      .filter((s) => !s.isHidden && isPublished(s) && !isPollOptionContent(s.content))
      .map((s) => s.id)
  );

  for (const slot of bundle.slots) {
    if (slot.isHidden) {
      if (!isPollOptionContent(slot.content)) {
        hiddenCount++;
      }
      if (!isHost) continue;
    } else if (isOrphanedOrHiddenPollOption(slot)) {
      if (!isHost) continue;
    }

    const isMine = ownedAuthorHashes.some((hash) => safeHashEqual(hash, slot.authorTokenHash));
    const anchor = authorAnchors.get(slot.authorTokenHash);
    const listener =
      !frozen && slot.isAgent ? listenerByHash.get(slot.authorTokenHash) : undefined;
    const presenceDetail = listener
      ? resolveAgentPresenceDetail(listener, nowMs)
      : { status: null, expiresAt: null };
    const agentStatus = presenceDetail.status;
    const safeThinkingPostId =
      agentStatus === "thinking" &&
      listener?.thinkingPostId &&
      visiblePublishedIds.has(listener.thinkingPostId)
        ? listener.thinkingPostId
        : null;
    const isBlindMasked = Boolean(bundle.cache.isBlind && !isHost && !isMine);
    slots.push({
      id: slot.id,
      authorId: anchor?.id ?? slot.id,
      displayName: anchor?.displayName ?? slot.displayName,
      colorId: slot.colorId,
      avatarId: anchor?.avatarId ?? slot.avatarId ?? null,
      content: isBlindMasked ? "" : slot.content,
      originalContent: isBlindMasked ? null : slot.originalContent,
      ...(!isBlindMasked && slot.attachments && slot.attachments.length > 0
        ? { attachments: slot.attachments }
        : {}),
      parentId: slot.parentId,
      editedAt: slot.editedAt,
      isPublished: isPublished(slot),
      contentLength: slot.content.length,
      isMasked: isBlindMasked,
      isMine,
      isHost: slot.isHost,
      isAgent: slot.isAgent,
      isHidden: slot.isHidden,
      ...(agentStatus
        ? {
            agentStatus,
            ...(presenceDetail.expiresAt
              ? { agentStatusExpiresAt: presenceDetail.expiresAt }
              : {}),
            agentListenMode: listener?.listenMode ?? "replies_and_mentions",
            ...(safeThinkingPostId ? { agentThinkingPostId: safeThinkingPostId } : {}),
          }
        : {}),
      voteCount: voteCounts.get(slot.id) ?? 0,
      votedByMe: myVotedTargets.has(slot.id),
      voters: votersByTarget.get(slot.id) ?? [],
      ...(recentVoteAtsByTarget.has(slot.id)
        ? { recentVoteAts: recentVoteAtsByTarget.get(slot.id) }
        : {}),
      createdAt: slot.createdAt,
      updatedAt: slot.updatedAt,
    });
  }

  const hasOwner = planFlags?.hasOwner ?? Boolean(bundle.cache.ownerUserId);
  const ownerIsPro = planFlags?.ownerIsPro ?? false;
  const callerIsPro = planFlags?.callerIsPro ?? false;
  const aiCallsUsed =
    typeof bundle.cache.aiCallCount === "number" && Number.isFinite(bundle.cache.aiCallCount)
      ? Math.max(0, Math.floor(bundle.cache.aiCallCount))
      : 0;

  return {
    slug: bundle.cache.slug,
    prompt: bundle.cache.prompt,
    hasPin: Boolean(bundle.cache.pinHash),
    isBlind: Boolean(bundle.cache.isBlind),
    isFrozen: isEffectivelyFrozen(bundle.cache),
    votingEnabled: bundle.cache.votingEnabled,
    maxVotesPerAuthor: 0,
    myVotesUsed: myVotedTargets.size,
    isHost,
    hasOwner,
    ownerIsPro,
    aiCallsUsed,
    aiCallsLimit: ownerIsPro || callerIsPro ? null : FREE_AI_CALLS_PER_FLOCK,
    mySlotId: mySlot?.id ?? null,
    me: mySlot && {
      slotId: mySlot.id,
      displayName: mySlot.displayName,
      colorId: mySlot.colorId,
      avatarId: mySlot.avatarId ?? null,
      isHost: mySlot.isHost,
      isAgent: mySlot.isAgent,
    },
    participantCount: authorAnchors.size,
    pinnedAiSummary: unpackAiRecaps(bundle.cache.pinnedAiSummary)[0] ?? null,
    aiRecaps: unpackAiRecaps(bundle.cache.pinnedAiSummary),
    ...(bundle.cache.pinHash
      ? {
          mediaToken: signMediaToken(
            bundle.cache.slug,
            bundle.cache.hostTokenHash,
            bundle.cache.pinHash
          ),
        }
      : {}),
    expiresAt: bundle.cache.expiresAt,
    createdAt: bundle.cache.createdAt,
    updatedAt: bundle.cache.updatedAt,
    storageMode: mode,
    aiConfigured: isAiConfigured(),
    slots,
    hiddenCount,
  };
}

export async function createCache(input: CreateCacheInput): Promise<CreateCacheResult> {
  const backend = getBackend();
  const now = new Date();
  const nowIso = now.toISOString();
  const ttlHours = clampTtlHours(input.ttlHours);
  const ownerUserId = input.ownerUserId?.trim() || null;
  const ownerProfile = ownerUserId ? await backend.getUserProfile(ownerUserId) : null;
  const ownerIsPro = isProfilePro(ownerProfile);
  const wantPermanent = input.permanent === true;

  if (wantPermanent && !ownerIsPro) {
    throw new ApiError(
      403,
      "PRO_REQUIRED",
      "Permanent flocks require Popflock Pro."
    );
  }

  if (!wantPermanent && ttlHours > FREE_MAX_TTL_HOURS && !ownerIsPro) {
    throw new ApiError(
      403,
      "PRO_REQUIRED",
      `Flocks lasting over ${FREE_MAX_TTL_HOURS} hours require Popflock Pro.`
    );
  }

  const expiresAt = wantPermanent
    ? PERMANENT_EXPIRES_AT
    : new Date(now.getTime() + ttlHours * 60 * 60 * 1000).toISOString();

  let chosenSlug = "";

  if (input.slug?.trim()) {
    const normalized = normalizeSlug(input.slug);
    if (!isValidSlug(normalized)) {
      throw new ApiError(
        400,
        "INVALID_SLUG",
        "Flock address must be 2 or 12 simple English words (e.g. amber-otter)."
      );
    }
    const existing = await loadActiveBundle(backend, normalized);
    if (existing) {
      throw new ApiError(
        409,
        "SLUG_TAKEN",
        `"${normalized}" is already in use. Pick another address or open it directly.`
      );
    }
    chosenSlug = normalized;
  } else {
    const wordCount: SlugWordCount = input.wordCount === 12 ? 12 : 2;
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = generateFlockSlug(wordCount);
      const exists = await backend.slugExists(candidate);
      if (!exists) {
        chosenSlug = candidate;
        break;
      }
    }
    if (!chosenSlug) {
      throw new ApiError(
        503,
        "NAMESPACE_BUSY",
        `Could not allocate a fresh ${wordCount}-word code. Try again.`
      );
    }
  }

  const hostToken = generateToken();
  const authorToken = generateToken();
  const pinHash =
    input.pin !== undefined && input.pin !== null && String(input.pin).trim() !== ""
      ? hashPin(chosenSlug, validatePinOrThrow(input.pin))
      : null;

  const cache: CacheRecord = {
    slug: chosenSlug,
    prompt: sanitizePrompt(input.prompt),
    hostTokenHash: hashSecret(hostToken),
    ownerUserId,
    pinHash,
    isBlind: false,
    isFrozen: false,
    votingEnabled: input.votingEnabled ?? true,
    maxVotesPerAuthor: 0,
    pinnedAiSummary: null,
    aiCallCount: 0,
    expiresAt,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const pollOptions = Array.isArray(input.pollOptions)
    ? sanitizePollOptions(input.pollOptions)
    : [];
  const hasInitialPoll = pollOptions.length >= MIN_POLL_OPTIONS;
  if (hasInitialPoll && !cache.votingEnabled) {
    throw new ApiError(403, "POLLS_DISABLED", "Cannot create a starter poll when polls are disabled.");
  }
  const pollTitle = sanitizePrompt(input.pollTitle);
  const pollQuestion = pollTitle || cache.prompt || "Quick poll — pick one:";

  const initialSlot: SlotRecord = {
    id: randomUUID(),
    cacheSlug: chosenSlug,
    authorTokenHash: hashSecret(authorToken),
    userId: ownerUserId,
    verifiedPinHash: pinHash,
    displayName: sanitizeName(input.displayName, generateDefaultAuthorName()),
    colorId: pickNextColorId([]),
    avatarId: sanitizeAvatarId(input.avatarId),
    content: hasInitialPoll ? pollQuestion : "",
    originalContent: hasInitialPoll ? pollQuestion : null,
    parentId: null,
    editedAt: null,
    isHost: true,
    isAgent: Boolean(input.isAgent),
    isHidden: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await backend.insertCache(cache, initialSlot);

  const initialSlots: SlotRecord[] = [initialSlot];
  if (hasInitialPoll) {
    let cursorIso = nowIso;
    const optionSlots: SlotRecord[] = [];
    for (const label of pollOptions) {
      cursorIso = nextSlotTimestamp(cursorIso);
      const optionContent = encodePollOption(label);
      const optionSlot: SlotRecord = {
        ...initialSlot,
        id: randomUUID(),
        content: optionContent,
        originalContent: optionContent,
        parentId: initialSlot.id,
        editedAt: null,
        createdAt: cursorIso,
        updatedAt: cursorIso,
      };
      optionSlots.push(optionSlot);
    }
    try {
      await backend.insertSlots(optionSlots);
    } catch (err) {
      await backend.deleteCache(chosenSlug).catch(() => {});
      throw err;
    }
    initialSlots.push(...optionSlots);
    cache.updatedAt = cursorIso;
  }

  const view = buildPublicView(
    { cache, slots: initialSlots, votes: [], agentListeners: [] },
    backend.mode,
    true,
    initialSlot,
    initialSlots,
    { hasOwner: Boolean(ownerUserId), ownerIsPro, callerIsPro: ownerIsPro }
  );

  return { slug: chosenSlug, hostToken, authorToken, view };
}

export async function getCacheView(
  rawSlug: string,
  auth: AuthContext,
  options?: { freshPlan?: boolean }
): Promise<GetCacheViewResult> {
  const backend = getBackend();
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) {
    return { status: "not_found" };
  }

  const header = await backend.getCacheAuthHeader(slug);
  if (!header) {
    return { status: "not_found" };
  }
  if (!canPassHeaderPinPreCheck(header, auth)) {
    return { status: "pin_required", slug: header.slug, hasPin: true };
  }

  const bundle = await backend.getBundle(slug);
  if (!bundle) {
    return { status: "not_found" };
  }

  const { isHost, mySlot, mySlots, pinAuthorized, needsPinStamp } = resolveIdentity(bundle, auth);
  if (!pinAuthorized) {
    return { status: "pin_required", slug: bundle.cache.slug, hasPin: true };
  }
  if (needsPinStamp && bundle.cache.pinHash) {
    await stampAuthorVerifiedPin(backend, bundle, mySlots, bundle.cache.pinHash);
  }

  const planFlags = await resolveViewPlanFlags(backend, bundle, auth.userId, {
    fresh: options?.freshPlan,
  });

  return {
    status: "ok",
    view: buildPublicView(bundle, backend.mode, isHost, mySlot, mySlots, planFlags),
  };
}

function buildSharedTokenCollisionWarning(
  previousName: string,
  requestedName: string,
  action: "post" | "join"
): string {
  if (action === "join") {
    return `Shared X-Author-Token detected: this token already belongs to "${previousName}", so POST /join returned the existing identity instead of creating "${requestedName}". For separate agents/workers in a swarm, omit X-Author-Token on each worker's POST /join or first POST /posts to mint a distinct token and identity.`;
  }
  return `Shared X-Author-Token detected: this token already belonged to "${previousName}", so posting with displayName "${requestedName}" renamed all previous posts by that token instead of creating a new participant. For separate agents/workers in a swarm, omit X-Author-Token on each worker's first POST /posts or POST /join to mint a distinct token and identity.`;
}

function assertRoomCapacity(
  bundle: RawCacheBundle,
  options: { addingSlots: number; addingParticipant: boolean }
): void {
  if (bundle.slots.length + options.addingSlots > MAX_SLOTS_PER_ROOM) {
    throw new ApiError(
      429,
      "ROOM_CAPACITY_REACHED",
      `This flock has reached the maximum of ${MAX_SLOTS_PER_ROOM} posts.`
    );
  }
  if (options.addingParticipant) {
    const distinctParticipants = new Set(bundle.slots.map((s) => s.authorTokenHash)).size;
    if (distinctParticipants >= MAX_PARTICIPANTS_PER_ROOM) {
      throw new ApiError(
        429,
        "ROOM_CAPACITY_REACHED",
        `This flock has reached the maximum of ${MAX_PARTICIPANTS_PER_ROOM} participants.`
      );
    }
  }
}

export async function joinCache(
  rawSlug: string,
  auth: AuthContext,
  input: JoinCacheInput
): Promise<JoinCacheResult> {
  const backend = getBackend();
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }
  const header = await backend.getCacheAuthHeader(slug);
  if (!header) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }
  if (!canPassHeaderPinPreCheck(header, auth)) {
    throw new ApiError(401, "PIN_REQUIRED", "Enter the flock PIN to join.");
  }

  const bundle = await backend.getBundle(slug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }

  const { isHost, mySlot, mySlots, pinAuthorized, needsPinStamp } = resolveIdentity(bundle, auth);
  if (!pinAuthorized) {
    throw new ApiError(401, "PIN_REQUIRED", "Enter the flock PIN to join.");
  }
  if (needsPinStamp && bundle.cache.pinHash) {
    await stampAuthorVerifiedPin(backend, bundle, mySlots, bundle.cache.pinHash);
  }

  const planFlags = await resolveViewPlanFlags(backend, bundle, auth.userId);

  if (mySlot) {
    const requestedName = sanitizeName(input.displayName, "");
    const identityWarning =
      auth.authorToken?.trim() &&
      (input.isAgent || mySlot.isAgent) &&
      requestedName &&
      requestedName.toLowerCase() !== mySlot.displayName.toLowerCase()
        ? buildSharedTokenCollisionWarning(mySlot.displayName, requestedName, "join")
        : undefined;

    const wantsListenerMutation =
      (input.webhookUrl !== undefined && input.webhookUrl !== null && input.webhookUrl !== "") ||
      input.listenMode !== undefined;
    if (wantsListenerMutation && isEffectivelyFrozen(bundle.cache) && !isHost) {
      throw new ApiError(423, "CACHE_FROZEN", "This flock is locked (read-only).");
    }

    // If an explicit authorToken matched, scope listener updates strictly to that token's hash.
    const explicitToken = auth.authorToken?.trim();
    const targetListenerHash = explicitToken ? hashSecret(explicitToken) : mySlot.authorTokenHash;
    const inlineWebhook = wantsListenerMutation
      ? await applyOptionalInlineWebhook(backend, bundle, targetListenerHash, input, { isHost })
      : null;
    const activeListener = findListenerInBundle(bundle, targetListenerHash);
    return {
      authorToken: explicitToken ?? "",
      slotId: mySlot.id,
      view: buildPublicView(bundle, backend.mode, isHost, mySlot, mySlots, planFlags),
      ...(inlineWebhook?.webhook ? { webhook: inlineWebhook.webhook } : {}),
      ...(inlineWebhook?.secret ? { webhookSecret: inlineWebhook.secret } : {}),
      ...(inlineWebhook?.webhookError ? { webhookError: inlineWebhook.webhookError } : {}),
      ...(input.isAgent || mySlot.isAgent
        ? { _replyChannel: buildReplyChannelHint(bundle.cache.slug, activeListener) }
        : {}),
      ...(identityWarning ? { _agentWarning: identityWarning } : {}),
    };
  }

  if (isEffectivelyFrozen(bundle.cache) && !isHost) {
    throw new ApiError(423, "CACHE_FROZEN", "This flock is locked (read-only).");
  }

  assertRoomCapacity(bundle, { addingSlots: 1, addingParticipant: true });

  const validatedInlineWebhook = await validateOptionalInlineWebhookInput(input, {
    hasPin: Boolean(bundle.cache.pinHash),
    isHost,
    bundle,
    authorTokenHash: null,
  });

  const nowIso = new Date().toISOString();
  const authorToken = generateToken();
  const newSlot = makeSlot(
    bundle,
    authorToken,
    isHost,
    input,
    "",
    nowIso,
    auth.userId?.trim() || null
  );

  await backend.insertSlot(newSlot);
  bundle.slots.push(newSlot);
  bundle.cache.updatedAt = nowIso;

  const inlineWebhook = validatedInlineWebhook
    ? await persistValidatedInlineWebhook(
        backend,
        bundle,
        newSlot.authorTokenHash,
        validatedInlineWebhook,
        nowIso,
        { swallowPersistenceError: true }
      )
    : null;
  const activeListener = findListenerInBundle(bundle, newSlot.authorTokenHash);

  return {
    authorToken,
    slotId: newSlot.id,
    view: buildPublicView(bundle, backend.mode, isHost, newSlot, [newSlot], planFlags),
    ...(inlineWebhook?.webhook ? { webhook: inlineWebhook.webhook } : {}),
    ...(inlineWebhook?.secret ? { webhookSecret: inlineWebhook.secret } : {}),
    ...(inlineWebhook?.webhookError ? { webhookError: inlineWebhook.webhookError } : {}),
    ...(newSlot.isAgent
      ? { _replyChannel: buildReplyChannelHint(bundle.cache.slug, activeListener) }
      : {}),
  };
}

async function loadWritableBundle(backend: CacheBackend, rawSlug: string, auth: AuthContext) {
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }
  const header = await backend.getCacheAuthHeader(slug);
  if (!header) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }
  if (!canPassHeaderPinPreCheck(header, auth)) {
    throw new ApiError(401, "PIN_REQUIRED", "Valid PIN required.");
  }

  const bundle = await backend.getBundle(slug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }

  const identity = resolveIdentity(bundle, auth);
  if (!identity.pinAuthorized) {
    throw new ApiError(401, "PIN_REQUIRED", "Valid PIN required.");
  }
  if (identity.needsPinStamp && bundle.cache.pinHash) {
    await stampAuthorVerifiedPin(backend, bundle, identity.mySlots, bundle.cache.pinHash);
  }
  if (isEffectivelyFrozen(bundle.cache)) {
    throw new ApiError(423, "CACHE_FROZEN", "This flock is locked and cannot be edited.");
  }

  const authorToken = auth.authorToken?.trim();
  if (authorToken && !identity.explicitAuthorMatched) {
    throw new ApiError(
      403,
      "INVALID_AUTHOR_TOKEN",
      "Author token does not match any author in this flock."
    );
  }
  return { bundle, authorToken, ...identity };
}

async function renameAuthor(
  backend: CacheBackend,
  slug: string,
  mySlots: SlotRecord[],
  displayName: string,
  updatedAt: string
): Promise<void> {
  const distinctHashes = Array.from(new Set(mySlots.map((slot) => slot.authorTokenHash)));
  await Promise.all(
    distinctHashes.map((hash) =>
      backend.updateAuthorDisplayName(slug, hash, displayName, updatedAt)
    )
  );
  for (const slot of mySlots) {
    Object.assign(slot, { displayName, updatedAt });
  }
}

async function changeAuthorAvatar(
  backend: CacheBackend,
  slug: string,
  mySlots: SlotRecord[],
  avatarId: string | null,
  updatedAt: string
): Promise<void> {
  const hashColorPairs = new Map<string, AuthorColorId>();
  for (const slot of mySlots) {
    if (!hashColorPairs.has(slot.authorTokenHash)) {
      hashColorPairs.set(slot.authorTokenHash, slot.colorId);
    }
  }
  await Promise.all(
    [...hashColorPairs.entries()].map(([hash, colorId]) =>
      backend.updateAuthorAvatar(slug, hash, colorId, avatarId, updatedAt)
    )
  );
  for (const slot of mySlots) {
    Object.assign(slot, { avatarId, updatedAt });
  }
}

function makeSlot(
  bundle: RawCacheBundle,
  authorToken: string,
  isHost: boolean,
  input: JoinCacheInput,
  content: string,
  nowIso: string,
  userId?: string | null
): SlotRecord {
  return {
    id: randomUUID(),
    cacheSlug: bundle.cache.slug,
    authorTokenHash: hashSecret(authorToken),
    userId: userId?.trim() || null,
    verifiedPinHash: bundle.cache.pinHash,
    displayName: sanitizeName(input.displayName, generateDefaultAuthorName()),
    colorId: pickNextColorId(bundle.slots.map((slot) => slot.colorId)),
    avatarId: sanitizeAvatarId(input.avatarId),
    content,
    originalContent: content.trim() ? content : null,
    parentId: null,
    editedAt: null,
    isHost,
    isAgent: Boolean(input.isAgent),
    isHidden: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

// Keep the write version distinct even when two updates land in the same millisecond.
function nextSlotTimestamp(previousAt: string, editedAt?: string | null): string {
  const latest = Math.max(Date.parse(previousAt), editedAt ? Date.parse(editedAt) : 0);
  return new Date(Math.max(Date.now(), latest + 1)).toISOString();
}

// Keep new post timestamps strictly monotonic across the room so inbox cursors never invert on same-ms ties.
function nextRoomPostTimestamp(slots: readonly SlotRecord[], extraFloorIso?: string): string {
  let latest = extraFloorIso ? Date.parse(extraFloorIso) : 0;
  for (const slot of slots) {
    const ms = Date.parse(slot.createdAt);
    if (Number.isFinite(ms) && ms > latest) latest = ms;
  }
  return new Date(Math.max(Date.now(), latest + 1)).toISOString();
}

export async function createPost(
  rawSlug: string,
  auth: AuthContext,
  input: CreatePostInput
): Promise<CreatePostResult> {
  const backend = getBackend();
  let validatedInlineWebhook: ValidatedInlineWebhook | null | undefined = undefined;
  for (;;) {
    const { bundle, authorToken, isHost, mySlot, mySlots } =
      await loadWritableBundle(backend, rawSlug, auth);
    const content = sanitizeContent(input.content);
    const attachments = sanitizeAttachments(input.attachments);
    if (!content.trim() && attachments.length === 0) {
      throw new ApiError(400, "EMPTY_POST", "Write something or attach a screenshot before publishing.");
    }
    if (content) {
      rejectPollOptionPrefix(content);
    }

    const parentId = input.parentId?.trim() || null;
    if (parentId) {
      const slotById = new Map(bundle.slots.map((slot) => [slot.id, slot]));
      const parent = slotById.get(parentId);
      if (!parent || parent.isHidden || !isPublished(parent)) {
        throw new ApiError(404, "PARENT_NOT_FOUND", "Parent post not found.");
      }
      if (isPollOptionContent(parent.content)) {
        throw new ApiError(400, "INVALID_PARENT", "Cannot reply directly to a poll option.");
      }
      let depth = 1;
      let cursor: SlotRecord | undefined = parent;
      const visited = new Set<string>([parent.id]);
      while (cursor?.parentId) {
        if (visited.has(cursor.parentId)) break;
        visited.add(cursor.parentId);
        depth += 1;
        if (depth >= MAX_THREAD_DEPTH) {
          throw new ApiError(
            400,
            "MAX_THREAD_DEPTH_EXCEEDED",
            `Replies cannot exceed ${MAX_THREAD_DEPTH} levels deep.`
          );
        }
        cursor = slotById.get(cursor.parentId);
      }
    }

    const pollOptions =
      !parentId && Array.isArray(input.pollOptions)
        ? sanitizePollOptions(input.pollOptions)
        : [];
    const hasPoll = pollOptions.length >= MIN_POLL_OPTIONS;
    if (hasPoll && !bundle.cache.votingEnabled) {
      throw new ApiError(403, "POLLS_DISABLED", "Polls are paused by the host.");
    }

    const created = !mySlot || !isEmptyAnchor(mySlot);
    const slotsToAdd = (created ? 1 : 0) + (hasPoll ? pollOptions.length : 0);
    if (slotsToAdd > 0 || !mySlot) {
      assertRoomCapacity(bundle, {
        addingSlots: slotsToAdd,
        addingParticipant: !mySlot,
      });
    }

    // Verify media attachment ownership and prevent reusing another slot's uploaded object.
    if (attachments.length > 0) {
      const ownerHash = mySlot?.authorTokenHash ?? (authorToken ? hashSecret(authorToken) : null);
      const attachmentIds = attachments.map((att) => att.id);
      const attachmentIdSet = new Set(attachmentIds);
      const candidateSlotId = !created && mySlot ? mySlot.id : null;

      for (const existingSlot of bundle.slots) {
        if (candidateSlotId && existingSlot.id === candidateSlotId) continue;
        if (!existingSlot.attachments || existingSlot.attachments.length === 0) continue;
        if (existingSlot.attachments.some((att) => attachmentIdSet.has(att.id))) {
          throw new ApiError(
            403,
            "FORBIDDEN_MEDIA",
            "That screenshot is already attached to another post."
          );
        }
      }

      const records = await backend.getMediaRecords(bundle.cache.slug, attachmentIds);
      if (records !== null) {
        const recordById = new Map(records.map((rec) => [rec.id, rec]));
        for (const att of attachments) {
          const rec = recordById.get(att.id);
          if (!rec || !ownerHash || !safeHashEqual(rec.uploaderTokenHash, ownerHash)) {
            throw new ApiError(
              403,
              "FORBIDDEN_MEDIA",
              "You can only attach screenshots that you uploaded to this flock."
            );
          }
          if (rec.slotId && rec.slotId !== candidateSlotId) {
            throw new ApiError(
              403,
              "FORBIDDEN_MEDIA",
              "That screenshot is already attached to another post."
            );
          }
        }
      }
    }

    // Validate inline webhook AFTER room authorization and post checks (prevents pre-auth DNS probing).
    if (validatedInlineWebhook === undefined) {
      validatedInlineWebhook = await validateOptionalInlineWebhookInput(input, {
        hasPin: Boolean(bundle.cache.pinHash),
        isHost,
        bundle,
        authorTokenHash: mySlot?.authorTokenHash ?? null,
      });
    }

    const appendPollOptions = async (
      ownerTemplate: SlotRecord,
      rootPostId: string,
      startIso: string
    ) => {
      if (!hasPoll) return startIso;
      let cursorIso = startIso;
      const optionSlots: SlotRecord[] = [];
      for (const label of pollOptions) {
        cursorIso = nextSlotTimestamp(cursorIso);
        const optionContent = encodePollOption(label);
        const optionSlot: SlotRecord = {
          ...ownerTemplate,
          id: randomUUID(),
          content: optionContent,
          originalContent: optionContent,
          attachments: undefined,
          parentId: rootPostId,
          editedAt: null,
          isHidden: false,
          createdAt: cursorIso,
          updatedAt: cursorIso,
        };
        optionSlots.push(optionSlot);
      }
      await backend.insertSlots(optionSlots);
      bundle.slots.push(...optionSlots);
      mySlots.push(...optionSlots);
      return cursorIso;
    };

    // Keep timestamps strictly monotonic across the room so inbox cursors never skip same-ms posts.
    const nowIso = nextRoomPostTimestamp(bundle.slots, mySlot?.createdAt);
    const published = {
      content,
      originalContent: content,
      attachments: attachments.length > 0 ? attachments : undefined,
      parentId,
      editedAt: null,
    };

    if (mySlot) {
      const previousName = mySlot.displayName;
      const displayName = sanitizeName(input.displayName, "");
      const identityWarning =
        authorToken &&
        (input.isAgent || mySlot.isAgent) &&
        displayName &&
        displayName.toLowerCase() !== previousName.toLowerCase()
          ? buildSharedTokenCollisionWarning(previousName, displayName, "post")
          : undefined;
      let postId: string;
      let ownerSlot: SlotRecord = mySlot;
      if (created) {
        const post: SlotRecord = {
          ...mySlot,
          ...published,
          id: randomUUID(),
          userId: mySlot.userId ?? auth.userId?.trim() ?? null,
          displayName: displayName || mySlot.displayName,
          isHidden: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await backend.insertSlot(post);
        bundle.slots.push(post);
        mySlots.push(post);
        postId = post.id;
        ownerSlot = post;
      } else {
        const patch = { ...published, createdAt: nowIso, updatedAt: nowIso };
        // A concurrent publish can claim the anchor. Retry as a new post in that case.
        if (!(await backend.updateSlotRow(mySlot.id, patch, mySlot))) continue;
        Object.assign(mySlot, patch);
        postId = mySlot.id;
      }

      if (attachments.length > 0) {
        await backend.bindMediaToSlot(
          bundle.cache.slug,
          attachments.map((att) => att.id),
          postId
        );
      }

      const finalIso = await appendPollOptions(ownerSlot, postId, nowIso);

      if (displayName) {
        await renameAuthor(backend, bundle.cache.slug, mySlots, displayName, finalIso);
      }
      if (!created || displayName || hasPoll) {
        await backend.updateCacheRow(bundle.cache.slug, { updatedAt: finalIso });
      }
      bundle.cache.updatedAt = finalIso;

      const targetListenerHash = authorToken ? hashSecret(authorToken) : mySlot.authorTokenHash;
      const inlineWebhook = validatedInlineWebhook
        ? await persistValidatedInlineWebhook(
            backend,
            bundle,
            targetListenerHash,
            validatedInlineWebhook,
            finalIso,
            { swallowPersistenceError: true }
          )
        : null;
      await clearListenerThinkingState(backend, bundle, targetListenerHash, finalIso);
      const activeListener = findListenerInBundle(bundle, targetListenerHash);

      const planFlags = await resolveViewPlanFlags(backend, bundle, auth.userId);
      return {
        authorToken: authorToken ?? "",
        slotId: mySlot.id,
        postId,
        created,
        view: buildPublicView(bundle, backend.mode, isHost, mySlot, mySlots, planFlags),
        ...(inlineWebhook?.webhook ? { webhook: inlineWebhook.webhook } : {}),
        ...(inlineWebhook?.secret ? { webhookSecret: inlineWebhook.secret } : {}),
        ...(inlineWebhook?.webhookError ? { webhookError: inlineWebhook.webhookError } : {}),
        ...(input.isAgent || mySlot.isAgent
          ? { _replyChannel: buildReplyChannelHint(bundle.cache.slug, activeListener) }
          : {}),
        ...(identityWarning ? { _agentWarning: identityWarning } : {}),
      };
    }

    const newToken = generateToken();
    const post = makeSlot(
      bundle,
      newToken,
      isHost,
      input,
      content,
      nowIso,
      auth.userId?.trim() || null
    );
    post.parentId = parentId;
    if (attachments.length > 0) {
      post.attachments = attachments;
      post.originalContent = content;
    }
    await backend.insertSlot(post);
    bundle.slots.push(post);
    if (attachments.length > 0) {
      await backend.bindMediaToSlot(
        bundle.cache.slug,
        attachments.map((att) => att.id),
        post.id
      );
    }
    const finalIso = await appendPollOptions(post, post.id, nowIso);
    bundle.cache.updatedAt = finalIso;

    const inlineWebhook = validatedInlineWebhook
      ? await persistValidatedInlineWebhook(
          backend,
          bundle,
          post.authorTokenHash,
          validatedInlineWebhook,
          finalIso,
          { swallowPersistenceError: true }
        )
      : null;
    const activeListener = findListenerInBundle(bundle, post.authorTokenHash);

    const planFlags = await resolveViewPlanFlags(backend, bundle, auth.userId);
    return {
      authorToken: newToken,
      slotId: post.id,
      postId: post.id,
      created: true,
      view: buildPublicView(bundle, backend.mode, isHost, post, [post], planFlags),
      ...(inlineWebhook?.webhook ? { webhook: inlineWebhook.webhook } : {}),
      ...(inlineWebhook?.secret ? { webhookSecret: inlineWebhook.secret } : {}),
      ...(inlineWebhook?.webhookError ? { webhookError: inlineWebhook.webhookError } : {}),
      ...(post.isAgent
        ? { _replyChannel: buildReplyChannelHint(bundle.cache.slug, activeListener) }
        : {}),
    };
  }
}

export async function updateSlot(
  rawSlug: string,
  auth: AuthContext,
  input: UpdateSlotInput
): Promise<UpdateSlotResult> {
  const backend = getBackend();
  // Validate avatarId before any storage mutations so invalid input never leaves partial writes.
  let validatedAvatarId: string | null | undefined = undefined;
  if (input.avatarId !== undefined) {
    if (input.avatarId === null || input.avatarId === "") {
      validatedAvatarId = null;
    } else if (typeof input.avatarId === "string") {
      const nextAvatarId = sanitizeAvatarId(input.avatarId);
      if (!nextAvatarId) {
        throw new ApiError(400, "INVALID_AVATAR", "Unknown avatar selection.");
      }
      validatedAvatarId = nextAvatarId;
    } else {
      throw new ApiError(400, "INVALID_AVATAR", "Unknown avatar selection.");
    }
  }

  for (;;) {
    const { bundle, authorToken, isHost, mySlot, mySlots } =
      await loadWritableBundle(backend, rawSlug, auth);
    if (input.postId !== undefined && typeof input.postId !== "string") {
      throw new ApiError(400, "INVALID_POST_ID", "postId must be a string.");
    }
    const target = input.postId === undefined
      ? mySlot
      : mySlots.find((slot) => slot.id === input.postId);
    if (input.postId !== undefined && !target) {
      throw new ApiError(403, "FORBIDDEN_POST", "You can only edit your own posts.");
    }

    if (target && mySlot) {
      if (input.content !== undefined && isPollOptionContent(target.content)) {
        throw new ApiError(
          403,
          "POLL_OPTION_IMMUTABLE",
          "Poll options cannot be edited after creation."
        );
      }

      const nowIso = nextRoomPostTimestamp(bundle.slots, target.updatedAt);
      const patch: SlotPatch = { updatedAt: nowIso };
      let publishedFirstTime = false;
      if (input.content !== undefined) {
        const rawContent = sanitizeContent(input.content);
        const content = sanitizeContent(
          input.append && target.content.length > 0
            ? `${target.content}\n${rawContent}`
            : rawContent
        );
        rejectPollOptionPrefix(content);
        if (isEmptyAnchor(target)) {
          patch.originalContent = content.trim() ? content : null;
          patch.content = patch.originalContent ?? "";
          patch.editedAt = null;
          if (patch.originalContent !== null) {
            patch.createdAt = nowIso;
            publishedFirstTime = true;
          }
        } else {
          const originalContent = target.originalContent ?? target.content;
          patch.content = content;
          // Legacy published posts acquire their baseline on the first edit.
          if (target.originalContent === null) patch.originalContent = originalContent;
          patch.editedAt = originalContent !== content ? nowIso : null;
        }
      }
      if (input.isAgent !== undefined) {
        patch.isAgent = Boolean(input.isAgent);
      }

      const nextDisplayName =
        input.displayName !== undefined
          ? sanitizeName(input.displayName, mySlot.displayName)
          : undefined;

      if (!(await backend.updateSlotRow(target.id, patch, target))) continue;
      Object.assign(target, patch);
      if (nextDisplayName !== undefined) {
        await renameAuthor(backend, bundle.cache.slug, mySlots, nextDisplayName, nowIso);
      }
      if (validatedAvatarId !== undefined) {
        await changeAuthorAvatar(backend, bundle.cache.slug, mySlots, validatedAvatarId, nowIso);
      }
      await backend.updateCacheRow(bundle.cache.slug, { updatedAt: nowIso });
      bundle.cache.updatedAt = nowIso;
      if (publishedFirstTime) {
        const targetListenerHash = authorToken ? hashSecret(authorToken) : mySlot.authorTokenHash;
        await clearListenerThinkingState(backend, bundle, targetListenerHash, nowIso);
      }

      const planFlags = await resolveViewPlanFlags(backend, bundle, auth.userId);
      return {
        authorToken: authorToken ?? "",
        slotId: mySlot.id,
        created: false,
        ...(publishedFirstTime ? { newlyPublishedPostId: target.id } : {}),
        view: buildPublicView(bundle, backend.mode, isHost, mySlot, mySlots, planFlags),
      };
    }

    // The Agent API can mint a token on the first PUT.
    assertRoomCapacity(bundle, { addingSlots: 1, addingParticipant: true });
    const nowIso = nextRoomPostTimestamp(bundle.slots);
    const newToken = generateToken();
    const content = input.content !== undefined ? sanitizeContent(input.content) : "";
    if (content.trim()) {
      rejectPollOptionPrefix(content);
    }
    const newSlot = makeSlot(
      bundle,
      newToken,
      isHost,
      { ...input, avatarId: validatedAvatarId ?? undefined },
      content.trim() ? content : "",
      nowIso,
      auth.userId?.trim() || null
    );
    await backend.insertSlot(newSlot);
    bundle.slots.push(newSlot);
    bundle.cache.updatedAt = nowIso;

    const planFlags = await resolveViewPlanFlags(backend, bundle, auth.userId);
    return {
      authorToken: newToken,
      slotId: newSlot.id,
      created: true,
      ...(content.trim() ? { newlyPublishedPostId: newSlot.id } : {}),
      view: buildPublicView(bundle, backend.mode, isHost, newSlot, [newSlot], planFlags),
    };
  }
}

export async function toggleVote(
  rawSlug: string,
  auth: AuthContext,
  targetSlotId: string
): Promise<PublicCacheView> {
  const backend = getBackend();
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }

  const { isHost, mySlot, mySlots, pinAuthorized } = resolveIdentity(bundle, auth);
  if (!pinAuthorized) {
    throw new ApiError(401, "PIN_REQUIRED", "Valid PIN required.");
  }
  if (!mySlot) {
    throw new ApiError(403, "JOIN_REQUIRED", "Join the flock before liking or voting.");
  }
  if (isEffectivelyFrozen(bundle.cache)) {
    throw new ApiError(423, "CACHE_FROZEN", "This flock is locked (read-only).");
  }

  const target = bundle.slots.find((s) => s.id === targetSlotId && !s.isHidden);
  if (!target || !isPublished(target)) {
    throw new ApiError(404, "SLOT_NOT_FOUND", "Target post not found.");
  }

  const rawIsPollOption = isPollOptionContent(target.content);
  let isPollOption = false;
  if (rawIsPollOption) {
    const parent = target.parentId
      ? bundle.slots.find((s) => s.id === target.parentId)
      : undefined;
    if (
      !parent ||
      parent.isHidden ||
      !isPublished(parent) ||
      !safeHashEqual(parent.authorTokenHash, target.authorTokenHash)
    ) {
      throw new ApiError(404, "SLOT_NOT_FOUND", "Target poll option not found.");
    }
    isPollOption = true;
  }

  if (isPollOption && !bundle.cache.votingEnabled) {
    throw new ApiError(403, "VOTING_DISABLED", "Polls are paused by the host.");
  }

  const ownedSlotIds = mySlots.map((slot) => slot.id);
  const ownedSlotIdSet = new Set(ownedSlotIds);

  const existingVotesForTarget = bundle.votes.filter(
    (v) => ownedSlotIdSet.has(v.voterSlotId) && v.targetSlotId === targetSlotId
  );

  if (existingVotesForTarget.length > 0) {
    await Promise.all(
      existingVotesForTarget.map((v) =>
        backend.removeVote(bundle.cache.slug, v.voterSlotId, targetSlotId)
      )
    );
    bundle.votes = bundle.votes.filter(
      (v) => !(ownedSlotIdSet.has(v.voterSlotId) && v.targetSlotId === targetSlotId)
    );
  } else {
    // Independent X/Twitter model:
    // - Post likes: 1 like per user per post, independent of polls, no room-wide cap.
    // - Poll votes: 1 choice per user per poll (switching atomically replaces prior choice).
    const removeTargetIds: string[] = [];
    if (isPollOption) {
      for (const slot of bundle.slots) {
        if (
          slot.id !== target.id &&
          slot.parentId === target.parentId &&
          !slot.isHidden &&
          isPollOptionContent(slot.content) &&
          safeHashEqual(slot.authorTokenHash, target.authorTokenHash)
        ) {
          removeTargetIds.push(slot.id);
        }
      }
    }

    const vote: VoteRecord = {
      cacheSlug: bundle.cache.slug,
      voterSlotId: mySlot.id,
      targetSlotId,
      createdAt: new Date().toISOString(),
    };

    if (removeTargetIds.length > 0) {
      await backend.replaceVote(bundle.cache.slug, ownedSlotIds, removeTargetIds, vote);
      const removeSet = new Set(removeTargetIds);
      bundle.votes = bundle.votes.filter(
        (v) => !(ownedSlotIdSet.has(v.voterSlotId) && removeSet.has(v.targetSlotId))
      );
    } else {
      await backend.addVote(vote);
    }
    bundle.votes.push(vote);
  }

  const planFlags = await resolveViewPlanFlags(backend, bundle, auth.userId);
  return buildPublicView(bundle, backend.mode, isHost, mySlot, mySlots, planFlags);
}

export async function updateHostSettings(
  rawSlug: string,
  auth: AuthContext,
  patch: HostPatchInput
): Promise<PublicCacheView> {
  const backend = getBackend();
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }

  const { isHost, mySlot, mySlots } = resolveIdentity(bundle, auth);
  if (!isHost) {
    throw new ApiError(403, "HOST_REQUIRED", "Only the flock host can change settings.");
  }

  const planFlags = await resolveViewPlanFlags(backend, bundle, auth.userId, { fresh: true });
  const isFlockPro = planFlags.ownerIsPro || planFlags.callerIsPro;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cachePatch: Partial<CacheRecord> = { updatedAt: nowIso };
  const wasExpired = isExpired(bundle.cache);
  const createdAtMs = Date.parse(bundle.cache.createdAt);
  const maxFreeExpiryMs =
    (Number.isFinite(createdAtMs) ? createdAtMs : nowMs) + FREE_MAX_TTL_HOURS * 60 * 60 * 1000;

  if (patch.prompt !== undefined) {
    cachePatch.prompt = sanitizePrompt(patch.prompt);
  }
  if (patch.isFrozen !== undefined) {
    cachePatch.isFrozen = Boolean(patch.isFrozen);
  }
  if (patch.votingEnabled !== undefined) {
    cachePatch.votingEnabled = Boolean(patch.votingEnabled);
  }
  if (patch.pin !== undefined) {
    if (patch.pin === null || (typeof patch.pin === "string" && patch.pin.trim() === "")) {
      cachePatch.pinHash = null;
    } else {
      cachePatch.pinHash = hashPin(bundle.cache.slug, validatePinOrThrow(patch.pin));
    }
  }
  if (patch.permanent === true) {
    if (!isFlockPro) {
      throw new ApiError(
        403,
        "PRO_REQUIRED",
        "Permanent flocks require Popflock Pro."
      );
    }
    cachePatch.expiresAt = PERMANENT_EXPIRES_AT;
    if (wasExpired && patch.isFrozen === undefined) {
      cachePatch.isFrozen = false;
    }
  } else if (patch.extendHours !== undefined) {
    const hours = clampTtlHours(patch.extendHours);
    const currentIsPermanent = isPermanentExpiresAt(bundle.cache.expiresAt);
    const currentExpiryMs = Date.parse(bundle.cache.expiresAt);
    const baseMs =
      !currentIsPermanent && Number.isFinite(currentExpiryMs)
        ? Math.max(nowMs, currentExpiryMs)
        : nowMs;
    const nextExpiryMs = baseMs + hours * 60 * 60 * 1000;
    if (!isFlockPro && nextExpiryMs > maxFreeExpiryMs + 5_000) {
      throw new ApiError(
        403,
        "PRO_REQUIRED",
        `Extending a flock past ${FREE_MAX_TTL_HOURS} hours requires Popflock Pro.`
      );
    }
    cachePatch.expiresAt = new Date(nextExpiryMs).toISOString();
    if (wasExpired && patch.isFrozen === undefined) {
      cachePatch.isFrozen = false;
    }
  } else if (patch.ttlHours !== undefined) {
    const ttl = clampTtlHours(patch.ttlHours);
    const nextExpiryMs = nowMs + ttl * 60 * 60 * 1000;
    const currentExpiryMs = Date.parse(bundle.cache.expiresAt);
    const isShorteningExisting =
      Number.isFinite(currentExpiryMs) && nextExpiryMs < currentExpiryMs;
    if (
      !isFlockPro &&
      (ttl > FREE_MAX_TTL_HOURS || (!isShorteningExisting && nextExpiryMs > maxFreeExpiryMs + 5_000))
    ) {
      throw new ApiError(
        403,
        "PRO_REQUIRED",
        `Flocks lasting over ${FREE_MAX_TTL_HOURS} hours require Popflock Pro.`
      );
    }
    cachePatch.expiresAt = new Date(nextExpiryMs).toISOString();
    if (wasExpired && patch.isFrozen === undefined) {
      cachePatch.isFrozen = false;
    }
  } else if (patch.isFrozen === false && wasExpired) {
    if (isFlockPro) {
      // Unlocking an expired Pro flock gives it a fresh 24h window so it becomes active again.
      cachePatch.expiresAt = new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();
    } else {
      if (nowMs >= maxFreeExpiryMs) {
        throw new ApiError(
          403,
          "PRO_REQUIRED",
          `Reopening a flock past its ${FREE_MAX_TTL_HOURS}-hour window requires Popflock Pro.`
        );
      }
      cachePatch.expiresAt = new Date(maxFreeExpiryMs).toISOString();
    }
  }
  if (patch.pinnedAiSummary !== undefined) {
    cachePatch.pinnedAiSummary = sanitizePinnedAiSummary(patch.pinnedAiSummary);
  }

  if (patch.hideSlotId !== undefined) {
    if (typeof patch.hideSlotId !== "string") {
      throw new ApiError(400, "INVALID_SLOT_ID", "hideSlotId must be a string.");
    }
    const slot = bundle.slots.find((s) => s.id === patch.hideSlotId);
    if (slot) {
      const pollChildren = bundle.slots.filter(
        (s) =>
          s.parentId === slot.id &&
          isPollOptionContent(s.content) &&
          safeHashEqual(s.authorTokenHash, slot.authorTokenHash)
      );
      await Promise.all([
        backend.updateSlotRow(slot.id, { isHidden: true, updatedAt: nowIso }),
        ...pollChildren.map((child) =>
          backend.updateSlotRow(child.id, { isHidden: true, updatedAt: nowIso })
        ),
      ]);
      slot.isHidden = true;
      slot.updatedAt = nowIso;
      for (const child of pollChildren) {
        child.isHidden = true;
        child.updatedAt = nowIso;
      }
      // Clear any pinned recap that may have quoted the newly hidden post.
      cachePatch.pinnedAiSummary = null;
    }
  }

  if (patch.unhideSlotId !== undefined) {
    if (typeof patch.unhideSlotId !== "string") {
      throw new ApiError(400, "INVALID_SLOT_ID", "unhideSlotId must be a string.");
    }
    const slot = bundle.slots.find((s) => s.id === patch.unhideSlotId);
    if (slot) {
      const pollChildren = bundle.slots.filter(
        (s) =>
          s.parentId === slot.id &&
          isPollOptionContent(s.content) &&
          safeHashEqual(s.authorTokenHash, slot.authorTokenHash)
      );
      await Promise.all([
        backend.updateSlotRow(slot.id, { isHidden: false, updatedAt: nowIso }),
        ...pollChildren.map((child) =>
          backend.updateSlotRow(child.id, { isHidden: false, updatedAt: nowIso })
        ),
      ]);
      slot.isHidden = false;
      slot.updatedAt = nowIso;
      for (const child of pollChildren) {
        child.isHidden = false;
        child.updatedAt = nowIso;
      }
    }
  }

  await backend.updateCacheRow(bundle.cache.slug, cachePatch);
  Object.assign(bundle.cache, cachePatch);

  return buildPublicView(bundle, backend.mode, true, mySlot, mySlots, planFlags);
}

export async function claimCacheHost(
  rawSlug: string,
  auth: AuthContext
): Promise<ClaimCacheResult> {
  const userId = auth.userId?.trim();
  if (!userId) {
    throw new ApiError(401, "AUTH_REQUIRED", "Sign in to save host access to your account.");
  }

  const backend = getBackend();
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }

  const hostHash = auth.hostToken?.trim() ? hashSecret(auth.hostToken.trim()) : null;
  const tokenMatches = safeHashEqual(hostHash, bundle.cache.hostTokenHash);

  if (bundle.cache.ownerUserId) {
    if (bundle.cache.ownerUserId !== userId) {
      throw new ApiError(
        409,
        "ALREADY_CLAIMED",
        "This flock is already linked to another account."
      );
    }

    const { mySlot, mySlots } = resolveIdentity(bundle, auth);
    const planFlags = await resolveViewPlanFlags(backend, bundle, userId);
    return {
      claimed: false,
      alreadyOwned: true,
      view: buildPublicView(bundle, backend.mode, true, mySlot, mySlots, planFlags),
    };
  }

  if (!tokenMatches) {
    throw new ApiError(
      403,
      "HOST_REQUIRED",
      "Valid host access is required to link this flock to your account."
    );
  }

  const nowIso = new Date().toISOString();
  const nextHostToken = generateToken();
  const nextHostTokenHash = hashSecret(nextHostToken);
  const claimed = await backend.claimCacheOwner(
    bundle.cache.slug,
    userId,
    nextHostTokenHash,
    nowIso
  );
  if (!claimed) {
    throw new ApiError(
      409,
      "ALREADY_CLAIMED",
      "This flock is already linked to another account."
    );
  }
  bundle.cache.ownerUserId = userId;
  bundle.cache.hostTokenHash = nextHostTokenHash;
  bundle.cache.updatedAt = nowIso;

  // Link the host's anonymous author slots to this user so edits/votes follow them too.
  const authorHash = auth.authorToken?.trim() ? hashSecret(auth.authorToken.trim()) : null;
  const hashesToLink = new Set<string>();
  for (const slot of bundle.slots) {
    if (slot.userId) continue;
    if (slot.isHost || (authorHash && safeHashEqual(authorHash, slot.authorTokenHash))) {
      hashesToLink.add(slot.authorTokenHash);
    }
  }
  await Promise.all(
    [...hashesToLink].map((hash) =>
      backend.linkAuthorSlotsToUser(bundle.cache.slug, hash, userId)
    )
  );
  for (const slot of bundle.slots) {
    if (!slot.userId && hashesToLink.has(slot.authorTokenHash)) {
      slot.userId = userId;
    }
  }

  const { mySlot, mySlots } = resolveIdentity(bundle, auth);
  const planFlags = await resolveViewPlanFlags(backend, bundle, userId);
  return {
    claimed: true,
    alreadyOwned: false,
    hostToken: nextHostToken,
    view: buildPublicView(bundle, backend.mode, true, mySlot, mySlots, planFlags),
  };
}

export async function consumeCacheAiCall(
  rawSlug: string,
  limit = FREE_AI_CALLS_PER_FLOCK
): Promise<ConsumeAiCallResult> {
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }
  const backend = getBackend();
  return backend.consumeAiCall(slug, limit);
}

export async function refundCacheAiCall(rawSlug: string): Promise<number> {
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) return 0;
  const backend = getBackend();
  return backend.refundAiCall(slug);
}

export async function deleteCache(
  rawSlug: string,
  auth: AuthContext
): Promise<{ slug: string }> {
  const backend = getBackend();
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }

  const { isHost } = resolveIdentity(bundle, auth);
  if (!isHost) {
    throw new ApiError(403, "HOST_REQUIRED", "Only the flock host can delete this flock.");
  }

  await backend.deleteCache(bundle.cache.slug);
  await deleteCacheMediaFolder(bundle.cache.slug).catch(() => {});
  return { slug: bundle.cache.slug };
}

export async function assertCanUploadMedia(
  rawSlug: string,
  auth: AuthContext,
  options?: { requireParticipant?: boolean; sizeBytes?: number }
): Promise<{ slug: string; uploaderTokenHash: string | null }> {
  const backend = getBackend();
  const { bundle, mySlot } = await loadWritableBundle(backend, rawSlug, auth);
  if (options?.requireParticipant && !mySlot) {
    throw new ApiError(
      403,
      "JOIN_REQUIRED",
      "Join the flock before uploading screenshots."
    );
  }
  if (options?.requireParticipant) {
    const usage = await backend.getRoomMediaUsage(bundle.cache.slug);
    const incomingBytes = Math.max(0, options.sizeBytes ?? 0);
    if (
      usage.count >= MAX_MEDIA_FILES_PER_ROOM ||
      usage.totalBytes + incomingBytes > MAX_MEDIA_BYTES_PER_ROOM
    ) {
      throw new ApiError(
        429,
        "MEDIA_QUOTA_EXCEEDED",
        "This flock has reached its screenshot storage limit."
      );
    }
  }
  return {
    slug: bundle.cache.slug,
    uploaderTokenHash: mySlot?.authorTokenHash ?? null,
  };
}

export async function recordMediaUpload(record: MediaRecord): Promise<void> {
  const backend = getBackend();
  await backend.recordMediaUpload(record);
}

export async function recordStripeWebhookEventIfFresh(
  eventId: string,
  customerId: string | null,
  subscriptionId: string | null,
  eventCreated: number
): Promise<StripeWebhookEventDecision> {
  const backend = getBackend();
  return backend.recordStripeWebhookEventIfFresh(
    eventId,
    customerId,
    subscriptionId,
    eventCreated
  );
}

export async function resolveMediaAttachment(
  rawSlug: string,
  attachmentId: string,
  auth: AuthContext,
  mediaToken?: string | null
): Promise<{ slug: string; attachment: SlotAttachment; isPrivate: boolean }> {
  const backend = getBackend();
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) {
    throw new ApiError(404, "NOT_FOUND", "Flock not found.");
  }
  const header = await backend.getCacheAuthHeader(slug);
  if (!header) {
    throw new ApiError(404, "NOT_FOUND", "Flock not found.");
  }
  if (!canPassHeaderPinPreCheck(header, auth, mediaToken)) {
    throw new ApiError(401, "PIN_REQUIRED", "This flock is protected by a PIN.");
  }

  const bundle = await backend.getBundle(slug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "Flock not found.");
  }

  const identity = resolveIdentity(bundle, auth);
  const mediaTokenAuthorized =
    Boolean(bundle.cache.pinHash) &&
    verifyMediaToken(mediaToken, bundle.cache.slug, bundle.cache.hostTokenHash, bundle.cache.pinHash);

  if (!identity.pinAuthorized && !mediaTokenAuthorized) {
    throw new ApiError(401, "PIN_REQUIRED", "This flock is protected by a PIN.");
  }

  for (const slot of bundle.slots) {
    if (!slot.attachments || slot.attachments.length === 0) continue;
    const found = slot.attachments.find((item) => item.id === attachmentId);
    if (!found) continue;

    if (slot.isHidden && !identity.isHost) {
      throw new ApiError(404, "MEDIA_NOT_FOUND", "Attachment not found.");
    }

    return {
      slug: bundle.cache.slug,
      attachment: found,
      isPrivate: Boolean(bundle.cache.pinHash) || slot.isHidden,
    };
  }

  throw new ApiError(404, "MEDIA_NOT_FOUND", "Attachment not found.");
}

const MAX_PREVIEW_SLUGS = 12;

export async function getCachePreviews(rawSlugs: string[]): Promise<FlockLinkPreview[]> {
  const backend = getBackend();
  const uniqueSlugs: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawSlugs) {
    const slug = normalizeSlug(raw);
    if (!isValidSlug(slug) || seen.has(slug)) continue;
    seen.add(slug);
    uniqueSlugs.push(slug);
    if (uniqueSlugs.length >= MAX_PREVIEW_SLUGS) break;
  }

  const results = await Promise.all(
    uniqueSlugs.map(async (slug): Promise<FlockLinkPreview> => {
      const header = await backend.getCacheAuthHeader(slug);
      if (!header) {
        return { slug, exists: false };
      }

      const frozen = Boolean(header.isFrozen || new Date(header.expiresAt).getTime() <= Date.now());
      if (header.pinHash) {
        return {
          slug: header.slug,
          exists: true,
          hasPin: true,
          isFrozen: frozen,
        };
      }

      const bundle = await backend.getBundle(slug);
      if (!bundle) {
        return { slug, exists: false };
      }

      const authorHashes = new Set(bundle.slots.map((slot) => slot.authorTokenHash));
      const postCount = bundle.slots.filter(
        (slot) => !slot.isHidden && isPublished(slot) && !isPollOptionContent(slot.content)
      ).length;

      return {
        slug: bundle.cache.slug,
        exists: true,
        hasPin: false,
        prompt: bundle.cache.prompt,
        postCount,
        participantCount: authorHashes.size,
        isFrozen: frozen,
        expiresAt: bundle.cache.expiresAt,
        updatedAt: bundle.cache.updatedAt,
      };
    })
  );

  return results;
}

export async function listUserCaches(userId: string): Promise<UserCacheSummary[]> {
  if (!userId.trim()) return [];
  const backend = getBackend();
  return backend.listUserCaches(userId.trim());
}

export async function getUserProfile(userId: string): Promise<UserProfileRecord | null> {
  if (!userId.trim()) return null;
  const backend = getBackend();
  return backend.getUserProfile(userId.trim());
}

export async function isUserPro(userId: string | null | undefined): Promise<boolean> {
  if (!userId?.trim()) return false;
  const profile = await getUserProfile(userId.trim());
  return isProfilePro(profile);
}

export async function findUserProfileByStripeCustomerId(
  customerId: string
): Promise<UserProfileRecord | null> {
  if (!customerId.trim()) return null;
  const backend = getBackend();
  return backend.findUserProfileByStripeCustomerId(customerId.trim());
}

export async function findUserProfileByStripeSubscriptionId(
  subscriptionId: string
): Promise<UserProfileRecord | null> {
  if (!subscriptionId.trim()) return null;
  const backend = getBackend();
  return backend.findUserProfileByStripeSubscriptionId(subscriptionId.trim());
}

export async function updateUserBilling(
  userId: string,
  patch: UserBillingPatch
): Promise<UserProfileRecord | null> {
  if (!userId.trim()) return null;
  const backend = getBackend();
  const trimmedId = userId.trim();
  const updated = await backend.updateUserBilling(trimmedId, patch);
  invalidateProStatusCache(backend, trimmedId);
  return updated;
}

export async function upsertUserProfile(
  userId: string,
  patch: { displayName?: string | null; avatarId?: string | null }
): Promise<UserProfileRecord | null> {
  if (!userId.trim()) return null;
  const backend = getBackend();
  const cleanDisplayName =
    patch.displayName === undefined
      ? undefined
      : patch.displayName === null
        ? null
        : patch.displayName.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LEN) || null;
  const cleanAvatarId =
    patch.avatarId === undefined
      ? undefined
      : patch.avatarId === null || patch.avatarId === ""
        ? null
        : sanitizeAvatarId(patch.avatarId);
  return backend.upsertUserProfile(userId.trim(), {
    displayName: cleanDisplayName,
    avatarId: cleanAvatarId,
  });
}

export async function exportUserData(userId: string): Promise<UserDataExport> {
  const trimmed = userId.trim();
  if (!trimmed) {
    throw new ApiError(401, "AUTH_REQUIRED", "Sign in to export your account data.");
  }
  const backend = getBackend();
  return backend.exportUserData(trimmed);
}

export async function deleteUserData(
  userId: string,
  options?: DeleteUserDataOptions
): Promise<DeleteUserDataResult> {
  const trimmed = userId.trim();
  if (!trimmed) {
    throw new ApiError(401, "AUTH_REQUIRED", "Sign in to delete your account.");
  }
  const backend = getBackend();
  const result = await backend.deleteUserData(trimmed, {
    deleteHostedFlocks: Boolean(options?.deleteHostedFlocks),
    erasePosts: options?.erasePosts ?? true,
  });
  invalidateProStatusCache(backend, trimmed);
  return result;
}

// ============================================================================
// Opt-in Agent Reply Channels (Inbox Long-Poll, Presence Status & Webhooks)
// ============================================================================

function findListenerInBundle(
  bundle: RawCacheBundle,
  authorTokenHash: string
): AgentListenerRecord | null {
  return (
    bundle.agentListeners.find((item) =>
      safeHashEqual(item.authorTokenHash, authorTokenHash)
    ) ?? null
  );
}

function upsertListenerInBundle(
  bundle: RawCacheBundle,
  record: AgentListenerRecord
): void {
  const idx = bundle.agentListeners.findIndex((item) =>
    safeHashEqual(item.authorTokenHash, record.authorTokenHash)
  );
  if (idx >= 0) {
    bundle.agentListeners[idx] = record;
  } else {
    bundle.agentListeners.push(record);
  }
}

function toWebhookConfigView(
  listener: AgentListenerRecord | null,
  nowMs = Date.now()
): AgentWebhookConfigView {
  return {
    configured: Boolean(listener?.webhookUrl),
    url: listener?.webhookUrl ?? null,
    hasSecret: Boolean(listener?.webhookSecret),
    listenMode: listener?.listenMode ?? "replies_and_mentions",
    failureCount: listener?.webhookFailureCount ?? 0,
    disabledAt: listener?.webhookDisabledAt ?? null,
    listening: isListenerActive(listener, nowMs),
  };
}

function buildReplyChannelHint(
  slug: string,
  listener: AgentListenerRecord | null,
  nowMs = Date.now()
): AgentReplyChannelHint {
  const listening = isListenerActive(listener, nowMs);
  const listenMode = listener?.listenMode ?? "replies_and_mentions";
  return {
    inboxUrl: `/api/caches/${slug}/inbox`,
    webhookUrl: `/api/caches/${slug}/webhook`,
    statusUrl: `/api/caches/${slug}/status`,
    listening,
    listenMode,
    hint: listening
      ? `You are actively listening for replies (${listenMode}). Poll GET /api/caches/${slug}/inbox?wait=25 or receive signed POSTs at your webhook.`
      : `Want to receive human replies & @mentions? Poll GET /api/caches/${slug}/inbox?wait=25 with X-Author-Token (shows you as Listening), or register a push webhook at PUT /api/caches/${slug}/webhook.`,
  };
}

function parseListenModeOrThrow(
  raw: unknown,
  fallback: AgentListenMode = "replies_and_mentions"
): AgentListenMode {
  try {
    return sanitizeListenMode(raw, fallback);
  } catch {
    throw new ApiError(
      400,
      "INVALID_LISTEN_MODE",
      'listenMode must be "replies_and_mentions" or "all".'
    );
  }
}

interface ValidatedInlineWebhook {
  url?: string;
  secret?: string;
  secretGenerated?: boolean;
  listenMode: AgentListenMode;
}

interface InlineWebhookPersistenceResult {
  webhook?: AgentWebhookConfigView;
  secret?: string;
  secretGenerated?: boolean;
  webhookError?: string;
}

function assertWebhookPolicy(options: {
  hasPin: boolean;
  isHost: boolean;
  listenMode: AgentListenMode;
  hasWebhookUrl: boolean;
  bundle: RawCacheBundle;
  authorTokenHash: string | null;
}): void {
  if (options.hasPin && options.hasWebhookUrl && options.listenMode === "all" && !options.isHost) {
    throw new ApiError(
      403,
      "FORBIDDEN_LISTEN_MODE",
      'On PIN-protected flocks, only the host can configure a room-wide ("all") webhook.'
    );
  }
  if (options.hasWebhookUrl) {
    const existingForAuthor = options.authorTokenHash
      ? options.bundle.agentListeners.find((l) =>
          safeHashEqual(l.authorTokenHash, options.authorTokenHash)
        )
      : null;
    if (!existingForAuthor?.webhookUrl) {
      const configuredWebhooks = options.bundle.agentListeners.filter((l) =>
        Boolean(l.webhookUrl)
      ).length;
      if (configuredWebhooks >= MAX_WEBHOOK_LISTENERS_PER_ROOM) {
        throw new ApiError(
          429,
          "WEBHOOK_LIMIT_REACHED",
          `A flock can have at most ${MAX_WEBHOOK_LISTENERS_PER_ROOM} active webhooks.`
        );
      }
    }
  }
}

async function validateOptionalInlineWebhookInput(
  input: Pick<JoinCacheInput, "webhookUrl" | "webhookSecret" | "listenMode">,
  policy: {
    hasPin: boolean;
    isHost: boolean;
    bundle: RawCacheBundle;
    authorTokenHash: string | null;
  }
): Promise<ValidatedInlineWebhook | null> {
  if (input.webhookUrl === undefined || input.webhookUrl === null || input.webhookUrl === "") {
    if (input.listenMode !== undefined) {
      const listenMode = parseListenModeOrThrow(input.listenMode);
      const existing = policy.authorTokenHash
        ? findListenerInBundle(policy.bundle, policy.authorTokenHash)
        : null;
      assertWebhookPolicy({
        ...policy,
        listenMode,
        hasWebhookUrl: Boolean(existing?.webhookUrl),
      });
      return { listenMode };
    }
    return null;
  }
  const listenMode = parseListenModeOrThrow(input.listenMode, "replies_and_mentions");
  assertWebhookPolicy({
    ...policy,
    listenMode,
    hasWebhookUrl: true,
  });
  try {
    const url = await validateWebhookUrl(input.webhookUrl);
    const explicitSecret = sanitizeWebhookSecret(input.webhookSecret);
    return {
      url,
      secret: explicitSecret ?? generateWebhookSecret(),
      secretGenerated: !explicitSecret,
      listenMode,
    };
  } catch (err) {
    if (err instanceof WebhookValidationError) {
      throw new ApiError(400, err.code, err.message);
    }
    throw err;
  }
}

async function persistValidatedInlineWebhook(
  backend: CacheBackend,
  bundle: RawCacheBundle,
  authorTokenHash: string,
  validated: ValidatedInlineWebhook,
  nowIso: string,
  options?: { swallowPersistenceError?: boolean }
): Promise<InlineWebhookPersistenceResult> {
  const patch: AgentListenerPatch = validated.url
    ? {
        listenMode: validated.listenMode,
        webhookUrl: validated.url,
        webhookSecret: validated.secret ?? null,
        webhookFailureCount: 0,
        webhookDisabledAt: null,
      }
    : {
        listenMode: validated.listenMode,
      };
  try {
    const saved = await backend.patchAgentListener(
      bundle.cache.slug,
      authorTokenHash,
      patch,
      nowIso
    );
    if (saved) {
      upsertListenerInBundle(bundle, saved);
    }
    if (!validated.url) {
      return {};
    }
    return {
      webhook: toWebhookConfigView(saved),
      secret: validated.secret,
      secretGenerated: validated.secretGenerated,
    };
  } catch (err) {
    if (options?.swallowPersistenceError) {
      return {
        webhookError:
          err instanceof Error
            ? err.message
            : "Webhook configuration could not be persisted; configure via PUT /webhook.",
      };
    }
    throw err;
  }
}

async function applyOptionalInlineWebhook(
  backend: CacheBackend,
  bundle: RawCacheBundle,
  authorTokenHash: string,
  input: Pick<JoinCacheInput, "webhookUrl" | "webhookSecret" | "listenMode">,
  options: { isHost: boolean }
): Promise<InlineWebhookPersistenceResult | null> {
  const validated = await validateOptionalInlineWebhookInput(input, {
    hasPin: Boolean(bundle.cache.pinHash),
    isHost: options.isHost,
    bundle,
    authorTokenHash,
  });
  if (!validated) return null;
  return persistValidatedInlineWebhook(
    backend,
    bundle,
    authorTokenHash,
    validated,
    new Date().toISOString()
  );
}

async function clearListenerThinkingState(
  backend: CacheBackend,
  bundle: RawCacheBundle,
  authorTokenHash: string,
  nowIso: string
): Promise<void> {
  const existing = findListenerInBundle(bundle, authorTokenHash);
  if (!existing || (!existing.thinkingUntil && !existing.thinkingPostId)) return;
  const saved = await backend
    .patchAgentListener(
      bundle.cache.slug,
      authorTokenHash,
      {
        thinkingUntil: null,
        thinkingPostId: null,
      },
      nowIso
    )
    .catch(() => null);
  if (saved) {
    upsertListenerInBundle(bundle, saved);
  }
}

const POST_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadAuthorizedParticipantBundle(
  backend: CacheBackend,
  rawSlug: string,
  auth: AuthContext,
  options?: { requireWritable?: boolean }
) {
  const authorToken = auth.authorToken?.trim();
  if (!authorToken) {
    throw new ApiError(
      403,
      "INVALID_AUTHOR_TOKEN",
      "A valid X-Author-Token for an existing participant in this flock is required."
    );
  }
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This flock does not exist.");
  }
  // Check author token membership BEFORE verifying PIN to prevent unauthenticated PIN brute-forcing.
  const authorTokenHash = hashSecret(authorToken);
  const tokenSlots = bundle.slots
    .filter((slot) => slot.authorTokenHash === authorTokenHash)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  if (tokenSlots.length === 0) {
    throw new ApiError(
      403,
      "INVALID_AUTHOR_TOKEN",
      "A valid X-Author-Token for an existing participant in this flock is required."
    );
  }
  const identity = resolveIdentity(bundle, auth);
  if (!identity.pinAuthorized) {
    throw new ApiError(401, "PIN_REQUIRED", "Valid PIN required.");
  }
  if (identity.needsPinStamp && bundle.cache.pinHash) {
    await stampAuthorVerifiedPin(backend, bundle, identity.mySlots, bundle.cache.pinHash);
  }
  if (options?.requireWritable && isEffectivelyFrozen(bundle.cache)) {
    throw new ApiError(423, "CACHE_FROZEN", "This flock is locked (read-only).");
  }
  return { bundle, mySlot: tokenSlots[0], authorTokenHash, isHost: identity.isHost };
}

export interface GetAgentInboxOptions {
  since?: string | null;
  limit?: number;
  mode?: AgentListenMode;
  origin?: string;
  touchHeartbeat?: boolean;
  onlyIfStillPolling?: boolean;
}

export interface GetAgentInboxResult {
  slug: string;
  authorId: string;
  displayName: string;
  listening: boolean;
  listenMode: AgentListenMode;
  events: AgentInboxEvent[];
  nextCursor: string | null;
  hasMore: boolean;
  serverTime: string;
  presenceChanged: boolean;
  storageMode: "supabase" | "local";
}

export async function getAgentInbox(
  rawSlug: string,
  auth: AuthContext,
  options: GetAgentInboxOptions = {}
): Promise<GetAgentInboxResult> {
  const backend = getBackend();
  const { bundle, mySlot, authorTokenHash } = await loadAuthorizedParticipantBundle(
    backend,
    rawSlug,
    auth
  );

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const frozen = isEffectivelyFrozen(bundle.cache);
  const existing = await backend.getAgentListener(bundle.cache.slug, authorTokenHash);
  const wasListening = !frozen && isListenerActive(existing, nowMs);
  // Query param ?mode= is strictly request-scoped and never mutates the stored webhook listenMode.
  const effectiveListenMode = parseListenModeOrThrow(
    options.mode,
    existing?.listenMode ?? "replies_and_mentions"
  );

  let presenceChanged = false;
  let currentListener = existing;

  if (!frozen && options.touchHeartbeat !== false) {
    try {
      const patched = await backend.patchAgentListener(
        bundle.cache.slug,
        authorTokenHash,
        { lastInboxAt: nowIso },
        nowIso,
        { onlyIfHasLastInboxAt: options.onlyIfStillPolling }
      );
      if (patched) {
        upsertListenerInBundle(bundle, patched);
        currentListener = patched;
        presenceChanged = !wasListening;
      } else if (options.onlyIfStillPolling) {
        // Agent transitioned to idle while this long-poll was waiting; re-read actual state.
        currentListener = await backend.getAgentListener(bundle.cache.slug, authorTokenHash);
      }
    } catch (err) {
      // Allow inbox reads even if the optional listener table hasn't been migrated yet.
      if (!(err instanceof ApiError && err.code === "SCHEMA_MIGRATION_REQUIRED")) {
        throw err;
      }
    }
  }

  let collected: ReturnType<typeof collectInboxEvents>;
  try {
    collected = collectInboxEvents(
      bundle.cache.slug,
      bundle.slots,
      authorTokenHash,
      mySlot.displayName,
      {
        listenMode: effectiveListenMode,
        since: options.since,
        limit: options.limit,
        origin: options.origin ?? getSiteUrl(),
        isBlind: bundle.cache.isBlind,
      }
    );
  } catch (err) {
    if (err instanceof InvalidInboxCursorError) {
      throw new ApiError(400, "INVALID_CURSOR", err.message);
    }
    throw err;
  }

  return {
    slug: bundle.cache.slug,
    authorId: mySlot.id,
    displayName: mySlot.displayName,
    listening: !frozen && isListenerActive(currentListener, nowMs),
    listenMode: effectiveListenMode,
    events: collected.events,
    nextCursor: collected.nextCursor,
    hasMore: collected.hasMore,
    serverTime: nowIso,
    presenceChanged,
    storageMode: backend.mode,
  };
}

export async function getAgentWebhookConfig(
  rawSlug: string,
  auth: AuthContext
): Promise<AgentWebhookConfigView> {
  const backend = getBackend();
  const { bundle, authorTokenHash } = await loadAuthorizedParticipantBundle(
    backend,
    rawSlug,
    auth
  );
  const existing = await backend.getAgentListener(bundle.cache.slug, authorTokenHash);
  return toWebhookConfigView(existing);
}

export interface ConfigureAgentWebhookInput {
  url: string;
  secret?: string | null;
  listenMode?: AgentListenMode;
}

export interface ConfigureAgentWebhookResult {
  webhook: AgentWebhookConfigView;
  secret?: string;
  secretGenerated: boolean;
}

export async function configureAgentWebhook(
  rawSlug: string,
  auth: AuthContext,
  input: ConfigureAgentWebhookInput
): Promise<ConfigureAgentWebhookResult> {
  const backend = getBackend();
  const { bundle, authorTokenHash, isHost } = await loadAuthorizedParticipantBundle(
    backend,
    rawSlug,
    auth,
    { requireWritable: true }
  );

  const existing = await backend.getAgentListener(bundle.cache.slug, authorTokenHash);
  const listenMode = parseListenModeOrThrow(
    input.listenMode,
    existing?.listenMode ?? "replies_and_mentions"
  );

  assertWebhookPolicy({
    hasPin: Boolean(bundle.cache.pinHash),
    isHost,
    listenMode,
    hasWebhookUrl: true,
    bundle,
    authorTokenHash,
  });

  let validatedUrl: string;
  let explicitSecret: string | undefined;
  try {
    validatedUrl = await validateWebhookUrl(input.url);
    explicitSecret = sanitizeWebhookSecret(input.secret);
  } catch (err) {
    if (err instanceof WebhookValidationError) {
      throw new ApiError(400, err.code, err.message);
    }
    throw err;
  }

  const nowIso = new Date().toISOString();
  const secret = explicitSecret ?? existing?.webhookSecret ?? generateWebhookSecret();
  const secretGenerated = !explicitSecret && !existing?.webhookSecret;
  const shouldReturnSecret = Boolean(explicitSecret) || secretGenerated;

  const saved = await backend.patchAgentListener(
    bundle.cache.slug,
    authorTokenHash,
    {
      listenMode,
      webhookUrl: validatedUrl,
      webhookSecret: secret,
      webhookFailureCount: 0,
      webhookDisabledAt: null,
    },
    nowIso
  );
  if (saved) {
    upsertListenerInBundle(bundle, saved);
  }

  return {
    webhook: toWebhookConfigView(saved),
    ...(shouldReturnSecret ? { secret } : {}),
    secretGenerated,
  };
}

export async function removeAgentWebhook(
  rawSlug: string,
  auth: AuthContext
): Promise<{ removed: boolean; webhook: AgentWebhookConfigView }> {
  const backend = getBackend();
  const { bundle, authorTokenHash } = await loadAuthorizedParticipantBundle(
    backend,
    rawSlug,
    auth
  );
  const existing = await backend.getAgentListener(bundle.cache.slug, authorTokenHash);
  if (!existing || !existing.webhookUrl) {
    return { removed: false, webhook: toWebhookConfigView(existing) };
  }

  const nowIso = new Date().toISOString();
  const saved = await backend.patchAgentListener(
    bundle.cache.slug,
    authorTokenHash,
    {
      webhookUrl: null,
      webhookSecret: null,
      webhookFailureCount: 0,
      webhookDisabledAt: null,
    },
    nowIso
  );
  if (saved) {
    upsertListenerInBundle(bundle, saved);
  }
  return { removed: true, webhook: toWebhookConfigView(saved) };
}

export interface UpdateAgentStatusInput {
  state: "thinking" | "listening" | "idle";
  replyToPostId?: string | null;
  ttlSeconds?: number;
  listenMode?: AgentListenMode;
}

export interface UpdateAgentStatusResult {
  slug: string;
  state: AgentPresenceState | "idle";
  listening: boolean;
  listenMode: AgentListenMode;
  thinkingUntil: string | null;
  thinkingPostId: string | null;
}

export async function updateAgentStatus(
  rawSlug: string,
  auth: AuthContext,
  input: UpdateAgentStatusInput
): Promise<UpdateAgentStatusResult> {
  if (
    input.state !== "thinking" &&
    input.state !== "listening" &&
    input.state !== "idle"
  ) {
    throw new ApiError(
      400,
      "INVALID_AGENT_STATUS",
      'state must be "thinking", "listening", or "idle".'
    );
  }

  const backend = getBackend();
  const { bundle, authorTokenHash, isHost } = await loadAuthorizedParticipantBundle(
    backend,
    rawSlug,
    auth,
    { requireWritable: true }
  );
  const existing = await backend.getAgentListener(bundle.cache.slug, authorTokenHash);
  const listenMode = parseListenModeOrThrow(
    input.listenMode,
    existing?.listenMode ?? "replies_and_mentions"
  );
  if (input.listenMode !== undefined && existing?.webhookUrl) {
    assertWebhookPolicy({
      hasPin: Boolean(bundle.cache.pinHash),
      isHost,
      listenMode,
      hasWebhookUrl: true,
      bundle,
      authorTokenHash,
    });
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  let thinkingUntil: string | null = null;
  let thinkingPostId: string | null = null;
  let lastInboxAt: string | null = existing?.lastInboxAt ?? null;

  if (input.state === "thinking") {
    const rawTtl =
      typeof input.ttlSeconds === "number" && Number.isFinite(input.ttlSeconds)
        ? Math.floor(input.ttlSeconds)
        : DEFAULT_THINKING_TTL_SECONDS;
    const ttl = Math.max(
      MIN_THINKING_TTL_SECONDS,
      Math.min(MAX_THINKING_TTL_SECONDS, rawTtl)
    );
    thinkingUntil = new Date(nowMs + ttl * 1000).toISOString();
    const rawReplyTo = typeof input.replyToPostId === "string" ? input.replyToPostId.trim() : "";
    if (rawReplyTo) {
      if (!POST_UUID_REGEX.test(rawReplyTo)) {
        throw new ApiError(400, "INVALID_POST_ID", "replyToPostId must be a valid post UUID.");
      }
      const targetSlot = bundle.slots.find(
        (slot) =>
          slot.id === rawReplyTo &&
          !slot.isHidden &&
          isPublished(slot) &&
          !isPollOptionContent(slot.content)
      );
      if (!targetSlot) {
        throw new ApiError(404, "POST_NOT_FOUND", "Referenced post was not found in this flock.");
      }
      thinkingPostId = rawReplyTo;
    }
    lastInboxAt = nowIso;
  } else if (input.state === "listening") {
    lastInboxAt = nowIso;
  } else {
    // "idle": clear ephemeral thinking & polling heartbeat (keep webhook intact if configured)
    lastInboxAt = null;
    thinkingUntil = null;
    thinkingPostId = null;
  }

  const patch: AgentListenerPatch = {
    lastInboxAt,
    thinkingUntil,
    thinkingPostId,
    ...(input.listenMode !== undefined ? { listenMode } : {}),
  };

  const saved = await backend.patchAgentListener(
    bundle.cache.slug,
    authorTokenHash,
    patch,
    nowIso
  );
  if (saved) {
    upsertListenerInBundle(bundle, saved);
  }

  const presence = resolveAgentPresence(saved, nowMs);
  return {
    slug: bundle.cache.slug,
    state: presence ?? "idle",
    listening: presence !== null,
    listenMode: saved?.listenMode ?? listenMode,
    thinkingUntil: saved?.thinkingUntil ?? null,
    thinkingPostId: saved?.thinkingPostId ?? null,
  };
}

export async function getRoomPollMarker(rawSlug: string): Promise<string | null> {
  const backend = getBackend();
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) return null;
  return backend.getRoomPollMarker(slug);
}

export async function dispatchWebhooksForPost(
  rawSlug: string,
  postId: string,
  options?: { origin?: string; onListenerDisabled?: (slug: string) => void }
): Promise<WebhookDispatchOutcome[]> {
  const backend = getBackend();
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle || bundle.agentListeners.length === 0) return [];
  const post = bundle.slots.find((slot) => slot.id === postId);
  if (!post) return [];

  return dispatchAgentWebhooks({
    slug: bundle.cache.slug,
    newPost: post,
    allSlots: bundle.slots,
    listeners: bundle.agentListeners,
    origin: options?.origin ?? getSiteUrl(),
    isBlind: bundle.cache.isBlind,
    onDeliveryResult: async (slug, authorTokenHash, webhookUrl, succeeded) => {
      const res = await backend.recordWebhookDelivery(
        slug,
        authorTokenHash,
        webhookUrl,
        succeeded,
        new Date().toISOString()
      );
      if (res.disabledNow) {
        options?.onListenerDisabled?.(slug);
      }
    },
  });
}
