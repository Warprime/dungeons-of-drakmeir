# Dungeons of Drakmeir — Concept Document

*Version 0.1 · 2026-12-11 · Pixel Crown Games*
*Status: concept locked for the items below; balance values are deliberately blank and marked **TBD (Eric)**.*

---

## 1. Pitch

A short-run, turn-based roguelike in the tradition of Rogue, Angband and Brogue, rebuilt for one-tap play in a browser or on a phone.

**Light is the core mechanic, and the environment is a system.** Fire burns wood and stops the undead from regenerating, water puts fire out, cold turns water into bridges, and lightning runs through every connected puddle, including the one you're standing in.

**Every dungeon has a rule, and every rule can be beaten.** New themed dungeons rotate in monthly, with a fresh daily seed inside each theme.

---

## 2. Design Pillars

1. **Light is a choice, not a countdown.** Light shapes what you see and what sees you. It never drains on a timer.
2. **No clocks.** No hunger, no fuel drain, no ticking pursuer. Pressure comes from decisions, not from a meter running down.
3. **The world reacts consistently.** One interaction table drives torches, spells, potions, monsters and traps alike. If it works once, it always works.
4. **Readable before fair.** Any effect that can hurt the player (lightning in water, fire spread) is previewed before you commit to it.
5. **Every dungeon rule has an answer.** Rules are puzzles to solve, not taxes.
6. **What you find is your build.** One generic character, no classes (for now). Items define how you play this run.
7. **Data-driven.** All content and balance lives in JSON. New dungeons are mostly new data.

---

## 3. Platforms and Distribution

One codebase and one build folder. The game detects where it's running and changes behavior to suit.

| Where | Runs | Saves | Notes |
|---|---|---|---|
| **Rool shared link** (web, iOS app, Android app) | Short runs | Copyable save code only (no storage) | Main discovery channel. Expect mostly phone players. |
| **Rool installed app** | Short runs | `save.json` written with `fetch(PUT)` | `"dynamic": true` in `rool-app.json` |
| **pixelcrowngames.com** | Short runs + longer runs | Normal browser storage persists | Same folder, normal origin. "Continue run" is enabled. |

The update plan is to ship a batch of 3–4 new dungeons every few months. The monthly rotation cycles through the whole pool, so players see a new dungeon each month even between batches.

---

## 4. Run Structure

### Run length presets
The player picks one at the start:

| Preset | Floors | Target time |
|---|---|---|
| Short | 3 | **TBD (Eric)** |
| Standard | 5 | **TBD (Eric)** |
| Long | 8 | **TBD (Eric)** |

### Dungeons are built in acts
Every run length reaches the dungeon's climax:

- **Act 1 (first floor):** introduces the dungeon's rule in a safe way.
- **Act 2 (middle floors):** builds the rule up. Shorter presets cut these floors.
- **Act 3 (final floor):** the climax (boss, set piece, or the rule at full strength).

A Short run is Act 1 → one Act 2 floor → Act 3.

### Pacing without clocks
- Floors are small and hand-tuned in size.
- **Monsters do not respawn.** Grinding earns nothing.
- **No food or hunger system.**
- No pursuer. The player sets their own pace, but the run's structure gives it a natural length.

### Seeds
- Each dungeon has a **daily seed**: the same dungeon layout for everyone that day.
- **Potion and scroll appearances are shared by the daily seed.** Everyone has the same colors that day. Community spoilers are accepted as part of the fun.
- A free-play mode with random seeds is also available.

---

### Debug reports (v0.17.1)
Copy report now ends with a replay code: the seed and every action, so a player's whole run can be played back exactly (`tools/replay.mjs`, README). Players paste it to Eric, Eric passes it on; nothing to decipher. Perk picks and pack sorting are recorded too. Tested: three bot runs to death, including one killed by the Troll boss, and a run continued from a save code, all replayed to the identical turn, HP, position and perks.

### Future objectives (parked, Eric 2026-12-13)
Every run so far ends the same way: kill the boss at the bottom. Another kind of goal: **the relic.** The story's rumours talk of a great treasure at the bottom (for example, the Red Sun Idol, said to be worth a king's ransom). Taking it changes the dungeon: it floods, traps wake up, monsters that weren't there on the way down appear. Then you climb back out through the same floors. Runs with this goal would be at most 4–5 floors long, since you cross each floor twice. Not designed yet.

