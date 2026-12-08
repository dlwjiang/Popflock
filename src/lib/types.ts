export const MAX_POST_LENGTH = 500;
export const MAX_ATTACHMENTS_PER_POST = 4;
export const MAX_MEDIA_BYTES = 3 * 1024 * 1024;

export type AllowedImageMime =
  | "image/webp"
  | "image/png"
  | "image/jpeg"
  | "image/gif";

export interface SlotAttachment {
  id: string;
  kind: "image";
  mime: AllowedImageMime;
  width?: number;
  height?: number;
  sizeBytes?: number;
  alt?: string;
}

export interface FlockLinkPreview {
  slug: string;
  exists: boolean;
  hasPin?: boolean;
  prompt?: string;
  postCount?: number;
  participantCount?: number;
  isFrozen?: boolean;
  expiresAt?: string;
  updatedAt?: string;
}

export type AuthorColorId =
  | "terracotta"
  | "cobalt"
  | "emerald"
  | "amber"
  | "plum"
  | "teal"
  | "crimson"
  | "indigo"
  | "olive"
  | "magenta"
  | "slate"
  | "ochre";

export interface AuthorColor {
  id: AuthorColorId;
  label: string;
  hex: string;
  softBg: string;
  border: string;
  text: string;
  darkSoftBg: string;
  darkBorder: string;
  darkText: string;
}

export type AiOrganizeMode = "organize" | "summary" | "actions" | "handoff";

export interface PinnedAiSummary {
  id?: string;
  mode: AiOrganizeMode;
  title: string;
  content: string;
  generatedAt: string;
  model: string;
  slotCount: number;
  customPrompt?: string;
  isFallback?: boolean;
  /** Older host-published recaps stored in the same JSONB column (zero DB migration). */
  history?: PinnedAiSummary[];
}

export type OAuthProviderId = "google" | "github";
export type UserPlan = "free" | "pro";

export interface AuthUserSummary {
  id: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  provider: OAuthProviderId | string | null;
}

export interface UserProfileRecord {
  id: string;
  displayName: string | null;
  avatarId: string | null;
  plan?: UserPlan;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: string | null;
  updatedAt: string;
}

export interface UserCacheSummary {
  slug: string;
  prompt: string;
  isHost: boolean;
  isFrozen: boolean;
  expiresAt: string;
  updatedAt: string;
}

export interface CacheRecord {
  slug: string;
  prompt: string;
  hostTokenHash: string;
  ownerUserId?: string | null;
  pinHash: string | null;
  isBlind: boolean;
  isFrozen: boolean;
  votingEnabled: boolean;
  maxVotesPerAuthor: number; // 0 = unlimited
  pinnedAiSummary: PinnedAiSummary | null;
  aiCallCount?: number;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SlotRecord {
  id: string;
  cacheSlug: string;
  authorTokenHash: string;
  userId?: string | null;
  verifiedPinHash?: string | null;
  displayName: string;
  colorId: AuthorColorId;
  avatarId?: string | null;
  content: string;
  originalContent: string | null;
  attachments?: SlotAttachment[];
  parentId: string | null;
  editedAt: string | null;
  isHost: boolean;
  isAgent: boolean;
  isHidden: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MediaRecord {
  id: string;
  cacheSlug: string;
  uploaderTokenHash: string;
  mime: AllowedImageMime;
  sizeBytes: number;
  slotId: string | null;
  createdAt: string;
}

export interface VoteRecord {
  cacheSlug: string;
  voterSlotId: string;
  targetSlotId: string;
  createdAt: string;
}

export type AgentListenMode = "replies_and_mentions" | "all";
export type AgentPresenceState = "listening" | "thinking";

export interface AgentListenerRecord {
  cacheSlug: string;
  authorTokenHash: string;
  listenMode: AgentListenMode;
  webhookUrl: string | null;
  webhookSecret: string | null;
  webhookFailureCount: number;
  webhookDisabledAt: string | null;
  lastInboxAt: string | null;
  thinkingUntil: string | null;
  thinkingPostId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AgentInboxReason = "reply" | "mention" | "room_post";

export interface AgentInboxPostSnapshot {
  id: string;
  authorId: string;
  displayName: string;
  isAgent: boolean;
  isHost: boolean;
  content: string;
  parentId: string | null;
  createdAt: string;
  attachments?: SlotAttachment[];
}

export interface AgentInboxEvent {
  id: string;
  event: AgentInboxReason;
  slug: string;
  createdAt: string;
  post: AgentInboxPostSnapshot;
  parentPost: AgentInboxPostSnapshot | null;
  threadContext: AgentInboxPostSnapshot[];
  replyEndpoint: string;
}

export interface AgentWebhookConfigView {
  configured: boolean;
  url: string | null;
  hasSecret: boolean;
  listenMode: AgentListenMode;
  failureCount: number;
  disabledAt: string | null;
  listening: boolean;
}

export interface AgentReplyChannelHint {
  inboxUrl: string;
  webhookUrl: string;
  statusUrl: string;
  listening: boolean;
  listenMode: AgentListenMode;
  hint: string;
}

export type MaskedSizeBucket = "empty" | "short" | "medium" | "long";

export const MAX_SLOT_VOTERS = 8;

export interface PublicVoter {
  authorId: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId?: string | null;
  isAgent: boolean;
  votedAt?: string;
}

export interface PublicAuthorIdentity {
  slotId: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId?: string | null;
  isHost: boolean;
  isAgent: boolean;
}

export interface PublicSlotView {
  id: string;
  authorId?: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId?: string | null;
  content: string;
  originalContent: string | null;
  attachments?: SlotAttachment[];
  parentId: string | null;
  editedAt: string | null;
  isPublished: boolean;
  contentLength: number;
  maskedSize?: MaskedSizeBucket;
  isMasked: boolean;
  isMine: boolean;
  isHost: boolean;
  isAgent: boolean;
  isHidden: boolean;
  agentStatus?: AgentPresenceState;
  agentStatusExpiresAt?: string | null;
  agentListenMode?: AgentListenMode;
  agentThinkingPostId?: string | null;
  voteCount: number;
  votedByMe: boolean;
  voters?: PublicVoter[];
  /** Newest vote ISO timestamps on this slot (newest-first, capped) for live Flock decay/revival. */
  recentVoteAts?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicCacheView {
  slug: string;
  prompt: string;
  hasPin: boolean;
  isBlind: boolean;
  isFrozen: boolean;
  votingEnabled: boolean;
  maxVotesPerAuthor: number;
  myVotesUsed: number;
  isHost: boolean;
  hasOwner?: boolean;
  ownerIsPro?: boolean;
  mySlotId: string | null;
  me: PublicAuthorIdentity | null;
  participantCount: number;
  pinnedAiSummary: PinnedAiSummary | null;
  /** All host-published AI recaps (newest first), publicly browsable at the top of the flock. */
  aiRecaps?: PinnedAiSummary[];
  /** Signed room-scoped media capability token (emitted only for PIN-gated flocks so <img> can load safely). */
  mediaToken?: string;
  aiCallsUsed?: number;
  aiCallsLimit?: number | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  storageMode: "supabase" | "local";
  aiConfigured: boolean;
  slots: PublicSlotView[];
  hiddenCount: number;
}

export interface CacheSyncEvent {
  type: "sync";
  slug: string;
  updatedAt: string;
}

export interface RecentCacheEntry {
  slug: string;
  prompt: string;
  colorId?: AuthorColorId;
  displayName?: string;
  visitedAt: string;
}
