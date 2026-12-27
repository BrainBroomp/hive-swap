import { afterEach, describe, expect, test } from 'bun:test';
import {
  HttpHiveApi,
  LocalHiveApi,
  PUBLIC_HIVES_KEY,
  VOTER_TOKEN_KEY,
  applyHiveFilter,
  computeHiveStats,
  getHiveApi,
  getLocalHiveApi,
  getVoterToken,
  newVoterToken,
  seedPublicHives,
  type HiveFilter,
  type KVStorage,
  type PublicHive,
} from './publicHives';
import type { Cell } from './hive';

function kv(): KVStorage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); },
  };
}

const F: HiveFilter = { sort: 'top' };
const bee = (name: string, gifted = false, mutation: string | null = null): Cell => ({ bee: name, gifted, mutation });

function hive(over: Partial<PublicHive> = {}): PublicHive {
  const cells = over.cells ?? [bee('Basic'), bee('Rad', true, 'Attack'), bee('Cool'), null];
  return {
    id: 'h1',
    name: 'Test hive',
    size: 25,
    cells,
    createdAt: '2026-12-01T00:00:00.000Z',
    likes: 5,
    dislikes: 1,
    source: 'local',
    stats: computeHiveStats(cells),
    ...over,
  };
}

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete (globalThis as { localStorage?: unknown }).localStorage;
  delete (globalThis as { window?: unknown }).window;
});

describe('computeHiveStats', () => {
  test('counts gifted, mutations, species and colors', () => {
    const s = computeHiveStats([
      bee('Basic'), bee('Rad', true, 'Attack'), bee('Cool', false, 'Energy'),
      bee('Rad', false, 'Attack'), bee('UnknownBee'), null,
    ]);
    expect(s.giftedCount).toBe(1);
    expect(s.mutationGroups).toEqual(['Attack', 'Energy']);
    expect(s.beeCounts).toEqual({ Basic: 1, Rad: 2, Cool: 1, UnknownBee: 1 });
    expect(s.redCount).toBe(2);
    expect(s.blueCount).toBe(1);
    expect(s.colorlessCount).toBe(2);
  });
});

