import { AsyncLocalStorage } from "node:async_hooks";
import { describe, expect, test as bunTest } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createApp,
  hiveColor,
  type App,
  type AppOptions,
  type CellData,
  type PublicHive,
} from "./server.ts";

const BASE = "http://localhost";
const IP = "203.0.113.7";
const PROXY = { requestIP: () => ({ address: "127.0.0.1" }) };
const ADMIN = "0123456789abcdef0123456789abcdef01234567"; // >= 32 chars

// Per-test app instance carried through async request helpers so --concurrent
// tests never share a SQLite handle or close another test's database.
const appContext = new AsyncLocalStorage<App>();
function currentApp(): App {
  const store = appContext.getStore();
  if (!store) throw new Error("server test ran without an app context");
  return store;
}
let ipCounter = 0;

function nextIp(): string {
  ipCounter += 1;
  return `198.51.100.${(ipCounter % 250) + 1}`;
}

function makeApp(options: AppOptions = {}): App {
  return createApp(":memory:", { trustedProxyHops: 1, ...options });
}

function cells(
  bee: string,
  size = 25,
  gifted = false,
  mutation: string | null = null,
): CellData[] {
  return Array.from({ length: size }, () => ({ bee, gifted, mutation }));
}

function hiveInput(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { name: "Test hive", size: 25, cells: cells("Basic"), ...overrides };
}

function req(
  path: string,
  init: RequestInit = {},
  ip: string | null = IP,
  server = PROXY,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (ip !== null) headers.set("x-forwarded-for", ip);
  return currentApp().fetch(new Request(BASE + path, { ...init, headers }), server);
}

function get(path: string, ip: string | null = IP): Promise<Response> {
  return req(path, { method: "GET" }, ip);
}

function post(
  path: string,
  body: unknown,
  ip: string | null = IP,
  headers: Record<string, string> = {},
): Promise<Response> {
  return req(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
    ip,
  );
}

function del(
  path: string,
  headers: Record<string, string> = {},
  ip: string | null = IP,
): Promise<Response> {
  return req(path, { method: "DELETE", headers }, ip);
}

async function publish(
  overrides: Record<string, unknown> = {},
): Promise<PublicHive> {
  const res = await post("/hives", hiveInput(overrides), nextIp());
  expect(res.status).toBe(200);
  const json = await res.json();
  return json.hive as PublicHive;
}

const ids = (hives: PublicHive[]) => hives.map((h) => h.id).sort();

const envKeys = [
  "ADMIN_TOKEN",
  "ALLOWED_ORIGIN",
  "NODE_ENV",
  "BUN_ENV",
  "TRUSTED_PROXY_HOPS",
  "PUBLISH_RATE_LIMIT_MAX",
  "VOTE_RATE_LIMIT_MAX",
  "GET_RATE_LIMIT_MAX",
  "DELETE_RATE_LIMIT_MAX",
  "PUBLISH_QUOTA_PER_DAY",
  "MAX_HIVES",
] as const;

// Wrap every test with isolated app + env setup/teardown (replaces the
// process-global beforeEach/afterEach that raced under --concurrent). Tests
// are serialized because process.env is process-wide within a test file;
// in-test Promise.all still exercises concurrent HTTP handling.
let queue: Promise<unknown> = Promise.resolve();
const test: typeof bunTest = ((name: string, fn: (...args: never[]) => unknown) =>
  bunTest(name, () => {
    const run = queue.then(async () => {
      const before = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
      for (const k of envKeys) delete process.env[k];
      const app = makeApp();
      try {
        return await appContext.run(app, () => fn());
      } finally {
        app.db.close();
        for (const k of envKeys) {
          const value = before[k];
          if (value === undefined) delete process.env[k];
          else process.env[k] = value;
        }
      }
    });
    queue = run.catch(() => {});
    return run;
  })) as typeof bunTest;

