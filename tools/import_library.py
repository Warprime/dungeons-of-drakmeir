"""Copy Eric's sprite library into the repo, one picture per figure (docs/art-pipeline.md).

    python tools/import_library.py ["<Sprites folder>"] [--sync]

The Sprites folder defaults to tools/local.json "spritesFolder", else Desktop/Sprites/Dungeons of Drakmeir.
From it:
  - game/_library.zip: the quarters already cut from his sheets (<sheet>_a/b/c/d.png): an older
    snapshot, used for sheets that aren't in the folders below.
  - monsters/, Heroes/, loot/ (and any subfolders in them, e.g. monsters/goblins/): any picture; it replaces the zip's copy of the same sheet. A 2x2 sheet (its middle lines empty) is cut into the same
    four quarters as the zip: _a top-left, _b top-right, _c bottom-left, _d bottom-right. Anything
    else (one creature, a big dragon) is kept whole, named after its file.
Then:
  - Quarters that are really one big creature (their art runs across the cut, e.g. a dragon or a
    2x2 boss) are joined back into one picture named after the sheet (dragon_02).
  - The same art found twice (two sheet files with the same pictures) is kept once.
  - Each picture is cut into its figures (tools/figures.py): a quarter holding four goblins becomes
    goblin_01_c_1 .. goblin_01_c_4; a quarter with one figure keeps its name.
Names only depend on the files, so rebuilding gives the same names and picks stay connected.
Default: adds pictures that are new. --sync: makes art/library match the Sprites folder exactly
(pictures whose source is gone are removed) and lists picks whose picture no longer exists.
art/library/hidden.txt (pictures hidden in the picker) is kept either way.
Subfolders only sort the Sprite Picker (its sections); picture names don't include them, so moving a
sheet to another subfolder never breaks a pick. Sheet names must be unique across subfolders.
art/library/index.json: each picture's sheet and subfolder, for the picker.
art/library/folder-sheets.txt lists every sheet ever seen in the folders. A sheet that was in a folder and
is gone now was deleted by Eric: the zip's older copy of it is not used either, so it stays gone.
The Sprite Picker's "Update library" button runs this with --sync.
"""
import io, json, os, re, shutil, sys, tempfile, zipfile
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from figures import figures, settle, ALPHA, _grid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, "art", "library")
HIDDEN = "hidden.txt"  # in LIB: pictures hidden in the Sprite Picker
SEEN = os.path.join(LIB, "folder-sheets.txt")  # every sheet ever seen in the folders: "<library folder>/<sheet>" a line
ASSIGN = os.path.join(ROOT, "art", "sprites", "assign.txt")
LOCAL = os.path.join(ROOT, "tools", "local.json")  # this machine's settings (not in git)
SHEET_FOLDERS = {"monsters": "monsters", "heroes": "heroes", "loot": "loot"}  # lowercased source folder -> library folder
JOINED = 50  # quarters whose art touches across the cuts along more pixels than this are one creature
QUARTERS = "abcd"

def clean(name):
    return re.sub(r"[^a-z0-9_-]+", "_", name.lower())

def seen_sheets():
    if not os.path.exists(SEEN): return set()
    return {tuple(l.strip().split("/", 1)) for l in open(SEEN, encoding="utf-8") if "/" in l and not l.startswith("#")}

def folder_files(src):
    """[(library folder, subfolder, path)] for every picture in the sheet folders and their subfolders."""
    out = []
    for folder in sorted(os.listdir(src)):
        lib_folder = SHEET_FOLDERS.get(folder.lower())
        top = os.path.join(src, folder)
        if not lib_folder or not os.path.isdir(top): continue
        for d, subdirs, fs in os.walk(top):
            subdirs.sort()
            sub = os.path.relpath(d, top).replace(os.sep, "/")
            for f in sorted(fs):
                if f.lower().endswith(".png"): out.append((lib_folder, "" if sub == "." else sub, os.path.join(d, f)))
    return out

def folder_sheets(src):
    """{(library folder, sheet)} for every picture now in the sheet folders."""
    return {(lib_folder, clean(os.path.basename(path)[:-4])) for lib_folder, _, path in folder_files(src)}

