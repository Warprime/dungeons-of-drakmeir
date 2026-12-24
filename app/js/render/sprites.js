// Sprite sheets: loading, lookup, and drawing a sprite lit/tinted like the tile it stands on.
// The map from game things to sheet cells is data/sprites.json; anything unmapped returns null
// and the renderer falls back to the ASCII glyph.

// look: visuals.json "readability" (docs/readability-plan.md): sheets (and the floor pictures) are drawn
// from an adjusted copy made once when the sheet loads: creatures lifted, floors darkened. setClear(false)
// draws the pictures as painted (the Clear look setting, 'B'), for comparing.
export function createSprites(spriteData, onLoad, look = null) {
  const images = new Map();
  let loaded = 0;
  let clear = true;
  const floorSet = new Set(look?.floorTerrain ?? []);
  const baked = new Map(); // 'sheet|key' -> adjusted canvas

  // An adjusted copy of a loaded sheet. lift: the picture screened over itself at that strength (brightens
  // the middle tones; black outlines and highlights barely move). darken: black over it at that strength.
  // saturate: more (>1) or less (<1) colour, where the browser has canvas filters (older Safari: skipped).
  // No pixels are read back, so it works in the sandbox, where the sheets count as another origin's.
  function bakedSheet(name, key) {
    const id = `${name}|${key}`;
    if (baked.has(id)) return baked.get(id);
    const img = images.get(name);
    const a = look.looks[key];
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    if (a.saturate && a.saturate !== 1 && 'filter' in g) g.filter = `saturate(${a.saturate})`;
    g.drawImage(img, 0, 0);
    g.filter = 'none';
    if (a.lift) {
      const copy = document.createElement('canvas');
      copy.width = c.width; copy.height = c.height;
      copy.getContext('2d').drawImage(c, 0, 0);
      g.globalCompositeOperation = 'screen';
      g.globalAlpha = a.lift;
      g.drawImage(copy, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'destination-in'; // screen grows soft edges; keep the painted shape
      g.drawImage(img, 0, 0);
    }
    if (a.darken) {
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = a.darken;
      g.fillStyle = '#000';
      g.fillRect(0, 0, c.width, c.height);
    }
    baked.set(id, c);
    return c;
  }
  // Sheets download only once the player picks Sprites in the menu (load()), so ASCII players
  // never fetch the art. data/sprites.json "enabled": false hides the option and the art entirely.
  const sheets = spriteData?.enabled ? spriteData.sheets ?? {} : {};

  function load() {
    if (images.size) return;
    for (const [name, sheet] of Object.entries(sheets)) {
      const img = new Image();
      img.onload = () => { loaded += 1; onLoad(); };
      img.src = sheet.file;
      images.set(name, img);
    }
  }

  const ready = (name) => images.get(name)?.complete && images.get(name).naturalWidth > 0;

  // Source rectangle for a { sheet, col, row } reference. key: which readability look to draw it with
  // (the sheet's own, or 'floor' for floor pictures); none set for it: the picture as painted.
  function source(ref, key = ref.sheet) {
    const sheet = spriteData.sheets[ref.sheet];
    if (!sheet || !ready(ref.sheet)) return null;
    const step = sheet.cell + (sheet.spacing ?? 0);
    const img = clear && look?.on && look.looks?.[key] ? bakedSheet(ref.sheet, key) : images.get(ref.sheet);
    return { img, sx: ref.col * step, sy: ref.row * step, size: sheet.cell };
  }

  // Deterministic variant per tile so the floor doesn't shimmer as you move. weights (sprites.json
  // variantWeights, by variant number _01, _02...): how often each is used; missing ones count 1.
  // A number in [0, 1) fixed by (x, y), mixed so the picks don't line up in rows.
  function roll(x, y) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function pickVariant(list, x, y, weights) {
    if (!list?.length) return null;
    const u = roll(x, y);
    const w = list.map((_, i) => weights?.[i] ?? 1);
    let r = u * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) { r -= w[i]; if (r < 0) return list[i]; }
    return list[list.length - 1];
  }

  // One scratch canvas per size: resizing a single shared one right after it was drawn from (the hero,
  // then a net over him at another size) could wipe the hero from the frame, and reallocated it every draw.
  const scratch = new Map();
  function scratchCanvas(size) {
    let c = scratch.get(size);
    if (!c) {
      if (scratch.size > 32) scratch.clear(); // zooming makes new sizes; don't keep them all
      c = document.createElement('canvas');
      c.width = size; c.height = size;
      scratch.set(size, c);
    }
    return c;
  }

  // Draws src into ctx at (px, py, w, h) in CSS pixels, darkened to `light` and tinted with `rgb`:
  // blend 'multiply' colors it like colored light; 'source-over' washes the color over it (the risen's grey).
  // Actors use a scratch canvas so only the sprite's own pixels are shaded, not the floor under it.
  // A creature's outline (the creature under the mouse, Diablo-style): its shape filled with color,
  // drawn `width` css pixels out each way, under the picture itself.
  // Puts a finished scratch picture on screen. A squashed one (w != h: a step, a hit) is drawn
  // smoothed, so no row of pixels doubles up and slides through it. breathe { cut, up } (render/
  // squish.js): the part above cut (0-1 down the picture) is drawn up whole screen pixels and the
  // rows at the cut fill the gap, so a creature breathes without being resized (Eric 2026-12-23).
  function blit(ctx, c, devW, px, py, w, h, dpr, breathe) {
    const was = ctx.imageSmoothingEnabled;
    if (Math.abs(w - h) > 0.01) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; }
    const up = breathe ? Math.min(breathe.up, Math.round(breathe.cut * devW)) : 0;
    if (!up) ctx.drawImage(c, 0, 0, devW, devW, px, py, w, h);
    else {
      const cut = Math.round(breathe.cut * devW);
      const k = h / devW; // css pixels per scratch row
      ctx.drawImage(c, 0, cut - up, devW, devW - cut + up, px, py + (cut - up) * k, w, (devW - cut + up) * k); // legs, in place
      ctx.drawImage(c, 0, 0, devW, cut, px, py - up / dpr, w, cut * k); // the body above, raised
    }
    ctx.imageSmoothingEnabled = was;
  }

  function drawOutline(ctx, src, px, py, w, h, color, width, dpr, breathe = null) {
    const devW = Math.max(1, Math.round(w * dpr));
    const c = scratchCanvas(devW);
    const g = c.getContext('2d');
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, devW, devW);
    g.imageSmoothingEnabled = devW % src.size !== 0 && src.size % devW !== 0;
    g.drawImage(src.img, src.sx, src.sy, src.size, src.size, 0, 0, devW, devW);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, devW, devW);
    for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      blit(ctx, c, devW, px + ox * width, py + oy * width, w, h, dpr, breathe);
    }
  }

  function drawShaded(ctx, src, px, py, w, h, light, rgb, tintAmount, dpr, blend = 'source-over', breathe = null) {
    const devW = Math.max(1, Math.round(w * dpr));
    const c = scratchCanvas(devW);
    const g = c.getContext('2d');
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, devW, devW);
    g.imageSmoothingEnabled = devW % src.size !== 0 && src.size % devW !== 0;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src.img, src.sx, src.sy, src.size, src.size, 0, 0, devW, devW);
    g.globalCompositeOperation = 'source-atop';
    if (rgb && tintAmount > 0) {
      g.globalAlpha = tintAmount;
      g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      if (blend === 'source-over') g.fillRect(0, 0, devW, devW);
      else { // multiply paints the empty pixels too: tint, then cut back to the sprite's own shape
        g.globalCompositeOperation = blend;
        g.fillRect(0, 0, devW, devW);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(src.img, src.sx, src.sy, src.size, src.size, 0, 0, devW, devW);
        g.globalCompositeOperation = 'source-atop';
      }
    }
    if (light < 1) {
      g.globalAlpha = 1 - light;
      g.fillStyle = '#000';
      g.fillRect(0, 0, devW, devW);
    }
    g.globalAlpha = 1;
    blit(ctx, c, devW, px, py, w, h, dpr, breathe);
  }

  // A creature's picture turned to stone (the Basilisk's statues): its colour taken out, then
  // lightened toward stone (visuals.json terrain.statue: stone colour, lift = how much), then shaded.
  function drawStone(ctx, src, px, py, w, h, light, rgb, lift, dpr) {
    const devW = Math.max(1, Math.round(w * dpr));
    const c = scratchCanvas(devW);
    const g = c.getContext('2d');
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, devW, devW);
    g.imageSmoothingEnabled = devW % src.size !== 0 && src.size % devW !== 0;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src.img, src.sx, src.sy, src.size, src.size, 0, 0, devW, devW);
    g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
    g.globalCompositeOperation = 'color'; // the stone's hue, the picture's own light and dark
    g.fillRect(0, 0, devW, devW);
    g.globalCompositeOperation = 'destination-in'; // 'color' paints the empty pixels too: cut back to the shape
    g.drawImage(src.img, src.sx, src.sy, src.size, src.size, 0, 0, devW, devW);
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = lift;
    g.fillRect(0, 0, devW, devW); // lighter than the undead grey
    if (light < 1) {
      g.globalAlpha = 1 - light;
      g.fillStyle = '#000';
      g.fillRect(0, 0, devW, devW);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    ctx.drawImage(c, 0, 0, devW, devW, px, py, w, h);
  }

  // Terrain fills the whole tile, so it can be drawn straight and darkened with a plain overlay.
  function drawTile(ctx, src, px, py, size, dpr) {
    const devW = Math.round(size * dpr);
    ctx.imageSmoothingEnabled = devW % src.size !== 0 && src.size % devW !== 0;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src.img, src.sx, src.sy, src.size, src.size, px, py, size, size);
    ctx.imageSmoothingEnabled = false;
  }

  return {
    get enabled() { return !!spriteData?.enabled && loaded > 0; },
    get available() { return !!spriteData?.enabled; },
    load,
    actor(id) { const ref = spriteData?.actors?.[id]; return ref ? source(ref) : null; },
    // The most specific look with a sprite: 'goblin.risen' (raised by a Necromancer), 'goblin.shaman'
    // (a trait; 'goblin.spellcaster:fire' for a variant, then 'goblin.spellcaster'), 'troll.boss'
    // (a promotion tier), else the plain 'goblin'.
    // as: a look the creature wears above all (a Mimic: the chest it pretended to be, mimic.iron).
    // risen: any undead (the risen, the Undead trait): its own 'goblin.undead' look for the trait if there
    // is one, else the risen look 'goblin.risen'.
    lookFor(type, promo, risen = false, as = null) {
      const has = (k) => !!spriteData?.actors?.[k];
      if (as && has(`${type}.${as}`)) return `${type}.${as}`;
      if (risen && promo?.traits?.includes('undead') && has(`${type}.undead`)) return `${type}.undead`;
      if (risen && has(`${type}.risen`)) return `${type}.risen`;
      for (const t of promo?.traits ?? []) {
        if (has(`${type}.${t}`)) return `${type}.${t}`;
        const plain = t.split(':')[0];
        if (has(`${type}.${plain}`)) return `${type}.${plain}`;
      }
      if (promo?.tier && has(`${type}.${promo.tier}`)) return `${type}.${promo.tier}`;
      return type;
    },
    // A plain look with several pictures (sprites.json actorVariants: the Blob's cells): the one this
    // creature keeps, picked from its id so it never changes while you watch.
    variantFor(look, id) {
      const list = spriteData?.actorVariants?.[look]?.filter((k) => spriteData.actors?.[k]);
      if (!list?.length) return look;
      let h = 0;
      for (const ch of String(id)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
      return pickVariant(list, h, 0x5bd1e995);
    },
    // The hero's look from its gear (sprites.json heroLooks): 'player.heavy-mace' (or its weaponFallback,
    // dagger -> 'player.heavy-sword'), else 'player.heavy', else 'player'. gear = { armor: body armor id or null, weapon: melee family or ranged id or null }.
    heroLook(gear) {
      const hl = spriteData?.heroLooks;
      if (!hl) return 'player';
      const has = (k) => !!spriteData?.actors?.[k];
      const armor = hl.armor?.[gear?.armor ?? 'none'];
      const weapon = gear?.weapon ? hl.weapons?.[gear.weapon] : null;
      if (armor && weapon && has(`player.${armor}-${weapon}`)) return `player.${armor}-${weapon}`;
      const stand = weapon && hl.weaponFallback?.[weapon]; // a dagger without its own picture: the sword's
      if (armor && stand && has(`player.${armor}-${stand}`)) return `player.${armor}-${stand}`;
      if (armor && has(`player.${armor}`)) return `player.${armor}`;
      return 'player';
    },
    // Per-look placement (sprites.json actorFit, set in tools/sprite-picker.html): size and shadow
    // multiply; lift (the creature only), shadowLift and shift are in tiles. Each value is the look's own, else its base monster's.
    fitOf(look) {
      const f = spriteData?.actorFit ?? {};
      const own = f[look] ?? {}; const base = f[look.split('.')[0]] ?? {};
      const pick = (k, d) => own[k] ?? base[k] ?? d;
      return { size: pick('size', 1), lift: pick('lift', 0), shadow: pick('shadow', 1), shadowLift: pick('shadowLift', 0), shift: pick('shift', 0) };
    },
    item(id) { const ref = spriteData?.items?.[id]; return ref ? source(Array.isArray(ref) ? ref[0] : ref) : null; },
    // drawAs: terrain drawn with another's pictures (wet floor looks like floor until it has puddle pictures).
    terrain(cell, x, y) {
      const as = spriteData?.drawAs?.[cell] ?? cell;
      const ref = pickVariant(spriteData?.terrain?.[as], x, y, spriteData?.variantWeights?.[as]);
      return ref ? source(ref, floorSet.has(as) ? 'floor' : ref.sheet) : null;
    },
    // Decoration (sprites.json decor: grass on the wet ring round water): the picture for this
    // square, or null. Squares group into patch x patch blocks; patchChance of the blocks get any,
    // and chance of the squares in those. Seeded by position, so it never shimmers. Looks only.
    // dungeons / notDungeons: only in (or never in) those dungeons (the bones: v0.19.91).
    decor(cell, x, y, dungeon) {
      for (const [name, d] of Object.entries(spriteData?.decor ?? {})) {
        if (name.startsWith('_') || !d.on?.includes(cell)) continue;
        if ((d.dungeons && !d.dungeons.includes(dungeon)) || d.notDungeons?.includes(dungeon)) continue;
        const p = d.patch ?? 1;
        if (roll(Math.floor(x / p) + 7919, Math.floor(y / p) + 104729) >= (d.patchChance ?? 1)) continue;
        if (roll(x, y + 31337) >= (d.chance ?? 1)) continue;
        const ref = pickVariant(spriteData?.terrain?.[name], x, y, spriteData?.variantWeights?.[name]);
        return ref ? source(ref, floorSet.has(name) ? 'floor' : ref.sheet) : null;
      }
      return null;
    },
    setClear(on) { clear = !!on; },
    at: source, // { sheet, col, row } -> source rectangle, or null until that sheet has loaded
    // A statue's figure (visuals.json terrain.statue.figures): one of the looks that has a picture,
    // fixed by its square so it never changes. null: none has a picture yet (draw the glyph).
    figureFor(list, x, y) {
      const have = (list ?? []).filter((k) => spriteData?.actors?.[k]);
      return have.length ? pickVariant(have, x + 4099, y + 7) : null;
    },
    flipAt: (x, y) => roll(x + 17, y + 9001) < 0.5,
    drawStone,
    drawShaded,
    drawOutline,
    drawTile,
    memoryDarkness: spriteData?.memoryDarkness ?? 0.78,
    total: Object.keys(sheets).length,
  };
}
