# Art pipeline (agreed with Eric 2026-12-14)

**One image per thing, named by what it is. A tool builds the game's sheets.**

## Where art lives
- **Eric's PC:** `C:\Users\Owner\Desktop\Sprites\Dungeons of Drakmeir\game\` is the finished art the game uses. Everything else in the Sprites folder is source material (the generated 2×2 sheets).
  - `monsters\`, `heroes\`, `items\`, `terrain\`: one PNG per thing.
  - `_library.zip`: every sprite cut out of the old sheets (`<sheet>_a/b/c/d.png`). The game ignores it; move an image out and rename it to use it.
  - `assign.txt`, `README.txt` (the rules below, for Eric).
- **Repo:** `art/sprites/` mirrors those four folders and `assign.txt` (masters, never shipped). `app/assets/sprites/` holds only the packed sheets the tool builds.

## Title screen (Eric 2026-12-15)
`art/menu/title-480.png`, `title-960.png`, `title-1344.png`: Eric's "Valley Ruins" picture at three sizes. They are copied by hand to `app/assets/menu/`, cut to 256 colours (same look, half the bytes). `main.css` `.title-screen` picks one by screen size: 480 for screens under 380 px tall, 1344 for screens at least 1100×700, otherwise 960. It pans side to side over 70 s and holds still for players who ask for reduced motion.

## Sprite Picker (Eric 2026-12-14)
- **`sprite-picker.bat`** (or VS Code task "Sprite Picker") opens `tools/sprite-picker.html`: every creature and the hero on the left, Eric's whole library on the right. Click a creature, click an image; the preview shows it next to the hero at game size. Four sliders per look: **Size**, **Height** (raises only the creature; its shadow stays on the ground, so a bat flies), **Shadow** (its size), **Shadow height** and **Left/right** (creatures are already centred on their body: the packer measures each figure's middle, `actors[id].mid`). A special look uses its monster's value for any slider it doesn't set. **+ special look** offers traits, tiers and **Risen** (raised by a Necromancer; without its own picture the game greys out the monster's). **Save & pack** writes `art/sprites/assign.txt` and `sprites.json` `actorFit`, then runs `pack_sprites.py`; reload the game to see it. **Update library** re-reads Eric's Sprites folder (`import_library.py --sync`: new sheets are cut, removed ones go, names stay so picks keep their pictures; a sheet deleted from a folder stays gone even if the old `_library.zip` has a copy, because `art/library/folder-sheets.txt` remembers every sheet the folders ever had (delete a line there to let the zip's copy back); the folder is `tools/local.json` `spritesFolder`, else Desktop/Sprites/Dungeons of Drakmeir). **Hero looks** (Eric 2026-12-14): the hero's picture follows its gear: `player.<armor>-<weapon>` (e.g. `player.heavy-mace`), else `player.<armor>`, else `player`. The 21 looks (Light/Medium/Heavy armor, alone or with Sword/Dagger/Spear/Bow/Axe/Mace) are always listed under Hero in the picker. `sprites.json` `heroLooks` maps body armor to light (none, Cloth Padding, Leather) / medium (Chain, Breastplate) / heavy (Half Plate, Full Plate), and the right hand's weapon to a look (crossbow, sling = bow; empty hands = the armor-only look; a Dagger look without its own picture uses the Sword one, `weaponFallback`). Shields and helmets don't change it (maybe later: a shield picture pasted over the hero). **2×2 creatures** (monsters.json `size: [2, 2]`) are drawn with their sprite over all four squares, feet on the bottom row, shadow and size scaled to match; the picker previews them that way, and "preview as 2×2" tries a big picture on any creature (preview only). **Hide** on a picture tucks it away (`art/library/hidden.txt`); "show hidden" brings it back. **Facing** (v0.18.18): creatures and the hero turn to face the way they last stepped (left/right only; also toward what they strike); pushes and drags don't turn them. A picture is taken to face right; tick **picture faces left** for one that looks left (`actorFit` `facesLeft`; a look with its own picture never borrows its monster's). The preview shows the hero and the creature facing each other, so a wrong setting shows at once. **Bodies** (Sprites mode): the creature's own picture (its tier/trait look), darkened (`visuals.corpse.spriteBrightness`) and lying on its side, falling the way it faced; a 2×2 creature's body lies dark but upright. **Organizing** (v0.18.18): the creature list folds by family (monsters.json `family`), and each creature's special looks fold under it (▸ n), with a search box on top. The library is split into sections by folder and by the **subfolders of Eric's Sprites folder** (e.g. `monsters/goblins/`, `monsters/camp/`; any depth): `import_library.py` writes each picture's sheet and subfolder to `art/library/index.json`. Picture names never include the subfolder, so moving a sheet between subfolders doesn't break picks (sheet names must stay unique). Sections fold, each sheet folds into one thumbnail with its picture count, searching unfolds everything, and what's open is remembered (browser storage). "In the game now" lists an old game-id picture (`art/sprites/monsters`) only while a look still uses it.
- **Special looks:** "+ special look" gives a trait, variant or tier its own picture: `goblin.shaman`, `goblin.spellcaster:fire`, `troll.boss`. The game uses the most specific look that has a sprite (trait, then tier, then the monster); one without its own picture or size uses its monster's.
- **Library:** `art/library/{monsters,heroes,loot}/`, one picture per figure, built from Eric's `_library.zip` and his 2×2 sheets by `python tools/import_library.py "<Sprites folder>"` (run it again after adding sheets; it only adds; `--fresh` rebuilds it, but only before picks exist, since picks name these files). `tools/figures.py` does the cutting: a 2×2 grid is cut into its cells (and a cell that is itself a 2×2 grid of tiny critters again; a pair of boots stays one picture), other pictures along their empty gaps, and loose piles into their separate shapes. Quarters whose art runs across the cut (dragon_02, demon_01, hydra_01, mimic_boss_01) are joined back into one big picture. A figure cut from `goblin_01_c` is `goblin_01_c_1`..`_4`; figures keep their own pixel size (critters are 32px, most figures 64px), so set each look's size with the slider. The picker's ⊞ (split into quarters, `...@b`) is rarely needed now.
- The picker owns `assign.txt` now: `pack_sprites.py --from` no longer copies `assign.txt` from Eric's game folder. The picker's save route (`tools/dev_api.py`) only answers pages from the dev server itself.

## Names are the labels
- File name = the game's name for the thing: `crocodile.png`, `goblin-slinger.png`, `player.png`, terrain ids like `wet-floor.png`.
- Variants: `floor_01.png`, `floor_02.png`… (the game picks one per tile).
- To keep his own name on an image, Eric adds a line to `assign.txt`: `crocodile = white-croc`.

## Rules (the tool checks them)
- PNG, transparent background (terrain may be solid). A solid background stops the build.
- Square (otherwise padded: centred, feet at the bottom). 128×128 masters for creatures.
- **Creatures and the hero** are drawn 1.4× a tile, standing up out of their square with a soft shadow (`sprites.json` `actorLook`, Eric 2026-12-14), and are packed at **96px**; drawn back to front by row so the one in front overlaps. Each creature's feet land at `feetAt` of the tile's height (0.7), so the body rises into the row above; the shadow sits `aboveFeet` tiles above that point. `pack_sprites.py` finds where each image's feet end (the lowest pixel at least 25% opaque) and records it as `actors[id].feet`, so empty space under the feet in the art doesn't make a creature float.
- **Walls (rock)** are a dual-grid pieces sheet, not one image per square: `art/sprites/walls/cave.png` (Eric's `game\walls\cave.png`), 9 × 4 pieces of 64px, floor transparent. Each piece covers the point where 4 map squares meet; columns are the top two corners, rows the bottom two (`W` rock, `.` floor, `o` floor with rock right above it, where cliff drips hang). `cave_walls_03_pieces_guide.png` in Eric's `environments` folder labels every slot (green = cut from his sheet, yellow = pieced together by Claude, to repaint). The tool copies it to `app/assets/sprites/walls.png` and writes `sprites.json` `dualWalls` (layout + which quarters are solid); `dualWalls.rock` lists which terrain counts as rock (hand-set). In the game (`app/js/render/walls.js`) each quarter of a piece takes its own square's light and memory; the map edge counts as rock.
- Terrain and items use **64px cells** (a phone tile is at most 64 real pixels): bigger images are averaged down, smaller ones scaled up by whole pixels.

## Updating ("sprites updated")
1. Stage Eric's `game\` folder from his PC.
2. `python3 tools/pack_sprites.py --from "<staged game folder>"`: copies it into `art/sprites`, checks, builds `app/assets/sprites/{actors,terrain,items}.png`, rewrites the mapping in `app/data/sprites.json` (other settings kept), and lists what still has no sprite.
3. Bump the version, stamp, check, push.

## In the game
- ☰ menu → **Display: ASCII / Sprites** (key `V` on desktop). Default ASCII (`config.settings.defaults.display`). The art only downloads when a player picks Sprites.
- Anything without a sprite falls back to its ASCII glyph (on a floor tile for terrain).
- `data/sprites.json` `enabled: false` removes the option and leaves the art out of the zip.

## Treasure (v0.18.20)
- Gold piles: `art/sprites/items/gold-<look>.png` (coins, pile, sack, sacks, large-sack, open-chest, hoard), cut from Eric's `treasure.png`.
- Chests: `art/sprites/terrain/chest-<type>.png` (crate, small, rusted, wooden, copper, iron, silver, gold, dragon). Types and odds: `app/data/treasure.json`.
- A Mimic wakes as `mimic.<chest>` (assign.txt), e.g. `mimic.iron`; the packer knows these names from treasure.json.

## Loot (v0.19.2)
- Items: `art/sprites/items/<item id>.png`, cut from Eric's `loot` sheets (4×4 of 64px): every weapon and armor piece, healing potion, scrolls, Oil Flask, keys.
- Unidentified magic items show their **appearance**, not their id: `potion.<color>` (murky, bubbling, amber, violet, silvery, crimson), `wand.<wood>` and `staff.<material>`, `ring.<material>`, `amulet.<material>` (the names in `config.json` `identification`). The renderer draws the appearance picture, else the item id's, else the glyph.
- Still a glyph: bow, torches, lanterns, ammo.
- Bones (from `bones_02.png`): `terrain/bone-pile_01..06` (new terrain `bone-pile`, walk over; 6–9 round the Necromancer's pit, `bosses.json` `lair.decor`) and `terrain/nest_01..03` for rat nests. Both are in `dualWalls.inFront`.

## Water (v0.19.3, Eric 2026-12-15)
- Pictures: `art/sprites/water/<name>.png` (pale, teal, blue, dark), cut from Eric's `environments\water.png` with the 1-pixel frame trimmed (52x52). They stay at their own pixel size and are drawn at the floor's pixel density, running across squares rather than repeating per square. Packed into `app/assets/sprites/water.png`.
- Each water square is the cave floor with water over it. `sprites.json` `water.stops`, by terrain `waterDepth`: foot pale 35%, knee blue 55%, waist blue 75%, chest half blue half dark 90%, deep dark 100% (the floor shows 100% minus that). Teal isn't used (its wave line and rock repeat as stripes).
- Depth blends from square centre to square centre; deep squares (`solidFrom` 5) stay fully dark all over so you can see where you can't wade. `water.terrain` lists the squares drawn this way; a sinkhole or waterfall keeps its own look but counts as deep for the water beside it.
- Code: `app/js/render/water.js` (builds the floor's water once, rebuilt only if the water changes). ASCII mode keeps the stacked ~.

## Webs (v0.19.5, from Eric's `webs_02.png`)
- Web squares: `terrain/web_01..04` (round webs and a tangle, picked per square). A web with rock above and to one side is a corner web (`web.corner-nw`, `web.corner-ne`); with rock only above, the hanging drape (`web.drape`). The rule is `sprites.json` `terrainByWalls`.
- `terrain/egg-sac` (the sack) and `terrain/cocoon_01..03`: terrain `cocoon`, 3–5 in the Brood Mother's lair (`bosses.json` `lair.decor`, Claude's count) and 1–2 in spider lairs (`homes.json`). Since v0.19.6 they block the way and are cut open like barrels (see status.md).
- The web shot in flight: `items/fx.web` (the long diagonal strand), turned to face the way it flies (`sprites.json` `fxLooks`: angle, size). `items/fx.web-ball` is packed too: put it in `fxLooks.web.look` for the ball.
- Held in a web: `items/fx.webbed` (the thick splat) over the creature (`sprites.json` `heldLooks`: size, lift, alpha). ASCII keeps the drawn web.
- Not used: the rest of webs_02 (webbed chest), and `webs_01.png` (Eric: wrong angle/perspective for the game).

## Floor and wet floor (v0.19.6, Eric 2026-12-15)
- Floor pictures are weighted: `sprites.json` `variantWeights.floor` [70, 7.5, 7.5, 7.5, 7.5] by variant number, so the plain tile (`floor_01`) is about 70% and the others turn up now and then (the even split of the other 30% is Claude's). Any thing with variants can get weights the same way.
- Wet floor (the ring the game puts round water: fire stops there, lightning runs through it) is drawn as plain floor (`sprites.json` `drawAs`), not the puddle picture round every pool. For puddles later: add `terrain/wet-floor_01...` pictures, remove `wet-floor` from `drawAs`, and give them weights if some should be rarer.

## The Blob (v0.19.7, Eric 2026-12-15)
- Core: `blob = library/monsters/slime_01_d_4` (assign.txt; the yellow maw), drawn bigger (`sprites.json` `actorFit.blob.size` 1.3, about 1.8x a square).
- Ooze cells, Sprites mode: each cell is its own slime, one of three pictures (`ooze-cell` = slime_01_c_3, `ooze-cell.2` = slime_01_c_4, `ooze-cell.3` = slime_01_d_3 in assign.txt), the fourth of that set (d_4) kept for the core (Eric 2026-12-15, after a mockup). `sprites.json` `actorVariants` lists a creature's extra pictures (any creature can have them; the packer accepts the names and the picker shows them as "Look 2"...); each creature keeps the one picked from its id (`sprites.js` variantFor). Swallowed items are hidden under the cells in this mode.
- Ooze cells, ASCII mode (and Sprites mode if the cell pictures are missing): one soft amber mass (`app/js/render/mass.js`; `visuals.json` `actors.ooze-cell`: color, rimColor, alpha, edge, rim, massWith): the slime blends from square to square with a soft rounded edge and a lighter rim, never spilling past its own squares, and runs under the core (massWith). See-through, so the items it swallowed show. Rebuilt whenever the Blob grows or loses cells.

## Traps (v0.19.9, Eric 2026-12-16)

From Eric's environments/traps_01.png (4×4, 64px). A known trap with a picture lies on the floor in Sprites mode (terrain `trap.<id>`, drawn with the floor so wall rims stay over it; renderer.js drawTrapSprite); without one it keeps its glyph. The packer accepts `trap.<id>` for every trap in traps.json.

- `trap.snare` = the net (row 4, 4th; Eric: the Snare uses the net picture)
- `trap.tripwire` = trip wire (row 1, 2nd)
- `trap.spiked-pit` = the wooden pit (row 4, 1st; Eric: wooden everywhere)
- `trap.swinging-log` = the log trap (row 4, 2nd)
- `trap.drain-grate` and the `gas-vent` terrain = the round grate (row 3, 1st); gas-vent is in dualWalls.inFront so floor shows round it
- Not used yet (new traps to design): bear trap, switches (ready/activated), floor buttons (ready/activated), dart launcher, arrow and dart, gas cloud, spike holes and spikes (activated), metal spike pit.
- Chest traps keep their red corner mark. Loose ceiling and sinkhole keep their glyphs.

## Plants, stairs, rocks and the bow (v0.19.10–v0.19.12)
- **plants_glowing_01** (Eric's environments folder): rows 1–3 are `glowing-fungus_01…24` (drawn over floor); row 4's grass is `grass_01…05`, drawn as decoration on the wet ring round water (`sprites.json` `decor`). The 3 crystals are cut but unused.
- **stairs_01**: 4 rows of 4. Row 1 rough cave rock = `stairs.cave_01…04`, row 2 wooden = `stairs.wood_01…04`, each centred on a 64 px square. Which dungeon uses which: `sprites.json` `terrainByDungeon` (Black Warren cave; Test Mine wooden, also for its mine shaft; the way out uses the same stairs). Rows 3–4 (dark and pale stone) wait for built dungeons.
- **rocks.png** (rocks, rubble, blast marks, sinkholes): row 1 rocks (the tall one = `pillar`; the others unused), row 2 rubble (1st = `trap.rockfall`, 2nd = `rubble_01`, 3rd–4th = `lair-seal_01…02`), row 3 blast marks = `scorched-floor_01…04`, row 4 holes (1st = `trap.sinkhole`, 4th = `sinkhole`; the 2nd and 3rd unused).
- **weapons_bow**: row 2, 1st = `bow`. weapons_crossbow is unused (the crossbow already had a picture).
- **oil.png** (oil pools, torches, lanterns): row 1 pools 2nd–4th = `oil_01…03` (drawn over floor; the smallest is unused), row 2 = `small-torch.lit`, `small-torch`, `large-torch.lit`, `large-torch` (the `.lit` picture is used for a torch left burning on the floor, renderer itemSprite), row 3 = `lantern`, `bullseye-lantern` (the two fancier lanterns are unused).

## Effects (v0.19.13–)
- **Source:** Eric's FX sheets (`Desktop\Sprites\Dungeons of Drakmeir\FX`: spells_large, spells_small) and the **Brackeys VFX bundle** (`G:\GameDev\Assets\Art\Particles\brackeys_vfx_bundle`), CC0. Its parts: particle textures by Picster and Kenney, flipbooks by Thomas Iché (Unity), pre-drawn pixel sheets by CodeManu. Only the pictures used are copied into the game.
- **Strips:** `art/sprites/fx/<name>.png`, a row of square frames, left to right; `tools/pack_sprites.py` copies each to `app/assets/sprites/fx-<name>.png` and lists it in `sprites.json` `fxStrips`. How each plays: `visuals.json` `fx`. Code: `app/js/render/fx-anims.js`.
- **blood** (phase 1): CodeManu's `predrawn/blood_impact_6x5.png`, frames 1–23 (the empty ones dropped), each 69 px, the impact point centred. Plays where a creature is hit by a blow (a lunge or a shot), turned to fly on past it; recoloured by material (`visuals.json` `fx.blood.looks`: flesh red, ooze green, the risen bone dust).
- **Blood stains:** no art of their own: frame 12 of the blood strip (its scattered drops), laid on the floor at the spray's angle in the creature's colour, darkened, fading over 40 turns (`visuals.json` `fx.blood.stain`). Kept by the renderer only (not in the game state or save codes); cleared on a new floor.
- **Fire:** `art/sprites/fx/fire.png`, five 32px frames cut from Eric's `FX/spells_small.png` top row (columns 2, 4, 6, 3, 7: tall flames, wide blaze, wall of fire, sparse flames, dying fire). Stills, made to flicker in code (render/fx-fire.js: mirrored and stretched at `fx.fire.fps`); a half fire uses the sparse flames, a fire's last turn the dying one. Embers and smoke are drawn (no art), from burning squares, embers and campfires/braziers (`visuals.json` `fx.fire`). ASCII keeps the ^ glyph.
- **Spells and missiles:** pictures in `art/sprites/items/fx.*.png` (64px), cut from Eric's `FX/spells_large.png` (4x4 at 64px) unless said: `fx.fire-bolt` (row 0 col 3, the fire comet), `fx.frost-bolt` (row 2 col 3, the blue comet), `fx.death-bolt` (spells_small row 6 col 0, the purple vortex, doubled), `fx.lightning-burst` (row 1 col 1), `fx.ice-crystals` (row 1 col 2), `fx.ice-burst` (row 1 col 3), `fx.death-burst` (row 3 col 0, the skull vortex). `art/sprites/fx/explosion.png`: the CC0 Brackeys bundle's `explosion_6x5` (26 frames with something in them, shrunk to 72px). Which picture each kind uses: `sprites.json` `fxLooks` (in flight), `fxHits` (where it lands), `fxAreas` (a caster's big spell); timing and the lightning's look: `visuals.json` `fx` (render/fx-missiles.js). Lightning is drawn (a jagged bolt), arrows are drawn lines, a thrown flask is its own picture spinning.
- **Traps going off:** `sprites.json` `fxTraps` (render/fx-traps.js), a list of parts per trap. Pictures from Eric's `environments/traps_01.png` (64px): `fx.gas-puff` (row 2 col 1), `fx.spikes` (row 2 col 3), `fx.log` (row 3 col 1); `fx.stone` for falling rocks. Strips from the CC0 Brackeys bundle: `fx/snap.png` (`impact_white_6x4`, really laid out 6x5; 14 frames) and `fx/big-hit.png` (`big_hit_6x5`, 11 frames), 64px. Dust and alarm rings are drawn.
