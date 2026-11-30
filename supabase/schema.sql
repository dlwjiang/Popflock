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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1. Caches (2-word locations)
create table if not exists public.geocache_caches (
  slug text primary key
    check (slug ~ '^[a-z]{2,20}-[a-z]{2,20}$'),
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
  parent_id uuid references public.geocache_slots(id) on delete cascade,
  edited_at timestamptz,
  is_host boolean not null default false,
  is_agent boolean not null default false,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Safe idempotent migrations for existing databases
alter table public.geocache_caches
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null;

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
