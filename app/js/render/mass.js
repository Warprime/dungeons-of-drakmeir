// A creature made of many squares (the Blob's ooze cells, visuals.actors[type].mass) drawn as one soft
// mass: how much slime covers a spot blends from square centre to square centre, so the mass has a soft,
// rounded edge that stays inside its own squares, a lighter rim, and is see-through so swallowed items show.
// Built at art pixels (artPerSquare a square) over the squares it covers; rebuilt only when they change.

const ART = 32; // pixels per square in the built mass (the floor art's own size)

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const grey = ([r, g, b]) => { const v = Math.round(0.3 * r + 0.59 * g + 0.11 * b); return [v, v, v]; };
const smooth = (t) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

export function createMass() {
  const built = new Map(); // type -> { sig, bx, by, bw, bh, color, grey }

  function build(look, squares) {
    const has = new Set(squares.map(([x, y]) => `${x},${y}`));
    const xs = squares.map((s) => s[0]); const ys = squares.map((s) => s[1]);
    const bx = Math.min(...xs); const by = Math.min(...ys);
    const bw = Math.max(...xs) - bx + 1; const bh = Math.max(...ys) - by + 1;
    const W = bw * ART; const H = bh * ART;
    const at = (x, y) => (has.has(`${x},${y}`) ? 1 : 0);
    const body = rgb(look.color); const rim = rgb(look.rimColor ?? look.color);
    const edge = look.edge ?? 0.12; const rimWidth = look.rim ?? 0.25;
    const make = (toColor) => {
      const data = new Uint8ClampedArray(W * H * 4);
      const [b, r] = [toColor(body), toColor(rim)];
      for (let py = 0; py < H; py++) {
        const v = by + (py + 0.5) / ART - 0.5; const j0 = Math.floor(v); const fy = v - j0;
        for (let px = 0; px < W; px++) {
          const u = bx + (px + 0.5) / ART - 0.5; const i0 = Math.floor(u); const fx = u - i0;
          const f = at(i0, j0) * (1 - fx) * (1 - fy) + at(i0 + 1, j0) * fx * (1 - fy) + at(i0, j0 + 1) * (1 - fx) * fy + at(i0 + 1, j0 + 1) * fx * fy;
          if (f <= 0.5) continue; // 0.5 is the edge of its squares: it never spills into the next one
          const a = smooth((f - 0.5) / edge); // soft edge
          const k = smooth((f - 0.5 - edge) / rimWidth); // 0 at the rim, 1 inside
          const o = (py * W + px) * 4;
          for (let c = 0; c < 3; c++) data[o + c] = r[c] + (b[c] - r[c]) * k;
          data[o + 3] = Math.round(255 * a);
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      canvas.getContext('2d').putImageData(new ImageData(data, W, H), 0, 0);
      return canvas;
    };
    return { bx, by, bw, bh, color: make((c) => c), grey: make(grey) };
  }

  // squares: every square of this type of creature on the floor. Call before drawing them.
  function update(type, look, squares) {
    const sig = squares.map(([x, y]) => `${x},${y}`).sort().join(';');
    if (built.get(type)?.sig === sig) return;
    built.set(type, squares.length ? { sig, ...build(look, squares) } : { sig });
  }

  // The mass over square (x, y), at (px, py) tile-sized, alpha already set by the caller.
  function drawAt(ctx, type, x, y, px, py, tile, greyed = false) {
    const b = built.get(type);
    if (!b?.color) return;
    const i = x - b.bx; const j = y - b.by;
    if (i < 0 || j < 0 || i >= b.bw || j >= b.bh) return;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(greyed ? b.grey : b.color, i * ART, j * ART, ART, ART, px, py, tile, tile);
    ctx.imageSmoothingEnabled = false;
  }

  return { update, drawAt };
}
