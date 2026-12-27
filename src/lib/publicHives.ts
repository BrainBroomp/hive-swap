import { BEE_BY_ID, BEES } from '../data/bees';
import { BUILT_COMBOS, applyComboToCells } from './combos';
import { buildDemo } from './demo';
import { HIVE_SIZES, cloneCells, type Cell, type CellData } from './hive';
import { getSupabaseHiveApi } from './supabaseHives';

export interface HiveStats {
  giftedCount: number;
  mutationGroups: string[];
  beeCounts: Record<string, number>;
  redCount: number;
  blueCount: number;
  colorlessCount: number;
}

/** Empty slots are null, matching hive.ts Cell / emptyCells(). */
export interface PublicHive {
  id: string;
  name: string;
  note?: string;
  author?: string;
  size: number;
  cells: Cell[];
  targetCells?: Cell[] | null;
  createdAt: string;
  likes: number;
  dislikes: number;
  source: 'seed' | 'local' | 'remote';
  stats: HiveStats;
}

export interface HiveFilter {
  sizes?: number[];
  color?: 'red' | 'blue' | 'mixed' | 'colorless';
  bee?: string;
  giftedOnly?: boolean;
  mutation?: string;
  minLikes?: number;
  q?: string;
  sort: 'top' | 'new';
}

export type Vote = 1 | -1 | 0;

export interface PublishHiveInput {
  name: string;
  note?: string;
  author?: string;
  size: number;
  cells: Cell[];
  targetCells?: Cell[] | null;
}

export interface VoteResult {
  likes: number;
  dislikes: number;
  yourVote: Vote;
}

export interface HiveApi {
  list(filter: HiveFilter): Promise<PublicHive[]>;
  publish(input: PublishHiveInput): Promise<PublicHive>;
  vote(id: string, vote: Vote): Promise<VoteResult>;
}

export function computeHiveStats(cells: readonly Cell[]): HiveStats {
  const beeCounts: Record<string, number> = {};
  const mutations = new Set<string>();
  let giftedCount = 0;
  let redCount = 0;
  let blueCount = 0;
  let colorlessCount = 0;
  for (const c of cells) {
    if (!c) continue;
    if (c.gifted) giftedCount++;
    if (c.mutation) mutations.add(c.mutation);
    beeCounts[c.bee] = (Object.hasOwn(beeCounts, c.bee) ? beeCounts[c.bee] : 0) + 1;
    const color = BEE_BY_ID[c.bee]?.color;
    if (color === 'Red') redCount++;
    else if (color === 'Blue') blueCount++;
    else colorlessCount++;
  }
  return {
    giftedCount,
    mutationGroups: [...mutations].sort(),
    beeCounts,
    redCount,
    blueCount,
    colorlessCount,
  };
}

/** Canonical rule (server/server.ts hiveColor): colorless if no red/blue,
 *  mixed within max(2, floor(size * 0.15)), else dominant red/blue. */
function matchesColor(h: PublicHive, color: NonNullable<HiveFilter['color']>): boolean {
  const { redCount, blueCount } = h.stats;
  const derived = redCount === 0 && blueCount === 0
    ? 'colorless'
    : Math.abs(redCount - blueCount) <= Math.max(2, Math.floor(h.size * 0.15))
      ? 'mixed'
      : redCount > blueCount
        ? 'red'
        : 'blue';
  return derived === color;
}

