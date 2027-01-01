// Dev tool (never shipped): whole runs played by the bots in tools/sim/player-bot.mjs (poor, medium, pro).
//   node tools/run_bots.mjs                                   every bot, caves/mines/sewers, all run lengths, 30 seeds
//   node tools/run_bots.mjs --players medium --dungeon caves --preset short --seeds 100 --json
//   node tools/run_bots.mjs --classes warrior,rogue,mage,ranger --players medium   one column per class
// Prints win % per bot, dungeon and run length (target, Eric 2026-12-23: the medium player wins 70-80%).
import { loadData, parseArgs } from './sim/load.mjs';
import { botTools, playRun, PLAYERS } from './sim/player-bot.mjs';

const { opts } = parseArgs(process.argv.slice(2));
const data = loadData();
const T = await botTools(data);
const SEEDS = Number(opts.seeds ?? 30);
const FIRST = Number(opts.first ?? 1);
const players = (opts.players ?? Object.keys(PLAYERS).join(',')).split(',');
const dungeons = (opts.dungeon ?? 'caves,mines,sewers').split(',');
const presets = (opts.preset ?? Object.keys(data.config.runPresets).join(',')).split(',');
const classes = opts.classes ? opts.classes.split(',') : [undefined];
const all = [];
console.log(`Drakmeir v${data.config.version} · ${SEEDS} seeds · win % (deaths on the way / at the boss / stuck) · median level`);
for (const d of dungeons) {
  const game = T.createGame(data, data.dungeons[d]);
  for (const preset of presets) {
    const row = [];
    for (const who of players) for (const cls of classes) {
      const runs = [];
      for (let seed = FIRST; seed < FIRST + SEEDS; seed++) runs.push({ dungeon: d, preset, player: who, cls, ...playRun(game, data, T, who, preset, seed, cls) });
      all.push(...runs);
      const won = runs.filter((r) => r.won).length;
      const way = runs.filter((r) => r.died && !r.boss).length, boss = runs.filter((r) => r.died && r.boss).length, stuck = runs.filter((r) => r.stuckOn).length;
      const lv = runs.map((r) => r.level).sort((a, b) => a - b)[Math.floor(runs.length / 2)];
      row.push(`${cls ? cls + ' ' : ''}${who} ${Math.round((100 * won) / runs.length)}% (${way}/${boss}/${stuck}) L${lv}`.padEnd(cls ? 36 : 28));
    }
    console.log(`${d} ${preset}`.padEnd(18) + row.join(''));
  }
}
if (opts.json) console.log(JSON.stringify(all));
