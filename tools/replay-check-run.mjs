// Dev/checker tool (never shipped): replays leaderboard runs with ONE copy of the game's code and
// says where each run really ends. Started by tools/check-scores.mjs once per game version, in its
// own process, so two versions' modules never mix.
//   node tools/replay-check-run.mjs <app folder> < runs.json   ->   results JSON on stdout
// runs.json: [{ id, replay }]. Result per run: { id, ended, won, floor, gold, turn } or { id, error }.
// Uses only the parts of the game API that every 0.19.x version has: createGame, start, the
// 'command' / 'perk:choose' / 'pack:sort' events and getState().

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const app = path.resolve(process.argv[2]);
const runs = JSON.parse(fs.readFileSync(0, 'utf8'));

const data = {};
for (const file of JSON.parse(fs.readFileSync(path.join(app, 'data/manifest.json'), 'utf8'))) {
  const keys = file.replace(/\.json$/, '').split('/').map((k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()));
  let node = data;
  for (const k of keys.slice(0, -1)) node = node[k] ??= {};
  node[keys[keys.length - 1]] = JSON.parse(fs.readFileSync(path.join(app, 'data', file), 'utf8'));
}
const load = (rel) => import(`${pathToFileURL(path.join(app, 'js', rel)).href}?v=${data.config.version}`);
const { EventBus } = await load('core/event-bus.js');
const { createGame } = await load('game/game.js');
const { unpackReplay } = await load('game/replay-code.js');

const results = [];
for (const { id, replay } of runs) {
  let game = null;
  try {
    const rp = unpackReplay(replay);
    const dungeon = Object.values(data.dungeons).find((d) => d.id === rp.d);
    if (!dungeon) throw new Error(`unknown dungeon ${rp.d}`);
    game = createGame(data, dungeon);
    game.start({ preset: rp.p, mode: rp.m, seed: rp.s, cls: rp.k }); // cls: older versions ignore it
    for (const cmd of rp.commands) {
      if (cmd.t === 'perk') { if (cmd.path) EventBus.emit('perk:path', cmd.path); EventBus.emit('perk:choose', cmd.id); } // the card (before 0.20.27: a path, then a perk)
      else if (cmd.t === 'reroll') EventBus.emit('perk:reroll'); // 0.20.27 on: gold for a new offer
      else if (cmd.t === 'sort') EventBus.emit('pack:sort');
      else EventBus.emit('command', cmd);
      const s = game.getState();
      if (s.dead || s.won) break;
    }
    const s = game.getState();
    results.push({ id, ended: !!(s.dead || s.won), won: !!s.won, floor: s.run.floor, gold: s.player.gold, turn: s.run.turn });
  } catch (e) {
    results.push({ id, error: String(e?.message ?? e).slice(0, 300) });
  } finally {
    // A finished game ignores commands; make sure an unfinished one does too, before the next run.
    const s = game?.getState?.();
    if (s) s.dead = true;
  }
}
process.stdout.write(JSON.stringify(results));
