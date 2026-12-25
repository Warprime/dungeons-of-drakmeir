# Soft water, soft darkness, wall shadows (plan, 2026-12-24)

Eric wants three looks. **All three are drawing only** (`app/js/render/`, `app/data/visuals.json`,
`app/data/sprites.json`): nothing in `js/game` or `js/core` changes, so floors, light values, what the player
can see, saves and leaderboard replays stay the same (`check_live` must stay "unchanged"). Sprites mode only;
ASCII untouched. Every number below is a starting value for Eric to judge in game, kept in data.

Two tracks can run at once: **Track A (water)** lives in `render/water.js`; **Track B (darkness, then
shadows)** lives in `render/map-layer.js` and a new `render/light-layer.js`. They meet only where
map-layer.js calls `water.drawAt` (Track A may change that call; tell Track B).

---

## Track A — water that fades out, and wet floor as faint water

**Today** (`render/water.js` build): depth blends smoothly from square centre to square centre, but a pixel
is only drawn on a square that is itself water (`if (own < 1) continue`), so the water stops dead at the
square edge where it meets floor. Wet floor (`terrain.json` waterDepth 0, the ring round water) is drawn as
plain floor (`sprites.json` drawAs).

**Change**
1. **Wet floor = very faint water.** A stop for wet floor (depth 0.5 or its own `wet` stop) at
   **opacity 0.05** (Eric: 95% transparent), `pale` picture. Wet floor squares are drawn by water.js like the
   others (add `wet-floor` to `water.terrain`; keep `drawAs` so the floor under it is plain floor).