def remember_sheets(src):
    """Adds the folders' sheets to folder-sheets.txt."""
    all_seen = seen_sheets() | folder_sheets(src)
    os.makedirs(LIB, exist_ok=True)
    with open(SEEN, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("# Sheets seen in the Sprites folders (tools/import_library.py). One deleted from its folder\n"
                 "# stays deleted: the old _library.zip copy is not used. Remove a line to let the zip's copy back.\n")
        fh.write("".join(f"{a}/{b}\n" for a, b in sorted(all_seen)))

CATEGORY = {}  # (library folder, sheet) -> subfolder it came from ('' = the top folder or the zip)

def read_sources(src):
    """{(folder, sheet): {quarter letter: RGBA image}} from the zip and the sheet folders. A sheet in
    both comes from the folder: that's where Eric replaces art; the zip is an older snapshot. A sheet
    that was once in a folder and is gone now was deleted, so the zip's copy is skipped too."""
    deleted = seen_sheets() - folder_sheets(src)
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
                if (parts[1].lower(), sheet) in deleted: continue
                im = Image.open(io.BytesIO(z.read(name))).convert("RGBA")
                sheets.setdefault((parts[1].lower(), sheet), {})[q] = im
    for lib_folder, subfolder, path in folder_files(src):
        key = (lib_folder, clean(os.path.basename(path)[:-4]))
        if key in CATEGORY: print(f"warning: two sheets named {key[1]} in {lib_folder} (subfolders '{CATEGORY[key]}' and '{subfolder}'); the second wins")
        CATEGORY[key] = subfolder
        im = Image.open(path).convert("RGBA")
        w, h = im.size
        # A sheet the zip had is cut the same way it was (keeps its pictures' names, and the picks
        # that use them); a new one is cut into quarters if it is a 2x2 grid.
        had = sheets.get(key)
        quartered = set(had) <= set(QUARTERS) if had else _grid(np.array(im.getchannel("A")) > ALPHA)
        if w == h and w % 2 == 0 and quartered:
            half = w // 2
            sheets[key] = {q: im.crop((n % 2 * half, n // 2 * half, n % 2 * half + half, n // 2 * half + half))
                           for n, q in enumerate(QUARTERS)}
        else:
            sheets[key] = {"": im}  # one picture: a single creature, a big dragon, a loose pile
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
    """(folder, name, image, sheet) for every picture to cut into figures."""
    for (folder, sheet), quarters in sorted(sheets.items()):
        if touching(quarters) > JOINED:
            w, h = next(iter(quarters.values())).size
            whole = Image.new("RGBA", (w * 2, h * 2))
            for n, q in enumerate(QUARTERS):
                if q in quarters: whole.alpha_composite(quarters[q], (n % 2 * w, n // 2 * h))
            yield folder, sheet, whole, sheet
            continue
        # Overhangs across the quarter lines (a sword tip poking into the next quarter) go first.
        # Not on loot sheets: long spears lie across the cells on purpose.
        if folder != "loot" and len(quarters) > 1 and not set(quarters) - set(QUARTERS) and len({im.size for im in quarters.values()}) == 1:
            w, h = next(iter(quarters.values())).size
            whole = Image.new("RGBA", (w * 2, h * 2))
            for n, q in enumerate(QUARTERS):
                if q in quarters: whole.alpha_composite(quarters[q], (n % 2 * w, n // 2 * h))
            whole = settle(whole, w)
            quarters = {q: whole.crop((n % 2 * w, n // 2 * h, n % 2 * w + w, n // 2 * h + h))
                        for n, q in enumerate(QUARTERS) if q in quarters}
        for q, im in sorted(quarters.items()):
            if im.getchannel("A").getbbox() is None: continue  # empty quarter
            yield folder, f"{sheet}_{q}" if q else sheet, im, sheet

def source_folder(args):
    if args: return args[0]
    if os.path.exists(LOCAL):
        folder = json.load(open(LOCAL, encoding="utf-8")).get("spritesFolder")
        if folder: return folder
    return os.path.join(os.path.expanduser("~"), "Desktop", "Sprites", "Dungeons of Drakmeir")

def build(src, dest):
    """Writes every figure from the Sprites folder into dest; returns how many copies were skipped."""
    seen, same = set(), 0
    index = {}
    for folder, name, im, sheet in pictures(read_sources(src)):
        figs = figures(im, overhangs=folder != "loot")
        names = [name] if len(figs) == 1 else [f"{name}_{i}" for i in range(1, len(figs) + 1)]
        for n, fig in zip(names, figs):
            key = (fig.size, fig.tobytes())
            if key in seen: same += 1; continue  # the same art saved under another sheet name
            seen.add(key)
            index[f"{folder}/{n}"] = {"sheet": sheet, "group": CATEGORY.get((folder, sheet), "")}
            os.makedirs(os.path.join(dest, folder), exist_ok=True)
            fig.save(os.path.join(dest, folder, n + ".png"), optimize=True)
    return same, index

def files(base):
    return {os.path.relpath(os.path.join(d, f), base).replace(os.sep, "/")
            for d, _, fs in os.walk(base) for f in fs if f.endswith(".png")} if os.path.isdir(base) else set()

def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    src = source_folder(args)
    if not os.path.isdir(src):
        print(f"Sprites folder not found: {src}\nPass it as the first argument, or set \"spritesFolder\" in tools/local.json.")
        sys.exit(1)
    sync = "--sync" in sys.argv
    remember_sheets(src)
    with tempfile.TemporaryDirectory() as tmp:
        same, index = build(src, tmp)
        new, old = files(tmp), files(LIB)
        added, removed = sorted(new - old), sorted(old - new) if sync else []
        for f in added:
            os.makedirs(os.path.dirname(os.path.join(LIB, f)), exist_ok=True)
            shutil.copyfile(os.path.join(tmp, f), os.path.join(LIB, f))
        for f in removed: os.remove(os.path.join(LIB, f))
        changed = [f for f in sorted(new & old) if sync and open(os.path.join(tmp, f), "rb").read() != open(os.path.join(LIB, f), "rb").read()]
        for f in changed: shutil.copyfile(os.path.join(tmp, f), os.path.join(LIB, f))
    with open(os.path.join(LIB, "index.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"_note": "Built by tools/import_library.py: each picture's sheet and the subfolder of Eric's Sprites folder it came from (Sprite Picker sections). Don't edit.",
                   **dict(sorted(index.items()))}, fh, indent=0)
    print(f"Sprites folder: {src}")
    print(f"{len(added)} new, {len(changed)} changed, {len(removed)} removed; art/library has {len(files(LIB))} pictures."
          + (f" Skipped {same} copies." if same else ""))
    for f in added[:40]: print("  new:", f)
    for f in removed[:40]: print("  removed:", f)
    if os.path.exists(ASSIGN):
        gone = []
        for line in open(ASSIGN, encoding="utf-8"):
            body = line.split("#", 1)[0]
            if "=" not in body: continue
            look, image = (x.strip() for x in body.split("=", 1))
            if image.startswith("library/") and not os.path.exists(os.path.join(ROOT, "art", image.split("@")[0] + ".png")):
                gone.append(f"{look} = {image}")
        if gone: print("Picks whose picture is gone (pick another in the Sprite Picker):\n  " + "\n  ".join(gone))

if __name__ == "__main__":
    main()
