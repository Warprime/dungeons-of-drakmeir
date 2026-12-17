# Dungeons of Drakmeir — rules for anyone writing code here

## Start here
Read `docs/status.md` first (where things stand, Eric's decisions, what's next), and update it at the end of a session.

## Layout
- `app/` is the shippable game folder. **Only this folder is uploaded to Rool or Pixel Crown.** Everything in it becomes public.
- `docs/` holds design docs. Never copy them into `app/`.
- `tools/` holds the dev harness and checks. Never shipped.

## Design rules (Eric)
- **No hardcoding.** All game data (stats, costs, text) lives in `app/data/*.json`. Code reads data; balance changes are JSON edits.
- **Small files.** Target 500–1000 lines; warning at 1000–1500; must split at 1500.
- **Event-driven.** Systems talk through `EventBus` (`app/js/core/event-bus.js`), not direct references.
- **Plan before building.** Large features: research, present a plan, wait for confirmation. Work in phases, with a test after each.
- **Stop and ask** for any design data (stats, costs, formulas) that isn't in the docs. Never invent balance values.
- **Determinism.** All randomness goes through the seeded RNG (`app/js/core/rng.js`), never `Math.random`. Every player action is a recorded command. Game logic (`js/game`, `js/core`) must compute the same in every browser, because the server replays leaderboard runs (docs/replay-check-plan.md): use `js/core/exact-math.js` instead of `Math.hypot/atan2/sin/cos/pow` and `**`, and never `localeCompare` or other language-dependent calls. `check_sandbox.py` enforces this.

## Art
See `docs/art-pipeline.md`. One image per thing in `art/sprites/` (named by game id); `python3 tools/pack_sprites.py` builds `app/assets/sprites/` and the mapping in `app/data/sprites.json`. Never hand-edit those.

## Sandbox rules
See `docs/rool-sandbox-rules.md`. Before every commit, run:
```
python3 tools/check_sandbox.py
```

## Versions (do this on every push that players will see)
Bump `version` in `app/data/config.json`, then run `python3 tools/stamp_version.py`. It adds `?v=<version>`
to every module import and to the files in `index.html`, so browsers can't mix old and new files after an
update (that hangs the game, and phones can't hard-refresh). New imports must use relative paths ending in `.js`.
Never push a change to `app/` without a bump: the leaderboard replay checker finds a run's game code by its version number.

## Releasing
`python3 tools/package.py` checks everything and builds `dist/<slug>.zip` (see README). Never hand over `app/` any other way.
Bump `config.save.version` when a change would break old save codes; installed copies keep old builds.

## Local testing
```
python3 tools/serve.py          # then open http://localhost:8000/tools/harness.html
```
The harness loads `app/` in an iframe with `sandbox="allow-scripts"` (origin `null`), the same as Rool.

**Test Arena** (`arena.bat`, or `http://localhost:8000/tools/arena.html`): jump straight to any boss's lair, spawn any
monster at any tier with any trait, set the hero's level and gear, god mode, and play any visual effect
(bolts, big spells, thrown things, blood, fire) at any square, in slow motion if wanted. It drives the game through
`window.__drakmeirGame.dev` (`app/js/game/dev-tools.js`); nothing in the game calls those.

**Boss check** (run after any change to monsters, bosses, homes or floors; ~15 s):
```
node tools/check_bosses.mjs            # every boss, 5 seeds: floors build, lair reachable, court there, 80 turns without a crash
node tools/check_bosses.mjs goblin-warlord --seeds 20
```
