"""Build the game's sprite sheets from single images (docs/art-pipeline.md).

    python3 tools/pack_sprites.py [--from DIR]

Reads art/sprites/{heroes,monsters,items,terrain}/*.png (one image per thing, named by the
game's own names; floor_01.png, floor_02.png ... are variants) plus art/sprites/assign.txt
('game-name = image-name' lines). With --from, first copies those folders from DIR (Eric's
staged "game" folder) into art/sprites.

Checks every image (transparent background, square, size), shrinks each to the game's cell
size, packs one sheet per group into app/assets/sprites/, rewrites the sheet and mapping parts
of app/data/sprites.json (its other settings are kept), and reports what's missing.

Creatures can have special looks: 'goblin.shaman' (a trait, or 'goblin.spellcaster:fire' for a
variant), 'troll.boss' (a promotion tier) or 'goblin.risen' (raised by a Necromancer); the game uses
the most specific one that has a sprite. The hero has gear looks (sprites.json heroLooks):
'player.heavy-mace', else 'player.heavy', else 'player'.
assign.txt can name any image in art/library (e.g. 'goblin.shaman = library/monsters/goblin_01_c'),
or one quarter of it ('...goblin_01_c@b': a top-left, b top-right, c bottom-left, d bottom-right).
tools/sprite-picker.html writes assign.txt and sprites.json actorFit; --from no longer copies
assign.txt, so the picker's choices stay.

Walls: art/sprites/walls/cave.png is a dual-grid pieces sheet (docs/art-pipeline.md): 9 x 4 pieces,
each covering the point where 4 map squares meet. Columns are the top two corners (WALL_TOPS),
rows the bottom two (WALL_BOTTOMS): W = rock, . = floor, o = floor with rock right above it (cliff
drips hang into it). It's copied as app/assets/sprites/walls.png; sprites.json dualWalls gets the
layout and which quarters of each piece are solid (the game shades those the cheap way).
Other wall styles (walls/mine.png ...) are the same layout, copied as walls-<style>.png; sprites.json
dualWalls.styles[<style>] gets its sheet and solid quarters (its 'rock' list and which dungeons use
it, dualWalls.byDungeon, are set by hand).

Wall decals: art/sprites/walls/decals/<style>.png (from tools/wall-builder.html: frames 64 wide and
128 tall side by side, the bottom square being the wall's) and <style>.json ({oneIn, weights}); copied
as decals-<style>.png; dualWalls (or the style) gets decals {sheet, oneIn, weights, tall} (tall: the
frame reaches the square above). walls.js draws them.

Water: art/sprites/water/<name>.png, square pictures all the same size, kept at their own pixel size
(drawn at the floor's pixel density). Packed side by side as app/assets/sprites/water.png; sprites.json
water.pictures lists their order. Which picture and how see-through each depth is: water.stops (by hand).

Effects: art/sprites/fx/<name>.png, one animation each: a row of square frames, left to right (the
frame size is the picture's height). Copied as app/assets/sprites/fx-<name>.png; sprites.json
fxStrips[<name>] = { sheet, frames, size }. How each plays (speed, size, colour): visuals.json fx.
"""
import hashlib, json, os, re, shutil, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "art", "sprites")
LIBRARY = os.path.join(ROOT, "art", "library")  # tools/import_library.py; assign.txt names these as library/<folder>/<name>
APP = os.path.join(ROOT, "app")
OUT = os.path.join(APP, "assets", "sprites")
DATA = os.path.join(APP, "data")
CELL = 64          # pixels per sprite in the game's sheets (a phone tile is at most 64 real pixels)
CELLS = {"actors": 128, "terrain": 64, "items": 64}  # creatures: 128 so 64px art doubles evenly and 128px bosses copy 1:1 (was 96: 64px art was stretched unevenly 1.5x; docs/readability-plan.md). Drawn ~1.4x a tile, smoothed once.
COLS = 8           # sprites per row in a packed sheet
GROUPS = {"heroes": "actors", "monsters": "actors", "items": "items", "terrain": "terrain"}
SOLID_OK = {"terrain"}  # terrain tiles may fill their square
WALLS = "walls"     # art/sprites/walls/<style>.png: dual-grid pieces sheets
WALL_STYLE = "cave"
WATER = "water"     # art/sprites/water/<name>.png: water pictures laid over the floor by depth
FX = "fx"           # art/sprites/fx/<name>.png: animation strips (hits, blood, fire...)
WALL_TOPS = ["..", ".o", "o.", "oo", ".W", "oW", "W.", "Wo", "WW"]
WALL_BOTTOMS = ["..", ".W", "W.", "WW"]
# Tall-face sheets (9 x 9): w = rock with floor right below it, so the wall's face can start in the
# top half of its square (walls.js). A sheet 9 pieces tall is read this way.
WALL_BOTTOMS_TALL = ["..", ".W", ".w", "W.", "w.", "WW", "Ww", "wW", "ww"]
VARIANT = re.compile(r"^(.*)_(\d+)$")
FEET_ALPHA = 64    # a pixel at least this opaque counts as part of the creature when finding its feet
RISEN = "risen"    # the special look of a creature raised by a Necromancer (game: monster.risen)

