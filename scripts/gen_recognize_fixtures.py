#!/usr/bin/env python3
"""Generate headless RGBA fixtures for src/lib/recognize.test.ts.

Decodes every 32x32 PNG data URL in src/data/templates.json into raw row-major
RGBA bytes (base64) so bun:test can exercise the pure RGBA recognizer core
without DOM, canvas or Image. Additionally emits 14 synthesized face-composite
fixtures (kind='synthcomp', src=9000+i) for the leave-one-out transfer test:
each of the 14 original real bees' face webp composited on its own measured box
colour at the calibrated geometry (40x40, offset (-4, 0)).

Run: python3 scripts/gen_recognize_fixtures.py (requires Pillow: pip install Pillow)
"""

from __future__ import annotations

import base64
import importlib.util
import io
import json
import sys
from collections import defaultdict
from pathlib import Path

from PIL import Image

sys.dont_write_bytecode = True  # importing gen_templates.py should not litter __pycache__

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "src/data/templates.json"
OUT = ROOT / "src/lib/recognize.fixtures.json"

# Reuse the templates lane's measured box sampler, calibrated face geometry and
# frozen quarantined crops (sibling scripts are not a package, so load by path).
spec = importlib.util.spec_from_file_location("gen_templates", ROOT / "scripts/gen_templates.py")
assert spec and spec.loader
gt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gt)


def rgba_b64(img: Image.Image) -> str:
    return base64.b64encode(img.convert("RGBA").tobytes()).decode("ascii")


def main() -> None:
    templates = json.loads(TEMPLATES.read_text(encoding="utf-8"))
    fixtures = []
    for t in templates:
        data_url: str = t["data"]
        raw = base64.b64decode(data_url.split(",", 1)[1])
        with Image.open(io.BytesIO(raw)) as im:
            rgba = im.convert("RGBA")
            if rgba.size != (32, 32):
                raise ValueError(f"expected 32x32 template, got {rgba.size}")
            pixels = rgba.tobytes()
        fixtures.append(
            {
                "bee": t["bee"],
                "src": t["src"],
                "rgbaB64": base64.b64encode(pixels).decode("ascii"),
            }
        )

    # Reconstruct the 24-crop baseline (22 retained real crops + 2 frozen
    # quarantined crops) to measure each of the 14 real bees' own box colour.
    baseline_by_key = {(t["bee"], t["src"]): t for t in templates if t["src"] < gt.SYNTH_SRC_BASE}
    baseline_by_key.update(
        {k: {"bee": k[0], "src": k[1], "data": d} for k, d in gt.QUARANTINE_CROPS.items()}
    )
    baseline_by_bee: dict[str, list[dict]] = defaultdict(list)
    for key in gt.BASELINE_ORDER:
        baseline_by_bee[key[0]].append(baseline_by_key[key])
    assert len(baseline_by_bee) == 14, f"expected 14 baseline bees, got {len(baseline_by_bee)}"

    for i, (bee, crops) in enumerate(baseline_by_bee.items()):
        box = gt.mean_rgb([gt.box_rgb(gt.decode_png(t["data"])) for t in crops])
        comp = gt.compose_face(bee, box, gt.FACE_SIZE, gt.FACE_OFFSET)
        fixtures.append(
            {
                "bee": bee,
                "src": 9000 + i,
                "kind": "synthcomp",
                "rgbaB64": rgba_b64(comp),
            }
        )

    OUT.write_text(json.dumps(fixtures, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {len(fixtures)} fixtures to {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
