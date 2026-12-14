# Status and next steps (handoff note)

Keep this file current at the end of each work session: it's how a new session (claude.ai, or Claude Code in VS Code) picks up where the last one left off. The full boss plan with numbers is `docs/boss-plan.md`.

## Where things are (2026-12-14)
- **v0.18.5** on `main`. Live: https://warprime.github.io/dungeons-of-drakmeir/app/ (harness: `/tools/harness.html`, `?dungeon=test-mine` for the test mine). Save codes: version 6.
- Boss Plan phases 1–2 done: boss pools by water style (`app/data/bosses.json`, `app/js/game/boss-plan.js`), dungeon shaping, omens, lair texts; Troll (regen, no throw), Ogre (boulders), Crocodile (flooded: swims, hidden in deep water, drag bite, slow on land), Bear (dark den, groggy wake ZZZ/zz, hunts you; wolf packs above), Monstrous Gloomcrawler (flooded, rare: grows +2 max HP per body). Odds: Troll/Ogre/Bear ~25% each, Crocodile ~20%, Gloomcrawler ~5%.
- Art pipeline (`docs/art-pipeline.md`): one image per thing, named by game id; `tools/pack_sprites.py` builds the sheets. Menu option Display: ASCII / Sprites (default ASCII). Creatures draw 1.4x with a shadow; since v0.18.5 their feet land 0.7 down their square (`actorLook.feetAt`) with the shadow at the feet (`shadow.aboveFeet` 0.05), the body rising into the row above.

## Decisions on record (Eric)
- Half and Full Plate stay out of loot until bigger threats (dragons). Base Mimic stays beatable. Fortune amulet dropped. Curses come off freely; Identify names jewelry. Goblins stay goblins (no water rosters yet).
- Caves fully working before the Dauzger. Lizardmen/Frogmen wait for a swamp/jungle dungeon.
- Troll = regenerates; Ogre = throws boulders. Necromancer boss is a Goblin. Oil flasks: new thrown item; no fire spread through the Blob.
- Bears slow to wake (ZZZ/zz). If too weak: 25%/50%/75% strength with the Zs dropping each round.
- Art: single images named by game id; Eric must always be able to rename/label any image (file names + `art/sprites/assign.txt`). Characters: bigger + shadow (no outline).

## Next up
1. Eric playtests v0.18.5 (bosses, omens, Sprites mode, the new feet position).
2. Walls: Eric is making new wall tiles. `cave_walls_01` (Godot 3x3-minimal autotile, 12x4 of 128px) decodes cleanly and mocked up well; `cave_walls_02` is tall walls (128x256 pieces) and needs a row-by-row "tall wall" drawing mode. Autotiling isn't built yet.
3. Boss Plan phase 3: Goblin Warlord, Goblin Necromancer, Brood Mother (+ Spiderling). Phase 4: Oil flasks, then the Blob.
4. Parked: the Dauzger, the relic objective, Gnolls or Ratmen, a variants system, trait weights, Potion of Invisibility, the iOS check, the first Rool upload (recommended soon).
- Known gap: a Troll can again be shot from across deep water it can't cross.
- Known gap (Sprites): placement uses the bottom of each image, and some art has empty space under the feet (crocodile, glass ooze ~22% of the image, spider ~14%, rat/bear ~11%), so those stand higher than the hero and goblins. Fix: trim that art, or have `tools/pack_sprites.py` record each creature's feet line.

## Working notes
- Work moved from Claude Desktop to Claude Code in VS Code (2026-12-14). Run the game: double-click `run-game.bat`, or in VS Code press Ctrl+Shift+B (task "Run game" in `.vscode/tasks.json`; also tasks for the sandbox check and packaging). Both start `tools/serve.py` and open the harness.
- Before commits: `python3 tools/check_sandbox.py`. Player-visible pushes: bump `config.version`, `python3 tools/stamp_version.py`. `python3 tools/package.py` builds the Rool zip.
- Drive sheets: "Drakmeir — Items" (Jewelry, Levels & Perks tabs), "Drakmeir — Monster Behaviour".
- Eric delegates numbers ("pick a starting place"): always state them and keep them in data.
- Headless tests: load data like `tools/replay.mjs`; `createGame(data, dungeon).start({preset, mode:'free', seed})`; teleport to the stairs and send `{t:'descend'}`; clear `player.pendingPerks` or commands are ignored. `pickBoss(data, dungeon, seed)` finds a seed for a given boss. Browser: `python3 tools/serve.py` + Playwright; hooks `window.__drakmeirGame`, `__drakmeirBus`; setting `localStorage 'drakmeir.settings' {display:'sprites'}`.
- Eric's sprite folder: `C:\Users\Owner\Desktop\Sprites\Dungeons of Drakmeir\game\`.
