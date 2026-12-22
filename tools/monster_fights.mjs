// Dev tool (never shipped): how hard are the ordinary monsters? A hero built from a run's own floors
// (tools/sim/hero.mjs, as for the bosses) meets ONE monster on the run's last floor, everything else
// cleared, and fights it (tools/sim/fighter.mjs). short = the hero on reaching floor 3, standard = 5, long = 8.
//   node tools/monster_fights.mjs bear,gloomcrawler --tiers plain,champion,unique --seeds 20 --dungeon caves
//   --profiles typical --tactics potions
import { loadData, parseArgs, pct } from './sim/load.mjs';
import { simTools, survey, buildHero } from './sim/hero.mjs';
import { fightTools, fight } from './sim/fighter.mjs';

const { opts, rest } = parseArgs(process.argv.slice(2));
const data = loadData();
const tools = await simTools(data);
const ft = await fightTools(data);
const SEEDS = Number(opts.seeds ?? 20);
const dungeon = Object.values(data.dungeons).find((d) => d.id === (opts.dungeon ?? 'caves'));
const presets = (opts.preset ?? 'short,standard,long').split(',');
const tiers = (opts.tiers ?? 'plain,champion,unique').split(',');
const profile = opts.profiles ?? 'typical';
const tactic = opts.tactics ?? 'potions';
const types = rest.flatMap((r) => r.split(','));
const game = tools.createGame(data, dungeon);
game.dev.lairDoor = () => null; // fight where the hero stands
const surveys = new Map(); // survey once per run length and seed
const surveyed = (preset, seed) => { const k = `${preset}:${seed}`; if (!surveys.has(k)) surveys.set(k, survey(game, data, tools, preset, seed)); return surveys.get(k); };
console.log(`Drakmeir v${data.config.version} · ${dungeon.id} · ${profile}/${tactic} · ${SEEDS} seeds · win % (median lowest HP %, potions drunk per fight)`);
console.log(`  ${'monster'.padEnd(22)}${presets.flatMap((p) => tiers.map((t) => `${p}/${t}`.padEnd(22))).join('')}`);
for (const type of types) {
  const cells = [];
  for (const preset of presets) for (const tier of tiers) {
    const rs = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const run = surveyed(preset, seed);
      buildHero(game, data, tools, run, profile, tools.createRng(tools.hashString(`fight:${profile}:${seed}`)));
      const state = game.getState();
      state.monsters = [];
      const made = game.dev.spawn(type, { tier: tier === 'plain' ? null : tier });
      const m = state.monsters.find((x) => x.id === made?.id);
      if (!m) continue;
      m.aware = true; m.asleep = false;
      state.lairBoss = m;
      let r; try { r = fight(game, data, ft, tactic, 300); } catch (e) { r = { win: false, crash: e.message }; }
      rs.push(r);
    }
    const wins = rs.filter((r) => r.win);
    const hp = wins.length ? Math.round(100 * pct(wins.map((r) => r.hpLeft), 0.5)) : '-';
    const drank = rs.length ? (rs.reduce((s, r) => s + (r.drank ?? 0), 0) / rs.length).toFixed(1) : '-';
    cells.push(`${Math.round((100 * wins.length) / Math.max(1, rs.length))}% (${hp}, ${drank})${rs.some((r) => r.crash) ? '!' : ''}${rs.some((r) => r.stalemate) ? 'T' : ''}`.padEnd(22));
  }
  console.log(`  ${type.padEnd(22)}${cells.join('')}`);
}