describe("health, routing, CORS", () => {
  test("GET /health returns ok:true with security headers and fail-closed CORS", async () => {
    const res = await get("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("vary")).toBe("Origin");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(res.headers.get("permissions-policy")).toContain("camera=()");
  });

  test("unknown route and wrong methods return JSON errors", async () => {
    const notFound = await get("/nope");
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toEqual({ error: "Not found" });
    expect((await post("/health", {})).status).toBe(405);
    expect((await get("/hives/abc")).status).toBe(405);
    expect((await req("/hives", { method: "PUT" })).status).toBe(405);
    expect((await get("/hives/abc/vote")).status).toBe(405);
  });

  test("OPTIONS preflight honours ALLOWED_ORIGIN and excludes X-Admin-Token", async () => {
    process.env.ALLOWED_ORIGIN = "https://example.github.io";
    const res = await req("/hives", {
      method: "OPTIONS",
      headers: {
        origin: "https://example.github.io",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type, x-voter-token",
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(
      "https://example.github.io",
    );
    expect(res.headers.get("access-control-allow-methods")).toBe(
      "GET, POST, OPTIONS",
    );
    expect(res.headers.get("access-control-allow-headers")).toBe(
      "Content-Type, X-Voter-Token",
    );
    expect(res.headers.get("access-control-allow-headers")).not.toContain(
      "X-Admin-Token",
    );
    expect(res.headers.get("vary")).toBe("Origin");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const getRes = await get("/hives");
    expect(getRes.headers.get("access-control-allow-origin")).toBeNull();
    const originRes = await req("/hives", {
      headers: { origin: "https://example.github.io" },
    });
    expect(originRes.headers.get("access-control-allow-origin")).toBe(
      "https://example.github.io",
    );
  });

  test("unexpected internal error returns JSON 500", async () => {
    const tmp = createApp(":memory:", { trustedProxyHops: 1 });
    tmp.db.close();
    const res = await tmp.fetch(new Request(BASE + "/hives"), PROXY);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("POST /hives and GET /hives", () => {
  test("publish + list roundtrip assigns id/createdAt/zero votes", async () => {
    const created = await publish({
      name: "  My Blue Hive  ",
      note: "  notes ",
      author: "  beekeeper ",
    });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(created.name).toBe("My Blue Hive");
    expect(created.note).toBe("notes");
    expect(created.author).toBe("beekeeper");
    expect(created.size).toBe(25);
    expect(created.likes).toBe(0);
    expect(created.dislikes).toBe(0);
    expect(created.targetCells).toBeNull();
    expect(created.cells).toEqual(cells("Basic"));

    const res = await get("/hives");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ hives: [{ ...created, yourVote: 0 }] });
  });

  test("normalizes mutation and persists targetCells; gifted is strict boolean", async () => {
    const target = [
      { bee: "Rad", gifted: true, mutation: "Attack" },
      ...cells("Basic", 24),
    ];
    const created = await publish({
      cells: [{ bee: "Basic", mutation: "" }, ...cells("Basic", 24)],
      targetCells: target,
    });
    expect(created.cells[0]).toEqual({
      bee: "Basic",
      gifted: false,
      mutation: null,
    });
    expect(created.targetCells?.[0]).toEqual({
      bee: "Rad",
      gifted: true,
      mutation: "Attack",
    });
    const listed = (await (await get("/hives")).json()).hives[0] as PublicHive;
    expect(listed.targetCells?.[0]).toEqual({
      bee: "Rad",
      gifted: true,
      mutation: "Attack",
    });
    for (const bad of ["false", 1, [], {}]) {
      const res = await post(
        "/hives",
        hiveInput({
          cells: [{ bee: "Basic", gifted: bad }, ...cells("Basic", 24)],
        }),
        nextIp(),
      );
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect((await res.json()).error).toContain("gifted must be a boolean");
    }
  });

  test("null empty slots round-trip in cells and targetCells", async () => {
    const partial = [
      { bee: "Spicy", gifted: true, mutation: "Attack" },
      null,
      ...cells("Basic", 23),
    ];
    const target = [
      null,
      { bee: "Cool", gifted: false, mutation: null },
      ...cells("Basic", 23),
    ];
    const created = await publish({
      name: "Partial Hive",
      note: "has empties",
      author: "Eve",
      cells: partial,
      targetCells: target,
    });
    expect(created.cells).toEqual(partial);
    expect(created.targetCells).toEqual(target);
    const listed = (await (await get("/hives")).json()).hives[0] as PublicHive;
    expect(listed.cells).toEqual(partial);
    expect(listed.targetCells).toEqual(target);
    // Filters ignore null slots without crashing
    expect((await (await get("/hives?bee=Spicy")).json()).hives.length).toBe(1);
    expect((await (await get("/hives?giftedOnly=1")).json()).hives.length).toBe(
      1,
    );
    expect(
      (await (await get("/hives?mutation=Attack")).json()).hives.length,
    ).toBe(1);
    expect((await (await get("/hives?q=Spicy")).json()).hives.length).toBe(1);
    // 1 red vs 0 blue, tolerance 3 -> mixed under canonical rule
    expect((await (await get("/hives?color=mixed")).json()).hives.length).toBe(
      1,
    );
    expect(
      (await (await get("/hives?color=colorless")).json()).hives.length,
    ).toBe(0);
  });

  test("validation failures return 400", async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["missing name", { size: 25, cells: cells("Basic") }],
      ["empty name", hiveInput({ name: "   " })],
      ["long name", hiveInput({ name: "x".repeat(81) })],
      ["long note", hiveInput({ note: "x".repeat(1001) })],
      ["non-string note", hiveInput({ note: 42 })],
      ["long author", hiveInput({ author: "x".repeat(41) })],
      ["bad size", hiveInput({ size: 20 })],
      ["string size", hiveInput({ size: "25" })],
      ["cells wrong length", hiveInput({ cells: cells("Basic", 30) })],
      ["cells not array", hiveInput({ cells: "nope" })],
      ["cell is number", hiveInput({ cells: [42, ...cells("Basic", 24)] })],
      [
        "cell bee not string",
        hiveInput({ cells: [{ bee: 123 }, ...cells("Basic", 24)] }),
      ],
      ["cell empty object", hiveInput({ cells: [{}, ...cells("Basic", 24)] })],
      ["unknown bee", hiveInput({ cells: cells("NotABee") })],
      ["prototype bee", hiveInput({ cells: cells("constructor") })],
      ["empty bee", hiveInput({ cells: cells("") })],
      ["long bee", hiveInput({ cells: cells("x".repeat(41)) })],
      [
        "bad mutation",
        hiveInput({
          cells: [
            { bee: "Basic", mutation: "x".repeat(41) },
            ...cells("Basic", 24),
          ],
        }),
      ],
      [
        "targetCells wrong length",
        hiveInput({ targetCells: cells("Basic", 30) }),
      ],
      ["targetCells unknown bee", hiveInput({ targetCells: cells("NoBee") })],
      [
        "gifted string coercion",
        hiveInput({
          cells: [{ bee: "Basic", gifted: "false" }, ...cells("Basic", 24)],
        }),
      ],
    ];
    for (const [label, body] of cases) {
      const res = await post("/hives", body, nextIp());
      expect(res.status, label).toBe(400);
      const json = await res.json();
      expect(typeof json.error, label).toBe("string");
    }
  });

  test("malformed bodies and size cap return 400 / 413", async () => {
    expect((await post("/hives", "{bad json", nextIp())).status).toBe(400);
    expect((await post("/hives", [1, 2], nextIp())).status).toBe(400);
    expect(
      (
        await req(
          "/hives",
          { method: "POST", headers: { "content-type": "application/json" } },
          nextIp(),
        )
      ).status,
    ).toBe(400);
    const huge = JSON.stringify(hiveInput({ note: "a".repeat(300_000) }));
    const withLength = await req(
      "/hives",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(huge.length),
        },
        body: huge,
      },
      nextIp(),
    );
    expect(withLength.status).toBe(413);
    expect((await withLength.json()).error).toContain("too large");
    // Streaming body without Content-Length still capped by reader
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(300_000)));
        controller.close();
      },
    });
    const streamed = await req(
      "/hives",
      { method: "POST", body: stream, duplex: "half" } as RequestInit,
      nextIp(),
    );
    expect(streamed.status).toBe(413);
  });

  test("slow body is aborted with 408", async () => {
    const slow = makeApp({ bodyTimeoutMs: 30 });
    try {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{"));
        },
      });
      const res = await slow.fetch(
        new Request(BASE + "/hives", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": IP,
          },
          body: stream,
          duplex: "half",
        } as RequestInit),
        PROXY,
      );
      expect(res.status).toBe(408);
      expect((await res.json()).error).toContain("timeout");
    } finally {
      slow.db.close();
    }
  });
});

