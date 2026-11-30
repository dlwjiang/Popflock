import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isAiConfigured } from "./ai";
import { sanitizeAvatarId } from "./avatars";
import { pickNextColorId } from "./colors";
import { generateToken, hashPin, hashSecret, safeHashEqual } from "./crypto";
import {
  encodePollOption,
  isPollOptionContent,
  MIN_POLL_OPTIONS,
  sanitizePollOptions,
} from "./polls";
import {
  MAX_POST_LENGTH,
  type AuthorColorId,
  type CacheRecord,
  type MaskedSizeBucket,
  type PinnedAiSummary,
  type PublicCacheView,
  type PublicSlotView,
  type SlotRecord,
  type VoteRecord,
} from "./types";
import {
  generateDefaultAuthorName,
  generateTwoWordSlug,
  isValidSlug,
  normalizeSlug,
} from "./words";

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface AuthContext {
  authorToken?: string | null;
  hostToken?: string | null;
  pin?: string | null;
}

export interface CreateCacheInput {
  slug?: string;
  prompt?: string;
  pollOptions?: string[];
  pin?: string;
  ttlHours?: number;
  displayName?: string;
  avatarId?: string;
  isAgent?: boolean;
  isBlind?: boolean;
  votingEnabled?: boolean;
  maxVotesPerAuthor?: number;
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
}

export interface JoinCacheResult {
  authorToken: string;
  slotId: string;
  view: PublicCacheView;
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
  view: PublicCacheView;
}

export interface CreatePostInput extends JoinCacheInput {
  content: string;
  parentId?: string | null;
  pollOptions?: string[];
}

export interface CreatePostResult extends UpdateSlotResult {
  postId: string;
}

export interface HostPatchInput {
  prompt?: string;
  isBlind?: boolean;
  isFrozen?: boolean;
  votingEnabled?: boolean;
  maxVotesPerAuthor?: number;
  pin?: string | null;
  ttlHours?: number;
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
}

type SlotPatch = Partial<
  Pick<
    SlotRecord,
    "content" | "originalContent" | "parentId" | "editedAt" |
      "isAgent" | "isHidden" | "createdAt" | "updatedAt"
  >
>;

type SlotVersion = Pick<SlotRecord, "updatedAt" | "originalContent" | "editedAt">;

interface CacheBackend {
  mode: "supabase" | "local";
  getBundle(slug: string): Promise<RawCacheBundle | null>;
  deleteCacheIfExpired(slug: string): Promise<void>;
  insertCache(cache: CacheRecord, initialSlot: SlotRecord): Promise<void>;
  insertSlot(slot: SlotRecord): Promise<void>;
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
  updateCacheRow(
    slug: string,
    patch: Partial<
      Pick<
        CacheRecord,
        | "prompt"
        | "pinHash"
        | "isBlind"
        | "isFrozen"
        | "votingEnabled"
        | "maxVotesPerAuthor"
        | "pinnedAiSummary"
        | "expiresAt"
        | "updatedAt"
      >
    >
  ): Promise<void>;
  addVote(vote: VoteRecord): Promise<void>;
  removeVote(slug: string, voterSlotId: string, targetSlotId: string): Promise<void>;
}

const MAX_NAME_LEN = 40;
const MAX_PROMPT_LEN = 280;

function sanitizeName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LEN);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizePrompt(raw: string | undefined): string {
  return (raw ?? "").trim().slice(0, MAX_PROMPT_LEN);
}

