# Dungeons of Drakmeir — Balance v0.1 (starting values)

*2026-12-11. Claude picked these as a starting point at Eric's request. Everything here is meant to be tuned in playtests. In code, all of it lives in `/data/*.json`; nothing is hardcoded.*

---

## 1. Core formulas

| Formula | Rule |
|---|---|
| Damage dealt | Weapon roll (min–max) + weapon +N |
| Damage taken | Incoming damage − Armor, **minimum 1** |
| Hit chance | Always hits (no misses) |
| Light radius (tiles) | = total Glow, max 8 |
| Detection radius (tiles) | = (brighter of: your Glow, or the strongest other light on your tile) × 2 + armor Noise, min 2 |
| Seeing distant light | You see any lit tile in line of sight up to 12 tiles away |
| With Glow 0 | You see adjacent tiles only, plus remembered map |

**Why detection is double light:** with a torch you see 4 tiles, but monsters notice you from 8. Carrying light means being seen first, and that's the trade-off the whole light system rests on.

**Viewport check:** the phone view is about 11 × 13 tiles, so roughly 5–6 tiles from the player to the edge. A torch (radius 4) lights most of the screen, and radius 8 lights all of it.

---

## 2. Player

| Value | Start |
|---|---|
| Health | 30 |
| Max Health potion | +5 max Health (rare) |
| Starting kit | Short Sword, Cloth Padding, Torch, 1 Healing potion |
| Natural regeneration | **None during a floor.** On taking the stairs down, recover 50% of missing Health (locked) |

**Why heal on the stairs:** with no hunger, regenerating over time would let players rest to full after every fight, so damage would never carry over. Healing only on the stairs keeps each floor tense, and recovery happens at a clear moment. It isn't a clock.

---

## 3. Weapons

### No critical hits (locked 2026-12-11)
Weapon traits are **always on**. Special effects trigger from **situations the player sets up** (target unaware, target next to water, a pack bunched together), never from dice.

### Weapon families
| Family | Always-on trait | Status |
|---|---|---|
| Sword | **Bleed:** 2 damage/turn for 3 turns. Living targets only (not undead, plants, constructs, slimes) | Locked |
| Spear | **Reach 2:** attacks 2 tiles away | Locked |
| Blunt (mace, hammer) | **Knockback (tactical):** see below. Bonus: double damage to bone | Locked |
| Axe | **Cleave:** hits the target plus the tiles on either side of it. Bonus: double damage to wood and plants (doors, barricades, Treants) | Locked |
| Dagger | **Sneak attack ×3:** a sneak hit with a dagger is tripled (§20) | Locked (reworked 2026-12-16) |

### Knockback rules (locked 2026-12-11)
A blunt hit pushes the target **only when the push accomplishes something**:

| Tile behind the target | Result |
|---|---|
| Harmful: pit, chasm, fire, lava, deep water, trap, spikes | **Pushed in** (Warhammer: up to 2 tiles) |
| Wall, boulder, or another creature | **Slam:** bonus damage, no movement (bonus **TBD**) |
| Open, harmless floor | Plain hit, no push |

- No loop is possible: a monster is never pushed onto safe ground, so it never wastes turns walking back.
- **Preview:** when you target a pushable enemy with a blunt weapon, the result (push arrow into the hazard, or a SLAM icon) is shown before you commit. Players look for the best angle.
- **Immune to knockback** (no push, no slam): plants (rooted), giants, elementals, ghosts (incorporeal), slimes, Large and boss creatures, and **anything carrying a shield**, the player included.

**Watch in playtests:** with this many immunities, blunt could end up the weakest family. Its compensation is the best one-handed base damage (Mace 4–6) and the bone bonus.

Monsters follow the same rules: a goblin with a sword makes you bleed.

### Melee weapons
| Weapon | Family | Hands | Damage |
|---|---|---|---|
| Dagger | Dagger | 1 | 1–3 (Eric 2026-12-16; was 2–4: two sneak hits at x3 killed a bear) |
| Short Sword | Sword | 1 | 3–5 |
| Longsword | Sword | 1 | 4–6 |
| Hand Axe | Axe | 1 | 3–6 |
| Battle Axe | Axe | 2 | 6–10 |
| Spear | Spear | 1 | 2–4 |
| Pike | Spear | 2 | 5–8 |
| Mace | Blunt | 1 | 4–6 |
| Warhammer | Blunt | 2 | 7–9 |
| Greatsword | Sword | 2 | 6–10 |

### Ranged weapons
| Weapon | Hands | Damage | Range | Rate | Ammo | Special |
|---|---|---|---|---|---|---|
| Sling | **1** (torch OK) | 2–3 (1 at point-blank) | 5 | Every turn | **Unlimited** | Weak, but the only ranged weapon that works with a torch |
| Bow | 2 | 3–5 | 7 | Every turn | Arrows | — |
| Crossbow | 2 | 6–9 | 8 | Fire, then 1 turn to reload | Bolts | **Piercing:** hits every target in a straight line |

Bows and crossbows are two-handed, so **no torch**: ranged characters rely on magic light or lit areas.

### Ammo (proposal)
- Quiver holds **12** arrows or bolts.
- **Recoverable:** fired ammo lands on the target's tile and is picked up automatically when you walk over it. No random breakage. Ammo is lost only to the world: **burned by fire or lava, or sunk in deep water** (follows the interaction table).
- **The quiver refills to full on the stairs.** It's the same recovery moment as healing, so ammo is a per-floor budget, not something to grind for.
- Later: special ammo (fire arrows, frost bolts) carries an element and goes through the interaction table, e.g. igniting oil from range.

**+N:** each upgrade adds +1 damage. Cap +3.

## 4. Armor and off-hand

| Item | Armor | Noise (locked) |
|---|---|---|
| Cloth Padding | 1 | 0 |
| Leather | 2 | 0 |
| Chain | 3 | +1 |
| Breastplate | 4 | +1 |
| Half Plate | 5 | +2 |
| Full Plate | 6 | +3 |
| Shield (off-hand) | +1 | 0 |

