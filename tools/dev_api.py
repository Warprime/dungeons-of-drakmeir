"""Dev-only routes for tools/serve.py, used by tools/sprite-picker.html. Never shipped.

GET  /dev/library.json  every image the picker can assign: art/library/** and art/sprites/{monsters,heroes}
POST /dev/save          {"assign": {look: image}, "sizes": {look: number}} -> writes art/sprites/assign.txt
                        and sprites.json actorSize, then runs tools/pack_sprites.py; answers its output.

Writes are only accepted from pages served by this same server (Origin check), so another site open
in the browser can't use them even though the server allows any origin for the game's files.
"""
import json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSIGN = os.path.join(ROOT, "art", "sprites", "assign.txt")
SPRITES_JSON = os.path.join(ROOT, "app", "data", "sprites.json")
LOOK = re.compile(r"^[a-z0-9-]+(\.[a-z0-9:-]+)?$")       # goblin, goblin.shaman, goblin.spellcaster:fire
IMAGE = re.compile(r"^(library/[a-z0-9_-]+/)?[a-z0-9_-]+(@[a-d])?$")  # goblin, library/monsters/goblin_01_c, ...goblin_01_c@b (a quarter)
HEADER = """# Which image a game thing uses, when its file name isn't the game's name.
# Format:   game-name = image-name     (no .png)
# Example:  crocodile = white-croc
# Special looks: goblin.shaman (a trait), goblin.spellcaster:fire (a variant), troll.boss (a tier).
# Library images: goblin.shaman = library/monsters/goblin_01_c   (@a @b @c @d = one quarter of it:
#   top-left, top-right, bottom-left, bottom-right; for images holding 4 small figures)
# Written by tools/sprite-picker.html (lines can still be edited by hand).
"""


def library():
    out = []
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
                    "sheet": re.sub(r"_[a-d]$", "", name),
                })
    return out


def save(body):
    assign, sizes = body.get("assign", {}), body.get("sizes", {})
    bad = [k for k in [*assign, *sizes] if not LOOK.match(k)] + [v for v in assign.values() if not IMAGE.match(v)]
    bad += [k for k, v in sizes.items() if not isinstance(v, (int, float)) or not 0.2 <= v <= 3]
    if bad:
        return 400, {"ok": False, "output": "Refused: " + ", ".join(map(str, bad))}
    lines = [f"{k} = {v}" for k, v in sorted(assign.items()) if k != v]
    with open(ASSIGN, "w", encoding="utf-8") as fh:
        fh.write(HEADER + "\n".join(lines) + ("\n" if lines else ""))
    data = json.load(open(SPRITES_JSON, encoding="utf-8"))
    data["actorSize"] = {"_note": "Per-look size (1 = actorLook.scale), set in tools/sprite-picker.html. A special look without its own size uses its monster's.",
                         **{k: round(v, 2) for k, v in sorted(sizes.items()) if round(v, 2) != 1}}
    with open(SPRITES_JSON, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False); fh.write("\n")
    run = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "pack_sprites.py")], cwd=ROOT,
                         capture_output=True, text=True, timeout=300)
    return (200 if run.returncode == 0 else 500), {"ok": run.returncode == 0, "output": run.stdout + run.stderr}


def handle(handler, method):
    """Answers a /dev/ request; returns False if the path isn't one of ours."""
    path = handler.path.split("?")[0]
    if not path.startswith("/dev/"): return False
    port = handler.server.server_address[1]
    same_site = handler.headers.get("Origin") in (f"http://localhost:{port}", f"http://127.0.0.1:{port}")
    if method == "GET" and path == "/dev/library.json":
        status, payload = 200, library()
    elif method == "POST" and path == "/dev/save" and same_site:
        try:
            body = json.loads(handler.rfile.read(int(handler.headers.get("Content-Length", 0))) or b"{}")
            status, payload = save(body)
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
