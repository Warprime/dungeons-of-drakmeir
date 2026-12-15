# Status and next steps (handoff note)

Keep this file current at the end of each work session: it's how a new session (claude.ai, or Claude Code in VS Code) picks up where the last one left off. The full boss plan with numbers is `docs/boss-plan.md`.

## Where things are (2026-12-14)
- **v0.18.11** on `main`. Live: https://warprime.github.io/dungeons-of-drakmeir/app/ (harness: `/tools/harness.html`, `?dungeon=test-mine` for the test mine). Save codes: version 6.
- Archers (v0.18.11, Eric): a two-handed weapon (bow) sets a held torch/lantern down lit at your feet instead of packing it (`player-actions.js` equipItem). With a ranged weapon the fourth button is Fire, a menu of Throw rock / Fire (R / F on the keyboard); you can aim at any square, lit or dark. Aim previews trace with `seenOnly` (only seen creatures and remembered walls stop the line), so aiming into the dark reveals nothing.
- Boss Plan phases 1–2 done: boss pools by water style (`app/data/bosses.json`, `app/js/game/boss-plan.js`), dungeon shaping, omens, lair texts; Troll (regen, no throw), Ogre (boulders), Crocodile (flooded: swims, hidden in deep water, drag bite, slow on land), Bear (dark den, groggy wake ZZZ/zz, hunts you; wolf packs above), Monstrous Gloomcrawler (flooded, rare: grows +2 max HP per body). Odds: Troll/Ogre/Bear ~25% each, Crocodile ~20%, Gloomcrawler ~5%.
- Art pipeline (`docs/art-pipeline.md`): one image per thing, named by game id; `tools/pack_sprites.py` builds the sheets. Menu option Display: ASCII / Sprites (default ASCII). Creatures draw 1.4x with a shadow; since v0.18.5 their feet land 0.7 down their square (`actorLook.feetAt`) with the shadow at the feet (`shadow.aboveFeet` 0.05), the body rising into the row above. Since v0.18.6 `tools/pack_sprites.py` measures each creature's own feet line (`actors[id].feet`), so art with empty space under the feet stands level with the rest.

- Walls (v0.18.7): Sprites mode draws rock with Eric's cave_walls_03 as dual-grid pieces (`art/sprites/walls/cave.png`, `app/js/render/walls.js`, `sprites.json` `dualWalls`; see `docs/art-pipeline.md`). 18 of the 36 pieces are cut from his sheet, 17 pieced together by Claude as stand-ins (the yellow ones in `environments\cave_walls_03_pieces_guide.png`), 1 stays empty. The old per-square wall sprites are only a fallback now. The inspect outline (hover / long-press) is now drawn in the canvas under the creatures, not as an overlay on top of them.

- Sprite Picker (v0.18.8, `sprite-picker.bat`; see `docs/art-pipeline.md`): Eric picks each creature's image from his library (`art/library`, 1,304 single figures; Update library re-reads Eric's Sprites folder, Hide tucks broken ones away: `tools/import_library.py` cuts every sheet into one picture per figure and joins big creatures like dragon_02 back into one), gives traits/tiers their own look (e.g. Goblin Shaman), and sets each look's Size, Height, Shadow and Left/right (`sprites.json` `actorFit`; creatures are centred on their body, `actors[id].mid`). Risen creatures (Necromancer) use a `monster.risen` look, else are greyed out in Sprites mode too. The game looks sprites up by risen, trait, tier, then monster. 2×2 creatures (monsters.json `size: [2, 2]`, none yet) draw their sprite over the whole footprint (glyph if no sprite); picker: "preview as 2×2". v0.18.9: Eric's first picks and sizes (27 looks); Height moves only the creature (its shadow stays on the ground: the bat flies), Shadow height moves the shadow; Sprites mode lights with soft-light instead of a flat wash of the light's color (`visuals.light.spriteTintBlend`; the wash looked like fog); sheet URLs carry a content tag (`?h=`). After each picker Save, reload the game page (F5): a page left open can pair the old sprite list with the new sheet. Library: a sheet in Eric's Sprites folder replaces the zip's older copy (Update library).

