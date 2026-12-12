# Dungeons of Drakmeir

A short-run, turn-based roguelike for the browser and phones, where light is the core mechanic and the environment is a system. Built for Rool Apps and pixelcrowngames.com.

- Design: [`docs/concept.md`](docs/concept.md)
- Platform rules: [`docs/rool-sandbox-rules.md`](docs/rool-sandbox-rules.md)

© Pixel Crown Games

## Running locally
```
python3 tools/serve.py
```
Open http://localhost:8000/tools/harness.html. It runs the game inside the same sandbox Rool uses, at phone and desktop sizes.

## Shipping
Upload the contents of `app/` only. Run `python3 tools/check_sandbox.py` first.
