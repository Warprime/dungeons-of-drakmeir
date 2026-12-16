"""Builds the items workbook from the game data, so the design sheet always matches the game.

Writes dist/drakmeir-items.json (tab -> rows, for the Google Sheet) and dist/drakmeir-items.xlsx.
Tabs: Read me · Melee · Ranged · Armor · Lights · Potions & Scrolls · Wands & Staffs · Loot · Levels & Perks · Planned
The Loot tab's drop shares are formulas over the weights, so changing a weight shows the new odds.

Usage:  python3 tools/export_items.py
"""
import datetime
import json
import os

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "app", "data")
load = lambda name: json.load(open(os.path.join(DATA, name)))

weapons = load("weapons.json")
armor = load("armor.json")
lights = load("light-sources.json")
consumables = load("consumables.json")
magic = load("magic.json")
config = load("config.json")
progression = load("progression.json")
dungeon = load("dungeons/black-warren.json")

rng = lambda r: f"{r[0]}–{r[1]}" if r else "—"
avg = lambda r: (r[0] + r[1]) / 2


def trait_text(family):
    f = weapons["families"][family]
    t = f["trait"]
    if t == "bleed":
        b = f["bleed"]
        return f"Bleed: {b['damagePerTurn']}/turn for {b['turns']} turns (living)"
    if t == "reach":
        return f"Reach: hits {f['reach']} tiles away"
    if t == "knockback":
        bonus = ", ".join(f"+{v} vs {k}" for k, v in f.get("materialBonus", {}).items())
        return f"Knockback {f['knockback']['distance']}" + (f"; {bonus}" if bonus else "")
    if t == "cleave":
        bonus = ", ".join(f"+{v} vs {k}" for k, v in f.get("materialBonus", {}).items())
        return "Cleave: also hits both sides" + (f"; {bonus}" if bonus else "")
    if t == "sneakAttack":
        return f"Sneak attack ×{f['sneakAttack']['multiplier']}: sneak hits (max damage) tripled"
    return t


def effect_text(e):
    if not e:
        return "—"
    parts = []
    if "heal" in e: parts.append(f"heal {e['heal']}")
    if "healPerTurn" in e: parts.append(f"heal {e['healPerTurn']}/turn for {e['turns']} turns")
    if "setGlow" in e: parts.append(f"Glow {e['setGlow']} for {e['turns']} turns")
    if "glow" in e: parts.append(f"glowing mist (Glow {e['glow']}) for {e['turns']} turns")
    if "burnSelf" in e: parts.append(f"you burn {e['burnSelf']}/turn for {e['turns']} turns")
    if "darkVision" in e: parts.append(f"Dark Vision {e['darkVision']} for {e['turns']} turns")
    if "giveDarkVision" in e: parts.append(f"creatures in 3×3 get Dark Vision {e['giveDarkVision']} for {e['turns']} turns")
    if "fireBurst" in e: parts.append(f"flames: full on target, half around it, {e['turns']} turns")
    if "undeadDamage" in e: parts.append(f"{e['undeadDamage']} damage to undead")
    if e.get("undeadDamageInstead"): parts.append("hurts undead instead")
    if "upgrade" in e: parts.append(f"+{e['upgrade']} to a weapon, armor or shield (cap +{config['combat']['upgradeCap']})")
    if "identify" in e: parts.append(f"identify {e['identify']} item")
    return "; ".join(parts)


names = {}
tabs = {}
tabs["Read me"] = [
    ["Dungeons of Drakmeir — Items"],
    [f"Generated from the game data on {datetime.date.today()} (game v{config['version']})."],
    [""],
    ["This sheet mirrors app/data (weapons, armor, light-sources, consumables, magic, progression and the dungeon's loot table). The game reads the JSON, not this sheet."],
    ["To change an item: edit it here (or add a comment), then ask Claude to sync it into the game."],
    ["Loot tab: drop shares are formulas, so changing a weight shows the new odds right away."],
    ["Every hit lands (no chance to hit). Armor subtracts from each hit, minimum 1 damage."],
    [f"Found weapons, armor, shields and bows are secretly enchanted {round(config['identification']['enchant']['chance'] * 100)}% of the time (+1 or +2): shown blue, bonus hidden until identified or equipped. Wands, staffs and enchanted gear glow blue on the floor."],
]

