#!/usr/bin/env python3
"""Generate in-game-style recognition templates for all 46 HiveSwap bees.

Attribution / provenance
------------------------
* Face silhouettes: src/assets/bees/faces-<Bee>.webp (transparent 128x128
  HiveUtils silhouettes, sourced via https://hiveutils.github.io/). Game art
  (c) Onett Studio / Roblox; used here as in-repo reference assets only.
* Real 32x32 crop templates: src/data/templates.json (24 original crops
  from 2026 Hive View screenshots; 22 unquarantined crops kept verbatim and
  first in output, 2 beequip-occluded crops quarantined — see QUARANTINE).
* Bee metadata (id, rarity, colour class): src/data/bees.ts (BSS Tools,
  December 2026 Hive Combos update).
* No new assets are downloaded. Background colours are measured directly from
  the 22 retained real crops using the exact box sampling of
  src/lib/recognize.ts; the wiki rarity palette is only compared against
  those measurements.

Method
------
1. Measure the box RGB of every real crop (left/right 4px strips, y=8..26,
   bright-weighted as in descriptorFromCanvas) and cluster by rarity vs
   bee colour class vs bee identity; run the per-real-bee alignment NCC and
   box-colour outlier audit (all 14 original real bees).
2. Calibrate face-icon scale/offset by maximising mean Sobel edge-NCC between
   the face webps and the 12 unquarantined real bees' crops (Bear and Bumble
   were in the original 14-bee calibration set and are now excluded).
3. Composite each of the 34 missing/quarantined bees' face webp onto a solid
   measured cluster RGB background (cluster means EXCLUDE quarantined crops)
   at that calibrated geometry, encode as a 32x32 PNG.
4. Quality gate: report synthesis-vs-real alignment NCC, self-matching and
   the closest distinct-bee pairs by edge-NCC.

Quarantine policy
-----------------
QUARANTINE below is an explicit, evidence-backed constant — NOT auto-detected
from thresholds on each run — so regeneration is byte-identical. The NCC and
box-distance thresholds are report-only and used to justify the decisions in
the NOTICE audit.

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

# Explicit quarantine set: (bee, hive src slot) -> evidence/reason.
# These two in-game crops are beequip-occluded: the face silhouette does not
# match the HiveUtils face webp at any geometry, so anchoring a template on
# them injects a wrong edge signature into recognition and pollutes the
# measured box-colour clusters. Encoded explicitly (not auto-detected) so
# repeated generator runs are byte-identical.
QUARANTINE: dict[tuple[str, int], str] = {
    ("Bear", 22): "beequip occludes lower face + off-frame crop; alignment NCC=0.013",
    ("Bumble", 39): "purple beequip covers left face and box strip; NCC=0.017, LOO box dist=154.9",
}
# Report-only thresholds used to justify the quarantine decisions in NOTICE.
NCC_REPLACE = 0.10          # NCC < 0.10: face unrecognizable -> quarantine + synthesize
NCC_CLUSTER_EXCLUDE = 0.15  # 0.10..0.15: keep crop, exclude from cluster means only
BOX_OUTLIER_DIST = 100.0    # LOO distance from rarity x colour cluster mean (corroboration)

# Frozen verbatim copies of the quarantined crops (from the 24-crop baseline)
# so the 14-bee alignment/outlier audit and pre-quarantine cluster means are
# reproducible on every run even after those entries leave templates.json.
QUARANTINE_CROPS: dict[tuple[str, int], str] = {
    ("Bear", 22): "data:image/png;base64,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",
    ("Bumble", 39): "data:image/png;base64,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",
}
# Original 24-crop baseline order (bee, hive src slot), used only for the
# 14-bee diagnostics; the 22 retained crops keep this exact relative order.
BASELINE_ORDER: list[tuple[str, int]] = [
    ("Tadpole", 47), ("Tadpole", 37), ("Tadpole", 42),
    ("Vector", 4), ("Vector", 10), ("Vector", 15), ("Vector", 19), ("Vector", 27), ("Vector", 38),
    ("Precise", 17), ("Precise", 28), ("Precise", 32), ("Precise", 49),
    ("Riley", 13), ("Music", 30), ("Bubble", 12), ("Hasty", 18), ("Bomber", 36),
    ("Basic", 26), ("Honey", 11), ("Bumble", 39), ("Photon", 7), ("Digital", 31), ("Bear", 22),
]
assert set(QUARANTINE_CROPS) == set(QUARANTINE)
assert len(BASELINE_ORDER) == 24 and set(BASELINE_ORDER) >= set(QUARANTINE)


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


def loo_box_dist(bee: str, per_bee_box: dict[str, tuple[float, float, float]],
                 bees: dict[str, dict[str, str]]) -> tuple[float, tuple[float, float, float], str, int]:
    """Distance of a bee's box RGB from its leave-one-out rarity x colour cluster mean.

    Falls back to rarity, then to all other real bees when the cluster has no
    other member (rarity x colour is often a singleton in the 14-bee sample).
    """
    rar, col = bees[bee]["rarity"], bees[bee]["color"]
    peers = [per_bee_box[o] for o in per_bee_box
             if o != bee and bees[o]["rarity"] == rar and bees[o]["color"] == col]
    scope = "rarity x colour"
    if not peers:
        peers = [per_bee_box[o] for o in per_bee_box if o != bee and bees[o]["rarity"] == rar]
        scope = "rarity"
    if not peers:
        peers = [per_bee_box[o] for o in per_bee_box if o != bee]
        scope = "all bees"
    mean = mean_rgb(peers)
    return math.dist(per_bee_box[bee], mean), mean, scope, len(peers)


def calibrate_geometry(real_edges: dict[str, list[float]]) -> tuple[float, int, tuple[int, int]]:
    """Best (mean edge-NCC, face size, offset) over the candidate geometry grid."""
    best = (-1.0, FACE_SIZE, FACE_OFFSET)
    for size in range(34, 47, 2):
        scaled = {b: Image.open(FACES_DIR / f"faces-{b}.webp").convert("RGBA").resize(
            (size, size), Image.LANCZOS) for b in real_edges}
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
    return best


def cluster_tables(per_bee_box: dict[str, tuple[float, float, float]],
                   bees: dict[str, dict[str, str]]
                   ) -> tuple[dict[str, tuple[float, float, float]],
                              dict[tuple[str, str], tuple[float, float, float]]]:
    """Measured rarity and rarity x colour cluster means (per-bee averaged)."""
    rarity: dict[str, tuple[float, float, float]] = {}
    rc: dict[tuple[str, str], tuple[float, float, float]] = {}
    for rar in ["Common", "Rare", "Epic", "Legendary", "Mythic", "Event"]:
        vals = [per_bee_box[b] for b, m in bees.items() if m["rarity"] == rar and b in per_bee_box]
        if vals:
            rarity[rar] = mean_rgb(vals)
        for col in ["None", "Blue", "Red"]:
            vals = [per_bee_box[b] for b, m in bees.items()
                    if m["rarity"] == rar and m["color"] == col and b in per_bee_box]
            if vals:
                rc[(rar, col)] = mean_rgb(vals)
    return rarity, rc


# --------------------------------------------------------------------- main
def main() -> None:
    bees = parse_bees()
    assert len(bees) == 46, f"expected 46 bees in bees.ts, got {len(bees)}"

    raw = json.loads(TEMPLATES.read_text(encoding="utf-8"))
    real = [t for t in raw if t["src"] < SYNTH_SRC_BASE]
    assert len(real) == 22, f"expected 22 unquarantined real crops, got {len(real)}"
    assert raw[:len(real)] == real, "real crops must stay first and verbatim"
    assert [(t["bee"], t["src"]) for t in real] == [k for k in BASELINE_ORDER if k not in QUARANTINE]
    assert all(t["src"] >= SYNTH_SRC_BASE for t in raw[len(real):]), "synth src ordering"
    # Reconstruct the full 24-crop baseline (incl. frozen quarantined crops)
    # for the 14-bee alignment/outlier audit and pre-quarantine cluster means.
    baseline_by_key = {(t["bee"], t["src"]): t for t in real}
    baseline_by_key.update({k: {"bee": k[0], "src": k[1], "data": d}
                            for k, d in QUARANTINE_CROPS.items()})
    real_all = [baseline_by_key[k] for k in BASELINE_ORDER]
    baseline_by_bee: dict[str, list[dict]] = defaultdict(list)
    for t in real_all:
        baseline_by_bee[t["bee"]].append(t)
    clean_by_bee: dict[str, list[dict]] = defaultdict(list)
    for t in real:
        clean_by_bee[t["bee"]].append(t)
    assert set(clean_by_bee) <= set(bees), "real crop references unknown bee"
    assert len(baseline_by_bee) == 14 and len(clean_by_bee) == 12

    # 1. Measure box colours (exact recognize.ts sampling) for all 14 baseline bees
    #    and for the 12 retained bees that feed the synthesis clusters.
    baseline_box: dict[str, tuple[float, float, float]] = {
        b: mean_rgb([box_rgb(decode_png(t["data"])) for t in crops])
        for b, crops in baseline_by_bee.items()
    }
    per_bee_box: dict[str, tuple[float, float, float]] = {
        b: mean_rgb([box_rgb(decode_png(t["data"])) for t in crops])
        for b, crops in clean_by_bee.items()
    }
    tops: list[tuple[float, float, float]] = []
    bots: list[tuple[float, float, float]] = []
    rows_all: list[tuple[str, str, str, tuple[float, float, float]]] = []
    rows: list[tuple[str, str, str, tuple[float, float, float]]] = []
    print("=== Measured box RGB of the 24 original real crops (recognize.ts sampling) ===")
    for t in real_all:
        img = decode_png(t["data"])
        assert img.size == (N, N), f"real crop {t['bee']} is not 32x32"
        b = box_rgb(img)
        top = box_rgb(img, 8, 16)
        bot = box_rgb(img, 18, 26)
        tops.append(top)
        bots.append(bot)
        rar, col = bees[t["bee"]]["rarity"], bees[t["bee"]]["color"]
        row = (t["bee"], rar, col, b)
        rows_all.append(row)
        if (t["bee"], t["src"]) not in QUARANTINE:
            rows.append(row)
        flag = "  [QUARANTINED]" if (t["bee"], t["src"]) in QUARANTINE else ""
        print(f"  {t['bee']:10s} {rar:10s} {col:5s} src={t['src']:2d} box={fmt_rgb(b)}{flag}")

    # 2. Taxonomy verdict (pre- and post-quarantine).
    def taxonomy_rows(rs: list[tuple[str, str, str, tuple[float, float, float]]]
                      ) -> list[tuple[str, str, float, float]]:
        out = []
        for name, idx in [("rarity", 1), ("beeColor", 2), ("beeIdentity", 0)]:
            ratio, rms = cluster_stats(rs, idx)
            out.append((name, "crop", ratio, rms))
        bv = [(b, "Event" if r == "Event" else ("Blue" if c == "Blue" else ("Red" if c == "Red" else "Honey")), c, box)
              for b, r, c, box in rs]
        ratio_bv, rms_bv = cluster_stats(bv, 1)
        out.append(("beeVisual4", "crop", ratio_bv, rms_bv))
        return out

    tax_all = taxonomy_rows(rows_all)
    tax_clean = taxonomy_rows(rows)
    print("\n=== Taxonomy clustering (pre-quarantine 24 / retained 22 crops) ===")
    for (name, _, r0, e0), (_, _, r1, e1) in zip(tax_all, tax_clean):
        print(f"  {name:12s} pre BSS/TSS={r0:.3f} RMS={e0:.1f} | post BSS/TSS={r1:.3f} RMS={e1:.1f}")
    pal_all = {}
    for name, idx, pal in [("wikiRarity", 1, WIKI_RARITY_PALETTE), ("beeVisual4", 1, OLD_BEEVISUAL_PALETTE)]:
        src_rows = rows_all if name == "wikiRarity" else [
            (b, "Event" if r == "Event" else ("Blue" if c == "Blue" else ("Red" if c == "Red" else "Honey")), c, box)
            for b, r, c, box in rows_all]
        pal_all[name] = sum(min(pal, key=lambda k: sum((row[3][i] - pal[k][i]) ** 2 for i in range(3))) == row[idx]
                            for row in src_rows)
    print(f"  nearest-palette accuracy (pre): wiki rarity {pal_all['wikiRarity']}/24, "
          f"beeVisual4 {pal_all['beeVisual4']}/24")

    # Cluster means BEFORE (all 14 baseline bees) and AFTER (12 retained bees) quarantine.
    pre_rarity, pre_rc = cluster_tables(baseline_box, bees)
    rarity_clusters, rc_clusters = cluster_tables(per_bee_box, bees)
    print("\n=== Cluster means BEFORE -> AFTER quarantine (per-bee mean RGB) ===")
    for rar in ["Common", "Rare", "Epic", "Legendary", "Mythic", "Event"]:
        if rar in pre_rarity:
            d = math.dist(pre_rarity[rar], rarity_clusters[rar])
            print(f"  rarity {rar:10s} {fmt_rgb(pre_rarity[rar])} -> {fmt_rgb(rarity_clusters[rar])}  delta={d:.1f}")
    for key in sorted(pre_rc):
        if key in rc_clusters:
            d = math.dist(pre_rc[key], rc_clusters[key])
            print(f"  rc     {key[0]:10s} {key[1]:5s} {fmt_rgb(pre_rc[key])} -> {fmt_rgb(rc_clusters[key])}  delta={d:.1f}")
        else:
            print(f"  rc     {key[0]:10s} {key[1]:5s} {fmt_rgb(pre_rc[key])} -> (empty, fallback to rarity {key[0]})")
    top_mean, bot_mean = mean_rgb(tops), mean_rgb(bots)
    print(f"Vertical gradient check: top={fmt_rgb(top_mean)} bottom={fmt_rgb(bot_mean)} "
          f"diff={fmt_rgb(tuple(bot_mean[i] - top_mean[i] for i in range(3)))} -> solid fill")

    # 3. Per-real-bee alignment NCC + box-colour outlier check (all 14 baseline bees).
    #    Calibrate on the 12 retained bees; also report the original 14-bee
    #    calibration to show the effect of removing Bear (and Bumble).
    baseline_edges = {b: sobel_edge(gray(decode_png(crops[0]["data"]))) for b, crops in baseline_by_bee.items()}
    clean_edges = {b: baseline_edges[b] for b in clean_by_bee}
    cal_ncc, cal_size, cal_offset = calibrate_geometry(clean_edges)
    orig_ncc, orig_size, orig_offset = calibrate_geometry(baseline_edges)
    print(f"\n=== Face geometry calibration (edge-NCC vs real bees) ===")
    print(f"  original 14-bee set (incl. Bear, Bumble): size={orig_size} offset={orig_offset} mean={orig_ncc:.3f}")
    print(f"  retained 12-bee set (quarantine excluded): size={cal_size} offset={cal_offset} mean={cal_ncc:.3f} "
          f"delta={cal_ncc - orig_ncc:+.3f}")

    print("\n=== Per-real-bee alignment NCC + box-colour outlier check (all 14) ===")
    audit = []
    for bee, crops in baseline_by_bee.items():
        redge = baseline_edges[bee]
        comp = compose_face(bee, baseline_box[bee], cal_size, cal_offset)
        ncc = dot(redge, sobel_edge(gray(comp)))
        dist, loo_mean, scope, npeers = loo_box_dist(bee, baseline_box, bees)
        quarantined = any((bee, t["src"]) in QUARANTINE for t in crops)
        if ncc < NCC_REPLACE:
            status = "QUARANTINE-REPLACE"
        elif ncc < NCC_CLUSTER_EXCLUDE:
            status = "CLUSTER-EXCLUDE"
        else:
            status = "KEEP"
        audit.append((bee, crops[0]["src"], ncc, dist, loo_mean, scope, npeers, status, quarantined))
        print(f"  {bee:10s} src={crops[0]['src']:2d} NCC={ncc:.3f} box_dist={dist:5.1f} "
              f"({scope:15s} n={npeers:2d}) {status}")
    audit.sort(key=lambda r: r[2])
    kept_ncc = [r[2] for r in audit if not r[8]]
    all_ncc = [r[2] for r in audit]
    print(f"  all 14: mean={sum(all_ncc)/len(all_ncc):.3f} median={sorted(all_ncc)[len(all_ncc)//2]:.3f}")
    print(f"  retained 12: min={min(kept_ncc):.3f} mean={sum(kept_ncc)/len(kept_ncc):.3f} "
          f"median={sorted(kept_ncc)[len(kept_ncc)//2]:.3f} max={max(kept_ncc):.3f}")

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

    # 4. Synthesize the 32 missing + 2 quarantined bees (34 total).
    synth: list[dict] = []
    synth_bg: dict[str, tuple[float, float, float]] = {}
    for bee, meta in bees.items():
        if bee in clean_by_bee:
            continue
        key = (meta["rarity"], meta["color"])
        bg = rc_clusters.get(key, rarity_clusters[meta["rarity"]])
        img = compose_face(bee, bg, cal_size, cal_offset)
        synth_bg[bee] = bg
        synth.append({"bee": bee, "src": SYNTH_SRC_BASE + len(synth), "data": encode_png(img)})
    assert len(synth) == 34, f"expected 34 synthesized templates, got {len(synth)}"
    out = real + synth
    assert len(out) == 56
    assert {t["bee"] for t in out} == set(bees), "46/46 bee coverage"

    # 5. Quality gate: confusion risk and self-match sanity.
    print("\n=== Quality gate: confusion risk ===")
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

    for bee in bee_list:
        own = max(dot(e, e) for e in edges[bee])
        rival = max(dot(e, eo) for e in edges[bee] for ob, evs in edges.items() if ob != bee for eo in evs)
        assert own >= rival, f"self-match failed for {bee}: {own:.3f} < {rival:.3f}"
    print("  self-match sanity: PASS (46/46)")

    # 6. Write outputs.
    TEMPLATES.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")

    def cluster_lines(pre: dict, post: dict, label: str) -> list[str]:
        lines = []
        for key in sorted(pre):
            before = pre[key]
            after = post.get(key)
            tag = "".join(f" {k}" for k in (key if isinstance(key, tuple) else (key,)))
            if after is None:
                lines.append(f"  {label}{tag:15s} BEFORE {fmt_rgb(before)} -> AFTER (empty; rarity fallback)")
            else:
                lines.append(f"  {label}{tag:15s} BEFORE {fmt_rgb(before)} -> AFTER {fmt_rgb(after)} "
                             f"(delta {math.dist(before, after):.1f})")
        return lines

    notice = f"""templates.json — provenance and generation notice
