#!/usr/bin/env python3
"""Generate in-game-style recognition templates for all 46 HiveSwap bees.

Attribution / provenance
------------------------
* Face silhouettes: src/assets/bees/faces-<Bee>.webp (transparent 128x128
  HiveUtils silhouettes, sourced via https://hiveutils.github.io/). Game art
  (c) Onett Studio / Roblox; used here as in-repo reference assets only.
* Real 32x32 crop templates: src/data/templates.json (24 original crops
  from 2026 Hive View screenshots; 22 unquarantined crops kept verbatim and
  first in output, 2 beequip-occluded crops quarantined — see QUARANTINE)
  plus 6 LOIO-validated 32x32 crops harvested from labeled cells of the
  corpus screenshots (see HARVEST) and 4 V4 digit-stripped real crops from
  user-mapped perfect shots (see HARVEST_V4 and src/data/templates.NOTICE.txt).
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
4. Keep the 34 existing synth-slot entries verbatim (frozen validated
   baseline) and apply the 6 LOIO-validated HARVEST plus 4 V4 HARVEST_V4
   real crops 1:1 to their same bee slots (bundle-neutral: 56 entries, 32x32 each).
5. Quality gate: report synthesis-vs-real alignment NCC, self-matching and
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
import os
from datetime import datetime, timezone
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
    ("Bumble", 39): "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAHPElEQVR4AYXBW29c1RkG4Pf91toz4xnHHseH2HHsJI5DICEOJJBSEYRKpd70gKqqEpUq9aZS/1b7A7ijiEIVcWgFKgJkCBDSnBOSsR3b9WFOe+/1vTUEG6pS9Xnoig5JTgACQJCAsEvCHlLYRRC7iB3aAYBkvo31O2qvoN9mlAApkIBAgMRXHP+fhF0kABIA3VEdtOZU8h52RBAkBRLELoHYQ3yHYxdhxHdJclAwJKVsH0emGIJHgEAADDDskbCHwreEPSL2sAQEEJKBpRQiBsZhRAQMCoCB+B8SvkGI+JYA4SERNMABEzwYEqSgShORCkAAHZBEQgAIE+CQAXTsEASICMJDAoQdxENSAAJQEkoSCBFeYRSClMRSMINB8gSgAGWACfCIHRIAkpAASBCNAEgAKeQWQEBwEHQYAEJQdCSjqBqSAX15YGFkjhCAmNyIHBAEAYQEQAIgOEFAJI2DtAT2iRrhZrnkAIyIhkBFlKV7f2Mt3rvnKjkyXGnuLyrDuYJX8gwPCSQg7JBgJACSEFC2ATjIUDhkZiQkBxhZ2sYybt+sfnF16PLncXkt5An1Wr5wov38s3b4SJc1wQ10EAQJCCAgB+gQPaHVqrbu+XYXgyPZgZn+xAFkWQkKYPjDbxtvvD729ltz99eeCuHpauUENLa62b90vbx8qRgImjoEC5RIECJACQCpDCg6W5UP/pFevVhZvJLdXQkra9nqSs1L7R9BFpPLw7nTU+8vPnlk+nenjr944uhPZg8+PbzveFlWtrfWvnyQX7paTgylQ/O5eYMSKOzxfGtz6OU/9197u7axXS88VDMemSzMwuo6izKNjGaxUtqVf44fnPnxqVMXQP/0yl9vf7k40tx/buFn482zQ43GYLUsujRUxA7Y1nfA4pXF3pt/H9pM7PTKXir6eT47jQsXtpv7OvduNB4s0xhirzN19OhjWWpcvXbx3Y/+tK8+/cOzL80dOTfaPDk+/Mpvfu2T0/3omUxK+4Acwi6bOJgNDvVXV2rVKsqcXaDb2T44zsEns9utrdHROpBbyhsl837yPKV+ofXNtc3OWu4oUl6NjZnDXqtXBCoFoIADAkWK8Ork0c7zZ6yWdbe9LHsYH+nMzAYpDO4vTi2gPtiDQgTv3b3z6czw43OHz7a3u+4+PnqktXTn/oMPx+e3SQHE93F2Kqi9+Kv1+WPNxUXPKltPn2/Mz5VIfYigULqCYqW+deXGu9OjT8zNPf7MUy+6ktT/YPGd1vLlZ88ZAUkAJGGHhD3mSDErGmfPds+cNsAtbKMwWKC7IEACrdVitTERqtn9pdut5dsQAutj+4+MDJ68caXcXIsAJOG/JVMovOYJmWKwUPdu1t2SF0CSSqgUXOH4oy8894OXmrXRDz+5+PFnb22114aHJqYPHOrLWss3Th1fG51IwZxKTIEG7gopwBNBJhNi3um98pq9/GrVrXJoohdjs4xd72dxvHn88PTJW1ev3rr/2Y0v37u78sVAfeSphQsTzfnVmyd77Y/g7mWgZYnJSmGP5J7RSfUMbhY7itcepNXXQnubC2fWJw/EWrQYQJShMTg8NDSRLdVjlklmqsaAkt2OQ0BQieQMgTDsoRtz0mQqO2F1mf/a6Fc40M3Dxff2L17VY3Orv/yp4tr65eWlO6PNmWfO/Hx28mStWj84edydN+5+fn3l2pvvNFGsP3oMzWbBUEFw7FIRwWJ93a/ejJ/cjJcWfWmzWR3onjuxVebVVg9LKw25+PuXTiv7xclHzs9OPlarDQD+YL11/fbHi5f+crd1Ke9vDA/mE2MD05PtR47p8DgbQw54ZxsPNtK9lXDry7i+ETddQ9Vs/lD3hec6z5wNSNzoFJVaGJsmX//j2Bt/m13ZOBSrs5U4ltTL+0uWrk9PtUaG2ksr25/f4dqmev0gQSTNgoGGWjCa1WrFyFB3YSY+8USxsJCPNWMWDNFlQmYaYPzR+d7sodaVW3fuLb/fa9fBYmS/Zqb6J+Y7oyNl3tf6RnZ/Rddu8ObtbKPT7bWjS1k1PzBmjXo6PKVHj1UnD/TrA8ZYh5ViIoAIZYnBolV9fm79+FxKhIVNuUMy0jwIA7EeBuqdmUk/f7pdMKiwot/1JDOrVWUxE0tDX16HFUJXktFoVHBkYFCUXA5DzExKJUjCBEgu6wKCIpQRCKk088qAIAgkSqUkmJjROvAEBYsB5h6SMjDSmSJKBBKEO4EAQRAg7EhgMkJCEkAQ7hIBAcnFHQaRCQIYECFzmjMCmcGSK8WgTKmEScT3kAThP0n4mgABJEUCQQQJwRyZMbirJBRTv0RGlQk0fEOCsEsidgmUBFASKAIgCDDQCMhJKsqiHAlQIGOxWlYPVAsVSEYBECiR+IoAuogdEgCH4yvC14QdIil4oEXRkaxiCJSwwx0xrZVtL8NoLJBDCCBAEZIACBAoAJKwQ9hDSgJgZhHJSJCoJFRi7kUWzQUw/BuKxSdZTzBhGwAAAABJRU5ErkJggg==",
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

# LOIO-validated E-lite harvest (QR-09 / QA25 R4): 1:1 synth -> real crop
# replacements on the same 34 synth slots. Each crop is a 32x32 patch sampled
# at a labeled corpus cell (manual grid, exact samplePatch geometry) with
# face-alignment edge-NCC >= 0.15 (the NOTICE quarantine criterion) and a
# strictly positive leave-one-image-out top1 contribution on the 9 labeled
# corpus images. Encoded explicitly so regeneration is byte-identical.
# Source images are user screenshots of the game; no new assets downloaded.
HARVEST: dict[str, dict] = {
    "Ninja": {
        "image": "11-reddit-1x33pvn.jpeg", "idx": 17,
        "ncc": 0.2023, "loioGain": 3,
        "data": "data:image/png;base64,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",
    },
    "Frosty": {
        "image": "11-reddit-1x33pvn.jpeg", "idx": 18,
        "ncc": 0.2668, "loioGain": 2,
        "data": "data:image/png;base64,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",
    },
    "Vicious": {
        "image": "11-reddit-1x33pvn.jpeg", "idx": 15,
        "ncc": 0.1601, "loioGain": 1,
        "data": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAIP0lEQVR42jXWyY7eVxEF8FN17/1P39juyW47HkliQYgIiZIAEmx5CF6KF+AlWCEhlkEIRHCwY2I78dS22/119zf/p3urioWhFkdHZ/vbFP3++e+IAjhXOMCYNwwYGYOJCQQGGxmBCPRuB0mmxig8hl3nXp5cnJ5f/OjOtWs7xclXf+L7//pk1316uOeaU3Xmc0nGLCZMDEA1BxERCB4KEAAisneFQQQiSKakvesjL1dyceY2vLvwO0VeTD/+5WK2+MvXz5rT5Zc3h6Vfs+hYFISW0DI1nlviRDAzgjkoqwkgDokR2RKbOOKWqfbxPK2enc/fLvqcqkx7n1qY27n+8+cd/vBV+6he42jMCgLYzMzETIB3+e4MUCIziCGa9oZIltSkF101Ml/LesuSvGPz3JGsQLr73o0f/+qLg4+wyoZvn6w8KCoclInISJiIAZgpDCCQEMxM1ISMAEumpCQ9b2b56ty1CzDFokjgLrGG4F0x+PDzT4tRfHZ878bh2Bu1sCEsGKLBiNlAUIDVVInFVAxRAc+B2auyqd8scf5ysp4XUmN0uNqdbLzfCCWpxq/WF+NJfvDJZ29U/vziey+WnAFgqAfUlPGOVhVQWAIJzEBMHJL5lCi24fWxnb2ZaDvMMh0P2qqMo4Hfxi3nfRjzStXl4/Gnv5hRxqYETkAiFiIyJRiZGdQICjUGkQHgpC5GqmtZb/h8Oay7Cj4vBlxVmnm15D1VSVSzFH3fqKW8/Nmvf8OmmSEx94ARGwAz+h+xAaRERMRmQST0vW9bt6mzTTvtOaNC81GdD9vgfGwp5ymU227dduteUlbks8WZl27XcArXOitUyAIIIAObAgphU5DLTcsUh13r5hfNm1Na9Xu+XIW9enh0MdytgeBtnBrlEJnWzMQMn9oQer+YDya7hcfGTMxAFCAmpmZ4p6EIbEXqB8tVvlzh7DxfLopeeLq/HV85qw5OXWWEfZMSCscrBjHMpX6ljZbJz07VhyyfFEwAqRpgxgYCiJjJqZCYj53frGg5p3qdpT5krh5PtpNJXZQNszc1M8E7Qg5kgIllRKOBn53EqszGJXzonY9RkgODQHCOCHBMWUq+2dJyScsl1ZtclcfDze5oOyybnIUtSyLEnbECxlqIGSEKoyymfr0szt9wybK3Y8WIlIQJxGxqMQmEk8h6XZ+cyOJi2jQDtp1JIbevnl7e2Ra+DeKJ8l4FYamUQGwydCSMumr89q/HPmR+u+1P33ZE2Ks8fG/sxDzExQax49Wqnc+70zNLIlnAYDi8NLJbh21VqhCJBWZP1Cv3iU2pDOZJ4Qz2/OTNH//my2qZdHvebrDNaRsmmTow0cBQbDZ6NquXC4nRiLvh8HSy0+1cWu+UfprHziDOCxTalFnewMUU+5BClsZgnPSP/v6PuJz5w4Nu03Vtn4BcEllUlWjWSUTqidTK3JU5uYyqgQ1G9WCQyoyiUq0xGbEjwND1PisoSnDs+6ZdbOPDp/2ri6GDPzhcDLayWccitJmkEkwqhIbRVZlhGKU050JRFlWVheCcIyZri6YJpI6cc74nSmDjgYSyrPTt29V33zf3n/jT/tI+/HaOYVXsHIbglTMxNmIYIntUGRdTgjoQOYLzBojBRY7RJfPci3K0MhVFctxBl+v44mz57YP+2fF+2+8dFDv74p892r1ypFevS1a2HPoW6jgDWAWqAIi9B5CQCJGZnSdjSdIGjCDkUjbQQdXJdjZ7fu/r2ZP/XIN9OPU/uXJ5PGRzC19v7rw9O6HBYkpUVM5lmUghifvOmtpSFIN4T9WQy6GQ65UTw0p411MWXa6Fr3VxfPL60bfzZ0+qxq5fwa3L5f6Ug25Eey9ULWt2c0hRTB2XiRzlfUf1VhYXddcJKBUlBfKDkp0Dqaolbw59op4DpD9fvX386OX9e0XE3SPcvVIejJznTYqrxMFnk+NVuz1Z8Ab5aplNxZxx16a6jm0rzOoyMwW3zrXOKYEJ7DSwN6oopMXqxTf/PL3/zT7haIqPL7mjLKFpOsddCLPJDX/n6nI2j4uNNrO6Se2Z+rIIPhPnbXDgB2NXlJTlVo6D5T5SAipDl2TFjawuzt48eHxy/+GtEtcqfLCLmwW4iZyXncufVkeP3/vSXyuay0fT+QabbVt3JpaHTF2GELQap3KYioLZa+aF1amBjMGSsaSL5emDH+ZPnh3muDzA7UM3diq99Fyom16geJYdHY/e96OL2WjXHwwQi9QbNy4zisYdcxvK1uddHhxYnAZTp+bImJ1abF79++H84XG2wfWrdO2SjTJFtBq8pdHSdubF3vH0o0X1vh+++lpP78H6LFgRQpFYVQ2JSEECqKgQw4hFYACDlZH6NHw+vzusDg4L79ZVkG6rlqEtRy/y984m1y8Obs8mH794nPxhOjWIuWhJWZAlOIAAh8w0MyXnHLGBWkFnJkowplarS0dXfBOd9SF3bYohd3VePbbpm6MP5PYXT2X/8YPF57uXffAMKBlDlQg5gw2sIFU2JZjnlKSLUHIAAwxylnGr2zx6jiGJT2I+9rvr7ODs6q2XNz+ch53Obviz899+ftVTSsRKmogBgjFM///YUQKsj5EYzgGEJJAIAAyBT5zlnDsOWaThkq7PpjdfX7pzkh92flzZ5M7O/mdHV72ghYEJMKihIxgxE8BKLCAjAzuwemhFnBEXjN77i+QBjrluhfx8svfi8JPnez99Ob4jzAPBlBfXx8Ev1dsNAFACG4wQDcZqDADmAIIDvAPHRHEVDJLQd+hqZJamnguT2mFVudeTnR8GV56GO1WSQXuG/ky/e3g8vftfLqE3UEuGs4wAAAAASUVORK5CYII=",
    },
    "Stubborn": {
        "image": "13-reddit-1pv692p.png", "idx": 20,
        "ncc": 0.1725, "loioGain": 1,
        "data": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAFS0lEQVR42q1WXWgUVxT+ztnZmejaZFOXRBIhtYkh/iTEKIHWQn0qiKUqVGKfxELpaymtL/rQYil9EgqFPoqVFvVBK5aq9Se2VdAE0cZqjT8kG7VJuu5uYvYn7sy9pw93djObbLQFL7M7Z+bec745f9+9lErniAgAERGRiAgkxCEiJiIigIhAADzX5RCHwyEiACAGAb5s/jF3nKRUOleyPj09PTDwx8jISGdnV3Nzc9iyiMkoJpPJC73nMtnMxo2bGhqWEMFcoABMBYAckqlsKp1LT+QnJqcvX7m+6e0tS5cu2/n+h8Px0amMl8mqbE4/mXIPHTq2dt1rTU0tu/d8nsvrgiuuJ54ST4nSokW0VB5cwvI8b3IiPZFOP3063d93ZXh4WEQDAERp9ejvR7lstlB4evrUqYJbACCYCY5g3sHBBy0CIq0llUpdunRRKc+fEDEJUUrncrnk46QIIBCBGNvyPAARIebq6upoTZSZROTO4G3PU0ZVBMTMzESklBJ5xhdXAhAREDFRLBZrWb48EllkWRYRea7vATM3NjRWV1ebulJKBSGMPB+mZW6mAKLR2vXr37h7ZzCVSnV1rbMdGyARWFZoTVdXR0fHxES6paWlZLTonG9BKhUSPU5mqDhEJJ/P37t3d2pqqr29o7a2lolBRAQR3Lp1s6/vcmtrW3d394IFToUypUoAyVTW9EGpG8hvMIBMMwFEzDzbVqkV4MMA4DkIPH/GfF1zFwgqxTpYRUTPrKI58xI0R2Wvy9MrqDRZXkVaa9HarBCDN/Px8txSKfNmFoDWkkgk+vv7stms0rqcUkTKbVJgQml4nlbqOaiW53m9vee/O7C/c82aHTt2trWtED/FftlJuV0zlFJjY2PxkeG6uiXNza/aYaoQ41IfZDKZoaHhdDpdX7ektbUtxAF7VNKSkg8iSCaTP3x/8PQvp1etXLX3iy9ra6uZ5/GAiGKxxRwi13UnJtMjI/FIJMJMgVYSAFprZmZmgERkaOj+tevX4/H4k8nJ0dHRmpoZgPJ2c618PjcSj0OQyWSOHD5y7OhR27YjkUg+ny8UCgAZJjbREhERcIhFa8/zlFKZTObGjYHW1tZKXTwNfGuNj49fvXpVa4lGo7Zte56yLEsp7TiOU1UVtsImDyZSnueJiOM4lmUJkEgk3ELh5s0/t2zeAjtsPiOA8wj42Pr9t1/v37/nOE7P9vdisZjnerZtEzMRmNh2bEOizEzESnla66qqKsd2BDhx4vilixd7z597991t7atXhSwqj9I+AFZ/f1+h4La3r+7p2R6N1hruJGazGQdkLlEIMxETAdFozcMHD24PDh44sP/TT3Y1NNYHMrAdOAzAamtra2p65c0NG+rq6kOh0Cw6miOUHkGEtWvXvbN5q/XzT7ls9nEy2dBYX2yXrcCPvjw0PErEVVVOOBwO8t1cufgrMSFEkM1mE4mE4ziLF7+8cKHDbDh1BXAbAPAW/ZOY8nXnsOnMoYWIiMtJt4xNAxQ7SbSNcAYAsB76LFckmFkUK0HapLL3Qb4TgLC3aB3KPZP662tLimtnWlZkpn+NlkAIVug48bipQ9/nwGZAfpsPFBU/uHZ238LxPdaiyG7fRV+1uBJULGpfsKxDRKP/ZaMX7BL5ih/yypXwjx4v8NJ6j9JT+sZmuQC5AMaLHoLuk9/0YOw4FOCC/s8ZZ95x8KMQyN/0iXjT615NRECABp39zDJBp5n0gQKpCz6WNh3D/n6OObiAli9V0Ze08UU0rM5lnpk2BwImgMHBE0OAJ81WYawzldUPkX9AAgANEESDCP8C27zHW6wQUHYAAAAASUVORK5CYII=",
    },
    "Looker": {
        "image": "14-reddit-1qbosqq.png", "idx": 0,
        "ncc": 0.2144, "loioGain": 1,
        "data": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAHIUlEQVR42q1WS3McVxX+zrm3H9Mzo3lopJGFJFtOHFkPA7ErTiUbsqIgqUoVW7b8BvZs2bGABQEWYQNVFFRCFRRJSDm4iCsuwERILoIjPyTHelgzGo00j+7pvvewuDOy7Moyveiq7j5zzvm+853vDv38Jz+ScJrIAwGAtTZNU2utUqy19rRHzAQAABEBIBIRk5kkidM0ZWbf97X2tKeVUkQEkOfF5+evv/TSL0VYW1Uk0gIRI8kgjvt9IkT5yGRpHPd9LwjDnPY0AAIEgEi32zVZWq2Uy+USKx4kg/39RqPdKpVKQRAyc5qGm5uvWOGXr76loSIREZEkjpXiM/VJAJlND5oHx52uMVKpVEulMisWEQKsiMnS0lixXB6L8rler7e1tfngwWZqsnPnzlerNc/zCRLHhcPWLAAt5EEkS1NjTCHKlculXre3ee/B2upas9ksjpUWLi7loijgwCFI4kQpLpWKYRj2+/27d+9eu3bt4dZDYgqCXD5f1NqxTZ1ubf329zQgAA0GgzDwi8WCNbbRbKz9Z+3mJzfb7fb8+fNTZ6YHg0HgB0KASJL0i8W8HwTE1Gg01tbWVldXm80mgBcWFmdn56IoDxCR9HrV27ffZBEYY7IsDcOgkM8nSbKzs7Px+Ub7sG2MASBixVpHo0CMMVGUU4pFZH9/f2Njo9PpuPEftdtZmgKCYawMBjkNSJam1hoAAun3+9uPtrcfbVtrAXie5/s+KxYIBACYyfc9ZrbWHh8fN5vNLMucxIgZILhZiVMFaWtlkKZETExxEjdbzZ29nU6v41TrBb4fhIq1+4GIaK219ogoGSSNZmNvb88YQ0SsOIoipZVTGoEEQhB9eNje293tdjpfbD0qFvNHx+3jTkdoGOEHvh/4xCQiAAiUz+e01gCyNEviJE1TtyRaa6UYAEQAGuIF+NY/Pm3vSym4WPQWjhrh1r2Dw4OuYs999zzP0x4ROV5B4vk+EYlIZrI0Sx2TrgCzAiBuCBiSqmcmXrxw9nJ5bFKxStL+RHn+6KjzeH+vnxyLiFtQAkYUUeAHwwJZZjLjkAHQnqeUAoYjAOAmwUvPvVIfn3u0u3Hn/r+tNQvnryxfeHWsOO7aISLQqCmBiPT7fWuNDLU1bN+xZ4yx1opTHOBqc7020zzcXbtz/ebqn+4/XI9yxfnZ5fHyFLMCKDOZMWaYW8Ra0+31jLEiYq09aR+AWEnixGESDCcgItr3c7uNTSO9XtxqHT5WrAtRaaxYYSIAg2SQpRkcp4C1NstSESsiWZo5gQ5poSGRIgILEEDQKmUCd7qtIFRKUZL0QfC8gFlBhAjGZNYaNzUHYpCkWZYZazKTOSsFwMyFQrFcLnueHspBRKl4sn6HLawxqcNrxbmqTU3CzGGQi6K85wfOogVgIu0FnW4/jmMinpiYmJmZ0VqHYTgzMzN39lwY5tzCEmeTk59/9zs/1mIsEVsrRKy1LyL9ficdJOfOzlfHxy99/Zvj1XGIjMwage+3D49aBy2luD45tbS0nMtF9frU4uJSpVJ1QgIwN3frtW/9CoAGSRgU2oddgl8p1ZI0aR3tFsZyr738Ri6Xi6JIKbecAARETpEiHhEqldqVK1cvXXrR87wwDLXWTv0XF/5+5cq7nhcD0HHS/9rU862jvdCP5mdXWu29L3Y/m5quVapVrbVbMZd5WAIAwUlAKR3ldZSnk+NOIMuLH62sfFgoNAF0j6GWFi6PFSYma7P12lyaJhubtx4fbjx3YS7KR+T8aHQ/OThxSvxPDlIAwPLy31aWr1WrjwA0dvHO29D3tz/a2XtYiCrGmk6vEZuDialSuVImGlqik6DIkJ+nkDhjAxEJQAsLNy6tfFCp7Lrq7RZuvA99+eqnNz5uPHzsgyhfiKanp6ZnzihmjNI7CdEp/4IjjEYzEWFlzs6tX736TqHQchGtfdxZBRNIBO+9//3G/vQJ/Kf+Qzzz8uTx5CUBoDDovf76z7ROT3r/+D28+zYUg6x1AL+yK+njL7/Dn38DJjCDe70ivtLrj7/GX38PZjCBCap6nM0vSrH81WT/7U/xr+sYJCACERRD72/bP7xFYR5PET3SHTsjHj2ensZpubrxC/DZuvQ6T4KJoKMAO3fdIXpK3KNcT+6nstPpuJOGnMgMfE9SAwKY4GnoYii9AVt5Jv5LrmcL4EugBB4ZC2OFCYFGrQgdaBDJIKM99Y0Db/EU4uE6+Sx5H8WIAg9EYEZOIwogQDfBYRftLo4HkBHMrieDTIhQ1c2L4QcaQKBFhP6r3/gk/CEHYycdsoCBksqer9lL86peV1oh8FGLUC9CgK0WWlu4d1fWd6UrbAFhgIaY6tn6dOcH2giRiK+tba7H6p+52VdJh0NrAwRIrVW2P1/AtxfGqmPkewhHLL1Qw9kqJnKiTPK/RtCxNLBkePh5T6/8ovLh/wHm4uiIWXHZlwAAAABJRU5ErkJggg==",
    },
    "Windy": {
        "image": "14-reddit-1qbosqq.png", "idx": 18,
        "ncc": 0.2940, "loioGain": 1,
        "data": "data:image/png;base64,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",
    },
}
assert len(HARVEST) == 6

HARVEST_V4: dict[str, dict] = {
    "Buoyant": {
        "image": "19-perfect-A-light.jpg", "idx": 0, "gifted": False,
        "data": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAGJUlEQVR42pWWT48cVxXFz7nvvqqu7p4Zj8d2EsPCcmQUIghRhKIsEHsWiC/CB4DvwIYFX4JvwBaxQoRIITEOItjEduI/87e7p7vq1bv3shgnyKYnEndRVdKpd37vHt3SK/7ql79fm5UIF8yS7jBlSbwoAF/fLx4BIBJeKgIBIAKFAUltTb0PC1kRtjPsqlfvGRtlwBjeQMRDE78xiIgL74ggScrLAEQQCBIirMIzDk9jfZSqE3v9uVb3QXwQgaRUfV1rzkkoDBAkQAoCIAggAPKl/ZMkIgJAiqDw4ebsUVMPSdHJoqtqCUQoADAiPIlDYBfWFBCUiyBeXMD/iehFeooY4av1Mma7oASaTVK93u5d/+bl/N91QgrIgL/ix1cAL4m5ph/feBMXvVYAUMglC0QQL3r/lvpWHgDoupatQqM5pSSg+P/n+Crgw8WzrcI85f08uTnfD7WOGb2xa87ps1o0qGChDwyTRhKl1rnLdsBiul3ova7q8vhsc6Ob3pjuzTX5UJsmWZKo7u4iaSYyhlgAqptaLwFMfKvQ1lg3PJPaL46HcXxzel0h2XnWIEgNTg25RnKDhDU8sX47YHe9HaDmZAywyO3ZsCk7cLK34avNuh+LI95o5vt5Oi1QCAP1knHQ7wxpq7DTzqk4q+uBBKJIHG+WR+eroxj6FEjSD+W5nX7vyutzJJjTLwG8M9nbKnhiVV6bdBitein9+v7y+HCCiNS34cqx1tVgB+Ny1u6qxx6a7YBeLokIIgYF2klnqXm2WQ8wUzVnIZwxCto2925juDgav2RMC227Ep6CGhzcVdTGEWQQFWRQAS+DIZhZ4WphZpds1MatgkGccIp6pvtO2+0MttwU1yZXTAzTFa7kfKVpvdQC9rhkTOWyBuiWpKbIFaWUtp20kDYISIzWBa94vqnzDuJj9TaP2P6Fa62XhMcU4XAbA1lT1NWtBvvFnpdzd28lHUy7aXIr61G59oq4BDDGZnsHUAQDnoOjjdUrNXXd9M6oHiCpoLi7m6scr1d93R41/7T4Td+Xxw+e/PWPH3/0h6e78fbNGz9UvQLJEHGJDs166M9rscTU5NvNVXe38BCEiCU5HDcnw6bA581kPzUTqjoCdnGWKgSTud95+/re/N3F4788vnvYD6e72HMihBQW4qyUU4kiEu5lcTzRRlVHjyFsTHFiw5AF2oxmHPs9yXOnRgTgiHS0fGi2vH3ntf2DWd/Lwwdntpl2+SCICAfCxPvwdU5Dq5tG+pyPxA4xHsEWjGPFpslDk4uqgXUYw2pbahMMc3Okvd2m6cb3P3gHLZdnce9vz/rFdDK5anBnOBxhWZKZOWlmm0b7zCFLTclUjRKSEBJUoDETici1NiqOqBQdVvXwyXExS6apUWfv2tdUEkRREmQSKYJJ0i7kdKhfdAiIQSnwgDrhCWAEjRNvmmrn5/3xDEkJT1nfuD17691bzWynjuPho698eahltOVaQCMRKJUiTJJy6toecuUDR3Nx6AbNqQQISGCESarmR14/Qxnc+grRn/z8+3d+dItJ16erf3786Xj0ZNofxurzyqCEA2tDUhagptnaJor3IlLAgwHWKhSEgERSGTJW6L/ojz9c4jDKqUjWn/7sfWg+PV7d//TBw3v3o1/Nm3aenIwkQUQBQpEjxgi3BkZLKeAOHyMBloXhIMiKjJr96W73bD9t0FdR18f3zk9OFv/67PO///mT4dF6v+3aDLImRmIkuKYYEhokG8W8S2YkEkMjQjSzxFgBCqOLmI+H7fDvq93pFO4uItTf/fq3fSktMcuTa203lxAOoH39IxdNhhMJDHgRI86BGaPTADzDzQDNUG6m5cl0eXfHnuy3NRd3VU/Ut/azuYabl6rWCyAEiAhALhAQIsGE64kupvawiFZeM7ZVSAgZGos8fjldf3LNH+y3J114AKpeBekX740TeAM0QKtoc0gCCE1QYUqijAjJjJzMxSb1FBECgOYyKBaT+ny++cdr40fflbvX28MdnquHqoKSsmtHkIGoHnS0MGoamzQiBFCSEWNDEBKBGftJPD4oT8/Hgy/TDxZys8H69bh3HQ+ncq7SAwUAU8NQqJbY/AeB4McJNTGwKQAAAABJRU5ErkJggg==",
    },
    "Vicious": {
        "image": "20-perfect-B-red.jpg", "idx": 14, "gifted": False,
        "data": "data:image/png;base64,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",
    },
    "Stubborn": {
        "image": "20-perfect-B-red.jpg", "idx": 17, "gifted": False,
        "data": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAE2ElEQVR42q1WW2tdVRCembX2zulJz0mht/QCzUOiom0fiiK29dIH82RRRBBffFD8Bf0L9QI+CPVF+iCib0WIeEHEJrRQvEKb1gpBU6LpsTSJTdKTnnP2XpdvfNjJ6amcNAl0WA9r75n9fTOz18wavnR53DlHK6JKqlDVGKIqoApoq9HK83xubi7P81u3btXr9TzPRQRoqYqqIZU7jWiZDU+Uyn9Wqw3OloaPVg4f7OGhhx4JISyjrzAoERMpEQAlEhImjjESUZIk3nkojDEqyqQMJaIYredgBEzwoVlBaXDn7McfPW5KPeUYYgwRsVgAoKreBwAKRQQpee+hCDEEH0RERKAIAQiAglVVESlTZWXDKWJE3gh5a95u27rNWktEzExETFxEY62t9lWr1WqSJD746ubqli1bbGqtWOLCjkVESYVFRIwxxYeI0VNL+XZvMp6E3/nGjZvUXTRJkjRNmRnQNE1LpZSIVZWIlp0h7bDnrigMoLuCWVVVtYgMADMX+44TsaxVVRHpjqOKVSLgDpS7iER3adoEK6puKN67rgprk/bee0ekIkaEmQ1tRO6Xos5UFFkiYmNkQwQW6B6aMXcJ8tyNjo5duHBheHj42LFnN0RAzoeuSzvk6tWJpw4/s2fvwHPHnp+amgohhBBijLoOsfPz812Jd+7Y3t7fnJmZnZ0FMDk5OT09PTAwsFpiu6Rofn5hTYJ6ve6dExEAMzMznYdnbYKFhfk1jZrNpvPeGAPVUqlUnPoYY7t670fAvPapKPUkiRUiJdZKpaKqMcbVKuv/BAMD+9Y0OnjwwODg4MTERF9fX6VSEZEQwjoJ2PnYVZHYu98750dHx0ZGRo4cOfLKKy+Xy+X7t4d7CELAmnUAFN2CAW1jrpdgtR7yoMQ+cESoqhKTKisI8sAjYAKxgoQoWm7J+ktm3QyBKIKJOCf9W6av/xOhIUKJdH0SY2w3IgDFY8dfFWLHrKw3Q/jUXL58pb+/f2hokJbnlWVZzb+igJeWlq5du1av16vVKjOLdGbCMC8JLUQaieY07d6994033/IhZrkLEW2/VnPfOddsNk+cODE0NHTo0KHz58+HEO6xR4Y4nfuTTb/Po2wBql2vvX3y3XJ5U5qmRiTLMu99cWO2h4ziimZmYllcXDx79lzjTlZv5KPnvj/69JOAETbgTDRlakb9DHw64ZpGWGG6PH7lyvhvYsQaK0accwCoGL6YiEhEFBpjFCOI0SZJ8J6ZI4zPrcIKEUkUSoivR/+Vi1+YnlnVxIjYvXt2gTiEYK1tTxJFTjvHiOKSEZFSyRbva7Vali1MT041bue9FQ8pG1XPo7AfpuaGUk5skJf44sVLSWKzLOvt7bXWxhjboMujGDNWRESsTXp60mazderUqW++PlMu73jnvfePHx8WyZTGAn+g+ClhInICu1TbTh5aDIAecAgOzqv3WFnqgwYH5+ELlYvOBe/gf/jlx8f2P9Hf//DxF1+f/OtGwMUsvJC5TS6kIZYQeHG68uWpVFSbxBlxxpwJByFiVaaVpUoKIWLSQkUKEQjpgf2PvvbqS3t2b729UJu7+UegMdJfUzFM0AA0dn975s5CDQx8Agob6QRGSUlBRM3Wwuzsv9ZI/66tZD8X+tmyiR6C0qXvNo+fb6Z05z+QptQwaNvuXgAAAABJRU5ErkJggg==",
    },
    "Demon": {
        "image": "19-perfect-A-light.jpg", "idx": 38, "gifted": True,
        "data": "data:image/png;base64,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",
    },
}
assert len(HARVEST_V4) == 4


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
    iw, ih = im.size
    for y in range(ih):
        for x in range(iw):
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
def notice_date() -> str:
    """Deterministic NOTICE date: SOURCE_DATE_EPOCH or the frozen generation date (F2)."""
    epoch = os.environ.get("SOURCE_DATE_EPOCH")
    if epoch is not None:
        return datetime.fromtimestamp(int(epoch), timezone.utc).date().isoformat()
    return "2026-12-27"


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

    # 4. Keep the 34 synth-slot entries verbatim (frozen, LOIO-validated
    #    baseline) and apply the 6 F03 + 4 V4 harvested real crops 1:1 to their slots.
    synth: list[dict] = [dict(t) for t in raw[len(real):]]
    assert len(synth) == 34 and all(t["src"] >= SYNTH_SRC_BASE for t in synth)
    assert {t["bee"] for t in synth} == set(bees) - set(clean_by_bee)
    harvested = 0
    for t in synth:
        h = HARVEST.get(t["bee"])
        if h is not None:
            t["data"] = h["data"]
            harvested += 1
    v4_harvested = 0
    for t in synth:
        h = HARVEST_V4.get(t["bee"])
        if h is not None:
            t["data"] = h["data"]
            v4_harvested += 1
    assert harvested == len(HARVEST) and v4_harvested == len(HARVEST_V4)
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

    synth_only = [t for t in synth if t["bee"] not in HARVEST]
    synth_nearest = []
    for t in synth_only:
        e = sobel_edge(gray(decode_png(t["data"])))
        others = sorted(((dot(e, sobel_edge(gray(decode_png(o["data"])))), o["bee"])
                         for o in out if o["bee"] != t["bee"]), reverse=True)[:2]
        synth_nearest.append((sum(s for s, _ in others) / 2, t["bee"], [b for _, b in others]))
    print(f"  synthesized (28) mean edge-NCC vs 2 nearest other bees: "
          f"{sum(s for s, _, _ in synth_nearest) / len(synth_nearest):.3f}")
    print(f"  harvested (6) alignment edge-NCC: "
          f"{', '.join(f'{b}={HARVEST[b]["ncc"]:.3f}' for b in sorted(HARVEST))}")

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
Generated: {notice_date()}
Generator: scripts/gen_templates.py (Pillow; pure Python)

CONTENTS
--------
{len(real)} real 32x32 in-game Hive View screenshot crops (entries 0..{len(real)-1}, src = hive slot index),
kept verbatim and in their original order, covering {len(clean_by_bee)} bees:
{', '.join(sorted(clean_by_bee))}.
{len(HARVEST)} LOIO-validated harvested real 32x32 crops (1:1 replacements in synth slots for
{', '.join(sorted(HARVEST))}) and {len(synth) - len(HARVEST)} synthesized 32x32 templates
(entries {len(real)}..{len(out)-1}, src = {SYNTH_SRC_BASE}+index), covering the remaining
{len(synth)} bees (32 previously missing + 2 quarantined).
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

HARVEST PROVENANCE (QR-09 / QA25 R4 E-lite, LOIO-validated)
----------------------------------------------------------
6 synth-only bee slots were replaced 1:1 with real 32x32 crops harvested from
labeled cells of the user-supplied corpus screenshots (manual grids from
docs/corpus/labels.json; exact samplePatch geometry at shift (0, 0)). Every
crop passes the face-alignment quarantine criterion above (edge-NCC >= 0.15
against the HiveUtils face composited on the crop's measured box colour) and
has a strictly positive leave-one-image-out (LOIO) top1 contribution on the
9 labeled corpus images: for each held-out image H, templates harvested from
images != H improved top1 vs the frozen synthetic templates (79 -> 88, +9).
Slots without a LOIO-positive real crop keep their synthetic template.

  bee        source image                     idx  face NCC  LOIO gain
""" + "\n".join(
        f"  {b:10s} {HARVEST[b]['image']:32s} {HARVEST[b]['idx']:3d}  "
        f"{HARVEST[b]['ncc']:7.3f}   +{HARVEST[b]['loioGain']}"
        for b in sorted(HARVEST)
    ) + """

License basis: these crops are derived from user screenshots of the game
(Bee Swarm Simulator); game art (c) Onett Studio / Roblox. No new assets were
downloaded. Crops are stored as lossless 32x32 RGB PNG data URIs; template
count (56) and dimensions (32x32) are unchanged (bundle-neutral).

V4 LARGE-CELL HARVEST (user-verified perfect shots A/B, corpus+cross-shot validated)
----------------------------------------------------------------------------------
4 additional synth-only bee slots were replaced 1:1 with digit-stripped real
32x32 crops from the user-mapped perfect shots (dev/corpus/19-perfect-A-light.jpg
and 20-perfect-B-red.jpg; 50/50 user-verified species/gifted labels in
dev/perfect50/). Crops use the exact V4 samplePatch geometry for large cells
(0.60*ch; A grid cx=80 cy=92 cw=94.867 ch=89.189, B grid cx=190 cy=200 cw=125
ch=110), with the upper/lower edge digit bands painted from adjacent clean
columns before PNG encoding. Tight 0.60*ch crops exclude the gold gifted ring
(measured box RGB non-gold), so a gifted source cell yields a clean standard
template; gifted status remains the dedicated ring classifier's responsibility.
Face-occluding beequip cells (A14/A15/A21/A30/A43, B28) are excluded.
Selection was by held-out corpus top1 gain (585 labeled cells across 18 other
screenshots) plus cross-shot A/B checks, not in-sample A/B alone:
  corpus 152 -> 162/585 (+10), 59-subset 34/59 (=), okPrec 57/93 -> 55/85,
  LOO 20/22 (=), B 8/12 (=), real-shot 35/39 (=), A-auto 16 -> 23/50 (+7),
  B-manual 30/50 (=), templates.json gzip 92,376 -> 92,538 B (cap 95,000 B).

  bee        source image                     idx  gifted  corpus delta
  Buoyant    19-perfect-A-light.jpg             0  no      +3
  Vicious    20-perfect-B-red.jpg              14  no      +4
  Stubborn   20-perfect-B-red.jpg              17  no      +3
  Demon      19-perfect-A-light.jpg            38  yes     +1 (net +10, 12 gains / 3 losses)

SOURCES / ATTRIBUTION
---------------------
- Face silhouettes: src/assets/bees/faces-<Bee>.webp, transparent 64x64
  HiveUtils silhouettes (https://hiveutils.github.io/). Game art (c) Onett
  Studio / Roblox. No new assets were downloaded for this generation.
- Real crop templates: the 24 pre-existing entries of src/data/templates.json
  (2026 Hive View screenshots), minus the 2 quarantined entries above, plus
  the 6 LOIO-validated harvested crops listed above (user screenshots of the
  game; game art (c) Onett Studio / Roblox).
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
the 12 retained real bees: 64x64 webp resized to {cal_size}x{cal_size} (LANCZOS)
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
Mean edge-NCC of the 28 synthesized templates vs their 2 nearest other bees:
{sum(s for s, _, _ in synth_nearest) / len(synth_nearest):.3f}.
Top 10 closest distinct bee pairs by edge-NCC (confusion risk):
""" + "\n".join(f"  {a:12s} <-> {b:12s} {score:.3f}" for score, a, b in pairs[:10]) + f"""

Self-match sanity: PASS (46/46).

KNOWN RISKS
-----------
- Synth-vs-real transfer for the 28 remaining synthesized templates is
  still only proxied by the alignment NCC above (frozen LOO 19/22 on the
  synthcomp fixtures); 6 synth-only slots now have LOIO-validated real crops
  from the labeled corpus. Bear and Bumble still depend entirely on
  synthesized templates (no real anchor remains for either bee).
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
