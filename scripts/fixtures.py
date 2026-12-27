#!/usr/bin/env python3
"""Shared Pillow fixture helpers (QR-86 D2/F1/F4/F5)."""
from __future__ import annotations

import base64
import io
import sys
from pathlib import Path

import PIL
from PIL import Image

PILLOW_VERSION = "13.0.0"
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"}


def assert_pillow() -> None:
    if PIL.__version__ != PILLOW_VERSION:
        raise SystemExit(
            f"Pillow {PILLOW_VERSION} required (got {PIL.__version__}); "
            f"set PYTHONPATH or install Pillow=={PILLOW_VERSION}"
        )


def decode_png_rgba(data_uri: str, label: str = "template") -> bytes:
    """Decode a 32x32 PNG data URI to raw RGBA bytes; never silently resize."""
    raw = base64.b64decode(data_uri.split(",", 1)[1])
    with Image.open(io.BytesIO(raw)) as im:
        rgba = im.convert("RGBA")
        if rgba.size != (32, 32):
            raise ValueError(f"{label}: expected 32x32 template, got {rgba.size}")
        return rgba.tobytes()


def encode_rgba_b64(rgba: bytes) -> str:
    return base64.b64encode(rgba).decode("ascii")


def build_corpus_fixtures(src_dir: str, out_dir: str) -> int:
    """Decode every image in src_dir to collision-free raw RGBA files + meta.json."""
    import json

    src = Path(src_dir)
    out = Path(out_dir)
    if not src.is_dir():
        raise SystemExit(f"corpus directory not found: {src}")
    out.mkdir(parents=True, exist_ok=True)
    # Remove stale .rgba files so deleted/renamed corpus images cannot linger.
    for stale in out.glob("*.rgba"):
        stale.unlink()
    files = sorted(
        p for p in src.iterdir()
        if p.is_file() and p.suffix.lower() in IMAGE_EXTS
    )
    meta = []
    for idx, p in enumerate(files):
        with Image.open(p) as im:
            rgba = im.convert("RGBA")
            raw = f"{idx:02d}-{p.stem}.rgba"
            (out / raw).write_bytes(rgba.tobytes())
            meta.append({"image": p.name, "raw": raw, "width": rgba.width, "height": rgba.height})
    (out / "meta.json").write_text(json.dumps(meta, indent=1) + "\n", encoding="utf-8")
    return len(meta)


if __name__ == "__main__":
    assert_pillow()
    if len(sys.argv) != 3:
        raise SystemExit("usage: fixtures.py <corpus_dir> <out_dir>")
    print("fixtures:", build_corpus_fixtures(sys.argv[1], sys.argv[2]))
