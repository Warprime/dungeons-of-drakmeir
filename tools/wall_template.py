"""Tall-face wall art (Eric's layout, 2026-12-22): a sample level to paint over, and the cutter that
turns the painted level into a dual-grid pieces sheet (9 x 9, walls.js 'w' rows).

    python tools/wall_template.py template <out-folder>
        writes wall-level.png (flat colours, to paint over) and wall-level-guide.png (same, with the
        64px map grid and a colour key). The level holds every wall shape the game needs.
    python tools/wall_template.py fill <out-folder> face=<png>[@col,row][*k] ledge=... rim=... top=...
        fills the level's bands with textures instead of flat colours (each a 64 x 64 swatch: a whole
        picture, or the tile at col,row of a 64px sheet; *k darkens or brightens it), so AI-made or
        hand-made textures become a starting level: writes wall-level-filled.png, ready to touch up
        and cut. Rims run along each edge (turned on the sides); bands start at the swatch's top row.
    python tools/wall_template.py cut <painted wall-level.png> art/sprites/walls/<style>.png
        cuts the painted level into the 81 pieces; then run tools/pack_sprites.py and point a dungeon
        at the style (sprites.json dualWalls.byDungeon, and the style's rock list, by hand).

A wall square is 64 x 64. Where it touches floor: a 4px floor edge, then a 12px rim. With floor
below it: 12 rim, 10 ledge, 38 face, 4 floor edge, top to bottom, so the face stays inside the wall's
own square and nothing hangs over the floor. Inner corners (floor only diagonally) get a corner of
rim. The cutter keeps only the wall's pixels: the floor, and the floor edge, come out see-through.
"""
import sys
from PIL import Image, ImageDraw

P = 64
EDGE, RIM, LEDGE, FACE = 4, 12, 10, 38          # Eric's sizes (face 38 so the edge is 4 all round)
assert RIM + LEDGE + FACE + EDGE == P
COLOURS = {  # Eric's mock-up hues (dark top, navy ledge, grey face), lightened by Claude so each band shows
    'floor': (112, 120, 124), 'top': (22, 26, 34), 'rim': (50, 60, 82), 'ledge': (74, 90, 128), 'face': (60, 58, 60),
}
# '#' wall, '.' floor, 'X' an exit (drawn as floor with a white mark). Off the map counts as wall.
# Checked to hold all 36 different pieces (tops W/. x bottoms W/w/.; an 'o' top looks like '.').
LEVEL = [
    "################",
    "################",
    "###......#######",
    "#....##..#.....#",
    "#.####.#.#.##..#",
    "#.#..#.#.#.##..#",
    "#.####.......#.#",
    "#......#.#.#...#",
    "###.#####..#.###",
    "#.......#.#..#.#",
    "#.##..#..#...#.#",
    "#.##.###..####.#",
    "#....#X....###.#",
    "################",
]
W, H = len(LEVEL[0]), len(LEVEL)
TOPS = ["..", ".o", "o.", "oo", ".W", "oW", "W.", "Wo", "WW"]
BOTTOMS = ["..", ".W", ".w", "W.", "w.", "WW", "Ww", "wW", "ww"]


def rock(x, y):
    return not (0 <= x < W and 0 <= y < H) or LEVEL[y][x] == '#'


def part_at(x, y, px, py):
    """What pixel (px, py) of map square (x, y) is: a COLOURS key."""
    return part_uv(x, y, px, py)[0]


def part_uv(x, y, px, py):
    """(part, u, v): the part, and where in its texture: u along the band (world x, or world y for a
    side rim), v across it (0 at the band's first row)."""
    X, Y = x * P + px, y * P + py
    if not rock(x, y): return ('floor', X, Y)
    n, s, w, e = not rock(x, y - 1), not rock(x, y + 1), not rock(x - 1, y), not rock(x + 1, y)
    dx_w, dx_e, dy_n, dy_s = px, P - 1 - px, py, P - 1 - py
    # the floor edge on every side that touches floor
    if (n and dy_n < EDGE) or (s and dy_s < EDGE) or (w and dx_w < EDGE) or (e and dx_e < EDGE): return ('floor', X, Y)
    if s:  # floor below: rim, ledge, face from the top of the square down
        if py >= RIM + LEDGE: return ('face', X, py - RIM - LEDGE)
        if py >= RIM: return ('ledge', X, py - RIM)
        return ('rim', X, py)
    sides = [(d - EDGE, u) for on, d, u in ((n, dy_n, X), (w, dx_w, Y), (e, dx_e, Y)) if on and d < EDGE + RIM]
    if sides: v, u = min(sides); return ('rim', u, v)
    # inner corners: floor only diagonally
    for fx, fy, ax, ay in ((-1, -1, dx_w, dy_n), (1, -1, dx_e, dy_n), (-1, 1, dx_w, dy_s), (1, 1, dx_e, dy_s)):
        if not rock(x + fx, y + fy) and ax < EDGE + RIM and ay < EDGE + RIM:
            if ax < EDGE and ay < EDGE: return ('floor', X, Y)
            return ('rim', X, ay - EDGE) if ay >= ax else ('rim', Y, ax - EDGE)
    return ('top', X, Y)


