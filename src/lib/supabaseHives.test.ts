import { describe, expect } from 'bun:test';
import { serialTest, snapshotGlobals } from './test-utils';
import { cellsForSize, type Cell } from './hive';
import { getHiveApi, getLocalHiveApi, type HiveFilter } from './publicHives';
import {
  SupabaseApiError,
  SupabaseAuth,
  SupabaseHiveApi,
  createSupabaseHiveApi,
  deriveHiveColor,
  getSupabaseAuth,
  getGoogleClientId,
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
    idTokenCalls: [] as unknown[],
    signOutCalls: 0,
    listener: null as ((event: string, s: { access_token: string; user: { id: string; email?: string } } | null) => void) | null,
    unsubscribed: false,
    getSessionError: null as { message: string; status?: number } | null,
    oauthError: null as { message: string; status?: number } | null,
    idTokenError: null as { message: string; status?: number } | null,
    signOutError: null as { message: string; status?: number } | null,
  };
  const auth: SupabaseLike['auth'] = {
    getSession: () => Promise.resolve({ data: { session: state.session }, error: state.getSessionError }),
    signInWithOAuth: (opts) => {
      state.oauthCalls.push(opts);
      return Promise.resolve({ data: { url: 'https://accounts.google.com/' }, error: state.oauthError });
    },
    signInWithIdToken: (opts) => {
      state.idTokenCalls.push(opts);
      return Promise.resolve({ data: { session: state.session }, error: state.idTokenError });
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

interface GisMock {
  initializeCalls: unknown[];
  promptCalls: unknown[];
  disableAutoSelectCalls: number;
  callback: ((r: { credential: string }) => void) | null;
  id: {
    initialize: (cfg: { client_id: string; callback: (r: { credential: string }) => void }) => void;
    prompt: (opts?: unknown) => void;
    disableAutoSelect: () => void;
  };
}

/** Installs a minimal GIS DOM + global; script is injected lazily on first use. */
function installGis(clientId: string, opts: { credential?: string; silent?: boolean; scriptError?: boolean; preloaded?: boolean } = {}): GisMock {
  const mock: GisMock = {
    initializeCalls: [],
    promptCalls: [],
    disableAutoSelectCalls: 0,
    callback: null,
    id: {
      initialize: (cfg) => { mock.initializeCalls.push(cfg); mock.callback = cfg.callback; },
      prompt: (o) => {
        mock.promptCalls.push(o);
        if (opts.credential) mock.callback?.({ credential: opts.credential });
      },
      disableAutoSelect: () => { mock.disableAutoSelectCalls++; },
    },
  };
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      __HIVESWAP_GOOGLE_CLIENT_ID__: clientId,
      location: { href: 'https://brainbroomp.github.io/hive-swap/' },
      ...(opts.preloaded ? { google: { accounts: { id: mock.id } } } : {}),
    },
  });
  const script = { src: '', async: false, defer: false, onload: null as (() => void) | null, onerror: null as (() => void) | null };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: {
      createElement: () => script,
      head: {
        appendChild: () => {
          if (opts.scriptError) script.onerror?.();
          else {
            (window as unknown as Record<string, unknown>).google = { accounts: { id: mock.id } };
            script.onload?.();
          }
        },
      },
    },
  });
  return mock;
}

const restoreGlobals = snapshotGlobals(['window', 'document']);
const test = (
  name: string,
  fn: () => void | Promise<void>,
): void => serialTest(name, async () => {
  try {
    await fn();
  } finally {
    restoreGlobals();
  }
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

describe('Google Identity Services (branded chooser)', () => {
  const CLIENT_ID = '123456789-abc.apps.googleusercontent.com';
  // supabaseHives.ts caches gisLoad/gisReady at module scope; import a fresh
  // instance per GIS test so randomized order cannot leak script-load state.
  let seq = 0;
  const freshAuth = async () =>
    (await import(`./supabaseHives?gis-test=${++seq}`)).SupabaseAuth;

  test('getGoogleClientId reads runtime override and defaults to empty', () => {
    expect(getGoogleClientId()).toBe('');
    installGis(CLIENT_ID);
    expect(getGoogleClientId()).toBe(CLIENT_ID);
  });

  test('lazy-loads GIS, initializes once, exchanges ID token via signInWithIdToken', async () => {
    const gis = installGis(CLIENT_ID, { credential: 'id-token-xyz' });
    const f = fakeAuth();
    const api = new (await freshAuth())(f.auth);
    await api.signInWithGoogleGis();
    expect(gis.initializeCalls.length).toBe(1);
    expect(gis.initializeCalls[0]).toMatchObject({ client_id: CLIENT_ID });
    expect(gis.promptCalls).toEqual([{ context: 'signin', itp_support: true }]);
    expect(f.state.idTokenCalls).toEqual([{ provider: 'google', token: 'id-token-xyz' }]);
    expect(f.state.oauthCalls).toEqual([]);
    // Second call reuses the single initialize() registration.
    await api.signInWithGoogleGis();
    expect(gis.initializeCalls.length).toBe(1);
    // Sign out disables GIS One Tap auto-select.
    await api.signOut();
    expect(gis.disableAutoSelectCalls).toBe(1);
  });

  test('no client id -> redirect OAuth fallback', async () => {
    installGis('', { preloaded: true });
    const f = fakeAuth();
    await new (await freshAuth())(f.auth).signInWithGoogleGis('https://brainbroomp.github.io/hive-swap/');
    expect(f.state.oauthCalls).toEqual([{ provider: 'google', options: { redirectTo: 'https://brainbroomp.github.io/hive-swap/' } }]);
    expect(f.state.idTokenCalls).toEqual([]);
  });

  test('GIS script load failure -> redirect OAuth fallback', async () => {
    installGis(CLIENT_ID, { credential: 'unused', scriptError: true });
    const f = fakeAuth();
    await new (await freshAuth())(f.auth).signInWithGoogleGis();
    expect(f.state.oauthCalls.length).toBe(1);
    expect(f.state.idTokenCalls).toEqual([]);
  });

  test('script loads without window.google -> redirect OAuth fallback', async () => {
    installGis(CLIENT_ID, { preloaded: true });
    delete (window as unknown as Record<string, unknown>).google;
    // Order-independent: GIS script onload resolves without re-installing
    // window.google (which would happen via installGis's appendChild).
    (document.head as unknown as Record<string, unknown>).appendChild = (
      script: { onload?: (() => void) | null },
    ) => {
      script.onload?.();
    };
    const f = fakeAuth();
    await new (await freshAuth())(f.auth).signInWithGoogleGis();
    expect(f.state.oauthCalls.length).toBe(1);
    expect(f.state.idTokenCalls).toEqual([]);
  });

  test('prompt not displayed -> typed SupabaseApiError (caller may fall back)', async () => {
    installGis(CLIENT_ID, { silent: true, preloaded: true });
    const f = fakeAuth();
    await expect(new (await freshAuth())(f.auth).signInWithGoogleGis(undefined, 20))
      .rejects.toMatchObject({ kind: 'http', status: 408, message: 'Google sign-in prompt was not displayed' });
    expect(f.state.idTokenCalls).toEqual([]);
  });

  test('ID token exchange error is typed', async () => {
    installGis(CLIENT_ID, { credential: 'bad-token', preloaded: true });
    const f = fakeAuth();
    f.state.idTokenError = { message: 'Invalid ID token', status: 400 };
    await expect(new (await freshAuth())(f.auth).signInWithGoogleGis()).rejects.toMatchObject({ kind: 'http', status: 400 });
  });
});