## Decisions on record (Eric)
- Half and Full Plate stay out of loot until bigger threats (dragons). Base Mimic stays beatable. Fortune amulet dropped. Curses come off freely; Identify names jewelry. Goblins stay goblins (no water rosters yet).
- Caves fully working before the Dauzger. Lizardmen/Frogmen wait for a swamp/jungle dungeon.
- Troll = regenerates; Ogre = throws boulders. Necromancer boss is a Goblin. Oil flasks: new thrown item; no fire spread through the Blob.
- Bears slow to wake (ZZZ/zz). If too weak: 25%/50%/75% strength with the Zs dropping each round.
- Art: single images named by game id; Eric must always be able to rename/label any image (file names + `art/sprites/assign.txt`). Characters: bigger + shadow (no outline).

## Next up
1. Eric keeps picking sprites in the Sprite Picker and playtests v0.18.9.
2. Eric picks the 21 hero looks (Light/Medium/Heavy armor, alone or + Sword/Dagger/Spear/Bow/Axe/Mace; 17 done in v0.18.10) in the picker; built (`sprites.json` `heroLooks`, see `docs/art-pipeline.md`). Later idea (Eric): shields pasted over the hero picture.
3. Undead as a promotion trait (like Sneaky/Brutal; waiting on Eric): which abilities (healing hurts, no bleed, avoids light, never flees, regenerates unless burned, maybe rises again once unless burned: a new system), which monsters and tiers roll it. Its look then appears in the picker's "+ special look" by itself.
4. Boss Plan phase 3, starting with the Goblin Warlord (Claude to research and bring a plan first).
5. Walls: Eric repaints the yellow stand-in pieces on `environments\cave_walls_03_pieces.png` (keep the 9x4 layout, 64px, floor transparent), saves it as `game\walls\cave.png`, then "sprites updated". Most used stand-ins: the corners on diagonal steps (`Wo/o.` and `oW/.o`, ~10-20 a floor), then drips landing on rock. (Earlier sets: `cave_walls_01` Godot 3x3-minimal; `cave_walls_02` tall walls, would need a row-by-row drawing mode.)
6. Boss Plan phase 3 after the Warlord: Brood Mother (+ Spiderling), then Goblin Necromancer. Phase 4: Oil flasks, then the Blob.
7. Parked: the Dauzger, the relic objective, Gnolls or Ratmen, a variants system, trait weights, Potion of Invisibility, the iOS check, the first Rool upload (recommended soon).
- Known gap: a Troll can again be shot from across deep water it can't cross.

## Working notes
- Work moved from Claude Desktop to Claude Code in VS Code (2026-12-14). Run the game: double-click `run-game.bat`, or in VS Code press Ctrl+Shift+B (task "Run game" in `.vscode/tasks.json`; also tasks for the sandbox check and packaging). Both start `tools/serve.py` and open the harness.
- Before commits: `python3 tools/check_sandbox.py`. Player-visible pushes: bump `config.version`, `python3 tools/stamp_version.py`. `python3 tools/package.py` builds the Rool zip.
- Drive sheets: "Drakmeir — Items" (Jewelry, Levels & Perks tabs), "Drakmeir — Monster Behaviour".
- Eric delegates numbers ("pick a starting place"): always state them and keep them in data.
- Headless tests: load data like `tools/replay.mjs`; `createGame(data, dungeon).start({preset, mode:'free', seed})`; teleport to the stairs and send `{t:'descend'}`; clear `player.pendingPerks` or commands are ignored. `pickBoss(data, dungeon, seed)` finds a seed for a given boss. Browser: `python3 tools/serve.py` + Playwright; hooks `window.__drakmeirGame`, `__drakmeirBus`; setting `localStorage 'drakmeir.settings' {display:'sprites'}` (set it with Playwright's `add_init_script` before the page loads; reloading mid-boot can drop module requests and hang the page).
- Eric's sprite folder: `C:\Users\Owner\Desktop\Sprites\Dungeons of Drakmeir\game\`.
