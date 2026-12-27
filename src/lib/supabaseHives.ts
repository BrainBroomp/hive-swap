import { createClient } from '@supabase/supabase-js';

// Injected by vite.config.ts define; undefined in unit tests / dev without env.
declare const __HIVESWAP_SUPABASE_URL__: string;
declare const __HIVESWAP_SUPABASE_ANON_KEY__: string;
declare const __HIVESWAP_GOOGLE_CLIENT_ID__: string;
import { HIVE_SIZES, cellsForSize, type Cell } from './hive';
import {
  applyHiveFilter,
  computeHiveStats,
  type HiveApi,
  type HiveFilter,
  type HiveStats,
  type PublicHive,
  type PublishHiveInput,
  type Vote,
  type VoteResult,
} from './publicHives';

/** Typed error kinds so UI (F24) can distinguish network, HTTP and auth failures. */
export type SupabaseErrorKind = 'network' | 'http' | 'auth-required';

export class SupabaseApiError extends Error {
  constructor(
    readonly kind: SupabaseErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SupabaseApiError';
  }
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface AuthUserSession {
  user: { id: string; email?: string };
  accessToken: string;
}

export interface SupabaseAuthApi {
  getSession(): Promise<AuthUserSession | null>;
  /** Redirect flow via Supabase / GoTrue (works without a Google Client ID). */
  signInWithGoogle(redirectTo?: string): Promise<void>;
  /** Branded Google Identity Services chooser, with redirect fallback. */
  signInWithGoogleGis(redirectTo?: string, timeoutMs?: number): Promise<void>;
  signOut(): Promise<void>;
  onChange(cb: (session: AuthUserSession | null) => void): () => void;
}

/** A hive row as stored in public.hives (snake_case PostgREST wire format). */
export interface HiveRow {
  id: string;
  name: string;
  note?: string | null;
  size: number;
  cells: Cell[];
  target_cells?: Cell[] | null;
  color: string;
  author_id: string;
  author_name: string;
  likes: number;
  dislikes: number;
  created_at: string;
  updated_at?: string;
  net_likes?: number;
}

export interface SupabasePublicHive extends PublicHive {
  yourVote: Vote;
}

interface ErrorLike {
  message?: string;
  status?: number;
  code?: string;
}

interface QueryResponse<T> {
  data: T | null;
  error: ErrorLike | null;
}

/** Narrow structural view of the Supabase JS client used by this adapter. */
export interface SupabaseQuery<T = unknown> extends PromiseLike<QueryResponse<T>> {
  select(columns?: string): SupabaseQuery<T>;
  insert(values: unknown): SupabaseQuery<T>;
  upsert(values: unknown, options?: { onConflict?: string }): SupabaseQuery<T>;
  update(values: unknown): SupabaseQuery<T>;
  delete(): SupabaseQuery<T>;
  eq(column: string, value: unknown): SupabaseQuery<T>;
  in(column: string, values: unknown[]): SupabaseQuery<T>;
  gte(column: string, value: unknown): SupabaseQuery<T>;
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): SupabaseQuery<T>;
  limit(count: number): SupabaseQuery<T>;
  range(from: number, to: number): SupabaseQuery<T>;
  single(): PromiseLike<QueryResponse<T>>;
  maybeSingle(): PromiseLike<QueryResponse<T | null>>;
}

interface RawAuthSession {
  access_token: string;
  user: { id: string; email?: string };
}

export interface SupabaseLike {
  auth: {
    getSession(): Promise<QueryResponse<{ session: RawAuthSession | null } | null>>;
    signInWithOAuth(options: {
      provider: 'google';
      options: { redirectTo: string };
    }): Promise<QueryResponse<{ url: string | null }>>;
    signInWithIdToken(options: {
      provider: 'google';
      token: string;
    }): Promise<QueryResponse<{ session: RawAuthSession | null }>>;
    signOut(): Promise<{ error: ErrorLike | null }>;
    onAuthStateChange(
      callback: (event: string, session: RawAuthSession | null) => void,
    ): { data: { subscription: { unsubscribe(): void } } };
  };
  from(table: string): SupabaseQuery;
}

function toApiError(err: unknown, fallback: string): SupabaseApiError {
  if (err instanceof SupabaseApiError) return err;
  const e = (err ?? {}) as ErrorLike;
  const message = e.message || fallback;
  if (err instanceof TypeError || /failed to fetch|networkerror|load failed|network/i.test(message)) {
    return new SupabaseApiError('network', message);
  }
  return new SupabaseApiError('http', message, typeof e.status === 'number' ? e.status : undefined);
}

