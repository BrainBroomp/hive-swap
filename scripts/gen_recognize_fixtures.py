#!/usr/bin/env python3
"""Generate headless RGBA fixtures for src/lib/recognize.test.ts.

Decodes every 32x32 PNG data URL in src/data/templates.json into raw row-major
RGBA bytes (base64) so bun:test can exercise the pure RGBA recognizer core
without DOM, canvas or Image.

Run: /tmp/opencode/imgvenv/bin/python scripts/gen_recognize_fixtures.py
"""

from __future__ import annotations

import base64
import io
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "src/data/templates.json"
OUT = ROOT / "src/lib/recognize.fixtures.json"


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
    OUT.write_text(json.dumps(fixtures, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {len(fixtures)} fixtures to {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
