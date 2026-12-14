"""Copy Eric's sprite library into the repo, one picture per figure (docs/art-pipeline.md).

    python tools/import_library.py "C:\\Users\\Owner\\Desktop\\Sprites\\Dungeons of Drakmeir" [--fresh]

From the Sprites folder:
  - game/_library.zip: the quarters already cut from his sheets (<sheet>_a/b/c/d.png).
  - monsters/, Heroes/, loot/: 2x2 sheets (e.g. 256x256). A sheet not in the zip is cut into the same
    four quarters: _a top-left, _b top-right, _c bottom-left, _d bottom-right.
Then:
  - Quarters that are really one big creature (their art runs across the cut, e.g. a dragon or a
    2x2 boss) are joined back into one picture named after the sheet (dragon_02).
  - The same art found twice (two sheet files with the same pictures) is kept once.
  - Each picture is cut into its figures (tools/figures.py): a quarter holding four goblins becomes
    goblin_01_c_1 .. goblin_01_c_4; a quarter with one figure keeps its name.
Writes art/library/{monsters,heroes,loot}/. Existing pictures are kept; --fresh empties the library
first (only do that before any are picked in the Sprite Picker: picks name these files).
The Sprite Picker (tools/sprite-picker.html) shows this library.
"""
import io, os, re, shutil, sys, zipfile
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from figures import figures, ALPHA

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, "art", "library")
SHEET_FOLDERS = {"monsters": "monsters", "heroes": "heroes", "loot": "loot"}  # lowercased source folder -> library folder
JOINED = 50  # quarters whose art touches across the cuts along more pixels than this are one creature
QUARTERS = "abcd"

def clean(name):
    return re.sub(r"[^a-z0-9_-]+", "_", name.lower())

def read_sources(src):
    """{(folder, sheet): {quarter letter: RGBA image}} from the zip and the sheet folders."""
    sheets = {}
    zpath = os.path.join(src, "game", "_library.zip")
    if os.path.exists(zpath):
        with zipfile.ZipFile(zpath) as z:
            for name in z.namelist():
                parts = name.split("/")
                if not name.lower().endswith(".png") or len(parts) < 3: continue
                base = clean(parts[-1][:-4])
                m = re.match(r"(.+)_([abcd])$", base)
                sheet, q = (m.group(1), m.group(2)) if m else (base, "")
                im = Image.open(io.BytesIO(z.read(name))).convert("RGBA")
                sheets.setdefault((parts[1].lower(), sheet), {})[q] = im
    for folder in os.listdir(src):
        lib_folder = SHEET_FOLDERS.get(folder.lower())
        if not lib_folder or not os.path.isdir(os.path.join(src, folder)): continue
        for f in sorted(os.listdir(os.path.join(src, folder))):
            if not f.lower().endswith(".png"): continue
            key = (lib_folder, clean(f[:-4]))
            if key in sheets: continue
            im = Image.open(os.path.join(src, folder, f)).convert("RGBA")
            w, h = im.size
            if w != h or w % 2:
                print(f"  skipped {folder}/{f}: {w}x{h} isn't a square 2x2 sheet"); continue
            half = w // 2
            sheets[key] = {q: im.crop((n % 2 * half, n // 2 * half, n % 2 * half + half, n // 2 * half + half))
                           for n, q in enumerate(QUARTERS)}
    return sheets

def touching(quarters):
    """How many pixels of art run across the cuts between the four quarters."""
    if set(quarters) - set(QUARTERS) or len({im.size for im in quarters.values()}) != 1: return 0
    size = next(iter(quarters.values())).size
    a = {q: np.array(quarters[q].getchannel("A")) > ALPHA if q in quarters else np.zeros(size[::-1], bool)
         for q in QUARTERS}
    return int((a["a"][:, -1] & a["b"][:, 0]).sum() + (a["c"][:, -1] & a["d"][:, 0]).sum()
               + (a["a"][-1, :] & a["c"][0, :]).sum() + (a["b"][-1, :] & a["d"][0, :]).sum())

def pictures(sheets):
    """(folder, name, image) for every picture to cut into figures."""
    for (folder, sheet), quarters in sorted(sheets.items()):
        if touching(quarters) > JOINED:
            w, h = next(iter(quarters.values())).size
            whole = Image.new("RGBA", (w * 2, h * 2))
            for n, q in enumerate(QUARTERS):
                if q in quarters: whole.alpha_composite(quarters[q], (n % 2 * w, n // 2 * h))
            yield folder, sheet, whole
            continue
        for q, im in sorted(quarters.items()):
            if im.getchannel("A").getbbox() is None: continue  # empty quarter
            yield folder, f"{sheet}_{q}" if q else sheet, im

def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__); sys.exit(1)
    if "--fresh" in sys.argv and os.path.isdir(LIB):
        shutil.rmtree(LIB)
    added, seen, same = 0, set(), 0
    for folder, name, im in pictures(read_sources(args[0])):
        figs = figures(im)
        names = [name] if len(figs) == 1 else [f"{name}_{i}" for i in range(1, len(figs) + 1)]
        for n, fig in zip(names, figs):
            out = os.path.join(LIB, folder, n + ".png")
            if os.path.exists(out): continue
            key = (fig.size, fig.tobytes())
            if key in seen: same += 1; continue  # the same art saved under another sheet name
            seen.add(key)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            fig.save(out, optimize=True)
            added += 1
    total = sum(len(fs) for _, _, fs in os.walk(LIB))
    print(f"Added {added} picture(s); art/library now has {total}." + (f" Skipped {same} copies." if same else ""))

if __name__ == "__main__":
    main()