describe("filters, sort, paging", () => {
  test("size, bee, giftedOnly, mutation, minLikes, q, color", async () => {
    const red = await publish({
      name: "Crimson Red",
      note: "gifted spicy",
      author: "Alice",
      size: 25,
      cells: cells("Spicy", 25, true, "Attack"),
    });
    const blue = await publish({
      name: "Cool Blue",
      note: "no gifts",
      author: "Bob",
      size: 30,
      cells: cells("Cool", 30, false, "Convert Rate"),
    });
    const mixed = await publish({
      name: "Balanced",
      note: "half and half",
      author: "Carol",
      size: 25,
      cells: [...cells("Spicy", 13), ...cells("Cool", 12)],
    });
    const colorless = await publish({
      name: "White Hive",
      note: "basic",
      author: "Dave",
      size: 25,
      cells: cells("Basic", 25),
    });

    expect(ids((await (await get("/hives?size=30")).json()).hives)).toEqual([
      blue.id,
    ]);
    expect(
      ids((await (await get("/hives?size=25&size=30")).json()).hives),
    ).toEqual(ids([red, blue, mixed, colorless]));
    expect(ids((await (await get("/hives?bee=Cool")).json()).hives)).toEqual(
      ids([blue, mixed]),
    );
    expect(
      ids((await (await get("/hives?giftedOnly=1")).json()).hives),
    ).toEqual([red.id]);
    expect(
      ids((await (await get("/hives?mutation=Attack")).json()).hives),
    ).toEqual([red.id]);
    expect(ids((await (await get("/hives?q=ALICE")).json()).hives)).toEqual([
      red.id,
    ]);
    expect(ids((await (await get("/hives?q=gifted")).json()).hives)).toEqual([
      red.id,
    ]);
    expect(ids((await (await get("/hives?q=bob")).json()).hives)).toEqual([
      blue.id,
    ]);
    expect(ids((await (await get("/hives?color=red")).json()).hives)).toEqual([
      red.id,
    ]);
    expect(ids((await (await get("/hives?color=blue")).json()).hives)).toEqual([
      blue.id,
    ]);
    expect(
      ids((await (await get("/hives?color=colorless")).json()).hives),
    ).toEqual([colorless.id]);
    expect(ids((await (await get("/hives?color=white")).json()).hives)).toEqual(
      [colorless.id],
    );
    expect(ids((await (await get("/hives?color=mixed")).json()).hives)).toEqual(
      [mixed.id],
    );
    expect(ids((await (await get("/hives?q=%25")).json()).hives)).toEqual([]);
  });

  test("sort=top uses likes-dislikes then createdAt desc; sort=new uses createdAt desc", async () => {
    const a = await publish({ name: "A" });
    const b = await publish({ name: "B" });
    const c = await publish({ name: "C" });
    // Give A 2 likes, B 1 like + 3 dislikes (net -2), C 1 like (net +1)
    await post(`/hives/${a.id}/vote`, { token: "t1", vote: 1 }, nextIp());
    await post(`/hives/${a.id}/vote`, { token: "t2", vote: 1 }, nextIp());
    await post(`/hives/${b.id}/vote`, { token: "t1", vote: 1 }, nextIp());
    await post(`/hives/${b.id}/vote`, { token: "t2", vote: -1 }, nextIp());
    await post(`/hives/${b.id}/vote`, { token: "t3", vote: -1 }, nextIp());
    await post(`/hives/${c.id}/vote`, { token: "t1", vote: 1 }, nextIp());

    expect(
      (await (await get("/hives?sort=top")).json()).hives.map(
        (h: PublicHive) => h.id,
      ),
    ).toEqual([a.id, c.id, b.id]);
    expect(
      (await (await get("/hives?sort=new")).json()).hives.map(
        (h: PublicHive) => h.id,
      ),
    ).toEqual([c.id, b.id, a.id]);
    expect(
      (await (await get("/hives?minLikes=2")).json()).hives.map(
        (h: PublicHive) => h.id,
      ),
    ).toEqual([a.id]);
    expect(
      (await (await get("/hives?limit=2&offset=1&sort=top")).json()).hives.map(
        (h: PublicHive) => h.id,
      ),
    ).toEqual([c.id, b.id]);
    expect((await (await get("/hives?limit=0")).json()).hives).toEqual([]);
  });

  test("limit clamps to 200 and invalid query params return 400", async () => {
    expect((await get("/hives?limit=9999")).status).toBe(200);
    for (const q of [
      "sort=bad",
      "color=chartreuse",
      "color=constructor",
      "color=__proto__",
      "color=toString",
      "minLikes=-1",
      "offset=-1",
      "limit=abc",
      "limit=999999999999999999999",
      "size=abc",
      "size=" + Array(7).fill("25").join("&size="),
    ]) {
      const res = await get("/hives?" + q);
      expect(res.status, q).toBe(400);
      expect(typeof (await res.json()).error).toBe("string");
    }
  });

  test("q matches bee ids (full or substring) without false positives from mutations", async () => {
    const hive = await publish({
      name: "Unrelated Title",
      note: "nothing here",
      author: "Nobody",
      cells: [
        { bee: "Tadpole", gifted: false, mutation: "Attack" },
        ...cells("Basic", 24),
      ],
    });
    expect(ids((await (await get("/hives?q=Tadpole")).json()).hives)).toEqual([
      hive.id,
    ]);
    expect(ids((await (await get("/hives?q=adpol")).json()).hives)).toEqual([
      hive.id,
    ]);
    expect(ids((await (await get("/hives?q=Attack")).json()).hives)).toEqual(
      [],
    );
  });

  test("SQL paging pushes ORDER BY / LIMIT / OFFSET into SQL", async () => {
    const created: PublicHive[] = [];
    for (let i = 0; i < 12; i++)
      created.push(await publish({ name: "Hive " + i }));
    const page1 = (await (await get("/hives?sort=new&limit=5&offset=0")).json())
      .hives as PublicHive[];
    const page2 = (await (await get("/hives?sort=new&limit=5&offset=5")).json())
      .hives as PublicHive[];
    const page3 = (
      await (await get("/hives?sort=new&limit=5&offset=10")).json()
    ).hives as PublicHive[];
    expect(page1.map((h) => h.id)).toEqual(
      created
        .slice(-5)
        .reverse()
        .map((h) => h.id),
    );
    expect(page2.map((h) => h.id)).toEqual(
      created
        .slice(-10, -5)
        .reverse()
        .map((h) => h.id),
    );
    expect(page3.map((h) => h.id)).toEqual(
      created
        .slice(0, 2)
        .reverse()
        .map((h) => h.id),
    );
    const plan = currentApp().db
      .query(
        "EXPLAIN QUERY PLAN SELECT * FROM hives ORDER BY (likes - dislikes) DESC, created_at DESC, id DESC LIMIT 5 OFFSET 0",
      )
      .all() as Array<{ detail: string }>;
    expect(plan.some((row) => row.detail.includes("idx_hives_top"))).toBe(true);
  });

  test("hiveColor canonical client rule (tolerance = max(2, floor(size * 0.15)))", () => {
    // Old dominant/runner-up-80% expectations for empty/unknown changed to colorless.
    expect(hiveColor([])).toBe("colorless");
    expect(
      hiveColor([{ bee: "UnknownBee", gifted: false, mutation: null }]),
    ).toBe("colorless");
    expect(hiveColor(cells("Basic", 25))).toBe("colorless");
    expect(hiveColor(Array(25).fill(null))).toBe("colorless");
    expect(hiveColor([null, ...cells("Spicy", 24)])).toBe("red");
    expect(hiveColor(cells("Spicy", 25))).toBe("red");
    expect(hiveColor(cells("Cool", 25))).toBe("blue");
    // size=25 -> tolerance 3
    expect(hiveColor([...cells("Spicy", 14), ...cells("Cool", 11)])).toBe(
      "mixed",
    ); // diff 3 == tolerance
    expect(
      hiveColor([
        ...cells("Spicy", 14),
        ...cells("Cool", 10),
        ...cells("Basic", 1),
      ]),
    ).toBe("red"); // diff 4 == tolerance + 1
    expect(
      hiveColor([
        ...cells("Spicy", 10),
        ...cells("Cool", 14),
        ...cells("Basic", 1),
      ]),
    ).toBe("blue"); // symmetric
    // Colorless majority does not make a balanced red/blue hive colorless
    expect(
      hiveColor([
        ...cells("Spicy", 5),
        ...cells("Cool", 4),
        ...cells("Basic", 16),
      ]),
    ).toBe("mixed");
  });
});

