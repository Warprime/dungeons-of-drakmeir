"""Dev-only routes for tools/serve.py, used by tools/sprite-picker.html. Never shipped.

GET  /dev/library.json  every image the picker can assign: art/library/** and art/sprites/{monsters,heroes}
                        (each marked hidden if it's in art/library/hidden.txt)
POST /dev/save          {"assign": {look: image}, "fits": {look: {size, lift, shadow, shadowLift, shift}}} -> writes
                        art/sprites/assign.txt and sprites.json actorFit, then runs tools/pack_sprites.py.
POST /dev/hide          {"image": name, "hidden": bool} -> adds it to / takes it off art/library/hidden.txt.
POST /dev/import        runs tools/import_library.py --sync (Eric's Sprites folder -> art/library).
GET  /dev/stamp         {folder, picker}: fingerprints of the Sprites folder's pictures (names, sizes, dates) and of
                        sprite-picker.html, so an open picker can tell when to re-read the library or reload itself.

Writes are only accepted from pages served by this same server (Origin check), so another site open
in the browser can't use them even though the server allows any origin for the game's files.
"""
import hashlib, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSIGN = os.path.join(ROOT, "art", "sprites", "assign.txt")
HIDDEN = os.path.join(ROOT, "art", "library", "hidden.txt")
SPRITES_JSON = os.path.join(ROOT, "app", "data", "sprites.json")
LOOK = re.compile(r"^[a-z0-9-]+(\.[a-z0-9:-]+){0,2}$")  # goblin, goblin.shaman, goblin.spellcaster:fire, draken.boss.2 (a tier's extra look)
IMAGE = re.compile(r"^(library/[a-z0-9_-]+/)?[a-z0-9_-]+(@[a-d])?$")  # goblin, library/monsters/goblin_01_c, ...goblin_01_c@b (a quarter)
HEADER = """# Which image a game thing uses, when its file name isn't the game's name.
# Format:   game-name = image-name     (no .png)
# Example:  crocodile = white-croc
# Special looks: goblin.shaman (a trait), goblin.spellcaster:fire (a variant), troll.boss (a tier).
# Raised by a Necromancer: goblin.risen (without one, risen goblins are the goblin greyed out).
# Library images: goblin.shaman = library/monsters/goblin_01_c_2
# Written by tools/sprite-picker.html (lines can still be edited by hand).
"""


# Each fit setting: (lowest, highest, default). size and shadow multiply; lift and shift are in tiles.
FIT = {"size": (0.2, 4, 1), "lift": (-1, 1, 0), "shadow": (0, 3, 1), "shadowLift": (-1, 1, 0), "shift": (-1, 1, 0), "facesLeft": (0, 1, 0)}
SPAN_NOTE = ("Squares across a creature fills in the game (2 = 2x2), set in tools/sprite-picker.html (Eric 2026-12-20). "
             "A monster's look (basilisk) sizes every one of its kind; a boss look (basilisk.boss) only the boss, and "
             "without one the boss follows its monster's. Read by game/boss-plan.js (applySpans, runDungeon). 1 undoes a "
             "bigger size from bosses.json.")
FIT_NOTE = ("Per-look placement, set in tools/sprite-picker.html: size (x actorLook.scale), lift (tiles the creature is raised, "
            "its shadow staying on the ground: a bat flies; negative lowers), shadow (x the shadow's size), shadowLift (tiles "
            "the shadow is raised), shift (tiles to the right; negative left), facesLeft (1: the picture looks left; "
            "the game mirrors creatures to face the way they move; a look with its own picture never borrows it). "
            "A special look uses its monster's value for anything else it doesn't set.")


def hidden():
    return {l.strip() for l in open(HIDDEN, encoding="utf-8") if l.strip() and not l.startswith("#")} if os.path.exists(HIDDEN) else set()


def hide(body):
    image, on = body.get("image", ""), bool(body.get("hidden"))
    if not IMAGE.match(image): return 400, {"ok": False, "output": "Refused: " + str(image)}
    names = hidden() - {image} | ({image} if on else set())
    with open(HIDDEN, "w", encoding="utf-8") as fh:
        fh.write("# Library pictures hidden in the Sprite Picker (its Hide button). One per line.\n" + "".join(f"{n}\n" for n in sorted(names)))
    return 200, {"ok": True, "output": ""}


def run_import():
    run = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "import_library.py"), "--sync"], cwd=ROOT,
                         capture_output=True, text=True, timeout=600)
    return (200 if run.returncode == 0 else 500), {"ok": run.returncode == 0, "output": run.stdout + run.stderr}


