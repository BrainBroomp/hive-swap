-- HiveSwap Explore: silence Supabase database linter warnings
--
-- WHAT / WHY
--   * auth_rls_initplan (linter 0003): wrap auth.uid() as (select auth.uid()) in
--     the six write RLS policies so Postgres evaluates it once per statement
--     (initPlan) instead of per row. Semantics, roles and commands are unchanged;
--     select-public policies are untouched.
--   * function_search_path_mutable (linter 0011): pin search_path = public, pg_catalog
--     on both trigger functions. Body audit: all user-object references in
--     hiveswap_sync_vote_counts() are already schema-qualified (public.hives,
--     public.votes); coalesce/count/now are pg_catalog built-ins, so pinning cannot
--     break resolution.
--   * SECURITY DEFINER executable by anon/authenticated (linter 0028/0029):
--     REVOKE EXECUTE on public.hiveswap_sync_vote_counts() from PUBLIC, anon,
--     authenticated. Trigger invocation does not require EXECUTE grants for the
--     DML caller — Postgres checks EXECUTE when CREATE TRIGGER runs and executes
--     the trigger function with the function owner's privileges at row-modification
--     time, so RLS-protected votes writes keep working.
--
-- IGNORED BY DESIGN
--   * public.rls_auto_enable() is Supabase-managed (do not alter/drop).
--   * Unused-index INFOs (hives_author_idx, votes_user_idx, etc.) are intentionally
--     kept: they support author filters and own-vote lookups as data grows.
--   * Safe to re-run: policies are dropped/recreated idempotently.

-- 1. auth_rls_initplan: (select auth.uid()) in write policies only.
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

-- 2. function_search_path_mutable: pin search_path on both trigger functions.
alter function public.hiveswap_set_updated_at() set search_path = public, pg_catalog;
alter function public.hiveswap_sync_vote_counts() set search_path = public, pg_catalog;

-- 3. anon/authenticated SECURITY DEFINER executable: revoke direct RPC execution.
revoke execute on function public.hiveswap_sync_vote_counts() from public, anon, authenticated;
