"""Build the game's sprite sheets from single images (docs/art-pipeline.md).

    python3 tools/pack_sprites.py [--from DIR]

Reads art/sprites/{heroes,monsters,items,terrain}/*.png (one image per thing, named by the
game's own names; floor_01.png, floor_02.png ... are variants) plus art/sprites/assign.txt
('game-name = image-name' lines). With --from, first copies those folders from DIR (Eric's
staged "game" folder) into art/sprites.

Checks every image (transparent background, square, size), shrinks each to the game's cell
size, packs one sheet per group into app/assets/sprites/, rewrites the sheet and mapping parts
of app/data/sprites.json (its other settings are kept), and reports what's missing.
"""
import json, os, re, shutil, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "art", "sprites")
APP = os.path.join(ROOT, "app")
OUT = os.path.join(APP, "assets", "sprites")
DATA = os.path.join(APP, "data")
CELL = 64          # pixels per sprite in the game's sheets (a phone tile is at most 64 real pixels)
CELLS = {"actors": 96, "terrain": 64, "items": 64}  # creatures are drawn 1.4x a tile (sprites.json actorLook), so ~90px
COLS = 8           # sprites per row in a packed sheet
GROUPS = {"heroes": "actors", "monsters": "actors", "items": "items", "terrain": "terrain"}
SOLID_OK = {"terrain"}  # terrain tiles may fill their square
VARIANT = re.compile(r"^(.*)_(\d+)$")
FEET_ALPHA = 64    # a pixel at least this opaque counts as part of the creature when finding its feet

errors, warnings = [], []

def load_json(name):
    return json.load(open(os.path.join(DATA, name), encoding="utf-8"))

def game_names():
    names = {"actors": {m["id"] for m in load_json("monsters.json")} | {"player"},
             "terrain": set(load_json("terrain.json")), "items": set()}
    for f in ("weapons.json", "armor.json", "consumables.json", "jewelry.json", "light-sources.json"):
        d = load_json(f)
        entries = d if isinstance(d, list) else [v for v in d.values() if isinstance(v, dict)]
        for e in entries:
            if isinstance(e, dict) and "id" in e: names["items"].add(e["id"])
            elif isinstance(e, dict):
                names["items"] |= {k for k, v in e.items() if isinstance(v, dict)}
    return names

def read_assign():
    path = os.path.join(ART, "assign.txt")
    out = {}
    if not os.path.exists(path): return out
    for n, line in enumerate(open(path, encoding="utf-8"), 1):
        line = line.split("#", 1)[0].strip()
        if not line: continue
        if "=" not in line:
            errors.append(f"assign.txt line {n}: expected 'game-name = image-name', got '{line}'")
            continue
        game, image = (s.strip().lower() for s in line.split("=", 1))
        out[game] = image.removesuffix(".png")
    return out

