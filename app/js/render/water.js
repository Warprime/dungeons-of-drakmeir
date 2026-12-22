// Water (Sprites mode): water squares are the cave floor with a water picture laid over it, more
// solid the deeper it is (data/sprites.json water.stops). Depth blends from square centre to square
// centre, so a pool shades smoothly from its shallows to its middle; squares at water.solidFrom or
// deeper are that depth all over, so deep water you can't wade stays square. The pictures run across
// squares (anchored to the map, not to each square), at the floor art's pixel size.
// The whole floor's water is built once into a canvas (art pixels: artPerSquare a square) and rebuilt
// only when the water on the map changes; each square then copies its piece. No pixels are read
// back from the art (the game runs in a sandbox, where that is refused): each picture is masked by
// how much of it a pixel gets, and the masked pictures are added together ('lighter').

// isFoul(cell): foul water (sewers), tinted with water.foulTint over its pictures.
export function createWater(spriteData, sprites, depthOf, isFoul = () => false) {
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

  function build(grid, getCell) {
    let bx = Infinity, by = Infinity, ex = -1, ey = -1;
    const depth = new Float32Array(grid.width * grid.height);
    const cellAt = (x, y) => (x >= 0 && y >= 0 && x < grid.width && y < grid.height ? getCell(grid, x, y) : null);
    // A square whose depth is 'around' (a sewer bridge, sprites.json overWater) has the water of the
    // squares beside it under it: the deepest of them, foul if any of them is.
    const around = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => cellAt(x + dx, y + dy)).filter((c) => c && depthOf(c) !== 'around');
    const depthHere = (x, y) => {
      const d = depthOf(getCell(grid, x, y));
      return d === 'around' ? Math.max(0, ...around(x, y).map((c) => depthOf(c) ?? 0)) : d ?? 0;
    };
    const foulHere = (x, y) => (depthOf(getCell(grid, x, y)) === 'around' ? around(x, y).some(isFoul) : isFoul(getCell(grid, x, y)));
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const d = Math.min(maxDepth, depthHere(x, y));
        depth[y * grid.width + x] = d;
        if (d >= 1) { bx = Math.min(bx, x); by = Math.min(by, y); ex = Math.max(ex, x); ey = Math.max(ey, y); }
      }
    }
    if (ex < 0) return null;
    const bw = ex - bx + 1, bh = ey - by + 1;
    const W = bw * S, H = bh * S;
    const at = (x, y) => depth[Math.min(grid.height - 1, Math.max(0, y)) * grid.width + Math.min(grid.width - 1, Math.max(0, x))];
    const pics = look.pictures;
    const alphas = pics.map(() => new Uint8ClampedArray(W * H * 4));
    for (let py = 0; py < H; py++) {
      const gy = by + (py + 0.5) / S; // map position of this pixel, in squares
      const sy = Math.floor(gy);
      const v = gy - 0.5; const j0 = Math.floor(v); const fy = v - j0;
      for (let px = 0; px < W; px++) {
        const gx = bx + (px + 0.5) / S;
        const sx = Math.floor(gx);
        const own = at(sx, sy);
        if (own < 1) continue; // water only on water squares
        let w;
        if (look.solidFrom != null && own >= look.solidFrom) w = own;
        else {
          const u = gx - 0.5; const i0 = Math.floor(u); const fx = u - i0;
          w = at(i0, j0) * (1 - fx) * (1 - fy) + at(i0 + 1, j0) * fx * (1 - fy) + at(i0, j0 + 1) * (1 - fx) * fy + at(i0 + 1, j0 + 1) * fx * fy;
        }
        const [lo, hi] = between(w);
        const f = hi === lo ? 0 : (w - lo.depth) / (hi.depth - lo.depth);
        const opacity = lo.opacity * (1 - f) + hi.opacity * f;
        const o = (py * W + px) * 4 + 3;
        for (let p = 0; p < pics.length; p++) {
          const share = (lo.mix[pics[p]] ?? 0) * (1 - f) + (hi.mix[pics[p]] ?? 0) * f;
          if (share > 0) alphas[p][o] = Math.round(opacity * share * 255);
        }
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
      for (let y = by; y <= ey; y++) for (let x = bx; x <= ex; x++) if (foulHere(x, y)) g.fillRect((x - bx) * S, (y - by) * S, S, S);
      g.globalCompositeOperation = 'source-over';
    }
    return { canvas, bx, by, bw, bh };
  }

  // Call once a frame before drawing (cheap unless the water changed).
  function update(grid, getCell) {
    if (!ready()) return;
    let sig = `${grid.width}x${grid.height}:`;
    for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) sig += (depthOf(getCell(grid, x, y)) ?? 0) + (isFoul(getCell(grid, x, y)) ? 'f' : '');
    if (built?.sig === sig) return;
    built = { sig, ...(build(grid, getCell) ?? {}) };
  }

  // The water over square (x, y), drawn at (px, py) tile-sized. False if there's none to draw.
  function drawAt(ctx, x, y, px, py, tile, dpr) {
    if (!built?.canvas || !ready()) return false;
    const i = x - built.bx, j = y - built.by;
    if (i < 0 || j < 0 || i >= built.bw || j >= built.bh) return false;
    const devW = Math.round(tile * dpr);
    ctx.imageSmoothingEnabled = devW % S !== 0 && S % devW !== 0;
    ctx.drawImage(built.canvas, i * S, j * S, S, S, px, py, tile, tile);
    ctx.imageSmoothingEnabled = false;
    return true;
  }

  return { ready, isWater, update, drawAt };
}