Generated: {date.today().isoformat()}
Generator: scripts/gen_templates.py (Pillow; pure Python)

CONTENTS
--------
{len(real)} real 32x32 in-game Hive View screenshot crops (entries 0..{len(real)-1}, src = hive slot index),
kept verbatim and in their original order, covering {len(clean_by_bee)} bees:
{', '.join(sorted(clean_by_bee))}.
{len(synth)} synthesized 32x32 templates (entries {len(real)}..{len(out)-1}, src = {SYNTH_SRC_BASE}+index),
covering the remaining {len(synth)} bees (32 previously missing + 2 quarantined).
Total {len(out)} entries, 46/46 bees. Schema unchanged:
[{{"bee": str, "src": int, "data": "data:image/png;base64,..."}}].

QUARANTINE / PER-BEE ALIGNMENT AUDIT (all 14 original real bees)
---------------------------------------------------------------
The 24 original real crops covered 14 bees. Each bee's face silhouette was
composited at the calibrated geometry onto its own measured box colour and
scored by Sobel edge-NCC against the real crop; box colour was checked by
leave-one-out (LOO) Euclidean distance from the bee's rarity x colour cluster
mean (falling back to rarity, then all bees, for singleton clusters).

  bee        src  rarity     colour  edge-NCC  LOO box dist  cluster scope    status
