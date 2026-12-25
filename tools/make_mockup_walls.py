"""Build a dungeon's dual-grid wall pieces (art/sprites/walls/<style>.png, same 9 x 4 layout as cave.png)
from one of Eric's mock-ups: environments/tiles_mines.png (mine, 2026-12-20) or tiles_sewer_01.png
(sewer, 2026-12-20). A mock-up is a picture of a finished level, not cut pieces, and isn't on an exact
64px grid, so the pieces are built from its parts: the top, the rim on each side, the face under a
wall's south edge, and the one-square pillar's four rim corners and face end posts. Both mock-ups use
the same layout; only a few measurements differ (PRESETS). Run once; after that Eric can paint over
the sheet directly.

    python tools/make_mockup_walls.py mine   <tiles_mines.png>    art/sprites/walls/mine.png
    python tools/make_mockup_walls.py sewer  <tiles_sewer_01.png> art/sprites/walls/sewer.png
    python tools/make_mockup_walls.py tomb   <tile_tomb_walls.png> art/sprites/walls/tomb.png
"""
import sys
import numpy as np
from PIL import Image

# measurements in the mock-up: the big block's outline (left x, right x, top y), the first row of its
# face, the one-square pillar's outline (left, right, top) and its last rim row, the top sample
PRESETS = {
    'mine':  dict(L=153, R=485, T=49, FACE_Y=664, PL=25, PR=101, PT=818, PB=919, TOP=(600, 392)),
    'sewer': dict(L=153, R=485, T=49, FACE_Y=661, PL=25, PR=101, PT=817, PB=916, TOP=(600, 392)),
    # tomb (2026-12-25, for the Keep): tile_tomb_walls.png; its outline is a mossy line a few pixels
    # outside the mines' dark one, and its brick face is taller
    'tomb':  dict(L=148, R=489, T=44, FACE_Y=660, PL=20, PR=105, PT=812, PB=915, TOP=(600, 392), FACE=52),
}
M = PRESETS[sys.argv[1]]
src = np.array(Image.open(sys.argv[2]).convert('RGBA'))
P = 64; B = 32          # piece size; the square boundary inside a piece
OVER = 6                # rim reaches this far out over the floor (N, W, E sides)
RIM = 15                # rim band thickness, outline included (t = 0 at the outline)
FACE = M.get('FACE', 46)  # face height below a wall's south edge
CAP = 8                 # face end-post width

# ---- samples from the mock-up's big block
def strip(y0, x0, h, w): return src[y0:y0 + h, x0:x0 + w].copy()
dirt = strip(M['TOP'][1], M['TOP'][0], 64, 64)                     # the top, inside the middle block
rimN = strip(M['T'], 200, RIM, 64)                                 # [t][along x]
rimS = strip(M['FACE_Y'] - RIM, 200, RIM, 64)[::-1]                # [t up from the bottom edge][along x]
rimW = np.transpose(strip(200, M['L'], 64, RIM), (1, 0, 2))        # [t][along y]
rimE = np.transpose(strip(200, M['R'] + 1 - RIM, 64, RIM), (1, 0, 2))[::-1]
face = strip(M['FACE_Y'], 200, FACE, 64)                           # [t below the edge][along x]
# the one-square pillar: its four rim corners and its face's end posts
PL, PR, PT, PB = M['PL'], M['PR'], M['PT'], M['PB']
capL = strip(PB + 1, PL, FACE, CAP)                                # [t][e from the left end]
capR = strip(PB + 1, PR + 1 - CAP, FACE, CAP)[:, ::-1]             # [t][e from the right end]
def corner(sx, sy, tx, ty):
    x = PL + tx if sx == 'W' else PR - tx
    y = PT + ty if sy == 'N' else PB - ty
    return src[y, x]


