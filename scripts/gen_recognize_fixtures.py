#!/usr/bin/env python3
"""Generate headless RGBA fixtures for src/lib/recognize.test.ts.

Decodes every 32x32 PNG data URL in src/data/templates.json into raw row-major
RGBA bytes (base64) so bun:test can exercise the pure RGBA recognizer core
without DOM, canvas or Image. The 14 synthesized face-composite fixtures
(kind='synthcomp', src=9000+i) are frozen verbatim from the committed
recognize.fixtures.json: they were generated from the original 128x128
HiveUtils webps, while the current webps are 64x64, so recomputing them would
drift the committed fixtures. This makes regeneration byte-identical
(idempotent) including the 6 F03 harvested slots.

Requires Pillow == 13.0.0 (set PYTHONPATH or install Pillow==13.0.0).
Run: python3 scripts/gen_recognize_fixtures.py
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from fixtures import assert_pillow, decode_png_rgba, encode_rgba_b64  # noqa: E402

assert_pillow()

TEMPLATES = ROOT / "src/data/templates.json"
OUT = Path(os.environ.get("RECOGNIZE_FIXTURES_OUT", ROOT / "src/lib/recognize.fixtures.json"))
EXPECTED_SYNTHCOMP = 14


def main() -> None:
    templates = json.loads(TEMPLATES.read_text(encoding="utf-8"))
    existing = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else []
    frozen_synthcomp = [f for f in existing if f.get("kind") == "synthcomp"]
    if len(frozen_synthcomp) != EXPECTED_SYNTHCOMP:
        raise SystemExit(
            f"expected {EXPECTED_SYNTHCOMP} frozen synthcomp fixtures in {OUT}, "
            f"got {len(frozen_synthcomp)}; refusing to regenerate them from 64x64 webps"
        )
    retained_bees = {t["bee"] for t in templates if t["src"] < 1000}
    assert len(retained_bees) == 12, f"expected 12 retained real bees, got {len(retained_bees)}"
    assert retained_bees <= {f["bee"] for f in frozen_synthcomp}, "synthcomp bee coverage drift"

    fixtures = [
        {"bee": t["bee"], "src": t["src"], "rgbaB64": encode_rgba_b64(decode_png_rgba(t["data"], t["bee"]))}
        for t in templates
    ]
    fixtures.extend(frozen_synthcomp)

    OUT.write_text(json.dumps(fixtures, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {len(fixtures)} fixtures to {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