/** Canonical color rule shared with publicHives.ts matchesColor / server hiveColor. */
export function deriveHiveColor(stats: HiveStats, size: number): NonNullable<HiveFilter['color']> {
  const { redCount, blueCount } = stats;
  if (redCount === 0 && blueCount === 0) return 'colorless';
  if (Math.abs(redCount - blueCount) <= Math.max(2, Math.floor(size * 0.15))) return 'mixed';
  return redCount > blueCount ? 'red' : 'blue';
}

function mapSession(raw: RawAuthSession | null | undefined): AuthUserSession | null {
  if (!raw?.user?.id) return null;
  return { user: { id: raw.user.id, email: raw.user.email }, accessToken: raw.access_token };
}

// Google Identity Services (GIS) is loaded lazily on the first GIS sign-in attempt
// so the static single-file bundle pays zero bytes for it. CSP note for F29: when a
// CSP is added, allow script-src/frame-src/connect-src https://accounts.google.com
// (plus https://*.googleusercontent.com for One Tap iframes) for GIS to work.
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const GIS_PROMPT_TIMEOUT_MS = 8000;

interface GisCredentialResponse { credential: string }
interface GisAccountsId {
  initialize(config: { client_id: string; callback: (response: GisCredentialResponse) => void }): void;
  prompt(options?: { context?: 'signin' | 'signup' | 'use'; itp_support?: boolean }): void;
  disableAutoSelect(): void;
}
interface GisWindow { google?: { accounts?: { id?: GisAccountsId } } }

let gisLoad: Promise<void> | null = null;
let gisReady: { clientId: string; id: GisAccountsId } | null = null;
let gisCredentialHandler: ((token: string) => void) | null = null;

function gisGlobal(): GisAccountsId | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as GisWindow).google?.accounts?.id;
}

function loadGisScript(): Promise<void> {
  const existing = gisGlobal();
  if (existing && typeof existing.initialize === 'function') return Promise.resolve();
  if (typeof document === 'undefined') return Promise.reject(new Error('GIS requires a DOM'));
  if (gisLoad) return gisLoad;
  gisLoad = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoad = null;
      reject(new Error('Failed to load Google Identity Services'));
    };
    document.head.appendChild(script);
  });
  return gisLoad;
}

async function initializeGis(clientId: string): Promise<GisAccountsId> {
  await loadGisScript();
  const id = gisGlobal();
  if (!id || typeof id.initialize !== 'function' || typeof id.prompt !== 'function') {
    throw new Error('Google Identity Services unavailable');
  }
  if (!gisReady || gisReady.clientId !== clientId || gisReady.id !== id) {
    id.initialize({
      client_id: clientId,
      callback: (response) => {
        const handler = gisCredentialHandler;
        gisCredentialHandler = null;
        if (response?.credential) handler?.(response.credential);
      },
    });
    gisReady = { clientId, id };
  }
  return id;
}

/** Build-time define + runtime window override for the non-secret Google Web Client ID. */
export function getGoogleClientId(): string {
  const w = typeof window !== 'undefined'
    ? (window as unknown as Record<string, unknown>)
    : undefined;
  return (w?.['__HIVESWAP_GOOGLE_CLIENT_ID__'] as string | undefined)
    ?? (typeof __HIVESWAP_GOOGLE_CLIENT_ID__ !== 'undefined' ? __HIVESWAP_GOOGLE_CLIENT_ID__ : '')
    ?? import.meta.env?.VITE_HIVESWAP_GOOGLE_CLIENT_ID
    ?? '';
}

export class SupabaseAuth implements SupabaseAuthApi {
  constructor(private auth: SupabaseLike['auth']) {}

  async getSession(): Promise<AuthUserSession | null> {
    const { data, error } = await this.auth.getSession();
    if (error) throw toApiError(error, 'Could not read session');
    return mapSession(data?.session);
  }

