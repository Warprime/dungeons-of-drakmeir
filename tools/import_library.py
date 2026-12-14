"""Copy Eric's sprite library into the repo, one image per sprite (docs/art-pipeline.md).

    python3 tools/import_library.py "C:\\Users\\Owner\\Desktop\\Sprites\\Dungeons of Drakmeir"

From the Sprites folder:
  - game/_library.zip: the sprites already cut from his sheets (<sheet>_a/b/c/d.png).
  - monsters/, Heroes/, loot/: 2x2 sheets (e.g. 256x256). Any sheet not in the library yet is cut
    into four squares the same way: _a top-left, _b top-right, _c bottom-left, _d bottom-right.
    Empty squares are skipped.
Writes art/library/{monsters,heroes,loot}/. Existing images are kept; nothing is deleted.
The Sprite Picker (tools/sprite-picker.html) shows this library.
"""
import io, os, re, sys, zipfile
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, "art", "library")
SHEET_FOLDERS = {"monsters": "monsters", "heroes": "heroes", "loot": "loot"}  # lowercased source folder -> library folder

def main():
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    src = sys.argv[1]
    added = 0
    zpath = os.path.join(src, "game", "_library.zip")
    if os.path.exists(zpath):
        with zipfile.ZipFile(zpath) as z:
            for name in z.namelist():
                parts = name.split("/")
                if not name.lower().endswith(".png") or len(parts) < 3: continue
                out = os.path.join(LIB, parts[1].lower(), parts[-1].lower())
                if os.path.exists(out): continue
                os.makedirs(os.path.dirname(out), exist_ok=True)
                with open(out, "wb") as fh: fh.write(z.read(name))
                added += 1
    for folder in os.listdir(src):
        lib_folder = SHEET_FOLDERS.get(folder.lower())
        if not lib_folder or not os.path.isdir(os.path.join(src, folder)): continue
        for f in sorted(os.listdir(os.path.join(src, folder))):
            if not f.lower().endswith(".png"): continue
            base = re.sub(r"[^a-z0-9_-]+", "_", f[:-4].lower())
            if any(os.path.exists(os.path.join(LIB, lib_folder, f"{base}_{s}.png")) for s in "abcd"): continue
            im = Image.open(os.path.join(src, folder, f)).convert("RGBA")
            w, h = im.size
            if w != h or w % 2:
                print(f"  skipped {folder}/{f}: {w}x{h} isn't a square 2x2 sheet"); continue
            half = w // 2
            for n, s in enumerate("abcd"):
                q = im.crop((n % 2 * half, n // 2 * half, n % 2 * half + half, n // 2 * half + half))
                if q.getchannel("A").getbbox() is None: continue  # empty square
                os.makedirs(os.path.join(LIB, lib_folder), exist_ok=True)
                q.save(os.path.join(LIB, lib_folder, f"{base}_{s}.png"), optimize=True)
                added += 1
    total = sum(len(fs) for _, _, fs in os.walk(LIB))
    print(f"Added {added} image(s); art/library now has {total}.")

if __name__ == "__main__":
    main()