/** Pure filter + sort; also used defensively on HttpApi responses. */
export function applyHiveFilter(hives: PublicHive[], filter: HiveFilter): PublicHive[] {
  const q = filter.q?.trim().toLowerCase() ?? '';
  const out = hives.filter((h) => {
    if (filter.sizes?.length && !filter.sizes.includes(h.size)) return false;
    if (filter.color && !matchesColor(h, filter.color)) return false;
    if (filter.bee && !(h.stats.beeCounts[filter.bee] > 0)) return false;
    if (filter.giftedOnly && h.stats.giftedCount === 0) return false;
    if (filter.mutation && !h.stats.mutationGroups.includes(filter.mutation)) return false;
    if (filter.minLikes && h.likes < filter.minLikes) return false;
    if (q) {
      const hay = [h.name, h.note ?? '', h.author ?? '', ...Object.keys(h.stats.beeCounts)]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  out.sort((a, b) =>
    filter.sort === 'top'
      ? b.likes - b.dislikes - (a.likes - a.dislikes) ||
        b.createdAt.localeCompare(a.createdAt) ||
        a.id.localeCompare(b.id)
      : b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
  );
  return out;
}

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function shuffled<T>(arr: T[], rng: () => number): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

interface SeedSpec {
  id: string;
  code: string | null;
  size: number;
  color: NonNullable<HiveFilter['color']>;
  author: string;
  note: string;
}

const SEED_SPECS: SeedSpec[] = [
  { id: 'seed-demo', code: null, size: 50, color: 'mixed', author: 'HiveSwap', note: 'Demo swap plan' },
  { id: 'seed-hc301', code: 'HC301', size: 50, color: 'mixed', author: 'HiveSwap', note: 'Starter 50-slot build' },
  { id: 'seed-hc303', code: 'HC303', size: 50, color: 'red', author: 'HiveSwap', note: 'Red-focused build' },
  { id: 'seed-hc307', code: 'HC307', size: 40, color: 'blue', author: 'HiveSwap', note: 'Blue-focused 40-slot build' },
  { id: 'seed-hc311', code: 'HC311', size: 50, color: 'blue', author: 'HiveSwap', note: 'Energy mutation build' },
  { id: 'seed-hc325', code: 'HC325', size: 35, color: 'mixed', author: 'HiveSwap', note: 'Compact 35-slot build' },
  { id: 'seed-hc369', code: 'HC369', size: 40, color: 'red', author: 'HiveSwap', note: 'Attack mutation build' },
  { id: 'seed-hc368', code: 'HC368', size: 35, color: 'colorless', author: 'HiveSwap', note: 'Convert Rate mutation build' },
  { id: 'seed-hc405', code: 'HC405', size: 50, color: 'mixed', author: 'HiveSwap', note: 'Critical Chance mutation build' },
  { id: 'seed-hc339', code: 'HC339', size: 40, color: 'blue', author: 'HiveSwap', note: 'Ability Rate mutation build' },
  { id: 'seed-hc314', code: 'HC314', size: 45, color: 'mixed', author: 'HiveSwap', note: 'Rare bees build' },
  { id: 'seed-hc316', code: 'HC316', size: 50, color: 'colorless', author: 'HiveSwap', note: 'Legendary bees build' },
];

let seedCache: PublicHive[] | null = null;

/** 12 deterministic suggested hives derived from the demo hive and repo combos. */
export function seedPublicHives(): PublicHive[] {
  if (seedCache) return seedCache.map(cloneSeed);
  const demo = buildDemo();
  const byCode = new Map(BUILT_COMBOS.map((b) => [b.combo.code, b]));
  const seeds: PublicHive[] = SEED_SPECS.map((spec, i) => {
    const rng = makeRng(hash32(spec.id));
    let cells: Cell[];
    let targetCells: Cell[] | null = null;
    let name: string;
    if (spec.code === null) {
      cells = demo.current;
      targetCells = demo.target;
      name = 'Demo suggested build';
    } else {
      const built = byCode.get(spec.code);
      const pool = shuffled(demo.current, rng);
      let base: CellData[] = [];
      for (let j = 0; j < spec.size; j++) {
        const c = pool[j % pool.length]!;
        base.push({ bee: c.bee, gifted: j % 9 === 0, mutation: null });
      }
      if (spec.color !== 'mixed') {
        const want = spec.color === 'red' ? 'Red' : spec.color === 'blue' ? 'Blue' : 'None';
        const tinted = shuffled(BEES.filter((b) => b.color === want), rng);
        base = base.map((c, j) =>
          j % 3 === 0 ? c : { bee: tinted[j % tinted.length].id, gifted: c.gifted, mutation: null },
        );
      }
      const stamped = built ? applyComboToCells(base, built.combo, spec.size) : null;
      cells = (stamped ? stamped.cells : base).slice(0, spec.size);
      name = built ? built.combo.name + ' suggested build' : spec.id;
    }
    const h = hash32(spec.id + '|votes');
    return {
      id: spec.id,
      name,
      note: spec.note,
      author: spec.author,
      size: spec.size,
      cells,
      targetCells,
      createdAt: new Date(Date.UTC(2026, 11, 1 + i, 12)).toISOString(),
      likes: 3 + (h % 57),
      dislikes: h % 7,
      source: 'seed',
      stats: computeHiveStats(cells),
    };
  });
  seedCache = seeds;
  return seeds.map(cloneSeed);
}

function cloneSeed(h: PublicHive): PublicHive {
  return {
    ...h,
    cells: cloneCells(h.cells).slice(0, h.size),
    targetCells: h.targetCells ? cloneCells(h.targetCells).slice(0, h.size) : null,
  };
}

export const PUBLIC_HIVES_KEY = 'hiveswap.publicHives.v1';
export const VOTER_TOKEN_KEY = 'hiveswap.voterToken.v1';

export interface KVStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const memoryKV = new Map<string, string>();
const fallbackStorage: KVStorage = {
  getItem: (k) => memoryKV.get(k) ?? null,
  setItem: (k, v) => { memoryKV.set(k, v); },
};

function defaultStorage(): KVStorage {
  return typeof localStorage !== 'undefined' ? localStorage : fallbackStorage;
}

export function newVoterToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'v-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function getVoterToken(): string {
  try {
    const store = defaultStorage();
    const existing = store.getItem(VOTER_TOKEN_KEY);
    if (existing) return existing;
    const token = newVoterToken();
    store.setItem(VOTER_TOKEN_KEY, token);
    return token;
  } catch {
    return newVoterToken();
  }
}

interface LocalPublished {
  id: string;
  name: string;
  note?: string;
  author?: string;
  size: number;
  cells: Cell[];
  targetCells?: Cell[] | null;
  createdAt: string;
}

interface LocalData {
  published: LocalPublished[];
  votes: Record<string, Vote>;
  seededBase: Record<string, { likes: number; dislikes: number }>;
}

function hydrate(h: PublicHive | LocalPublished, vote: Vote, base = { likes: 0, dislikes: 0 }): PublicHive {
  return {
    ...h,
    source: 'source' in h ? h.source : 'local',
    likes: base.likes + (vote === 1 ? 1 : 0),
    dislikes: base.dislikes + (vote === -1 ? 1 : 0),
    stats: 'stats' in h ? h.stats : computeHiveStats(h.cells),
  };
}

/** localStorage adapter: seeds are read-only, local publishes + votes persist. */
export class LocalHiveApi implements HiveApi {
  private storage: KVStorage;

  constructor(storage: KVStorage = defaultStorage()) {
    this.storage = storage;
  }

  private load(): { data: LocalData; hives: PublicHive[] } {
    const seeds = seedPublicHives();
    const seededBase: LocalData['seededBase'] = {};
    for (const s of seeds) seededBase[s.id] = { likes: s.likes, dislikes: s.dislikes };
    let raw: Partial<LocalData> = {};
    try {
      raw = JSON.parse(this.storage.getItem(PUBLIC_HIVES_KEY) ?? '{}') as Partial<LocalData>;
    } catch {
      // Corrupt payload: start clean.
    }
    const votes: Record<string, Vote> = raw.votes && typeof raw.votes === 'object' ? raw.votes : {};
    const base: LocalData['seededBase'] =
      raw.seededBase && typeof raw.seededBase === 'object' ? { ...seededBase, ...raw.seededBase } : seededBase;
    const published = Array.isArray(raw.published) ? raw.published : [];
    const hives = [
      ...seeds.map((s) => hydrate(s, votes[s.id] ?? 0, base[s.id] ?? seededBase[s.id])),
      ...published.map((p) => hydrate(p, votes[p.id] ?? 0)),
    ];
    return { data: { published, votes, seededBase: base }, hives };
  }

  private save(data: LocalData): void {
    try {
      this.storage.setItem(PUBLIC_HIVES_KEY, JSON.stringify(data));
    } catch {
      // localStorage unavailable / full — keep working in memory for this call.
    }
  }

  async list(filter: HiveFilter): Promise<PublicHive[]> {
    return applyHiveFilter(this.load().hives, filter);
  }

  async publish(input: PublishHiveInput): Promise<PublicHive> {
    const name = input.name.trim();
    if (!name) throw new Error('Hive name is required');
    if (!(HIVE_SIZES as readonly number[]).includes(input.size)) throw new Error('Invalid hive size');
    const { data } = this.load();
    const entry: LocalPublished = {
      id: 'local-' + newVoterToken(),
      name,
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      ...(input.author?.trim() ? { author: input.author.trim() } : {}),
      size: input.size,
      cells: cloneCells(input.cells).slice(0, input.size),
      ...(input.targetCells ? { targetCells: cloneCells(input.targetCells).slice(0, input.size) } : {}),
      createdAt: new Date().toISOString(),
    };
    data.published.push(entry);
    this.save(data);
    return hydrate(entry, 0);
  }

  async vote(id: string, vote: Vote): Promise<VoteResult> {
    if (vote !== 1 && vote !== -1 && vote !== 0) throw new Error('Invalid vote');
    const { data, hives } = this.load();
    if (!hives.some((h) => h.id === id)) throw new Error('Hive not found');
    const base = data.seededBase[id] ?? { likes: 0, dislikes: 0 };
    if (vote === 0) delete data.votes[id];
    else data.votes[id] = vote;
    this.save(data);
    return {
      likes: base.likes + (vote === 1 ? 1 : 0),
      dislikes: base.dislikes + (vote === -1 ? 1 : 0),
      yourVote: vote,
    };
  }
}

function normalizeRemote(h: PublicHive): PublicHive {
  return { ...h, source: h.source ?? 'remote', stats: h.stats ?? computeHiveStats(h.cells) };
}

/** HTTP adapter implementing the public hives contract (see docs/public-hives-api.md). */
export class HttpHiveApi implements HiveApi {
  constructor(private baseUrl: string, private token: string) {}

  private async req<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(this.baseUrl.replace(/\/$/, '') + path, init);
    const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) throw new Error(body.error ?? 'HTTP ' + res.status);
    return body;
  }

  async list(filter: HiveFilter): Promise<PublicHive[]> {
    const p = new URLSearchParams();
    for (const s of filter.sizes ?? []) p.append('size', String(s));
    if (filter.color) p.set('color', filter.color);
    if (filter.bee) p.set('bee', filter.bee);
    if (filter.giftedOnly) p.set('giftedOnly', '1');
    if (filter.mutation) p.set('mutation', filter.mutation);
    if (filter.minLikes) p.set('minLikes', String(filter.minLikes));
    if (filter.q) p.set('q', filter.q);
    p.set('sort', filter.sort);
    const data = await this.req<{ hives: PublicHive[] }>('/hives?' + p.toString());
    return applyHiveFilter((data.hives ?? []).map(normalizeRemote), filter);
  }

  async publish(input: PublishHiveInput): Promise<PublicHive> {
    const data = await this.req<{ hive: PublicHive }>('/hives', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return normalizeRemote(data.hive);
  }

  async vote(id: string, vote: Vote): Promise<VoteResult> {
    return this.req<VoteResult>('/hives/' + encodeURIComponent(id) + '/vote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: this.token, vote }),
    });
  }
}

let localSingleton: LocalHiveApi | null = null;

export function getLocalHiveApi(): LocalHiveApi {
  return (localSingleton ??= new LocalHiveApi());
}

/** Supabase when both config values exist; else empty API base -> local, otherwise HTTP. */
export function getHiveApi(): HiveApi {
  const supabase = getSupabaseHiveApi();
  if (supabase) return supabase;
  const w = typeof window !== 'undefined'
    ? (window as { __HIVESWAP_API_URL__?: string })
    : undefined;
  const base = w?.__HIVESWAP_API_URL__ ?? import.meta.env?.VITE_HIVESWAP_API_URL ?? '';
  return base ? new HttpHiveApi(base, getVoterToken()) : getLocalHiveApi();
}
