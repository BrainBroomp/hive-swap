#!/usr/bin/env python3
"""Generate deterministic RGBA fixtures for scripts/bench-recognize.ts.

Outputs (idempotent) to $BENCH_FIXTURES_DIR or <tempdir>/hiveswap-bench-fixtures:
  old-templates.rgba.json  -- 24 patches from 8558507:src/data/templates.json
  old-fallback.rgba.json   -- 46 alpha glyphs from 8558507:src/data/fallback.json
  new-templates.rgba.json  -- 56 patches from current src/data/templates.json
  docs-shot.rgba.raw       -- raw RGBA32 bytes of docs/import-review-en.jpg
  docs-shot.meta.json      -- {w, h, src}

Requires Pillow == 13.0.0 (set PYTHONPATH or install Pillow==13.0.0).
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from fixtures import assert_pillow, decode_png_rgba, encode_rgba_b64  # noqa: E402

assert_pillow()
OUT = Path(os.environ.get("BENCH_FIXTURES_DIR", Path(tempfile.gettempdir()) / "hiveswap-bench-fixtures"))


def git_json(rev: str, path: str):
    try:
        return json.loads(subprocess.check_output(["git", "show", f"{rev}:{path}"], cwd=ROOT))
    except (subprocess.CalledProcessError, FileNotFoundError) as exc:
        raise SystemExit(
            f"cannot read {rev}:{path} from git history (full clone required for OLD baseline): {exc}"
        )


def write_patches(entries, out_name: str, with_src: bool) -> None:
    patches = []
    for e in entries:
        p = {"bee": e["bee"], "rgbaB64": encode_rgba_b64(decode_png_rgba(e["data"], out_name))}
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
    from PIL import Image
    with Image.open(shot) as im:
        rgba = im.convert("RGBA")
        w, h = rgba.size
        (OUT / "docs-shot.rgba.raw").write_bytes(rgba.tobytes())
    (OUT / "docs-shot.meta.json").write_text(
        json.dumps({"w": w, "h": h, "src": "docs/import-review-en.jpg"})
    )
    print(f"docs-shot.rgba.raw: {w}x{h} (aspect {w / h:.4f}, 16:9 = {16/9:.4f})")


if __name__ == "__main__":
    main()
