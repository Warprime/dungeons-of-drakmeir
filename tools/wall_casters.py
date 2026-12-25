"""Wall shadow outlines (docs/light-water-plan.md B2): where each dual-grid wall piece is solid rock.

    python3 tools/wall_casters.py

Reads the game's packed wall sheets (app/assets/sprites/walls*.png, 64px a piece, built by
tools/pack_sprites.py) and writes app/data/wall-casters.json: for every piece, an N x N grid (N = CELLS)
of which cells are rock (alpha >= ALPHA in at least half the cell's pixels), as N row bitmasks (bit 0 =
left). The renderer (render/light-layer.js) stops light at those cells, so shadows meet the rock as
drawn, not the map squares (the rock is drawn on a grid shifted half a square, rims hanging into floor
squares). The game itself never reads the art's pixels (the sandbox refuses), hence this file.
Run it after "sprites updated" whenever a wall sheet changes; tools/check_sandbox.py doesn't need it.
"""
import json, os, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHEETS = os.path.join(ROOT, "app", "assets", "sprites")
OUT = os.path.join(ROOT, "app", "data", "wall-casters.json")
PIECE = 64   # pixels a piece in the packed sheets
CELLS = 8    # caster cells a piece, each way
ALPHA = 128


def masks(path):
    im = Image.open(path).convert("RGBA")
    w, h = im.size
    if w % PIECE or h % PIECE:
        sys.exit(f"{path} is {w}x{h}: not whole {PIECE}px pieces")
    a = im.getchannel("A").point(lambda v: 255 if v >= ALPHA else 0)
    step = PIECE // CELLS
    rows = []
    for r in range(h // PIECE):
        row = []
        for c in range(w // PIECE):
            bits = []
            for cy in range(CELLS):
                m = 0
                for cx in range(CELLS):
                    x0, y0 = c * PIECE + cx * step, r * PIECE + cy * step
                    cell = a.crop((x0, y0, x0 + step, y0 + step))
                    if sum(cell.histogram()[255:]) * 2 >= step * step: m |= 1 << cx
                bits.append(m)
            row.append(bits)
        rows.append(row)
    return rows


def main():
    sprites = json.load(open(os.path.join(ROOT, "app", "data", "sprites.json"), encoding="utf-8"))
    dw = sprites.get("dualWalls", {})
    names = {dw.get("sheet", "walls")} | {s["sheet"] for k, s in dw.get("styles", {}).items() if not k.startswith("_") and "sheet" in s}
    out = {"_note": "Built by tools/wall_casters.py from the packed wall sheets; don't edit. For each wall sheet: rows x columns of pieces (the sheet's layout, sprites.json dualWalls), each a list of `cells` row bitmasks (bit 0 = left) of where the piece is rock. render/light-layer.js stops wall shadows' light there.",
           "cells": CELLS, "sheets": {}}
    for name in sorted(names):
        path = os.path.join(SHEETS, f"{name}.png")
        if not os.path.exists(path):
            print(f"  skip {name}: no {path}")
            continue
        out["sheets"][name] = masks(path)
        print(f"  {name}: {len(out['sheets'][name])} x {len(out['sheets'][name][0])} pieces")
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    print(f"Wrote {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
