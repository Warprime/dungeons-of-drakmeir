# Dungeons of Drakmeir — rules for anyone writing code here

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
- **Determinism.** All randomness goes through the seeded RNG (`app/js/core/rng.js`), never `Math.random`. Every player action is a recorded command.

## Sandbox rules
See `docs/rool-sandbox-rules.md`. Before every commit, run:
```
python3 tools/check_sandbox.py
```

## Releasing
`python3 tools/package.py` checks everything and builds `dist/<slug>.zip` (see README). Never hand over `app/` any other way.
Bump `config.save.version` when a change would break old save codes; installed copies keep old builds.

## Local testing
```
python3 tools/serve.py          # then open http://localhost:8000/tools/harness.html
```
The harness loads `app/` in an iframe with `sandbox="allow-scripts"` (origin `null`), the same as Rool.
