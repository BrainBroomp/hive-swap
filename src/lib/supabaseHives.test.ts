import { afterEach, describe, expect, test } from 'bun:test';
import { cellsForSize, type Cell } from './hive';
import { getHiveApi, getLocalHiveApi, type HiveFilter } from './publicHives';
import {
  SupabaseApiError,
  SupabaseAuth,
  SupabaseHiveApi,
  createSupabaseHiveApi,
  deriveHiveColor,
  getSupabaseAuth,
  getSupabaseConfig,
  getSupabaseHiveApi,
  type HiveRow,
  type SupabaseConfig,
  type SupabaseLike,
  type SupabaseQuery,
} from './supabaseHives';

const CONFIG: SupabaseConfig = { url: 'https://demo.supabase.co', anonKey: 'anon-key' };
const USER_ID = '11111111-1111-4111-8111-111111111111';
const HIVE_ID = '22222222-2222-4222-8222-222222222222';
const SESSION = { access_token: 'tok-123', user: { id: USER_ID, email: 'bee@example.com' } };
const bee = (name: string, gifted = false, mutation: string | null = null): Cell => ({ bee: name, gifted, mutation });

type Op = [string, unknown[]];
interface Call { table: string; ops: Op[] }
type Resolver = (call: Call) => { data: unknown; error: { message: string; status?: number } | null } | Promise<{ data: unknown; error: { message: string; status?: number } | null }>;

function fakeAuth(initial: { access_token: string; user: { id: string; email?: string } } | null = SESSION) {
  const state = {
    session: initial,
    oauthCalls: [] as unknown[],
    signOutCalls: 0,
    listener: null as ((event: string, s: { access_token: string; user: { id: string; email?: string } } | null) => void) | null,
    unsubscribed: false,
    getSessionError: null as { message: string; status?: number } | null,
    oauthError: null as { message: string; status?: number } | null,
    signOutError: null as { message: string; status?: number } | null,
  };
  const auth: SupabaseLike['auth'] = {
    getSession: () => Promise.resolve({ data: { session: state.session }, error: state.getSessionError }),
    signInWithOAuth: (opts) => {
      state.oauthCalls.push(opts);
      return Promise.resolve({ data: { url: 'https://accounts.google.com/' }, error: state.oauthError });
    },
    signOut: () => {
      state.signOutCalls++;
      state.session = null;
      state.listener?.('SIGNED_OUT', null);
      return Promise.resolve({ error: state.signOutError });
    },
    onAuthStateChange: (cb) => {
      state.listener = cb;
      return { data: { subscription: { unsubscribe: () => { state.unsubscribed = true; } } } };
    },
  };
  return { state, auth };
}

function fakeClient(resolver: Resolver, auth = fakeAuth()) {
  const calls: Call[] = [];
  class Q implements SupabaseQuery {
    constructor(private call: Call) {}
    private step(op: string, ...args: unknown[]): Q {
      this.call.ops.push([op, args]);
      return this;
    }
    select(...args: unknown[]) { return this.step('select', ...args); }
    insert(...args: unknown[]) { return this.step('insert', ...args); }
    upsert(...args: unknown[]) { return this.step('upsert', ...args); }
    update(...args: unknown[]) { return this.step('update', ...args); }
    delete() { return this.step('delete'); }
    eq(...args: unknown[]) { return this.step('eq', ...args); }
    in(...args: unknown[]) { return this.step('in', ...args); }
    gte(...args: unknown[]) { return this.step('gte', ...args); }
    order(...args: unknown[]) { return this.step('order', ...args); }
    limit(...args: unknown[]) { return this.step('limit', ...args); }
    range(...args: unknown[]) { return this.step('range', ...args); }
    single() { this.call.ops.push(['single', []]); return Promise.resolve(resolver(this.call)); }
    maybeSingle() { this.call.ops.push(['maybeSingle', []]); return Promise.resolve(resolver(this.call)); }
    then<T1 = unknown, T2 = never>(
      onfulfilled?: ((value: { data: unknown; error: { message: string; status?: number } | null }) => T1 | PromiseLike<T1>) | null,
      onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
    ) {
      return Promise.resolve(resolver(this.call)).then(onfulfilled, onrejected);
    }
  }
  const client: SupabaseLike = {
    auth: auth.auth,
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      return new Q(call);
    },
  };
  return { client, calls, auth: auth.state };
}

function row(over: Partial<HiveRow> = {}): HiveRow {
  const cells = [bee('Rad', true, 'Attack'), bee('Rad'), bee('Rad'), bee('Rad'), bee('Rad'), bee('Basic'), null];
  return {
    id: HIVE_ID,
    name: 'Red build',
    note: 'note',
    size: 25,
    cells,
    target_cells: null,
    color: 'red',
    author_id: USER_ID,
    author_name: 'BeeKeeper',
    likes: 4,
    dislikes: 1,
    created_at: '2026-12-01T00:00:00.000Z',
    ...over,
  };
}

