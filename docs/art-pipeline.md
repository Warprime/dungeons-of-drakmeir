# Art pipeline (agreed with Eric 2026-12-14)

**One image per thing, named by what it is. A tool builds the game's sheets.**

## Where art lives
- **Eric's PC:** `C:\Users\Owner\Desktop\Sprites\Dungeons of Drakmeir\game\` is the finished art the game uses. Everything else in the Sprites folder is source material (the generated 2×2 sheets).
  - `monsters\`, `heroes\`, `items\`, `terrain\`: one PNG per thing.
  - `_library.zip`: every sprite cut out of the old sheets (`<sheet>_a/b/c/d.png`). The game ignores it; move an image out and rename it to use it.
  - `assign.txt`, `README.txt` (the rules below, for Eric).
- **Repo:** `art/sprites/` mirrors those four folders and `assign.txt` (masters, never shipped). `app/assets/sprites/` holds only the packed sheets the tool builds.

## Names are the labels
- File name = the game's name for the thing: `crocodile.png`, `goblin-slinger.png`, `player.png`, terrain ids like `wet-floor.png`.
- Variants: `floor_01.png`, `floor_02.png`… (the game picks one per tile).
- To keep his own name on an image, Eric adds a line to `assign.txt`: `crocodile = white-croc`.

## Rules (the tool checks them)
- PNG, transparent background (terrain may be solid). A solid background stops the build.
- Square (otherwise padded: centred, feet at the bottom). 128×128 masters for creatures.
- **Creatures and the hero** are drawn 1.4× a tile, standing up out of their square with a soft shadow (`sprites.json` `actorLook`, Eric 2026-12-14), and are packed at **96px**; drawn back to front by row so the one in front overlaps. Each creature's feet land at `feetAt` of the tile's height (0.7), so the body rises into the row above; the shadow sits `aboveFeet` tiles above that point. `pack_sprites.py` finds where each image's feet end (the lowest pixel at least 25% opaque) and records it as `actors[id].feet`, so empty space under the feet in the art doesn't make a creature float.
- Terrain and items use **64px cells** (a phone tile is at most 64 real pixels): bigger images are averaged down, smaller ones scaled up by whole pixels.

## Updating ("sprites updated")
1. Stage Eric's `game\` folder from his PC.
2. `python3 tools/pack_sprites.py --from "<staged game folder>"`: copies it into `art/sprites`, checks, builds `app/assets/sprites/{actors,terrain,items}.png`, rewrites the mapping in `app/data/sprites.json` (other settings kept), and lists what still has no sprite.
3. Bump the version, stamp, check, push.

## In the game
- ☰ menu → **Display: ASCII / Sprites** (key `V` on desktop). Default ASCII (`config.settings.defaults.display`). The art only downloads when a player picks Sprites.
- Anything without a sprite falls back to its ASCII glyph (on a floor tile for terrain).
- `data/sprites.json` `enabled: false` removes the option and leaves the art out of the zip.
