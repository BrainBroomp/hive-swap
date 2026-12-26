#!/usr/bin/env python3
"""Generate deterministic RGBA fixtures for scripts/bench-recognize.ts.

Outputs (idempotent) to /tmp/opencode/bench-fixtures/:
  old-templates.rgba.json  -- 24 patches from 8558507:src/data/templates.json
  old-fallback.rgba.json   -- 46 alpha glyphs from 8558507:src/data/fallback.json
  new-templates.rgba.json  -- 56 patches from current src/data/templates.json
  docs-shot.rgba.raw       -- raw RGBA32 bytes of docs/import-review-en.jpg
  docs-shot.meta.json      -- {w, h, src}
"""
import base64
import io
import json
import subprocess
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = Path("/tmp/opencode/bench-fixtures")


def git_json(rev: str, path: str):
    return json.loads(subprocess.check_output(["git", "show", f"{rev}:{path}"], cwd=ROOT))


def decode_png_rgba(data_uri: str) -> bytes:
    raw = base64.b64decode(data_uri.split(",", 1)[1])
    im = Image.open(io.BytesIO(raw)).convert("RGBA")
    if im.size != (32, 32):
        im = im.resize((32, 32), Image.Resampling.BILINEAR)
    return im.tobytes()


def write_patches(entries, out_name: str, with_src: bool) -> None:
    patches = []
    for e in entries:
        p = {"bee": e["bee"], "rgbaB64": base64.b64encode(decode_png_rgba(e["data"])).decode("ascii")}
        if with_src:
            p["src"] = e.get("src", -1)
        patches.append(p)
    (OUT / out_name).write_text(json.dumps(patches, separators=(",", ":")))
    print(f"{out_name}: {len(patches)} patches")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    write_patches(git_json("8558507", "src/data/templates.json"), "old-templates.rgba.json", True)
    write_patches(git_json("8558507", "src/data/fallback.json"), "old-fallback.rgba.json", False)
    write_patches(json.loads((ROOT / "src/data/templates.json").read_text()), "new-templates.rgba.json", True)

    shot = ROOT / "docs/import-review-en.jpg"
    im = Image.open(shot).convert("RGBA")
    (OUT / "docs-shot.rgba.raw").write_bytes(im.tobytes())
    (OUT / "docs-shot.meta.json").write_text(
        json.dumps({"w": im.width, "h": im.height, "src": "docs/import-review-en.jpg"})
    )
    print(f"docs-shot.rgba.raw: {im.width}x{im.height} (aspect {im.width / im.height:.4f}, 16:9 = {16/9:.4f})")


if __name__ == "__main__":
    main()