  async signInWithGoogle(redirectTo?: string): Promise<void> {
    const to = redirectTo ?? (typeof window !== 'undefined' ? window.location.href : undefined) ?? '';
    const { error } = await this.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: to },
    });
    if (error) throw toApiError(error, 'Google sign-in failed');
  }

  /**
   * Branded Google account chooser via GIS One Tap, exchanged for a Supabase session
   * with signInWithIdToken. Falls back to the redirect flow when no Client ID is
   * configured or the GIS script cannot load. A skipped/blocked prompt rejects with
   * a typed SupabaseApiError so the caller can fall back to signInWithGoogle().
   */
  async signInWithGoogleGis(redirectTo?: string, timeoutMs = GIS_PROMPT_TIMEOUT_MS): Promise<void> {
    const clientId = getGoogleClientId();
    if (!clientId) return this.signInWithGoogle(redirectTo);
    let id: GisAccountsId;
    try {
      id = await initializeGis(clientId);
    } catch {
      return this.signInWithGoogle(redirectTo);
    }
    const token = await new Promise<string>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        gisCredentialHandler = null;
        reject(new SupabaseApiError('http', 'Google sign-in prompt was not displayed', 408));
      }, timeoutMs);
      gisCredentialHandler = (credential) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(credential);
      };
      try {
        id.prompt({ context: 'signin', itp_support: true });
      } catch (e) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        gisCredentialHandler = null;
        reject(new SupabaseApiError('http', (e as Error).message || 'Google sign-in prompt failed', 400));
      }
    });
    const { error } = await this.auth.signInWithIdToken({ provider: 'google', token });
    if (error) throw toApiError(error, 'Google sign-in failed');
  }

  async signOut(): Promise<void> {
    if (gisReady && typeof window !== 'undefined') {
      try { gisReady.id.disableAutoSelect(); } catch { /* ignore GIS teardown errors */ }
    }
    const { error } = await this.auth.signOut();
    if (error) throw toApiError(error, 'Sign out failed');
  }

  onChange(cb: (session: AuthUserSession | null) => void): () => void {
    const { data } = this.auth.onAuthStateChange((_event, session) => cb(mapSession(session)));
    return () => data.subscription.unsubscribe();
  }
}

export interface ListOptions {
  limit?: number;
  offset?: number;
}

/** Supabase (GoTrue + PostgREST) implementation of the HiveApi contract. */
export class SupabaseHiveApi implements HiveApi {
  readonly auth: SupabaseAuthApi;

  constructor(private client: SupabaseLike) {
    this.auth = new SupabaseAuth(client.auth);
  }

  private async requireUser(): Promise<AuthUserSession['user']> {
    const session = await this.auth.getSession();
    if (!session) {
      throw new SupabaseApiError('auth-required', 'Sign in with Google to publish or vote');
    }
    return session.user;
  }

  /** Own vote rows keyed by hive id, for merging yourVote into listed hives. */
  async getYourVotes(): Promise<Record<string, Vote>> {
    const session = await this.auth.getSession();
    if (!session) return {};
    const { data, error } = await this.client
      .from('votes')
      .select('hive_id, value')
      .eq('user_id', session.user.id);
    if (error) throw toApiError(error, 'Could not load your votes');
    const out: Record<string, Vote> = {};
    for (const row of (data ?? []) as { hive_id: string; value: number }[]) {
      if (row.value === 1 || row.value === -1) out[row.hive_id] = row.value;
    }
    return out;
  }