rows = [["ID", "Name", "Family", "Hands", "Damage", "Average", "Family trait", "Off-hand OK", "Notes"]]
for w in weapons["melee"]:
    names[w["id"]] = w["name"]
    notes = f"knockback {w['knockbackDistance']}" if "knockbackDistance" in w else ""
    rows.append([w["id"], w["name"], w["family"], w["hands"], rng(w["damage"]), avg(w["damage"]), trait_text(w["family"]),
                 "yes" if w["id"] in weapons["offHandAllowed"] else "no", notes])
tabs["Melee"] = rows

rows = [["ID", "Name", "Hands", "Damage", "Range", "Ammo", "Reload turns", "Special"]]
for w in weapons["ranged"]:
    names[w["id"]] = w["name"]
    special = []
    if w.get("piercing"): special.append("piercing")
    if w.get("bounces"): special.append("stones bounce")
    if "pointBlankDamage" in w: special.append(f"point-blank damage {w['pointBlankDamage']}")
    rows.append([w["id"], w["name"], w["hands"], rng(w["damage"]), w["range"], "unlimited stones" if w["ammo"] == "unlimited" else w["ammo"],
                 w.get("reloadTurns", 0), ", ".join(special)])
rows += [[""], [f"Quiver holds {config['quiver']['capacity']} of each ammo; the stairs refill it once per floor." if config["stairs"].get("refillQuiver") else ""]]
tabs["Ranged"] = rows

rows = [["Slot", "ID", "Name", "Armor", "Noise", "Special"]]
for slot in ["helmet", "body", "boots"]:
    for a in armor[slot]:
        names[a["id"]] = a["name"]
        rows.append([slot, a["id"], a["name"], a["armor"], a["noise"], ""])
s = armor["shield"]
names[s["id"]] = s["name"]
rows.append(["hand", s["id"], s["name"], s["armor"], s["noise"], "blocks knockback" if s.get("blocksKnockback") else ""])
tabs["Armor"] = rows

rows = [["ID", "Name", "Glow", "Shape", "Sets things alight", "When dropped"]]
for l in lights:
    if l.get("slot") != "hand":
        continue
    names[l["id"]] = l["name"]
    shape = f"cone {l['coneDegrees']}°" if l["shape"] == "cone" else "all around"
    dropped = f"stays lit ({l['droppedBurnTurns']} turns)" if l.get("droppedBurnTurns") else ("stays lit" if l.get("staysLitWhenDropped") else "goes out")
    rows.append([l["id"], l["name"], l["glow"], shape, "yes" if l.get("element") == "fire" else "no", dropped])
rows += [[""], ["Light is also how monsters see you: more Glow shows more, and lets more things spot you."]]
tabs["Lights"] = rows

rows = [["ID", "Name", "Kind", "Drink / read", "Thrown", "Notes"]]
for c in consumables:
    names[c["id"]] = c["name"]
    kind = "scroll" if "read" in c else "potion"
    notes = []
    if c.get("alwaysIdentified"): notes.append("always identified")
    if c.get("drinkHarmful"): notes.append("harmful to drink (Alchemist shortens it)")
    rows.append([c["id"], c["name"], kind, effect_text(c.get("drink") or c.get("read")), effect_text(c.get("throw")), "; ".join(notes)])
alc = progression["perks"]["list"]["alchemist"]
rows += [[""], [f"Alchemist perk: {alc['description']} (+{int(alc['potionBonus'] * 100)}% per rank)"]]
tabs["Potions & Scrolls"] = rows

rows = [["ID", "Name", "Kind", "Element", "Damage", "Charges", "Recharge", "Special"]]
for m in magic["items"]:
    names[m["id"]] = m["name"]
    rows.append([m["id"], m["name"], m["kind"], m["element"], m["damage"], m["charges"],
                 f"1 every {m['rechargeTurns']} turns" if m.get("rechargeTurns") else "none",
                 f"holds {m['holdTurns']} turns" if m.get("holdTurns") else ""])
rows += [[""], [f"Range {magic['range']}. Unknown wands and staffs look like a wood or material until identified (shuffled per seed)."]]
tabs["Wands & Staffs"] = rows