def check(folder, name, im, cell=CELL):
    w, h = im.size
    if w != h: warnings.append(f"{folder}/{name}.png is {w}x{h}, not square (it will be padded)")
    if max(w, h) < cell // 2: warnings.append(f"{folder}/{name}.png is only {w}x{h}; it will look blurry")
    if folder not in SOLID_OK:
        a = im.getchannel("A")
        corners = [a.getpixel(p) for p in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
        if min(corners) > 0:
            errors.append(f"{folder}/{name}.png has a solid background (needs transparency)")
            return False
    return True

def to_cell(im, cell=CELL):
    w, h = im.size
    s = max(w, h)
    if w != h:  # pad: centred, feet on the bottom
        sq = Image.new("RGBA", (s, s))
        sq.alpha_composite(im, ((s - w) // 2, s - h))
        im = sq
    if s > cell: return im.resize((cell, cell), Image.BOX)        # averages: keeps pixel art clean
    if s < cell: return im.resize((cell, cell), Image.NEAREST)    # whole pixels, no blur
    return im

def feet_line(cell_im):
    """Where a creature's feet end: the bottom of its visible pixels, as a fraction of the cell's
    height (1 = the bottom edge). The game stands this point on the tile (sprites.json actorLook.feetAt),
    so art with empty space under the feet doesn't float."""
    box = cell_im.getchannel("A").point(lambda a: 255 if a >= FEET_ALPHA else 0).getbbox()
    return round(box[3] / cell_im.size[1], 3) if box else 1

def main():
    args = sys.argv[1:]
    if args[:1] == ["--from"]:
        src = args[1]
        for folder in GROUPS:
            if os.path.isdir(os.path.join(src, folder)):
                shutil.rmtree(os.path.join(ART, folder), ignore_errors=True)
                shutil.copytree(os.path.join(src, folder), os.path.join(ART, folder))
        if os.path.exists(os.path.join(src, "assign.txt")): shutil.copy(os.path.join(src, "assign.txt"), ART)

    known = game_names()
    assign = read_assign()
    # Every image by group: base name -> [(variant, folder, file)]
    images = {g: {} for g in set(GROUPS.values())}
    for folder, group in GROUPS.items():
        d = os.path.join(ART, folder)
        if not os.path.isdir(d): continue
        for f in sorted(os.listdir(d)):
            if not f.lower().endswith(".png"): continue
            name = f[:-4].lower()
            m = VARIANT.match(name)
            base, var = (m.group(1), int(m.group(2))) if m else (name, 0)
            images[group].setdefault(base, []).append((var, folder, f))

    sheets, maps, used_images = {}, {"actors": {}, "terrain": {}, "items": {}}, set()
    feet = {}  # actor cell index -> feet line
    for group, by_base in images.items():
        cells = []
        for game in sorted(known[group] | {g for g in assign if any(assign[g] in images[x] for x in images) and g in known[group]}):
            image = assign.get(game, game)
            if image not in by_base: continue
            refs = []
            for var, folder, f in sorted(by_base[image]):
                im = Image.open(os.path.join(ART, folder, f)).convert("RGBA")
                if not check(folder, f[:-4], im, CELLS[group]): continue
                refs.append(len(cells))
                cells.append(to_cell(im, CELLS[group]))
                if group == "actors": feet[refs[-1]] = feet_line(cells[-1])
            used_images.add((group, image))
            if refs: maps[group][game] = refs
        for base in by_base:
            if (group, base) not in used_images:
                warnings.append(f"{group}: '{base}' isn't a game name and isn't in assign.txt, so nothing uses it")
        if not cells: continue
        rows = (len(cells) + COLS - 1) // COLS
        C = CELLS[group]
        sheet = Image.new("RGBA", (COLS * C, rows * C))
        for i, c in enumerate(cells): sheet.paste(c, ((i % COLS) * C, (i // COLS) * C))
        sheets[group] = sheet
    for game, image in assign.items():
        if not any(game in known[g] for g in known): errors.append(f"assign.txt: '{game}' isn't a game name")

    if errors:
        print("Not built. Fix these first:"); [print("  -", e) for e in errors]
        sys.exit(1)

    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith(".png"): os.remove(os.path.join(OUT, f))
    data = load_json("sprites.json")
    data["sheets"] = {}
    for group, sheet in sheets.items():
        sheet.save(os.path.join(OUT, f"{group}.png"), optimize=True)
        data["sheets"][group] = {"file": f"assets/sprites/{group}.png", "cell": CELLS[group], "spacing": 0}
    ref = lambda group, i: {"sheet": group, "col": i % COLS, "row": i // COLS}
    data["actors"] = {g: {**ref("actors", r[0]), "feet": feet[r[0]]} for g, r in maps["actors"].items()}
    data["terrain"] = {g: [ref("terrain", i) for i in r] for g, r in maps["terrain"].items()}
    data["items"] = {g: ref("items", r[0]) for g, r in maps["items"].items()}
    data["_note"] = "Built by tools/pack_sprites.py from art/sprites (one image per thing). Don't edit sheets/actors/terrain/items by hand; rename images or use art/sprites/assign.txt. actors[id].feet: where the creature's feet end, as a fraction of its cell's height (measured from the image), stood on actorLook.feetAt."
    with open(os.path.join(DATA, "sprites.json"), "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False); fh.write("\n")

    kb = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1024
    print(f"Built {len(sheets)} sheet(s), {kb} KB: " + ", ".join(f"{g} {len(m)}" for g, m in maps.items() if m))
    for w in warnings: print("  note:", w)
    missing = sorted(known["actors"] - set(maps["actors"]))
    print(f"\nMonsters without a sprite ({len(missing)}): " + ", ".join(missing))
    used_terrain = load_json("visuals.json").get("terrain", {})
    tmissing = sorted(t for t in known["terrain"] if t not in maps["terrain"] and t in used_terrain)
    print(f"Terrain without a sprite ({len(tmissing)}): " + ", ".join(tmissing))

if __name__ == "__main__":
    main()
