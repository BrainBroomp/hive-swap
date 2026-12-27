import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
  AuthError,
  HttpError,
  HttpHiveApi,
  LocalHiveApi,
  NetworkError,
  PUBLIC_HIVES_KEY,
  REQUEST_TIMEOUT_MS,
  VOTER_TOKEN_KEY,
  applyHiveFilter,
  clearVoterTokenCache,
  computeHiveStats,
  getHiveApi,
  getLocalHiveApi,
  getVoterToken,
  isValidVoterToken,
  newVoterToken,
  sanitizeLocalData,
  sanitizePublicHive,
  seedPublicHives,
  validateApiBaseUrl,
  validatePublishInput,
  type HiveFilter,
  type KVStorage,
  type PublicHive,
  type Vote,
} from "./publicHives";
import { deriveHiveColor } from "./supabaseHives";
import { hiveColor } from "../../server/server";
import type { Cell } from "./hive";

function kv(): KVStorage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      m.set(k, v);
    },
  };
}

const F: HiveFilter = { sort: "top" };
const bee = (
  name: string,
  gifted = false,
  mutation: string | null = null,
): Cell => ({ bee: name, gifted, mutation });

function hive(over: Partial<PublicHive> = {}): PublicHive {
  const cells = over.cells ?? [
    bee("Basic"),
    bee("Rad", true, "Attack"),
    bee("Cool"),
    null,
  ];
  return {
    id: "h1",
    name: "Test hive",
    size: 25,
    cells,
    createdAt: "2026-12-01T00:00:00.000Z",
    likes: 5,
    dislikes: 1,
    source: "local",
    stats: computeHiveStats(cells),
    ...over,
  };
}

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete (globalThis as { localStorage?: unknown }).localStorage;
  delete (globalThis as { window?: unknown }).window;
});

describe("computeHiveStats", () => {
  test("counts gifted, mutations, species and colors", () => {
    const s = computeHiveStats([
      bee("Basic"),
      bee("Rad", true, "Attack"),
      bee("Cool", false, "Energy"),
      bee("Rad", false, "Attack"),
      bee("UnknownBee"),
      null,
    ]);
    expect(s.giftedCount).toBe(1);
    expect(s.mutationGroups).toEqual(["Attack", "Energy"]);
    expect(s.beeCounts).toEqual({ Basic: 1, Rad: 2, Cool: 1, UnknownBee: 1 });
    expect(s.redCount).toBe(2);
    expect(s.blueCount).toBe(1);
    expect(s.colorlessCount).toBe(2);
  });
});