function sanitizeContent(raw: string): string {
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

function clampTtlHours(hours: number | undefined): number {
  if (typeof hours !== "number" || !Number.isFinite(hours)) return 24;
  return Math.max(1, Math.min(720, Math.round(hours)));
}

function clampMaxVotes(votes: number | undefined): number {
  if (typeof votes !== "number" || !Number.isFinite(votes)) return 0;
  return Math.max(0, Math.min(20, Math.round(votes)));
}

function validatePinOrThrow(pin: string): string {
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

interface LocalStoreFile {
  caches: Record<string, CacheRecord>;
  slots: Record<string, SlotRecord[]>;
  votes: Record<string, VoteRecord[]>;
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
    };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return { caches: {}, slots: {}, votes: {} };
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
    };
  }

  async deleteCacheIfExpired(slug: string): Promise<void> {
    await mutateLocalStore((data) => {
      const cache = data.caches[slug];
      if (!cache || !isExpired(cache)) return;
      delete data.caches[slug];
      delete data.slots[slug];
      delete data.votes[slug];
    });
  }

  async insertCache(cache: CacheRecord, initialSlot: SlotRecord): Promise<void> {
    await mutateLocalStore((data) => {
      const existing = data.caches[cache.slug];
      if (existing && !isExpired(existing)) {
        throw new ApiError(409, "SLUG_TAKEN", "That two-word cache already exists.");
      }
      data.caches[cache.slug] = cache;
      data.slots[cache.slug] = [initialSlot];
      data.votes[cache.slug] = [];
    });
  }

  async insertSlot(slot: SlotRecord): Promise<void> {
    await mutateLocalStore((data) => {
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

  async updateCacheRow(
    slug: string,
    patch: Partial<
      Pick<
        CacheRecord,
        | "prompt"
        | "pinHash"
        | "isBlind"
        | "isFrozen"
        | "votingEnabled"
        | "maxVotesPerAuthor"
        | "pinnedAiSummary"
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
}

// ============================================================================
// Supabase Postgres Backend
// ============================================================================

interface DbCacheRow {
  slug: string;
  prompt: string;
  host_token_hash: string;
  pin_hash: string | null;
  is_blind: boolean;
  is_frozen: boolean;
  voting_enabled: boolean;
  max_votes_per_author: number;
  pinned_ai_summary: PinnedAiSummary | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

interface DbSlotRow {
  id: string;
  cache_slug: string;
  author_token_hash: string;
  display_name: string;
  color_id: string;
  content: string;
  original_content: string | null;
  parent_id: string | null;
  edited_at: string | null;
  is_host: boolean;
  is_agent: boolean;
  is_hidden: boolean;
  created_at: string;
  updated_at: string;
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

function mapDbCache(row: DbCacheRow): CacheRecord {
  return {
    slug: row.slug,
    prompt: row.prompt,
    hostTokenHash: row.host_token_hash,
    pinHash: row.pin_hash,
    isBlind: row.is_blind,
    isFrozen: row.is_frozen,
    votingEnabled: row.voting_enabled,
    maxVotesPerAuthor: row.max_votes_per_author,
    pinnedAiSummary: row.pinned_ai_summary,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDbSlot(row: DbSlotRow): SlotRecord {
  const { colorId, avatarId } = decodeDbColorAvatar(row.color_id);
  return {
    id: row.id,
    cacheSlug: row.cache_slug,
    authorTokenHash: row.author_token_hash,
    displayName: row.display_name,
    colorId,
    avatarId,
    content: row.content,
    originalContent: row.original_content ?? null,
    parentId: row.parent_id ?? null,
    editedAt: row.edited_at ?? null,
    isHost: row.is_host,
    isAgent: row.is_agent,
    isHidden: row.is_hidden,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toDbSlot(slot: SlotRecord): DbSlotRow {
  return {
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

class SupabaseCacheBackend implements CacheBackend {
  readonly mode = "supabase" as const;

  private get db(): SupabaseClient {
    return getSupabaseServerClient();
  }

  async getBundle(slug: string): Promise<RawCacheBundle | null> {
    const { data: cacheRow, error: cacheErr } = await this.db
      .from("geocache_caches")
      .select("*")
      .eq("slug", slug)
      .maybeSingle();

    if (cacheErr) {
      throw new ApiError(500, "DB_ERROR", `Supabase error: ${cacheErr.message}`);
    }
    if (!cacheRow) return null;

    const fetchAllSlots = async (): Promise<DbSlotRow[]> => {
      const pageSize = 1000;
      const rows: DbSlotRow[] = [];
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await this.db
          .from("geocache_slots")
          .select("*")
          .eq("cache_slug", slug)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) {
          throw new ApiError(500, "DB_ERROR", `Supabase slot error: ${error.message}`);
        }
        const batch = (data ?? []) as DbSlotRow[];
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
          .select("*")
          .eq("cache_slug", slug)
          .order("created_at", { ascending: true })
          .order("voter_slot_id", { ascending: true })
          .order("target_slot_id", { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) {
          throw new ApiError(500, "DB_ERROR", `Supabase vote error: ${error.message}`);
        }
        const batch = (data ?? []) as DbVoteRow[];
        rows.push(...batch);
        if (batch.length < pageSize) break;
      }
      return rows;
    };

    const [slotRows, voteRows] = await Promise.all([fetchAllSlots(), fetchAllVotes()]);

    return {
      cache: mapDbCache(cacheRow as DbCacheRow),
      slots: ((slotRows ?? []) as DbSlotRow[]).map(mapDbSlot),
      votes: ((voteRows ?? []) as DbVoteRow[]).map(mapDbVote),
    };
  }

  async deleteCacheIfExpired(slug: string): Promise<void> {
    const nowIso = new Date().toISOString();
    const { error } = await this.db
      .from("geocache_caches")
      .delete()
      .eq("slug", slug)
      .lte("expires_at", nowIso);
    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to delete expired cache: ${error.message}`);
    }
  }

  async insertCache(cache: CacheRecord, initialSlot: SlotRecord): Promise<void> {
    const { error: cacheErr } = await this.db.from("geocache_caches").insert({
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
    });

    if (cacheErr) {
      if (cacheErr.code === "23505") {
        throw new ApiError(409, "SLUG_TAKEN", "That two-word cache already exists.");
      }
      throw new ApiError(500, "DB_ERROR", `Failed to create cache: ${cacheErr.message}`);
    }

    const { error: slotErr } = await this.db.from("geocache_slots").insert(toDbSlot(initialSlot));

    if (slotErr) {
      await this.db.from("geocache_caches").delete().eq("slug", cache.slug);
      throw new ApiError(500, "DB_ERROR", `Failed to create host slot: ${slotErr.message}`);
    }
  }

  async insertSlot(slot: SlotRecord): Promise<void> {
    const { error } = await this.db.from("geocache_slots").insert(toDbSlot(slot));

    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to join cache: ${error.message}`);
    }

    await this.db
      .from("geocache_caches")
      .update({ updated_at: slot.updatedAt })
      .eq("slug", slot.cacheSlug);
  }

  async updateSlotRow(
    slotId: string,
    patch: SlotPatch,
    expectedVersion?: SlotVersion
  ): Promise<boolean> {
    const dbPatch: Record<string, unknown> = {};
    if (patch.content !== undefined) dbPatch.content = patch.content;
    if (patch.originalContent !== undefined) dbPatch.original_content = patch.originalContent;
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
      if (expectedVersion.originalContent === null) {
        query = query.is("original_content", null);
      }
      query = expectedVersion.editedAt === null
        ? query.is("edited_at", null)
        : query.eq("edited_at", expectedVersion.editedAt);
    }
    const { data, error } = await query.select("id").maybeSingle();

    if (error) {
      throw new ApiError(500, "DB_ERROR", `Failed to update slot: ${error.message}`);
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

  async updateCacheRow(
    slug: string,
    patch: Partial<
      Pick<
        CacheRecord,
        | "prompt"
        | "pinHash"
        | "isBlind"
        | "isFrozen"
        | "votingEnabled"
        | "maxVotesPerAuthor"
        | "pinnedAiSummary"
        | "expiresAt"
        | "updatedAt"
      >
    >
  ): Promise<void> {
    const dbPatch: Record<string, unknown> = {};
    if (patch.prompt !== undefined) dbPatch.prompt = patch.prompt;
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
}

function getBackend(): CacheBackend {
  if (isSupabaseServerConfigured()) {
    return new SupabaseCacheBackend();
  }
  return new LocalFileCacheBackend();
}

// ============================================================================
// Domain Service (Enforces Expiry, PIN, Blind Masking, Barriers, Voting)
// ============================================================================

function isExpired(cache: CacheRecord): boolean {
  return new Date(cache.expiresAt).getTime() <= Date.now();
}

async function loadActiveBundle(
  backend: CacheBackend,
  rawSlug: string
): Promise<RawCacheBundle | null> {
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) return null;
  const bundle = await backend.getBundle(slug);
  if (!bundle) return null;
  if (isExpired(bundle.cache)) {
    await backend.deleteCacheIfExpired(slug);
    return null;
  }
  return bundle;
}

function getMaskedSizeBucket(length: number): MaskedSizeBucket {
  if (length <= 0) return "empty";
  if (length <= 60) return "short";
  if (length <= 240) return "medium";
  return "long";
}

function isPublished(slot: SlotRecord): boolean {
  return slot.originalContent !== null || slot.content.trim().length > 0;
}

function isEmptyAnchor(slot: SlotRecord): boolean {
  return slot.originalContent === null && slot.content.length === 0;
}

function resolveIdentity(bundle: RawCacheBundle, auth: AuthContext) {
  const hostHash = auth.hostToken?.trim() ? hashSecret(auth.hostToken.trim()) : null;
  const authorHash = auth.authorToken?.trim() ? hashSecret(auth.authorToken.trim()) : null;

  const isHost = safeHashEqual(hostHash, bundle.cache.hostTokenHash);
  const mySlots = authorHash
    ? bundle.slots
        .filter((slot) => safeHashEqual(authorHash, slot.authorTokenHash))
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    : [];
  const mySlot = mySlots[0] ?? null;

  const pinAuthorized =
    !bundle.cache.pinHash ||
    isHost ||
    Boolean(mySlot) ||
    Boolean(
      auth.pin?.trim() &&
        safeHashEqual(hashPin(bundle.cache.slug, auth.pin.trim()), bundle.cache.pinHash)
    );

  return { isHost, mySlot, mySlots, authorHash, pinAuthorized };
}

function buildPublicView(
  bundle: RawCacheBundle,
  mode: "supabase" | "local",
  isHost: boolean,
  mySlot: SlotRecord | null
): PublicCacheView {
  const authorHash = mySlot?.authorTokenHash ?? null;
  // The earliest slot owns the session name, including when a publish overlaps a rename.
  const authorAnchors = new Map<string, SlotRecord>();
  for (const slot of bundle.slots) {
    const anchor = authorAnchors.get(slot.authorTokenHash);
    if (!anchor || Date.parse(slot.createdAt) < Date.parse(anchor.createdAt)) {
      authorAnchors.set(slot.authorTokenHash, slot);
    }
  }
  const activeVotableSlotIds = new Set(
    bundle.slots.filter((slot) => !slot.isHidden && isPublished(slot)).map((slot) => slot.id)
  );
  const voteCounts = new Map<string, number>();
  const myVotedTargets = new Set<string>();

  for (const vote of bundle.votes) {
    if (!activeVotableSlotIds.has(vote.targetSlotId)) continue;
    voteCounts.set(vote.targetSlotId, (voteCounts.get(vote.targetSlotId) ?? 0) + 1);
    if (mySlot && vote.voterSlotId === mySlot.id) {
      myVotedTargets.add(vote.targetSlotId);
    }
  }

  let hiddenCount = 0;
  const slots: PublicSlotView[] = [];

  for (const slot of bundle.slots) {
    if (slot.isHidden) {
      hiddenCount++;
      if (!isHost) continue;
    }

    const isMine = Boolean(authorHash && safeHashEqual(authorHash, slot.authorTokenHash));
    const shouldMask = bundle.cache.isBlind && !isMine;

    const anchor = authorAnchors.get(slot.authorTokenHash);
    slots.push({
      id: slot.id,
      authorId: anchor?.id ?? slot.id,
      displayName: anchor?.displayName ?? slot.displayName,
      colorId: slot.colorId,
      avatarId: anchor?.avatarId ?? slot.avatarId ?? null,
      content: shouldMask ? "" : slot.content,
      originalContent: shouldMask ? null : slot.originalContent,
      parentId: slot.parentId,
      editedAt: shouldMask ? null : slot.editedAt,
      isPublished: isPublished(slot),
      contentLength: shouldMask ? 0 : slot.content.length,
      maskedSize: shouldMask ? getMaskedSizeBucket(slot.content.length) : undefined,
      isMasked: shouldMask,
      isMine,
      isHost: slot.isHost,
      isAgent: slot.isAgent,
      isHidden: slot.isHidden,
      voteCount: voteCounts.get(slot.id) ?? 0,
      votedByMe: myVotedTargets.has(slot.id),
      createdAt: slot.createdAt,
      updatedAt: slot.updatedAt,
    });
  }

  return {
    slug: bundle.cache.slug,
    prompt: bundle.cache.prompt,
    hasPin: Boolean(bundle.cache.pinHash),
    isBlind: bundle.cache.isBlind,
    isFrozen: bundle.cache.isFrozen,
    votingEnabled: bundle.cache.votingEnabled,
    maxVotesPerAuthor: bundle.cache.maxVotesPerAuthor,
    myVotesUsed: myVotedTargets.size,
    isHost,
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
    pinnedAiSummary: bundle.cache.isBlind ? null : bundle.cache.pinnedAiSummary,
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
  const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000).toISOString();

  let chosenSlug = "";

  if (input.slug?.trim()) {
    const normalized = normalizeSlug(input.slug);
    if (!isValidSlug(normalized)) {
      throw new ApiError(
        400,
        "INVALID_SLUG",
        "Location must be two simple English words (e.g. amber-otter)."
      );
    }
    const existing = await loadActiveBundle(backend, normalized);
    if (existing) {
      throw new ApiError(
        409,
        "SLUG_TAKEN",
        `"${normalized}" is currently active. Pick another pair or open it directly.`
      );
    }
    chosenSlug = normalized;
  } else {
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = generateTwoWordSlug();
      const existing = await loadActiveBundle(backend, candidate);
      if (!existing) {
        chosenSlug = candidate;
        break;
      }
    }
    if (!chosenSlug) {
      throw new ApiError(503, "NAMESPACE_BUSY", "Could not allocate a fresh 2-word code. Try again.");
    }
  }

  const hostToken = generateToken();
  const authorToken = generateToken();
  const pinHash = input.pin?.trim()
    ? hashPin(chosenSlug, validatePinOrThrow(input.pin))
    : null;

  const cache: CacheRecord = {
    slug: chosenSlug,
    prompt: sanitizePrompt(input.prompt),
    hostTokenHash: hashSecret(hostToken),
    pinHash,
    isBlind: Boolean(input.isBlind),
    isFrozen: false,
    votingEnabled: input.votingEnabled ?? true,
    maxVotesPerAuthor: clampMaxVotes(input.maxVotesPerAuthor),
    pinnedAiSummary: null,
    expiresAt,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const pollOptions = Array.isArray(input.pollOptions)
    ? sanitizePollOptions(input.pollOptions)
    : [];
  const hasInitialPoll = pollOptions.length >= MIN_POLL_OPTIONS;
  const pollQuestion = cache.prompt || "Quick poll — pick one:";

  const initialSlot: SlotRecord = {
    id: randomUUID(),
    cacheSlug: chosenSlug,
    authorTokenHash: hashSecret(authorToken),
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
      await backend.insertSlot(optionSlot);
      initialSlots.push(optionSlot);
    }
    cache.updatedAt = cursorIso;
  }

  const view = buildPublicView(
    { cache, slots: initialSlots, votes: [] },
    backend.mode,
    true,
    initialSlot
  );

  return { slug: chosenSlug, hostToken, authorToken, view };
}

export async function getCacheView(
  rawSlug: string,
  auth: AuthContext
): Promise<GetCacheViewResult> {
  const backend = getBackend();
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle) {
    return { status: "not_found" };
  }

  const { isHost, mySlot, pinAuthorized } = resolveIdentity(bundle, auth);
  if (!pinAuthorized) {
    return { status: "pin_required", slug: bundle.cache.slug, hasPin: true };
  }

  return {
    status: "ok",
    view: buildPublicView(bundle, backend.mode, isHost, mySlot),
  };
}

export async function joinCache(
  rawSlug: string,
  auth: AuthContext,
  input: JoinCacheInput
): Promise<JoinCacheResult> {
  const backend = getBackend();
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This cache does not exist or has expired.");
  }

  const { isHost, mySlot, pinAuthorized } = resolveIdentity(bundle, auth);
  if (!pinAuthorized) {
    throw new ApiError(401, "PIN_REQUIRED", "Enter the cache PIN to join.");
  }

  if (mySlot && auth.authorToken?.trim()) {
    return {
      authorToken: auth.authorToken.trim(),
      slotId: mySlot.id,
      view: buildPublicView(bundle, backend.mode, isHost, mySlot),
    };
  }

  if (bundle.cache.isFrozen && !isHost) {
    throw new ApiError(423, "CACHE_FROZEN", "This cache is frozen (read-only).");
  }

  const nowIso = new Date().toISOString();
  const authorToken = generateToken();
  const newSlot = makeSlot(bundle, authorToken, isHost, input, "", nowIso);

  await backend.insertSlot(newSlot);
  bundle.slots.push(newSlot);
  bundle.cache.updatedAt = nowIso;

  return {
    authorToken,
    slotId: newSlot.id,
    view: buildPublicView(bundle, backend.mode, isHost, newSlot),
  };
}

async function loadWritableBundle(backend: CacheBackend, rawSlug: string, auth: AuthContext) {
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This cache does not exist or has expired.");
  }

  const identity = resolveIdentity(bundle, auth);
  if (!identity.pinAuthorized) {
    throw new ApiError(401, "PIN_REQUIRED", "Valid PIN required.");
  }
  if (bundle.cache.isFrozen) {
    throw new ApiError(423, "CACHE_FROZEN", "This cache is frozen and cannot be edited.");
  }

  const authorToken = auth.authorToken?.trim();
  if (authorToken && !identity.mySlot) {
    throw new ApiError(
      403,
      "INVALID_AUTHOR_TOKEN",
      "Author token does not match any author in this cache."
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
  await backend.updateAuthorDisplayName(slug, mySlots[0].authorTokenHash, displayName, updatedAt);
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
  await backend.updateAuthorAvatar(
    slug,
    mySlots[0].authorTokenHash,
    mySlots[0].colorId,
    avatarId,
    updatedAt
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
  nowIso: string
): SlotRecord {
  return {
    id: randomUUID(),
    cacheSlug: bundle.cache.slug,
    authorTokenHash: hashSecret(authorToken),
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

export async function createPost(
  rawSlug: string,
  auth: AuthContext,
  input: CreatePostInput
): Promise<CreatePostResult> {
  const backend = getBackend();
  for (;;) {
    const { bundle, authorToken, isHost, mySlot, mySlots, authorHash } =
      await loadWritableBundle(backend, rawSlug, auth);
    const content = typeof input.content === "string" ? sanitizeContent(input.content) : "";
    if (!content.trim()) {
      throw new ApiError(400, "EMPTY_POST", "Write something before publishing.");
    }

    const parentId = input.parentId?.trim() || null;
    if (parentId) {
      const parent = bundle.slots.find((slot) => slot.id === parentId);
      if (!parent || parent.isHidden || !isPublished(parent)) {
        throw new ApiError(404, "PARENT_NOT_FOUND", "Parent post not found.");
      }
      if (bundle.cache.isBlind && !safeHashEqual(authorHash, parent.authorTokenHash)) {
        throw new ApiError(409, "BLIND_MODE_ACTIVE", "Reveal the cache before replying to sealed posts.");
      }
    }

    const pollOptions =
      !parentId && Array.isArray(input.pollOptions)
        ? sanitizePollOptions(input.pollOptions)
        : [];
    const hasPoll = pollOptions.length >= MIN_POLL_OPTIONS;

    const appendPollOptions = async (
      ownerTemplate: SlotRecord,
      rootPostId: string,
      startIso: string
    ) => {
      if (!hasPoll) return startIso;
      let cursorIso = startIso;
      for (const label of pollOptions) {
        cursorIso = nextSlotTimestamp(cursorIso);
        const optionContent = encodePollOption(label);
        const optionSlot: SlotRecord = {
          ...ownerTemplate,
          id: randomUUID(),
          content: optionContent,
          originalContent: optionContent,
          parentId: rootPostId,
          editedAt: null,
          isHidden: false,
          createdAt: cursorIso,
          updatedAt: cursorIso,
        };
        await backend.insertSlot(optionSlot);
        bundle.slots.push(optionSlot);
        mySlots.push(optionSlot);
      }
      return cursorIso;
    };

    const created = !mySlot || !isEmptyAnchor(mySlot);
    // The identity and vote anchor must come first even when posts share a clock tick.
    const nowIso = mySlot && created
      ? nextSlotTimestamp(mySlot.createdAt)
      : new Date().toISOString();
    const published = { content, originalContent: content, parentId, editedAt: null };

    if (mySlot && authorToken) {
      const displayName = sanitizeName(input.displayName, "");
      let postId: string;
      let ownerSlot: SlotRecord = mySlot;
      if (created) {
        const post: SlotRecord = {
          ...mySlot,
          ...published,
          id: randomUUID(),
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

      const finalIso = await appendPollOptions(ownerSlot, postId, nowIso);

      if (displayName) {
        await renameAuthor(backend, bundle.cache.slug, mySlots, displayName, finalIso);
      }
      if (!created || displayName || hasPoll) {
        await backend.updateCacheRow(bundle.cache.slug, { updatedAt: finalIso });
      }
      bundle.cache.updatedAt = finalIso;

      return {
        authorToken,
        slotId: mySlot.id,
        postId,
        created,
        view: buildPublicView(bundle, backend.mode, isHost, mySlot),
      };
    }

    const newToken = generateToken();
    const post = makeSlot(bundle, newToken, isHost, input, content, nowIso);
    post.parentId = parentId;
    await backend.insertSlot(post);
    bundle.slots.push(post);
    const finalIso = await appendPollOptions(post, post.id, nowIso);
    bundle.cache.updatedAt = finalIso;

    return {
      authorToken: newToken,
      slotId: post.id,
      postId: post.id,
      created: true,
      view: buildPublicView(bundle, backend.mode, isHost, post),
    };
  }
}

export async function updateSlot(
  rawSlug: string,
  auth: AuthContext,
  input: UpdateSlotInput
): Promise<UpdateSlotResult> {
  const backend = getBackend();
  for (;;) {
    const { bundle, authorToken, isHost, mySlot, mySlots } =
      await loadWritableBundle(backend, rawSlug, auth);
    const target = input.postId === undefined
      ? mySlot
      : mySlots.find((slot) => slot.id === input.postId);
    if (input.postId !== undefined && !target) {
      throw new ApiError(403, "FORBIDDEN_POST", "You can only edit your own posts.");
    }

    if (target && mySlot && authorToken) {
      const nowIso = nextSlotTimestamp(target.updatedAt, target.editedAt);
      const patch: SlotPatch = { updatedAt: nowIso };
      if (input.content !== undefined) {
        const content = sanitizeContent(
          input.append && target.content.length > 0
            ? `${target.content}\n${input.content}`
            : input.content
        );
        if (isEmptyAnchor(target)) {
          patch.originalContent = content.trim() ? content : null;
          patch.content = patch.originalContent ?? "";
          patch.editedAt = null;
          if (patch.originalContent !== null) {
            patch.createdAt = nowIso;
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

      if (!(await backend.updateSlotRow(target.id, patch, target))) continue;
      Object.assign(target, patch);
      if (input.displayName !== undefined) {
        const displayName = sanitizeName(input.displayName, mySlot.displayName);
        await renameAuthor(backend, bundle.cache.slug, mySlots, displayName, nowIso);
      }
      if (input.avatarId !== undefined) {
        const nextAvatarId =
          input.avatarId === null || input.avatarId === ""
            ? null
            : sanitizeAvatarId(input.avatarId);
        if (input.avatarId !== null && input.avatarId !== "" && !nextAvatarId) {
          throw new ApiError(400, "INVALID_AVATAR", "Unknown avatar selection.");
        }
        await changeAuthorAvatar(backend, bundle.cache.slug, mySlots, nextAvatarId, nowIso);
      }
      await backend.updateCacheRow(bundle.cache.slug, { updatedAt: nowIso });
      bundle.cache.updatedAt = nowIso;

      return {
        authorToken,
        slotId: mySlot.id,
        created: false,
        view: buildPublicView(bundle, backend.mode, isHost, mySlot),
      };
    }

    // The Agent API can mint a token on the first PUT.
    const nowIso = new Date().toISOString();
    const newToken = generateToken();
    const content = sanitizeContent(input.content ?? "");
    const newSlot = makeSlot(bundle, newToken, isHost, input, content.trim() ? content : "", nowIso);
    await backend.insertSlot(newSlot);
    bundle.slots.push(newSlot);
    bundle.cache.updatedAt = nowIso;

    return {
      authorToken: newToken,
      slotId: newSlot.id,
      created: true,
      view: buildPublicView(bundle, backend.mode, isHost, newSlot),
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
    throw new ApiError(404, "NOT_FOUND", "This cache does not exist or has expired.");
  }

  const { isHost, mySlot, authorHash, pinAuthorized } = resolveIdentity(bundle, auth);
  if (!pinAuthorized) {
    throw new ApiError(401, "PIN_REQUIRED", "Valid PIN required.");
  }
  if (!mySlot) {
    throw new ApiError(403, "JOIN_REQUIRED", "Join the cache before voting.");
  }
  if (bundle.cache.isFrozen) {
    throw new ApiError(423, "CACHE_FROZEN", "Voting is locked while the cache is frozen.");
  }
  if (!bundle.cache.votingEnabled) {
    throw new ApiError(403, "VOTING_DISABLED", "Voting is currently disabled by the host.");
  }

  const target = bundle.slots.find((s) => s.id === targetSlotId && !s.isHidden);
  if (!target || !isPublished(target)) {
    throw new ApiError(404, "SLOT_NOT_FOUND", "Target entry not found.");
  }
  if (bundle.cache.isBlind && !safeHashEqual(authorHash, target.authorTokenHash)) {
    throw new ApiError(
      409,
      "BLIND_MODE_ACTIVE",
      "Reveal barriers before voting on sealed lanes."
    );
  }

  const existingIdx = bundle.votes.findIndex(
    (v) => v.voterSlotId === mySlot.id && v.targetSlotId === targetSlotId
  );

  if (existingIdx >= 0) {
    await backend.removeVote(bundle.cache.slug, mySlot.id, targetSlotId);
    bundle.votes.splice(existingIdx, 1);
  } else {
    // Single-choice Twitter poll behavior: voting for a poll option automatically
    // replaces any previous vote on another option in the same poll.
    if (target.parentId && isPollOptionContent(target.content)) {
      const siblingOptionIds = new Set(
        bundle.slots
          .filter(
            (slot) =>
              slot.id !== target.id &&
              slot.parentId === target.parentId &&
              !slot.isHidden &&
              isPollOptionContent(slot.content)
          )
          .map((slot) => slot.id)
      );
      for (let i = bundle.votes.length - 1; i >= 0; i--) {
        const existingVote = bundle.votes[i];
        if (
          existingVote.voterSlotId === mySlot.id &&
          siblingOptionIds.has(existingVote.targetSlotId)
        ) {
          await backend.removeVote(
            bundle.cache.slug,
            mySlot.id,
            existingVote.targetSlotId
          );
          bundle.votes.splice(i, 1);
        }
      }
    }

    const activeVotableSlotIds = new Set(
      bundle.slots.filter((slot) => !slot.isHidden && isPublished(slot)).map((slot) => slot.id)
    );
    const myCurrentVotes = bundle.votes.filter(
      (v) => v.voterSlotId === mySlot.id && activeVotableSlotIds.has(v.targetSlotId)
    ).length;
    if (
      bundle.cache.maxVotesPerAuthor > 0 &&
      myCurrentVotes >= bundle.cache.maxVotesPerAuthor
    ) {
      throw new ApiError(
        409,
        "VOTE_LIMIT_REACHED",
        `You've used all ${bundle.cache.maxVotesPerAuthor} votes. Remove one to vote here.`
      );
    }
    const vote: VoteRecord = {
      cacheSlug: bundle.cache.slug,
      voterSlotId: mySlot.id,
      targetSlotId,
      createdAt: new Date().toISOString(),
    };
    await backend.addVote(vote);
    bundle.votes.push(vote);
  }

  return buildPublicView(bundle, backend.mode, isHost, mySlot);
}

export async function updateHostSettings(
  rawSlug: string,
  auth: AuthContext,
  patch: HostPatchInput
): Promise<PublicCacheView> {
  const backend = getBackend();
  const bundle = await loadActiveBundle(backend, rawSlug);
  if (!bundle) {
    throw new ApiError(404, "NOT_FOUND", "This cache does not exist or has expired.");
  }

  const { isHost, mySlot } = resolveIdentity(bundle, auth);
  if (!isHost) {
    throw new ApiError(403, "HOST_REQUIRED", "Only the cache host can change room settings.");
  }

  const nowIso = new Date().toISOString();
  const cachePatch: Partial<CacheRecord> = { updatedAt: nowIso };

  if (patch.prompt !== undefined) {
    cachePatch.prompt = sanitizePrompt(patch.prompt);
  }
  if (patch.isBlind !== undefined) {
    cachePatch.isBlind = Boolean(patch.isBlind);
    // Prevent a previously pinned synthesis from leaking newly sealed entries.
    if (cachePatch.isBlind) {
      cachePatch.pinnedAiSummary = null;
    }
  }
  if (patch.isFrozen !== undefined) {
    cachePatch.isFrozen = Boolean(patch.isFrozen);
  }
  if (patch.votingEnabled !== undefined) {
    cachePatch.votingEnabled = Boolean(patch.votingEnabled);
  }
  if (patch.maxVotesPerAuthor !== undefined) {
    cachePatch.maxVotesPerAuthor = clampMaxVotes(patch.maxVotesPerAuthor);
  }
  if (patch.pin !== undefined) {
    cachePatch.pinHash =
      patch.pin === null || patch.pin.trim() === ""
        ? null
        : hashPin(bundle.cache.slug, validatePinOrThrow(patch.pin));
  }
  if (patch.ttlHours !== undefined) {
    const ttl = clampTtlHours(patch.ttlHours);
    cachePatch.expiresAt = new Date(Date.now() + ttl * 60 * 60 * 1000).toISOString();
  }
  if (patch.pinnedAiSummary !== undefined) {
    cachePatch.pinnedAiSummary = patch.pinnedAiSummary;
  }

  if (patch.hideSlotId) {
    const slot = bundle.slots.find((s) => s.id === patch.hideSlotId);
    if (slot) {
      await backend.updateSlotRow(slot.id, { isHidden: true, updatedAt: nowIso });
      slot.isHidden = true;
      slot.updatedAt = nowIso;
      // Clear any pinned synthesis that may have quoted the newly hidden lane.
      cachePatch.pinnedAiSummary = null;
    }
  }

  if (patch.unhideSlotId) {
    const slot = bundle.slots.find((s) => s.id === patch.unhideSlotId);
    if (slot) {
      await backend.updateSlotRow(slot.id, { isHidden: false, updatedAt: nowIso });
      slot.isHidden = false;
      slot.updatedAt = nowIso;
    }
  }

  await backend.updateCacheRow(bundle.cache.slug, cachePatch);
  Object.assign(bundle.cache, cachePatch);

  return buildPublicView(bundle, backend.mode, true, mySlot);
}