const F: HiveFilter = { sort: 'top' };

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe('config and adapter selection', () => {
  test('absent config -> null / local fallback; partial config -> local fallback', () => {
    expect(getSupabaseConfig()).toBeNull();
    expect(getSupabaseHiveApi()).toBeNull();
    expect(getSupabaseAuth()).toBeNull();
    expect(getHiveApi()).toBe(getLocalHiveApi());
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: { __HIVESWAP_SUPABASE_URL__: CONFIG.url } });
    expect(getSupabaseConfig()).toBeNull();
    expect(getHiveApi()).toBe(getLocalHiveApi());
  });

  test('both config values present -> Supabase adapter; HTTP fallback unchanged', () => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: { __HIVESWAP_SUPABASE_URL__: CONFIG.url, __HIVESWAP_SUPABASE_ANON_KEY__: CONFIG.anonKey },
    });
    expect(getSupabaseConfig()).toEqual(CONFIG);
    expect(getHiveApi()).toBeInstanceOf(SupabaseHiveApi);
    expect(getSupabaseAuth()).toBeInstanceOf(SupabaseAuth);
    expect(getSupabaseHiveApi()).toBe(getHiveApi() as SupabaseHiveApi);
  });

  test('createSupabaseHiveApi builds a real client without network', () => {
    const api = createSupabaseHiveApi(CONFIG);
    expect(api).toBeInstanceOf(SupabaseHiveApi);
    expect(api.auth).toBeInstanceOf(SupabaseAuth);
  });
});

describe('list mapping', () => {
  test('maps rows, merges yourVote, pushes filters/sort/limit/offset and re-filters', async () => {
    const r1 = row({ id: HIVE_ID });
    const r2 = row({
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Blue build',
      note: null,
      color: 'blue',
      likes: 1,
      dislikes: 0,
      created_at: '2026-12-03T00:00:00.000Z',
      cells: [bee('Cool'), bee('Cool'), bee('Cool'), bee('Cool'), bee('Cool'), bee('Basic'), null],
      target_cells: [bee('Cool'), bee('Cool'), bee('Cool'), bee('Cool'), bee('Cool'), bee('Basic'), null],
    });
    const { client, calls } = fakeClient((call) => {
      if (call.table === 'votes') return { data: [{ hive_id: HIVE_ID, value: -1 }, { hive_id: r2.id, value: 1 }], error: null };
      return { data: [r1, r2], error: null };
    });
    const api = new SupabaseHiveApi(client);
    const res = await api.list(
      { sort: 'top', sizes: [25], color: 'red', minLikes: 2, q: 'red', bee: 'Rad', giftedOnly: true, mutation: 'Attack' },
      { limit: 10, offset: 5 },
    );
    expect(res.length).toBe(1);
    expect(res[0].id).toBe(HIVE_ID);
    expect(res[0].yourVote).toBe(-1);
    expect(res[0].source).toBe('remote');
    expect(res[0].author).toBe('BeeKeeper');
    expect(res[0].stats.giftedCount).toBe(1);
    expect(res[0].stats.mutationGroups).toEqual(['Attack']);
    expect(res[0].cells.length).toBe(25);
    expect(res[0].targetCells).toBeNull();
    const hiveCall = calls.find((c) => c.table === 'hives')!;
    expect(hiveCall.ops).toContainEqual(['in', ['size', [25]]]);
    expect(hiveCall.ops).toContainEqual(['eq', ['color', 'red']]);
    expect(hiveCall.ops).toContainEqual(['gte', ['likes', 2]]);
    expect(hiveCall.ops).toContainEqual(['order', ['net_likes', { ascending: false }]]);
    expect(hiveCall.ops).toContainEqual(['limit', [10]]);
    expect(hiveCall.ops).toContainEqual(['range', [5, 14]]);
  });

  test('sort=new orders by created_at; targetCells mapped; anonymous has no votes', async () => {
    const r = row({ target_cells: row().cells });
    const { client, calls } = fakeClient(() => ({ data: [r], error: null }), fakeAuth(null));
    const api = new SupabaseHiveApi(client);
    const res = await api.list({ sort: 'new' });
    expect(res[0].yourVote).toBe(0);
    expect(res[0].targetCells?.length).toBe(25);
    expect(calls[0].ops).toContainEqual(['order', ['created_at', { ascending: false }]]);
    expect(calls.filter((c) => c.table === 'votes').length).toBe(0);
  });

  test('surfaces HTTP and network errors from list and votes', async () => {
    const { client } = fakeClient(() => ({ data: null, error: { message: 'permission denied', status: 403 } }));
    await expect(new SupabaseHiveApi(client).list(F)).rejects.toMatchObject({ kind: 'http', status: 403 });
    const { client: c2 } = fakeClient(() => ({ data: null, error: { message: 'Failed to fetch' } }));
    await expect(new SupabaseHiveApi(c2).list(F)).rejects.toMatchObject({ kind: 'network' });
    const { client: c3 } = fakeClient(() => ({ data: null, error: { message: 'RLS violation' } }), fakeAuth(SESSION));
    await expect(new SupabaseHiveApi(c3).getYourVotes()).rejects.toBeInstanceOf(SupabaseApiError);
  });
});

