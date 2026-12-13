"""Builds the monster behaviour workbook (dist/drakmeir-monster-behaviour.xlsx) from the game data,
so the design sheet always matches what the game actually does.

Tabs: Read me · Monsters · Who attacks whom · Food · Rules
Source: app/data/monsters.json, bosses.json, visuals.json, config.json, the dungeon file.

Usage:  python3 tools/export_behaviour.py
"""
import datetime
import json
import os

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "app", "data")
OUT = os.path.join(ROOT, "dist", "drakmeir-monster-behaviour.xlsx")

load = lambda name: json.load(open(os.path.join(DATA, name)))
monsters = load("monsters.json")
bosses = load("bosses.json")
visuals = load("visuals.json")
config = load("config.json")
dungeon = load("dungeons/black-warren.json")
everyone = monsters + [b for b in bosses if b["id"] not in {m["id"] for m in monsters}]
names = {m["id"]: m["name"] for m in everyone}

HEAD = Font(bold=True, color="FFFFFF")
HEAD_FILL = PatternFill("solid", fgColor="3A3542")
WRAP = Alignment(wrap_text=True, vertical="top")


def table(ws, headers, rows, widths):
    ws.append(headers)
    for c in ws[1]:
        c.font, c.fill, c.alignment = HEAD, HEAD_FILL, WRAP
    for r in rows:
        ws.append(r)
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.alignment = WRAP
    ws.freeze_panes = "B2"


def id_list(value):
    if value == "any":
        return "anything"
    return ", ".join(names.get(i, i) for i in value or []) or "—"


def light_text(m):
    bits = []
    if m.get("light") and m["light"] != "neutral":
        bits.append(m["light"])
    if m.get("carries"):
        bits.append(f"carries {m['carries']}")
    if m.get("fleesBrightLight"):
        bits.append(f"flees light ≥ {m.get('fleeBrightness')}")
    if m.get("invisibleInDarkness") or m.get("visibleBrightness"):
        bits.append(f"hard to see (needs brightness {m.get('visibleBrightness')})")
    return "; ".join(bits) or "—"


def behaviour_text(m):
    if m.get("scavenger"):
        return "Scavenger: seeks bodies; bites only what's next to it or what hurt it"
    if m.get("roomBound"):
        return "Boss: stays in its lair"
    b = m.get("behavior", "melee")
    extra = []
    if m.get("asleep"):
        extra.append(f"asleep; wakes at {m.get('wakeNoiseRadius')} tiles or in light")
    if m.get("range"):
        extra.append(f"ranged {m['range']}")
    if m.get("webShot"):
        w = m["webShot"]
        extra.append(f"spits webs (range {w['range']}, holds {w['holdTurns']}, every {w['cooldown']} turns)")
    if m.get("packSize"):
        extra.append(f"packs of {m['packSize'][0]}–{m['packSize'][1]}")
    if m.get("disguise"):
        extra.append("disguised as an item")
    if m.get("paralyzeTurns"):
        extra.append(f"paralyses {m['paralyzeTurns']} turns")
    if m.get("regeneration"):
        extra.append("regenerates (fire stops it)")
    return b + (": " + "; ".join(extra) if extra else "")


def monsters_tab(ws):
    rows = []
    for m in everyone:
        look = visuals["actors"].get(m["id"], {})
        feed = m.get("feed")
        wounded = m.get("huntsWhenWounded")
        rows.append([
            m["id"], m["name"], look.get("glyph", ""), m.get("family", ""), m.get("tier", "") or "common",
            m.get("hp"), "–".join(map(str, m.get("damage", []))), m.get("armor", 0),
            ", ".join(m.get("habitats", config["monsterHabitats"]["default"])),
            "yes" if m.get("staysInHabitat") else "no",
            light_text(m), behaviour_text(m),
            id_list(m.get("hunts")) if m.get("hunts") else "—",
            f"{id_list(wounded['prey'])} (below {int(wounded['below'] * 100)}% HP)" if wounded else "—",
            m.get("huntRadius", "—"), m.get("webSense", "—"),
            id_list(m.get("diet")) if "diet" in m else "—",
            {"always": "always (scavenger)", "wounded": f"when wounded (below {int(config['hunting']['woundedBelow'] * 100)}% HP)"}.get(m.get("eatsCorpses"), "never"),
            m.get("corpseSense", "—"),
            f"{feed['turns']} turns, +{feed['healPerTurn']} HP/turn" if feed else "—",
            "no" if m.get("corpse") is False else "yes",
            "yes" if m.get("family") in dungeon.get("trapKnowledgeFamilies", ["beastkin"]) else "no",
            " ".join(v for k, v in m.items() if k.startswith("_") and isinstance(v, str)),
        ])
    table(ws, ["ID", "Name", "Letter", "Family", "Tier", "HP", "Damage", "Armour", "Habitats", "Stays in habitat",
               "Light", "Behaviour", "Hunts (alive)", "Hunts when wounded", "Hunt range", "Web sense",
               "Diet (what it eats)", "Eats bodies", "Smell range", "Feeding", "Leaves a body",
               "Knows goblin traps", "Notes"],
          rows, [16, 16, 7, 11, 9, 5, 8, 8, 12, 9, 22, 40, 26, 26, 8, 8, 28, 22, 8, 18, 8, 9, 50])