# Loot: weights and floors are inputs; the shares are formulas.
loot = dungeon["loot"]
n = len(loot)
first, last = 6, 5 + n
cf, ch = config["floors"]["itemsPerFloor"], dungeon["chests"]
rows = [
    [f"Loot table: {dungeon['name']}", "", "", "", "Items per floor (input)", 6.5],
    ["Edit Weight or Min floor; the shares and expected counts update.", "", "", "", "", ""],
    [f"Floor items {cf[0]}–{cf[1]} plus chests ({ch['perFloor'][0]}–{ch['perFloor'][1]} per floor, {ch['contents'][0]}–{ch['contents'][1]} things each, rolled as one floor deeper). Measured: about 5 items on floor 1, 6.5–7 on floors 2+.", "", "", "", "", ""],
    [""],
    ["ID", "Name", "Weight", "Min floor", "Share F1", "Share F2", "Share F3", "Expected per floor (F2)"],
]
for i, e in enumerate(loot):
    r = first + i
    share = lambda f, col: f'=IF($D{r}<={f},$C{r}/SUMIF($D${first}:$D${last},"<={f}",$C${first}:$C${last}),0)'
    rows.append([e["id"], names.get(e["id"], e["id"]), e["weight"], e.get("minFloor", 1), share(1, "E"), share(2, "F"), share(3, "G"), f"=F{r}*$F$1"])
tabs["Loot"] = rows

p = progression
rows = [["Level", "Total XP to reach", "Max HP (no Tough)"]]
for lvl in range(1, 11):
    total = sum(p["levels"]["firstStep"] + p["levels"]["stepIncrease"] * (l - 1) for l in range(1, lvl))
    rows.append([lvl, total, config["player"]["health"] + p["levels"]["hpPerLevel"] * (lvl - 1)])
rows += [[""], ["Perk", "Max rank", "Tags", "What it does"]]
for pid, perk in p["perks"]["list"].items():
    rows.append([perk["name"], perk["maxRank"], ", ".join(perk["tags"]), perk["description"]])
rows += [[""], ["XP source", "XP"]]
rows += [[k, v] for k, v in p["xp"]["events"].items()]
rows += [[f"kill: {k}", v] for k, v in p["xp"]["monsters"].items()]
rows += [[f"champion ×{p['xp']['tierMult']['champion']}, unique ×{p['xp']['tierMult']['unique']}"]]
tabs["Levels & Perks"] = rows

tabs["Planned"] = [
    ["Item", "Kind", "Idea (docs/concept.md, not built yet)"],
    ["Ring of Dark Vision", "ring", "Permanent Dark Vision 3; curse idea: −2 Glow"],
    ["Ring of Light", "ring", "+1 Glow"],
    ["Ring of Shadows", "ring", "−2 Noise"],
    ["Ring of Fire / Frost / Storm Ward", "ring", "Resist that element"],
    ["Ring of Regeneration", "ring", "Slow healing"],
    ["Ring of Protection", "ring", "+1 Armor"],
    ["Amulet of Life", "amulet", "+10 max HP"],
    ["Amulet of Warding", "amulet", "+2 Armor"],
    ["Amulet of Water Walking", "amulet", "Walk on water of any depth; never electrified by water"],
    ["Amulet of Embers", "amulet", "Immune to burning"],
    ["Amulet of Fortune", "amulet", "+25% gold"],
    ["Amulet of Vigilance", "amulet", "Reveals traps within 3"],
    ["Amulet of Starlight", "amulet", "Dark Vision 3 + Glow 1"],
    ["Potion of Invisibility", "potion", "Moved here from amulets (Eric): it wears off"],
    ["Curses", "any", "Drawbacks attached to rings and amulets, e.g. Ring of Light that also adds +2 Noise"],
]

os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
json.dump(tabs, open(os.path.join(ROOT, "dist", "drakmeir-items.json"), "w"), ensure_ascii=False, indent=1)
wb = Workbook()
wb.remove(wb.active)
for name, rows in tabs.items():
    ws = wb.create_sheet(name)
    for r in rows:
        ws.append(r)
    header_row = 5 if name == "Loot" else 1
    for c in ws[header_row]:
        c.font, c.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="3A3542")
    for col in ws.columns:
        ws.column_dimensions[col[0].column_letter].width = 22
    for row in ws.iter_rows():
        for c in row:
            c.alignment = Alignment(wrap_text=True, vertical="top")
wb.save(os.path.join(ROOT, "dist", "drakmeir-items.xlsx"))
print("Wrote dist/drakmeir-items.json and dist/drakmeir-items.xlsx:", ", ".join(f"{k} ({len(v)})" for k, v in tabs.items()))
