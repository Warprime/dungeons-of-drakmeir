// Water (Sprites mode): water squares are the cave floor with a water picture laid over it, more
// solid the deeper it is (data/sprites.json water.stops). Depth blends from square centre to square
// centre, so a pool shades smoothly from its shallows to its middle; squares at water.solidFrom or
// deeper are that depth all over, so deep water you can't wade stays square. The pictures run across
// squares (anchored to the map, not to each square), at the floor art's pixel size.
// The whole floor's water is built once into a canvas (art pixels: artPerSquare a square) and rebuilt
// only when the water on the map changes; each square then copies its piece. No pixels are read
// back from the art (the game runs in a sandbox, where that is refused): each picture is masked by
// how much of it a pixel gets, and the masked pictures are added together ('lighter').

// isFoul(cell): foul water (sewers), tinted with water.foulTint over its pictures. isRock(cell): rock the
// water never spills onto (walls.js).
export function createWater(spriteData, sprites, depthOf, isFoul = () => false, isRock = () => false) {
  const look = spriteData?.water;
  const S = look?.artPerSquare ?? 32;
  const stops = [...(look?.stops ?? [])].sort((a, b) => a.depth - b.depth);
  const maxDepth = stops.length ? stops[stops.length - 1].depth : 0;
  let built = null; // { sig, canvas, bx, by, bw, bh }

  const ready = () => !!look?.pictures?.length && stops.length > 0 && !!sprites.at({ sheet: look.sheet, col: 0, row: 0 });
  // Squares drawn as water (water.terrain); others with a depth (a sinkhole, a waterfall) keep their own
  // look but still count as deep for the shading of the water next to them.
  const drawn = new Set(look?.terrain ?? []);
  const isWater = (cell) => drawn.has(cell) && stops.length > 0;

  // The stop below and above a depth (0 = no water: the first stop's pictures at opacity 0).
  function between(w) {
    let lo = { depth: 0, mix: stops[0].mix, opacity: 0 };
    for (const s of stops) {
      if (s.depth <= w) lo = s;
      else return [lo, s];
    }
    return [lo, lo];
  }

  // Soft edges: water spills onto the open squares beside it (anything but rock, water, or a sinkhole or
  // waterfall: floor, oil, fungus, rubble, things standing there) and fades out over water.edgeFade
  // of a square, by distance to the nearest water square (so corners come out round). Wet floor (depth 0,
  // the ring round water) is drawn as water at depth water.wetDepth: a faint film (its stop in water.stops).
  const spillOnto = (cell) => cell != null && !isRock(cell) && !(depthOf(cell) >= 1);
  const edgeFade = look?.edgeFade ?? 0;
  const wetDepth = look?.wetDepth ?? null;
  const NONE = 0, WATER = 1, WET = 2, SPILL = 3;
  const smooth = (t) => t * t * (3 - 2 * t);

  function build(grid, getCell) {
    const N = grid.width * grid.height;
    const depth = new Float32Array(N);
    const kind = new Uint8Array(N);
    const cellAt = (x, y) => (x >= 0 && y >= 0 && x < grid.width && y < grid.height ? getCell(grid, x, y) : null);
    // A square whose depth is 'around' (a sewer bridge, sprites.json overWater) has the water of the
    // squares beside it under it: the deepest of them, foul if any of them is.
    const around = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => cellAt(x + dx, y + dy)).filter((c) => c && depthOf(c) !== 'around');
    const depthHere = (x, y) => {
      const d = depthOf(getCell(grid, x, y));
      return d === 'around' ? Math.max(0, ...around(x, y).map((c) => depthOf(c) ?? 0)) : d ?? 0;
    };
    const foulHere = (x, y) => (depthOf(getCell(grid, x, y)) === 'around' ? around(x, y).some(isFoul) : isFoul(getCell(grid, x, y)));
    let bx = Infinity, by = Infinity, ex = -1, ey = -1;
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const i = y * grid.width + x;
        const cell = getCell(grid, x, y);
        const raw = depthOf(cell);
        let d = Math.min(maxDepth, depthHere(x, y));
        // Drawn as water: water squares and bridges (water under them). A sinkhole or waterfall not drawn
        // here still counts as deep for the water beside it, but nothing spills from it.
        // Bridges over water (sprites.json overWater: the goblin bridge) have water under them too.
        if (d >= 1 && (drawn.has(cell) || raw === 'around' || !!spriteData?.overWater?.[cell])) kind[i] = WATER;
        else if (raw === 0 && wetDepth != null) { kind[i] = WET; d = wetDepth; }
        depth[i] = d;
        if (kind[i]) { bx = Math.min(bx, x); by = Math.min(by, y); ex = Math.max(ex, x); ey = Math.max(ey, y); }
      }
    }
    if (ex < 0) return null;
    // One square of room on each side for the spill.
    if (edgeFade > 0) { bx = Math.max(0, bx - 1); by = Math.max(0, by - 1); ex = Math.min(grid.width - 1, ex + 1); ey = Math.min(grid.height - 1, ey + 1); }
    const bw = ex - bx + 1, bh = ey - by + 1;
    const W = bw * S, H = bh * S;
    const kindAt = (x, y) => (x >= 0 && y >= 0 && x < grid.width && y < grid.height ? kind[y * grid.width + x] : NONE);
    // Floor beside water: the water squares it takes a spill from. A square only touching water at a
    // corner takes it only if the corner isn't shut by rock on both sides.
    const sources = new Map();
    if (edgeFade > 0) {
      for (let y = by; y <= ey; y++) for (let x = bx; x <= ex; x++) {
        if (kindAt(x, y) !== NONE || !spillOnto(getCell(grid, x, y))) continue;
        const open = (xx, yy) => kindAt(xx, yy) !== NONE || spillOnto(cellAt(xx, yy));
        const list = [];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || kindAt(x + dx, y + dy) === NONE) continue;
          if (dx && dy && !open(x + dx, y) && !open(x, y + dy)) continue;
          list.push([x + dx, y + dy]);
        }
        if (list.length) { kind[y * grid.width + x] = SPILL; sources.set(y * grid.width + x, list); }
      }
    }
    const at = (x, y) => depth[Math.min(grid.height - 1, Math.max(0, y)) * grid.width + Math.min(grid.width - 1, Math.max(0, x))];
    // Depth of the water at map point (gx, gy) on water or wet square (sx, sy).
    const depthAt = (gx, gy, sx, sy) => {
      const own = at(sx, sy);
      if (kindAt(sx, sy) === WATER && look.solidFrom != null && own >= look.solidFrom) return own;
      const u = gx - 0.5, v = gy - 0.5;
      const i0 = Math.floor(u), j0 = Math.floor(v), fx = u - i0, fy = v - j0;
      return at(i0, j0) * (1 - fx) * (1 - fy) + at(i0 + 1, j0) * fx * (1 - fy) + at(i0, j0 + 1) * (1 - fx) * fy + at(i0 + 1, j0 + 1) * fx * fy;
    };
    const pics = look.pictures;
    const alphas = pics.map(() => new Uint8ClampedArray(W * H * 4));
    const has = new Uint8Array(bw * bh); // squares with any water drawn on them
    for (let py = 0; py < H; py++) {
      const gy = by + (py + 0.5) / S; // map position of this pixel, in squares
      const sy = Math.floor(gy);
      for (let px = 0; px < W; px++) {
        const gx = bx + (px + 0.5) / S;
        const sx = Math.floor(gx);
        const k = kindAt(sx, sy);
        if (k === NONE) continue;
        let w, fade = 1;
        if (k === SPILL) {
          // The water at the nearest point of the nearest water square, faded by the distance to it.
          let best = Infinity, qx = 0, qy = 0, tx = 0, ty = 0;
          for (const [ox, oy] of sources.get(sy * grid.width + sx)) {
            const cx = Math.min(ox + 1, Math.max(ox, gx)), cy = Math.min(oy + 1, Math.max(oy, gy));
            const dist = Math.hypot(gx - cx, gy - cy);
            if (dist < best) { best = dist; qx = cx; qy = cy; tx = ox; ty = oy; }
          }
          if (best >= edgeFade) continue;
          w = depthAt(qx, qy, tx, ty);
          fade = 1 - smooth(best / edgeFade);
        } else w = depthAt(gx, gy, sx, sy);
        const [lo, hi] = between(w);
        const f = hi === lo ? 0 : (w - lo.depth) / (hi.depth - lo.depth);
        const opacity = (lo.opacity * (1 - f) + hi.opacity * f) * fade;
        if (opacity <= 0) continue;
        const o = (py * W + px) * 4 + 3;
        for (let p = 0; p < pics.length; p++) {
          const share = (lo.mix[pics[p]] ?? 0) * (1 - f) + (hi.mix[pics[p]] ?? 0) * f;
          if (share > 0) alphas[p][o] = Math.round(opacity * share * 255);
        }
        has[(sy - by) * bw + (sx - bx)] = 1;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    const layer = document.createElement('canvas');
    layer.width = W; layer.height = H;
    const l = layer.getContext('2d');
    const tileCanvas = document.createElement('canvas');
    for (let p = 0; p < pics.length; p++) {
      if (!alphas[p].some((a, i) => i % 4 === 3 && a > 0)) continue;
      const src = sprites.at({ sheet: look.sheet, col: p, row: 0 });
      tileCanvas.width = src.size; tileCanvas.height = src.size;
      tileCanvas.getContext('2d').drawImage(src.img, src.sx, src.sy, src.size, src.size, 0, 0, src.size, src.size);
      l.globalCompositeOperation = 'source-over';
      l.clearRect(0, 0, W, H);
      l.putImageData(new ImageData(alphas[p], W, H), 0, 0); // the mask: how much of this picture each pixel gets
      l.globalCompositeOperation = 'source-in';
      const pattern = l.createPattern(tileCanvas, 'repeat');
      // Anchored to the map: pixel (0,0) of the canvas is square (bx, by).
      pattern.setTransform(new DOMMatrix([1, 0, 0, 1, -((bx * S) % src.size), -((by * S) % src.size)]));
      l.fillStyle = pattern;
      l.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter'; // masked pictures add up: their shares sum to the depth's opacity
      g.drawImage(layer, 0, 0);
    }
    // Foul water: its squares' water coloured murky (only where there is water: source-atop).
    if (look.foulTint) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = look.foulTint;
      // Wet floor and spill beside foul water take its colour too, so the fade isn't a clean blue rim.
      const foulNear = (x, y) => kindAt(x, y) === WATER ? foulHere(x, y)
        : [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]].some(([dx, dy]) => kindAt(x + dx, y + dy) === WATER && foulHere(x + dx, y + dy));
      for (let y = by; y <= ey; y++) for (let x = bx; x <= ex; x++) if (kindAt(x, y) !== NONE && foulNear(x, y)) g.fillRect((x - bx) * S, (y - by) * S, S, S);
      g.globalCompositeOperation = 'source-over';
    }
    return { canvas, bx, by, bw, bh, has };
  }

  // Call once a frame before drawing (cheap unless the water changed).
  function update(grid, getCell) {
    if (!ready()) return;
    let sig = `${grid.width}x${grid.height}:`;
    for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) sig += (depthOf(getCell(grid, x, y)) ?? 0) + (isFoul(getCell(grid, x, y)) ? 'f' : '');
    if (built?.sig === sig) return;
    built = { sig, ...(build(grid, getCell) ?? {}) };
  }

  // The water over square (x, y), drawn at (px, py) tile-sized: water squares, wet floor and the spill on
  // the floor beside water. False if there's none to draw (call it for any floor square: cheap).
  function drawAt(ctx, x, y, px, py, tile, dpr) {
    if (!built?.canvas || !ready()) return false;
    const i = x - built.bx, j = y - built.by;
    if (i < 0 || j < 0 || i >= built.bw || j >= built.bh || !built.has[j * built.bw + i]) return false;
    const devW = Math.round(tile * dpr);
    ctx.imageSmoothingEnabled = devW % S !== 0 && S % devW !== 0;
    ctx.drawImage(built.canvas, i * S, j * S, S, S, px, py, tile, tile);
    ctx.imageSmoothingEnabled = false;
    return true;
  }

  return { ready, isWater, update, drawAt };
}
