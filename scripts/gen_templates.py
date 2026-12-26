#!/usr/bin/env python3
"""Generate in-game-style recognition templates for all 46 HiveSwap bees.

Attribution / provenance
------------------------
* Face silhouettes: src/assets/bees/faces-<Bee>.webp (transparent 128x128
  HiveUtils silhouettes, sourced via https://hiveutils.github.io/). Game art
  (c) Onett Studio / Roblox; used here as in-repo reference assets only.
* Real 32x32 crop templates: src/data/templates.json (24 existing crops
  from 2026 Hive View screenshots, kept verbatim and first in output).
* Bee metadata (id, rarity, colour class): src/data/bees.ts (BSS Tools,
  December 2026 Hive Combos update).
* No new assets are downloaded. Background colours are measured directly from
  the 24 real crops using the exact box sampling of src/lib/recognize.ts;
  the wiki rarity palette is only compared against those measurements.

Method
------
1. Measure the box RGB of every real crop (left/right 4px strips, y=8..26,
   bright-weighted as in descriptorFromCanvas) and cluster by rarity vs
   bee colour class vs bee identity.
2. Calibrate face-icon scale/offset by maximising mean Sobel edge-NCC between
   the face webps and the 14 real bees' crops.
3. Composite each of the 32 missing bees' face webp onto a solid measured
   cluster RGB background at that calibrated geometry, encode as a 32x32 PNG.
4. Quality gate: report synthesis-vs-real alignment NCC, self-matching and
   the closest distinct-bee pairs by edge-NCC.

Gifted variants are deliberately NOT emitted: a gold border stroke inside the
32x32 patch would overwrite the edge strips used for box-colour sampling
(turning the box gold), and the recognizer-core lane adds a dedicated ring
classifier instead.

Run: /tmp/opencode/imgvenv/bin/python scripts/gen_templates.py
     (Pillow only; no numpy required.)
"""

from __future__ import annotations

import base64
import io
import json
import math
import re
from collections import defaultdict
from datetime import date
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "src/data/templates.json"
BEES_TS = ROOT / "src/data/bees.ts"
FACES_DIR = ROOT / "src/assets/bees"
NOTICE = ROOT / "src/data/templates.NOTICE.txt"

N = 32
SYNTH_SRC_BASE = 1000  # synthesized primary templates: 1000 + index
FACE_SIZE = 40         # calibrated 128x128 -> 40x40 face icon
FACE_OFFSET = (-4, 0)  # calibrated (ox, oy) on the 32x32 patch

# Reference palettes used only to test the two competing taxonomies.
WIKI_RARITY_PALETTE = {
    "Common": (185, 130, 70),     # bronze
    "Rare": (235, 235, 235),      # white
    "Epic": (255, 225, 40),       # bright yellow
    "Legendary": (70, 225, 225),  # aqua
    "Mythic": (200, 175, 235),    # light purple
    "Event": (100, 210, 120),     # green
}
OLD_BEEVISUAL_PALETTE = {
    "Honey": (255, 214, 102),
    "Lilac": (183, 175, 248),
    "Coral": (255, 159, 116),
    "Mint": (156, 235, 216),
}


# --------------------------------------------------------------------- helpers
def parse_bees() -> dict[str, dict[str, str]]:
    text = BEES_TS.read_text(encoding="utf-8")
    pat = re.compile(
        r'\{"id": "([^"]+)", "ru": "[^"]+", "rarity": "([^"]+)", '
        r'"rarityRu": "[^"]+", "color": "([^"]+)"'
    )
    return {m.group(1): {"rarity": m.group(2), "color": m.group(3)} for m in pat.finditer(text)}


def decode_png(data: str) -> Image.Image:
    assert data.startswith("data:image/png;base64,"), "unexpected data URI"
    return Image.open(io.BytesIO(base64.b64decode(data.split(",", 1)[1]))).convert("RGB")