def template(out):
    im = Image.new('RGB', (W * P, H * P))
    px = im.load()
    for y in range(H):
        for x in range(W):
            for py in range(P):
                for qx in range(P):
                    px[x * P + qx, y * P + py] = COLOURS[part_at(x, y, qx, py)]
            if LEVEL[y][x] == 'X':
                ImageDraw.Draw(im).rectangle([x * P + 12, y * P + 12, x * P + P - 13, y * P + P - 13], (255, 255, 255))
    im.save(f"{out}/wall-level.png")
    g = im.copy(); d = ImageDraw.Draw(g)
    for i in range(W + 1): d.line([(i * P, 0), (i * P, H * P)], (160, 32, 240))
    for j in range(H + 1): d.line([(0, j * P), (W * P, j * P)], (160, 32, 240))
    for k, name in enumerate(['top', 'rim', 'ledge', 'face', 'floor']):  # the colour key, top right
        x0, y0 = (W - 3) * P + 8, 8 + k * 24
        d.rectangle([x0, y0, x0 + 18, y0 + 18], COLOURS[name], outline=(255, 255, 255))
        d.text((x0 + 26, y0 + 2), name, fill=(255, 255, 255), font_size=14)
    g.save(f"{out}/wall-level-guide.png")


def swatch(spec):
    """'path[@col,row][*k]' -> a 64 x 64 RGB picture."""
    k = 1.0
    if '*' in spec: spec, k = spec.rsplit('*', 1); k = float(k)
    cell = None
    if '@' in spec: spec, cell = spec.rsplit('@', 1); cell = [int(n) for n in cell.split(',')]
    im = Image.open(spec).convert('RGB')
    if cell: im = im.crop((cell[0] * P, cell[1] * P, cell[0] * P + P, cell[1] * P + P))
    if im.size != (P, P): im = im.resize((P, P), Image.NEAREST)
    if k != 1.0: im = im.point(lambda c: max(0, min(255, round(c * k))))
    return im.load()


def fill(out, specs):
    tex = {name: swatch(spec) for name, spec in (a.split('=', 1) for a in specs)}
    missing = {'face', 'ledge', 'rim', 'top'} - set(tex)
    if missing: sys.exit(f"fill needs a swatch for: {', '.join(sorted(missing))}")
    im = Image.new('RGB', (W * P, H * P))
    px = im.load()
    for y in range(H):
        for x in range(W):
            for py in range(P):
                for qx in range(P):
                    part, u, v = part_uv(x, y, qx, py)
                    px[x * P + qx, y * P + py] = COLOURS['floor'] if part == 'floor' else tex[part][u % P, v % P]
            if LEVEL[y][x] == 'X':
                ImageDraw.Draw(im).rectangle([x * P + 12, y * P + 12, x * P + P - 13, y * P + P - 13], (255, 255, 255))
    im.save(f"{out}/wall-level-filled.png")
    print(f"wrote {out}/wall-level-filled.png")


def cut(painted, out):
    src = Image.open(painted).convert('RGBA')
    if src.size != (W * P, H * P):
        sys.exit(f"{painted} is {src.size[0]}x{src.size[1]}; it must be {W * P}x{H * P} (the template's size)")
    # where each piece is found: the point between squares (i, j) .. (i + 1, j + 1)
    found = {}
    for j in range(-1, H):
        for i in range(-1, W):
            t = ''.join('W' if rock(i + k, j) else '.' for k in (0, 1))
            b = ''.join(('W' if rock(i + k, j + 2) else 'w') if rock(i + k, j + 1) else '.' for k in (0, 1))
            if 0 <= i < W - 1 and 0 <= j < H - 1: found.setdefault((t, b), (i, j))
    sheet = Image.new('RGBA', (len(TOPS) * P, len(BOTTOMS) * P), (0, 0, 0, 0))
    for r, b in enumerate(BOTTOMS):
        for c, t in enumerate(TOPS):
            key = (t.replace('o', '.'), b)  # floor with wall above looks like any floor (no drips)
            if key not in found: sys.exit(f"the level has no piece {key}")
            i, j = found[key]
            piece = Image.new('RGBA', (P, P), (0, 0, 0, 0))
            for qy in range(P):
                for qx in range(P):
                    X, Y = i * P + P // 2 + qx, j * P + P // 2 + qy
                    if part_at(X // P, Y // P, X % P, Y % P) != 'floor':
                        piece.putpixel((qx, qy), src.getpixel((X, Y)))
            sheet.paste(piece, (c * P, r * P))
    sheet.save(out)
    print(f"wrote {out} ({len(TOPS)} x {len(BOTTOMS)} pieces)")


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == 'template': template(sys.argv[2])
    elif len(sys.argv) == 4 and sys.argv[1] == 'cut': cut(sys.argv[2], sys.argv[3])
    elif len(sys.argv) >= 3 and sys.argv[1] == 'fill': fill(sys.argv[2], sys.argv[3:])
    else: sys.exit(__doc__)
