"""Builds the monster behaviour workbook (dist/drakmeir-monster-behaviour.xlsx) from the game data,
so the design sheet always matches what the game actually does.

Tabs: Read me · Stances · Factions · Monsters · Upgrades · Food · Rules
Source: app/data/factions.json, monsters.json, promotions.json, bosses.json, visuals.json, config.json, the dungeon file.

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

load = lambda name: json.load(open(os.path.join(DATA, name), encoding="utf-8"))
monsters = load("monsters.json")
factions = load("factions.json")
visuals = load("visuals.json")
config = load("config.json")
dungeon = load("dungeons/black-warren.json")
promotions = load("promotions.json")
bosses = load("bosses.json")
everyone = monsters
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
    if m.get("visibleBrightness"):
        bits.append(f"hard to see (needs brightness {m.get('visibleBrightness')})")
    return "; ".join(bits) or "—"


def special_text(m):
    extra = []
    if m.get("asleep"):
        extra.append(f"asleep; wakes at {m.get('wakeNoiseRadius')} tiles or in light")
    if m.get("range"):
        extra.append(f"sling, range {m['range']}")
    if m.get("webShot"):
        w = m["webShot"]
        extra.append(f"spits webs (range {w['range']}, holds {w['holdTurns']}, every {w['cooldown']} turns)")
    if m.get("erraticChance"):
        extra.append("erratic flight")
    if m.get("disguise"):
        extra.append("disguised as an item")
    if m.get("paralyzeTurns"):
        extra.append(f"paralyses {m['paralyzeTurns']} turns")
    if m.get("biteHoldTurns"):
        extra.append(f"bite holds {m['biteHoldTurns']} turns")
    if m.get("regeneration"):
        r = m["regeneration"]
        extra.append(f"regenerates {r['perTurn']}/turn ({r['suppressedBy']} stops it for {r['suppressTurns']})")
    if m.get("ignoresWebs"):
        extra.append("walks through webs")
    return "; ".join(extra) or "—"


def senses_text(m):
    s = m.get("senses", {})
    parts = [f"sight {s.get('sight', factions['ranges']['sight'])}"]
    if s.get("smell"):
        parts.append(f"smell {s['smell']} (through walls)")
    if s.get("vibration"):
        parts.append(f"vibration {s['vibration']} (webs)")
    return ", ".join(parts)


def group_text(m):
    g = m.get("group")
    if not g:
        return "—"
    return (f"Leader of {id_list(g['recruits'])} within {g['recruitRadius']}; keeps them within {g['leash']}; "
            f"on death they {g['onDeath']} for {g['routTurns']} turns")


def exceptions_text(m):
    st = m.get("stances") or {}
    label = lambda k: "everything else" if k == "*" else names.get(k) or factions["factions"].get(k, {}).get("name", k)
    return "; ".join(f"{STANCE_NAMES.get(v, v)} {label(k)}" for k, v in st.items()) or "—"


STANCE_NAMES = {"hunts": "Hunts", "huntsWounded": "Hunts when wounded", "attacksAdjacent": "Attacks if next to it",
                "ambush": "Ambush", "ignores": "Ignores", "avoids": "Avoids", "flees": "Flees", "defends": "Defends"}


def monsters_tab(ws):
    rows = []
    for m in everyone:
        look = visuals["actors"].get(m["id"], {})
        feed = m.get("feed")
        size = m.get("size", [1, 1])
        rows.append([
            m["id"], m["name"], look.get("glyph", ""), factions["factions"].get(m.get("faction"), {}).get("name", m.get("faction")),
            m.get("sizeClass", ""), f"{size[0]}×{size[1]}", m.get("tier", "") or "common",
            m.get("hp"), "–".join(map(str, m.get("damage", []))), m.get("armor", 0),
            ", ".join(m.get("movement", ["walk"])), ", ".join(m.get("habitats", config["monsterHabitats"]["default"])),
            "yes" if m.get("staysInHabitat") else "no", senses_text(m), light_text(m),
            exceptions_text(m), group_text(m),
            f"{int(m['morale']['breakChance'] * 100)}% to run per hit at or under {int(m['morale']['breakAt'] * 100)}% HP" if m.get("morale") else "—",
            id_list(m.get("diet")) if "diet" in m else "—",
            {"always": "always (scavenger)", "wounded": f"when wounded (below {int(config['hunting']['woundedBelow'] * 100)}% HP)"}.get(m.get("eatsCorpses"), "never"),
            f"{feed['turns']} turns, +{feed['healPerTurn']} HP/turn" if feed else "—",
            "no" if m.get("death", {}).get("body") is False else "yes",
            special_text(m),
            " ".join(v for k, v in m.items() if k.startswith("_") and isinstance(v, str)),
        ])
    table(ws, ["ID", "Name", "Letter", "Faction", "Size class", "Footprint", "Tier", "HP", "Damage", "Armour",
               "Movement", "Habitats", "Stays in habitat", "Senses", "Light", "Stance exceptions", "Group",
               "Morale", "Diet", "Eats bodies", "Feeding", "Leaves a body", "Special", "Notes"],
          rows, [16, 16, 7, 11, 10, 9, 8, 5, 8, 8, 9, 11, 9, 26, 22, 30, 34, 16, 26, 22, 18, 9, 40, 50])


def stances_tab(ws):
    rows = [[STANCE_NAMES[k], k, v] for k, v in factions["stances"].items()]
    table(ws, ["Stance", "Data key", "What it does"], rows, [22, 16, 90])
    ws.append([])
    ws.append(["Order a stance is decided in (highest first): status effect (fear) > leader's orders > morale > "
               "monster's own exceptions > faction grid > size default."])
    ws.append(["Size defaults: hunters only hunt things their size or smaller; things flee bigger hunters. "
               "They never change how anything treats the player. Sizes: " + ", ".join(factions["sizeClasses"]) + "."])
    r = factions["ranges"]
    ws.append([f"Ranges: sight {r['sight']}, flees within {r['fleeRadius']}, avoids within {r['avoidRadius']}, "
               f"fights back up to {r['fightBackRadius']}, defends allies within {r['defendRadius']}."])


def factions_tab(ws):
    keys = list(factions["factions"].keys())
    rows_keys = [k for k in keys if k != "player"]
    label = lambda k: factions["factions"][k]["name"]
    rows = []
    for a in rows_keys:
        row = factions["grid"].get(a, {})
        rows.append([label(a)] + [STANCE_NAMES.get(row.get(t), "") if t != a or row.get(t) else "" for t in keys])
    table(ws, ["Faction ↓ treats →"] + [label(k) for k in keys], rows, [18] + [16] * len(keys))
    ws.append([])
    ws.append(["Blank = Ignores. Monster rows on the Monsters tab can override this (Stance exceptions)."])
    ws.append(["Members: " + "; ".join(f"{label(k)}: " + ", ".join(m['name'] for m in everyone if m.get('faction') == k)
                                        for k in rows_keys)])


def upgrades_tab(ws):
    """Champions, uniques and bosses: the tiers (promotions.json) and the traits they roll."""
    tiers = [(k, t) for k, t in promotions["tiers"].items() if k not in ("role", "mod")]
    rows = [[t["label"], f"x{t.get('hpMult', 1)}", f"x{t.get('damageMult', 1)}", f"+{t.get('armorBonus', 0)}", t.get("traits", 0),
             "yes" if t.get("named") else "",
             ", ".join(promotions["traits"].get(x, {}).get("name", x) for x in t.get("excludeTraits", []))] for k, t in tiers]
    table(ws, ["Tier", "Health", "Damage", "Armor", "Random traits", "Named", "Never rolls"], rows, [14, 10, 10, 10, 14, 10, 24])
    pr = dungeon.get("promotions", {})
    ch, un = pr.get("champion", {}), pr.get("unique", {})
    ws.append([])
    ws.append([f"How often ({dungeon.get('name', 'Black Warren')}): each monster {round(ch.get('chance', 0) * 100)}% to be a Champion "
               f"(floor {ch.get('minFloor', 1)}+); each floor {round(un.get('chancePerFloor', 0) * 100)}% for one Unique "
               f"(floor {un.get('minFloor', 1)}+). Never: " + ", ".join(pr.get("exclude", []) + [f"{s} monsters" for s in pr.get("excludeSizes", [])]) + "."])
    ws.append(["Every boss is its monster at the Boss tier, plus one random trait (some bosses have a fixed one: see below)."])
    d = promotions.get("depth")
    if d:
        ws.append([f"Depth bonus ({', '.join(d['tiers'])}): +{d['perFloor']} for each floor below floor {d['fromFloor']}, up to +{d['maxBonus']}, "
                   f"added to the tier's Health and Damage multipliers (a Boss's x1.8 health is x{round(1.8 + d['maxBonus'], 2)} at the cap). "
                   "It adds no traits."])
    ws.append([])
    start = ws.max_row + 1
    ws.append(["Trait", "Adjective", "What it does", "Only on", "Never on"])
    for c in ws[start]:
        c.font, c.fill, c.alignment = HEAD, HEAD_FILL, WRAP
    for tid, t in promotions["traits"].items():
        if tid.startswith("_"):
            continue
        only = []
        if t.get("roleOnly"):
            only.append("given by a role or depth variant, never rolled")
        if t.get("factions"):
            only.append("factions: " + ", ".join(t["factions"]))
        if t.get("tiers"):
            only.append("tiers: " + ", ".join(t["tiers"]))
        if t.get("requires"):
            only.append("monsters with: " + ", ".join(t["requires"]))
        never = []
        if t.get("excludesIf"):
            never.append("monsters that already have: " + ", ".join(t["excludesIf"]))
        if t.get("notMonsters"):
            never.append(id_list(t["notMonsters"]))
        ws.append([t.get("name", tid), t.get("adjective", ""), t.get("description", ""), "; ".join(only), "; ".join(never)])
        for c in ws[ws.max_row]:
            c.alignment = WRAP
    for i, w in enumerate([18, 16, 70, 34, 34], 1):
        ws.column_dimensions[get_column_letter(i)].width = max(ws.column_dimensions[get_column_letter(i)].width or 0, w)
    ws.append([])
    ws.append(["Bosses with a fixed trait: " + (", ".join(f"{bid.replace('-', ' ').title()}: {promotions['traits'][b['bossTrait']].get('name', b['bossTrait'])}"
               for bid, b in bosses["bosses"].items() if isinstance(b, dict) and b.get("bossTrait")) or "none")])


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
        ("Fighting back", "Anything attacked fights back, chasing its attacker up to the fight-back range."),
        ("Leaders", "A leader's orders are absolute: followers fight what it fights, even ones that normally flee. Only fear (magic, abilities) breaks it. When the leader dies its followers rout."),
        ("Morale", "Each hit that leaves a monster with morale at or under its break line (goblins: half health) gives a seeded chance (goblins: 50%) to break and run. A leader holds them."),
        ("Defends", "When something attacks a monster, nearby monsters that 'defend' it make the attacker their foe."),
        ("Flyers", "Flying monsters pass over water, floor traps and webs in the open. A web next to a wall is strung high enough to catch them."),
        ("Combined creatures (planned)", "A rider and mount share health; at a threshold the weaker dies, leaving a body, and the other carries on (Eric)."),
        ("Nearest target", "A hunter goes for whichever is nearer: its prey, a body it wants, or you."),
        ("Feeding", "After a kill or reaching a body, a monster eats for its feeding turns and heals. It won't chase you while eating, but still bites if you're next to it."),
        ("Shrieks", f"A kill out of sight within {h['shriekRadius']} tiles of you: 'Something shrieks in the dark.'"),
        ("Wounded", f"'When wounded' means below {int(h['woundedBelow'] * 100)}% health."),
        ("Habitats", "Monsters are placed only where they'd live (land monsters never in water); bats fly. 'Stays in habitat' monsters won't follow you out of it (spiders won't cross water)."),
        ("Webs", "A web holds whoever walks into it for 3 turns, then tears. Anything stuck in a web within a spider's web sense calls it. Spiders walk through webs."),
        ("Goblin traps", "Goblins know where their traps are and walk around them. Everything else can be lured onto them."),
        ("Throw rock", f"Monsters within {config['throwRock']['noiseRadius']} tiles of where a rock lands, that aren't already after you, come to look (sleepers wake)."),
        ("Sides", "Monsters from one home share a side: always allies, whatever their kinds. They defend each other and never hunt, flee from or eat each other."),
        ("Homes", "Goblin camps, rat nests, bat roosts, spider lairs and bear dens (homes.json). A monster that breaks or flees runs home, raises the alarm, and regroups there. Idle members stay near home. Loners (Gloomcrawler, oozes, mimics) have none."),
        ("Bodies", "Dead things leave a body unless they're slimes, fell through a sinkhole, or were eaten on the spot."),
        ("Bosses", "Any monster can be a dungeon's boss: the dungeon file picks the monster and its lair. Bosses are promoted monsters with a generated name and title (promotions.json, names.json). The Black Warren's boss is a promoted Troll, e.g. 'Murbuk Marrow-Smasher, Troll Chieftain'."),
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
        "This sheet mirrors app/data/monsters.json, factions.json and the dungeon file. The game reads the JSON, not this sheet.",
        "To change a behaviour: edit it here (or add a comment), then ask Claude to sync the sheet into the game.",
        "Claude regenerates the sheet after changing monsters, so it stays current.",
        "",
        "Tabs: Stances (the fixed list) · Factions (who treats whom how) · Monsters (one row each, with exceptions) · Upgrades (champions, uniques, bosses and their traits) · Food · Rules.",
    ]:
        ws.append([line])
    ws["A1"].font = Font(bold=True, size=14)
    stances_tab(wb.create_sheet("Stances"))
    factions_tab(wb.create_sheet("Factions"))
    monsters_tab(wb.create_sheet("Monsters"))
    upgrades_tab(wb.create_sheet("Upgrades"))
    food_tab(wb.create_sheet("Food"))
    rules_tab(wb.create_sheet("Rules"))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    wb.save(OUT)
    print(f"Wrote {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
