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

## Shipping
Upload the contents of `app/` only. Run `python3 tools/check_sandbox.py` first.
