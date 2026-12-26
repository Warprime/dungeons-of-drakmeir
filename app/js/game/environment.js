// The systemic environment: tile states (burning, frozen, electrified, steam, wet)
// and how elements change them. Rules come from interactions.json; numbers from
// materials.json and elements.json.
//
// state.env = Map key -> { burning?, exposure?, frozen?, electrified?, steam?, wet? }

import { key, getCell, setCell, DIRS_8, inBounds } from './grid.js?v=0.20.19';

export function createEnvironment(data) {
  const { terrain, materials, elements, interactions } = data;

  const terrainAt = (state, x, y) => terrain[getCell(state.grid, x, y)];
  const materialOf = (t) => (t ? materials[t.material] ?? {} : {});
  const cellState = (state, x, y) => state.env.get(key(x, y));

  function ensure(state, x, y) {
    const k = key(x, y);
    if (!state.env.has(k)) state.env.set(k, {});
    return state.env.get(k);
  }

  function clean(state, x, y) {
    const k = key(x, y);
    const s = state.env.get(k);
    if (s && !Object.keys(s).length) state.env.delete(k);
  }

  // ---- tile properties used by the interaction table ----
  function props(state, x, y) {
    const t = terrainAt(state, x, y);
    const mat = materialOf(t);
    const s = cellState(state, x, y) ?? {};
    return {
      burning: !!s.burning,
      frozen: !!s.frozen,
      // An oil coat (coatOil) burns whatever it's on, wet or not.
      flammable: (!!mat.flammable || !!s.oiled) && !s.burning && !s.frozen && (!s.wet || !!s.oiled),
      freezable: !!mat.freezes && !s.frozen,
      conductive: !!mat.conductsLightning || !!s.wet,
      dry: !mat.conductsLightning && !t?.blocksMove,
    };
  }

  function flammableOf(state, x, y) {
    if (cellState(state, x, y)?.oiled) return materials.oil.flammable;
    return materialOf(terrainAt(state, x, y)).flammable ?? null;
  }

  // An Oil Flask's splash on a square that can't become an oil square (track, rubble, a banner, a web):
  // a coat of oil that burns like oil (its numbers, materials.json oil) and leaves the square as it was.
  // Not on walls or anything in the way, nor on water or the squares rules.notCoated names. true if coated.
  function coatOil(state, x, y, rules = {}) {
    const cell = getCell(state.grid, x, y);
    const t = terrain[cell];
    if (!t || t.blocksMove || t.blocksSight || cell === 'oil' || cellState(state, x, y)?.burning) return false; // on a fire: it burns there
    if ((rules.notCoated ?? []).includes(cell) || (rules.notCoatedMaterials ?? []).includes(t.material)) return false;
    ensure(state, x, y).oiled = true;
    return true;
  }

  // ---- results ----
  const results = {
    ignite(state, x, y) {
      const f = flammableOf(state, x, y);
      const s = ensure(state, x, y);
      delete s.exposure;
      delete s.oiled; // the coat burns away
      // age 0: a fire can't spread on the turn it starts, so every hop takes at least one turn.
      s.burning = { turnsLeft: f.burnTurns, total: f.burnTurns, glow: f.glow, age: 0 };
      return 'ignited';
    },
    melt(state, x, y) {
      const s = ensure(state, x, y);
      delete s.frozen;
      clean(state, x, y);
      return 'melted';
    },
    extinguish(state, x, y) {
      const s = ensure(state, x, y);
      delete s.burning;
      clean(state, x, y);
      return 'extinguished';
    },
    extinguishWithSteam(state, x, y) {
      results.extinguish(state, x, y);
      ensure(state, x, y).steam = elements.water.steamTurns;
      return 'steam';
    },
    freeze(state, x, y) {
      ensure(state, x, y).frozen = true;
      return 'frozen';
    },
    wet(state, x, y) {
      ensure(state, x, y).wet = true;
      return 'wet';
    },
    electrify(state, x, y) {
      // Lightning floods through every connected conductive tile.
      const hit = [];
      const seen = new Set([key(x, y)]);
      const queue = [[x, y]];
      while (queue.length) {
        const [cx, cy] = queue.shift();
        ensure(state, cx, cy).electrified = elements.lightning.electrifiedTurns;
        hit.push([cx, cy]);
        for (const [dx, dy] of DIRS_8) {
          const nx = cx + dx;
          const ny = cy + dy;
          const k = key(nx, ny);
          if (seen.has(k) || !inBounds(state.grid, nx, ny)) continue;
          seen.add(k);
          if (props(state, nx, ny).conductive) queue.push([nx, ny]);
        }
      }
      return { electrified: hit };
    },
  };

  // Applies an element to a tile using the first matching rule in interactions.json.
  function applyElement(state, element, x, y) {
    const rules = interactions[element] ?? {};
    const p = props(state, x, y);
    for (const [property, result] of Object.entries(rules)) {
      if (property.startsWith('_')) continue;
      if (p[property]) return results[result](state, x, y);
    }
    return null;
  }

  // Tiles that could catch if (x, y) is lit: the connected flammable region. Used for previews.
  function burnRegion(state, x, y) {
    const region = [];
    if (!props(state, x, y).flammable) return region;
    const seen = new Set([key(x, y)]);
    const queue = [[x, y]];
    while (queue.length) {
      const [cx, cy] = queue.shift();
      region.push([cx, cy]);
      for (const [dx, dy] of DIRS_8) {
        const k = key(cx + dx, cy + dy);
        if (!seen.has(k) && props(state, cx + dx, cy + dy).flammable) {
          seen.add(k);
          queue.push([cx + dx, cy + dy]);
        }
      }
    }
    return region;
  }

  // A burst of flame on any tile: flammable tiles ignite normally; bare floor gets a short
  // surface fire at the given intensity (1 = full, 0.5 = half). Water and walls don't burn.
  // byPlayer: you started it (Elementalist adds to it; fire that spreads from it doesn't carry this).
  function flame(state, x, y, { intensity = 1, turns = 2, byPlayer = false }) {
    const t = terrainAt(state, x, y);
    if (!t || t.blocksSight) return null;
    if (props(state, x, y).flammable) {
      const r = results.ignite(state, x, y);
      const b = cellState(state, x, y)?.burning;
      if (byPlayer && b) b.byPlayer = true;
      return r;
    }
    if (materialOf(t).conductsLightning || cellState(state, x, y)?.burning) return null; // water, metal
    const s = ensure(state, x, y);
    s.burning = { turnsLeft: turns, total: turns, glow: Math.max(1, Math.round(3 * intensity)), intensity, age: 0, surface: true, byPlayer };
    return 'flame';
  }

  // Connected tiles lightning would run through from (x, y). Used for previews.
  function conductiveRegion(state, x, y) {
    if (!props(state, x, y).conductive) return [[x, y]];
    const region = [];
    const seen = new Set([key(x, y)]);
    const queue = [[x, y]];
    while (queue.length) {
      const [cx, cy] = queue.shift();
      region.push([cx, cy]);
      for (const [dx, dy] of DIRS_8) {
        const k = key(cx + dx, cy + dy);
        if (!seen.has(k) && inBounds(state.grid, cx + dx, cy + dy) && props(state, cx + dx, cy + dy).conductive) {
          seen.add(k);
          queue.push([cx + dx, cy + dy]);
        }
      }
    }
    return region;
  }

  // One environment turn: fire spreads and burns down; steam and sparks fade.
  function tick(state, rng) {
    const burningNow = [];
    for (const [k, s] of state.env) if (s.burning) burningNow.push(k.split(',').map(Number));
    const spreading = burningNow.filter(([x, y]) => cellState(state, x, y).burning.age >= 1);

    // Exposure: flammable neighbours of established fires count turns spent next to them.
    const exposedThisTurn = new Set();
    for (const [x, y] of spreading) {
      for (const [dx, dy] of DIRS_8) {
        const nx = x + dx;
        const ny = y + dy;
        const k = key(nx, ny);
        if (exposedThisTurn.has(k) || !props(state, nx, ny).flammable) continue;
        exposedThisTurn.add(k);
      }
    }
    const ignited = [];
    for (const k of exposedThisTurn) {
      const [x, y] = k.split(',').map(Number);
      const s = ensure(state, x, y);
      s.exposure = (s.exposure ?? 0) + 1;
      const f = flammableOf(state, x, y);
      if (s.exposure >= f.igniteDelay && (f.spreadChance >= 1 || rng.chance(f.spreadChance))) ignited.push([x, y]);
    }
    // Exposure resets on tiles no longer next to fire.
    for (const [k, s] of state.env) if (s.exposure && !exposedThisTurn.has(k)) { delete s.exposure; }

    // Burn down existing fires (new ones start next turn).
    const burnedOut = [];
    for (const [x, y] of burningNow) {
      const s = cellState(state, x, y);
      if (s.burning.age === 0) continue; // a fire lit this turn burns its full time
      s.burning.turnsLeft -= 1;
      if (s.burning.turnsLeft <= 0) {
        const surface = s.burning.surface;
        delete s.burning;
        delete s.oiled;
        const into = terrainAt(state, x, y).burnsTo;
        if (into && !surface) setCell(state.grid, x, y, into);
        if (elements.fire.emberTurns > 0) s.embers = elements.fire.emberTurns + 1; // +1: decremented below this turn
        burnedOut.push([x, y]);
      }
    }
    for (const [x, y] of ignited) results.ignite(state, x, y);
    for (const s of state.env.values()) if (s.burning) s.burning.age += 1;

    for (const [k, s] of [...state.env]) {
      if (s.steam && --s.steam <= 0) delete s.steam;
      if (s.embers && --s.embers <= 0) delete s.embers;
      if (s.electrified && --s.electrified <= 0) delete s.electrified;
      if (!Object.keys(s).length) state.env.delete(k);
    }
    return { ignited, burnedOut };
  }

  // Light from fires: glow shrinks as the fire burns out; embers light only their own tile.
  function fireLights(state) {
    const lights = [];
    for (const [k, s] of state.env) {
      const [x, y] = k.split(',').map(Number);
      if (s.burning) {
        const { turnsLeft, total, glow, intensity = 1 } = s.burning;
        // A big fire lights a big area, like Glowing Fungus (Eric 2026-12-18): +glowPerNeighbor for each
        // burning square beside it (not diagonal).
        const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => state.env.get(`${x + dx},${y + dy}`)?.burning).length;
        lights.push({ x, y, glow: Math.max(1, Math.ceil(glow * (turnsLeft / total))) + n * (elements.fire.glowPerNeighbor ?? 0), intensity });
      } else if (s.embers) {
        lights.push({ x, y, glow: 0, intensity: elements.fire.emberIntensity });
      }
    }
    return lights;
  }

  return {
    applyElement, tick, burnRegion, conductiveRegion, fireLights, props, flame, coatOil,
    // Fire damage on a tile scales with its flame intensity.
    fireDamageAt: (state, x, y) => {
      const b = cellState(state, x, y)?.burning;
      return b ? Math.ceil(elements.fire.damagePerTurn * (b.intensity ?? 1)) : 0;
    },
    isBurning: (state, x, y) => !!cellState(state, x, y)?.burning,
    playerFire: (state, x, y) => !!cellState(state, x, y)?.burning?.byPlayer, // Elementalist
    isFrozen: (state, x, y) => !!cellState(state, x, y)?.frozen,
    fireColor: elements.fire.color,
    fireDamage: elements.fire.damagePerTurn,
    lightningDamage: elements.lightning.damage,
  };
}