def library():
    out = []
    hide_set = hidden()
    # Each library picture's sheet and the subfolder of Eric's Sprites folder it came from (import_library.py).
    index_path = os.path.join(ROOT, "art", "library", "index.json")
    index = json.load(open(index_path, encoding="utf-8")) if os.path.exists(index_path) else {}
    for base, label in ((os.path.join(ROOT, "art", "library"), "library"), (os.path.join(ROOT, "art", "sprites"), "game")):
        for folder in sorted(os.listdir(base)) if os.path.isdir(base) else []:
            if label == "game" and folder not in ("monsters", "heroes"): continue
            d = os.path.join(base, folder)
            if not os.path.isdir(d): continue
            for f in sorted(os.listdir(d)):
                if not f.lower().endswith(".png"): continue
                name = f[:-4]
                out.append({
                    "image": f"library/{folder}/{name}" if label == "library" else name,
                    "src": f"/art/{'library' if label == 'library' else 'sprites'}/{folder}/{f}",
                    "group": f"{label}/{folder}",
                    "sheet": index.get(f"{folder}/{name}", {}).get("sheet") or re.sub(r"_[a-d]$", "", name),
                    "category": index.get(f"{folder}/{name}", {}).get("group", "") if label == "library" else "",
                    "hidden": f"library/{folder}/{name}" in hide_set,
                })
    return out


def save(body):
    assign, fits, spans = body.get("assign", {}), body.get("fits", {}), body.get("spans", None)
    bad = [k for k in [*assign, *fits, *(spans or {})] if not LOOK.match(k)] + [v for v in assign.values() if not IMAGE.match(v)]
    bad += [f"{k}={v}" for k, v in (spans or {}).items() if v not in (1, 2, 3)]
    bad += [f"{k}.{f}" for k, fit in fits.items() for f, v in (fit.items() if isinstance(fit, dict) else [("?", None)])
            if f not in FIT or not isinstance(v, (int, float)) or not FIT[f][0] <= v <= FIT[f][1]]
    if bad:
        return 400, {"ok": False, "output": "Refused: " + ", ".join(map(str, bad))}
    lines = [f"{k} = {v}" for k, v in sorted(assign.items()) if k != v]
    with open(ASSIGN, "w", encoding="utf-8") as fh:
        fh.write(HEADER + "\n".join(lines) + ("\n" if lines else ""))
    data = json.load(open(SPRITES_JSON, encoding="utf-8"))
    data.pop("actorSize", None)  # older name: size only
    out = {}
    for k, fit in sorted(fits.items()):
        # Keep a value unless it is the default and there is no monster value it would override.
        base = fits.get(k.split(".")[0], {}) if "." in k else {}
        kept = {f: round(v, 3) for f, v in fit.items() if round(v, 3) != FIT[f][2] or f in base}
        if kept: out[k] = kept
    data["actorFit"] = {"_note": FIT_NOTE, **out}
    if spans is not None:  # an older picker page sends none: keep what's there
        data["actorSpan"] = {"_note": SPAN_NOTE, **{k: spans[k] for k in sorted(spans)}}
    with open(SPRITES_JSON, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False); fh.write("\n")
    run = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "pack_sprites.py")], cwd=ROOT,
                         capture_output=True, text=True, timeout=300)
    return (200 if run.returncode == 0 else 500), {"ok": run.returncode == 0, "output": run.stdout + run.stderr}


def stamp():
    """Cheap fingerprints (no pictures are read): the Sprites folder's sheet files and its old zip, and the picker page."""
    sys.path.insert(0, os.path.join(ROOT, "tools"))
    from import_library import source_folder, folder_files
    src = source_folder([])
    h = hashlib.sha1()
    if os.path.isdir(src):
        files = [path for _, _, path in folder_files(src)] + [os.path.join(src, "game", "_library.zip")]
        for path in files:
            if os.path.exists(path):
                st = os.stat(path)
                h.update(f"{os.path.relpath(path, src)}|{st.st_size}|{int(st.st_mtime)}\n".encode())
    page = os.path.join(ROOT, "tools", "sprite-picker.html")
    return 200, {"folder": h.hexdigest(), "picker": hashlib.sha1(open(page, "rb").read()).hexdigest()}


def handle(handler, method):
    """Answers a /dev/ request; returns False if the path isn't one of ours."""
    path = handler.path.split("?")[0]
    if not path.startswith("/dev/"): return False
    port = handler.server.server_address[1]
    same_site = handler.headers.get("Origin") in (f"http://localhost:{port}", f"http://127.0.0.1:{port}")
    if method == "GET" and path == "/dev/library.json":
        status, payload = 200, library()
    elif method == "GET" and path == "/dev/stamp":
        status, payload = stamp()
    elif method == "POST" and path in ("/dev/save", "/dev/hide", "/dev/import") and same_site:
        try:
            body = json.loads(handler.rfile.read(int(handler.headers.get("Content-Length", 0))) or b"{}")
            status, payload = {"/dev/save": save, "/dev/hide": hide, "/dev/import": lambda _: run_import()}[path](body)
        except (ValueError, OSError, subprocess.SubprocessError) as e:
            status, payload = 500, {"ok": False, "output": str(e)}
    else:
        status, payload = 403, {"ok": False, "output": "Not allowed."}
    raw = json.dumps(payload).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(raw)))
    handler.end_headers()
    handler.wfile.write(raw)
    return True
