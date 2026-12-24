# Readability plan (Eric approved 2026-12-24)

Eric finds the art hard to look at. Measured cause: **monsters are darker than the floor they stand on.**
Average luminance (0–255): monsters 44–52 (wolfkin, ratmen, kobold, undead, bear man); plain floor 75–84;
mine floor 48–49. Saturation is low everywhere (10–27). Then the light darkens actors further
(`visuals.light.actorMinBrightness` 0.25; sprites.js drawShaded paints black at 1 - light).
The dark outlines are not the problem; they are what keeps sprites readable.

Mockups: `art/pixellab-tests/readability_mockup.png` (row C is the target look) and
`art/pixellab-tests/scaling_blur_demo.png`.

Eric plays on **PC mostly, phone for testing**. All of this is render-time: no art is repainted.
Every number goes in `visuals.json` so Eric can tune by eye; the mockup values are starting points, his call.

## Phase 1: floor down, actors up (Sprites mode only)
- Floor/terrain tiles drawn darker and a little less colourful (mockup: brightness x0.6, colour x0.8).
  Walls likely need the same so the floor isn't the brightest thing on screen; check in game.
- Creatures (and the hero) drawn with lifted midtones and a little more colour (mockup: gamma 0.72,
  colour x1.25). Do it once per sprite when the sheet loads (a processed copy of actors.png), not per frame.
- Items: try both ways; loot probably wants the lift too, so it reads on the floor.
- Lighting: actors may need a higher floor than 0.25 once the floor is darker. Keep the dark mood —
  the light should still fall off; creatures at the edge should still read as shapes.
- A toggle (config, or the existing settings) to flip old/new for side-by-side judging.

**Phase 1 built (2026-12-24, not yet pushed):** `visuals.json` "readability" (looks per sheet + 'floor' for
`floorTerrain`); sprites.js bakes an adjusted copy of each listed sheet once at load (lift = screen blend, darken =
black over, saturate = canvas filter where supported; no pixel readback, so the sandbox is fine). Setting
`clearLook` (default on), **'B'** flips it for comparing. Screenshots from headless Edge:
`art/pixellab-tests/clear_look_caves.png`, `clear_look_sewers.png`. Open for Eric: the sewer walls are still the
brightest thing on screen (darken 0.3; try more); no menu entry yet (only 'B'); phone untested.

## Phase 2: crisp scaling
64 px art stays crisp only at whole-number device scales. Today: desktop tile 64 CSS px -> blurred at
Windows 125%/150% (80/96 device px); touch tile 32 CSS px -> 96 device px on a 3x phone (1.5x, blurred).
Fix: choose the on-screen tile so `tile * dpr` is a whole multiple of 64 (nearest to the current size),
e.g. 125% -> 51.2 CSS px (64 device) or 102.4 (128); 3x phone -> 21.3 CSS (64 device, small) or 42.7 (128,
fewer squares on screen).

**Phase 2 built (2026-12-24, not yet pushed).** Eric: bigger, not smaller (phones were zoomed out too far; his PC is
at 100%). visuals.json `tileSize.crisp` / `art` 64: renderer.js picks the square once at start, rounded UP to the next
whole multiple of 64 screen pixels (3x phone 32 -> 42.7, 2.625x phone -> 48.8, Windows 125% -> 102.4, 150% -> 85.3;
100% and 2x keep 64 / 32). Camera origin rounded to screen pixels. A browser zoom after start keeps the size (works,
not crisp). Creatures can't be crisp (1.4x a square, per-look sizes from the Sprite Picker), but they were resized
twice: pack_sprites.py stretched 64px art to 96 unevenly (pixel columns 1,2,1,2 wide). Actors now pack at 128 (64px
art doubled evenly, 128px bosses 1:1), so the only resize left is one smooth one on screen.
Screenshots (headless Edge): `art/pixellab-tests/crisp_phone_3x.png`, `crisp_pc_125.png`. Not yet on Eric's phone;
2x phones keep 32px squares (raise tileSize.touch if those feel too far out too).

## Check
- Edge, PC at 100% and at 125% Windows scaling; Eric's phone.
- Every dungeon's floor set (plain, mine, sewer, tomb) and water/webs/fire still look right.
- ASCII mode untouched.