describe('applyHiveFilter', () => {
  const a = hive({
    id: 'a', name: 'Red Attack build', author: 'Alice', note: 'fast', likes: 30, dislikes: 2,
    createdAt: '2026-12-01T00:00:00.000Z', size: 25,
    cells: [bee('Rad', true, 'Attack'), bee('Rad'), bee('Rad'), bee('Rad'), bee('Rad'), bee('Basic'), null],
  });
  const b = hive({
    id: 'b', name: 'Blue Cool hive', author: 'Bob', likes: 10, dislikes: 0,
    createdAt: '2026-12-03T00:00:00.000Z', size: 30,
    cells: [bee('Cool', true, 'Energy'), bee('Bumble'), bee('Cool'), bee('Cool'), bee('Cool'), bee('Cool'), bee('Basic')],
  });
  const c = hive({
    id: 'c', name: 'Mixed colorless', likes: 10, dislikes: 9,
    createdAt: '2026-12-02T00:00:00.000Z',
    cells: [bee('Rad'), bee('Cool'), bee('Rad'), bee('Cool')],
  });
  const d = hive({
    id: 'd', name: 'Colorless worker hive', likes: 0, dislikes: 0,
    createdAt: '2026-12-04T00:00:00.000Z',
    cells: [bee('Basic'), bee('Hasty'), bee('Music'), null],
  });
  const all = [a, b, c, d];

  test('sort top by net likes then date; sort new by date', () => {
    expect(applyHiveFilter(all, { sort: 'top' }).map((h) => h.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(applyHiveFilter(all, { sort: 'new' }).map((h) => h.id)).toEqual(['d', 'b', 'c', 'a']);
  });

  test('filters by sizes', () => {
    expect(applyHiveFilter(all, { ...F, sizes: [25] }).map((h) => h.id)).toEqual(['a', 'c', 'd']);
    expect(applyHiveFilter(all, { ...F, sizes: [] }).length).toBe(4);
  });

  test('filters by color', () => {
    expect(applyHiveFilter(all, { ...F, color: 'red' }).map((h) => h.id)).toEqual(['a']);
    expect(applyHiveFilter(all, { ...F, color: 'blue' }).map((h) => h.id)).toEqual(['b']);
    expect(applyHiveFilter(all, { ...F, color: 'colorless' }).map((h) => h.id)).toEqual(['d']);
    expect(applyHiveFilter(all, { ...F, color: 'mixed' }).map((h) => h.id)).toEqual(['c']);
  });

  test('filters by bee, giftedOnly, mutation, minLikes and q', () => {
    expect(applyHiveFilter(all, { ...F, bee: 'Rad' }).map((h) => h.id)).toEqual(['a', 'c']);
    expect(applyHiveFilter(all, { ...F, bee: 'Ninja' })).toEqual([]);
    expect(applyHiveFilter(all, { ...F, giftedOnly: true }).map((h) => h.id)).toEqual(['a', 'b']);
    expect(applyHiveFilter(all, { ...F, mutation: 'Attack' }).map((h) => h.id)).toEqual(['a']);
    expect(applyHiveFilter(all, { ...F, minLikes: 11 }).map((h) => h.id)).toEqual(['a']);
    expect(applyHiveFilter(all, { ...F, q: '  ALICE ' }).map((h) => h.id)).toEqual(['a']);
    expect(applyHiveFilter(all, { ...F, q: 'fast' }).map((h) => h.id)).toEqual(['a']);
    expect(applyHiveFilter(all, { ...F, q: 'bumble' }).map((h) => h.id)).toEqual(['b']);
    expect(applyHiveFilter(all, { ...F, q: 'zzz' })).toEqual([]);
  });

  test('canonical color boundary at tolerance and tolerance+1, nulls ignored', () => {
    const mk = (id: string, size: number, red: number, blue: number, filler: Cell = null) => {
      const cells: Cell[] = [
        ...Array(red).fill(bee('Rad')),
        ...Array(blue).fill(bee('Cool')),
      ];
      while (cells.length < size) cells.push(filler);
      return hive({ id, size, cells });
    };
    // size 50 -> tolerance = max(2, floor(50 * 0.15)) = 7
    const atTol = mk('at-tol', 50, 10, 3);
    const overRed = mk('over-red', 50, 11, 3);
    const overBlue = mk('over-blue', 50, 3, 11);
    const noColor = mk('no-color', 50, 0, 0, bee('Basic'));
    const boundary = [atTol, overRed, overBlue, noColor];
    expect(applyHiveFilter(boundary, { ...F, color: 'mixed' }).map((h) => h.id)).toEqual(['at-tol']);
    expect(applyHiveFilter(boundary, { ...F, color: 'red' }).map((h) => h.id)).toEqual(['over-red']);
    expect(applyHiveFilter(boundary, { ...F, color: 'blue' }).map((h) => h.id)).toEqual(['over-blue']);
    expect(applyHiveFilter(boundary, { ...F, color: 'colorless' }).map((h) => h.id)).toEqual(['no-color']);
    // size 25 -> tolerance 3; 2 red + 23 nulls is mixed, not red
    const sparse = mk('sparse', 25, 2, 0);
    expect(applyHiveFilter([sparse], { ...F, color: 'mixed' }).map((h) => h.id)).toEqual(['sparse']);
    expect(applyHiveFilter([sparse], { ...F, color: 'red' })).toEqual([]);
  });
});

describe('seedPublicHives', () => {
  test('12 valid deterministic seeds with correct sizes and stats', () => {
    const seeds = seedPublicHives();
    expect(seeds.length).toBe(12);
    expect(seedPublicHives().map((h) => h.id)).toEqual(seeds.map((h) => h.id));
    for (const h of seeds) {
      expect(h.cells.length).toBe(h.size);
      expect(h.source).toBe('seed');
      expect(h.stats).toEqual(computeHiveStats(h.cells));
      expect(h.likes).toBeGreaterThan(0);
      if (h.targetCells) expect(h.targetCells.length).toBe(h.size);
    }
    expect(seeds.filter((h) => h.targetCells).length).toBe(1);
    expect(seeds.some((h) => h.stats.mutationGroups.length > 0)).toBe(true);
    expect(seeds.some((h) => h.stats.giftedCount > 0)).toBe(true);
    expect(seeds[0].name).toBe('Demo suggested build');
    expect(seeds[1].name).toContain('suggested build');
    // Returned copies are isolated from the cache.
    seeds[0].cells[0] = null;
    expect(seedPublicHives()[0].cells[0]).not.toBeNull();
  });
});

describe('LocalHiveApi', () => {
  test('publish -> list roundtrip with stats and targetCells', async () => {
    const api = new LocalHiveApi(kv());
    const cells: Cell[] = [bee('Rad', true, 'Attack'), bee('Cool'), null];
    const published = await api.publish({
      name: '  My hive  ', note: ' note ', author: 'Me', size: 25, cells, targetCells: cells,
    });
    expect(published.id.startsWith('local-')).toBe(true);
    expect(published.name).toBe('My hive');
    expect(published.note).toBe('note');
    expect(published.author).toBe('Me');
    expect(published.source).toBe('local');
    expect(published.cells.length).toBe(25);
    expect(published.targetCells?.length).toBe(25);
    expect(published.stats.giftedCount).toBe(1);
    expect(published.likes).toBe(0);
    expect(published.dislikes).toBe(0);
    const listed = await api.list({ sort: 'new' });
    expect(listed[0].id).toBe(published.id);
    expect(listed[0].stats).toEqual(published.stats);
  });

  test('publish validates name and size', async () => {
    const api = new LocalHiveApi(kv());
    await expect(api.publish({ name: '  ', size: 50, cells: [] })).rejects.toThrow('name');
    await expect(api.publish({ name: 'Ok', size: 13, cells: [] })).rejects.toThrow('size');
  });

  test('vote is idempotent, switches and retracts on seeds and published hives', async () => {
    const storage = kv();
    const api = new LocalHiveApi(storage);
    const seeds = await api.list(F);
    const seed = seeds.find((h) => h.id === 'seed-hc301')!;
    expect(await api.vote(seed.id, 1)).toEqual({ likes: seed.likes + 1, dislikes: seed.dislikes, yourVote: 1 });
    expect(await api.vote(seed.id, 1)).toEqual({ likes: seed.likes + 1, dislikes: seed.dislikes, yourVote: 1 });
    expect(await api.vote(seed.id, -1)).toEqual({ likes: seed.likes, dislikes: seed.dislikes + 1, yourVote: -1 });
    expect(await api.vote(seed.id, 0)).toEqual({ likes: seed.likes, dislikes: seed.dislikes, yourVote: 0 });
    expect((await api.list(F)).find((h) => h.id === seed.id)!.likes).toBe(seed.likes);

    const pub = await api.publish({ name: 'Votable', size: 25, cells: [] });
    expect(await api.vote(pub.id, -1)).toEqual({ likes: 0, dislikes: 1, yourVote: -1 });
    expect((await api.list(F)).find((h) => h.id === pub.id)!.dislikes).toBe(1);
    expect(await api.vote(pub.id, 1)).toEqual({ likes: 1, dislikes: 0, yourVote: 1 });
    expect(JSON.parse(storage.getItem(PUBLIC_HIVES_KEY)!).votes[pub.id]).toBe(1);
  });

  test('vote rejects invalid vote and unknown id; corrupt storage recovers', async () => {
    const storage = kv();
    storage.setItem(PUBLIC_HIVES_KEY, '{bad json');
    const api = new LocalHiveApi(storage);
    expect((await api.list(F)).length).toBe(12);
    await expect(api.vote('seed-demo', 2 as 1)).rejects.toThrow('Invalid vote');
    await expect(api.vote('missing', 1)).rejects.toThrow('not found');
  });

  test('handles missing optional storage fields and write failures', async () => {
    const storage = kv();
    storage.setItem(PUBLIC_HIVES_KEY, JSON.stringify({ published: [{ id: 'p1', name: 'P', size: 25, cells: [bee('Basic')], createdAt: '2026-12-01T00:00:00Z' }] }));
    const api = new LocalHiveApi(storage);
    expect((await api.list(F)).length).toBe(13);
    expect(await api.vote('p1', 1)).toEqual({ likes: 1, dislikes: 0, yourVote: 1 });
    const broken: KVStorage = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    const api2 = new LocalHiveApi(broken);
    expect((await api2.publish({ name: 'No save', size: 25, cells: [] })).name).toBe('No save');
    expect((await api2.vote('seed-demo', 1)).yourVote).toBe(1);
  });
});

describe('voter token and api selection', () => {
  test('newVoterToken uses randomUUID with fallback', () => {
    expect(newVoterToken()).toMatch(/^[0-9a-f-]{36}$/);
    const orig = crypto.randomUUID.bind(crypto);
    (crypto as { randomUUID?: unknown }).randomUUID = undefined;
    try {
      expect(newVoterToken().startsWith('v-')).toBe(true);
    } finally {
      crypto.randomUUID = orig;
    }
  });

  test('getVoterToken persists and reuses token, falls back when storage throws', () => {
    const store = kv();
    (globalThis as { localStorage?: KVStorage }).localStorage = store;
    const first = getVoterToken();
    expect(store.getItem(VOTER_TOKEN_KEY)).toBe(first);
    expect(getVoterToken()).toBe(first);
    (globalThis as { localStorage?: KVStorage }).localStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    expect(getVoterToken().length).toBeGreaterThan(2);
  });

  test('getHiveApi defaults to local singleton and switches on window config', () => {
    expect(getHiveApi()).toBe(getLocalHiveApi());
    expect(getHiveApi()).toBe(getLocalHiveApi());
    (globalThis as { window?: unknown }).window = { __HIVESWAP_API_URL__: 'https://api.example' };
    expect(getHiveApi()).toBeInstanceOf(HttpHiveApi);
  });
});

describe('HttpHiveApi', () => {
  const remote = hive({
    id: 'r1', size: 25, source: undefined, stats: undefined,
    cells: [bee('Rad', true, 'Attack'), bee('Rad'), bee('Rad'), bee('Rad'), bee('Rad'), bee('Basic'), null],
  } as Partial<PublicHive>);
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

  test('list sends query params and defensively filters', async () => {
    const calls: string[] = [];
    (globalThis as { fetch?: unknown }).fetch = (url: string) => {
      calls.push(url);
      return Promise.resolve(ok({ hives: [remote] }));
    };
    const api = new HttpHiveApi('https://api.example/', 'tok');
    const res = await api.list({
      sort: 'top', sizes: [25, 50], color: 'red', bee: 'Rad', giftedOnly: true,
      mutation: 'Attack', minLikes: 2, q: 'test',
    });
    expect(calls[0]).toContain('/hives?size=25&size=50&color=red&bee=Rad&giftedOnly=1&mutation=Attack&minLikes=2&q=test&sort=top');
    expect(res.length).toBe(1);
    expect(res[0].source).toBe('remote');
    expect(res[0].stats.giftedCount).toBe(1);
  });

  test('publish and vote send contract payloads', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    (globalThis as { fetch?: unknown }).fetch = (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(ok(init?.method === 'POST' && String(url).includes('/vote')
        ? { likes: 2, dislikes: 0, yourVote: 1 }
        : { hive: remote }));
    };
    const api = new HttpHiveApi('https://api.example', 'tok');
    const cells: Cell[] = [bee('Basic')];
    const published = await api.publish({ name: 'Remote', size: 25, cells });
    expect(published.id).toBe('r1');
    expect(calls[0].url).toBe('https://api.example/hives');
    expect(JSON.parse(String(calls[0].init?.body)).cells).toEqual(cells);
    expect(await api.vote('r1', 1)).toEqual({ likes: 2, dislikes: 0, yourVote: 1 });
    expect(calls[1].url).toBe('https://api.example/hives/r1/vote');
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ token: 'tok', vote: 1 });
  });

  test('surfaces server errors and HTTP status fallback', async () => {
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(new Response(JSON.stringify({ error: 'Too many requests' }), { status: 429 }));
    const api = new HttpHiveApi('https://api.example', 'tok');
    await expect(api.list(F)).rejects.toThrow('Too many requests');
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(new Response('', { status: 404 }));
    await expect(api.vote('x', 1)).rejects.toThrow('HTTP 404');
  });
});
