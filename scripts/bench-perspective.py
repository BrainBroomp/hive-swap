#!/usr/bin/env python3
"""Perspective-warp fixtures for the HiveSwap board-rectification experiment.

  /tmp/opencode/imgvenv/bin/python scripts/bench-perspective.py

Loads dev/corpus/16-reddit-vfreobi8bz5g1.jpeg (angled 3D board photo),
rectifies the board plane with a 4-corner homography (Pillow PERSPECTIVE),
and writes raw row-major RGBA fixtures for scripts/bench-perspective.ts.

Corner estimates (original 3024x4032 pixels, TL/TR/BR/BL of the hex-grid
bounding quad) were refined visually against 100px/200px coordinate overlays:

  v1 initial: (525,580) (2120,580) (1900,3240) (540,3240)
      -> hexes uniform and front-facing, but outermost columns/rows clipped.
  v2 final:   (420,500) (2220,500) (2020,3320) (420,3320)
      -> all 5 columns x 10 rows inside frame, hexes ~280x280 uniform,
         odd columns shifted down by ch/2 (matches cellCenter convention
         with cx=220, cy=180, cw=280, ch=280, rows=10).

Also emits a mild-tilt control warp of 01-reddit-1x4wbxj.jpeg (photo of a
flat screen, slight keystone) for comparison.
"""
import ctypes
import glob
import json
import os
import sys

# Pillow's _imaging needs libz.so.1; preload from the nix store when running
# outside the devshell (same trick as scripts/bench-corpus.ts pythonEnv()).
for _p in glob.glob('/nix/store/*-zlib-*/lib/libz.so.1'):
    try:
        ctypes.CDLL(_p)
        break
    except OSError:
        pass

# Locate Pillow in the nix store if bare python3 does not have it on sys.path.
try:
    from PIL import Image, ImageDraw
except ImportError:
    for _p in sorted(glob.glob('/nix/store/*-pillow-*/lib/python*/site-packages')):
        if os.path.isdir(_p):
            sys.path.insert(0, _p)
            break
    from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CORPUS = os.path.join(ROOT, 'dev', 'corpus')
OUT = '/tmp/opencode/perspective'
FIX = os.path.join(OUT, 'fixtures')

IMG16 = '16-reddit-vfreobi8bz5g1.jpeg'
IMG01 = '01-reddit-1x4wbxj.jpeg'

# Board quad corners in source-image coordinates: TL, TR, BR, BL.
QUAD16_V1 = [(525, 580), (2120, 580), (1900, 3240), (540, 3240)]
QUAD16_V2 = [(420, 500), (2220, 500), (2020, 3320), (420, 3320)]
SIZE16 = (1500, 2820)

# Mild case: photo-of-screen keystone quad (TL, TR, BR, BL) on 3024x4032.
QUAD01 = [(330, 340), (2810, 660), (2640, 3800), (150, 3800)]
SIZE01 = (1900, 1760)


def solve(matrix, rhs):
    """Gaussian elimination with partial pivoting (pure stdlib)."""
    n = len(rhs)
    m = [row[:] + [rhs[i]] for i, row in enumerate(matrix)]
    for i in range(n):
        p = max(range(i, n), key=lambda k: abs(m[k][i]))
        m[i], m[p] = m[p], m[i]
        piv = m[i][i]
        if abs(piv) < 1e-12:
            raise ValueError('singular perspective system')
        for j in range(i, n + 1):
            m[i][j] /= piv
        for k in range(n):
            if k == i:
                continue
            f = m[k][i]
            for j in range(i, n + 1):
                m[k][j] -= f * m[i][j]
    return [m[i][n] for i in range(n)]


def perspective_coeffs(dst_quad, src_quad):
    """Pillow PERSPECTIVE coeffs mapping output (x,y) -> input (u,v)."""
    a, b = [], []
    for (x, y), (u, v) in zip(dst_quad, src_quad):
        a.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        b.append(u)
        a.append([0, 0, 0, x, y, 1, -v * x, -v * y])
        b.append(v)
    return tuple(solve(a, b))


def dst_quad(w, h):
    return [(0, 0), (w, 0), (w, h), (0, h)]


def warp(im, quad, size):
    return im.transform(size, Image.Transform.PERSPECTIVE,
                        perspective_coeffs(dst_quad(*size), quad),
                        Image.Resampling.BICUBIC)


def write_rgba(im, name, meta):
    path = os.path.join(FIX, name + '.rgba')
    with open(path, 'wb') as f:
        f.write(im.convert('RGBA').tobytes())
    meta.append({'name': name, 'raw': name + '.rgba',
                 'width': im.width, 'height': im.height})


def main():
    os.makedirs(FIX, exist_ok=True)
    meta = []

    im16 = Image.open(os.path.join(CORPUS, IMG16)).convert('RGB')
    w1 = warp(im16, QUAD16_V1, SIZE16)
    w2 = warp(im16, QUAD16_V2, SIZE16)
    w1.save(os.path.join(OUT, 'warped_v1.png'))
    w2.save(os.path.join(OUT, 'warped.png'))

    # Debug overlay: derived flat grid cx=220, cy=180, cw=280, ch=280, rows=10.
    dbg = w2.copy()
    d = ImageDraw.Draw(dbg)
    cx, cy, cw, ch, rows = 220, 180, 280, 280, 10
    for i in range(rows * 5):
        col, row = i % 5, i // 5
        x = cx + col * cw
        y = cy + (rows - 1 - row) * ch - (ch / 2 if col % 2 else 0)
        d.ellipse((x - 8, y - 8, x + 8, y + 8), outline=(255, 0, 0), width=4)
        d.text((x + 10, y - 10), str(i), fill=(255, 0, 0))
    dbg.save(os.path.join(OUT, 'warped_grid.png'))

    write_rgba(im16, 'orig16', meta)
    write_rgba(w1, 'warped16_v1', meta)
    write_rgba(w2, 'warped16', meta)

    im01 = Image.open(os.path.join(CORPUS, IMG01)).convert('RGB')
    w01 = warp(im01, QUAD01, SIZE01)
    w01.save(os.path.join(OUT, 'warped01.png'))
    write_rgba(im01, 'orig01', meta)
    write_rgba(w01, 'warped01', meta)

    with open(os.path.join(FIX, 'meta.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    print('warped 16:', w2.size, 'quad', QUAD16_V2, '| warped 01:', w01.size)
    print('fixtures:', len(meta), '->', FIX)


if __name__ == '__main__':
    main()
