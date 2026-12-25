// Dual-grid walls (Sprites mode). Rock is drawn on a second grid shifted half a square: each
// piece covers the point where 4 map squares meet and is picked by which of them are rock, so the
// rocky rims run between squares. data/sprites.json dualWalls: which terrain is rock, and the
// pieces sheet's layout (columns = top two corners, rows = bottom two; W rock, . floor,
// o floor with rock right above it, where cliff drips hang). Each quarter of a piece belongs to
// one square and takes that square's light and memory; squares never seen stay black.
// A dungeon can have its own style (dualWalls.byDungeon -> styles: the mines' timber-faced walls,
// whose rock pillars are drawn as rock too): same layout, its own sheet and rock list.
// Tall-face sheets (9 x 9: a style whose bottoms include 'w') also tell a bottom corner that is rock
// with floor right below it (w) from one with rock below (W): a wall's face can then start in the
// top half of its own square (Eric's 2026-12-22 layout: 12 rim, 10 ledge, 38 face, 4 floor edge),
// so no wall art ever hangs over the floor. Other sheets read w as W.
// Decals (Eric, 2026-12-22: statues and the like now and then in a wall): a style's decals sheet holds
// frames 64 wide and 2 squares tall (top row: the square above the wall, bottom row: the wall square,
// the picture standing on the face's foot). One wall face in oneIn gets one, picked by weight from the
// floor and the square, so it's the same every visit; looks only. Only a wall with floor below and wall
// on both sides gets one, and a tall one (reaching the square above) only where that square is wall too.

export function createWalls(spriteData, sprites) {
  const base = spriteData?.dualWalls;
  const indexOf = (list) => new Map((list ?? []).map((t, i) => [t, i]));
  const styleOf = (s) => {
    const bottoms = s?.bottoms ?? base?.bottoms;
    return { sheet: s?.sheet ?? base?.sheet, solid: s?.solid ?? base?.solid, rock: new Set(s?.rock ?? base?.rock ?? []),
      col: indexOf(s?.tops ?? base?.tops), row: indexOf(bottoms), tall: (bottoms ?? []).some((b) => b.includes('w')),
      decals: s ? s.decals ?? null : base?.decals ?? null };
  };
  const plain = styleOf(null);
  const styles = new Map(Object.entries(base?.styles ?? {}).filter(([k]) => !k.startsWith('_')).map(([k, s]) => [k, styleOf(s)]));
  let look = plain;
  // The dungeon being drawn (renderer.js, each frame): its style, else the cave's.
  const useDungeon = (id) => { look = styles.get(base?.byDungeon?.[id]) ?? plain; };

  // Usable once the sheet has loaded (until then wall squares keep their own sprites).
  const ready = () => !!base && !!sprites.at({ sheet: look.sheet, col: 0, row: 0 });
  const isRock = (cell) => look.rock.has(cell);

  // cellAt(x, y) -> terrain id (null off the map, which counts as rock).
  // shadeAt(x, y) -> null (never seen: leave black) or the brightness to draw that square at.
  // The piece drawn at the point where squares (i, j), (i+1, j), (i, j+1), (i+1, j+1) meet: { sheet, col, row },
  // or null (plain floor). It covers the map from (i + 0.5, j + 0.5) to (i + 1.5, j + 1.5). Also used by the
  // wall shadows (light-layer.js, data/wall-casters.json), so light stops where the rock is drawn.
  function pieceAt(i, j, cellAt) {
    const solidRock = (x, y) => { const c = cellAt(x, y); return c == null || look.rock.has(c); };
    const nw = solidRock(i, j); const ne = solidRock(i + 1, j);
    const sw = solidRock(i, j + 1); const se = solidRock(i + 1, j + 1);
    const top = (nw ? 'W' : solidRock(i, j - 1) ? 'o' : '.') + (ne ? 'W' : solidRock(i + 1, j - 1) ? 'o' : '.');
    if (top === '..' && !sw && !se) return null; // plain floor: no piece
    const low = (rock, x) => (!rock ? '.' : look.tall && !solidRock(x, j + 2) ? 'w' : 'W');
    return { sheet: look.sheet, col: look.col.get(top), row: look.row.get(low(sw, i) + low(se, i + 1)) };
  }

  function draw(ctx, { x0, y0, x1, y1 }, originX, originY, tile, dpr, cellAt, shadeAt, floorKey = '') {
    const solidRock = (x, y) => { const c = cellAt(x, y); return c == null || look.rock.has(c); };
    const half = tile / 2;
    for (let j = y0 - 1; j <= y1; j++) {
      for (let i = x0 - 1; i <= x1; i++) {
        const piece = pieceAt(i, j, cellAt);
        if (!piece) continue;
        const c = piece.col; const r = piece.row;
        const src = sprites.at({ sheet: look.sheet, col: c, row: r });
        if (!src) continue;
        const qs = src.size / 2;
        const px = originX + i * tile + half;
        const py = originY + j * tile + half;
        for (let q = 0; q < 4; q++) {
          const qx = q % 2; const qy = q >> 1;
          const light = shadeAt(i + qx, j + qy);
          if (light == null) continue;
          const part = { img: src.img, sx: src.sx + qx * qs, sy: src.sy + qy * qs, size: qs };
          const dx = px + qx * half; const dy = py + qy * half;
          if (look.solid?.[r]?.[c]?.[q]) {
            // Solid quarter: draw it, then darken the whole square.
            sprites.drawTile(ctx, part, dx, dy, half, dpr);
            if (light < 1) {
              ctx.globalAlpha = 1 - light;
              ctx.fillStyle = '#000';
              ctx.fillRect(dx, dy, half, half);
              ctx.globalAlpha = 1;
            }
          } else {
            // Rims and drips: darken only the rock's own pixels, not the floor already drawn under it.
            sprites.drawShaded(ctx, part, dx, dy, half, half, light, null, 0, dpr);
          }
        }
      }
    }
    if (look.decals) drawDecals(ctx, { x0, y0, x1, y1 }, originX, originY, tile, dpr, solidRock, shadeAt, floorKey);
  }

  const mix = (h) => { h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0; return (h ^ (h >>> 16)) >>> 0; };
  function drawDecals(ctx, { x0, y0, x1, y1 }, originX, originY, tile, dpr, solidRock, shadeAt, floorKey) {
    const d = look.decals;
    let seed = 7;
    for (const ch of String(floorKey)) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
    for (let y = y0; y <= y1 + 1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!solidRock(x, y) || solidRock(x, y + 1) || !solidRock(x - 1, y) || !solidRock(x + 1, y)) continue;
        const h = mix(seed ^ mix((x * 73856093) ^ (y * 19349663)));
        if (h % d.oneIn !== 0) continue;
        const roomAbove = solidRock(x, y - 1);
        const pool = d.weights.map((w, i) => (d.tall[i] && !roomAbove ? 0 : w));
        const total = pool.reduce((a, b) => a + b, 0);
        if (!total) continue;
        let r = mix(h + 1) % total; let i = 0;
        while (r >= pool[i]) r -= pool[i++];
        for (const [row, sy] of [[1, y], [0, y - 1]]) {
          if (row === 0 && !d.tall[i]) continue;
          const light = shadeAt(x, sy);
          if (light == null) continue;
          const src = sprites.at({ sheet: d.sheet, col: i, row });
          if (src) sprites.drawShaded(ctx, src, originX + x * tile, originY + sy * tile, tile, tile, light, null, 0, dpr);
        }
      }
    }
  }

  return { ready, isRock, draw, useDungeon, pieceAt };
}