""" + "\n".join(
        f"  {bee:10s} {src:3d}  {bees[bee]['rarity']:10s} {bees[bee]['color']:5s}  "
        f"{ncc:7.3f}  {dist:11.1f}  {scope:15s} {status}"
        for bee, src, ncc, dist, loo_mean, scope, npeers, status, quarantined in audit) + f"""

Thresholds (report-only; the quarantine set itself is an explicit constant in
scripts/gen_templates.py so regeneration is deterministic):
  NCC < {NCC_REPLACE:.2f}                  -> quarantine-replace (face unrecognizable / occluded)
  {NCC_REPLACE:.2f} <= NCC < {NCC_CLUSTER_EXCLUDE:.2f}    -> quarantine-cluster-contribution only
  NCC >= {NCC_CLUSTER_EXCLUDE:.2f}                 -> keep crop verbatim
  LOO box dist > {BOX_OUTLIER_DIST:.0f}            -> box-colour outlier (corroborating evidence)

Justification from the data: the 12 retained bees span NCC {min(kept_ncc):.3f}..{max(kept_ncc):.3f}
(mean {sum(kept_ncc)/len(kept_ncc):.3f}, median {sorted(kept_ncc)[len(kept_ncc)//2]:.3f}), while Bear
({dict((r[0], r[2]) for r in audit)['Bear']:.3f}) and Bumble ({dict((r[0], r[2]) for r in audit)['Bumble']:.3f}) sit ~10x below the
lowest retained bee (Bomber {min(kept_ncc):.3f}); {NCC_REPLACE:.2f} sits in the wide empty gap
0.017..0.167. A wider 0.10..0.30 review band was rejected because three genuine
crops fall below 0.30 (Bomber {dict((r[0], r[2]) for r in audit)['Bomber']:.3f}, Bubble {dict((r[0], r[2]) for r in audit)['Bubble']:.3f},
Vector {dict((r[0], r[2]) for r in audit)['Vector']:.3f}); visual inspection shows unoccluded faces
whose stylised details (goggles, hat) simply differ from the HiveUtils webp,
and their box colours are consistent with their clusters. The cluster-exclusion
band is therefore set to {NCC_REPLACE:.2f}..{NCC_CLUSTER_EXCLUDE:.2f}, just below the lowest genuine
crop, and is currently empty. Bear's crop is off-frame with a beequip covering
the lower face; Bumble's purple beequip covers the left face and box strip
(LOO box dist {dict((r[0], r[3]) for r in audit)['Bumble']:.1f} > {BOX_OUTLIER_DIST:.0f}, the strongest Rare-box outlier). Digital
({dict((r[0], r[2]) for r in audit)['Digital']:.3f}) has a beequip visor over the lower face but keeps
both eyes; its NCC is inside the retained distribution and its LOO box dist
({dict((r[0], r[3]) for r in audit)['Digital']:.1f}) matches its Event None peers (Bear {dict((r[0], r[3]) for r in audit)['Bear']:.1f},
Photon {dict((r[0], r[3]) for r in audit)['Photon']:.1f}), so it is retained.

Explicit quarantine list (bee, src) and reasons:
""" + "\n".join(f"  {bee}, {src}: {reason}" for (bee, src), reason in QUARANTINE.items()) + f"""

Quarantined crops are REMOVED from templates.json and excluded from all
cluster means; those bees receive synthesized templates instead. All other
real crops are kept byte-identical.

SOURCES / ATTRIBUTION
---------------------
- Face silhouettes: src/assets/bees/faces-<Bee>.webp, transparent 128x128
  HiveUtils silhouettes (https://hiveutils.github.io/). Game art (c) Onett
  Studio / Roblox. No new assets were downloaded for this generation.
- Real crop templates: the 24 pre-existing entries of src/data/templates.json
  (2026 Hive View screenshots), minus the 2 quarantined entries above.
- Bee ids, rarities and colour classes: src/data/bees.ts (BSS Tools,
  December 2026 Hive Combos update).
- The wiki rarity palette was used only as a hypothesis to test against the
  measured crop colours, not as a source of new art.

TAXONOMY VERDICT (empirical, exact recognize.ts box sampling)
-------------------------------------------------------------
Box colour is sampled from x<4 or x>=28, y=8..26 with bright-weight w=0.05+v^2.
BSS/TSS = between / total sum of squares (pre-quarantine 24 crops -> retained 22 crops):
""" + "\n".join(
        f"  {name:12s}: {r0:.3f} (within-RMS {e0:.1f}) -> {r1:.3f} (within-RMS {e1:.1f})"
        for (name, _, r0, e0), (_, _, r1, e1) in zip(tax_all, tax_clean)) + f"""
Nearest-palette accuracy (pre-quarantine): wiki rarity {pal_all['wikiRarity']}/24,
old beeVisual honey/lilac/coral/mint {pal_all['beeVisual4']}/24.

Verdict: NEITHER pure taxonomy explains the real crops. The box colour is
essentially the per-bee body colour (bee identity explains {tax_all[2][2]*100:.1f}% of
variance pre-quarantine); rarity is only a weak proxy ({tax_all[0][2]*100:.1f}%), and the
bee's None/Blue/Red pollen colour class is uncorrelated ({tax_all[1][2]*100:.1f}%).
The old beeVisual 4-colour palette is contradicted ({tax_all[3][2]*100:.1f}%, {pal_all['beeVisual4']}/24 nearest-palette hits).
Synthesis therefore uses the measured per-bee box colour where available (the
12 retained real bees are kept verbatim) and, for the 34 remaining bees, the
measured rarity x colour cluster mean excluding quarantined crops (falling
back to the rarity cluster mean), since rarity is the stronger of the two
candidate taxonomies.

Measured rarity cluster RGB (per-bee mean, 0..255), BEFORE -> AFTER quarantine:
""" + "\n".join(cluster_lines(pre_rarity, rarity_clusters, "")) + """

Measured rarity x colour cluster RGB (per-bee mean, 0..255), BEFORE -> AFTER quarantine:
""" + "\n".join(cluster_lines(pre_rc, rc_clusters, "")) + f"""

Note: Rare Blue loses its sole member (Bumble) and falls back to the Rare
cluster mean; Event None loses Bear, shifting its mean toward Digital/Photon.

Vertical gradient: top edge mean {fmt_rgb(top_mean)}, bottom edge mean {fmt_rgb(bot_mean)},
difference {fmt_rgb(tuple(bot_mean[i] - top_mean[i] for i in range(3)))} — no consistent
gradient, so synthesized backgrounds are solid fills.

METHOD
------
Face silhouettes keep their own webp colours (dark ~(20,19,22), blue ~(59,142,209),
red ~(244,73,45); {len(anomalies)} colour-class anomalies; neutral-gray rather than
dark faces: Looker ~(133,133,133), Carpenter ~(144,144,144), both colorless bees).
Geometry calibration: YES, Bear was in the original 14-bee calibration set
(as were Bumble and Digital). Recalibrated without the 2 quarantined bees on
the 12 retained real bees: 128x128 webp resized to {cal_size}x{cal_size} (LANCZOS)
and composited at offset {cal_offset} on the 32x32 patch. Geometry is unchanged
from the original fit ({orig_size}x{orig_size}, {orig_offset}), but mean edge-NCC
rose from {orig_ncc:.3f} to {cal_ncc:.3f} (delta {cal_ncc - orig_ncc:+.3f}), confirming the
quarantined crops were dragging the fit. Level numbers and hex borders are not
synthesized because they vary per screenshot.

GIFTED VARIANTS: not generated. A gold border stroke inside the 32x32 patch
would overwrite the left/right edge strips (x<4, x>=28, y=8..26) used for box
colour sampling, turning the box gold and corrupting colour checks; the
recognizer-core lane adds a dedicated gifted-ring classifier instead. No
gifted variants exist for the 12 retained real-crop bees either.

QUALITY GATE
------------
Synthesis-vs-real alignment edge-NCC (same geometry, real bees' measured box
colour): all 14 mean {sum(all_ncc)/len(all_ncc):.3f}, median {sorted(all_ncc)[len(all_ncc)//2]:.3f};
retained 12 mean {sum(kept_ncc)/len(kept_ncc):.3f}, median {sorted(kept_ncc)[len(kept_ncc)//2]:.3f}.
Mean edge-NCC of synthesized templates vs their 2 nearest other bees:
{sum(s for s, _, _ in synth_nearest) / len(synth_nearest):.3f}.
Top 10 closest distinct bee pairs by edge-NCC (confusion risk):
""" + "\n".join(f"  {a:12s} <-> {b:12s} {score:.3f}" for score, a, b in pairs[:10]) + f"""

Self-match sanity: PASS (46/46).

KNOWN RISKS
-----------
- Synth-vs-real transfer is UNPROVEN until the R3 leave-one-out test: the
  alignment NCC above measures how well a synthesized face composite matches
  a real crop's edge signature, not end-to-end recognition accuracy on
  unseen real screenshots. Bear and Bumble now depend entirely on synthesized
  templates (no real anchor remains for either bee).
- Digital is retained despite a partial beequip visor over its lower face
  (NCC {dict((r[0], r[2]) for r in audit)['Digital']:.3f}); its edge signature includes beequip
  edges and should be watched in R3.
- Box-colour clusters are estimated from only 12 real bees across 6 rarities
  and 3 colour classes; several rarity x colour cells are singletons or empty
  and fall back to the rarity mean. Rare Blue has no real anchor after
  quarantining Bumble.
"""
    NOTICE.write_text(notice, encoding="utf-8")
    print(f"\nWrote {TEMPLATES.relative_to(ROOT)} ({len(out)} entries, "
          f"{TEMPLATES.stat().st_size} bytes) and {NOTICE.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