describe('publish payload', () => {
  test('slices cells to size, derives color, sets author_id and author_name', async () => {
    const cells: Cell[] = [bee('Rad', true, 'Attack'), bee('Cool'), bee('Rad'), bee('Rad'), bee('Rad'), bee('Rad'), bee('Rad'), bee('Rad')];
    const created = row({ name: 'My hive', note: 'hello', author_name: 'Custom', cells: cellsForSize(cells, 25) });
    const { client, calls } = fakeClient(() => ({ data: created, error: null }));
    const api = new SupabaseHiveApi(client);
    const res = await api.publish({ name: '  My hive  ', note: '  hello  ', author: '  Custom  ', size: 25, cells, targetCells: cells });
    expect(res.name).toBe('My hive');
    expect(res.note).toBe('hello');
    expect(res.author).toBe('Custom');
    expect(res.yourVote).toBe(0);
    const call = calls.find((c) => c.table === 'hives')!;
    const payload = call.ops.find(([op]) => op === 'insert')![1][0] as Record<string, unknown>;
    expect(payload.name).toBe('My hive');
    expect(payload.note).toBe('hello');
    expect(payload.size).toBe(25);
    expect(payload.cells).toEqual(cellsForSize(cells, 25));
    expect(payload.target_cells).toEqual(cellsForSize(cells, 25));
    expect(payload.color).toBe('red');
    expect(payload.author_id).toBe(USER_ID);
    expect(payload.author_name).toBe('Custom');
    expect(call.ops).toContainEqual(['single', []]);
  });

  test('falls back to email local part / Anonymous and validates input', async () => {
    const { client, calls } = fakeClient(() => ({ data: row(), error: null }), fakeAuth({ access_token: 't', user: { id: USER_ID } }));
    const api = new SupabaseHiveApi(client);
    await api.publish({ name: 'A', size: 25, cells: [] });
    const payload = calls[0].ops.find(([op]) => op === 'insert')![1][0] as Record<string, unknown>;
    expect(payload.author_name).toBe('Anonymous');
    await expect(api.publish({ name: '  ', size: 25, cells: [] })).rejects.toMatchObject({ kind: 'http', status: 400 });
    await expect(api.publish({ name: 'x'.repeat(81), size: 25, cells: [] })).rejects.toMatchObject({ kind: 'http', status: 400 });
    await expect(api.publish({ name: 'A', size: 13, cells: [] })).rejects.toMatchObject({ kind: 'http', status: 400 });
    await expect(api.publish({ name: 'A', size: 25, cells: [], note: 'x'.repeat(281) })).rejects.toMatchObject({ kind: 'http', status: 400 });
    const { client: c2 } = fakeClient(() => ({ data: null, error: { message: 'insert failed', status: 500 } }));
    await expect(new SupabaseHiveApi(c2).publish({ name: 'A', size: 25, cells: [] })).rejects.toMatchObject({ kind: 'http', status: 500 });
    const { client: c3 } = fakeClient(() => ({ data: null, error: null }));
    await expect(new SupabaseHiveApi(c3).publish({ name: 'A', size: 25, cells: [] })).rejects.toMatchObject({ kind: 'http', status: 500 });
  });
});

