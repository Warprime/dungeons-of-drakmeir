// Dev tool (never shipped): "the live game unchanged" check (Eric 2026-12-23: unreleased dungeons
// are built on the live version, so work on them must not quietly change the released ones).
// For every released dungeon (config daily eras, as of today) it builds fixed seeds' floors and
// plays a few turns on some, and compares a fingerprint of each with tools/live-baseline.json.
//
//   node tools/check_live.mjs            compare with the baseline (exit 1 if anything changed)
//   node tools/check_live.mjs --update   write the baseline (after a push, or after a change to the
//                                        live game that was meant: a fix, a balance change)
//   node tools/check_live.mjs --seeds 6  fewer seeds (default 12)
//
// What a change means: floors that build differently also change old save codes and leaderboard
// replays (config save version). Run it before every push; if it fails, either the change was meant
// (say so, then --update) or unreleased work leaked into the live game (fix that first).

import fs from 'fs';
import path from 'path';
import { loadData, loadModule, parseArgs, ROOT } from './sim/load.mjs';

const { opts } = parseArgs(process.argv.slice(2));
const SEEDS = Number(opts.seeds ?? 12);
const PRESET = 'long'; // the most floors
const PLAY_FLOORS = [1, 3]; // floors where a few turns are played too
const PLAY_TURNS = 30;
const FILE = path.join(ROOT, 'tools', 'live-baseline.json');

const data = loadData();
const { createGame } = await loadModule(data, 'game/game.js');
const { EventBus } = await loadModule(data, 'core/event-bus.js');
const { hashString } = await loadModule(data, 'core/rng.js');
const daily = await loadModule(data, 'core/daily.js');
// Released today (older builds, before releases: today's pool).
const isReleased = daily.isReleased ?? ((cfg, id) => daily.dailyPool(cfg).includes(id));

const live = Object.values(data.dungeons).filter((d) => !d.testOnly && isReleased(data.config.daily, d.id)).map((d) => d.id).sort();

// The parts of a floor a player would notice, as a short hash.
function fingerprint(s) {
  const monsters = s.monsters.map((m) => [m.type, m.x, m.y, m.hp, m.tier ?? '', (m.traits ?? []).join('+'), m.asleep ? 1 : 0]);
  const parts = [s.grid.cells.join(''), monsters, s.items ?? [], s.traps ?? [], s.chests ?? [], s.secretDoors ?? [], s.corpses?.map((c) => [c.type, c.x, c.y]) ?? [],
    [s.player.x, s.player.y, s.player.hp]];
  return hashString(JSON.stringify(parts)).toString(36);
}

function wait(game) {
  game.getState().player.pendingPerks = 0;
  EventBus.emit('command', { t: 'wait' });
}

const result = {};
for (const id of live) {
  const game = createGame(data, data.dungeons[id] ?? Object.values(data.dungeons).find((d) => d.id === id));
  result[id] = {};
  for (let seed = 1; seed <= SEEDS; seed++) {
    game.start({ preset: PRESET, mode: 'free', seed });
    game.dev.setGod(true);
    const floors = game.getState().run.totalFloors;
    const marks = [];
    for (let f = 1; f <= floors; f++) {
      if (f > 1) game.dev.goToFloor(f);
      marks.push(fingerprint(game.getState()));
      if (PLAY_FLOORS.includes(f)) {
        for (let t = 0; t < PLAY_TURNS; t++) wait(game);
        marks.push(fingerprint(game.getState()));
      }
    }
    result[id][seed] = marks;
  }
}

if (opts.update) {
  const out = { _note: 'tools/check_live.mjs fingerprints of the released dungeons. Remake with --update after a push or a meant change.', version: data.config.version, made: new Date().toISOString().slice(0, 10), seeds: SEEDS, preset: PRESET, dungeons: result };
  fs.writeFileSync(FILE, JSON.stringify(out, null, 1) + '\n');
  console.log(`Baseline written for ${live.join(', ')} (v${data.config.version}, ${SEEDS} seeds).`);
  process.exit(0);
}

if (!fs.existsSync(FILE)) { console.error('No baseline yet: run with --update first.'); process.exit(1); }
const base = JSON.parse(fs.readFileSync(FILE, 'utf8'));
let changed = 0;
console.log(`Live game check: ${live.join(', ')} vs baseline v${base.version} (${base.made}).`);
for (const id of live) {
  const was = base.dungeons[id];
  if (!was) { console.log(`  ${id}: not in the baseline (released since?)`); changed++; continue; }
  const diffs = [];
  for (let seed = 1; seed <= Math.min(SEEDS, base.seeds); seed++) {
    const a = was[seed] ?? [], b = result[id][seed];
    const bad = b.map((m, i) => (m !== a[i] ? i : -1)).filter((i) => i >= 0);
    if (bad.length) diffs.push(`seed ${seed} (${bad.length} of ${b.length})`);
  }
  if (diffs.length) { changed++; console.log(`  ${id}: CHANGED: ${diffs.join(', ')}`); } else console.log(`  ${id}: unchanged`);
}
for (const id of Object.keys(base.dungeons)) if (!live.includes(id)) console.log(`  ${id}: in the baseline but not released now`);
console.log(changed ? 'The live game would change. Meant (a fix, a balance change)? Then --update. If not, unreleased work leaked into it.' : 'The live game is unchanged.');
process.exit(changed ? 1 : 0);
