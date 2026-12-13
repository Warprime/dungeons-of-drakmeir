"""Copies race name data from Eric's Impossible Codex fantasy name generator into app/data/names.json.

Only the races listed in names.json "races" are imported (so the game ships just what it uses).
Usage: python3 tools/import_names.py [path to impossiblecodex repo]   (default ../impossiblecodex)
Dev tool only: never shipped.
"""
import json, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
codex = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ROOT.parent / "impossiblecodex")
src = codex / "src/data/fantasy-name-generator/genres/fantasy/races"
names_path = ROOT / "app/data/names.json"
names = json.loads(names_path.read_text())

for race_id, race in names["races"].items():
    folder = src / race.get("source", race_id)
    given = {}
    for g in ("male", "female"):
        f = folder / f"{g}-given.json"
        if f.exists():
            given[g] = json.loads(f.read_text())
    epithets = {}
    for f in sorted((folder / "epithets").glob("*.json")):
        epithets[f.stem] = json.loads(f.read_text())
    race["given"] = given
    race["epithets"] = {k: v for k, v in epithets.items() if k in race["useEpithets"]}
    print(f"{race_id}: given {list(given)}, epithets {list(race['epithets'])}")

names_path.write_text(json.dumps(names, indent=2, ensure_ascii=False) + "\n")
print("Wrote", names_path.relative_to(ROOT))