def relation(attacker, target):
    a = attacker
    if a.get("scavenger"):
        return "Only if next to it"
    hunts = a.get("hunts")
    if hunts == "any" and a.get("huntRadius", 0) <= 1:
        return "Mauls if next to it"
    if hunts == "any" or (hunts and target["id"] in hunts):
        return "Hunts"
    w = a.get("huntsWhenWounded")
    if w and target["id"] in w["prey"]:
        return "Hunts if wounded"
    return ""


def attacks_tab(ws):
    order = [m for m in everyone]
    headers = ["Attacker ↓ / Target →", "The player"] + [m["name"] for m in order]
    rows = []
    for a in order:
        if a.get("scavenger"):
            vs_player = "Only if next to it (or hurt by you)"
        elif a.get("roomBound"):
            vs_player = "Hunts (in its lair)"
        elif a.get("disguise"):
            vs_player = "Ambush when next to it"
        elif a.get("asleep"):
            vs_player = "Hunts once awake"
        else:
            vs_player = "Hunts"
        rows.append([a["name"], vs_player] + [("—" if t is a else relation(a, t)) for t in order])
    table(ws, headers, rows, [20, 22] + [14] * len(order))
    ws.append([])
    ws.append(["Everything fights back against whatever attacked it (chases it up to 6 tiles). Blank = ignores it."])


def food_tab(ws):
    order = [m for m in everyone if m.get("corpse") is not False]
    rows = []
    for e in everyone:
        diet = e.get("diet")
        mode = e.get("eatsCorpses")
        cells = []
        for t in order:
            eats = diet == "any" or (isinstance(diet, list) and t["id"] in diet)
            cells.append("" if not eats else ("Always" if mode == "always" else "When wounded" if mode == "wounded" else "Kills only"))
        rows.append([e["name"]] + cells)
    table(ws, ["Eater ↓ / Body →"] + [m["name"] for m in order], rows, [20] + [14] * len(order))
    ws.append([])
    ws.append(["'Kills only': eats what it kills on the spot (no body left), but doesn't seek out bodies."])
    c = dungeon["features"].get("corpses")
    if c:
        ws.append([f"Bodies already on each floor: {c['perFloor'][0]}–{c['perFloor'][1]} ("
                   + ", ".join(f"{names.get(t['id'], t['id'])} ×{t['weight']}" for t in c["types"]) + " by weight)."])


def rules_tab(ws):
    h = config["hunting"]
    rules = [
        ("Fighting back", "Anything attacked by a monster fights back, chasing its attacker up to 6 tiles."),
        ("Nearest target", "A hunter goes for whichever is nearer: its prey, a body it wants, or you."),
        ("Feeding", "After a kill or reaching a body, a monster eats for its feeding turns and heals. It won't chase you while eating, but still bites if you're next to it."),
        ("Shrieks", f"A kill out of sight within {h['shriekRadius']} tiles of you: 'Something shrieks in the dark.'"),
        ("Wounded", f"'When wounded' means below {int(h['woundedBelow'] * 100)}% health."),
        ("Habitats", "Monsters are placed only where they'd live (land monsters never in water); bats fly. 'Stays in habitat' monsters won't follow you out of it (spiders won't cross water)."),
        ("Webs", "A web holds whoever walks into it for 3 turns, then tears. Anything stuck in a web within a spider's web sense calls it. Spiders walk through webs."),
        ("Goblin traps", "Goblins know where their traps are and walk around them. Everything else can be lured onto them."),
        ("Throw rock", f"Monsters within {config['throwRock']['noiseRadius']} tiles of where a rock lands, that aren't already after you, come to look (sleepers wake)."),
        ("Bodies", "Dead things leave a body unless they're slimes, fell through a sinkhole, or were eaten on the spot."),
        ("Kills by monsters", "Give you nothing. Carried torches drop where they fall."),
    ]
    table(ws, ["Rule", "How it works"], rules, [18, 100])


def main():
    wb = Workbook()
    ws = wb.active
    ws.title = "Read me"
    ws.column_dimensions["A"].width = 110
    for line in [
        "Dungeons of Drakmeir — Monster Behaviour",
        f"Generated from the game data on {datetime.date.today().isoformat()} (game v{config['version']}).",
        "",
        "This sheet mirrors app/data/monsters.json, bosses.json and the dungeon file. The game reads the JSON, not this sheet.",
        "To change a behaviour: edit it here (or add a comment), then ask Claude to sync the sheet into the game.",
        "Claude regenerates the sheet after changing monsters, so it stays current.",
        "",
        "Tabs: Monsters (one row each) · Who attacks whom · Food (who eats which bodies) · Rules (shared rules).",
    ]:
        ws.append([line])
    ws["A1"].font = Font(bold=True, size=14)
    monsters_tab(wb.create_sheet("Monsters"))
    attacks_tab(wb.create_sheet("Who attacks whom"))
    food_tab(wb.create_sheet("Food"))
    rules_tab(wb.create_sheet("Rules"))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    wb.save(OUT)
    print(f"Wrote {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
