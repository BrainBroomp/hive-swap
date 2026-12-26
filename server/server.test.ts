import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  createApp,
  hiveColor,
  type App,
  type CellData,
  type PublicHive,
} from "./server.ts";

const BASE = "http://localhost";
const IP = "203.0.113.7";

let app: App;
let ipCounter = 0;

function nextIp(): string {
  ipCounter += 1;
  return `198.51.100.${(ipCounter % 250) + 1}`;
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

function req(path: string, init: RequestInit = {}, ip = IP): Promise<Response> {
  return app.fetch(
    new Request(BASE + path, {
      ...init,
      headers: {
        "x-forwarded-for": ip,
        ...(init.headers as Record<string, string> | undefined),
      },
    }),
  );
}

function get(path: string, ip = IP): Promise<Response> {
  return req(path, { method: "GET" }, ip);
}

function post(
  path: string,
  body: unknown,
  ip = IP,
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
): Promise<Response> {
  return req(path, { method: "DELETE", headers });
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

const savedEnv = {
  ADMIN_TOKEN: process.env.ADMIN_TOKEN,
  ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN,
};

beforeEach(() => {
  delete process.env.ADMIN_TOKEN;
  delete process.env.ALLOWED_ORIGIN;
  app = createApp(":memory:");
});

afterEach(() => {
  app.db.close();
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("health, routing, CORS", () => {
  test("GET /health returns ok:true with default CORS", async () => {
    const res = await get("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-methods")).toBe(
      "GET, POST, DELETE, OPTIONS",
    );
    expect(res.headers.get("access-control-allow-headers")).toBe(
      "Content-Type, X-Admin-Token",
    );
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

  test("OPTIONS preflight honours ALLOWED_ORIGIN", async () => {
    process.env.ALLOWED_ORIGIN = "https://example.github.io";
    const res = await req("/hives", { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(
      "https://example.github.io",
    );
    expect(res.headers.get("access-control-allow-methods")).toContain("DELETE");
    expect(res.headers.get("access-control-allow-headers")).toContain(
      "X-Admin-Token",
    );
    const getRes = await get("/hives");
    expect(getRes.headers.get("access-control-allow-origin")).toBe(
      "https://example.github.io",
    );
  });

  test("unexpected internal error returns JSON 500", async () => {
    const tmp = createApp(":memory:");
    tmp.db.close();
    const res = await tmp.fetch(new Request(BASE + "/hives"));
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
    expect(await res.json()).toEqual({ hives: [created] });
  });

  test("normalizes gifted/mutation and persists targetCells", async () => {
    const target = [
      { bee: "Rad", gifted: 1, mutation: "Attack" },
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
      "minLikes=-1",
      "offset=-1",
      "limit=abc",
      "size=abc",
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

    const row = app.db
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
    ]) {
      expect(
        (await post(`/hives/${hive.id}/vote`, body, nextIp())).status,
      ).toBe(400);
    }
  });
});

describe("DELETE /hives/:id and rate limit", () => {
  test("admin token required; unset ADMIN_TOKEN disables deletion", async () => {
    const hive = await publish();
    expect((await del(`/hives/${hive.id}`)).status).toBe(403);
    process.env.ADMIN_TOKEN = "s3cret";
    expect((await del(`/hives/${hive.id}`)).status).toBe(403);
    expect(
      (await del(`/hives/${hive.id}`, { "x-admin-token": "wrong" })).status,
    ).toBe(403);
    await post(`/hives/${hive.id}/vote`, { token: "t", vote: 1 }, nextIp());
    const ok = await del(`/hives/${hive.id}`, { "x-admin-token": "s3cret" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect((await (await get("/hives")).json()).hives).toEqual([]);
    expect(
      (app.db.query("SELECT COUNT(*) AS n FROM votes").get() as { n: number })
        .n,
    ).toBe(0);
    expect(
      (await del(`/hives/${hive.id}`, { "x-admin-token": "s3cret" })).status,
    ).toBe(404);
  });

  test("POST rate limit is per IP and returns 429", async () => {
    const limited = createApp(":memory:", {
      rateLimitMax: 2,
      rateLimitWindowMs: 60_000,
    });
    try {
      const call = () =>
        limited.fetch(
          new Request(BASE + "/hives", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-forwarded-for": "192.0.2.55",
            },
            body: JSON.stringify(hiveInput()),
          }),
        );
      expect((await call()).status).toBe(200);
      expect((await call()).status).toBe(200);
      const blocked = await call();
      expect(blocked.status).toBe(429);
      expect((await blocked.json()).error).toContain("Rate limit");
      const otherIp = await limited.fetch(
        new Request(BASE + "/hives", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "192.0.2.56",
          },
          body: JSON.stringify(hiveInput()),
        }),
      );
      expect(otherIp.status).toBe(200);
    } finally {
      limited.db.close();
    }
  });
});