### Stairs, searching, score (locked 2026-12-12)
- **Stairs go up and down.** The stairs refills (heal 50% of missing Health, quiver to full) happen **once per floor, on first arrival.** Monsters still don't respawn.
- **Search:** the Wait action (now labelled **Search**) searches nearby tiles for traps (later also secret doors and switches). Radius depends on your light: dark 1, torches 2, lantern 3. Built in Phase 5b-1.
- **Score:**
  1. **Outcome first:** a victory (boss slain) always ranks above a death. Deaths are ranked by floor reached.
  2. **Then Treasure (gold)** as the score within each outcome.
  - On a **daily seed** every player gets the same layout and the same gold, so gold measures how much of the dungeon you dared to loot, not luck. Loot must be generated from the seed when the floor is created, not rolled when a monster dies.
  - Free-play (random seed) runs have no ranking.
  - Big treasure sits behind big risk: hazard rooms, set pieces, the boss hoard.
  - Share line example: `The Black Warren · Standard · Troll slain · 540 gold`

## 5. Dungeons

### Structure
```
Dungeon = Element + Rule(s) + Monster roster + Terrain mix + Act layout
```

- **Element:** the broad family (Undead, Fire, Ice, …). It sets the shared monster and terrain pools.
- **Rule:** the dungeon's signature mechanic. Rules are **reusable modules** defined in data, so different dungeons can combine them differently.
- **Every rule has a counter the player can discover.**

### Example rules
| Dungeon | Element | Rule | Counter |
|---|---|---|---|
| The Tomb of Bones | Undead | Undead regenerate | Fire damage prevents regeneration |
| The Lair of the Necromancer | Undead | The dead rise again; corpses twitch for one turn before rising (readable) | Every floor has a Necromancer; killing it stops the rising on that floor |
| The Frozen Halls | Ice | Water freezes when you walk on it (bridges, or getting trapped) | Fire melts; careful pathing |
| The Rime Deep | Ice | Cold monsters put out any light near them | Magic light sources and lit braziers |
| The Burning Cauldron | Fire | Fire spreads on its own | Water, steam, firebreaks |
| The Flooded Prison | Water | Large connected water bodies | Lightning is deadly to everyone standing in water, including you |

These are examples; final content is **TBD (Eric)**.

### First dungeon: The Black Warren (locked 2026-12-11)
- **Setting:** goblin-infested natural caves.
- **Roster:** Animals + Beastkin (goblins etc.).
- **Traps:** Made (beastkin) + Natural.
- **Rule: Darkness.** The caves have no ambient light. The only light comes from your own sources, Glowing Fungus, and goblin torches. Counter: your light, and finding light sources.
- **Boss: Troll.** It regenerates unless burned, which teaches the fire interaction before the undead dungeons.
- **Roster (locked):** Goblins (Goblin, Torchbearer, Slinger — variants are a proposal), Giant Rat, Bat, Giant Spider, Bear.
- **Wandering monstrosity:** at most one per run, random from Glass Ooze / Mimic / Gloomcrawler.
- Starting numbers: `docs/balance.md`.