describe("POST /hives/:id/vote", () => {
  test("idempotent, switch, retract, independent voters and IPs", async () => {
    const hive = await publish();
    const url = `/hives/${hive.id}/vote`;
    const voterIp = nextIp();
    const vote = (token: string, v: number, ip = voterIp) =>
      post(url, { token, vote: v }, ip);

    expect(await (await vote("alice", 1)).json()).toEqual({
      likes: 1,
      dislikes: 0,
      yourVote: 1,
    });
    expect(await (await vote("alice", 1)).json()).toEqual({
      likes: 1,
      dislikes: 0,
      yourVote: 1,
    });
    expect(await (await vote("bob", -1)).json()).toEqual({
      likes: 1,
      dislikes: 1,
      yourVote: -1,
    });
    expect(await (await vote("alice", -1)).json()).toEqual({
      likes: 0,
      dislikes: 2,
      yourVote: -1,
    });
    expect(await (await vote("alice", 1)).json()).toEqual({
      likes: 1,
      dislikes: 1,
      yourVote: 1,
    });
    expect(await (await vote("alice", 0)).json()).toEqual({
      likes: 0,
      dislikes: 1,
      yourVote: 0,
    });
    expect(await (await vote("alice", 0)).json()).toEqual({
      likes: 0,
      dislikes: 1,
      yourVote: 0,
    });
    // Same token from another IP is a distinct voter
    expect(await (await vote("alice", 1, "203.0.113.99")).json()).toEqual({
      likes: 1,
      dislikes: 1,
      yourVote: 1,
    });

    const row = currentApp().db
      .query("SELECT voter_hash, vote FROM votes")
      .all() as Array<{ voter_hash: string; vote: number }>;
    expect(row.length).toBe(2);
    expect(row.every((r) => /^[0-9a-f]{64}$/.test(r.voter_hash))).toBe(true);
    expect(row.every((r) => r.vote !== 0)).toBe(true);
    const listed = (await (await get("/hives")).json()).hives[0] as PublicHive;
    expect([listed.likes, listed.dislikes]).toEqual([1, 1]);
  });

  test("unknown hive 404 and invalid payload 400", async () => {
    const hive = await publish();
    expect(
      (
        await post(
          "/hives/does-not-exist/vote",
          { token: "t", vote: 1 },
          nextIp(),
        )
      ).status,
    ).toBe(404);
    for (const body of [
      { token: "", vote: 1 },
      { vote: 1 },
      { token: "t", vote: 2 },
      { token: "t", vote: "1" },
      { token: "x".repeat(257), vote: 1 },
    ]) {
      expect(
        (await post(`/hives/${hive.id}/vote`, body, nextIp())).status,
      ).toBe(400);
    }
  });

  test("concurrent votes on the same hive/token never drift counters", async () => {
    const hive = await publish();
    const url = `/hives/${hive.id}/vote`;
    const ip = nextIp();
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        post(url, { token: "same-token", vote: i % 2 === 0 ? 1 : -1 }, ip),
      ),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    const listed = (await (await get("/hives")).json()).hives[0] as PublicHive;
    const voteRows = currentApp().db
      .query("SELECT vote FROM votes WHERE hive_id = ?")
      .all(hive.id) as Array<{ vote: number }>;
    expect(voteRows.length).toBe(1);
    expect(listed.likes + listed.dislikes).toBe(1);
    expect(listed.likes).toBe(voteRows[0]!.vote === 1 ? 1 : 0);
    expect(listed.dislikes).toBe(voteRows[0]!.vote === -1 ? 1 : 0);
  });

  test("delimiter collision between token and IP is avoided", async () => {
    const hive = await publish();
    const url = `/hives/${hive.id}/vote`;
    await post(url, { token: "a|1.2.3.4", vote: 1 }, "5.6.7.8");
    const res = await post(url, { token: "a", vote: -1 }, "1.2.3.4|5.6.7.8");
    expect((await res.json()).yourVote).toBe(-1);
    const listed = (await (await get("/hives")).json()).hives[0] as PublicHive;
    expect([listed.likes, listed.dislikes]).toEqual([1, 1]);
  });
});

