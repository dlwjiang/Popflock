-- =============================================================================
-- Geocache — Supabase Postgres Schema
-- Paste and run this entire script in the Supabase SQL Editor.
-- Safe to re-run (uses IF NOT EXISTS).
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Caches (2-word locations)
create table if not exists public.geocache_caches (
  slug text primary key
    check (slug ~ '^[a-z]{2,20}-[a-z]{2,20}$'),
  prompt text not null default '',
  host_token_hash text not null,
  pin_hash text,
  is_blind boolean not null default false,
  is_frozen boolean not null default false,
  voting_enabled boolean not null default true,
  max_votes_per_author integer not null default 3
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

-- Safe idempotent migration for existing databases upgrading from 1-lane-per-author
alter table public.geocache_slots
  drop constraint if exists geocache_slots_cache_slug_author_token_hash_key;
alter table public.geocache_slots
  add column if not exists original_content text;
alter table public.geocache_slots
  add column if not exists parent_id uuid references public.geocache_slots(id) on delete cascade;
alter table public.geocache_slots
  add column if not exists edited_at timestamptz;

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

-- Indexes for fast lookups and TTL cleanup
create index if not exists idx_geocache_caches_expires_at
  on public.geocache_caches (expires_at);

create index if not exists idx_geocache_slots_cache_slug_updated
  on public.geocache_slots (cache_slug, updated_at desc);

create index if not exists idx_geocache_slots_parent_id
  on public.geocache_slots (cache_slug, parent_id);

create index if not exists idx_geocache_slots_author_hash
  on public.geocache_slots (cache_slug, author_token_hash);

create index if not exists idx_geocache_votes_cache_slug
  on public.geocache_votes (cache_slug);

-- Enable Row-Level Security on all tables.
-- No anon/authenticated policies are granted intentionally:
-- All database reads & mutations flow through Next.js API routes using
-- SUPABASE_SERVICE_ROLE_KEY so PIN verification, Blind Mode redaction,
-- token hashes, and per-author write barriers are enforced strictly server-side.
-- Supabase Realtime Broadcast & Presence operate over WebSocket channels
-- without exposing raw database rows.
alter table public.geocache_caches enable row level security;
alter table public.geocache_slots enable row level security;
alter table public.geocache_votes enable row level security;

-- Optional helper function to purge expired caches (can be scheduled via pg_cron)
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