errors, warnings = [], []

def load_json(name):
    return json.load(open(os.path.join(DATA, name), encoding="utf-8"))

def look_keys(monsters):
    """Every special look a creature can have: monster.trait, monster.trait:variant, monster.tier,
    monster.risen (raised by a Necromancer)."""
    promo = load_json("promotions.json")
    suffixes = [t for t in promo["tiers"] if not t.startswith("_")] + [RISEN]
    for tid, t in promo["traits"].items():
        if tid.startswith("_"): continue
        suffixes.append(tid)
        suffixes += [f"{tid}:{v['id']}" for v in t.get("variants") or []]
    return [f"{m}.{x}" for m in monsters for x in suffixes]

def hero_keys():
    """The hero's gear looks (sprites.json heroLooks): player.light, player.light-sword, ..."""
    hl = load_json("sprites.json").get("heroLooks") or {}
    armors, weapons = list(hl.get("armorLabels", {})), list(hl.get("weaponLabels", {}))
    return [f"player.{a}" for a in armors] + [f"player.{a}-{w}" for a in armors for w in weapons]

def game_names():
    monsters = [m["id"] for m in load_json("monsters.json")]
    names = {"actors": set(monsters) | {"player"} | set(look_keys(monsters)) | set(hero_keys()),
             "terrain": set(load_json("terrain.json")), "items": set()}
    # Treasure (treasure.json): gold piles by look (items gold-coins ... gold-hoard), chests by type
    # (terrain chest-crate ... chest-dragon), and the Mimic that pretended to be each (mimic.<mimic>).
    treasure = load_json("treasure.json")
    names["items"] |= {f"gold-{p['id']}" for p in treasure["gold"]["piles"]}
    names["items"] |= {k["id"] for k in treasure.get("keys", [])}  # key, gold-key
    # A hand light burning on the floor can have its own picture: small-torch.lit (the plain one is unlit).
    names["items"] |= {f"{l['id']}.lit" for l in load_json("light-sources.json") if l.get("slot") == "hand"}
    names["terrain"] |= {f"chest-{t['id']}" for t in treasure["chests"]["types"]}
    names["terrain"] |= {f"chest-open-{t['id']}" for t in treasure["chests"]["types"]}  # each kind, opened
    mimics = [m["id"] for m in load_json("monsters.json") if m.get("disguise")]
    names["actors"] |= {f"{m}.{t['mimic']}" for m in mimics for t in treasure["chests"]["types"] if t.get("mimic")}
    # Unknown potions, wands, staffs, rings and amulets are drawn by their look (config.identification), never
    # by what they are: potion.crimson, wand.oak, staff.bone, ring.gold, amulet.skull (consumables.js appearances).
    ident = load_json("config.json")["identification"]
    names["items"] |= {f"potion.{a['name'].lower()}" for a in ident["appearances"]}
    names["items"] |= {f"{kind}.{m.lower()}" for kind, mats in ident["wandLooks"].items() if isinstance(mats, list) for m in mats}
    names["items"] |= {f"ring.{m.lower()}" for m in ident["ringLooks"]} | {f"amulet.{m.lower()}" for m in ident["amuletLooks"]}
    names["items"] |= {m["id"] for m in load_json("magic.json")["items"]}
    # Book covers (books.js; Eric's books.png): book.c01 ... sprites.json bookCovers.count; the renderer picks one per book.
    names["items"] |= {f"book.c{n:02d}" for n in range(1, load_json("sprites.json").get("bookCovers", {}).get("count", 0) + 1)}
    # Looks named in sprites.json: wall-aware terrain (web.corner-nw), things in flight and held overlays (fx.web).
    sd = load_json("sprites.json")
    names["terrain"] |= {v for k, m in sd.get("terrainByWalls", {}).items() if isinstance(m, dict) for v in m.values()}
    # Known traps lie on the floor as terrain pictures: trap.snare, trap.spiked-pit ... (traps.json).
    names["terrain"] |= {f"trap.{t['id']}" for t in load_json("traps.json")["types"]}
    # A dungeon's own look for some terrain (sprites.json terrainByDungeon: stairs.cave, stairs.wood).
    names["terrain"] |= {v for d, m in sd.get("terrainByDungeon", {}).items() if isinstance(m, dict) for v in m.values()}
    # Terrain over water (sprites.json overWater): its east-west picture and the posts at its ends (bridge.across, bridge.end-w).
    for k, ow in sd.get("overWater", {}).items():
        if k.startswith("_") or not isinstance(ow, dict): continue
        names["terrain"] |= {ow["across"]} if ow.get("across") else set()
        names["terrain"] |= {e["look"] for e in ow.get("ends", {}).values() if isinstance(e, dict)}
    # Ammo lying on the floor (sprites.json ammoLooks: ammo.bundle, ammo.quiver).
    names["items"] |= {l["look"] for k, ls in sd.get("ammoLooks", {}).items() if isinstance(ls, list) for l in ls}
    # Lines of track drawn by their neighbours (sprites.json rails looks: track.ew, track.end-n ...).
    names["terrain"] |= {v for k, v in sd.get("rails", {}).get("looks", {}).items() if not k.startswith("_")}
    # One style per floor (sprites.json lookPerFloor: brazier, brazier.cage).
    names["terrain"] |= {v for k, vs in sd.get("lookPerFloor", {}).items() if isinstance(vs, list) for v in vs}
    # Decoration drawn over some squares, with no effect on play (sprites.json decor: grass by water).
    names["terrain"] |= {k for k in sd.get("decor", {}) if not k.startswith("_")}
    # Extra pictures of one creature, each keeping one (actorVariants: ooze-cell.2, ooze-cell.3).
    names["actors"] |= {v for k, vs in sd.get("actorVariants", {}).items() if isinstance(vs, list) for v in vs}
    for group in ("fxLooks", "heldLooks", "fxHits", "fxAreas", "fxTraps", "fxSquares", "fxCasts"):
        for v in sd.get(group, {}).values():
            for part in (v if isinstance(v, list) else [v]):  # fxTraps: a list of parts per trap
                if isinstance(part, dict): names["items"] |= {part.get("look"), *part.get("otherLooks", []), *part.get("looks", [])} - {None}
    for f in ("weapons.json", "armor.json", "consumables.json", "jewelry.json", "foci.json", "light-sources.json"):
        d = load_json(f)
        entries = d if isinstance(d, list) else [v for v in d.values() if isinstance(v, dict)] + [e for v in d.values() if isinstance(v, list) for e in v]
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