describe("DELETE /hives/:id and rate limit", () => {
  test("admin token required; weak/unset ADMIN_TOKEN disables deletion", async () => {
    const hive = await publish();
    expect((await del(`/hives/${hive.id}`, {}, nextIp())).status).toBe(403);
    process.env.ADMIN_TOKEN = "s3cret"; // < 32 chars
    expect(
      (await del(`/hives/${hive.id}`, { "x-admin-token": "s3cret" }, nextIp()))
        .status,
    ).toBe(403);
    process.env.ADMIN_TOKEN = ADMIN;
    expect((await del(`/hives/${hive.id}`, {}, nextIp())).status).toBe(403);
    expect(
      (await del(`/hives/${hive.id}`, { "x-admin-token": "wrong" }, nextIp()))
        .status,
    ).toBe(403);
    expect(
      (
        await del(
          `/hives/${hive.id}`,
          { "x-admin-token": ADMIN.slice(0, -1) },
          nextIp(),
        )
      ).status,
    ).toBe(403);
    await post(`/hives/${hive.id}/vote`, { token: "t", vote: 1 }, nextIp());
    const ok = await del(
      `/hives/${hive.id}`,
      { "x-admin-token": ADMIN },
      nextIp(),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect((await (await get("/hives")).json()).hives).toEqual([]);
    expect(
      (currentApp().db.query("SELECT COUNT(*) AS n FROM votes").get() as { n: number })
        .n,
    ).toBe(0);
    expect(
      (await del(`/hives/${hive.id}`, { "x-admin-token": ADMIN }, nextIp()))
        .status,
    ).toBe(404);
  });

  test("POST rate limit is per IP and returns 429 with Retry-After", async () => {
    const limited = makeApp({ rateLimitMax: 2, rateLimitWindowMs: 60_000 });
    try {
      const call = (ip: string) =>
        limited.fetch(
          new Request(BASE + "/hives", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-forwarded-for": ip,
            },
            body: JSON.stringify(hiveInput()),
          }),
          PROXY,
        );
      expect((await call("192.0.2.55")).status).toBe(200);
      expect((await call("192.0.2.55")).status).toBe(200);
      const blocked = await call("192.0.2.55");
      expect(blocked.status).toBe(429);
      expect((await blocked.json()).error).toContain("Rate limit");
      expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
      expect((await call("192.0.2.56")).status).toBe(200);
    } finally {
      limited.db.close();
    }
  });

  test("publish, vote, GET and DELETE use separate buckets", async () => {
    const limited = makeApp({
      publishRateLimitMax: 1,
      voteRateLimitMax: 2,
      getRateLimitMax: 2,
      deleteRateLimitMax: 1,
    });
    try {
      const ip = "192.0.2.77";
      const call = (path: string, init: RequestInit = {}) =>
        limited.fetch(
          new Request(BASE + path, {
            ...init,
            headers: {
              "x-forwarded-for": ip,
              ...(init.headers as Record<string, string>),
            },
          }),
          PROXY,
        );
      const created = await call("/hives", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(hiveInput()),
      });
      expect(created.status).toBe(200);
      const hive = (await created.json()).hive as PublicHive;
      expect(
        (
          await call("/hives", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(hiveInput()),
          })
        ).status,
      ).toBe(429);
      // Vote bucket is independent
      expect(
        (
          await call(`/hives/${hive.id}/vote`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ token: "t", vote: 1 }),
          })
        ).status,
      ).toBe(200);
      // GET bucket is independent
      expect((await call("/hives")).status).toBe(200);
      expect((await call("/hives")).status).toBe(200);
      const getBlocked = await call("/hives");
      expect(getBlocked.status).toBe(429);
      expect(Number(getBlocked.headers.get("retry-after"))).toBeGreaterThan(0);
      // DELETE bucket throttles admin brute force
      process.env.ADMIN_TOKEN = ADMIN;
      expect(
        (
          await call(`/hives/${hive.id}`, {
            method: "DELETE",
            headers: { "x-admin-token": "wrong" },
          })
        ).status,
      ).toBe(403);
      const delBlocked = await call(`/hives/${hive.id}`, {
        method: "DELETE",
        headers: { "x-admin-token": ADMIN },
      });
      expect(delBlocked.status).toBe(429);
      expect(Number(delBlocked.headers.get("retry-after"))).toBeGreaterThan(0);
    } finally {
      limited.db.close();
    }
  });

  test("rate limiter evicts stale buckets and enforces hard cap", async () => {
    const limited = makeApp({ rateLimitMax: 1, maxRateBuckets: 3 });
    try {
      const call = (ip: string) =>
        limited.fetch(
          new Request(BASE + "/hives", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-forwarded-for": ip,
            },
            body: JSON.stringify(hiveInput()),
          }),
          PROXY,
        );
      for (let i = 1; i <= 20; i++) {
        expect((await call(`192.0.2.${i}`)).status).toBe(200);
      }
      // First IP was evicted from the bounded map, so it can publish again.
      expect((await call("192.0.2.1")).status).toBe(200);
    } finally {
      limited.db.close();
    }
  });

  test("publish quota and catalog cap return 429 with Retry-After", async () => {
    const limited = makeApp({ publishQuotaPerDay: 2, maxHives: 3 });
    try {
      const ip = "192.0.2.99";
      const call = () =>
        limited.fetch(
          new Request(BASE + "/hives", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-forwarded-for": ip,
            },
            body: JSON.stringify(hiveInput()),
          }),
          PROXY,
        );
      expect((await call()).status).toBe(200);
      expect((await call()).status).toBe(200);
      const quota = await call();
      expect(quota.status).toBe(429);
      expect((await quota.json()).error).toContain("quota");
      expect(Number(quota.headers.get("retry-after"))).toBeGreaterThan(0);
      // Other IP can publish until catalog cap
      const other = () =>
        limited.fetch(
          new Request(BASE + "/hives", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-forwarded-for": "192.0.2.100",
            },
            body: JSON.stringify(hiveInput()),
          }),
          PROXY,
        );
      expect((await other()).status).toBe(200);
      const full = await other();
      expect(full.status).toBe(429);
      expect((await full.json()).error).toContain("full");
    } finally {
      limited.db.close();
    }
  });
});

