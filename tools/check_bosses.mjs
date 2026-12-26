// Headless boss check: runs the real game code in Node (no browser) for every boss in the
// active dungeon's pools. For each boss, a few seeds that pick it: every floor is generated,
// then on the boss floor the lair and boss are checked, and the monsters play out turns while
// the hero (god mode) waits outside the lair and then inside it. Any crash, a missing boss or
// lair, a lair you can't walk to, or an empty court is reported.
//
//   node tools/check_bosses.mjs                 every boss, 5 seeds each
//   node tools/check_bosses.mjs goblin-warlord  one boss
//   node tools/check_bosses.mjs --seeds 20 --turns 80 --dungeon mines
//
// Exit code 1 if anything failed (so it can run before a push).

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'app');
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const SEEDS = Number(opt('seeds', 5));
const TURNS = Number(opt('turns', 40));
const only = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));

// Same layout as core/data-loader.js: "dungeons/caves.json" -> data.dungeons.caves.
function loadData() {
  const data = {};
  for (const file of JSON.parse(fs.readFileSync(path.join(APP, 'data', 'manifest.json'), 'utf8'))) {
    const keys = file.replace(/\.json$/, '').split('/').map((k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()));
    let node = data;
    for (const k of keys.slice(0, -1)) node = node[k] ??= {};
    node[keys[keys.length - 1]] = JSON.parse(fs.readFileSync(path.join(APP, 'data', file), 'utf8'));
  }
  return data;
}

const data = loadData();
const version = data.config.version;
const load = (rel) => import(`${pathToFileURL(path.join(APP, 'js', rel)).href}?v=${version}`);
const { createGame } = await load('game/game.js');
const { EventBus } = await load('core/event-bus.js');
const { canEnter } = await load('game/movement.js');

const dungeonId = opt('dungeon', data.config.activeDungeon);
const dungeon = Object.values(data.dungeons).find((d) => d.id === dungeonId);
if (!dungeon) { console.error(`No dungeon "${dungeonId}"`); process.exit(1); }

const game = createGame(data, dungeon);
const dev = game.dev;
const key = (x, y) => `${x},${y}`;

// Squares you can walk to from (x, y), by the game's own rule (walls and deep water stop you).
function reachable(state, x, y) {
  const seen = new Set([key(x, y)]);
  const queue = [[x, y]];
  const t = (cx, cy) => data.terrain[state.grid.cells[cy * state.grid.width + cx]];
  const open = (cx, cy) => canEnter(state, cx, cy) || !!t(cx, cy)?.hp || !!t(cx, cy)?.opensTo; // barricades can be chopped; doors opened
  while (queue.length) {
    const [cx, cy] = queue.pop();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const k = key(cx + dx, cy + dy);
      if (!seen.has(k) && open(cx + dx, cy + dy)) { seen.add(k); queue.push([cx + dx, cy + dy]); }
    }
  }
  return seen;
}

// One turn of waiting. A level-up card would hold every command, so none is left pending.
function wait() {
  const state = game.getState();
  state.player.pendingPerks = 0;
  EventBus.emit('command', { t: 'wait' });
}

function checkRun(bossId, seed) {
  const problems = [];
  game.start({ preset: 'standard', mode: 'free', seed });
  dev.setGod(true);
  const state = game.getState();
  const last = state.run.totalFloors;
  for (let f = 2; f <= last; f++) dev.goToFloor(f); // every floor must generate
  const s = game.getState();
  const boss = s.monsters.find((m) => m.boss);
  if (!s.lair) problems.push('no lair');
  if (!boss) return { problems: [...problems, 'no boss'] };
  const L = s.lair;
  const inLair = (m) => L && m.x >= L.x0 && m.x <= L.x1 && m.y >= L.y0 && m.y <= L.y1;
  if (L && !inLair(boss)) problems.push('boss outside its lair');
  // You can walk from the floor's start to the lair.
  const walk = reachable(s, s.player.x, s.player.y);
  let canReach = false;
  if (L) for (let y = L.y0; y <= L.y1 && !canReach; y++) for (let x = L.x0; x <= L.x1; x++) if (walk.has(key(x, y))) { canReach = true; break; }
  if (!canReach) problems.push('lair not reachable on foot');
  // A court boss has its court.
  const court = boss.side ? s.monsters.filter((m) => m !== boss && m.side === boss.side).length : 0;
  const setup = data.bosses.bosses[bossId];
  const minCourt = (setup?.lair?.court?.members ?? []).reduce((n, m) => n + (m.chance == null ? m.count[0] : 0), 0);
  if (court < minCourt) problems.push(`court ${court} < ${minCourt}`);
  const name = `${boss.def?.name ?? boss.type}${boss.promo?.title ? `, ${boss.promo.title}` : ''}`;
  const stats = { name, hp: boss.hp, damage: (boss.def?.damage ?? []).join('-'), armor: boss.def?.armor ?? 0, court, monsters: s.monsters.length };
  // Play it out: waiting outside the lair, then inside it.
  for (let t = 0; t < TURNS; t++) wait();
  const door = dev.lairDoor();
  if (door) dev.teleport(...door);
  for (let t = 0; t < TURNS; t++) wait();
  const after = game.getState();
  if (after.run.turn < TURNS) problems.push(`turns stalled at ${after.run.turn}`);
  stats.turns = after.run.turn;
  stats.bossAlive = !!after.monsters.find((m) => m.boss && m.hp > 0);
  return { problems, stats };
}

// The game logs through the event bus; keep the console quiet.
const bosses = dev.bossIds().filter((id) => !only.length || only.includes(id));
if (!bosses.length) { console.error(`No bosses to check (pools: ${dev.bossIds().join(', ') || 'none'})`); process.exit(1); }
let failed = 0;
console.log(`Drakmeir v${version} · ${dungeon.id} · ${SEEDS} seeds per boss · ${TURNS}+${TURNS} turns each`);
for (const bossId of bosses) {
  let seed = 0;
  const rows = [];
  for (let i = 0; i < SEEDS; i++) {
    seed = dev.seedFor(bossId, seed + 1);
    if (seed == null) { rows.push({ seed: '-', problems: ['no seed picks this boss'] }); break; }
    try {
      rows.push({ seed, ...checkRun(bossId, seed) });
    } catch (err) {
      rows.push({ seed, problems: [`crash: ${err?.stack?.split('\n').slice(0, 3).join(' | ') ?? err}`] });
    }
  }
  const bad = rows.filter((r) => r.problems.length);
  failed += bad.length;
  const s = rows.find((r) => r.stats)?.stats;
  const courts = rows.filter((r) => r.stats).map((r) => r.stats.court);
  console.log(`\n${bad.length ? 'FAIL' : 'ok  '} ${bossId}${s ? `: ${s.name} (${s.hp} HP, ${s.damage}, armor ${s.armor})` : ''}`
    + `${courts.some((c) => c) ? `, court ${Math.min(...courts)}-${Math.max(...courts)}` : ''}`
    + ` · seeds ${rows.map((r) => r.seed).join(' ')}`);
  for (const r of bad) console.log(`     seed ${r.seed}: ${r.problems.join('; ')}`);
}
console.log(failed ? `\n${failed} run(s) with problems.` : '\nAll bosses OK.');
process.exit(failed ? 1 : 0);
