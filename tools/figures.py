"""Cut a picture that holds several figures into one picture per figure (used by import_library.py).

Figures are separated by empty (transparent) rows and columns: the picture is cut along every such
gap, again and again inside each piece, until no piece has a gap through it. Each figure is saved on
its own square, at its original pixel size (never stretched), centred, with only its own pixels.
Specks (stray pixels much smaller than the figures) are dropped. A weapon reaching over a grid line
into the next cell (a sword tip, a spear point) stays with its owner: settle() erases the overhang
from the cell it pokes into.
"""
import numpy as np
from PIL import Image

ALPHA = 16        # a pixel counts as part of a figure above this opacity
SPECK = 0.04      # a piece with under this share of the biggest piece's pixels is a speck, not a figure

def _gaps(filled):
    """Midpoints of the empty runs strictly inside a filled span (where to cut)."""
    idx = np.flatnonzero(filled)
    if len(idx) == 0: return []
    cuts, run = [], None
    for i in range(idx[0], idx[-1] + 1):
        if not filled[i]:
            run = i if run is None else run
        elif run is not None:
            cuts.append((run + i) // 2); run = None
    return cuts

def _cut(a, x0, y0, x1, y1, out):
    """Split region [x0,x1)x[y0,y1) along empty columns, else empty rows; leaves go to out."""
    sub = a[y0:y1, x0:x1]
    for axis in (0, 1):  # 0: columns (split left/right), 1: rows (split top/bottom)
        cuts = _gaps(sub.any(axis))
        if not cuts: continue
        edges = [0] + cuts + [sub.shape[1 - axis]]
        for s, e in zip(edges, edges[1:]):
            if axis == 0: _cut(a, x0 + s, y0, x0 + e, y1, out)
            else: _cut(a, x0, y0 + s, x1, y0 + e, out)
        return
    if sub.any(): out.append((x0, y0, x1, y1))

def _grid(a):
    """True when the picture is a 2x2 grid: its middle row and column are (almost) empty, and at least
    two cells hold something. A figure poking a little over the line (a sword tip) still counts."""
    h, w = a.shape
    if h != w or w % 2: return False
    m = w // 2
    across = a[:, m - 1:m + 1].any(1).sum(), a[m - 1:m + 1, :].any(0).sum()
    if max(across) > GRID_LINE * w: return False
    cells = [a[y:y + m, x:x + m].sum() for y in (0, m) for x in (0, m)]
    return sum(n >= SPECK * max(cells) for n in cells) >= 2

GRID_LINE = 0.15  # share of the middle line that may be covered for the picture to still count as a 2x2 grid

OVERHANG = 0.2   # a shape's part in another cell under this share of the shape is an overhang

def settle(im, m):
    """A 2x2 grid of cells of side m, with every overhang erased: a shape (figure plus whatever it
    holds) that runs over a cell line keeps only the part in the cell where most of it lies, when
    the part over the line is small (a sword tip). Two figures that really touch keep both halves."""
    from scipy import ndimage
    rgba = np.array(im)
    a = rgba[..., 3] > ALPHA
    lab, n = ndimage.label(a, structure=np.ones((3, 3)))
    if n == 0: return im
    h, w = a.shape
    cell = (np.arange(h)[:, None] >= m) * 2 + (np.arange(w)[None, :] >= m)  # 0..3 for each pixel
    counts = np.zeros((n + 1, 4), int)
    np.add.at(counts, (lab[a], cell[a]), 1)
    changed = False
    for i in range(1, n + 1):
        total = counts[i].sum()
        home = counts[i].argmax()
        for c in range(4):
            if c != home and 0 < counts[i, c] < OVERHANG * total:
                rgba[(lab == i) & (cell == c), 3] = 0
                changed = True
    return Image.fromarray(rgba) if changed else im

def _grid_cells(im, overhangs=True):
    """A 2x2 grid is cut into its cells, and a cell that is itself a 2x2 grid (four tiny critters)
    again. Anything else (one figure, a pair of boots) comes back whole."""
    a = np.array(im.getchannel("A")) > ALPHA
    if a.shape[0] < 2 * MIN_CELL or not _grid(a): return [im]
    m = a.shape[1] // 2
    if overhangs: im = settle(im, m)
    a = np.array(im.getchannel("A")) > ALPHA
    cells = [(x, y, a[y:y + m, x:x + m].sum()) for y in (0, m) for x in (0, m)]
    big = max(n for _, _, n in cells)
    return [c for x, y, n in cells if n >= SPECK * big for c in _grid_cells(im.crop((x, y, x + m, y + m)), overhangs)]

MIN_CELL = 16     # smallest grid cell worth cutting into
SHAPE = 0.15      # in a loose pile, separate shapes at least this share of the biggest are separate figures

def _shapes(piece):
    """A piece from a loose (non-grid) picture holding several separate shapes of similar size, cut
    into one picture per shape; small bits (sparks, drips) go with the nearest shape. Else [piece]."""
    from scipy import ndimage
    a = np.array(piece.getchannel("A")) > ALPHA
    lab, n = ndimage.label(a, structure=np.ones((3, 3)))
    if n < 2: return [piece]
    sizes = np.bincount(lab.ravel())[1:]
    big = [i for i in range(n) if sizes[i] >= SHAPE * sizes.max()]
    if len(big) < 2: return [piece]
    centres = ndimage.center_of_mass(a, lab, range(1, n + 1))
    owner = {i: min(big, key=lambda b: (centres[i][0] - centres[b][0]) ** 2 + (centres[i][1] - centres[b][1]) ** 2)
             for i in range(n)}
    rgba = np.array(piece)
    out = []
    for b in big:
        mask = np.isin(lab, [i + 1 for i in range(n) if owner[i] == b])
        one = rgba.copy(); one[..., 3] = np.where(mask, one[..., 3], 0)
        img = Image.fromarray(one)
        out.append(img.crop(img.getchannel("A").getbbox()))
    return out

def _square(piece):
    """A piece on its own square at its own pixel size, keeping where the figure stood in its cell."""
    w, h = piece.size
    bx0, by0, bx1, by1 = piece.getchannel("A").getbbox()
    side = max(w, h)
    if side == w == h: return piece
    sq = Image.new("RGBA", (side, side))
    fig = piece.crop((bx0, by0, bx1, by1))
    left = round(side / 2 + (bx0 + bx1) / 2 - w / 2 - fig.width / 2)
    top = side - h + by0
    left = min(max(left, 0), side - fig.width); top = min(max(top, 0), side - fig.height)
    sq.alpha_composite(fig, (left, top))
    return sq

def figures(im, overhangs=True):
    """The figures in an RGBA picture, left to right then top to bottom, each a square RGBA image.
    A picture with one figure comes back unchanged. A 2x2 grid (the usual sheet layout: one figure or
    item per cell, even a pair of boots) is cut into its cells; anything else is cut along its gaps,
    and a piece that is a loose pile of separate shapes into those shapes. overhangs=False keeps
    shapes that run over the grid lines whole (loot: long spears lie across cells on purpose)."""
    cells = _grid_cells(im, overhangs)
    if len(cells) > 1: return cells
    a = np.array(im.getchannel("A")) > ALPHA
    regions = []
    _cut(a, 0, 0, a.shape[1], a.shape[0], regions)
    counts = [int(a[y0:y1, x0:x1].sum()) for x0, y0, x1, y1 in regions]
    keep = [r for r, n in zip(regions, counts) if n >= SPECK * max(counts)]
    keep.sort(key=lambda r: (r[1] // 8, r[0]))  # reading order (rows within a few pixels count as one)
    pieces = [p for x0, y0, x1, y1 in keep for p in _shapes(im.crop((x0, y0, x1, y1)))]
    if len(pieces) <= 1: return [im]
    return [_square(p) for p in pieces]
