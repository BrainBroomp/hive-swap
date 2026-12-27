-- HiveSwap — Supabase Postgres schema for Explore (public hives + Google OAuth votes)
--
-- HOW TO RUN
--   1. Create a Supabase project (https://supabase.com/dashboard → New project).
--   2. Open Project → SQL Editor → New query, paste this entire file, click Run.
--   3. Enable the Google auth provider (Authentication → Providers → Google) and set
--      the redirect URI in Google Cloud to: https://<project-ref>.supabase.co/auth/v1/callback
--   4. In Supabase Authentication → URL Configuration set Site URL to
--      https://brainbroomp.github.io/hive-swap/ and add the same URL to Redirect URLs.
--   5. Copy Project URL + anon (publishable) key into your build env
--      (VITE_HIVESWAP_SUPABASE_URL / VITE_HIVESWAP_SUPABASE_ANON_KEY).
--      See docs/supabase-setup.md for the full walkthrough.
--
-- WHAT TO REPLACE
--   Nothing is required to run this schema as-is. Optional customisations:
--     * 'Anonymous' default for author_name below (or make author_name nullable).
--     * The 80/60/280 length limits if you want stricter/looser input caps.
--     * Site URL / redirect URI in Supabase + Google Cloud (use YOUR project ref).
--   NEVER put the service_role key in the client or in this file.
--
-- DESIGN NOTES
--   * Counters (likes/dislikes) are maintained by an AFTER INSERT/UPDATE/DELETE
--     trigger on votes, so a single source of truth (votes rows) can never drift
--     from the counters. A view alternative was rejected because the client API
--     needs mutable counter columns for indexed sorting and optimistic vote
--     responses, and RLS on base tables is simpler than on a security_invoker view.
--   * net_likes is a STORED generated column so sort=top can use a plain index.
--   * RLS: hives and votes are world-readable; writes are restricted to the row's
--     auth.uid(). The anon key is public-safe ONLY because RLS is enabled below.

-- No extensions required: gen_random_uuid() is built in on Postgres 13+ (Supabase default).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.hives (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  size integer not null check (size in (25, 30, 35, 40, 45, 50)),
  -- Cell = { bee: text, gifted: boolean, mutation: text | null } | null
  cells jsonb not null check (
    jsonb_typeof(cells) = 'array'
    and jsonb_array_length(cells) = size
  ),
  target_cells jsonb check (
    target_cells is null
    or (jsonb_typeof(target_cells) = 'array' and jsonb_array_length(target_cells) = size)
  ),
  color text not null check (color in ('red', 'blue', 'mixed', 'colorless')),
  author_id uuid not null references auth.users (id) on delete cascade,
  author_name text not null default 'Anonymous'
    check (char_length(btrim(author_name)) between 1 and 60),
  note text check (note is null or char_length(note) <= 280),
  likes integer not null default 0 check (likes >= 0),
  dislikes integer not null default 0 check (dislikes >= 0),
  net_likes integer generated always as (likes - dislikes) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.votes (
  hive_id uuid not null references public.hives (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  value smallint not null check (value in (1, -1)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (hive_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Triggers: updated_at + authoritative vote counters
-- ---------------------------------------------------------------------------
create or replace function public.hiveswap_set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists hives_set_updated_at on public.hives;
create trigger hives_set_updated_at
  before update on public.hives
  for each row execute function public.hiveswap_set_updated_at();

drop trigger if exists votes_set_updated_at on public.votes;
create trigger votes_set_updated_at
  before update on public.votes
  for each row execute function public.hiveswap_set_updated_at();

create or replace function public.hiveswap_sync_vote_counts()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  target uuid := coalesce(new.hive_id, old.hive_id);
begin
  update public.hives h
     set likes = coalesce((select count(*) from public.votes v where v.hive_id = target and v.value = 1), 0),
         dislikes = coalesce((select count(*) from public.votes v where v.hive_id = target and v.value = -1), 0)
   where h.id = target;
  return null;
end;
$$;

drop trigger if exists votes_sync_hive_counts on public.votes;
create trigger votes_sync_hive_counts
  after insert or update or delete on public.votes
  for each row execute function public.hiveswap_sync_vote_counts();

-- ---------------------------------------------------------------------------
-- Indexes: sort=top / sort=new + color & size filters + own-vote lookup
-- ---------------------------------------------------------------------------
create index if not exists hives_top_idx
  on public.hives (net_likes desc, created_at desc, id);
create index if not exists hives_new_idx
  on public.hives (created_at desc, id);
create index if not exists hives_color_size_idx
  on public.hives (color, size);
create index if not exists hives_author_idx
  on public.hives (author_id);
create index if not exists votes_user_idx
  on public.votes (user_id);

-- ---------------------------------------------------------------------------
-- Row Level Security (required for public anon key safety)
-- ---------------------------------------------------------------------------
alter table public.hives enable row level security;
alter table public.votes enable row level security;

-- Hives: public read; authenticated author owns writes.
drop policy if exists hives_select_public on public.hives;
create policy hives_select_public on public.hives
  for select to anon, authenticated using (true);

drop policy if exists hives_insert_own on public.hives;
create policy hives_insert_own on public.hives
  for insert to authenticated with check (author_id = (select auth.uid()));

drop policy if exists hives_update_own on public.hives;
create policy hives_update_own on public.hives
  for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));

drop policy if exists hives_delete_own on public.hives;
create policy hives_delete_own on public.hives
  for delete to authenticated using (author_id = (select auth.uid()));

-- Votes: public read (for transparency / debugging); own rows only for writes.
drop policy if exists votes_select_public on public.votes;
create policy votes_select_public on public.votes
  for select to anon, authenticated using (true);

drop policy if exists votes_insert_own on public.votes;
create policy votes_insert_own on public.votes
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists votes_update_own on public.votes;
create policy votes_update_own on public.votes
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists votes_delete_own on public.votes;
create policy votes_delete_own on public.votes
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Grants (idempotent; anon gets read-only, authenticated gets writes gated by RLS)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.hives, public.votes to anon, authenticated;
grant insert, update, delete on public.hives, public.votes to authenticated;
-- No grants to anon for writes; service_role bypasses RLS and must stay server-side only.
-- Trigger function is not directly callable by anon/authenticated (linter 0028/0029);
-- trigger invocation itself does not require EXECUTE grants on the DML caller.
revoke execute on function public.hiveswap_sync_vote_counts() from public, anon, authenticated;
