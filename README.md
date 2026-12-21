# Dungeons of Drakmeir

A short-run, turn-based roguelike for the browser and phones, where light is the core mechanic and the environment is a system. Built for Rool Apps and pixelcrowngames.com.

- Design: [`docs/concept.md`](docs/concept.md)
- Platform rules: [`docs/rool-sandbox-rules.md`](docs/rool-sandbox-rules.md)

© Pixel Crown Games

## Play / test online
- Game: https://warprime.github.io/dungeons-of-drakmeir/app/
- Rool-style sandbox test (phone + desktop sizes): https://warprime.github.io/dungeons-of-drakmeir/tools/harness.html

## Running locally (developers only)
Requires a copy of this repo on your computer and Python installed.
```
python3 tools/serve.py
```
Open http://localhost:8000/tools/harness.html. It runs the game inside the same sandbox Rool uses, at phone and desktop sizes.
Add `?dungeon=mines` (or `caves`, `sewers`) to play that dungeon instead of the daily pool's pick.

Dev pages (never shipped): `tools/floor-preview.html` draws every floor of a run, fully revealed (pick dungeon, seed, length);
`tools/lore-preview.html` rolls a dozen dungeon stories and names at once, for caverns or mines.

Player reports: the **Copy report** button (death/victory screens and the ☰ menu) copies the player's stats, equipment, nearby monsters, the last 40 log lines and a **replay code** (`REPLAY1.…`: the seed plus every action). Save the pasted report to a file and run `node tools/replay.mjs report.txt` to play the run back with the game's own code (`--from TURN` for the log from a turn on, `--turn TURN` for the state then, `--map TURN` for the floor around the player). The checkout must be at the same game version as the report.

Out-of-date players: the title screen shows the version of the code that is actually running (from its `?v=` stamp, `js/core/build.js`), not the data's. If cached old code meets newer data, a red banner says to reload, and Copy report's first line says OUT OF DATE.

## Shipping to Rool
1. `python3 tools/package.py` runs every pre-share check (sandbox rules, slug, icon 256², card 1200×630 < 1 MiB,
   `dynamic` matches the code, no stray files, no keys or local paths) and builds `dist/dungeons-of-drakmeir.zip`.
   It refuses to build if anything fails. Sprite sheets are left out while `data/sprites.json` has `enabled: false`.
2. Give the zip to Rool's assistant: it unpacks to `/rool-drive/Applications/dungeons-of-drakmeir/`,
   runs `rool-app bundle` (real size), then `rool-app share`.
3. **A share is public immediately and nobody reviews it.** Re-sharing replaces the app under the same link,
   but copies players already installed keep their old version, so bump `config.save.version` whenever
   old save codes would stop loading (old codes then get a clear message).
