// Light map: every source spreads colored light; overlapping light adds up.
// Sources: the player's light, monsters carrying light, dropped torches, light-emitting terrain.
// brightness at distance d from a source of glow r = (1 - d / (r + 1)) ^ config.light.falloffExponent

import { key, getCell } from './grid.js?v=0.18.22';

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function inCone(sx, sy, tx, ty, facing, coneDegrees) {
  if (sx === tx && sy === ty) return true;
  const angle = Math.atan2(ty - sy, tx - sx);
  const facingAngle = Math.atan2(facing[1], facing[0]);
  let diff = Math.abs(angle - facingAngle);
  if (diff > Math.PI) diff = 2 * Math.PI - diff;
  return diff <= (coneDegrees / 2) * (Math.PI / 180);
}

// Collects every active light source on the floor.
// isMagic(item): whether a floor item glows (items.js isMagical: wands, staffs, rings, amulets, enchanted gear).
export function collectSources(state, lightDefs, extra = [], isMagic = () => false) {
  const byId = (id) => lightDefs.find((d) => d.id === id);
  const sources = [];
  const { player } = state;

  if (player.light) {
    sources.push({ owner: 'player', x: player.x, y: player.y, def: player.light, facing: player.facing });
  }
  for (const m of state.monsters) {
    if (m.hp > 0 && m.carries) sources.push({ owner: m.id, x: m.x, y: m.y, def: byId(m.carries) });
  }
  for (const g of state.groundLights) {
    // Dropped lights dim as they burn down.
    const base = byId(g.source);
    const left = g.turnsLeft / g.total;
    sources.push({
      owner: 'ground', x: g.x, y: g.y,
      def: { ...base, glow: Math.max(1, Math.ceil(base.glow * left)), intensity: 0.35 + 0.65 * left },
    });
  }
  // Fixed lights: daylight at the entrance (cone).
  for (const f of state.fixedLights ?? []) sources.push({ owner: 'ground', x: f.x, y: f.y, def: byId(f.source), facing: f.facing });
  // Lit torches set down on the floor; every magical item glows faintly (blue) (Eric).
  for (const g of state.items ?? []) {
    if (g.lit) sources.push({ owner: 'ground', x: g.x, y: g.y, def: byId(g.item.id) });
    else if (g.item && isMagic(g.item)) sources.push({ owner: 'ground', x: g.x, y: g.y, def: byId('magic-glow') });
  }
  sources.push(...extra);
  const { grid, terrain } = state;
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const lightId = terrain[getCell(grid, x, y)].light;
      if (lightId) sources.push({ owner: 'terrain', x, y, def: byId(lightId) });
    }
  }
  return sources;
}

// Returns Map key -> { intensity, rgb: [r,g,b], strongestGlow, ownersGlow: Map }
export function computeLightMap(sources, vision, config) {
  const lightMap = new Map();
  const exp = config.light.falloffExponent;

  for (const source of sources) {
    const { def } = source;
    const radius = Math.min(config.light.maxRadius, def.glow);
    const rgb = hexToRgb(def.color);
    const reach = vision.visibleFrom(source.x, source.y, radius);

    for (const [k, d] of reach) {
      const [tx, ty] = k.split(',').map(Number);
      if (def.shape === 'cone' && source.facing
          && !inCone(source.x, source.y, tx, ty, source.facing, def.coneDegrees)) continue;
      const amount = (def.intensity ?? 1) * Math.max(0, 1 - d / (radius + 1)) ** exp;
      if (amount <= 0) continue;
      const cell = lightMap.get(k) ?? { intensity: 0, rgb: [0, 0, 0], otherGlow: 0, names: new Set() };
      cell.names.add(def.name ?? def.id);
      cell.intensity += amount;
      cell.rgb = cell.rgb.map((c, i) => c + rgb[i] * amount);
      if (source.owner !== 'player') cell.otherGlow = Math.max(cell.otherGlow, def.glow);
      lightMap.set(k, cell);
    }
  }

  // Normalize color to the dominant hue; clamp brightness to 1.
  for (const cell of lightMap.values()) {
    const total = cell.intensity;
    cell.rgb = cell.rgb.map((c) => Math.round(c / total));
    cell.brightness = Math.min(1, total);
  }
  return lightMap;
}

// What the player can see: lit tiles in line of sight (up to viewDistance), plus adjacent tiles.
// Dark Vision adds unlit tiles within its radius; those are recorded in state.darkSeen (drawn grey).
export function computeVisible(state, vision, lightMap, config) {
  const { player } = state;
  // Everyone's own dark sight (config.light.baseDarkVision) plus perks and jewelry; a potion sets its own total.
  const dv = Math.max(player.conditions?.darkVision?.radius ?? 0, (config.light.baseDarkVision ?? 0) + (player.perkDarkVision ?? 0));
  const sight = vision.visibleFrom(player.x, player.y, Math.max(config.light.viewDistance, dv));
  const visible = new Map();
  state.darkSeen = new Set();
  state.darkSightRadius = dv; // the renderer fades grey sight toward this edge
  for (const [k, d] of sight) {
    if (lightMap.has(k)) visible.set(k, d);
    // The unlit squares next to you are always known; with Dark Vision they look like the rest of
    // what it shows (grey), instead of a black ring around you.
    else if (d < 1.5) { visible.set(k, d); if (dv && d > 0) state.darkSeen.add(k); } // not your own square: you stay in colour
    else if (dv && d <= dv + 0.5) { visible.set(k, d); state.darkSeen.add(k); }
  }
  return visible;
}

// Detection uses the brighter of: the player's own glow, or the strongest other light on their tile.
export function detectionRadius(state, lightMap, config) {
  const { player } = state;
  let glow = player.glow;
  if (config.light.detectionUsesBrightestLightOnTile) {
    const here = lightMap.get(key(player.x, player.y));
    if (here) glow = Math.max(glow, here.otherGlow);
  }
  return Math.max(config.light.minDetection, glow * config.light.detectionPerGlow + (player.stats.noise ?? 0));
}