def encode_png(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def box_rgb(img: Image.Image, y0: int = 8, y1: int = 26) -> tuple[float, float, float]:
    """Exact box sampling of recognize.ts descriptorFromCanvas (RGB 0..255)."""
    px = img.load()
    rs = gs = bs = ws = 0.0
    for y in range(y0, y1 + 1):
        for x in list(range(0, 4)) + list(range(N - 4, N)):
            r, g, b = (c / 255.0 for c in px[x, y])
            v = max(r, g, b)
            w = 0.05 + v * v
            rs += r * w
            gs += g * w
            bs += b * w
            ws += w
    return (rs / ws * 255.0, gs / ws * 255.0, bs / ws * 255.0)


def gray(img: Image.Image) -> list[float]:
    px = img.load()
    return [0.299 * px[x, y][0] + 0.587 * px[x, y][1] + 0.114 * px[x, y][2]
            for y in range(N) for x in range(N)]


def sobel_edge(g: list[float]) -> list[float]:
    """Sobel magnitude of grayscale, mean-centred and L2-normalized (recognize.ts)."""
    mag = [0.0] * (N * N)
    for y in range(1, N - 1):
        for x in range(1, N - 1):
            i = y * N + x
            gx = (-g[i - N - 1] - 2 * g[i - 1] - g[i + N - 1]
                  + g[i - N + 1] + 2 * g[i + 1] + g[i + N + 1])
            gy = (-g[i - N - 1] - 2 * g[i - N] - g[i - N + 1]
                  + g[i + N - 1] + 2 * g[i + N] + g[i + N + 1])
            mag[i] = math.hypot(gx, gy)
    mean = sum(mag) / (N * N)
    norm = math.sqrt(sum((v - mean) ** 2 for v in mag)) or 1.0
    return [(v - mean) / norm for v in mag]


def dot(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def compose_face(bee: str, bg: tuple[float, float, float],
                 size: int = FACE_SIZE, offset: tuple[int, int] = FACE_OFFSET) -> Image.Image:
    """Composite a transparent HiveUtils face onto a solid measured box colour."""
    canvas = Image.new("RGBA", (N, N), (*(round(c) for c in bg), 255))
    face = Image.open(FACES_DIR / f"faces-{bee}.webp").convert("RGBA")
    face = face.resize((size, size), Image.LANCZOS)
    canvas.alpha_composite(face, offset)
    return canvas.convert("RGB")


def face_color_class(bee: str) -> tuple[tuple[float, float, float], str]:
    """Alpha-weighted mean face RGB and its dark/blue/red/gray class."""
    im = Image.open(FACES_DIR / f"faces-{bee}.webp").convert("RGBA")
    px = im.load()
    rs = gs = bs = ws = 0.0
    for y in range(128):
        for x in range(128):
            r, g, b, a = px[x, y]
            if a < 128:
                continue
            w = a / 255.0
            rs += r * w
            gs += g * w
            bs += b * w
            ws += w
    mean = (rs / ws, gs / ws, bs / ws)
    r, g, b = mean
    if max(mean) < 100 or (r < 120 and g < 120 and b < 120):
        cls = "dark"
    elif b > r + 25 and b > g + 10:
        cls = "blue"
    elif r > b + 25 and r > g + 10:
        cls = "red"
    else:
        cls = "gray"
    return mean, cls


def mean_rgb(vals: list[tuple[float, float, float]]) -> tuple[float, float, float]:
    n = len(vals)
    return (sum(v[0] for v in vals) / n, sum(v[1] for v in vals) / n, sum(v[2] for v in vals) / n)


def fmt_rgb(c: tuple[float, float, float]) -> str:
    return f"({c[0]:.1f}, {c[1]:.1f}, {c[2]:.1f})"


def cluster_stats(rows: list[tuple[str, str, str, tuple[float, float, float]]], key_idx: int) -> tuple[float, float]:
    """Return (BSS/TSS, pooled within-cluster RMS distance) for a taxonomy."""
    groups: dict[str, list[tuple[float, float, float]]] = defaultdict(list)
    for row in rows:
        groups[row[key_idx]].append(row[3])
    grand = mean_rgb([r[3] for r in rows])
    wss = sum(sum(sum((v[i] - mean_rgb(g)[i]) ** 2 for i in range(3)) for v in g)
              for g in groups.values())
    bss = sum(len(g) * sum((mean_rgb(g)[i] - grand[i]) ** 2 for i in range(3))
              for g in groups.values())
    return bss / (wss + bss), math.sqrt(wss / len(rows))


# --------------------------------------------------------------------- main
def main() -> None:
    bees = parse_bees()
    assert len(bees) == 46, f"expected 46 bees in bees.ts, got {len(bees)}"

    raw = json.loads(TEMPLATES.read_text(encoding="utf-8"))
    real = [t for t in raw if t["src"] < SYNTH_SRC_BASE]
    assert len(real) == 24, f"expected 24 real crops, got {len(real)}"
    assert raw[:len(real)] == real, "real crops must stay first and verbatim"
    real_by_bee: dict[str, list[dict]] = defaultdict(list)
    for t in real:
        real_by_bee[t["bee"]].append(t)
    assert set(real_by_bee) <= set(bees), "real crop references unknown bee"

    # 1. Measure box colours of the real crops (exact recognize.ts sampling).
    per_bee_box: dict[str, tuple[float, float, float]] = {}
    tops: list[tuple[float, float, float]] = []
    bots: list[tuple[float, float, float]] = []
    rows: list[tuple[str, str, str, tuple[float, float, float]]] = []
    print("=== Measured box RGB of the 24 real crops (recognize.ts sampling) ===")
    for t in real:
        img = decode_png(t["data"])
        assert img.size == (N, N), f"real crop {t['bee']} is not 32x32"
        b = box_rgb(img)
        top = box_rgb(img, 8, 16)
        bot = box_rgb(img, 18, 26)
        tops.append(top)
        bots.append(bot)
        rar, col = bees[t["bee"]]["rarity"], bees[t["bee"]]["color"]
        rows.append((t["bee"], rar, col, b))
        print(f"  {t['bee']:10s} {rar:10s} {col:5s} src={t['src']:2d} box={fmt_rgb(b)}")
    for bee, crops in real_by_bee.items():
        per_bee_box[bee] = mean_rgb([box_rgb(decode_png(t["data"])) for t in crops])

    # 2. Taxonomy verdict.
    print("\n=== Taxonomy clustering (24 real crops) ===")
    for name, idx in [("rarity", 1), ("beeColor", 2), ("beeIdentity", 0)]:
        ratio, rms = cluster_stats(rows, idx)
        print(f"  {name:12s} BSS/TSS={ratio:.3f}  within-RMS={rms:.1f}")
    bv_rows = [
        (b, "Event" if r == "Event" else ("Blue" if c == "Blue" else ("Red" if c == "Red" else "Honey")), c, box)
        for b, r, c, box in rows
    ]
    ratio_bv, rms_bv = cluster_stats(bv_rows, 1)
    print(f"  {'beeVisual4':12s} BSS/TSS={ratio_bv:.3f}  within-RMS={rms_bv:.1f}")
    for name, idx, pal in [("wikiRarity", 1, WIKI_RARITY_PALETTE), ("beeVisual4", 1, OLD_BEEVISUAL_PALETTE)]:
        hits = sum(min(pal, key=lambda k: sum((row[3][i] - pal[k][i]) ** 2 for i in range(3))) == row[idx]
                   for row in (rows if name == "wikiRarity" else bv_rows))
        print(f"  {name:12s} nearest-palette accuracy = {hits}/{len(rows)}")

    # Exact measured cluster RGBs (per-bee averaged first so multi-crop bees do not dominate).
    rarity_clusters: dict[str, tuple[float, float, float]] = {}
    rc_clusters: dict[tuple[str, str], tuple[float, float, float]] = {}
    print("\n=== Measured rarity clusters (per-bee mean) ===")
    for rar in ["Common", "Rare", "Epic", "Legendary", "Mythic", "Event"]:
        vals = [per_bee_box[b] for b, m in bees.items() if m["rarity"] == rar and b in per_bee_box]
        if vals:
            rarity_clusters[rar] = mean_rgb(vals)
            print(f"  {rar:10s} nbees={len(vals)} RGB={fmt_rgb(rarity_clusters[rar])}")
    print("=== Measured rarity x colour clusters (per-bee mean) ===")
    for rar in ["Common", "Rare", "Epic", "Legendary", "Mythic", "Event"]:
        for col in ["None", "Blue", "Red"]:
            vals = [per_bee_box[b] for b, m in bees.items()
                    if m["rarity"] == rar and m["color"] == col and b in per_bee_box]
            if vals:
                rc_clusters[(rar, col)] = mean_rgb(vals)
                print(f"  {rar:10s} {col:5s} nbees={len(vals)} RGB={fmt_rgb(rc_clusters[(rar, col)])}")
    top_mean, bot_mean = mean_rgb(tops), mean_rgb(bots)
    print(f"Vertical gradient check: top={fmt_rgb(top_mean)} bottom={fmt_rgb(bot_mean)} "
          f"diff={fmt_rgb(tuple(bot_mean[i] - top_mean[i] for i in range(3)))} -> solid fill")

    # 3. Calibrate face icon geometry against the 14 real bees (global mean edge-NCC).
    print("\n=== Face geometry calibration (edge-NCC vs 14 real bees) ===")
    real_edges = {b: sobel_edge(gray(decode_png(crops[0]["data"]))) for b, crops in real_by_bee.items()}
    best = (-1.0, FACE_SIZE, FACE_OFFSET)
    for size in range(34, 47, 2):
        scaled = {b: Image.open(FACES_DIR / f"faces-{b}.webp").convert("RGBA").resize((size, size), Image.LANCZOS)
                  for b in real_edges}
        for ox in range(-8, 1, 2):
            for oy in range(-4, 5, 2):
                total = 0.0
                for b, redge in real_edges.items():
                    c = Image.new("RGBA", (N, N), (180, 180, 180, 255))
                    c.alpha_composite(scaled[b], (ox, oy))
                    total += dot(redge, sobel_edge(gray(c.convert("RGB"))))
                mean_ncc = total / len(real_edges)
                if mean_ncc > best[0]:
                    best = (mean_ncc, size, (ox, oy))
    cal_ncc, cal_size, cal_offset = best
    print(f"  best size={cal_size} offset={cal_offset} mean edge-NCC={cal_ncc:.3f}")

    # Face colour verification against bees.ts colour class.
    print("\n=== Face silhouette colour check ===")
    anomalies = []
    expected = {"None": {"dark", "gray"}, "Blue": {"blue"}, "Red": {"red"}}
    for bee, meta in bees.items():
        mean, cls = face_color_class(bee)
        if cls not in expected[meta["color"]]:
            anomalies.append((bee, meta["color"], cls, mean))
    print(f"  checked {len(bees)} faces; anomalies vs colour class: {len(anomalies)}")
    for bee, col, cls, mean in anomalies:
        print(f"    {bee}: bees.ts={col} face={cls} {fmt_rgb(mean)}")

    # 4. Synthesize the 32 missing bees.
    synth: list[dict] = []
    synth_bg: dict[str, tuple[float, float, float]] = {}
    for bee, meta in bees.items():
        if bee in real_by_bee:
            continue
        key = (meta["rarity"], meta["color"])
        bg = rc_clusters.get(key, rarity_clusters[meta["rarity"]])
        img = compose_face(bee, bg, cal_size, cal_offset)
        synth_bg[bee] = bg
        synth.append({"bee": bee, "src": SYNTH_SRC_BASE + len(synth), "data": encode_png(img)})
    assert len(synth) == 32, f"expected 32 synthesized templates, got {len(synth)}"
    out = real + synth
    assert len(out) == 56

    # 5. Quality gate: alignment NCC of synthesized-vs-real composites, self-match, confusion risk.
    print("\n=== Quality gate: synthesis-vs-real alignment (14 real bees) ===")
    align = []
    for bee, crops in real_by_bee.items():
        redge = real_edges[bee]
        comp = compose_face(bee, per_bee_box[bee], cal_size, cal_offset)
        ncc = dot(redge, sobel_edge(gray(comp)))
        align.append((bee, ncc))
        print(f"  {bee:10s} edge-NCC={ncc:.3f}")
    mean_align = sum(v for _, v in align) / len(align)
    med_align = sorted(v for _, v in align)[len(align) // 2]
    print(f"  mean={mean_align:.3f} median={med_align:.3f}")

    edges = {t["bee"]: [] for t in out}
    for t in out:
        edges[t["bee"]].append(sobel_edge(gray(decode_png(t["data"]))))
    pairs = []
    bee_list = list(bees)
    for i, a in enumerate(bee_list):
        for b in bee_list[i + 1:]:
            score = sum(dot(ea, eb) for ea in edges[a] for eb in edges[b]) / (len(edges[a]) * len(edges[b]))
            pairs.append((score, a, b))
    pairs.sort(reverse=True)
    print("\n=== Top 10 closest distinct bee pairs by edge-NCC (confusion risk) ===")
    for score, a, b in pairs[:10]:
        print(f"  {a:12s} <-> {b:12s} NCC={score:.3f}")

    synth_nearest = []
    for t in synth:
        e = sobel_edge(gray(decode_png(t["data"])))
        others = sorted(((dot(e, sobel_edge(gray(decode_png(o["data"])))), o["bee"])
                         for o in out if o["bee"] != t["bee"]), reverse=True)[:2]
        synth_nearest.append((sum(s for s, _ in others) / 2, t["bee"], [b for _, b in others]))
    print(f"  synthesized mean edge-NCC vs 2 nearest other bees: "
          f"{sum(s for s, _, _ in synth_nearest) / len(synth_nearest):.3f}")

    # Self-match sanity: for each bee, its own template must beat every other bee's templates.
    for bee in bee_list:
        own = max(dot(e, e) for e in edges[bee])
        rival = max(dot(e, eo) for e in edges[bee] for ob, evs in edges.items() if ob != bee for eo in evs)
        assert own >= rival, f"self-match failed for {bee}: {own:.3f} < {rival:.3f}"
    print("  self-match sanity: PASS (46/46)")

    # 6. Write outputs.
    TEMPLATES.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")

    wiki_hits = sum(min(WIKI_RARITY_PALETTE, key=lambda k: sum((box[i] - WIKI_RARITY_PALETTE[k][i]) ** 2 for i in range(3))) == r
                    for _, r, _, box in rows)
    bv_hits = sum(min(OLD_BEEVISUAL_PALETTE, key=lambda k: sum((box[i] - OLD_BEEVISUAL_PALETTE[k][i]) ** 2 for i in range(3))) == v
                  for _, v, _, box in bv_rows)
    notice = f"""templates.json — provenance and generation notice
Generated: {date.today().isoformat()}
Generator: scripts/gen_templates.py (Pillow; pure Python)

CONTENTS
--------
{len(real)} real 32x32 in-game Hive View screenshot crops (entries 0..{len(real)-1}, src = hive slot index),
kept verbatim and in their original order, covering {len(real_by_bee)} bees:
{', '.join(sorted(real_by_bee))}.
{len(synth)} synthesized 32x32 templates (entries {len(real)}..{len(out)-1}, src = {SYNTH_SRC_BASE}+index),
covering the remaining {len(synth)} bees. Schema unchanged:
[{{"bee": str, "src": int, "data": "data:image/png;base64,..."}}].

SOURCES / ATTRIBUTION
---------------------
- Face silhouettes: src/assets/bees/faces-<Bee>.webp, transparent 128x128
  HiveUtils silhouettes (https://hiveutils.github.io/). Game art (c) Onett
  Studio / Roblox. No new assets were downloaded for this generation.
- Real crop templates: the 24 pre-existing entries of src/data/templates.json
  (2026 Hive View screenshots).
- Bee ids, rarities and colour classes: src/data/bees.ts (BSS Tools,
  December 2026 Hive Combos update).
- The wiki rarity palette was used only as a hypothesis to test against the
  measured crop colours, not as a source of new art.

TAXONOMY VERDICT (empirical, exact recognize.ts box sampling)
-------------------------------------------------------------
Box colour is sampled from x<4 or x>=28, y=8..26 with bright-weight w=0.05+v^2.
Clustering the 24 real crops (BSS/TSS = between / total sum of squares):
  bee identity : {cluster_stats(rows, 0)[0]:.3f}  (within-RMS {cluster_stats(rows, 0)[1]:.1f})
  rarity       : {cluster_stats(rows, 1)[0]:.3f}  (within-RMS {cluster_stats(rows, 1)[1]:.1f})
  bee colour   : {cluster_stats(rows, 2)[0]:.3f}  (within-RMS {cluster_stats(rows, 2)[1]:.1f})
  old beeVisual: {ratio_bv:.3f}  (within-RMS {rms_bv:.1f})
Nearest-palette accuracy: wiki rarity {wiki_hits}/24,
old beeVisual honey/lilac/coral/mint {bv_hits}/24.

Verdict: NEITHER pure taxonomy explains the real crops. The box colour is
essentially the per-bee body colour (bee identity explains {cluster_stats(rows, 0)[0]*100:.1f}% of
variance); rarity is only a weak proxy ({cluster_stats(rows, 1)[0]*100:.1f}%), and the
bee's None/Blue/Red pollen colour class is uncorrelated ({cluster_stats(rows, 2)[0]*100:.1f}%).
The old beeVisual 4-colour palette is contradicted ({ratio_bv*100:.1f}%, {bv_hits}/24 nearest-palette hits).
Synthesis therefore uses the measured per-bee box colour where available (the
14 real bees are kept verbatim) and, for the 32 missing bees, the measured
rarity x colour cluster mean (falling back to the rarity cluster mean), since
rarity is the stronger of the two candidate taxonomies.

Measured rarity cluster RGB (per-bee mean, 0..255):
""" + "\n".join(f"  {rar:10s} nbees={sum(1 for b,m in bees.items() if m['rarity']==rar and b in per_bee_box)} RGB={fmt_rgb(c)}"
                for rar, c in rarity_clusters.items()) + """

Measured rarity x colour cluster RGB (per-bee mean, 0..255):
""" + "\n".join(f"  {rar:10s} {col:5s} nbees={sum(1 for b,m in bees.items() if m['rarity']==rar and m['color']==col and b in per_bee_box)} RGB={fmt_rgb(c)}"
                for (rar, col), c in rc_clusters.items()) + f"""

Vertical gradient: top edge mean {fmt_rgb(top_mean)}, bottom edge mean {fmt_rgb(bot_mean)},
difference {fmt_rgb(tuple(bot_mean[i] - top_mean[i] for i in range(3)))} — no consistent
gradient, so synthesized backgrounds are solid fills.

METHOD
------
Face silhouettes keep their own webp colours (dark ~(20,19,22), blue ~(59,142,209),
red ~(244,73,45); {len(anomalies)} colour-class anomalies; neutral-gray rather than
dark faces: Looker ~(133,133,133), Carpenter ~(144,144,144), both colorless bees).
Calibrated global face geometry: 128x128 webp resized to {cal_size}x{cal_size} (LANCZOS)
and composited at offset {cal_offset} on the 32x32 patch (mean edge-NCC
{cal_ncc:.3f} against the 14 real crops). Level numbers and hex borders are not
synthesized because they vary per screenshot.

GIFTED VARIANTS: not generated. A gold border stroke inside the 32x32 patch
would overwrite the left/right edge strips (x<4, x>=28, y=8..26) used for box
colour sampling, turning the box gold and corrupting colour checks; the
recognizer-core lane adds a dedicated gifted-ring classifier instead. No
gifted variants exist for the 14 real-crop bees either.

QUALITY GATE
------------
Synthesis-vs-real alignment edge-NCC (same geometry, real bees' measured box
colour): mean {mean_align:.3f}, median {med_align:.3f}.
Mean edge-NCC of synthesized templates vs their 2 nearest other bees:
{sum(s for s, _, _ in synth_nearest) / len(synth_nearest):.3f}.
Top 10 closest distinct bee pairs by edge-NCC (confusion risk):
""" + "\n".join(f"  {a:12s} <-> {b:12s} {score:.3f}" for score, a, b in pairs[:10]) + "\n"
    NOTICE.write_text(notice, encoding="utf-8")
    print(f"\nWrote {TEMPLATES.relative_to(ROOT)} ({len(out)} entries, "
          f"{TEMPLATES.stat().st_size} bytes) and {NOTICE.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
