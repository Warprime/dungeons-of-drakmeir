"""Make the water pictures tile without seams (art/sprites/water/*.png).

    python tools/seamless_water.py            # from art/sprites/water/originals/ into art/sprites/water/
    python tools/seamless_water.py --band 7   # a wider blend at the edges (default 5 pixels)

Only a strip `band` pixels wide along each edge changes: there the picture fades into a copy of itself
shifted half a tile (whose pixels carry on across the wrap), left-right then top-bottom. Every pixel is
then snapped to the nearest colour of the original picture, so it stays pixel art with no new colours.
The middle of each picture is untouched. Keep the hand-made pictures in originals/; then run
tools/pack_sprites.py (or rebuild the water sheet) as usual.
"""
import os, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WATER = os.path.join(ROOT, "art", "sprites", "water")
SRC = os.path.join(WATER, "originals")

def seamless(a, band):
    h, w, _ = a.shape
    def ramp(n):
        d = np.minimum(np.arange(n) + 0.5, n - np.arange(n) - 0.5)  # distance from the nearest edge
        return np.clip((d - 0.5) / band, 0, 1)                       # 0 at the edge, 1 from `band` in
    r = a[..., :3].astype(float)
    for axis, n in ((1, w), (0, h)):
        u = np.roll(r, n // 2, axis)
        m = ramp(n)[None, :, None] if axis == 1 else ramp(n)[:, None, None]
        r = r * m + u * (1 - m)
    pal = np.unique(a[..., :3].reshape(-1, 3), axis=0).astype(float)
    best = ((r.reshape(-1, 1, 3) - pal[None]) ** 2).sum(-1).argmin(1)
    out = a.copy()
    out[..., :3] = pal[best].reshape(h, w, 3).astype(np.uint8)
    return out

def main():
    band = float(sys.argv[sys.argv.index("--band") + 1]) if "--band" in sys.argv else 5
    for f in sorted(os.listdir(SRC)):
        if not f.lower().endswith(".png"): continue
        a = np.asarray(Image.open(os.path.join(SRC, f)).convert("RGBA"))
        Image.fromarray(seamless(a, band)).save(os.path.join(WATER, f))
        print(f"{f}: seamless (band {band:g})")

if __name__ == "__main__":
    main()