### Kinds, names and water (v0.14.0, 2026-12-13)
- **Kinds:** every dungeon is a `cavern` or a `mine` (tombs etc. later). The kind decides the floor plan, the story's words and the name list. Caverns are natural caves. Mines are a 5-wide main shaft with a row of rock pillars, straight side cuts, square-cut rooms and rough vein areas.
- **Names are generated** from the kind's name list for every seed (Eric: hand-made names will fall by the wayside). The Black Warren was the first, and is now one of many cavern names.
- **Rivers and flooding:** floors have a simple height map. Rivers run downhill and can cut through rock. A sinkhole on one floor is a waterfall on the floor below, and the deeper you go, the more of the floor is under water: up to 40%, never more. Each run rolls a water style, a quarter each: dry, pools only, small streams (floors 1–3, never the bottom), or flooded. Deep water never cuts off the way on (there's always a ford), and goblin bridges burn. Numbers: `docs/balance.md` §15.

### Launch elements
**Undead, Fire, Ice, Water, Nature.** All are instantly recognizable, and all use the four launch effects (§7).

### Future elements (parked)
Earth, Madness, Abyssal, Nightmare, Void.

### Name bank
Names to use as dungeon names: *Naz Ak Kal*, *Murkn Dun*, *Dreadmere*, *Balemark*.

---

## 6. Light and Glow

### Light sources
| Source | Shape | Hand | Notes |
|---|---|---|---|
| Torch | Radial | Off-hand | Also a fire tool: ignites, burns, stops regeneration |
| Lantern | Directional cone | Off-hand | Sees farther ahead; your back is dark |
| Magic items | Radial (adds up) | None | Every magic item has a **Glow** value |
| Magic lights (familiars / floating lights) | **TBD** | None | Frees the off-hand |
| Thrown oil / light flasks | Temporary pool | — | Consumable |

### Rules
- **No fuel drain** on standard light sources.
- **Glow adds up.** Carry enough magic and you no longer need a torch, but then you lose its fire.
- **Glow cuts both ways:** more glow means you see farther **and** are seen from farther away.
- A light in the off-hand means **no shield and no two-handed weapon.** There are always items that can replace the off-hand light.

### Monster light behaviors
- **Light-averse:** avoid lit tiles.
- **Light-seeking:** drawn to the brightest source.
- **Light-bound:** only visible or vulnerable while lit.
- **Light-killers:** put out nearby light.

### Balance values — TBD (Eric)
- Glow → light radius formula
- Glow → detection radius formula
- Torch, lantern and cone values

---

## 7. Systemic Environment

### Model
Every tile and creature has a **material**. Every effect has an **element**. A single **interaction table** (JSON) decides what happens. Torches, spells, potions, monster attacks and traps all use the same table.

**Launch elements (effects):** Fire, Cold, Lightning, Water
**Launch materials:** Wood, Plant, Water, Ice, Metal, Stone, Flesh, Bone

### Example interactions
| Element + Material | Result |
|---|---|
| Fire + Wood / Plant | Burning, then ash (doors, barrels and grass are destroyed) |
| Fire + Ice | Water (melts frozen walls) |
| Fire + Undead flesh / Bone | Stops regeneration |
| Cold + Water | Ice (walkable bridge) |
| Lightning + Water / Metal | Spreads through the whole connected body |
| Water + Burning | Put out, leaves steam |

The full table is **TBD (Eric)**.

### Tile states
Wet, Burning, Frozen, Electrified, Steam (more later).

### Readability rules
- Every state has a strong visual (tint plus animated overlay), clear at 16×16 on a phone.
- Long-press (or hover) shows a tile's material and state.
- **Area preview:** before using any area effect, every affected tile is highlighted, including tiles the player is standing on.

---

## 8. Character

- One generic character. **No classes at launch.** Planned later for Free Play only; the daily keeps one shared character so class balance never decides a leaderboard (perks carry class tags already).
- Build identity comes from the items found during the run.

### Stats (locked 2026-12-11)
| Stat | Source | On HUD |
|---|---|---|
| Health | Base + rare max-Health potions | Yes |
| Damage | Weapon (small random range, e.g. 4–6) | Yes |
| Armor | Armor; flat damage reduction | Yes |
| Glow | Sum of light sources + magic items | Yes |
| Resistances (fire / cold / lightning) | Item properties only | Status/inspect |

- **No miss chance.** Attacks always hit. Defense comes from Armor.
- **Levels (changed 2026-12-13, Eric):** XP from kills *and* first-time things (new floor, chests, disarmed traps, escaping the gas chamber, clearing a home), so sneaking still earns progress. Each level: +4 max HP, full heal, pick one of three seeded perks. Details: `docs/balance.md` §12. Items still matter: upgrade scrolls, secretly enchanted gear, better finds deeper down.
- Speed changes are temporary effects (haste/slow), not a stat.
- No Strength/Dex/Int-style attributes.
- Base Health, the damage formula and the armor formula are **TBD (Eric)**.

---

## 9. Items

### Weapons and armor
- Base item + optional **+N** + at most **one** property.
- Properties are usually **elemental** and go through the interaction table:
  - *Flaming Sword:* ignites, stops undead regeneration
  - *Frost Mace:* freezes water
  - *Shock Spear:* chains through water and metal
- **Rare named uniques** get 2–3 properties.
- Item list, property list and drop rates are **TBD (Eric)**.

### Equipment slots (locked 2026-12-12)
Helmet · Body armor · Boots · Amulet · Ring × 2 · Left hand · Right hand

- Two-handed weapons take both hands.
- **Dual-wielding (locked 2026-12-16):** the off-hand weapon adds its **trait**; damage comes from the main hand. The Dual Wielding perk makes the off hand strike too (rank 1: same target, 50%; rank 2: a second attack you aim, 50%; rank 3: 100%). See balance.md §20. Only light weapons (Dagger, Short Sword, Hand Axe) can go in the off-hand. Cost: no torch and no shield.
- Helmet and boots add small Armor and Noise (values **TBD**).
- Rings and amulets are the main home of magic items (Glow).

### Off-hand
Light source, shield, or nothing (with a two-handed weapon). The trade-offs are covered in §6.

---

## 10. Magic

- Magic comes from **items only**. No spell learning at launch.
- **No mana bar.**

| Type | Use | Recharge |
|---|---|---|
| Scroll | Single use | — |
| Wand | Few charges | None |
| Staff | Charges | Recharges slowly over turns |

- Every spell uses the launch effects (Fire, Cold, Lightning, Water) and goes through the interaction table.
- Magic items add Glow (§6).
- Spellbooks are parked for a future class system.
- Charges and recharge rates are **TBD (Eric)**.

---

## 11. Consumables and Identification

- **All potions are known from the start** (Eric 2026-12-19, v0.19.61: the game is hard enough). Before that only Healing was; the others were identified by using them. Potions still get a colour shuffled per seed (their picture).
- Wands, staffs, rings and amulets have appearances shuffled per daily seed and are identified by using them (wands) or by a Scroll of Identify.
- **No trap items, only misused ones.** Every unknown potion is useful one way or another:
  - Drinking a Potion of Flame burns you; **throwing** it ignites the target area.
  - Drinking a Potion of Poison Gas hurts you; throwing it gasses a room.
- Proposed potions (Eric, 2026-12-11):

| Potion | Drink | Throw |
|---|---|---|
| Glow | Personal glow raised to max for a while (you see everything; everything sees you) | Lights up an area for a while |
| Regeneration | Heals over time | Heals the target it hits (a misuse on enemies); **damages undead** |
| Polymorph | *Deferred until after launch* | Turns a living target into a random creature (no effect on undead, elementals or constructs) |
| **Invisibility** (proposal, Eric 2026-12-12) | Halves your detection radius for a while (rounded down, minimum 1); attacking breaks it. Fine as a potion because it wears off. Values **TBD** | Makes the target harder to see (misuse) |

- **All healing harms undead.**
- Creatures, hazards, traps and bosses: see `docs/creatures.md`.

- **Curses (locked 2026-12-12): drawbacks attached to otherwise good items**, e.g. a +2 sword that also adds +2 Noise, or armor that lowers your Glow. Nothing gets stuck to you; once identified it's a visible trade-off the player can choose to accept. Specific curse list **TBD**. A curse never ends a run by itself.
- Potion list and effects are **TBD (Eric)**.

---

## 12. Controls and UX

**Touch-first, portrait-first.** Keyboard, mouse and gamepad are fully supported as alternatives.

| Action | Touch | Mouse | Keyboard / Gamepad |
|---|---|---|---|
| Move / travel | Tap a tile (path preview, then confirm) | Click | Arrows, or Q W E / A D / Z X C (X is down) |
| Hotkeys (PC, v0.12.2) | Buttons | Buttons | S Search · T Torch · I Pack · R Throw rock · > Descend · M Menu · G Pick up · F Fire |
| Attack | Tap an adjacent enemy | Click | Bump |
| Inspect | Long-press | Hover | Look key |
| Auto-explore | Button | Button | Key |
| Use / throw | Bottom action bar | Action bar | Hotkeys |

Further rules:
- Area effects always show a preview and need confirmation.
- **Target viewport: 360 × 568 CSS px** (measured in the Rool Android app). At 16×16 scaled 2× (32 CSS px per tile), that's **11 tiles across** and about 13 tall after the HUD. The camera follows the player. The HUD must be compact: aim for one top status row and one bottom action bar.
- Respect safe areas (notch and home bar).
- Audio is unlocked by the first tap on the title screen.

---

### Feel and feedback (built 2026-12-13)
- **Turn playback:** the game resolves a turn instantly (deterministic), then plays it back. Your action first, then each visible monster 0.2 s apart; anything off screen or in darkness happens at once. Acting again skips the rest. Log, health and damage numbers follow the playback. (`config.turnPlayback`)
- **Damage numbers and effect words** (Stuck!/Webbed!, Burning, Bleeding, Eating, heals in green) float up and fade. Toggle in ☰ › Settings.
- **Sound:** subtle generated sounds (no audio files): click, step, swing/hit, bite, hurt, bump, web stretch, shot, stairs, shriek. Recipes in `data/sounds.json`; toggle in Settings.
- **Bumps:** attacks and blocked moves lunge toward the target and snap back; struggling in a web does the same and shows "Webbed!".
- **Held overlay:** a cobweb over anyone webbed, a dashed ring for other holds.
- **Quick menus:** Torch (set alight / put away / hold another light) and Pack (one-tap use of backpack items) open above their buttons.

## 13. Visual Style

- **16×16 pixel tiles are the default.** An ASCII toggle is available.
- Placeholder art: Kenney 1-Bit Pack (CC0). Final art by Eric.
- **Per-tile colored lighting:** light sources spread color, and sprites are tinted by the total.
- Brogue-style environmental mood: plants, water, lava, daylight at entrances, light and dark areas.

---

## 14. Saves

| Mode | Method |
|---|---|
| Rool shared link | Save code at the stairs only. A one-tap **Copy** button using `execCommand('copy')`, with the code always shown on screen as a fallback. |
| Rool installed | `save.json` written with `fetch(PUT)` |
| Pixel Crown | Normal browser storage |

Phase 2 option: the short code becomes a lookup key on a Pixel Crown server.

**Runs that have been restored from a save code are not eligible for leaderboards.**

**Built in Phase 6 (2026-12-13):**
- A save code is made on arrival at each new floor and lives in the in-game menu (☰, or M), with a Copy button and the code shown as selectable text. It holds the run and the character only (seed, floor, health, gold, gear, pack, quiver, identified items); floors rebuild from the seed, and combat randomness restarts per floor, so a continued floor plays out exactly as it would have.
- Codes are ~280 characters, compressed, with a checksum: a cut-short or mistyped code gets a clear message, and a code from an older version says so (`config.save.version`).
- **Continue** appears on the title when this device has a save: browser storage everywhere, plus `save.json` via `fetch(PUT)` on Rool (works in installed copies; on a shared link it fails quietly and the code is the way back). A finished run clears its save.
- **Daily / Free Play** on the title. Free Play uses a random seed each time. Share lines add "· free play" and "· continued" so results stay honest.
- **Main menu** from the in-game menu and the end screens. Leaving a run keeps its save.
- Note from Rool: re-sharing doesn't update copies players already installed, so old builds stay in the wild; that's why codes carry a version.

---

## 15. Leaderboards (Phase 2+)

- Hosted on Pixel Crown (Cloudflare Worker + KV/D1). The server must send `Access-Control-Allow-Origin: *`.
- Scores are submitted as `text/plain` POSTs (no preflight request).
- **One board per run length**, per dungeon.
- Anti-cheat: submit the seed plus the list of player inputs, and the server replays the run deterministically to check the score.
- **Architectural requirement from day one:** seeded RNG only, and every player action is a recorded command.

---

## 16. Technical Constraints (Rool sandbox)

Probed on 2026-12-11: Windows desktop (Chrome) and Android 10 (Rool app, Adreno 660). **iOS not yet probed.**

**Android findings that shape the design:**
- Usable game area: **360 × 568 CSS px** in portrait. Rool's own UI takes about 230 px of an 800 px screen, and fullscreen is refused, so that space can't be reclaimed.
- devicePixelRatio 3. Render pixel art at integer scales with nearest-neighbor filtering.
- Fill rate is about 4× lower than desktop (2.5 vs 9.9 Mpixel/s). Lighting must be per-tile, not a full-screen per-pixel shader.
- Safe-area insets are 0 (Rool's frame handles them). Keep the inset padding anyway for iOS and Pixel Crown.
- Clipboard behaves exactly like desktop: `execCommand('copy')` works and `writeText` is blocked.
- Audio was reported at 16 kHz (possibly a Bluetooth headset). Don't rely on high-frequency detail in sound effects.

| Works | Blocked |
|---|---|
| Canvas, WebGL, WebAudio, AudioWorklet | `XMLHttpRequest` (this rules out Phaser's and Howler's loaders) |
| `fetch` for relative files | CDN scripts: vendor every library |
| `fetch` to external CORS hosts | `srcset`, CSS `@import`, scripts injected by JS |
| `execCommand('copy')` | `navigator.clipboard.writeText` |
| Gamepad, pointer events | Pointer lock |
| localStorage (cleared on reload) | IndexedDB |
| | Service workers, SharedArrayBuffer, module workers, links between HTML pages |

**Stack:** plain JavaScript and canvas 2D, no build step required. rot.js (vendored) for field of view, pathfinding and map generation.
**Size budget:** first load in single-digit MB.

The full sandbox rules are in `docs/rool-sandbox-rules.md`.

---

## 17. Data Architecture

```
/data
  config.json          global tuning
  elements.json        effect elements
  materials.json       tile and creature materials
  interactions.json    element × material → result
  terrain.json         terrain types (material, flags, glyph, sprite)
  monsters.json        shared monster library
  items.json           weapons, armor, light sources
  properties.json      item properties
  consumables.json     potions, scrolls
  rules.json           dungeon rule modules
  dungeons/
    tomb-of-bones.json element, rules, roster, terrain mix, act layout
  rotation.json        which dungeon is live on which date
```

Code follows the principles in your Pixel Crown working rules: small files, systems talk through an EventBus, and no hardcoded content.

---

## 17b. Design Topics Raised in Playtest (2026-12-12)

### Dark Vision (proposal, not built)
A way to see without light, so stealth builds (daggers, no torch) are viable.
- **Potion of Dark Vision:** drink to see unlit tiles within 5 for 30 turns (drawn greyscale); your Glow doesn't change, so you stay hidden. Thrown (the "misused" side): every creature in a 3×3 area gains Dark Vision and can spot you in the dark.
- **Ring of Dark Vision:** permanent radius 3. A natural home for a curse drawback (e.g. −2 Glow from bright light hurting your eyes).
- Values **TBD (Eric)**.

### Monster Camps (to design)
Barricades should stretch across gaps near where goblins are camped, not appear randomly. A "camp" would be a placed group with its own features. Open questions:
- What makes a camp: a cluster of one tribe, a campfire (light source), a loot cache, barricades across the approaches, alarm tripwires?
- Which dungeons have camps, and how many per floor?
- Do camps react as a group (one alarm wakes all)?

### Light tiers (locked 2026-12-12)
| Light | Glow | Notes |
|---|---|---|
| Small Torch | 2 | Can set things alight. Goblins carry these |
| Large Torch | 3 | Can set things alight. **Player starts with one** |
| Lantern | 4 | Brighter, **can't set things alight** |
| Bullseye Lantern | 5, 90° beam | Works like the old beam lantern; can't set things alight |
Monster Camps will add campfires later.

### Dark Vision (built 2026-12-12)
Not a light: tiles you can see only through Dark Vision are drawn **grey**; lit tiles keep their color, so colour still means "lit and exposed". Potion of Dark Vision: radius 5 for 30 turns; thrown, creatures in 3×3 gain Dark Vision and can spot you in the dark.

### Identification looks (locked 2026-12-12)
- **Wands** (common woods): Ash, Oak, Pine, Birch, Willow
- **Staffs** (rare materials): Crystal, Ironwood, Bone, Obsidian, Rosewood
- **Rings:** Wood, Iron, Copper, Silver, Gold, Platinum, Obsidian, Bone
- **Amulets:** Crystal, Signet, Ruby, Emerald, Sapphire, Diamond, Amber, Skull
Wands and staffs are unknown until zapped or identified; unknown wands show only the bolt's path when aiming.

### Wand / ring / amulet effects (rings and amulets built in v0.15.0: balance.md §16)
**Wands & staffs:** Fire, Frost, Lightning (built) · Light (glowing pool at target) · Force (knocks the target back 3, slams) · Webbing (holds target 3 turns) · Blinking (teleport to target tile) · Darkness (snuffs all light in 3×3, including carried torches) · Digging (tunnels through rock; staff only)
**Rings:** Dark Vision (radius 3) · Light (+1 Glow) · Shadows (−2 Noise) · Fire Ward · Frost Ward · Storm Ward (resistances) · Regeneration (slow healing) · Protection (+1 Armor)
**Amulets:** Life (+10 max HP) · Warding (+2 Armor) · **Water Walking** (walk on water of any depth, and never electrified by water — lure monsters into a pool, then use lightning) · Embers (immune to burning) · Fortune (+25% gold) · Vigilance (reveals traps within 3) · Starlight (Dark Vision 3 + Glow 1)
Curses attach as drawbacks (e.g. Ring of Light that also adds +2 Noise).

**Invisibility is not an amulet** (Eric, 2026-12-12): an always-on item is too strong, and monsters already see you only by light. It moves to the potion list (§11).

### Chests & chest traps (built in Phase 5b-3)
Built as proposed below, with these details: chests (`&`) are placed 1–2 per floor (0–1 on floor 1), often tucked into nooks. Bumping one opens it and its contents spill onto its tile. A known trap shows as an orange corner on the chest. Moving into a known-trapped chest disarms it (3 moves) rather than opening it. Burning a chest sets off its trap, destroys scrolls inside, and spills the rest. Monsters walking past never set a chest trap off. Spear reach is not a way to trigger it yet (attacks need a monster). Numbers: `docs/balance.md` §11.

#### Original proposal
- **Chests:** bump to open; hold 1–3 items/gold, better than floor loot. Some are Mimics.
- **Trapped chests** (goblin-made): needle (damage), gas puff (poison cloud), flame burst, alarm (wakes nearby monsters).
- **Detecting:** Search while adjacent reveals the trap; a brightly lit chest shows a visible tell on inspect (made traps are crude), consistent with the trap rules.
- **Dealing with it (no dice):** a detected trap can be **disarmed** (always works, takes 3 turns, and the noise may wake things), or **triggered from a distance** — spear reach, a thrown item, a sling stone, or burning it (which also destroys scrolls inside). An undetected trap goes off when you open it.

## 18. Open Questions

1. iOS probe (Rool iOS app). Android and desktop are done.
2. Can Eric upload files to `/rool-drive/Applications/` directly, without using Rool's assistant?
3. All **TBD (Eric)** values above.
4. Should monsters show their intent (Into the Breach-style)? Not adopted; revisit after the prototype.
5. Final launch dungeon list (one or two per launch element?).

---

## 19. Roadmap

| Phase | Goal |
|---|---|
| 0 | Sandbox harness + phone probe; rules doc in the repo |
| 1 | Core loop: one floor, movement, field of view, melee, one monster type, tap controls |
| 2 | Light and glow system + per-tile lighting |
| 3 | Interaction table: fire, cold, lightning, water |
| 4 | Items, magic, consumables, identification |
| 5 | Dungeon rules + first dungeon (the Caves) + traps + run presets |
| 6 | Saves (codes / PUT / browser storage) + daily seed + first Rool release |
| 7+ | Leaderboards, more dungeons, monthly rotation |

Each phase ends with a playtest before the next one starts.


## Dungeon stories (v0.13.0, Eric 2026-12-13)
Before floor 1 of a new run, a card tells the dungeon's story: **Name**, **History** (how old it is, who dug or fought here, what went wrong, a rumour) and **Threat** (two rumours about what lives there now, then the boss). Re-read it from the ☰ menu ("The story").
- **Not AI-written.** A seeded phrase grammar (`app/js/game/lore.js`) combines hand-written pieces from `app/data/lore.json`. Same story for everyone on a daily seed.
- **The world** (Eric, 2026-12-15; `docs/world.md`): every dungeon lies inside the walls of Drakmeir, the ruined wizard city once called Eldameir. Rumours come from the fortune hunters' camps at its gates; the kingdoms and robber barons that fought over the ruins are a fixed list; the Wyrm at the city's heart is named, and a story sometimes tells of a sighting. A short prologue shows once per device before the first story, and from the ☰ menu ("The World"). (Before v0.19 the world was implied: made-up kingdoms and villages each run.)
- **The boss is named** — the same boss you'll meet (worked out from the seed). Common creatures are named openly ("After the Goblin Wars, the Troll Chieftain, Garrim Skull-Wrecker, made this place his home. None dare get too close."); monstrous ones stay vague ("None know its true name, but Harrowmere has begun calling it…"). `bossStyle` by faction decides which. Boss-specific hints follow (trolls: fire, and keep hitting).
- **Rumours are clues**, picked by how common each monster is in the dungeon (rats: scratching in the walls; spiders: silk in someone's hair; goblins: torchlight and drums; bear: claw marks high on the trees).
- **Writing tool:** `tools/lore-preview.html` (dev only) rolls 12 stories at a time to judge the lists together. All text is Claude's first draft for Eric to rewrite.
- Also new: floor 1 starts at the entrance (`<`) with daylight in a cone; mimics are always disguised as chests.