def head_line(cell_im):
    """Where a creature's head is: the top of its visible pixels, as a fraction of the cell's height
    (0 = the top edge). The game puts its awareness mark (z ? ! !!!) just above it."""
    box = cell_im.getchannel("A").point(lambda a: 255 if a >= FEET_ALPHA else 0).getbbox()
    return round(box[1] / cell_im.size[1], 3) if box else 0

def body_mid(cell_im):
    """Where a creature's body is across its cell: the middle column of its visible pixels (half of
    them lie to each side), as a fraction of the cell's width. The game centres this on the tile, so
    art that leans to one side of its picture still stands over its square and shadow. A sword
    sticking out moves it far less than the picture's edges would."""
    a = cell_im.getchannel("A").point(lambda v: 255 if v >= FEET_ALPHA else 0)
    w, h = a.size
    cols = [sum(1 for y in range(h) if a.getpixel((x, y))) for x in range(w)]
    total = sum(cols)
    if not total: return 0.5
    run = 0
    for x, n in enumerate(cols):
        run += n
        if run * 2 >= total: return round((x + 0.5) / w, 3)
    return 0.5

def pack_walls(style=WALL_STYLE):
    """The dual-grid wall pieces: (image at 64px a piece, dualWalls data) or None if there's no sheet."""
    path = os.path.join(ART, WALLS, f"{style}.png")
    if not os.path.exists(path): return None
    im = Image.open(path).convert("RGBA")
    w, h = im.size
    bottoms = WALL_BOTTOMS_TALL if w * len(WALL_BOTTOMS_TALL) == h * len(WALL_TOPS) else WALL_BOTTOMS
    cols, rows = len(WALL_TOPS), len(bottoms)
    if w * rows != h * cols or w % cols:
        errors.append(f"{WALLS}/{style}.png is {w}x{h}; it must be {cols} x {len(WALL_BOTTOMS)} square pieces, or {cols} x {len(WALL_BOTTOMS_TALL)} for tall faces (e.g. {cols * CELL}x{rows * CELL})")
        return None
    if w != cols * CELL:
        im = im.resize((cols * CELL, rows * CELL), Image.BOX if w > cols * CELL else Image.NEAREST)
    half = CELL // 2
    alpha = im.getchannel("A")
    solid = [[[alpha.crop((c * CELL + q % 2 * half, r * CELL + q // 2 * half, c * CELL + q % 2 * half + half,
                               r * CELL + q // 2 * half + half)).getextrema()[0] == 255 for q in range(4)]
              for c in range(cols)] for r in range(rows)]
    return im, {"sheet": WALLS if style == WALL_STYLE else f"{WALLS}-{style}", "tops": WALL_TOPS, "bottoms": bottoms, "solid": solid}

def pack_decals(style):
    """A wall style's decals: (sheet image, decals data) or None."""
    path = os.path.join(ART, WALLS, "decals", f"{style}.png")
    if not os.path.exists(path): return None
    im = Image.open(path).convert("RGBA")
    w, h = im.size
    if h != 2 * CELL or w % CELL or not w:
        errors.append(f"{WALLS}/decals/{style}.png is {w}x{h}; it must be frames {CELL} wide and {2 * CELL} tall side by side")
        return None
    n = w // CELL
    settings = {}
    jpath = path[:-4] + ".json"
    if os.path.exists(jpath):
        with open(jpath, encoding="utf-8") as fh: settings = json.load(fh)
    weights = [max(0, int(x)) for x in settings.get("weights", [1] * n)][:n]
    weights += [1] * (n - len(weights))
    alpha = im.getchannel("A")
    tall = [alpha.crop((i * CELL, 0, i * CELL + CELL, CELL)).getextrema()[1] > 0 for i in range(n)]
    return im, {"sheet": f"decals-{style}", "oneIn": max(1, int(settings.get("oneIn", 12))), "weights": weights, "tall": tall}

def pack_fx():
    """The effect strips: {name: image}. Each is a row of square frames as tall as the picture."""
    d = os.path.join(ART, FX)
    out = {}
    for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        if not f.lower().endswith(".png"): continue
        name, im = f[:-4].lower(), Image.open(os.path.join(d, f)).convert("RGBA")
        w, h = im.size
        if w % h: errors.append(f"{FX}/{f} is {w}x{h}; it must be a row of square {h}x{h} frames"); continue
        out[name] = im
    return out

def pack_water():
    """The water pictures: (strip image, {sheet, size, pictures}) or None if there are none."""
    d = os.path.join(ART, WATER)
    names = sorted(f[:-4].lower() for f in os.listdir(d) if f.lower().endswith(".png")) if os.path.isdir(d) else []
    if not names: return None
    ims = [Image.open(os.path.join(d, n + ".png")).convert("RGBA") for n in names]
    size = ims[0].size[0]
    for n, im in zip(names, ims):
        if im.size != (size, size):
            errors.append(f"{WATER}/{n}.png is {im.size[0]}x{im.size[1]}; every water picture must be square and the same size ({size}x{size})")
            return None
    strip = Image.new("RGBA", (size * len(ims), size))
    for i, im in enumerate(ims): strip.paste(im, (i * size, 0))
    return strip, {"sheet": WATER, "size": size, "pictures": names}

def main():
    args = sys.argv[1:]
    if args[:1] == ["--from"]:
        src = args[1]
        for folder in [*GROUPS, WALLS, WATER]:
            if os.path.isdir(os.path.join(src, folder)):
                shutil.rmtree(os.path.join(ART, folder), ignore_errors=True)
                shutil.copytree(os.path.join(src, folder), os.path.join(ART, folder))

    known = game_names()
    assign = read_assign()
    # Every image by group: base name -> [(variant, folder, file)]
    images = {g: {} for g in sorted(set(GROUPS.values()))}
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
    feet, mids, heads = {}, {}, {}  # actor cell index -> feet line, body middle, top of the head
    for group, by_base in images.items():
        cells = []
        for game in sorted(known[group] | {g for g in assign if any(assign[g] in images[x] for x in images) and g in known[group]}):
            image = assign.get(game, game)
            if image.startswith("library/"):  # an image straight from art/library (maybe one quarter: @a-d)
                file = image.split("@")[0]
                if not os.path.exists(os.path.join(ROOT, "art", file + ".png")):
                    errors.append(f"assign.txt: {game} = {image}, but art/{file}.png doesn't exist"); continue
                by_base.setdefault(image, [(0, os.path.join("..", os.path.dirname(file)), os.path.basename(file) + ".png")])
            if image not in by_base: continue
            refs = []
            for var, folder, f in sorted(by_base[image]):
                im = Image.open(os.path.join(ART, folder, f)).convert("RGBA")
                if "@" in image:  # one quarter of an image that holds 4 small figures
                    q, (w, h) = "abcd".index(image[-1]), im.size
                    im = im.crop((q % 2 * w // 2, q // 2 * h // 2, q % 2 * w // 2 + w // 2, q // 2 * h // 2 + h // 2))
                if not check(folder, f[:-4], im, CELLS[group]): continue
                refs.append(len(cells))
                cells.append(to_cell(im, CELLS[group]))
                if group == "actors": feet[refs[-1]], mids[refs[-1]], heads[refs[-1]] = feet_line(cells[-1]), body_mid(cells[-1]), head_line(cells[-1])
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

    walls = pack_walls()
    decal_dir = os.path.join(ART, WALLS, "decals")
    decals = {f[:-4]: pack_decals(f[:-4]) for f in os.listdir(decal_dir) if f.endswith(".png")} if os.path.isdir(decal_dir) else {}
    wall_dir = os.path.join(ART, WALLS)
    styles = {s: pack_walls(s) for s in sorted(f[:-4] for f in os.listdir(wall_dir) if f.endswith(".png") and f[:-4] != WALL_STYLE)} if os.path.isdir(wall_dir) else {}
    water = pack_water()
    fx = pack_fx()
    if errors:
        print("Not built. Fix these first:"); [print("  -", e) for e in errors]
        sys.exit(1)

    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith(".png"): os.remove(os.path.join(OUT, f))
    data = load_json("sprites.json")
    data["sheets"] = {}
    # Each sheet's URL carries a tag of its contents (?h=...), so a browser can never pair a cached
    # old sheet with a newer sprites.json whose cells have moved.
    def tagged(name):
        h = hashlib.sha1(open(os.path.join(OUT, f"{name}.png"), "rb").read()).hexdigest()[:10]
        return f"assets/sprites/{name}.png?h={h}"
    for group, sheet in sheets.items():
        sheet.save(os.path.join(OUT, f"{group}.png"), optimize=True)
        data["sheets"][group] = {"file": tagged(group), "cell": CELLS[group], "spacing": 0}
    if walls:
        walls[0].save(os.path.join(OUT, f"{WALLS}.png"), optimize=True)
        data["sheets"][WALLS] = {"file": tagged(WALLS), "cell": CELL, "spacing": 0}
        data["dualWalls"] = {**data.get("dualWalls", {}), **walls[1]}
        def put_decals(entry, style):
            entry.pop("decals", None)
            packed = decals.get(style)
            if not packed: return
            packed[0].save(os.path.join(OUT, f"{packed[1]['sheet']}.png"), optimize=True)
            data["sheets"][packed[1]["sheet"]] = {"file": tagged(packed[1]["sheet"]), "cell": CELL, "spacing": 0}
            entry["decals"] = packed[1]
        put_decals(data["dualWalls"], WALL_STYLE)
        kept = data["dualWalls"].get("styles", {})
        data["dualWalls"]["styles"] = {k: v for k, v in kept.items() if k.startswith("_")}
        for style, packed in styles.items():
            if not packed: continue
            sheet = packed[1]["sheet"]
            packed[0].save(os.path.join(OUT, f"{sheet}.png"), optimize=True)
            data["sheets"][sheet] = {"file": tagged(sheet), "cell": CELL, "spacing": 0}
            entry = {**kept.get(style, {}), "sheet": sheet, "solid": packed[1]["solid"]}
            entry.pop("bottoms", None)
            if packed[1]["bottoms"] != WALL_BOTTOMS: entry["bottoms"] = packed[1]["bottoms"]
            put_decals(entry, style)
            data["dualWalls"]["styles"][style] = entry
    else:
        data.pop("dualWalls", None)
    data["fxStrips"] = {}
    for name, im in fx.items():
        sheet = f"{FX}-{name}"
        im.save(os.path.join(OUT, f"{sheet}.png"), optimize=True)
        data["sheets"][sheet] = {"file": tagged(sheet), "cell": im.size[1], "spacing": 0}
        data["fxStrips"][name] = {"sheet": sheet, "frames": im.size[0] // im.size[1], "size": im.size[1]}
    if water:
        water[0].save(os.path.join(OUT, f"{WATER}.png"), optimize=True)
        data["sheets"][WATER] = {"file": tagged(WATER), "cell": water[1]["size"], "spacing": 0}
        data["water"] = {**data.get("water", {}), **water[1]}
        used = {p for s in data["water"].get("stops", []) for p in s.get("mix", {})}
        for p in sorted(used - set(water[1]["pictures"])): errors.append(f"sprites.json water.stops uses '{p}', but there's no {WATER}/{p}.png")
        for p in water[1]["pictures"]:
            if p not in used: warnings.append(f"{WATER}/{p}.png: no water.stops entry uses it")
    ref = lambda group, i: {"sheet": group, "col": i % COLS, "row": i // COLS}
    data["actors"] = {g: {**ref("actors", r[0]), "feet": feet[r[0]], "mid": mids[r[0]], "head": heads[r[0]]} for g, r in maps["actors"].items()}
    data["terrain"] = {g: [ref("terrain", i) for i in r] for g, r in maps["terrain"].items()}
    data["items"] = {g: ref("items", r[0]) for g, r in maps["items"].items()}
    data["_note"] = "Built by tools/pack_sprites.py from art/sprites (one image per thing). Don't edit sheets/actors/terrain/items by hand; rename images or use art/sprites/assign.txt. actors[id].feet: where the creature's feet end, as a fraction of its cell's height (measured from the image), stood on actorLook.feetAt; actors[id].mid: the middle of its body across the cell (half its pixels each side), centred on the tile."
    with open(os.path.join(DATA, "sprites.json"), "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False); fh.write("\n")

    kb = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1024
    print(f"Built {len(sheets) + bool(walls)} sheet(s), {kb} KB: " + ", ".join(f"{g} {len(m)}" for g, m in maps.items() if m)
          + (f", walls ({', '.join([WALL_STYLE, *(s for s, p in styles.items() if p)])})" if walls else "") + (f", water {len(water[1]['pictures'])}" if water else "") + (f", fx {len(fx)}" if fx else ""))
    for e in errors: print("  ERROR:", e)
    for w in warnings: print("  note:", w)
    missing = sorted(k for k in known["actors"] - set(maps["actors"]) if "." not in k)  # special looks are optional
    print(f"\nMonsters without a sprite ({len(missing)}): " + ", ".join(missing))
    used_terrain = load_json("visuals.json").get("terrain", {})
    drawn_as_water = set(data.get("water", {}).get("terrain", [])) if water else set()  # drawn with the water pictures
    by_dungeon = {t for m in data.get("terrainByDungeon", {}).values() if isinstance(m, dict) for t, look in m.items() if look in maps["terrain"]}
    tmissing = sorted(t for t in known["terrain"] if t not in maps["terrain"] and t in used_terrain and t not in drawn_as_water and t not in by_dungeon)
    print(f"Terrain without a sprite ({len(tmissing)}): " + ", ".join(tmissing))

if __name__ == "__main__":
    main()