2. **Soft edges.** Water may spill past its own squares onto **floor-like neighbours** (floor, wet floor,
   bridges' undersides as today) and fade to nothing over `water.edgeFade` of a square (start **0.35**).
   Never onto rock/walls (the wall pieces cover the edge anyway; check that nothing pokes out under a wall).
   The bilinear depth already falls toward 0 at a floor neighbour; the edge fade lets it keep going past the
   square edge instead of being cut. Round, not square, corners: fade by distance to the nearest water pixel
   rather than per axis.
3. **Deep water** (`solidFrom` 5) stays square-edged inside, but its outer edge onto floor fades too (Eric to
   judge: deep water you can't wade reading clearly as deep was the reason it is square).
4. The built canvas grows by one square each side (bx-1 .. ex+1) so the spill has room; `drawAt` must draw
   the spill on non-water squares too (today map-layer only calls it for water squares — that call site in
   `map-layer.js` lines ~115 and ~154 is the one shared spot with Track B).

**Check:** caves (pools, wet ring), sewers (foul water: the foul tint must fade with it), the Blob's flooded
runs, bridges over water, a waterfall, sinkholes; ASCII unchanged; `check_live` unchanged.

---

## Track B1 — soft edges on never-seen darkness

**Today:** a square never seen isn't drawn at all (`seenAt` null): the black is the empty canvas, so the
explored area ends in hard square steps. The smooth light (`drawSmoothLight`) already blends darkness
between seen squares, and fills never-seen squares with their neighbours' darkness only so seen edges don't
fade — it deliberately doesn't darken into them.

**Change:** after the map is drawn, lay a **fog mask** over it: a low-resolution grid (several cells a
square, e.g. 4×4) of "seen / never seen", blurred and scaled up smoothly, drawn as black over the seen
squares near unseen ones. Result: the explored area's edge fades to black over `visuals.fog.fade` of a square
(start **0.5**) with rounded corners instead of steps. The fade eats into the edge squares of what you have
seen, never the other way (never-seen squares stay fully black — nothing hidden is revealed).
- Built into the map cache (rebuilt each turn already), so it costs nothing per frame.
- Walls: the dual-grid rock already has quarter-square pieces; the mask goes over them too.
- Creatures/items standing on an edge square: drawn after the map, so they'd sit on top of the fade. Fine
  for seen-now squares (they're lit); remembered items on an edge square get the same mask (check).
- Map view (`M`) and the floor-map frame: leave as they are unless Eric asks.

## Track B2 — wall shadows like The Heist (investigate, then build behind a setting)

**The Heist** (`pixel-crown-site/arcade/snake/js/rendering/effects-renderer.js`, `js/core/collision.js`):
rays from the light to every wall corner (±a hair) plus a regular sweep give a polygon of where the light
reaches; the light is a radial gradient clipped to that polygon, cut out of a darkness layer.

**Drakmeir today:** light is per square (`js/game/lighting.js`): each source lights the squares its
`visibleFrom` reaches, falling off by distance; the renderer shades each square (smooth light blends them).
A square is either lit or not, so a wall casts no shadow inside a room — the edge of the light follows
square steps.

**Plan (drawing only):** a new `render/light-layer.js`. For each light source on screen (the hero, carried
torches, ground lights, braziers, glowing fungus, magic items — the same list `collectSources` makes; the
renderer already has the state), build the Heist polygon against the **rock squares as rectangles** within
the source's reach, and draw its radial falloff into a light canvas; the darkness is then "full dark minus the
light canvas", replacing the per-square darkness **inside squares that are lit**. Remembered squares keep
today's flat memory darkness; never-seen squares stay black (B1 mask on top).
- **Never contradict the game:** the game decides what you can see (per square). Shadows only shape the
  light *within* squares the game lit; a creature on a square the game says you see is never drawn in full
  black. Rule: inside a visible square the light layer may darken to at most `visuals.shadows.minInSight`
  (start **0.35** brightness) — Eric to judge.
- **Colour:** each light's tint goes into the light canvas with its colour (torch amber, fungus teal), like
  the smooth light's tint today.
- **Cost:** a few dozen rays per light against nearby walls only; built once per turn into the cache, and
  during the light fade (`lightFadeMs`). Moving lights (a goblin's torch mid-slide) can use the turn's
  polygon. Measure on the phone.
- **Setting:** `visuals.shadows.on` + a key/menu toggle like the clear look, so Eric compares; off = today.
- **Step 1 is a prototype**: hero light only, in one cave floor, screenshots both ways. Eric decides before the
  rest (all sources, tint, fade).
- **Later, only if Eric wants it:** making the game itself use shadows (you can't see a goblin standing in a
  wall's shadow) is game logic — it changes light values, sight and every replay. Not in this plan.

**Art-shaped outlines (2026-12-24, Eric chose this after seeing a gap):** the rays first stopped at map
squares, but the dual-grid rock is drawn half a square off with rims hanging into floor squares, so the
light's edge and the drawn rock didn't meet. Now `tools/wall_casters.py` reads the packed wall sheets and
writes `data/wall-casters.json`: each piece's rock as an 8x8 grid. `light-layer.js` (`wallRects`,
`artOutline`) builds the blockers from the pieces actually drawn (`walls.pieceAt`), so light stops at the
rock as drawn; in `walls: "lit"` mode the shadow stays off the drawn rock (not the map's wall squares).
`visuals.shadows.artOutlines: false` goes back to squares. Cost: ~2 ms a light a turn (a fine grid, rays
stepped through it, corner rays only at real outline corners). Each light's outline is kept per floor and remade only when it moves or the squares round it change (fixed lights: once); the finished shadow layer is kept until the map changes, so the per-frame redraw while a fire fades only re-draws it. Shadows of all lights are combined per pixel (a blocked layer with one strip per light: soft edges stay exact where lights overlap; light amounts from tables), so a spot loses only the light that is blocked. At 4x slowed CPU (a phone, roughly): a shadow rebuild ~33 ms on average, ~75 ms the first time a floor's lights are seen; halving perSquare would cut it to about a quarter, with softer edges. **Run `python3 tools/wall_casters.py` after
repacking any wall sheet.** Eric liked it (2026-12-24): on by default (`settings.defaults.shadows`), with a "Wall shadows" switch in
the menu's settings (sprites builds) and H on a keyboard.

**Unexplored edge follows the light (2026-12-24, Eric):** never-seen squares bordering what you see, within a
light's reach, are drawn (terrain and walls only, lit by the shadow lights) under the fog, and the fog stays off
where a light's outline reaches them (out to its reach, kept to the hero's own rays: `drawReveal`). The game
still counts them unseen. `visuals.shadows.revealEdge: false` turns it off.

**Order in Track B:** B1 first (smaller, and B2 draws on top of it), then B2.

---

## Working together (3 sessions on `main`)
- The level-testing session, Track A and Track B all work on `main` in this repo. Commit only your own files
  (`git add <paths>`, never `git add app`); `git fetch` and rebase before pushing.
- **Don't push** until Eric has looked: each track ends with screenshots (headless Edge, both ways) and a
  local commit. One push for the lot, with one version bump, `check_sandbox`, `check_live` (must be
  unchanged) and `check_live --update` afterwards.
- Touching the same file: Track A owns `water.js` and the `water` block of sprites.json; Track B owns
  `map-layer.js`, `light-layer.js`, `visuals.json` fog/shadows. The water call sites in map-layer.js: Track A
  edits them and says so in its commit message.

## Open for Eric (defaults above until he says)
- Water edge fade width (0.35 square), whether deep water's edge fades too.
- Fog fade width (0.5 square).
- Shadows: how dark a shadow may get inside a square you can see (0.35).
