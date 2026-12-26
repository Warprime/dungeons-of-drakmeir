// Dev tool (never shipped): can every floor be got through? (Eric 2026-12-24: the number that matters
// is that every level we generate is beatable, if a bit tough.) For each seed and run length every
// floor is built with the game's own code, and from where you arrive it looks for a way to the
// stairs down (on the last floor: a square next to the boss), with the game's own rule for where
// you can walk (movement.js canEnter). No monsters, no fights: only the way through.
//   walk     there on foot (a closed door counts: walking into it opens it)
//   smash    only by breaking something in the way (crate, barrel, barricade, mine cart: all can be broken)
//   secret   only through a secret door
//   BLOCKED  no way at all (a level nobody can win)
//
//   node tools/check_reach.mjs                          every dungeon, the next 365 daily seeds
//   node tools/check_reach.mjs --days 30 --dungeon mines
//   node tools/check_reach.mjs --seeds 300              Free Play seeds 1..300 instead
//
// Exit code 1 if any floor is BLOCKED or has no stairs. (2026-12-24: 4 dungeons x 365 daily seeds x
// short/standard/long = 23,360 floors, none blocked; 114 need something smashed, mostly mine carts.)

import { loadData } from './sim/load.mjs';
import { botTools } from './sim/player-bot.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const data = loadData(); const T = await botTools(data);
const { hashString } = T;
const dungeons = opt('dungeon') ? [opt('dungeon')] : Object.keys(data.dungeons);
const seedCount = opt('seeds') ? Number(opt('seeds')) : null;
const days = Number(opt('days') ?? 365);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const day = (i) => { const t = new Date(); t.setUTCDate(t.getUTCDate() + i); return t.toISOString().slice(0, 10); };

const totals = {}; const problems = []; const notes = [];
for (const d of dungeons) {
  const game = T.createGame(data, data.dungeons[d]);
  const seeds = seedCount ? Array.from({ length: seedCount }, (_, i) => ({ seed: i + 1, mode: 'free', label: `seed ${i + 1}` }))
    : Array.from({ length: days }, (_, i) => ({ seed: hashString(`${d}:${day(i)}`), mode: 'daily', label: `daily ${day(i)}` })); // core/rng.js dailySeed
  for (const preset of ['short', 'standard', 'long']) for (const { seed, mode, label } of seeds) {
    game.start({ preset, mode, seed });
    const s = game.getState();
    for (let f = 1; f <= s.run.totalFloors; f++) {
      if (f > 1) game.dev.goToFloor(f); // builds the same floor as walking down (checked: 69 of 69 floors)
      const w = s.grid.width; const p = s.player; const final = f === s.run.totalFloors;
      const boss = final ? s.monsters.find((m) => m.boss) : null;
      let goal = null;
      if (!final) for (let i = 0; i < s.grid.cells.length; i++) { const t = s.terrain[s.grid.cells[i]]; if (t?.action === 'descend' && !t.win) { goal = [i % w, Math.floor(i / w)]; break; } }
      const at = (x, y) => (final ? boss && T.distanceTo(boss, x, y) <= 1 : x === goal[0] && y === goal[1]);
      const reach = (mode) => {
        const seen = new Set([p.y * w + p.x]); const q = [[p.x, p.y]];
        for (let h = 0; h < q.length; h++) {
          const [x, y] = q[h]; if (at(x, y)) return true;
          for (const [dx, dy] of DIRS) {
            const nx = x + dx, ny = y + dy, k = ny * w + nx;
            if (nx < 0 || ny < 0 || nx >= w || seen.has(k)) continue;
            const t = s.terrain[s.grid.cells[k]]; if (!t) continue;
            const ok = T.canEnter(s, nx, ny) || !!t.opensTo || (mode >= 1 && t.hp) || (mode >= 2 && s.secretDoors?.some((sd) => sd.x === nx && sd.y === ny));
            if (ok) { seen.add(k); q.push([nx, ny]); }
          }
        }
        return false;
      };
      const r = (!final && !goal) || (final && !boss) ? 'NO STAIRS OR BOSS' : reach(0) ? 'walk' : reach(1) ? 'smash' : reach(2) ? 'secret' : 'BLOCKED';
      totals[r] = (totals[r] ?? 0) + 1;
      const line = `${d} ${preset} ${label} floor ${f}${final ? ' (boss)' : ''}: ${r}`;
      if (r === 'BLOCKED' || r === 'NO STAIRS OR BOSS') problems.push(line); else if (r !== 'walk') notes.push(line);
    }
  }
}
console.log(`Drakmeir v${data.config.version} · ${dungeons.join(', ')} · ${seedCount ? `Free Play seeds 1-${seedCount}` : `daily seeds, ${days} days from ${day(0)}`}`);
console.log(totals);
if (args.includes('--list')) console.log(notes.join('\n'));
if (problems.length) { console.log('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
console.log('Every floor can be got through.');