describe('vote payload', () => {
  test('upserts ±1 and deletes on retract (QR-38), returns fresh counts', async () => {
    const { client, calls } = fakeClient((call) =>
      call.table === 'hives'
        ? { data: { id: HIVE_ID, likes: 7, dislikes: 2 }, error: null }
        : { data: null, error: null });
    const api = new SupabaseHiveApi(client);
    expect(await api.vote(HIVE_ID, 1)).toEqual({ likes: 7, dislikes: 2, yourVote: 1 });
    expect(calls[0].table).toBe('votes');
    expect(calls[0].ops).toContainEqual(['upsert', [{ hive_id: HIVE_ID, user_id: USER_ID, value: 1 }, { onConflict: 'hive_id,user_id' }]]);
    expect(await api.vote(HIVE_ID, -1)).toEqual({ likes: 7, dislikes: 2, yourVote: -1 });
    expect(calls[2].ops[0]).toEqual(['upsert', [{ hive_id: HIVE_ID, user_id: USER_ID, value: -1 }, { onConflict: 'hive_id,user_id' }]]);
    expect(await api.vote(HIVE_ID, 0)).toEqual({ likes: 7, dislikes: 2, yourVote: 0 });
    expect(calls[4].ops).toEqual([['delete', []], ['eq', ['hive_id', HIVE_ID]], ['eq', ['user_id', USER_ID]]]);
  });

  test('vote errors: invalid value, write error, missing hive, count error', async () => {
    const { client } = fakeClient(() => ({ data: null, error: null }));
    const api = new SupabaseHiveApi(client);
    await expect(api.vote(HIVE_ID, 2 as 1)).rejects.toMatchObject({ kind: 'http', status: 400 });
    const { client: c2 } = fakeClient((call) => call.table === 'votes'
      ? { data: null, error: { message: 'denied', status: 401 } }
      : { data: { likes: 0, dislikes: 0 }, error: null });
    await expect(new SupabaseHiveApi(c2).vote(HIVE_ID, 1)).rejects.toMatchObject({ kind: 'http', status: 401 });
    const { client: c3 } = fakeClient(() => ({ data: null, error: null }));
    await expect(new SupabaseHiveApi(c3).vote(HIVE_ID, 1)).rejects.toMatchObject({ kind: 'http', status: 404 });
    const { client: c4 } = fakeClient((call) => call.table === 'hives'
      ? { data: null, error: { message: 'timeout', status: 504 } }
      : { data: null, error: null });
    await expect(new SupabaseHiveApi(c4).vote(HIVE_ID, 1)).rejects.toMatchObject({ kind: 'http', status: 504 });
  });

  test('unauthenticated publish and vote -> typed auth-required error', async () => {
    const { client } = fakeClient(() => ({ data: null, error: null }), fakeAuth(null));
    const api = new SupabaseHiveApi(client);
    await expect(api.publish({ name: 'A', size: 25, cells: [] })).rejects.toMatchObject({ kind: 'auth-required' });
    await expect(api.vote(HIVE_ID, 1)).rejects.toMatchObject({ kind: 'auth-required' });
  });
});

describe('auth methods and helpers', () => {
  test('getSession, signInWithGoogle, signOut and onChange', async () => {
    const { client, auth } = fakeClient(() => ({ data: null, error: null }));
    const api = new SupabaseHiveApi(client);
    expect(await api.auth.getSession()).toEqual({ user: SESSION.user, accessToken: 'tok-123' });
    await api.auth.signInWithGoogle('https://brainbroomp.github.io/hive-swap/');
    expect(auth.oauthCalls).toEqual([{ provider: 'google', options: { redirectTo: 'https://brainbroomp.github.io/hive-swap/' } }]);
    const seen: (string | null)[] = [];
    const off = api.auth.onChange((s) => seen.push(s?.user.email ?? null));
    auth.listener?.('SIGNED_IN', SESSION);
    await api.auth.signOut();
    expect(seen).toEqual(['bee@example.com', null]);
    expect(await api.auth.getSession()).toBeNull();
    off();
    expect(auth.unsubscribed).toBe(true);
  });

  test('auth errors are typed', async () => {
    const f = fakeAuth();
    f.state.getSessionError = { message: 'Failed to fetch' };
    await expect(new SupabaseAuth(f.auth).getSession()).rejects.toMatchObject({ kind: 'network' });
    f.state.getSessionError = null;
    f.state.oauthError = { message: 'provider disabled', status: 400 };
    await expect(new SupabaseAuth(f.auth).signInWithGoogle()).rejects.toMatchObject({ kind: 'http', status: 400 });
    f.state.oauthError = null;
    f.state.signOutError = { message: 'Failed to fetch' };
    await expect(new SupabaseAuth(f.auth).signOut()).rejects.toMatchObject({ kind: 'network' });
  });

  test('deriveHiveColor follows canonical tolerance', () => {
    const stats = (redCount: number, blueCount: number) => ({
      giftedCount: 0, mutationGroups: [], beeCounts: {}, redCount, blueCount, colorlessCount: 0,
    });
    expect(deriveHiveColor(stats(0, 0), 50)).toBe('colorless');
    expect(deriveHiveColor(stats(10, 3), 50)).toBe('mixed');
    expect(deriveHiveColor(stats(11, 3), 50)).toBe('red');
    expect(deriveHiveColor(stats(3, 11), 50)).toBe('blue');
  });
});
