// Dev tool (never shipped): plays back a replay code from a player's Copy report, headless, with
// the game's own code. Usage:
//   node tools/replay.mjs report.txt                 summary + the last 60 log lines
//   node tools/replay.mjs report.txt --from 400      log from turn 400 on
//   node tools/replay.mjs report.txt --turn 412      state (player, monsters nearby) at turn 412
//   node tools/replay.mjs report.txt --map 412       the floor around the player at turn 412, as text
// The file can be the whole pasted report; the REPLAY1. line is found in it.
// The game's version must match the code's version (check out that version's commit if not).

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a));
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? Number(args[i + 1]) : null; };
if (!file) { console.log('usage: node tools/replay.mjs <report.txt> [--from TURN] [--turn TURN] [--map TURN]'); process.exit(1); }

// Data, loaded the way the game's data-loader does it.
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'data/manifest.json'), 'utf8'));
const data = {};
for (const p of manifest) {
  const keys = p.replace(/\.json$/, '').split('/').map((k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()));
  let node = data;
  for (const k of keys.slice(0, -1)) node = node[k] ??= {};
  node[keys[keys.length - 1]] = JSON.parse(fs.readFileSync(path.join(root, 'data', p), 'utf8'));
}
const v = data.config.version;
const load = (p) => import(pathToFileURL(path.join(root, p)).href + `?v=${v}`);
const { EventBus } = await load('js/core/event-bus.js');
const { createGame } = await load('js/game/game.js');
const { unpackReplay } = await load('js/game/replay-code.js');
const { fullName } = await load('js/game/promotion.js');

const text = fs.readFileSync(file, 'utf8');
const line = text.split(/\s+/).find((w) => w.startsWith('REPLAY1.'));
if (!line) { console.log('No REPLAY1. code found in', file); process.exit(1); }
const rp = unpackReplay(line);
if (rp.v !== v) console.log(`WARNING: replay is from v${rp.v}, this checkout is v${v}. Results may differ.`);
const dungeon = Object.values(data.dungeons).find((d) => d.id === rp.d);

const logs = [];
let turnNow = 0;
const addLog = (m) => logs.push({ turn: turnNow, text: typeof m === 'string' ? m : m?.text ?? JSON.stringify(m) });
EventBus.on('log', addLog);
EventBus.on('seq', ({ event, payload }) => { if (event === 'log') addLog(payload); }); // log lines held for turn playback
const game = createGame(data, dungeon);
game.start(rp.from ? { restore: rp.from } : { preset: rp.p, mode: rp.m, seed: rp.s, cls: rp.k });
const s = () => game.getState();

const snapshotAt = () => {
  const st = s();
  const p = st.player;
  const def = (m) => m.def ?? data.monsters.find((d) => d.id === m.type);
  return [
    `Turn ${st.run.turn} · floor ${st.run.floor} · HP ${p.hp}/${p.maxHp} · Lv ${p.level} · ARM ${p.stats.armor} · DMG ${p.stats.damage.join('-')} · GLOW ${p.glow} · @${p.x},${p.y}`,
    `Equipped: ${Object.entries(p.equip).filter(([, it]) => it).map(([k, it]) => `${k}=${it.id}${it.upgrade ? '+' + it.upgrade : ''}`).join(', ')}`,
    `Pack: ${p.pack.map((it) => it.id).join(', ')}`,
    `Conditions: ${JSON.stringify(p.conditions)}`,
    'Monsters within 10:',
    ...st.monsters.filter((m) => m.hp > 0 && Math.max(Math.abs(m.x - p.x), Math.abs(m.y - p.y)) <= 10)
      .map((m) => `  ${fullName(m, def(m))} ${m.hp}/${m.maxHp} @${m.x},${m.y}${m.aware ? ' aware' : ''}${m.boss ? ' [boss]' : ''}`),
  ].join('\n');
};

const mapAt = () => {
  const st = s();
  const p = st.player;
  const glyph = (c) => (c === 'wall' ? '#' : c === 'floor' ? '.' : c.startsWith('water') ? '~' : c === 'oil' ? 'o' : c === 'brazier' ? 'B' : c === 'web' ? '%' : c === 'stairs-down' ? '>' : '+');
  const rows = [];
  for (let y = Math.max(0, p.y - 12); y < Math.min(st.grid.height, p.y + 13); y++) {
    let r = '';
    for (let x = 0; x < st.grid.width; x++) {
      const m = st.monsters.find((o) => o.hp > 0 && o.x === x && o.y === y);
      r += x === p.x && y === p.y ? '@' : m ? (m.boss ? 'T' : 'm') : glyph(st.grid.cells[y * st.grid.width + x]);
    }
    rows.push(r);
  }
  return rows.join('\n') + '\n(@ you, T boss, m monster, o oil, B brazier, ~ water, + other terrain)';
};

const stopAt = opt('turn') ?? opt('map');
let ended = false;
for (const cmd of rp.commands) {
  turnNow = s().run.turn;
  if (stopAt !== null && turnNow >= stopAt) break;
  if (cmd.t === 'perk') { if (cmd.path) EventBus.emit('perk:path', cmd.path); EventBus.emit('perk:choose', cmd.id); } // the card (before 0.20.27: a path, then a perk)
  else if (cmd.t === 'reroll') EventBus.emit('perk:reroll'); // 0.20.27 on: gold for a new offer
  else if (cmd.t === 'sort') EventBus.emit('pack:sort');
  else EventBus.emit('command', cmd);
  if (s().dead || s().won) { ended = true; turnNow = s().run.turn; break; }
}

const st = s();
console.log(`${st.tale?.name} · v${rp.v} · ${rp.m} · ${rp.p} · seed ${rp.s} · ${rp.commands.length} actions${rp.from ? ` · continued from a save on floor ${rp.from.f}` : ''}`);
console.log(ended ? (st.dead ? `Result: died on floor ${st.run.floor}, turn ${st.run.turn} (${st.killer})` : `Result: won, turn ${st.run.turn}`) : `Stopped at turn ${st.run.turn}`);
if (opt('map') !== null) console.log(mapAt());
console.log(snapshotAt());
const from = opt('from');
const shown = from !== null ? logs.filter((l) => l.turn >= from) : logs.slice(-60);
console.log('\nLog:');
for (const l of shown) console.log(`  [${l.turn}] ${l.text}`);
