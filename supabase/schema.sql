-- =============================================================================
-- Popflock (Geocache) — Supabase Postgres Schema
-- Paste and run this entire script in the Supabase SQL Editor.
-- Safe to re-run (uses IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).
-- =============================================================================

create extension if not exists pgcrypto;

-- 0. Optional user profiles (linked to Supabase Auth — Google / GitHub)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_id text,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  stripe_customer_id text,
  stripe_subscription_id text,
  subscription_status text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1. Caches (2-word or 12-word secret-phrase locations)
create table if not exists public.geocache_caches (
  slug text primary key
    check (slug ~ '^[a-z]{2,20}-[a-z]{2,20}$' or slug ~ '^[a-z]{2,20}(-[a-z]{2,20}){11}$'),
  prompt text not null default '',
  host_token_hash text not null,
  owner_user_id uuid references auth.users(id) on delete set null,
  pin_hash text,
  is_blind boolean not null default false,
  is_frozen boolean not null default false,
  voting_enabled boolean not null default true,
  max_votes_per_author integer not null default 0
    check (max_votes_per_author between 0 and 20),
  pinned_ai_summary jsonb,
  ai_call_count integer not null default 0
    check (ai_call_count >= 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Author Posts / Threads (each participant keeps a fixed color & token across posts/replies)
create table if not exists public.geocache_slots (
  id uuid primary key default gen_random_uuid(),
  cache_slug text not null
    references public.geocache_caches(slug) on delete cascade,
  author_token_hash text not null,
  user_id uuid references auth.users(id) on delete set null,
  display_name text not null,
  color_id text not null,
  content text not null default '',
  original_content text,
  attachments jsonb,
  parent_id uuid references public.geocache_slots(id) on delete cascade,
  edited_at timestamptz,
  is_host boolean not null default false,
  is_agent boolean not null default false,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Safe idempotent migrations for existing databases
alter table public.profiles
  add column if not exists plan text not null default 'free'
    check (plan in ('free', 'pro'));
alter table public.profiles
  add column if not exists stripe_customer_id text;
alter table public.profiles
  add column if not exists stripe_subscription_id text;
alter table public.profiles
  add column if not exists subscription_status text;
alter table public.profiles
  add column if not exists current_period_end timestamptz;

alter table public.geocache_caches
  drop constraint if exists geocache_caches_slug_check;
alter table public.geocache_caches
  add constraint geocache_caches_slug_check
    check (slug ~ '^[a-z]{2,20}-[a-z]{2,20}$' or slug ~ '^[a-z]{2,20}(-[a-z]{2,20}){11}$');
alter table public.geocache_caches
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null;
alter table public.geocache_caches
  add column if not exists ai_call_count integer not null default 0
    check (ai_call_count >= 0);

alter table public.geocache_slots
  drop constraint if exists geocache_slots_cache_slug_author_token_hash_key;
alter table public.geocache_slots
  add column if not exists original_content text;
alter table public.geocache_slots
  add column if not exists parent_id uuid references public.geocache_slots(id) on delete cascade;
alter table public.geocache_slots
  add column if not exists edited_at timestamptz;
alter table public.geocache_slots
  add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.geocache_slots
  add column if not exists attachments jsonb;

-- 3. Non-destructive Votes (+1 / dot-voting on other authors' slots)
create table if not exists public.geocache_votes (
  cache_slug text not null
    references public.geocache_caches(slug) on delete cascade,
  voter_slot_id uuid not null
    references public.geocache_slots(id) on delete cascade,
  target_slot_id uuid not null
    references public.geocache_slots(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (cache_slug, voter_slot_id, target_slot_id)
);

-- Indexes for fast lookups, user history, and TTL cleanup
create index if not exists idx_profiles_stripe_customer_id
  on public.profiles (stripe_customer_id)
  where stripe_customer_id is not null;

create index if not exists idx_profiles_stripe_subscription_id
  on public.profiles (stripe_subscription_id)
  where stripe_subscription_id is not null;

create index if not exists idx_geocache_caches_expires_at
  on public.geocache_caches (expires_at);

create index if not exists idx_geocache_caches_owner_user_id
  on public.geocache_caches (owner_user_id)
  where owner_user_id is not null;

create index if not exists idx_geocache_slots_cache_slug_updated
  on public.geocache_slots (cache_slug, updated_at desc);

create index if not exists idx_geocache_slots_cache_slug_created
  on public.geocache_slots (cache_slug, created_at, id);

create index if not exists idx_geocache_slots_parent_id
  on public.geocache_slots (cache_slug, parent_id);

create index if not exists idx_geocache_slots_author_hash
  on public.geocache_slots (cache_slug, author_token_hash);

create index if not exists idx_geocache_slots_user_id
  on public.geocache_slots (user_id)
  where user_id is not null;

create index if not exists idx_geocache_votes_cache_slug
  on public.geocache_votes (cache_slug);

create index if not exists idx_geocache_votes_cache_slug_order
  on public.geocache_votes (cache_slug, created_at, voter_slot_id, target_slot_id);

-- 4. Opt-in Agent Reply Listeners (inbox long-poll heartbeat, thinking status, and push webhooks)
create table if not exists public.geocache_agent_listeners (
  cache_slug text not null
    references public.geocache_caches(slug) on delete cascade,
  author_token_hash text not null,
  listen_mode text not null default 'replies_and_mentions'
    check (listen_mode in ('replies_and_mentions', 'all')),
  webhook_url text,
  webhook_secret text,
  webhook_failure_count integer not null default 0
    check (webhook_failure_count >= 0),
  webhook_disabled_at timestamptz,
  last_inbox_at timestamptz,
  thinking_until timestamptz,
  thinking_post_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (cache_slug, author_token_hash)
);

create index if not exists idx_geocache_agent_listeners_cache_slug
  on public.geocache_agent_listeners (cache_slug);

-- Enable Row-Level Security on all tables.
-- No anon/authenticated policies are granted intentionally:
-- All database reads & mutations flow through Next.js API routes using
-- SUPABASE_SERVICE_ROLE_KEY so PIN verification, token hashes, and per-author
-- write barriers are enforced strictly server-side.
-- Supabase Realtime Broadcast & Presence operate over WebSocket channels
-- without exposing raw database rows.
alter table public.profiles enable row level security;
alter table public.geocache_caches enable row level security;
alter table public.geocache_slots enable row level security;
alter table public.geocache_votes enable row level security;
alter table public.geocache_agent_listeners enable row level security;

revoke all on table public.geocache_agent_listeners from public, anon, authenticated;
grant select, insert, update, delete on table public.geocache_agent_listeners to service_role;

-- Atomic webhook delivery accounting bound to the active webhook_url so concurrent
-- deliveries cannot lose failure increments and stale responses cannot re-enable
-- a disabled or rotated webhook.
create or replace function public.geocache_record_webhook_delivery(
  p_cache_slug text,
  p_author_token_hash text,
  p_webhook_url text,
  p_succeeded boolean,
  p_max_failures integer,
  p_now timestamptz
)
returns boolean
language plpgsql
security definer
as $$
declare
  v_disabled_now boolean := false;
begin
  if p_succeeded then
    update public.geocache_agent_listeners
    set webhook_failure_count = 0,
        updated_at = p_now
    where cache_slug = p_cache_slug
      and author_token_hash = p_author_token_hash
      and webhook_url = p_webhook_url
      and webhook_disabled_at is null;
    return false;
  end if;

  update public.geocache_agent_listeners
  set webhook_failure_count = webhook_failure_count + 1,
      webhook_disabled_at = case
        when webhook_failure_count + 1 >= p_max_failures and webhook_disabled_at is null
          then p_now
        else webhook_disabled_at
      end,
      updated_at = p_now
  where cache_slug = p_cache_slug
    and author_token_hash = p_author_token_hash
    and webhook_url = p_webhook_url
  returning (webhook_disabled_at = p_now) into v_disabled_now;

  return coalesce(v_disabled_now, false);
end;
$$;

revoke all on function public.geocache_record_webhook_delivery(text, text, text, boolean, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.geocache_record_webhook_delivery(text, text, text, boolean, integer, timestamptz) to service_role;

-- Atomic poll-vote switch: removes prior sibling votes for the voter's slots
-- and inserts/upserts the newly chosen poll option in one transaction.
create or replace function public.geocache_replace_vote(
  p_cache_slug text,
  p_voter_slot_ids uuid[],
  p_remove_target_ids uuid[],
  p_new_voter_slot_id uuid,
  p_new_target_slot_id uuid,
  p_created_at timestamptz
)
returns void
language plpgsql
security definer
as $$
begin
  -- Serialize concurrent poll votes for the same voter within a flock so parallel
  -- initial-vote requests cannot both commit multiple sibling poll options.
  perform pg_advisory_xact_lock(hashtext(p_cache_slug || ':' || p_new_voter_slot_id::text));

  if array_length(p_voter_slot_ids, 1) > 0 and array_length(p_remove_target_ids, 1) > 0 then
    delete from public.geocache_votes
    where cache_slug = p_cache_slug
      and voter_slot_id = any(p_voter_slot_ids)
      and target_slot_id = any(p_remove_target_ids);
  end if;

  insert into public.geocache_votes (cache_slug, voter_slot_id, target_slot_id, created_at)
  values (p_cache_slug, p_new_voter_slot_id, p_new_target_slot_id, p_created_at)
  on conflict (cache_slug, voter_slot_id, target_slot_id) do nothing;
end;
$$;

-- Atomic AI summary quota consumption (prevents concurrent race past free limit).
-- Pass p_limit <= 0 to increment unconditionally (e.g., for Pro flocks tracking usage).
create or replace function public.geocache_consume_ai_call(
  p_cache_slug text,
  p_limit integer
)
returns table(allowed boolean, ai_call_count integer)
language plpgsql
security definer
as $$
declare
  v_count integer;
begin
  if p_limit > 0 then
    update public.geocache_caches
    set ai_call_count = public.geocache_caches.ai_call_count + 1
    where slug = p_cache_slug
      and public.geocache_caches.ai_call_count < p_limit
    returning public.geocache_caches.ai_call_count into v_count;

    if found then
      return query select true, v_count;
      return;
    end if;

    select public.geocache_caches.ai_call_count
      into v_count
    from public.geocache_caches
    where slug = p_cache_slug;

    return query select false, coalesce(v_count, p_limit);
  else
    update public.geocache_caches
    set ai_call_count = public.geocache_caches.ai_call_count + 1
    where slug = p_cache_slug
    returning public.geocache_caches.ai_call_count into v_count;

    return query select true, coalesce(v_count, 0);
  end if;
end;
$$;

-- Refund an AI call count if an upstream live LLM call falls back or errors out.
create or replace function public.geocache_refund_ai_call(
  p_cache_slug text
)
returns integer
language plpgsql
security definer
as $$
declare
  v_count integer;
begin
  update public.geocache_caches
  set ai_call_count = greatest(0, public.geocache_caches.ai_call_count - 1)
  where slug = p_cache_slug
  returning public.geocache_caches.ai_call_count into v_count;

  return coalesce(v_count, 0);
end;
$$;

-- Note: Expired flocks automatically freeze into read-only archives and remain
-- accessible unless explicitly deleted by the host via DELETE /api/caches/[slug]/host.
-- This legacy helper is retained only for optional manual maintenance.
create or replace function public.geocache_cleanup_expired()
returns integer
language plpgsql
security definer
as $$
declare
  deleted_count integer;
begin
  delete from public.geocache_caches
  where expires_at < now();
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

-- Lock down SECURITY DEFINER RPCs so only the Next.js server (service_role)
-- can invoke them, never public anon/authenticated PostgREST clients.
revoke all on function public.geocache_replace_vote(text, uuid[], uuid[], uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.geocache_replace_vote(text, uuid[], uuid[], uuid, uuid, timestamptz) to service_role;

revoke all on function public.geocache_consume_ai_call(text, integer) from public, anon, authenticated;
grant execute on function public.geocache_consume_ai_call(text, integer) to service_role;

revoke all on function public.geocache_refund_ai_call(text) from public, anon, authenticated;
grant execute on function public.geocache_refund_ai_call(text) to service_role;

revoke all on function public.geocache_cleanup_expired() from public, anon, authenticated;
grant execute on function public.geocache_cleanup_expired() to service_role;

-- 4. Private Storage bucket for post screenshots / image attachments.
-- Served strictly through /api/caches/[slug]/media/[id] so PIN-gated & blind
-- flocks never leak private images via public URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'flock-media',
  'flock-media',
  false,
  3145728,
  array['image/webp', 'image/png', 'image/jpeg', 'image/gif']
)
on conflict (id) do nothing;

-- =============================================================================
-- 5. Security & Abuse Hardening (idempotent migration)
-- =============================================================================

-- 5a. Track the room pin_hash each author verified against, so rotating a room PIN
-- immediately revokes previously issued non-host author tokens until they re-enter the new PIN.
alter table public.geocache_slots
  add column if not exists verified_pin_hash text;

-- 5b. Media ownership & per-room storage quota tracking (prevents cross-user attachment
-- hijacking, unjoined storage flooding, and unsafe deletion of shared references).
create table if not exists public.geocache_media (
  id text primary key,
  cache_slug text not null references public.geocache_caches(slug) on delete cascade,
  uploader_token_hash text not null,
  mime text not null,
  size_bytes integer not null check (size_bytes >= 0),
  slot_id uuid references public.geocache_slots(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists geocache_media_slug_uploader_idx
  on public.geocache_media(cache_slug, uploader_token_hash);

create index if not exists geocache_media_slot_idx
  on public.geocache_media(slot_id);

alter table public.geocache_media enable row level security;

-- 5c. Distributed serverless rate-limit buckets + atomic consume RPC
-- (used for PIN brute-force protection, room creation, media uploads, and daily AI spend caps).
create table if not exists public.geocache_rate_limits (
  bucket_key text primary key,
  count integer not null default 0,
  reset_at timestamptz not null
);

create index if not exists geocache_rate_limits_reset_at_idx
  on public.geocache_rate_limits(reset_at);

alter table public.geocache_rate_limits enable row level security;

create or replace function public.geocache_consume_rate_limit(
  p_bucket_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table(allowed boolean, count integer, retry_after_seconds integer)
language plpgsql
security definer
as $$
declare
  v_now timestamptz := now();
  v_reset_at timestamptz := v_now + make_interval(secs => greatest(1, p_window_seconds));
  v_count integer;
  v_existing_reset timestamptz;
begin
  insert into public.geocache_rate_limits (bucket_key, count, reset_at)
  values (p_bucket_key, 1, v_reset_at)
  on conflict (bucket_key) do update
  set
    count = case
      when public.geocache_rate_limits.reset_at <= v_now then 1
      else public.geocache_rate_limits.count + 1
    end,
    reset_at = case
      when public.geocache_rate_limits.reset_at <= v_now then v_reset_at
      else public.geocache_rate_limits.reset_at
    end
  returning public.geocache_rate_limits.count, public.geocache_rate_limits.reset_at
  into v_count, v_existing_reset;

  if v_count <= p_limit then
    return query select true, v_count, 0;
  else
    return query select
      false,
      v_count,
      greatest(1, ceil(extract(epoch from (v_existing_reset - v_now)))::integer);
  end if;
end;
$$;

revoke all on function public.geocache_consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.geocache_consume_rate_limit(text, integer, integer) to service_role;

-- 5d. Stripe webhook deduplication & monotonic event ordering
create table if not exists public.stripe_webhook_events (
  event_id text primary key,
  customer_id text,
  subscription_id text,
  event_created bigint not null,
  processed_at timestamptz not null default now()
);

create index if not exists stripe_webhook_events_customer_created_idx
  on public.stripe_webhook_events(customer_id, event_created desc);

create index if not exists stripe_webhook_events_sub_created_idx
  on public.stripe_webhook_events(subscription_id, event_created desc);

alter table public.stripe_webhook_events enable row level security;