def piece(top, bottom):
    q = [[top[0], top[1]], [bottom[0], bottom[1]]]
    wall = lambda r, c: q[r][c] == 'W'
    out = np.zeros((P, P, 4), np.uint8)
    for y in range(P):
        for x in range(P):
            r, c = y // B, x // B
            ar, ac = 1 - r, 1 - c
            dx = (B - 1 - x) if c == 0 else (x - B)   # 0 at the vertical line, growing into own quarter
            dy = (B - 1 - y) if r == 0 else (y - B)
            ax = (x + 32) % 64; ay = (y + 32) % 64     # world-aligned texture coords
            # side names: where the FLOOR is, seen from the wall
            sideX = 'E' if c == 0 else 'W'
            sideY = 'S' if r == 0 else 'N'
            if wall(r, c):
                cands = []
                def add(side, d):
                    t = d if side == 'S' else d + OVER
                    if t < RIM: cands.append((t, side))
                if not wall(r, ac): add(sideX, dx)
                if not wall(ar, c): add(sideY, dy)
                if wall(r, ac) and wall(ar, c) and not wall(ar, ac):   # inside corner
                    if dy >= dx: add(sideY, dy)
                    else: add(sideX, dx)
                px = dirt[y % 64, ax]
                if not wall(r, ac) and not wall(ar, c):            # outer corner of this wall
                    tx = dx + OVER; ty = dy if sideY == 'S' else dy + OVER
                    if tx < RIM and ty < RIM:
                        out[y, x] = corner(sideX, sideY, tx, ty); continue
                if cands:
                    t, side = min(cands)
                    px = {'N': rimN[t, ax], 'S': rimS[t, ax], 'W': rimW[t, ay], 'E': rimE[t, ay]}[side]
                out[y, x] = px
                continue
            # ---- floor quarter: a neighbouring wall's rim reaching over it
            cands = []
            # wall beside us: its side rim (a wall to our east shows its west rim)
            if wall(r, ac) and dx < OVER: cands.append((OVER - 1 - dx, 'W' if c == 0 else 'E'))
            # wall below us: its north rim
            if r == 0 and wall(1, c) and dy < OVER: cands.append((OVER - 1 - dy, 'N'))
            # wall diagonally below: the rim's outer corner
            if r == 0 and wall(1, ac) and not wall(r, ac) and not wall(1, c) and dx < OVER and dy < OVER:
                out[y, x] = corner('E' if c == 1 else 'W', 'N', OVER - 1 - dx, OVER - 1 - dy); continue
            if cands:
                t, side = min(cands)
                out[y, x] = {'N': rimN[t, ax], 'W': rimW[t, ay], 'E': rimE[t, ay]}[side]
                continue
            # ---- timber face under a wall's south edge (top quarters: 'o' = wall above this square)
            above = (top[c] == 'o') if r == 0 else wall(0, c)
            other = (top[ac] == 'o') if r == 0 else wall(0, ac)
            if r == 1 and wall(1, ac):
                other = other  # a wall beside the face: its rim was drawn above already
            t = (y + 32) if r == 0 else (y - B)
            if t >= FACE: continue
            if above:
                e = OVER + dx if not other else 99      # distance from the face's end
            elif other and dx < OVER:
                e = OVER - 1 - dx                       # the end post sticks out past the wall's side
            else:
                continue
            if e < CAP:
                endsRight = (c == 0) if above else (c == 1)
                out[y, x] = (capR if endsRight else capL)[t, e]
            else:
                out[y, x] = face[t, ax]
    return out


TOPS = ['..', '.o', 'o.', 'oo', '.W', 'oW', 'W.', 'Wo', 'WW']
BOTS = ['..', '.W', 'W.', 'WW']
sheet = np.zeros((4 * P, 9 * P, 4), np.uint8)
for r, b in enumerate(BOTS):
    for c, t in enumerate(TOPS):
        sheet[r * P:(r + 1) * P, c * P:(c + 1) * P] = piece(t, b)
Image.fromarray(sheet).save(sys.argv[3])
print('ok')