describe("QR-38: yourVote on GET /hives", () => {
  test("returns 0 without token and per-voter vote with X-Voter-Token", async () => {
    const hive = await publish();
    const url = `/hives/${hive.id}/vote`;
    await post(url, { token: "alice", vote: 1 }, IP);
    await post(url, { token: "bob", vote: -1 }, IP);

    const anon = (await (await get("/hives")).json()).hives as PublicHive[];
    expect(anon[0]!.yourVote).toBe(0);
    const withAlice = await req("/hives", {
      headers: { "x-voter-token": "alice" },
    });
    expect((await withAlice.json()).hives[0].yourVote).toBe(1);
    const withBob = await req("/hives", {
      headers: { "x-voter-token": "bob" },
    });
    expect((await withBob.json()).hives[0].yourVote).toBe(-1);
    const withCarol = await req("/hives", {
      headers: { "x-voter-token": "carol" },
    });
    expect((await withCarol.json()).hives[0].yourVote).toBe(0);
  });

  test("invalid X-Voter-Token returns 400 with {error}", async () => {
    for (const token of ["", "x".repeat(257)]) {
      const res = await req("/hives", { headers: { "x-voter-token": token } });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("token");
    }
  });
});

describe("QR-49: security negatives", () => {
  test("XFF spoofing cannot bypass rate limit or voter identity", async () => {
    const limited = makeApp({ rateLimitMax: 1, trustedProxyHops: 1 });
    try {
      const call = (xff: string) =>
        limited.fetch(
          new Request(BASE + "/hives", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-forwarded-for": xff,
            },
            body: JSON.stringify(hiveInput()),
          }),
          PROXY,
        );
      expect((await call("203.0.113.1")).status).toBe(200);
      // Spoofed leftmost entry is ignored: rightmost trusted hop is 203.0.113.1.
      expect((await call("1.2.3.4, 203.0.113.1")).status).toBe(429);
      expect((await call("5.6.7.8, 203.0.113.1")).status).toBe(429);
      // Garbage XFF fails closed to peer (127.0.0.1), a separate bucket.
      expect((await call("not-an-ip")).status).toBe(200);
    } finally {
      limited.db.close();
    }
  });

  test("trustedProxyHops=0 ignores XFF; missing XFF falls back to peer", async () => {
    const noProxy = makeApp({ rateLimitMax: 1, trustedProxyHops: 0 });
    try {
      const call = (xff?: string) =>
        noProxy.fetch(
          new Request(BASE + "/hives", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(xff ? { "x-forwarded-for": xff } : {}),
            },
            body: JSON.stringify(hiveInput()),
          }),
          PROXY,
        );
      expect((await call("203.0.113.1")).status).toBe(200);
      expect((await call("203.0.113.2")).status).toBe(429);
      expect((await call()).status).toBe(429);
    } finally {
      noProxy.db.close();
    }
    const withProxy = makeApp({ trustedProxyHops: 1 });
    try {
      const created = await withProxy.fetch(
        new Request(BASE + "/hives", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(hiveInput()),
        }),
        PROXY,
      );
      expect(created.status).toBe(200);
      const hive = (await created.json()).hive as PublicHive;
      const vote = await withProxy.fetch(
        new Request(BASE + `/hives/${hive.id}/vote`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: "t", vote: 1 }),
        }),
        PROXY,
      );
      expect(vote.status).toBe(200);
      const listed = await withProxy.fetch(new Request(BASE + "/hives"), PROXY);
      expect((await listed.json()).hives[0].yourVote).toBe(0);
      const withToken = await withProxy.fetch(
        new Request(BASE + "/hives", { headers: { "x-voter-token": "t" } }),
        PROXY,
      );
      expect((await withToken.json()).hives[0].yourVote).toBe(1);
    } finally {
      withProxy.db.close();
    }
  });

  test("multi-hop XFF trust strips spoofed prefix", async () => {
    const multi = makeApp({ trustedProxyHops: 2, rateLimitMax: 1 });
    try {
      const call = (xff: string) =>
        multi.fetch(
          new Request(BASE + "/hives", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-forwarded-for": xff,
            },
            body: JSON.stringify(hiveInput()),
          }),
          PROXY,
        );
      expect((await call("203.0.113.7, 198.51.100.2")).status).toBe(200);
      expect((await call("1.2.3.4, 203.0.113.7, 198.51.100.2")).status).toBe(
        429,
      );
      expect((await call("203.0.113.7")).status).toBe(200); // too few hops -> peer
    } finally {
      multi.db.close();
    }
  });

  test("CORS fails closed in production; wildcard is dev-only", async () => {
    process.env.NODE_ENV = "production";
    process.env.ALLOWED_ORIGIN = "*";
    const res = await get("/health");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const preflight = await req("/hives", {
      method: "OPTIONS",
      headers: {
        origin: "https://evil.example",
        "access-control-request-method": "POST",
      },
    });
    expect(preflight.status).toBe(403);
    expect(preflight.headers.get("access-control-allow-origin")).toBeNull();

    process.env.ALLOWED_ORIGIN = "https://good.example, https://also.example";
    const allowed = await req("/hives", {
      method: "OPTIONS",
      headers: {
        origin: "https://good.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type, x-voter-token",
      },
    });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("access-control-allow-origin")).toBe(
      "https://good.example",
    );
    const badOrigin = await req("/hives", {
      method: "OPTIONS",
      headers: {
        origin: "https://evil.example",
        "access-control-request-method": "POST",
      },
    });
    expect(badOrigin.status).toBe(403);
    const badMethod = await req("/hives", {
      method: "OPTIONS",
      headers: {
        origin: "https://good.example",
        "access-control-request-method": "DELETE",
      },
    });
    expect(badMethod.status).toBe(403);
    const badHeader = await req("/hives", {
      method: "OPTIONS",
      headers: {
        origin: "https://good.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "x-admin-token",
      },
    });
    expect(badHeader.status).toBe(403);

    delete process.env.NODE_ENV;
    process.env.ALLOWED_ORIGIN = "*";
    const dev = await get("/health");
    expect(dev.headers.get("access-control-allow-origin")).toBe("*");
    expect(dev.headers.get("access-control-allow-headers")).not.toContain(
      "X-Admin-Token",
    );
  });

  test("SQLi payloads and LIKE wildcards are inert", async () => {
    const hive = await publish({ name: "Safe hive" });
    const payloads = [
      "' OR 1=1 --",
      "%25",
      "_",
      "\\",
      "25); DROP TABLE hives; --",
    ];
    for (const q of payloads) {
      const res = await get("/hives?q=" + encodeURIComponent(q));
      expect(res.status, q).toBe(200);
      expect((await res.json()).hives).toEqual([]);
    }
    const badSize = await get(
      "/hives?size=" + encodeURIComponent("25); DROP TABLE hives; --"),
    );
    expect(badSize.status).toBe(400);
    expect(
      (await (await get("/hives")).json()).hives.map((h: PublicHive) => h.id),
    ).toEqual([hive.id]);
  });

  test("malformed percent-encoding returns 400, not 500", async () => {
    const hive = await publish();
    const badVote = await post(
      `/hives/%E0%A4%A/vote`,
      { token: "t", vote: 1 },
      nextIp(),
    );
    expect(badVote.status).toBe(400);
    expect((await badVote.json()).error).toBe("Invalid URL encoding");
    process.env.ADMIN_TOKEN = ADMIN;
    const badDelete = await del(
      `/hives/%E0%A4%A`,
      { "x-admin-token": ADMIN },
      nextIp(),
    );
    expect(badDelete.status).toBe(400);
    expect((await badDelete.json()).error).toBe("Invalid URL encoding");
    expect((await (await get("/hives")).json()).hives[0].id).toBe(hive.id);
  });

  test("canonical color is derived from cells, not client stats", async () => {
    const red = await publish({
      cells: cells("Spicy", 25),
      stats: { redCount: 0, blueCount: 25 },
    });
    expect(
      (await (await get("/hives?color=red")).json()).hives.map(
        (h: PublicHive) => h.id,
      ),
    ).toEqual([red.id]);
    expect((await (await get("/hives?color=blue")).json()).hives).toEqual([]);
    const stored = currentApp().db
      .query("SELECT color FROM hives WHERE id = ?")
      .get(red.id) as { color: string };
    expect(stored.color).toBe("red");
  });

  test("pre-existing DB without color column is migrated safely", async () => {
    const path = join(tmpdir(), `hives-migration-${crypto.randomUUID()}.db`);
    const legacy = new (await import("bun:sqlite")).Database(path);
    try {
      legacy.exec(`
        CREATE TABLE hives (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
          author TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL,
          cells_json TEXT NOT NULL, target_json TEXT,
          likes INTEGER NOT NULL DEFAULT 0, dislikes INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
      `);
      legacy
        .query(
          "INSERT INTO hives (id, name, size, cells_json, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          "legacy-1",
          "Legacy red",
          25,
          JSON.stringify(cells("Spicy", 25)),
          "2026-01-01T00:00:00.000Z",
        );
      legacy.close();
      const migrated = createApp(path, { trustedProxyHops: 1 });
      try {
        expect(
          (
            await (
              await migrated.fetch(
                new Request(BASE + "/hives?color=red"),
                PROXY,
              )
            ).json()
          ).hives.length,
        ).toBe(1);
        expect(
          (
            await (
              await migrated.fetch(
                new Request(BASE + "/hives?color=blue"),
                PROXY,
              )
            ).json()
          ).hives,
        ).toEqual([]);
      } finally {
        migrated.db.close();
      }
    } finally {
      await Bun.file(path)
        .unlink()
        .catch(() => {});
      await Bun.file(path + "-wal")
        .unlink()
        .catch(() => {});
      await Bun.file(path + "-shm")
        .unlink()
        .catch(() => {});
    }
  });
});
