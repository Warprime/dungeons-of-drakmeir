// Squash and stretch (Eric 2026-12-23: "a little squish movement, since we don't have animations").
// Sprites mode only. Every creature picture is scaled about its feet, so nothing floats or sinks:
//   idle    a slow breath, each creature on its own rhythm: the upper body rises a pixel or two and
//           settles (never resized: that sent a line of doubled pixels through them, Eric
//           2026-12-23); fliers hover and bob by whole pixels; big ones and sleepers breathe slower
//           and deeper; skeletons not at all
//   step    a little stretch mid-step and a squash on landing
//   attack  a stretch toward the target while it lunges
//   hit     a squash when struck, bigger for a bigger blow (slimes wobble more)
//   fall    a body thuds down flat for a moment as it falls
// Settings: visuals.json squish (the amounts, Claude's); the idle motion can be turned off in the
// ☰ menu (settings idleMotion), and is off when the device asks for reduced motion.

import { getSettings } from '../core/settings.js?v=0.20.14';

export function createSquish(cfg, motion, bumps, now, realNow, bumpMs) {
  const hits = new Map(); // id -> { start, k }
  const falls = new WeakMap(); // body -> start
  let fallUntil = -Infinity; // the last fall still playing
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const on = () => !!cfg && getSettings()?.display !== 'ascii';
  const idleOn = () => on() && !reduced && getSettings()?.idleMotion !== false;

  // Each creature's own place in its breath, from its id, so they never pulse together.
  const phase = (id) => { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return (h % 1000) / 1000; };

  function profileOf(m) {
    const p = cfg.profiles;
    if (m === 'player') return p.hero;
    if (cfg.byType?.[m.type]) return p[cfg.byType[m.type]];
    if (m.asleep) return p.sleep;
    if (m.flies) return p.hover;
    if ((m.size ?? 1) > 1 || m.tier === 'boss') return p.big;
    return p.breathe;
  }

  const bell = (t) => (t > 0 && t < 1 ? Math.sin(Math.PI * t) : 0); // 0 -> 1 -> 0

  return {
    // A blow landed (renderer's damage popup): how hard, against its most HP.
    hit(id, damage, maxHp) {
      if (!on()) return;
      const share = maxHp > 0 ? Math.min(1, (damage / maxHp) * 2) : 0.5;
      hits.set(id, { start: now(), k: cfg.hitMin + (cfg.hitMax - cfg.hitMin) * share });
    },

    // How to draw this creature now: { sx, sy, lift } (lift in tiles, up), or null when unchanged.
    of(id, m) {
      if (!on()) return null;
      let sx = 1, sy = 1, lift = 0;
      const prof = profileOf(m);
      let rise = 0;
      if (prof && idleOn()) { // not resized (that sent a line of doubled pixels through them): the upper body rises whole pixels
        const s = 0.5 + 0.5 * Math.sin((realNow() / prof.period + phase(id)) * Math.PI * 2);
        rise = (prof.rise ?? 0) * s;
        lift += (prof.bob ?? 0) * s;
      }
      const t = now();
      const mv = motion.get(id);
      if (mv && mv.start !== Infinity && (mv.fx !== mv.tx || mv.fy !== mv.ty)) {
        const e = (t - mv.start) / mv.ms;
        const up = bell(e) * cfg.step;
        const land = bell((t - mv.start - mv.ms) / cfg.landMs) * cfg.land;
        sy *= (1 + up) * (1 - land);
        sx *= (1 - up * 0.5) * (1 + land);
      }
      const b = bumps.get(id);
      if (b) {
        const k = bell((t - b.start) / bumpMs) * cfg.attack;
        const across = Math.abs(b.dx) >= Math.abs(b.dy);
        if (across) { sx *= 1 + k; sy *= 1 - k * 0.5; } else { sy *= 1 + k; sx *= 1 - k * 0.5; }
      }
      const h = hits.get(id);
      if (h) {
        const u = (t - h.start) / cfg.hitMs;
        if (u >= 1) hits.delete(id);
        else {
          const k = bell(u) * h.k * (prof?.hitScale ?? 1);
          sy *= 1 - k; sx *= 1 + k * 0.6;
        }
      }
      return sx === 1 && sy === 1 && lift === 0 && rise === 0 ? null : { sx, sy, lift, rise, cut: prof?.cut ?? 0.55 };
    },

    // A body that fell this turn thuds down: { sx, sy } for its first moments, else null.
    body(c, turn) {
      if (!on() || c.fellTurn == null || c.fellTurn !== turn) return null;
      let start = falls.get(c);
      if (start == null) { start = now(); falls.set(c, start); fallUntil = start + cfg.fallMs; }
      const u = (now() - start) / cfg.fallMs;
      if (u >= 1) return null;
      const k = (1 - u) * cfg.fall;
      return { sx: 1 + k * 0.6, sy: 1 - k };
    },

    // Something short is playing (a hit, a landing, a fall): keep drawing every frame.
    busy() {
      if (!on()) return false;
      const t = now();
      if (t < fallUntil) return true;
      for (const h of hits.values()) if (t - h.start < cfg.hitMs) return true;
      for (const mv of motion.values()) if (mv.start !== Infinity && t - mv.start < mv.ms + cfg.landMs) return true;
      return false;
    },
    // The idle motion wants a redraw this often (ms), or null when it is off.
    idleFrameMs: () => (idleOn() ? cfg.idleFrameMs : null),
  };
}
