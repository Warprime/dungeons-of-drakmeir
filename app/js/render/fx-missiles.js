// Things in flight and what they do where they land (effects phase 3: spells and missiles).
// 'fx:shot' { kind, from, path, end, bounce, enemy, look }: a bolt, stone, arrow, flask or web flies
// along path. 'fx:area' { kind, at, radius }: a caster's big spell (Fireball, Chain Lightning, Ice
// Storm) bursts over a square area.
// ASCII mode (and any kind with no picture): a dot in the kind's colour, as before.
// Sprites mode: a picture turned the way it flies (sprites.json fxLooks; a thrown flask is its own
// picture, spinning), lightning a jagged bolt, and a burst where it lands (sprites.json fxHits, an
// animated strip or a still that pops), a big spell's burst over its area (fxAreas).
// Timing and the lightning's look: visuals.json fx. Looks only: no game randomness is used.

// A number 0..1 from whole numbers, the same every time (a cheap integer hash).
function hash(a, b, c = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createFxMissiles(spriteData, sprites, look, now) {
  const shots = []; // { start, kind, from, path, end, bounce, enemy, look }
  const bursts = []; // { start, x, y, hit, size }: a hit picture playing (fxHits / fxAreas)
  const bolts = []; // { start, ms, from, to, seed }: lightning between two points

  // A throw (kind 'flask': potions, oil, weapons, a torch) flies slower, longer the further it goes (visuals fx.throw).
  const throwSquares = (e) => { const end = e.end ?? e.path?.[e.path.length - 1] ?? e.from; return Math.max(Math.abs(end[0] - e.from[0]), Math.abs(end[1] - e.from[1])); };
  const flightMs = (e) => (e.enemy ? look.enemyShotMs
    : e.kind === 'flask' && look.throw ? Math.max(look.throw.minMs, throwSquares(e) * look.throw.msPerSquare) : look.shotMs);
  const hitOf = (kind) => spriteData?.fxHits?.[kind];

  // A shot is fired. from: where (default: the player, given by the renderer).
  function shot(e, playerAt) {
    const s = { ...e, from: e.from ?? playerAt, start: now() };
    shots.push(s);
    const hit = hitOf(e.kind);
    const end = e.end ?? e.path?.[e.path.length - 1];
    if (hit && end) bursts.push({ start: s.start + flightMs(s), x: end[0], y: end[1], hit, size: hit.size ?? 1 });
    if (e.kind === 'lightning' && end) bolts.push({ start: s.start, ms: flightMs(s) + (look.lightning?.lingerMs ?? 150), from: s.from, to: end, seed: Math.floor(s.start) });
  }

  // A big spell over the squares within radius of at: one big burst (fxAreas size: squares across)
  // or one on every square, the further out the later (stagger ms a square), with lightning between
  // the middle and each square for Chain Lightning.
  // squares + from (a breath's cone, game/breath.js): one on each of those squares, the further
  // from the breather the later.
  function area({ kind, at, radius = 1, squares, from }) {
    const a = spriteData?.fxAreas?.[kind];
    if (!a) return;
    const t = now();
    if (squares) {
      for (const [x, y] of squares) {
        const d = Math.max(Math.abs(x - from[0]), Math.abs(y - from[1]));
        bursts.push({ start: t + d * (a.stagger ?? 60), x, y, hit: a, size: a.size ?? 1 });
      }
      return;
    }
    const [cx, cy] = at;
    if (a.whole) { bursts.push({ start: t, x: cx, y: cy, hit: a, size: (a.size ?? 1) * (2 * radius + 1) }); return; }
    for (let y = cy - radius; y <= cy + radius; y++) {
      for (let x = cx - radius; x <= cx + radius; x++) {
        const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
        bursts.push({ start: t + d * (a.stagger ?? 60), x, y, hit: a, size: a.size ?? 1 });
        if (a.chain && d > 0) bolts.push({ start: t, ms: d * (a.stagger ?? 60) + (look.lightning?.lingerMs ?? 150), from: at, to: [x, y], seed: Math.floor(t) + x * 31 + y });
      }
    }
  }

  // How long a burst plays: a strip frame by frame, a still pops (popMs).
  function burstMs(b) {
    const info = b.hit.strip && spriteData?.fxStrips?.[b.hit.strip];
    return info ? info.frames * (b.hit.frameMs ?? 30) : (b.hit.popMs ?? look.popMs ?? 320);
  }

  function active() { return shots.length > 0 || bursts.length > 0 || bolts.length > 0; }

  // The last shot that landed on (x, y) just now: [dx, dy] it travelled (which way blood sprays).
  function shotInto(x, y) {
    for (const e of shots) {
      const end = e.end ?? e.path?.[e.path.length - 1];
      if (end && end[0] === x && end[1] === y) return [x - e.from[0], y - e.from[1]];
    }
    return null;
  }

  // o: { ctx, camera, tile, sprites: Sprites mode on, visible(x, y) }
  function draw(o) {
    const t = now();
    drawShots(o, t);
    if (o.sprites) { drawBolts(o, t); drawBursts(o, t); } else { bolts.length = 0; bursts.length = 0; }
    o.ctx.globalAlpha = 1;
  }

  function drawShots({ ctx, camera, tile, sprites: on }, t) {
    const f = look;
    for (let i = shots.length - 1; i >= 0; i--) {
      const e = shots[i];
      const age = Math.max(0, t - e.start); // a frame's time can be a little before a shot fired during it
      const shotMs = flightMs(e); // enemy shots fly slower, so you notice them
      const total = shotMs + (e.bounce ? f.bounceMs + 400 : 0) + (e.enemy ? f.enemyHitMs : 0);
      if (age > total) { shots.splice(i, 1); continue; }
      let px;
      let py;
      let alpha = 1;
      let dir = null; // [dx, dy] while in flight, to turn its picture
      if (age <= shotMs) {
        // Straight from where it starts to where it stops (not square to square along its path,
        // which stepped like a creature walking).
        const [ox, oy] = e.from; const [ex, ey] = e.end ?? (e.path.length ? e.path[e.path.length - 1] : e.from);
        const k = age / shotMs;
        [px, py] = [ox + (ex - ox) * k, oy + (ey - oy) * k];
        dir = [ex - ox, ey - oy];
        if (e.kind === 'flask' && look.throw) py -= Math.sin(k * Math.PI) * Math.min(look.throw.maxArc, throwSquares(e) * look.throw.arc); // a low lob
      } else if (e.bounce) {
        // Skips off the target and lands next to it, then fades.
        const k = Math.min(1, (age - f.shotMs) / f.bounceMs);
        const [ex, ey] = e.end;
        px = ex + (e.bounce[0] - ex) * k;
        py = ey + (e.bounce[1] - ey) * k - Math.sin(k * Math.PI) * 0.35;
        if (k >= 1) alpha = 1 - (age - f.shotMs - f.bounceMs) / 400;
      } else if (e.enemy) {
        if (on && hitOf(e.kind)) continue; // its burst shows the hit
        // A brief flash on you where it hit.
        [px, py] = e.end;
        alpha = 1 - (age - shotMs) / f.enemyHitMs;
        ctx.globalAlpha = Math.max(0, alpha) * 0.8;
        ctx.strokeStyle = colorOf(e.kind, f.stone);
        ctx.lineWidth = Math.max(2, tile * 0.06);
        ctx.strokeRect(camera.originX + px * tile + 3, camera.originY + py * tile + 3, tile - 6, tile - 6);
        ctx.globalAlpha = 1;
        continue;
      } else continue;
      if (on && e.kind === 'lightning') continue; // drawn as a bolt (drawBolts)
      ctx.globalAlpha = Math.max(0, alpha);
      const cx = camera.originX + (px + 0.5) * tile; const cy = camera.originY + (py + 0.5) * tile;
      const fxLook = on && spriteData?.fxLooks?.[e.kind];
      const own = on && e.look && sprites.item(e.look); // a thrown flask: its own picture
      const spr = own || (fxLook && sprites.item(fxLook.look));
      if (spr && (dir || own)) {
        const s = tile * (own ? spriteData?.fxLooks?.flask?.size ?? 0.7 : fxLook.size ?? 1);
        const spin = own ? spriteData?.fxLooks?.flask?.spin ?? 720 : fxLook.spin;
        ctx.save();
        ctx.translate(cx, cy);
        if (spin) ctx.rotate((age / 1000) * spin * (Math.PI / 180));
        else ctx.rotate(Math.atan2(dir[1], dir[0]) - ((fxLook.angle ?? 0) * Math.PI) / 180);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(spr.img, spr.sx, spr.sy, spr.size, spr.size, -s / 2, -s / 2, s, s);
        ctx.restore();
        ctx.globalAlpha = 1;
        continue;
      }
      if (on && (e.kind === 'arrow' || e.kind === 'quarrel') && dir && look.arrowLine) { drawArrow(ctx, cx, cy, dir, tile); ctx.globalAlpha = 1; continue; }
      ctx.fillStyle = colorOf(e.kind, f.arrow);
      const r = tile * (e.enemy ? f.enemyDotSize : f.dotSize);
      ctx.beginPath();
      ctx.arc(cx, cy, r / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // visuals.fx[kind] is a colour, or an object (fire) with its own settings: colour for the dot then.
  function colorOf(kind, fallback) {
    const c = look[kind];
    if (typeof c === 'string') return c;
    return look.dotColors?.[kind] ?? fallback;
  }

  // An arrow: a short shaft with a head, pointing the way it flies (visuals.fx.arrowLine).
  function drawArrow(ctx, cx, cy, dir, tile) {
    const a = look.arrowLine;
    const ang = Math.atan2(dir[1], dir[0]);
    const len = tile * (a.length ?? 0.6);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.strokeStyle = a.shaft; ctx.lineWidth = Math.max(1.5, tile * 0.04);
    ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(len / 2, 0); ctx.stroke();
    ctx.strokeStyle = a.fletch;
    ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(-len / 2 - tile * 0.08, -tile * 0.06);
    ctx.moveTo(-len / 2, 0); ctx.lineTo(-len / 2 - tile * 0.08, tile * 0.06); ctx.stroke();
    ctx.fillStyle = a.head;
    ctx.beginPath(); ctx.moveTo(len / 2 + tile * 0.1, 0); ctx.lineTo(len / 2 - tile * 0.02, -tile * 0.06); ctx.lineTo(len / 2 - tile * 0.02, tile * 0.06); ctx.fill();
    ctx.restore();
  }

  // Lightning: a jagged line that jumps to a new shape every few ms, a wide glow under a thin core.
  function drawBolts({ ctx, camera, tile }, t) {
    const L = look.lightning ?? {};
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      const age = t - b.start;
      if (age > b.ms) { bolts.splice(i, 1); continue; }
      if (age < 0) continue;
      const step = Math.floor(age / (L.jumpMs ?? 50));
      const [x0, y0] = [camera.originX + (b.from[0] + 0.5) * tile, camera.originY + (b.from[1] + 0.5) * tile];
      const [x1, y1] = [camera.originX + (b.to[0] + 0.5) * tile, camera.originY + (b.to[1] + 0.5) * tile];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const n = Math.max(2, Math.round((len / tile) * (L.kinksPerSquare ?? 2.5)));
      const [nx, ny] = [-(y1 - y0) / len, (x1 - x0) / len];
      const pts = [[x0, y0]];
      for (let k = 1; k < n; k++) {
        const off = (hash(b.seed, step, k) - 0.5) * 2 * tile * (L.jag ?? 0.25);
        pts.push([x0 + ((x1 - x0) * k) / n + nx * off, y0 + ((y1 - y0) * k) / n + ny * off]);
      }
      pts.push([x1, y1]);
      const fade = Math.min(1, (b.ms - age) / (L.fadeMs ?? 100));
      for (const [color, width, alpha] of [[L.glow, L.glowWidth ?? 0.18, 0.45], [L.core, L.coreWidth ?? 0.06, 1]]) {
        ctx.globalAlpha = alpha * fade;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, tile * width);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Bursts: a strip plays frame by frame; a still grows in quickly, then fades.
  function drawBursts({ ctx, camera, tile, visible }, t) {
    ctx.imageSmoothingEnabled = false;
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      const age = t - b.start;
      const ms = burstMs(b);
      if (age > ms) { bursts.splice(i, 1); continue; }
      if (age < 0 || !visible(b.x, b.y)) continue;
      const cx = camera.originX + (b.x + 0.5) * tile; const cy = camera.originY + (b.y + 0.5) * tile;
      const s = tile * b.size;
      const info = b.hit.strip && spriteData?.fxStrips?.[b.hit.strip];
      if (info) {
        const src = sprites.at({ sheet: info.sheet, col: 0, row: 0 });
        if (!src) continue;
        const f = Math.min(info.frames - 1, Math.floor(age / (b.hit.frameMs ?? 30)));
        ctx.globalAlpha = 1;
        ctx.drawImage(src.img, f * info.size, 0, info.size, info.size, cx - s / 2, cy - s / 2, s, s);
        continue;
      }
      const spr = sprites.item(b.hit.look);
      if (!spr) continue;
      const k = age / ms;
      const grow = look.popGrow ?? 0.3; // the first part of the time it grows from popFrom to full size
      const scale = k < grow ? (look.popFrom ?? 0.4) + (1 - (look.popFrom ?? 0.4)) * (k / grow) : 1;
      ctx.globalAlpha = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
      ctx.save();
      ctx.translate(cx, cy);
      if (b.hit.turn) ctx.rotate(hash(b.x, b.y, Math.floor(b.start)) * Math.PI * 2);
      ctx.drawImage(spr.img, spr.sx, spr.sy, spr.size, spr.size, (-s * scale) / 2, (-s * scale) / 2, s * scale, s * scale);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function clear() { shots.length = 0; bursts.length = 0; bolts.length = 0; }

  return { shot, area, active, shotInto, draw, clear };
}