describe("applyHiveFilter", () => {
  const a = hive({
    id: "a",
    name: "Red Attack build",
    author: "Alice",
    note: "fast",
    likes: 30,
    dislikes: 2,
    createdAt: "2026-12-01T00:00:00.000Z",
    size: 25,
    cells: [
      bee("Rad", true, "Attack"),
      bee("Rad"),
      bee("Rad"),
      bee("Rad"),
      bee("Rad"),
      bee("Basic"),
      null,
    ],
  });
  const b = hive({
    id: "b",
    name: "Blue Cool hive",
    author: "Bob",
    likes: 10,
    dislikes: 0,
    createdAt: "2026-12-03T00:00:00.000Z",
    size: 30,
    cells: [
      bee("Cool", true, "Energy"),
      bee("Bumble"),
      bee("Cool"),
      bee("Cool"),
      bee("Cool"),
      bee("Cool"),
      bee("Basic"),
    ],
  });
  const c = hive({
    id: "c",
    name: "Mixed colorless",
    likes: 10,
    dislikes: 9,
    createdAt: "2026-12-02T00:00:00.000Z",
    cells: [bee("Rad"), bee("Cool"), bee("Rad"), bee("Cool")],
  });
  const d = hive({
    id: "d",
    name: "Colorless worker hive",
    likes: 0,
    dislikes: 0,
    createdAt: "2026-12-04T00:00:00.000Z",
    cells: [bee("Basic"), bee("Hasty"), bee("Music"), null],
  });
  const all = [a, b, c, d];

  test("sort top by net likes then date then id; sort new by date", () => {
    expect(applyHiveFilter(all, { sort: "top" }).map((h) => h.id)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(applyHiveFilter(all, { sort: "new" }).map((h) => h.id)).toEqual([
      "d",
      "b",
      "c",
      "a",
    ]);
    const tie = [
      hive({
        id: "z",
        likes: 5,
        dislikes: 1,
        createdAt: "2026-12-01T00:00:00.000Z",
      }),
      hive({
        id: "a",
        likes: 5,
        dislikes: 1,
        createdAt: "2026-12-01T00:00:00.000Z",
      }),
    ];
    expect(applyHiveFilter(tie, { sort: "top" }).map((h) => h.id)).toEqual([
      "a",
      "z",
    ]);
  });

  test("filters by sizes", () => {
    expect(
      applyHiveFilter(all, { ...F, sizes: [25] }).map((h) => h.id),
    ).toEqual(["a", "c", "d"]);
    expect(applyHiveFilter(all, { ...F, sizes: [] }).length).toBe(4);
  });

  test("filters by color", () => {
    expect(
      applyHiveFilter(all, { ...F, color: "red" }).map((h) => h.id),
    ).toEqual(["a"]);
    expect(
      applyHiveFilter(all, { ...F, color: "blue" }).map((h) => h.id),
    ).toEqual(["b"]);
    expect(
      applyHiveFilter(all, { ...F, color: "colorless" }).map((h) => h.id),
    ).toEqual(["d"]);
    expect(
      applyHiveFilter(all, { ...F, color: "mixed" }).map((h) => h.id),
    ).toEqual(["c"]);
  });

  test("filters by bee, giftedOnly, mutation, minLikes and q", () => {
    expect(applyHiveFilter(all, { ...F, bee: "Rad" }).map((h) => h.id)).toEqual(
      ["a", "c"],
    );
    expect(applyHiveFilter(all, { ...F, bee: "Ninja" })).toEqual([]);
    expect(
      applyHiveFilter(all, { ...F, giftedOnly: true }).map((h) => h.id),
    ).toEqual(["a", "b"]);
    expect(
      applyHiveFilter(all, { ...F, mutation: "Attack" }).map((h) => h.id),
    ).toEqual(["a"]);
    expect(
      applyHiveFilter(all, { ...F, minLikes: 11 }).map((h) => h.id),
    ).toEqual(["a"]);
    expect(
      applyHiveFilter(all, { ...F, q: "  ALICE " }).map((h) => h.id),
    ).toEqual(["a"]);
    expect(applyHiveFilter(all, { ...F, q: "fast" }).map((h) => h.id)).toEqual([
      "a",
    ]);
    expect(
      applyHiveFilter(all, { ...F, q: "bumble" }).map((h) => h.id),
    ).toEqual(["b"]);
    expect(applyHiveFilter(all, { ...F, q: "zzz" })).toEqual([]);
  });

  test("canonical color boundary at tolerance and tolerance+1, nulls ignored", () => {
    const mk = (
      id: string,
      size: number,
      red: number,
      blue: number,
      filler: Cell = null,
    ) => {
      const cells: Cell[] = [
        ...Array(red).fill(bee("Rad")),
        ...Array(blue).fill(bee("Cool")),
      ];
      while (cells.length < size) cells.push(filler);
      return hive({ id, size, cells });
    };
    // size 50 -> tolerance = max(2, floor(50 * 0.15)) = 7
    const atTol = mk("at-tol", 50, 10, 3);
    const overRed = mk("over-red", 50, 11, 3);
    const overBlue = mk("over-blue", 50, 3, 11);
    const noColor = mk("no-color", 50, 0, 0, bee("Basic"));
    const boundary = [atTol, overRed, overBlue, noColor];
    expect(
      applyHiveFilter(boundary, { ...F, color: "mixed" }).map((h) => h.id),
    ).toEqual(["at-tol"]);
    expect(
      applyHiveFilter(boundary, { ...F, color: "red" }).map((h) => h.id),
    ).toEqual(["over-red"]);
    expect(
      applyHiveFilter(boundary, { ...F, color: "blue" }).map((h) => h.id),
    ).toEqual(["over-blue"]);
    expect(
      applyHiveFilter(boundary, { ...F, color: "colorless" }).map((h) => h.id),
    ).toEqual(["no-color"]);
    // size 25 -> tolerance 3; 2 red + 23 nulls is mixed, not red
    const sparse = mk("sparse", 25, 2, 0);
    expect(
      applyHiveFilter([sparse], { ...F, color: "mixed" }).map((h) => h.id),
    ).toEqual(["sparse"]);
    expect(applyHiveFilter([sparse], { ...F, color: "red" })).toEqual([]);
  });

  test("survives malformed entries by recomputing stats from cells", () => {
    const broken = {
      id: "x",
      name: "Broken",
      size: 25,
      cells: [
        bee("Rad"),
        bee("Rad"),
        bee("Rad"),
        bee("Rad"),
        bee("Rad"),
        bee("Basic"),
      ],
      createdAt: 42,
      likes: "oops",
      dislikes: null,
      source: "remote",
      stats: { redCount: "bad" },
    } as unknown as PublicHive;
    expect(
      applyHiveFilter([broken, null as unknown as PublicHive], {
        ...F,
        color: "red",
      }).map((h) => h.id),
    ).toEqual(["x"]);
    expect(applyHiveFilter([broken], { ...F, q: "BROKEN" }).length).toBe(1);
  });
});

describe("sanitizePublicHive / sanitizeLocalData", () => {
  test("rejects structurally invalid payloads", () => {
    for (const bad of [
      null,
      undefined,
      7,
      "x",
      [],
      {},
      { id: " ", name: "n", size: 25 },
      { id: "i", name: " ", size: 25 },
      { id: "i", name: "n", size: 13 },
      { id: "i".repeat(300), name: "n", size: 25 },
    ]) {
      expect(sanitizePublicHive(bad)).toBeNull();
    }
  });

  test("repairs optional fields and recomputes stats from cells", () => {
    const h = sanitizePublicHive({
      id: "r1",
      name: "  Remote  ",
      note: "",
      author: "",
      size: 25,
      cells: [
        bee("Rad", true, "Attack"),
        bee("__proto__"),
        bee("Rad", false, "Bogus"),
        null,
      ],
      targetCells: [bee("Cool")],
      createdAt: "not-a-date",
      likes: -5,
      dislikes: "NaN",
      source: "bogus",
      stats: {
        redCount: 999,
        blueCount: 0,
        giftedCount: 99,
        mutationGroups: ["Fake"],
        beeCounts: { Fake: 99 },
      },
      yourVote: 1,
    });
    expect(h).not.toBeNull();
    expect(h!.name).toBe("Remote");
    expect(h!.note).toBeUndefined();
    expect(h!.author).toBeUndefined();
    expect(h!.cells.length).toBe(25);
    expect(h!.cells[1]).toBeNull();
    expect(h!.cells[2]!.mutation).toBeNull();
    expect(h!.targetCells?.length).toBe(25);
    expect(h!.createdAt).toBe(new Date(0).toISOString());
    expect(h!.likes).toBe(0);
    expect(h!.dislikes).toBe(0);
    expect(h!.source).toBe("remote");
    expect(h!.stats.redCount).toBe(2);
    expect(h!.stats.giftedCount).toBe(1);
    expect(h!.stats.mutationGroups).toEqual(["Attack"]);
    expect(h!.yourVote).toBe(1);
    expect(
      sanitizePublicHive({ ...hive(), yourVote: 7 })!.yourVote,
    ).toBeUndefined();
  });

  test("sanitizeLocalData skips malformed entries and prototype keys", () => {
    expect(sanitizeLocalData(null).published).toEqual([]);
    expect(sanitizeLocalData([]).votes).toEqual({});
    const clean = sanitizeLocalData({
      published: [
        null,
        {
          id: "p1",
          name: "Good",
          size: 25,
          cells: [bee("Rad")],
          createdAt: "2026-12-01T00:00:00Z",
        },
        { id: "p2", name: "Bad size", size: 13, cells: [] },
      ],
      votes: { p1: 1, p2: 2, __proto__: -1, constructor: 1 },
      seededBase: {
        "seed-demo": { likes: 10, dislikes: 2 },
        bad: { likes: "x", dislikes: 0 },
        __proto__: { likes: 1, dislikes: 1 },
      },
    });
    expect(clean.published.map((p) => p.id)).toEqual(["p1"]);
    expect(clean.published[0].cells.length).toBe(25);
    expect(clean.votes).toEqual({ p1: 1 });
    expect(clean.seededBase).toEqual({
      "seed-demo": { likes: 10, dislikes: 2 },
    });
  });
});

describe("seedPublicHives", () => {
  test("12 valid deterministic seeds with correct sizes and stats", () => {
    const seeds = seedPublicHives();
    expect(seeds.length).toBe(12);
    expect(seedPublicHives().map((h) => h.id)).toEqual(seeds.map((h) => h.id));
    for (const h of seeds) {
      expect(h.cells.length).toBe(h.size);
      expect(h.source).toBe("seed");
      expect(h.stats).toEqual(computeHiveStats(h.cells));
      expect(h.likes).toBeGreaterThan(0);
      if (h.targetCells) expect(h.targetCells.length).toBe(h.size);
    }
    expect(seeds.filter((h) => h.targetCells).length).toBe(1);
    expect(seeds.some((h) => h.stats.mutationGroups.length > 0)).toBe(true);
    expect(seeds.some((h) => h.stats.giftedCount > 0)).toBe(true);
    expect(seeds[0].name).toBe("Demo suggested build");
    expect(seeds[1].name).toContain("suggested build");
    // Returned copies are isolated from the cache (cells + stats).
    seeds[0].cells[0] = null;
    seeds[0].stats.beeCounts.Basic = 999;
    const fresh = seedPublicHives()[0];
    expect(fresh.cells[0]).not.toBeNull();
    expect(fresh.stats).toEqual(computeHiveStats(fresh.cells));
  });

  test("declared seed colors match derived client and server color rule", () => {
    const expected: Record<string, NonNullable<HiveFilter["color"]>> = {
      "seed-demo": "mixed",
      "seed-hc301": "mixed",
      "seed-hc303": "red",
      "seed-hc307": "blue",
      "seed-hc311": "blue",
      "seed-hc325": "mixed",
      "seed-hc369": "red",
      "seed-hc368": "blue",
      "seed-hc405": "mixed",
      "seed-hc339": "blue",
      "seed-hc314": "mixed",
      "seed-hc316": "mixed",
    };
    const seeds = seedPublicHives();
    for (const h of seeds) {
      const derived = deriveHiveColor(computeHiveStats(h.cells), h.size);
      expect(derived).toBe(expected[h.id]);
      expect(hiveColor(h.cells, h.size)).toBe(derived);
      expect(
        applyHiveFilter([h], { ...F, color: derived }).map((x) => x.id),
      ).toEqual([h.id]);
    }
    // Boundary parity with server.hiveColor across sizes.
    for (const size of [25, 35, 40, 45, 50]) {
      for (let red = 0; red <= 12; red += 3) {
        for (let blue = 0; blue <= 12; blue += 3) {
          const cells: Cell[] = [
            ...Array(red).fill(bee("Rad")),
            ...Array(blue).fill(bee("Cool")),
            ...Array(Math.max(0, size - red - blue)).fill(null),
          ].slice(0, size);
          expect(deriveHiveColor(computeHiveStats(cells), size)).toBe(
            hiveColor(cells, size),
          );
        }
      }
    }
  });
});

describe("validatePublishInput", () => {
  test("trims, normalizes cell length via cellsForSize and keeps targetCells", () => {
    const cells: Cell[] = [bee("Rad", true, "Attack")];
    const out = validatePublishInput({
      name: "  My hive  ",
      note: "  note ",
      author: " Me ",
      size: 25,
      cells,
      targetCells: [bee("Cool"), ...Array(30).fill(bee("Basic"))],
    });
    expect(out.name).toBe("My hive");
    expect(out.note).toBe("note");
    expect(out.author).toBe("Me");
    expect(out.cells.length).toBe(25);
    expect(out.cells[0]).toEqual(cells[0]);
    expect(out.cells[1]).toBeNull();
    expect(out.targetCells?.length).toBe(25);
    expect(out.targetCells?.[1]).toEqual(bee("Basic"));
  });

  test("enforces server publish bounds and known bee/mutation ids", () => {
    expect(() =>
      validatePublishInput(
        null as unknown as { name: string; size: number; cells: Cell[] },
      ),
    ).toThrow(HttpError);
    expect(() =>
      validatePublishInput({ name: "x".repeat(81), size: 25, cells: [] }),
    ).toThrow("1..80");
    expect(() =>
      validatePublishInput({
        name: "Ok",
        note: "x".repeat(1001),
        size: 25,
        cells: [],
      }),
    ).toThrow("1000");
    expect(() =>
      validatePublishInput({
        name: "Ok",
        author: "x".repeat(41),
        size: 25,
        cells: [],
      }),
    ).toThrow("40");
    expect(() =>
      validatePublishInput({ name: "Ok", size: 13, cells: [] }),
    ).toThrow("size");
    expect(() =>
      validatePublishInput({ name: "Ok", size: 25, cells: [bee("NotABee")] }),
    ).toThrow("bee");
    expect(() =>
      validatePublishInput({
        name: "Ok",
        size: 25,
        cells: [{ bee: "Rad", gifted: 1, mutation: null } as unknown as Cell],
      }),
    ).toThrow("gifted");
    expect(() =>
      validatePublishInput({
        name: "Ok",
        size: 25,
        cells: [bee("Rad", false, "FakeMutation")],
      }),
    ).toThrow("mutation");
    expect(() =>
      validatePublishInput({
        name: "Ok",
        size: 25,
        cells: [],
        targetCells: [bee("Rad", false, "FakeMutation")],
      }),
    ).toThrow("targetCells[0].mutation");
  });
});

describe("LocalHiveApi", () => {
  test("publish -> list roundtrip with stats and targetCells", async () => {
    const api = new LocalHiveApi(kv());
    const cells: Cell[] = [bee("Rad", true, "Attack"), bee("Cool"), null];
    const published = await api.publish({
      name: "  My hive  ",
      note: " note ",
      author: "Me",
      size: 25,
      cells,
      targetCells: cells,
    });
    expect(published.id.startsWith("local-")).toBe(true);
    expect(published.name).toBe("My hive");
    expect(published.note).toBe("note");
    expect(published.author).toBe("Me");
    expect(published.source).toBe("local");
    expect(published.cells.length).toBe(25);
    expect(published.targetCells?.length).toBe(25);
    expect(published.stats.giftedCount).toBe(1);
    expect(published.likes).toBe(0);
    expect(published.dislikes).toBe(0);
    expect(published.yourVote).toBe(0);
    const listed = await api.list({ sort: "new" });
    expect(listed[0].id).toBe(published.id);
    expect(listed[0].stats).toEqual(published.stats);
  });

  test("publish validates name, size and shared publish rules", async () => {
    const api = new LocalHiveApi(kv());
    await expect(
      api.publish({ name: "  ", size: 50, cells: [] }),
    ).rejects.toThrow("name");
    await expect(
      api.publish({ name: "Ok", size: 13, cells: [] }),
    ).rejects.toThrow("size");
    await expect(
      api.publish({
        name: "Ok",
        size: 25,
        cells: [bee("Rad", false, "Unknown")],
      }),
    ).rejects.toThrow("mutation");
  });

  test("vote is idempotent, switches and retracts on seeds and published hives", async () => {
    const storage = kv();
    const api = new LocalHiveApi(storage);
    const seeds = await api.list(F);
    const seed = seeds.find((h) => h.id === "seed-hc301")!;
    expect(await api.vote(seed.id, 1)).toEqual({
      likes: seed.likes + 1,
      dislikes: seed.dislikes,
      yourVote: 1,
    });
    expect(await api.vote(seed.id, 1)).toEqual({
      likes: seed.likes + 1,
      dislikes: seed.dislikes,
      yourVote: 1,
    });
    expect(await api.vote(seed.id, -1)).toEqual({
      likes: seed.likes,
      dislikes: seed.dislikes + 1,
      yourVote: -1,
    });
    expect(await api.vote(seed.id, 0)).toEqual({
      likes: seed.likes,
      dislikes: seed.dislikes,
      yourVote: 0,
    });
    expect((await api.list(F)).find((h) => h.id === seed.id)!.likes).toBe(
      seed.likes,
    );
    expect((await api.list(F)).find((h) => h.id === seed.id)!.yourVote).toBe(0);

    const pub = await api.publish({ name: "Votable", size: 25, cells: [] });
    expect(await api.vote(pub.id, -1)).toEqual({
      likes: 0,
      dislikes: 1,
      yourVote: -1,
    });
    expect((await api.list(F)).find((h) => h.id === pub.id)!.dislikes).toBe(1);
    expect(await api.vote(pub.id, 1)).toEqual({
      likes: 1,
      dislikes: 0,
      yourVote: 1,
    });
    expect(JSON.parse(storage.getItem(PUBLIC_HIVES_KEY)!).votes[pub.id]).toBe(
      1,
    );
  });

  test("vote rejects invalid vote and unknown id; corrupt storage recovers", async () => {
    const storage = kv();
    storage.setItem(PUBLIC_HIVES_KEY, "{bad json");
    const api = new LocalHiveApi(storage);
    expect((await api.list(F)).length).toBe(12);
    await expect(api.vote("seed-demo", 2 as 1)).rejects.toThrow("Invalid vote");
    await expect(api.vote("missing", 1)).rejects.toThrow("not found");
  });

  test("uses in-memory fallback storage when localStorage is absent", async () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    const api = new LocalHiveApi();
    const published = await api.publish({
      name: "Memory only",
      size: 25,
      cells: [],
    });
    expect((await api.list(F)).some((h) => h.id === published.id)).toBe(true);
  });

  test("handles missing optional storage fields, malformed nested data and write failures", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const storage = kv();
      storage.setItem(
        PUBLIC_HIVES_KEY,
        JSON.stringify({
          published: [
            {
              id: "p1",
              name: "P",
              size: 25,
              cells: [bee("Basic")],
              createdAt: "2026-12-01T00:00:00Z",
            },
            { id: "p2", size: 25 },
            null,
          ],
          votes: { p1: 1, p2: 99, "seed-demo": -1 },
          seededBase: { "seed-demo": { likes: null, dislikes: 2 } },
        }),
      );
      const api = new LocalHiveApi(storage);
      expect((await api.list(F)).length).toBe(13);
      expect(
        (await api.list(F)).find((h) => h.id === "seed-demo")!.dislikes,
      ).toBe(2);
      expect(await api.vote("p1", 1)).toEqual({
        likes: 1,
        dislikes: 0,
        yourVote: 1,
      });
      const broken: KVStorage = {
        getItem: () => null,
        setItem: () => {
          throw new Error("quota");
        },
      };
      const api2 = new LocalHiveApi(broken);
      expect(
        (await api2.publish({ name: "No save", size: 25, cells: [] })).name,
      ).toBe("No save");
      expect((await api2.vote("seed-demo", 1)).yourVote).toBe(1);
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe("voter token and api selection", () => {
  test("newVoterToken uses randomUUID with CSPRNG fallback and never Math.random", () => {
    expect(isValidVoterToken(newVoterToken())).toBe(true);
    const orig = crypto.randomUUID.bind(crypto);
    const cryptoGlobal = crypto;
    (crypto as { randomUUID?: unknown }).randomUUID = undefined;
    try {
      const fallback = newVoterToken();
      expect(fallback.startsWith("v-")).toBe(true);
      expect(isValidVoterToken(fallback)).toBe(true);
      (crypto as { getRandomValues?: unknown }).getRandomValues = undefined;
      expect(() => newVoterToken()).toThrow("Secure random source");
      delete (globalThis as { crypto?: unknown }).crypto;
      expect(() => newVoterToken()).toThrow("Secure random source");
    } finally {
      (globalThis as { crypto?: unknown }).crypto = cryptoGlobal;
      crypto.randomUUID = orig;
    }
  });

  test("isValidVoterToken rejects malformed and oversized tokens", () => {
    expect(isValidVoterToken("v-" + "a".repeat(32))).toBe(true);
    expect(isValidVoterToken("not-a-token")).toBe(false);
    expect(isValidVoterToken("v-" + "a".repeat(300))).toBe(false);
    expect(isValidVoterToken(42)).toBe(false);
  });

  test("getVoterToken persists, reuses and repairs invalid stored token", () => {
    const store = kv();
    (globalThis as { localStorage?: KVStorage }).localStorage = store;
    const first = getVoterToken();
    expect(store.getItem(VOTER_TOKEN_KEY)).toBe(first);
    expect(getVoterToken()).toBe(first);
    store.setItem(VOTER_TOKEN_KEY, "corrupt-token!!");
    const repaired = getVoterToken();
    expect(isValidVoterToken(repaired)).toBe(true);
    expect(store.getItem(VOTER_TOKEN_KEY)).toBe(repaired);
  });

  test("getVoterToken stays stable when storage is blocked or writes fail", () => {
    clearVoterTokenCache();
    (globalThis as { localStorage?: KVStorage }).localStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const first = getVoterToken();
    expect(isValidVoterToken(first)).toBe(true);
    expect(getVoterToken()).toBe(first);
    clearVoterTokenCache();
    (globalThis as { localStorage?: KVStorage }).localStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    const second = getVoterToken();
    expect(second).not.toBe(first);
    expect(getVoterToken()).toBe(second);
  });

  test("validateApiBaseUrl allows https and localhost only", () => {
    expect(validateApiBaseUrl("https://api.example/")).toBe(
      "https://api.example",
    );
    expect(validateApiBaseUrl("http://localhost:3000/")).toBe(
      "http://localhost:3000",
    );
    expect(validateApiBaseUrl("http://127.0.0.1:8080")).toBe(
      "http://127.0.0.1:8080",
    );
    expect(validateApiBaseUrl("http://[::1]:8080")).toBe("http://[::1]:8080");
    expect(validateApiBaseUrl("http://api.example")).toBeNull();
    expect(validateApiBaseUrl("javascript:alert(1)")).toBeNull();
    expect(validateApiBaseUrl("https://user:pass@api.example")).toBeNull();
    expect(validateApiBaseUrl("https://api.example/?x=1")).toBeNull();
    expect(validateApiBaseUrl("https://api.example/#frag")).toBeNull();
    expect(validateApiBaseUrl("not a url")).toBeNull();
    expect(validateApiBaseUrl(42)).toBeNull();
    expect(() => new HttpHiveApi("http://api.example", "tok")).toThrow(
      "Invalid API base URL",
    );
  });

  test("getHiveApi defaults to local singleton, caches HTTP adapter and rejects invalid URL", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(getHiveApi()).toBe(getLocalHiveApi());
      expect(getHiveApi()).toBe(getLocalHiveApi());
      (globalThis as { window?: unknown }).window = {
        __HIVESWAP_API_URL__: "https://api.example/",
      };
      const api = getHiveApi();
      expect(api).toBeInstanceOf(HttpHiveApi);
      expect(getHiveApi()).toBe(api);
      (globalThis as { window?: unknown }).window = {
        __HIVESWAP_API_URL__: "http://evil.example",
      };
      expect(getHiveApi()).toBe(getLocalHiveApi());
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe("HttpHiveApi", () => {
  const remote = hive({
    id: "r1",
    size: 25,
    source: undefined,
    stats: undefined,
    cells: [
      bee("Rad", true, "Attack"),
      bee("Rad"),
      bee("Rad"),
      bee("Rad"),
      bee("Rad"),
      bee("Basic"),
      null,
    ],
  } as Partial<PublicHive>);
  const ok = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200 });

  test("list sends query params incl. limit/offset and defensively filters", async () => {
    const calls: string[] = [];
    (globalThis as { fetch?: unknown }).fetch = (url: string) => {
      calls.push(url);
      return Promise.resolve(ok({ hives: [remote] }));
    };
    const api = new HttpHiveApi("https://api.example/", "tok");
    const res = await api.list({
      sort: "top",
      sizes: [25, 50],
      color: "red",
      bee: "Rad",
      giftedOnly: true,
      mutation: "Attack",
      minLikes: 2,
      q: "test",
      limit: 50,
      offset: 25,
    });
    expect(calls[0]).toContain(
      "/hives?size=25&size=50&color=red&bee=Rad&giftedOnly=1&mutation=Attack&minLikes=2&q=test&limit=50&offset=25&sort=top",
    );
    expect(res.length).toBe(1);
    expect(res[0].source).toBe("remote");
    expect(res[0].stats.giftedCount).toBe(1);
  });

  test("publish and vote send contract payloads", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    (globalThis as { fetch?: unknown }).fetch = (
      url: string,
      init?: RequestInit,
    ) => {
      calls.push({ url, init });
      return Promise.resolve(
        ok(
          init?.method === "POST" && String(url).includes("/vote")
            ? { likes: 2, dislikes: 0, yourVote: 1 }
            : { hive: remote },
        ),
      );
    };
    const api = new HttpHiveApi("https://api.example", "tok");
    const cells: Cell[] = [bee("Basic")];
    const published = await api.publish({ name: "Remote", size: 25, cells });
    expect(published.id).toBe("r1");
    expect(calls[0].url).toBe("https://api.example/hives");
    expect(JSON.parse(String(calls[0].init?.body)).cells.length).toBe(25);
    expect(JSON.parse(String(calls[0].init?.body)).cells[0]).toEqual(cells[0]);
    expect(await api.vote("r1", 1)).toEqual({
      likes: 2,
      dislikes: 0,
      yourVote: 1,
    });
    expect(calls[1].url).toBe("https://api.example/hives/r1/vote");
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      token: "tok",
      vote: 1,
    });
    await expect(api.vote("r1", 7 as 1)).rejects.toThrow("Invalid vote");
  });

  test("hydrates yourVote from list and keeps vote cache in sync", async () => {
    let payload: unknown = {
      hives: [
        { ...remote, yourVote: 1 },
        { ...remote, id: "r2", yourVote: -1 },
        null,
        { id: "bad" },
      ],
    };
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(ok(payload));
    const api = new HttpHiveApi("https://api.example", "tok");
    const listed = await api.list(F);
    expect(listed.map((h) => [h.id, h.yourVote])).toEqual([
      ["r1", 1],
      ["r2", -1],
    ]);
    expect(api.getYourVotes()).toEqual({ r1: 1, r2: -1 });
    // Server may omit yourVote on a later page: cached value is preserved.
    payload = { hives: [{ ...remote, yourVote: undefined }] };
    const again = await api.list(F);
    expect(again[0].yourVote).toBe(1);
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(ok({ likes: 3, dislikes: 0, yourVote: 0 }));
    expect(await api.vote("r1", 0)).toEqual({
      likes: 3,
      dislikes: 0,
      yourVote: 0,
    });
    expect(api.getYourVotes()).toEqual({ r1: 0, r2: -1 });
  });

  test("passes bounded AbortSignal and handles timeout, abort and network errors", async () => {
    expect(REQUEST_TIMEOUT_MS).toBe(10_000);
    let seenSignal: AbortSignal | undefined;
    (globalThis as { fetch?: unknown }).fetch = (
      _url: string,
      init?: RequestInit,
    ) => {
      seenSignal = init?.signal as AbortSignal | undefined;
      return Promise.reject(new TypeError("Failed to fetch"));
    };
    const api = new HttpHiveApi("https://api.example", "tok");
    await expect(api.list(F)).rejects.toBeInstanceOf(NetworkError);
    expect(seenSignal).toBeInstanceOf(AbortSignal);
    expect(seenSignal?.aborted).toBe(false);

    const timeoutSpy = spyOn(AbortSignal, "timeout").mockImplementation(() =>
      AbortSignal.abort(
        new DOMException("The operation timed out", "TimeoutError"),
      ),
    );
    try {
      (globalThis as { fetch?: unknown }).fetch = (
        _url: string,
        init?: RequestInit,
      ) => Promise.reject((init?.signal as AbortSignal).reason);
      await expect(api.list(F)).rejects.toMatchObject({
        kind: "network",
        reason: "timeout",
      });
      expect(timeoutSpy).toHaveBeenCalledWith(REQUEST_TIMEOUT_MS);
    } finally {
      timeoutSpy.mockRestore();
    }

    const controller = new AbortController();
    (globalThis as { fetch?: unknown }).fetch = (
      _url: string,
      init?: RequestInit,
    ) => {
      const signal = init?.signal as AbortSignal;
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      });
    };
    const pending = api.list(F, controller.signal);
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(DOMException);
  });

  test("surfaces typed HTTP, auth and 429 Retry-After errors", async () => {
    const api = new HttpHiveApi("https://api.example", "tok");
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ error: "Too many requests" }), {
          status: 429,
          headers: { "Retry-After": "12" },
        }),
      );
    try {
      await api.list(F);
      throw new Error("expected HttpError");
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      expect((err as HttpError).status).toBe(429);
      expect((err as HttpError).retryAfterMs).toBe(12_000);
      expect((err as Error).message).toBe("Too many requests");
    }
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ error: "slow down" }), {
          status: 429,
          headers: {
            "Retry-After": new Date(Date.now() + 60_000).toUTCString(),
          },
        }),
      );
    try {
      await api.list(F);
      throw new Error("expected HttpError");
    } catch (err) {
      expect((err as HttpError).retryAfterMs).toBeGreaterThan(50_000);
    }
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ error: "bad" }), {
          status: 429,
          headers: { "Retry-After": "garbage" },
        }),
      );
    await expect(api.list(F)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: undefined,
    });

    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ error: "Sign in required" }), {
          status: 401,
        }),
      );
    await expect(api.list(F)).rejects.toBeInstanceOf(AuthError);
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(new Response("", { status: 403 }));
    await expect(api.vote("x", 1)).rejects.toMatchObject({
      kind: "auth",
      status: 403,
    });
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(new Response("", { status: 404 }));
    await expect(api.vote("x", 1)).rejects.toMatchObject({
      kind: "http",
      status: 404,
      message: "HTTP 404",
    });
  });

  test("rejects non-JSON or malformed success payloads", async () => {
    const api = new HttpHiveApi("https://api.example", "tok");
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(new Response("<html>captive</html>", { status: 200 }));
    await expect(api.list(F)).rejects.toThrow("Invalid JSON response");
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(ok({ hives: "nope" }));
    await expect(api.list(F)).rejects.toThrow("Invalid hives payload");
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(ok({ hive: null }));
    await expect(
      api.publish({ name: "Ok", size: 25, cells: [] }),
    ).rejects.toThrow("Invalid publish response");
    (globalThis as { fetch?: unknown }).fetch = () =>
      Promise.resolve(ok({ likes: "x", dislikes: 0, yourVote: 1 }));
    await expect(api.vote("r1", 1)).rejects.toThrow("Invalid vote response");
  });

  test("sends X-Voter-Token on list and hydrates yourVote after simulated reload", async () => {
    const store = kv();
    (globalThis as { localStorage?: KVStorage }).localStorage = store;
    const token = getVoterToken();
    const base = { ...remote, likes: 10, dislikes: 2, yourVote: 0 as Vote };
    const votes = new Map<string, Vote>(); // keyed by X-Voter-Token, like server
    const seenHeaders: (string | null)[] = [];
    (globalThis as { fetch?: unknown }).fetch = (
      url: string,
      init?: RequestInit,
    ) => {
      const headers = new Headers(init?.headers);
      const voter = headers.get("X-Voter-Token");
      seenHeaders.push(voter);
      if (String(url).endsWith("/vote")) {
        const body = JSON.parse(String(init?.body)) as {
          token: string;
          vote: Vote;
        };
        if (body.token !== voter)
          return Promise.resolve(new Response("", { status: 400 }));
        if (body.vote === 0) votes.delete(voter!);
        else votes.set(voter!, body.vote);
        const v = votes.get(voter!) ?? 0;
        return Promise.resolve(
          ok({
            likes: base.likes + (v === 1 ? 1 : 0),
            dislikes: base.dislikes + (v === -1 ? 1 : 0),
            yourVote: v,
          }),
        );
      }
      return Promise.resolve(
        ok({ hives: [{ ...base, yourVote: votes.get(voter ?? "") ?? 0 }] }),
      );
    };

    const first = new HttpHiveApi("https://api.example", token);
    expect((await first.list(F))[0].yourVote).toBe(0);
    expect(await first.vote("r1", 1)).toEqual({
      likes: 11,
      dislikes: 2,
      yourVote: 1,
    });

    // Simulated reload: fresh adapter with empty in-memory cache, same stored token.
    const reloaded = new HttpHiveApi("https://api.example", getVoterToken());
    expect(reloaded.getYourVotes()).toEqual({});
    const listed = await reloaded.list(F);
    expect(listed[0].yourVote).toBe(1);
    expect(reloaded.getYourVotes()).toEqual({ r1: 1 });
    // Retraction uses the hydrated state and the same token.
    expect(await reloaded.vote("r1", listed[0].yourVote === 1 ? 0 : 1)).toEqual(
      {
        likes: 10,
        dislikes: 2,
        yourVote: 0,
      },
    );
    expect(seenHeaders.every((h) => h === token)).toBe(true);
    expect(seenHeaders.length).toBe(4);
  });
});