  async list(filter: HiveFilter, opts?: ListOptions): Promise<SupabasePublicHive[]> {
    let query = this.client.from('hives').select('*');
    if (filter.sizes?.length) query = query.in('size', filter.sizes);
    if (filter.color) query = query.eq('color', filter.color);
    if (filter.minLikes) query = query.gte('likes', filter.minLikes);
    if (filter.sort === 'top') {
      query = query
        .order('net_likes', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: true });
    } else {
      query = query.order('created_at', { ascending: false }).order('id', { ascending: true });
    }
    if (opts?.limit !== undefined) query = query.limit(opts.limit);
    if (opts?.offset !== undefined) {
      query = query.range(opts.offset, opts.offset + (opts.limit ?? 100) - 1);
    }
    const { data, error } = await query;
    if (error) throw toApiError(error, 'Could not load hives');
    const votes = await this.getYourVotes();
    const mapped = ((data ?? []) as HiveRow[]).map((row) => mapHiveRow(row, votes[row.id] ?? 0));
    // Defensive full filter: q, bee, giftedOnly, mutation and canonical sort.
    return applyHiveFilter(mapped, filter) as SupabasePublicHive[];
  }

  async publish(input: PublishHiveInput): Promise<SupabasePublicHive> {
    const user = await this.requireUser();
    const name = input.name.trim();
    if (!name || name.length > 80) throw new SupabaseApiError('http', 'Hive name must be 1-80 characters', 400);
    if (!(HIVE_SIZES as readonly number[]).includes(input.size)) {
      throw new SupabaseApiError('http', 'Invalid hive size', 400);
    }
    if (input.note && input.note.length > 280) {
      throw new SupabaseApiError('http', 'Note must be at most 280 characters', 400);
    }
    const cells = cellsForSize(input.cells, input.size);
    const targetCells = input.targetCells ? cellsForSize(input.targetCells, input.size) : null;
    const stats = computeHiveStats(cells);
    const authorName = (input.author?.trim() || user.email?.split('@')[0] || 'Anonymous').slice(0, 60);
    const row = {
      name,
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      size: input.size,
      cells,
      target_cells: targetCells,
      color: deriveHiveColor(stats, input.size),
      author_id: user.id,
      author_name: authorName,
    };
    const { data, error } = await this.client.from('hives').insert(row).select('*').single();
    if (error) throw toApiError(error, 'Could not publish hive');
    if (!data) throw new SupabaseApiError('http', 'Empty publish response', 500);
    return mapHiveRow(data as HiveRow, 0);
  }

  async vote(id: string, vote: Vote): Promise<VoteResult> {
    const user = await this.requireUser();
    if (vote !== 1 && vote !== -1 && vote !== 0) {
      throw new SupabaseApiError('http', 'Invalid vote', 400);
    }
    let result: QueryResponse<unknown>;
    if (vote === 0) {
      result = await this.client
        .from('votes')
        .delete()
        .eq('hive_id', id)
        .eq('user_id', user.id);
    } else {
      result = await this.client.from('votes').upsert(
        { hive_id: id, user_id: user.id, value: vote },
        { onConflict: 'hive_id,user_id' },
      );
    }
    if (result.error) throw toApiError(result.error, 'Could not save your vote');
    const { data, error } = await this.client
      .from('hives')
      .select('id, likes, dislikes')
      .eq('id', id)
      .maybeSingle();
    if (error) throw toApiError(error, 'Could not load vote counts');
    if (!data) throw new SupabaseApiError('http', 'Hive not found', 404);
    const row = data as { likes: number; dislikes: number };
    return { likes: row.likes, dislikes: row.dislikes, yourVote: vote };
  }
}

function mapHiveRow(row: HiveRow, yourVote: Vote): SupabasePublicHive {
  const cells = cellsForSize(row.cells ?? [], row.size);
  return {
    id: row.id,
    name: row.name,
    ...(row.note ? { note: row.note } : {}),
    author: row.author_name,
    size: row.size,
    cells,
    targetCells: row.target_cells ? cellsForSize(row.target_cells, row.size) : null,
    createdAt: row.created_at,
    likes: row.likes,
    dislikes: row.dislikes,
    source: 'remote',
    stats: computeHiveStats(cells),
    yourVote,
  };
}

/** Build-time (Vite define) + runtime window override config; empty when absent. */
export function getSupabaseConfig(): SupabaseConfig | null {
  const w = typeof window !== 'undefined'
    ? (window as unknown as Record<string, unknown>)
    : undefined;
  const url = (w?.['__HIVESWAP_SUPABASE_URL__'] as string | undefined)
    ?? (typeof __HIVESWAP_SUPABASE_URL__ !== 'undefined' ? __HIVESWAP_SUPABASE_URL__ : '')
    ?? import.meta.env?.VITE_HIVESWAP_SUPABASE_URL
    ?? '';
  const anonKey = (w?.['__HIVESWAP_SUPABASE_ANON_KEY__'] as string | undefined)
    ?? (typeof __HIVESWAP_SUPABASE_ANON_KEY__ !== 'undefined' ? __HIVESWAP_SUPABASE_ANON_KEY__ : '')
    ?? import.meta.env?.VITE_HIVESWAP_SUPABASE_ANON_KEY
    ?? '';
  return url && anonKey ? { url, anonKey } : null;
}

export function createSupabaseHiveApi(
  config: SupabaseConfig,
  client?: SupabaseLike,
): SupabaseHiveApi {
  const resolved = client ?? (createClient(config.url, config.anonKey, {
    auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
  }) as unknown as SupabaseLike);
  return new SupabaseHiveApi(resolved);
}

let supabaseSingleton: SupabaseHiveApi | null = null;

/** Returns the configured Supabase adapter, or null when config values are absent. */
export function getSupabaseHiveApi(): SupabaseHiveApi | null {
  const config = getSupabaseConfig();
  if (!config) return null;
  return (supabaseSingleton ??= createSupabaseHiveApi(config));
}

/** Auth controls for the minimal UI; null in local / HTTP mode. */
export function getSupabaseAuth(): SupabaseAuthApi | null {
  return getSupabaseHiveApi()?.auth ?? null;
}
