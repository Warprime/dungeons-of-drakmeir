// Dev tool (never shipped): Boss testing phase 1. How strong is the hero when they reach the boss?
// For each run length, builds every floor of many seeds with the game's own code and makes a weak,
// typical and strong hero from what was there (tools/sim/hero.mjs: profiles, perk and gear rules).
//
//   node tools/check_power.mjs                         short, standard, long; 100 seeds
//   node tools/check_power.mjs --seeds 200 --dungeon test-mine --preset short

import { loadData, parseArgs, pct } from './sim/load.mjs';
import { simTools, survey, buildHero, PROFILES } from './sim/hero.mjs';

const { opts } = parseArgs(process.argv.slice(2));
const data = loadData();
const tools = await simTools(data);
const SEEDS = Number(opts.seeds ?? 100);
const dungeonId = opts.dungeon ?? data.config.activeDungeon;
const dungeon = Object.values(data.dungeons).find((d) => d.id === dungeonId);
const presets = opts.preset ? [opts.preset] : Object.keys(data.config.runPresets);
const game = tools.createGame(data, dungeon);

console.log(`Drakmeir v${data.config.version} · ${dungeonId} · ${SEEDS} seeds · hero on arriving at the boss (median, 25th-75th)`);
const range = (list, f = (v) => v) => `${f(pct(list, 0.5))} (${f(pct(list, 0.25))}-${f(pct(list, 0.75))})`;
for (const preset of presets) {
  const floors = data.config.runPresets[preset];
  console.log(`\n${preset} (boss on floor ${floors})`);
  console.log('  profile   level        max HP        avg dmg         armor      healing   fire/wands   weapons seen');
  const runs = [];
  for (let seed = 1; seed <= SEEDS; seed++) runs.push(survey(game, data, tools, preset, seed));
  for (const name of Object.keys(PROFILES)) {
    const heroes = runs.map((run) => buildHero(game, data, tools, run, name, tools.createRng(tools.hashString(`power:${name}:${run.seed}`))));
    const col = (k, f) => range(heroes.map((h) => h[k]), f).padEnd(14);
    const weapons = {};
    for (const h of heroes) weapons[h.weapon] = (weapons[h.weapon] ?? 0) + 1;
    const top = Object.entries(weapons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w, n]) => `${w} ${Math.round((100 * n) / heroes.length)}%`).join(', ');
    console.log(`  ${name.padEnd(9)} ${col('level')}${col('hp')}${col('avgDamage', (v) => v.toFixed(1))}${col('armor')}${col('healing').slice(0, 10)}${col('fire').slice(0, 13)}${top}`);
  }
}