- Armor is **found, not chosen**. Small dungeons rarely drop anything above Chain or Breastplate.
- **Noise adds to detection radius** (detection = Glow × 2 + Noise). Heavy armor protects you but gets you noticed, so there's a reason not to always wear the heaviest thing.

**+N:** each upgrade adds +1 Armor. Cap +3.

## 5. Light sources

| Source | Glow | Shape | Slot |
|---|---|---|---|
| Small Torch | 2 | Radial | Off-hand (sets things alight; goblins) |
| Large Torch | 3 | Radial | Off-hand (sets things alight; **starting light**) |
| Lantern | 4 | Radial | Off-hand (can't light fires) |
| Bullseye Lantern | 5 | Cone (90°) | Off-hand (can't light fires) |
| Magic item | +1 each | Radial | Any |
| Glow potion (drink) | Set to 8 | Radial | — (20 turns) |
| Glow potion (thrown) | 5 | Radial pool | — (30 turns) |
| Glowing Fungus | 1, +1 per fungus square beside it (not diagonal) | Radial | Terrain (Eric 2026-12-16; a 1–3 square patch glows 1–3) |
| Goblin Torchbearer | 4 | Radial | Carried; dropped on death and keeps burning |

### Light in The Black Warren (Phase 2 starting values)
| Value | Start |
|---|---|
| Glowing Fungus patches per floor | 2–4 (1–3 tiles each) |
| Torchbearer share of goblins | 1 in 3 |
| Dropped torch burns for | 50 turns |
| Light falloff exponent | 1.8 (torches 2.6: brighter close by, sharper edge) |

**Light looks (2026-12-16, Eric's direction, Claude's numbers; looks only, detection still uses the radius):** torches #ffb040 orange-yellow, intensity 1.5, falloff 2.6, tint ×1.8. Fungus #48dcd4 (the plants' cyan-teal), intensity 0.6, tint ×1.5. Entrance daylight #fff6e0 (white, a hint of sun). Remembered squares darker: sprites.json memoryDarkness 0.78 → 0.85.

### Fire, water and elements (Phase 3 starting values)
| Material | Catches after (turns next to fire) | Then chance per turn | Burns for | Light |
|---|---|---|---|---|
| Oil | 1 | 100% (spreads evenly) | 6 turns | Glow 4 |
| Webs | 1 | 100% | 3 turns | Glow 2 |
| Plants / grass (incl. Glowing Fungus) | 2 | 60% | 3 turns | Glow 3 |
| Wood (barricades) | 3 | 50% | 10 turns | Glow 3 |

- A burning tile's light shrinks as it burns out, then it glows as embers (light on that tile only) for 1 more turn before going dark.
- Fire damage: 3 per turn to anything standing in it. Lightning in water: 6 to everything in the connected water.
- Steam blocks sight for 3 turns. Webs hold you for 1 turn.
- Features per floor: water pools 1–2 (radius 2–4), oil slicks 1–2 (4–8 tiles), web patches 0–2, barricades 0–2 (up to 3 tiles, never blocking the stairs).

### Water depths (planned; effects TBD)
Wet floor → A foot of water → Knee-high → Waist-high → Chest-high → Deep water.
Phase 3: everything except Deep is walkable and makes you wet (conducts lightning). Deep water blocks movement unless frozen. Planned later: depth slows movement, chest-high puts out a held torch, deep water means swimming (Flood Room).

### Phase 4a starting values
| Value | Start |
|---|---|
| Backpack | 12 items; auto-pickup on (dropped items aren't re-picked automatically; tap yourself to pick up) |
| Unarmed damage | 1–2 |
| Leather Cap / Iron Helm | Armor 1, Noise 0 / Armor 2, Noise 1 |
| Leather Boots / Iron Greaves | Armor 1, Noise 0 / Armor 2, Noise 1 |
| Slam bonus | +3 damage |
| Drowning (creatures in deep water) | 4 per turn |
| Goblin barricade | 20 HP (axes ×2) |
| Gold | 3–6 piles per floor, 5–15 each, +50% per floor deeper |
| Loot table | Weighted per dungeon; heavy weapons and Chain from floor 2, Breastplate from floor 3 |

### Phase 4b starting values
| Item | Values |
|---|---|
| Potion of Flame | Drink: you burn 3/turn for 3 turns (water puts you out). Throw: full flame on the target tile + half flame on the 8 around it, for 2 turns (fire damage and light scale with intensity: full 3/turn, half 2/turn); flammable tiles catch normally |
| Scroll of Identify | Identifies one unknown wand, staff, ring or amulet, or reveals a hidden enchantment (potions are all known from the start since v0.19.61) |
| Potion of Dark Vision | Drink: see unlit tiles within 5 (grey) for 30 turns. Throw: creatures in 3×3 gain Dark Vision for 30 turns |
| Torch set down | An equipped torch can be put down and keeps burning (no burnout); dropping it on a flammable tile ignites it |
| Glow potion thrown | Glowing mist, Glow 5 for 30 turns (dims as it fades) |
| Wands (Fire / Frost / Lightning) | 3 charges, range 7. Fire 3 + ignites; Frost 2 + freezes water + holds target 2 turns; Lightning 3 + electrifies connected water (including yours). One hand. (Eric 2026-12-26: half the old 6/3/6, rounded up.) Can repeat in a run |
| Staffs (same three) | 3 charges, Fire 6 / Frost 3 / Lightning 6. Both hands. From floor 2. One of each a run |
| Wands and staffs in hand (Eric 2026-12-26) | Zap from the pack or the hand, but only recharge while held: +1 charge every 60 turns (Mana Charge 48, then 36), and +1 glow each while held. Held, no melee damage (fists) and no armor. A wand put away keeps its progress to the next charge |
| One of each a run (Eric 2026-12-26) | Rings, amulets and staffs: once one has been placed anywhere (floor, chest, crate, a monster's drop), it's out of every loot table for the rest of the run (loot.js). Wands, potions, scrolls and gear can repeat |
| Magic damage | Ignores armor |
| Throw range | 6 |
| Quiver | 12 per ammo type. Fills when you first pick up a bow/crossbow; refills on the stairs. Arrows land where they hit; lost to fire or deep water |
| Crossbow | Piercing; the turn after each shot is spent reloading (HUD shows `*`) |
| Unknown potion looks | Murky, Bubbling, Amber, Violet, Silvery, Crimson (shuffled per seed) |
| Loot weights | Potions/scrolls common; wands rare; staffs and crossbows from floor 2 |

### Phase 5a starting values
| Value | Start |
|---|---|
| Black Warren roster weights | Goblin 4 · Torchbearer 1 · Slinger 2 (floor 2+) · Rat pack 3 (3–5 rats) · Bat 3 · Spider 2 · Bear 1 (floor 2+) |
| Bat | 50% erratic moves; flees tiles at ≥60% brightness |
| Spider | Web shot range 4, holds 2 turns, 5-turn cooldown; 2–3 webs around where it spawns |
| Bear | Sleeps; wakes when your light reaches it or you're within 2 + your armor Noise tiles |
| Glass Ooze | Only visible on tiles at ≥50% brightness |
| Mimic | Disguised as a random loot item; bites (hold 1 turn) |
| Gloomcrawler | Bite paralyzes 2 turns, then 4-turn cooldown |
| Wandering monstrosity | 25% per floor, at most one per run |
| Troll lair | 9×7 room on the last floor (no stairs), 4 braziers (Glow 3), 2 oil patches |
| Fire vs. regeneration | Any fire damage stops Troll regeneration for 5 turns |
| Webbed / bitten / paralyzed | Every action is spent struggling free (1 turn per turn held) |

## 6. Consumables

| Item | Drink | Throw |
|---|---|---|
| Healing | Heal 15 (always identified) | Heals target 15; **15 damage to undead** |
| Regeneration | +2 HP/turn for 10 turns | Same on the target; damage to undead |
| Glow | See §5 | See §5 |
| Upgrade scroll | +1 to one weapon or armor | — |

---

## 7. Monsters — The Black Warren

Damage below is before the player's Armor is subtracted.

| Monster | HP | Damage | Armor | Light | Behavior |
|---|---|---|---|---|---|
| Giant Rat | 4 | 1–3 | 0 | averse | Packs of 3–5 |
| Bat | 3 | 1–2 | 0 | averse | Erratic flight; flees bright light |
| Goblin | 8 | 2–4 | 0 | neutral | Basic melee (2 hits with the starting sword) |
| Goblin Torchbearer | 8 | 2–4 | 0 | carries-light | Torch drops and keeps burning (can ignite oil) |
| Goblin Slinger | 6 | 2–3 | 0 | neutral | Ranged, range 5 |
| Giant Spider | 10 | 3–5 | 1 | averse | Web shot: held 2 turns. Webs are flammable terrain |
| Bear | 20 | 6–9 | 1 | neutral | Starts asleep; wakes on noise or light. **Beats a starting player in a straight fight** (intended: avoid it, or use terrain) |

### Wandering monstrosity
**At most one per run**, chosen at random from this pool. Chance per floor: **25%** until one appears.

| Monster | HP | Damage | Armor | Special |
|---|---|---|---|---|
| Glass Ooze | 18 | 3–5 | 0 | Invisible in darkness; drops items it swallowed. Perfect for a darkness dungeon |
| Mimic | 16 | 4–7 | 2 | Disguised as a chest; a bite holds you for 1 turn |
| Gloomcrawler *(proposal: original name replacing the Carrion Crawler)* | 14 | 2–4 | 1 | Paralyzes for 2 turns |

### Boss — Troll (2×2, stays in its room)
| HP | Damage | Armor | Special |
|---|---|---|---|
| 36 | 5–9 | 1 | Regenerates 3 HP/turn. **Fire stops regeneration for 5 turns.** |

**Fight math** (player with Mace +1 and Chain armor, about 35 Health):
- **With fire:** 6 − 1 armor = 5 damage per turn, so about **7 turns**. The Troll deals about 7 − 3 = 4 per turn, about 28 total. That's tight, but survivable with a potion.
- **Without fire:** regeneration cuts the player's net damage to about 2 per turn, so about 18 turns and roughly 72 damage taken. **The player loses.** The fight is designed to teach fire.
- The boss room should contain fire sources: braziers, oil, torches.

**Bear math:** starting player (sword 4 − 1 = 3 per turn) needs about 7 turns and takes about 45 damage, which is more than 30 Health, so they lose. A mid-run player (Mace +1, Chain) needs 4 turns and takes about 18.

*Bear and Troll damage were raised by 1 when the armor tiers changed (Chain went from 2 to 3), to keep the fights where they were designed to be.* The bear goes from "avoid it" to "beatable" over the run.

---

## 8. Floors

| Value | Start |
|---|---|
| Floor size | 40 × 30 tiles |
| Monsters per floor | 6–10 (rises with depth) |
| Items per floor | 3–5 |
| Traps per floor | 2–4 |
| Set pieces (Flood Room / Gas Chamber) | 0–1 per floor; never on floor 1 |

## 9. Traps (Phase 5b-1, Claude's starting values)
All values live in `app/data/traps.json`.

| Trap | Origin | Effect | Notes |
|---|---|---|---|
| Snare | Made | Held 3 turns | One use; burns away |
| Spiked pit | Made | 3–5 damage, held 2 turns | Stays after it's sprung |
| Tripwire | Made | Alerts everything within 10 to come to the trap | One use; burns away |
| Swinging log | Made | 2–4 damage, pushed 2 tiles (slam +3 if blocked) | Stays; swings one fixed direction |
| Loose ceiling | Natural | 4–6 damage | One use; leaves rubble (walkable) |
| Sinkhole | Natural | Drop to the next floor, 2–4 damage | Never on the floor above the boss |

| Rule | Value |
|---|---|
| Traps per floor | 2–4 (floor 1: 1–2) |
| Not within this distance of the start | 5 |
| Minimum spacing | 3 |
| Made traps in a narrow passage | 70% when one exists |
| Spotting (Eric 2026-12-17) | Only in light: each turn, every unknown trap you can see on a lit square is found with chance brightness × 30% (full light 30%, half light 15%); same odds for every trap. Low on purpose: a Detect Traps ability may come later |
| Search (Wait) | Doubles that turn's chance on the 8 squares next to you only (a faint ring shows it); still needs light. Later: Advanced Detection (farther, better odds, secret doors) |
| Disarm | 3 turns; each turn alerts monsters within 3 |
| Monsters that know the traps | Beastkin (goblins) |

## 10. Gas (Phase 5b-2, Claude's starting values)
All values live in `app/data/elements.json` ("gas") and the dungeon's `gasChamber` / `features.gasVents`.

| Rule | Value |
|---|---|
| Density per tile | 0–10 |
| Thin | 1–2 (no effect) |
| Thick (any open flame ignites it) | 3–6 |
| Toxic | 7+ (2 damage per turn to everyone in it) |
| Spreading | Flows one unit at a time to thinner neighbours (walls and barricades block it) |
| Thinning out | 15% chance per tile per turn to lose 1 (not inside a sealed chamber) |
| What ignites it | Burning tiles (also set off thick gas next to them), a carried or dropped torch, a goblin's torch, braziers. Lanterns never do |
| Explosion | The whole connected cloud goes up: 6–9 damage on thick tiles, 2–4 on thin; halved in water; a 1-turn flash of fire; barricades next to the blast break |
| Gas vent | 6 gas every 4 turns; 0–1 per floor from floor 2, at least 6 tiles from the start |

**Gas Chamber**

| Rule | Value |
|---|---|
| Chance per floor | 50%, floors 2 to the one before the boss |
| Room | 5 × 4 inside, one entrance, at least 8 tiles from the start |
| Filling | +1 density every 2 turns once sealed: thick on turn 6, toxic on turn 14 |
| Barricade | 20 HP (starting sword breaks it in about 5–6 hits) |
| Treasure | 30–60 gold + 1 item |
| Drain grate | Hidden; revealed like a goblin trap; opening it clears the gas and stops the filling |

**Fight math:** with a torch in hand, the chamber explodes on about turn 6: ~6–9 blast + 3 fire, and the way out is open. Without a torch you have ~13 turns before it turns toxic, plenty to break the barricade or find the grate.

## 11. Chests (Phase 5b-3, Claude's starting values)
Values live in the dungeon's `chests` block and `app/data/traps.json` (origin "chest").

| Rule | Value |
|---|---|
| Chests per floor | 1–2 (floor 1: 0–1), at least 4 tiles from the start, 70% in a nook |
| Contents | 1–3 things; each is gold (35%, 20–40) or an item rolled as if one floor deeper |
| Trapped | 50% |
| Revealed by | Same as floor traps: spotted in light (brightness × 30% a turn, doubled by Search) |
| Disarm | 3 moves, noisy (same as floor traps) |

| Chest trap | Weight | Effect |
|---|---|---|
| Needle | 3 | 3–5 damage to whoever opens it |
| Gas puff | 2 | Toxic gas (density 7) in the 3×3 around the chest. With a torch in hand it explodes at once (~6–9 + fire) |
| Flame burst | 2 | Fire on the chest (1.0) and around it (0.5) for 2 turns; scrolls inside burn |
| Alarm | 2 | Alerts everything within 10 to come to the chest |


## 12. Levels, XP and perks (v0.12.0)

Eric (2026-12-13): the game had got very hard, and the player never got stronger. Rather than weakening monsters, the player now levels up. Data: `app/data/progression.json`; code: `app/js/game/progression.js`, UI `app/js/ui/level-ui.js`.

**XP** comes from kills you cause (weapon, spell, trap or fire you set off; kills by monsters give nothing) and from first-time things, so sneaking still earns progress:
| Source | XP |
|---|---|
| Rat, Bat / Giant Rat / Goblins / Spider, Wolf / Gloomcrawler / Wolf Rider / Spider Rider, Rat King, Ooze, Mimic / Bear / Troll | 1 / 2 / 4 / 5 / 8 / 9 / 10 / 15 / 20 |
| Champion / unique | ×2 / ×4 |
| New floor (first visit) / chest / disarmed trap / escaping the gas chamber / clearing a home | 10 / 3 / 3 / 10 / 8 |

**Levels:** level 2 at 20 XP, then each step costs 10 more (50, 90, 140, 200, 270, 350…). Each level: +4 max HP and a full heal, then pick one of three perks. Estimated pacing (from 60 seeds per floor): a short run ends around level 4, a standard run level 5–6.

**Perks** (each up to rank 3; tags are for classes later): Tough +6 max HP · Strong +1 damage · Hardy +1 armor · Bloodthirsty heal 2 per kill · Alchemist potions 30% better on you (healing heals more, good effects last longer, harmful ones like drinking Flame end sooner; thrown potions 30% harder) · Keen Eyes see 1 tile further into the dark in grey (not more light: light is what lets monsters spot you) · Light-Footed −1 noise · Pack Mule +2 pack slots · Fire-Hardened −25% fire damage.

**Daily runs and classes (Eric's concern: one class topping every daily list).** The perk offer is seeded from the run seed and level, so on a daily everyone sees the same three choices. Plan for classes: the daily keeps one shared character (or a "class of the day"); Free Play lets you pick a class. Then class balance never decides a leaderboard.

**UI:** "Lv" in the top bar with a thin XP bar under it; "+XP" drops down from the bar (Eric: draw the eye up there), off with the popups setting; the level-up card has three big buttons and the game waits until you pick.

**Also in v0.12.0:** healing potions weight 8 → 16 (about 0.7–0.8 per floor); the lair warns "Only fire seems to stop that" about the boss regenerating; save codes are now version 2 (they carry XP and perks; old codes no longer load). Rings and amulets are still not built (concept.md §11 lists them).

**Items sheet:** "Drakmeir — Items" in Eric's Drive folder "Dungeon Game", built by `tools/export_items.py`. Loot shares there are formulas over the weights.

## 13. Fixes and feel pass (v0.12.1–0.12.4, Eric's playtest 2026-12-13)

- **Mimic bite:** a bite pins you (can't move away) but you can fight back, drink, throw and zap. Webs, traps and paralysis still stop everything. Before, the mimic re-bit every turn and you could never act.
- **Sealed caves fixed:** the cave generator could join areas through the outer edge, which then became wall; ~3% of floors started you in a small sealed pocket (one was 6 tiles). Now only the largest connected area is kept.
- **Rats: safety in numbers (Eric).** With 3+ rats (rat, giant rat, rat king) within 3 tiles, a rat hunts you; with fewer it flees, even from its nest. (`monsters.json` rat `courage`.)
- **Pack:** 6 slots (was 12); Pack Mule +2 per rank.
- **Traps:** snap sound and a red \*TRAP\* popup over whoever set it off.
- **Level-up:** gold card and a rising chime; death is red with a low tone.
- **Seed** in the ☰ menu with a Copy button.
- **PC hotkeys** (shown on the buttons with a mouse; never on phones): S Search, T Torch, I Pack, R Throw rock, > Descend. Movement keys are Q W E / A D / Z X C (X is down), arrows too.
- **Pack Sort** button (by type: weapons, ranged, shield, armor, lights, potions, scrolls, wands; then name). No turn.
- **Testing for mimics:** a rock thrown at an item makes a mimic flinch and show itself ("The Longsword flinches! It's a Mimic!"). Costs a turn and makes noise like any rock.
- **Magic items are blue and glow (Eric):** wands, staffs and enchanted gear are blue in the pack, quick menu and on the floor, and glow faintly on the ground (`magic-glow`, glow 1) — which also lights anything standing next to them. Plain armor is now grey-brown so blue only means magic.
- **Secretly enchanted gear:** found weapons, armor, shields and bows are enchanted 17% of the time (+1 ×3 : +2 ×1; measured 16% over 150 floors). The bonus is hidden ("Mace", in blue) until you read Identify on it or equip it ("It's Mace +1!"). Settings: `config.identification.enchant`.

## 14. Boss fight (v0.12.5, Eric 2026-12-13)

- **The problem:** the room-bound Troll boss never left its lair, so you could stand outside and hit it (reach, throws, shots) with no risk.
- **Boss leash is now per dungeon** (`dungeon.boss.leash`): `chase` (the boss leaves its lair and hunts you; caves, so the Black Warren), `lockIn` (when you step fully inside, the lair's openings fill with fallen rocks `▒` until the boss dies; for tombs and vaults), or `room` (old behaviour; avoid).
- **Troll healing:** a set +3 a turn (Eric), for the boss and regular trolls. Claude's change: **no healing on a turn right after you hurt it**. Fight it and it can't out-heal you; back off and it knits back up. Fire still stops healing for 5 turns. The lair hint now says: "Its wounds knit shut whenever it gets a moment. Keep at it, or burn it."
- **Can you win in melee (no fire)?** Simulated (20,000 fights): level 1 starting kit: 0%. Level 4 (42 HP, 4–6 damage, 2 armor, 2 healing potions), the typical end of a short run: wins. So the boss is a check on how the run went, and fire is a shortcut, not a requirement.
- **Copy report** button on the death and victory screens and in the ☰ menu: version, dungeon, mode, length, seed, result, turn, stats, perks, equipment, pack, monsters within 8 tiles, and the last 40 log lines. Paste it to Claude when something looks wrong.

**v0.12.6 (Eric's playtest):**
- The Troll boss showed +6/+7 after its hits: it had rolled the Life Drain trait (heals half the damage it deals) on top of regenerating. Life Drain can no longer roll on anything that already regenerates (`promotions.json` excludesIf). Tested over 300 bosses: Keen-Sensed, Brutal, Armored, Packmaster, Sneaky only.
- Trolls move at your speed (one tile a turn). To stop you shooting them from somewhere they can't reach (across deep water, behind webs), trolls **hurl a rock**: range 2–6, 3–6 damage, every 4 turns (`monsters.json` troll `hurl`).
  - **v0.18.0 (Eric):** the boulder throw moved to the **Ogre** (`monsters.json` ogre `hurl`); Trolls no longer throw. The 'chase' leash now gets bosses out of their lairs. Known gap: a Troll can again be shot from across deep water it can't cross.

**v0.12.7: Mimic (Eric: died to one on floor 1 after 3 healing potions).** Checked: 16 HP, 4–7, armor 2 vs a level 1 kit (3–5 sword → 1–3 through its armor) costs ~38 HP on average: a fresh character dies 9 times in 10. By level 3 it's ~26 HP and survivable. Changes: a jump-scare shriek when it springs (`sounds.json` ambush); once sprung it hunts you but moves every other turn (`moveEvery: 2`), so you can outrun it; only its first bite clamps you (`biteHoldFirstOnly`), so you can tear free and run. Stats unchanged for now (open question to Eric: 14 HP / 3–6 / armor 1 would cost ~18 HP; or keep it off floor 1).

**v0.12.8:** Mimics are always disguised as chests (Eric: one thing to be wary of, not every item); inspect shows "Chest", a rock still makes it flinch. Floor 1's start is the entrance (`<`): daylight falls in a 80° cone (glow 7, `entrance-light`) pointing away from the nearest rock, and pools, oil and webs stay 2+ tiles from the start.

## 15. Dungeon kinds, mines, rivers and flooding (v0.14.0, Eric 2026-12-13)

**Kinds and names.** Every dungeon file has a `kind`: `cavern` or `mine`. Names are generated per seed from the kind's list in `lore.json` (`kinds.<kind>.names`), so a fixed `name` is now optional. Caverns get names like "The Sunless Grotto", "The Deeps of Hollowholt" and "Ashdale Hollow". Mines get "Hildana's Diggings", "The Old Lead Delve" and "Shaft Seven". History, rumours and the places in them come from the kind: caverns have a cave mouth, mines have spoil heaps, a pithead and a mine office. Cavern histories are neutral placeholders until Eric settles what these places are. The Black Warren file (id unchanged, for save codes) is now a cavern with no fixed name.

**Mine layout** (`generator.type: "mine"`, Eric's spec; numbers are Claude's starting values):
| Setting | Value |
|---|---|
| Main shaft | 5 wide (Eric, v0.14.1: 5–7 took too much room), 70–95% of the map's long side, vertical or horizontal; you enter at its head |
| Rock pillars | down the middle of the shaft, every 6 tiles (`pillar` terrain, blocks movement and sight) |
| Side cuts | from both shaft walls every 4–7 tiles (70% chance each); width 1–3 (weights 3:4:3); 4–12 long; 40% turn once (3–9 more) |
| Exploration cuts | 30% of side cuts sprout one: width 1–2, 3–7 long |
| End of a cut | 35% square room (4–7 × 4–6), 35% rough vein area (a wandering 2×2 dig, 10–24 steps), 30% dead end |

A **test-only mine** (`dungeons/test-mine.json`, same monsters as the Warren) is reached with `tools/harness.html?dungeon=test-mine`. `tools/floor-preview.html` draws every floor of a run, fully revealed, for any dungeon and seed.

**Height.** Each floor has a simple height map: smooth noise plus a tilt, so water has a direction. The boss lair sits on the highest ground in the far half of the last floor (Eric: trolls up high), and stays dry with a 2-tile margin.

**Water plan** (`dungeon.water`, planned for the whole run from the seed, so floors agree with each other and save codes still work):
| Setting | Value |
|---|---|
| Water style per run | a quarter each (Eric, v0.14.1): **dry** (no water at all), **pools** (only the round pools and ponds, as before v0.14), **streams** (below), **flooded** (everything in the rest of this table) |
| Streams | 1 wide, knee-deep, keep to the open passages (rock costs them 8× instead of 2×). Floor 1 always has one; floors below 80% chance, plus waterfalls from a sinkhole above (50%). They never flow past floor 3 and never reach the run's last floor (short runs: floors 1–2; standard: 1–3). No flooding, no fords needed. Measured: water on 90% of stream floors, median 7–8% of the ground (max 24%) |
| Floor 1 | a single source: a river (2 in 3) or a lake (4–7% of the floor) |
| Flooded share of the walkable ground, by floor | 1: its source only · 2: 5–10% · 3: 15–20% · 4: 25–30% · 5: 35–40% · never above 40% (Eric) |
| Rivers below floor 1 | 50% chance one also comes in from the map edge |
| Sinkholes `○` | a floor drains into a sinkhole whenever the floor below floods (otherwise 60%); on the floor below, a waterfall `║` pours out at the same spot |
| Rivers | width 1–2 (rarely 3); 1 wide is chest-deep, 2 is deep + waist, 3 is waist/deep/waist. They run downhill and prefer open ground, but cut through rock (like Eric's sketch of a river eroding through a mine) |
| Lakes | the lowest ground floods first: ankle at the edges, then knee, waist, chest, and deep where it's 0.18 below the water line |
| Fords | wherever deep water would cut any ground off from the start, the shortest crossing becomes knee-deep. Bridges don't count |
| Goblin bridges `#` | 0–2 per floor (only where goblins live), 1–4 long, straight across a river (it runs on beside them on both sides) from dry ground to dry ground, over its banks and at least one deep square. The middle of the river goes first, then the longest walk round; a bridge must save at least `minDetour` steps (15, Claude's number), so many floors have none. They burn away to deep water, and they go in after the fords; a span that would cut ground off once burnt is never built |

Tested over 3,200 floors (both dungeons, short and standard runs): every walkable tile can be reached from the start without swimming or bridges (barricades count as breakable), stairs are always reachable, lairs are always dry, floors rebuild identically from the seed, and a save code made on a flooded floor restores the same floor. Measured water share, median (min–max): floor 2 9% (5–20; rivers can push it over), floor 3 18%, floor 4 27%, floor 5 37% (33–40). Water mix on a flooded floor: about 20% each of ankle, knee, waist and chest, and 13–23% deep.

**Water looks** (Eric: stack the waves): depth is the number of stacked `~` in the tile, 1 (ankle) to 5 (deep, can't wade). The rows shift side to side across neighbouring tiles like waves. This reads by count, not by shade.

**Fixed along the way:** the gas-chamber set piece only checked that the stairs stayed reachable, so its walls could seal off a corner of the cave (seen in about 1 in 300 floors before water). It now also checks that everything you could reach before is still reachable.

**v0.14.1:** water that runs its whole length through solid rock, never touching the floor, turns back into rock (you'd never see it).

**v0.15.0:** "Throat" is gone from cavern names (Eric: it stood out too much).

**v0.14.2: names and stories follow the water.** `lore.json` kinds.<kind>.water.<style> adds words per water style. Flooded runs get names like "The Drowned Sink", "The Sunken Deep" or "The Flooded Workings", and 70% of the time a flooded history ("the water rose one spring and never fell", "they broke into an underground river"). Streams get "The Murmuring Hollow" or "The Singing Grotto". Dry runs get "The Ashen Den" or "The Parched Lode", and no wet words anywhere in their story. Rumours change with the style too. Pools runs use the kind's plain lists. Checked over 12,000 stories: no broken text, and no water words in dry runs.

**v0.17.4:** waterfalls rumble (a looped, filtered noise that fades in within 9 tiles, `sounds.json` ambient), and mines go down by a **mine shaft** (`>` with a dark hole, an old ladder; `generator.exitTerrain`).

**Not done yet:** flowing water that pushes you (Eric: later), a mine roster and story of their own (the Dauzger).

## 16. Rings and amulets (v0.15.0, Eric 2026-12-13)

Data: `app/data/jewelry.json` (also on the Items sheet, Jewelry tab). Effects use the same words as perks, so a ring and a perk add up the same way.

| Item | Slot | Effect | From floor |
|---|---|---|---|
| Ring of Dark Vision | ring | Dark Vision 3 | 1 |
| Ring of Light | ring | +1 Glow | 1 |
| Ring of Shadows | ring | −2 Noise | 1 |
| Ring of Dusk | ring | −1 Glow (stealth: your light shrinks, and so does the distance you're seen from) | 1 |
| Ring of Fire Ward | ring | half fire damage | 1 |
| Ring of Frost Ward | ring | half cold damage (added in v0.16.0, when Frostcallers brought cold damage) | 1 |
| Ring of Storm Ward | ring | half lightning damage | 1 |
| Ring of Regeneration | ring | +1 HP every 8 turns, not on the turn after you're hurt | 2 |
| Ring of Protection | ring | +1 Armor | 1 |
| Amulet of Life | amulet | +6 max HP (Eric) | 2 |
| Amulet of Warding | amulet | +2 Armor (Eric; you always take at least 1 damage, which was already the rule) | 2 |
| Amulet of Water Walking | amulet | walk on water of any depth (not waterfalls or sinkholes); electrified water can't hurt you | 2 |
| Amulet of Embers | amulet | fire can't hurt you (stand in burning oil next to the Troll) | 2 |
| Amulet of Vigilance | amulet | traps within 3 tiles reveal themselves | 2 |
| Amulet of Starlight | amulet | Dark Vision 3 and +1 Glow | 2 |
| Amulet of the Veil | amulet | −1 Glow, −1 Noise (stealth) | 2 |

- **Dropped from the list:** Fortune (Eric: gold is only score, so in public runs it would be the only pick, and in private runs never worth it; revisit if shops arrive). Frost Ward was held back until v0.16.0, when cold damage arrived.
- **Glow:** only the light-themed items add Glow. Stealth items take it away (Eric: they'll read like a curse, and stealth players will love them). Glow never drops below 0.
- **Finding them:** all jewelry together has weight 9 in each dungeon's loot table (a `{"group": "jewelry"}` entry), split evenly among the items allowed on that floor. That covers the floor, chests, camp chests and the gas chamber. Measured over 800 runs: **1.2 per short run** (31% of runs find none) and **2.0 per standard run** (13% find none).
- **Unknown looks:** rings are metals and stones (Wood, Iron… Jade, Ivory), amulets are Crystal, Signet, Ruby…, shuffled per seed like potions. **Wearing one doesn't identify it** (Eric, v0.15.1: taking it off is free, so wearing it must not reveal it, or Identify would be pointless). Its magic and any curse work as soon as you put it on, but only a Scroll of Identify names it and shows the curse.
- **Duplicates cancel:** two of the same item (two Rings of Protection) give nothing, curses included: "The duplicated magic cancels each other out. Take one off to regain the effect." (Eric)
- **Health:** putting on Life adds the 6 HP to your current health as well. Taking it off removes them, but never below 1, so swapping it on and off doesn't heal you.
- **Curses** (20% of found jewelry; can always be taken off, Eric): Jingling +2 Noise · Dim −1 Glow · Draining −4 max HP · Brittle −1 Armor · Kindling fire hurts 50% more. Once identified, the name shows the curse: "Ring of Light (Brittle)".
- Tested in the browser: every effect, cancelling, curses working while unnamed, Identify, and a save code that restores worn jewelry, health and hidden curses exactly.

## 17. Promotion traits v2 (v0.16.0)

Swift, Venomous, Spellcaster, Necromancer and Shaman: see `docs/creatures.md` §3f. Measured in the browser: a Firecaller at 5 tiles did 1 a turn through 1 armor, then a 7-damage Fireball on turn 7. A Necromancer did 8 damage over 9 turns through **10 armor**, raising a body on turns 1 and 5. A Shaman healed an ally from 3 to 8 over 5 turns. A Swift goblin covered 4 tiles in 2 turns (a normal one, 2). Venom ticked 1 a turn, and a Healing Potion cured it.

## 18. Armor investigation and the random armor rule (v0.17.0, Eric 2026-12-13)

**How much armor players reach** (1,500 simulated standard runs; the player picks up everything, chests too, and always wears the best armor found; armor at the end of each floor as typical / lucky (top 10%) / luckiest run):

| Floor | Torch kept, half the upgrade scrolls on armor | Torch, all scrolls on armor, Hardy whenever offered, jewelry | Shield instead of torch, everything |
|---|---|---|---|
| 1 | 2 / 3 / 7 | 2 / 4 / 8 | 2 / 4 / 8 |
| 2 | 3 / 5 / 9 | 4 / 7 / 11 | 4 / 7 / 12 |
| 3 | 4 / 7 / 10 | 6 / 9 / 14 | 6 / 9 / 15 |
| 4 | 5 / 7 / 11 | 7 / 10 / 15 | 8 / 11 / 16 |
| 5 | 6 / 8 / 11 | 8 / 12 / 15 | 9 / 12 / 18 |

Half Plate and Full Plate are in `armor.json` but in **no loot table**, so they never drop. Adding them barely changes these numbers: upgrade scrolls (+3 per piece), Hardy and jewelry do the climbing.

**The real problem was the flat rule.** Armor was subtracted in full from every hit, and monster damage is small. At 4 armor (a typical player on floor 3), goblins, spiders, rats and the Rat King all did 1 damage on every hit. At 8 armor, the Troll boss did too.

**Rules compared** (damage per hit):

| Rule | Goblin 2–4 at 2 / 4 / 6 / 8 / 10 armor | Troll boss 5–9 at 2 / 4 / 6 / 8 / 10 armor |
|---|---|---|
| Flat (old) | 1.3 / 1.0 / 1.0 / 1.0 / 1.0 | 5.0 / 3.0 / 1.6 / 1.0 / 1.0 |
| **Random 0 to armor (chosen)** | 2.1 / 1.7 / 1.5 / 1.4 / 1.3 | 6.0 / 5.0 / 4.1 / 3.4 / 3.0 |
| Half fixed + half random | 1.7 / 1.1 / 1.0 / 1.0 / 1.0 | 5.5 / 4.0 / 2.7 / 1.8 / 1.3 |
| Percent ×10/(10+armor) | 2.7 / 2.0 / 2.0 / 1.7 / 1.7 | 6.0 / 5.0 / 4.4 / 3.8 / 3.8 |

**Chosen (Eric):** `config.combat.armorModel: "random"`. Each hit, armor blocks a random amount from 0 up to its value, rolled on the seeded combat stream. You still always take at least 1 (`minDamageTaken`). The same rule applies to monster armor (your hits on the Mimic, Bear and Troll), and to monsters hitting each other. Switching back is one word (`flat` or `percent`).

**Fights re-simulated** (20,000 duels each, always attacking, drinking a potion at 35% health; win % / HP lost, old flat → random):

| Fight | Level 1 (30 HP, 3–5, 1 armor, no potions) | Level 4 (42 HP, 4–6, 2 armor, 2 potions) | Level 4 with 6 armor | Level 6 (50 HP, 5–7, 10 armor) |
|---|---|---|---|---|
| Troll boss (36 HP, 5–9, armor 1) | 0% → 0% | 100%/24 → 99%/27 | 100%/13 → 100%/22 | 100%/7 → 100%/18 |
| Mimic (16 HP, 4–7, armor 2) | 30%/29 → **86%/23** | 100%/16 → 100%/15 | 100%/5 → 100%/10 | 100%/3 → 100%/6 |
| Bear (20 HP, 6–9, armor 1) | 3% → 14% | 100%/22 → 100%/23 | 100%/8 → 100%/17 | 100%/3 → 100%/10 |
| One goblin (8 HP, 2–4) | 2.7 → 3.3 HP lost | 1.3 → 2.1 | 1.0 → 1.5 | 1.0 → 1.3 |

Heavily armored characters now still lose real health to bosses and big monsters (Troll at 10 armor: 7 → 18 HP). Side effect: the random rule also weakens *monster* armor, so a level-1 player now beats the Mimic 86% of the time instead of 30%. Eric chose to keep the Mimic dangerous; options are Mimic armor 3–4, or more HP.

## 19. One name per ability (v0.17.5, Eric 2026-12-13)

Every ability has one keyword, used in every name and description ("Protection +2", "Fire Ward 50%"). Curses use one opposite word. Only display names changed: ids are the same, so save codes still work.

| Keyword | Where | Opposite (curse) |
|---|---|---|
| Tough (max health) | Tough perk, Amulet of Toughness, Tough monsters (was Hulking) | Frail (was the Draining curse) |
| Protection (armor) | Protection perk (was Hardy), Ring/Amulet of Protection (was Warding), Protected monsters and Protected Mimic (was Armored) | Brittle |
| Strong (damage) | Strong perk, Strong monsters (was Brutal) | |
| Draining (heals from damage dealt) | Draining monsters, Draining Mimic (was Hungry) | |
| Regeneration | Regenerating monsters, Ring and Potion of Regeneration | |
| Dark Vision | Dark Vision perk (was Keen Eyes), Ring and Potion of Dark Vision, Amulet of Starlight | |
| Silent (noise) | Silent perk (was Light-Footed), Ring of Silence (was Ring of Shadows) | Jingling |
| Shadow (less Glow) | Ring of Shadows (was Ring of Dusk), Amulet of the Veil | (the Dim curse is retired: it was the same effect) |
| Glowing (more Glow) | Ring of Glowing (was Ring of Light), Potion of Glowing | |
| Fire / Frost / Storm Ward | Fire Ward perk (was Fire-Hardened), the Ward rings, Amulet of Fire Immunity (was Embers) | Kindling |
| Venomous, Swift | unchanged (the Spider Mimic's description says Swift) | |

The Items sheet's Jewelry and Levels & Perks tabs use the new names. The Glow stat in the HUD keeps its short name.

## 20. Sneak attacks, Dual Wielding and attack noise (v0.19.8, Eric 2026-12-16)

**Sneak attacks (anyone, any weapon).** A creature is off guard while it's asleep, unaware, or busy (feeding, fighting, held, fleeing, groggy; `weapons.json` `sneakAttack.offGuard`). Your first hit on an off-guard creature is a sneak hit: the weapon's **max damage** (its enchantment and Strong count) **+ the Sneak Attack perk**, and a **dagger triples** it (`families.dagger.sneakAttack.multiplier`). Only the first hit you ever land on a creature can be a sneak hit, so a groggy bear can't be sneak-stabbed twice. With a dagger in the off hand and another weapon in the main hand, the sneak hit is a stab with the dagger: the dagger's damage and ×3, and only its ability (no bleed from a sword). Eric: "you can only achieve the max effect of the off hand." Longsword + dagger: sneak hit 9 (not 18); after that the sword fights as usual. The mark over an off-guard creature next to you shows the sneak hit's damage (before armor).

| Sneak hit | No perk | Sneak Attack 1 | 2 | 3 |
|---|---|---|---|---|
| Dagger (1–3) | 9 | 12 | 15 | 18 |
| Short Sword (3–5) | 5 | 6 | 7 | 8 |
| Longsword (4–6) | 6 | 7 | 8 | 9 |
| Warhammer (7–9) | 9 | 10 | 11 | 12 |

**Dual Wielding (perk, 3 ranks; a weapon in each hand).** Without it an off-hand weapon only adds its family's ability to your hits (unchanged). Rank 1: the off-hand weapon also strikes the same creature, at 50% of its damage. Rank 2: it strikes as a second attack you aim yourself: after your attack nothing moves until you attack again (any creature next to you), still at 50%. Rank 3: that strike does 100%. The off-hand hit uses its own damage, enchantment and ability; 50% rounds down, at least 1 (Claude's rounding). If you do anything other than attack while the off hand is ready, the world takes its turn first, then your action happens (the off-hand strike is lost, never a free step). Two creatures off guard: each can take a sneak hit (two daggers at rank 3: 9 and 9).

**Attack noise.** Every swing is heard: creatures within that many squares (through walls) wake and come to look, like a thrown rock (`weapons.json` `melee[].attackNoise`). Claude's starting numbers: dagger 0, one-handed weapons 3, two-handed 4 (unarmed 0). Each rank of Silent takes 1 off. Anything asleep within 2 squares (+ armor noise) of you wakes anyway, so 3 is the first value that reaches further.

Save codes are version 11 (the two new perks change the level-up offers).
