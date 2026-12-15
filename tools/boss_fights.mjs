// Dev tool (never shipped): Boss testing phase 2. Simulated boss fights with the game's own code.
// For each boss and run length: seeds that pick that boss; for each, a weak / typical / strong hero
// is built from that run's own floors (tools/sim/hero.mjs), put at the lair door with the rest of
// the floor cleared (the lair and its court stay), and fights with each tactic (tools/sim/fighter.mjs).
//
//   node tools/boss_fights.mjs                                  every boss, all run lengths, 30 seeds
//   node tools/boss_fights.mjs troll --preset short --seeds 100
//   node tools/boss_fights.mjs --dungeon test-mine --tactics potions,items --profiles typical
//   node tools/boss_fights.mjs troll --preset short --log 3     print the first 3 fights' hero and result
//   node tools/boss_fights.mjs --preset long --scale 1.5,1.2   what if the boss had x1.5 health and x1.2 damage

import { loadData, parseArgs, pct } from './sim/load.mjs';
import { simTools, survey, buildHero, PROFILES } from './sim/hero.mjs';
import { fightTools, fight } from './sim/fighter.mjs';

const { opts, rest } = parseArgs(process.argv.slice(2));
const data = loadData();
const tools = await simTools(data);
const ft = await fightTools(data);
const SEEDS = Number(opts.seeds ?? 30);
const dungeonId = opts.dungeon ?? data.config.activeDungeon;
const dungeon = Object.values(data.dungeons).find((d) => d.id === dungeonId);
const presets = opts.preset ? opts.preset.split(',') : Object.keys(data.config.runPresets);
const profiles = opts.profiles ? opts.profiles.split(',') : Object.keys(PROFILES);
const tactics = opts.tactics ? opts.tactics.split(',') : ['melee', 'potions', 'items'];
const LOG = Number(opts.log ?? 0);
// --scale 1.5 (both) or --scale 1.5,1.2 (health, damage): a what-if multiplier on the boss, sim only.
// --court 0.5: a what-if that keeps only half of the boss's court (sim only).
const COURT = Number(opts.court ?? 1);
const [scaleHp, scaleDmg] = String(opts.scale ?? '1').split(',').map(Number).concat([undefined]).map((v, i, a) => v ?? a[0]);
const game = tools.createGame(data, dungeon);
const quiet = console.log;
const wanted = rest.flatMap((r) => r.split(','));
const bosses = game.dev.bossIds().filter((id) => !wanted.length || wanted.includes(id));

const inRoom = (L, m) => L && m.x >= L.x0 && m.x <= L.x1 && m.y >= L.y0 && m.y <= L.y1;

quiet(`${COURT < 1 ? `WHAT-IF: court x${COURT}\n` : ''}${scaleHp !== 1 || scaleDmg !== 1 ? `WHAT-IF: boss health x${scaleHp}, damage x${scaleDmg}\n` : ''}Drakmeir v${data.config.version} · ${dungeonId} · ${SEEDS} seeds per boss and run length · win % (median lowest HP % in the fights won); T3 = 3 fights ran out of turns, ! = a crash`);
quiet(`Profiles: ${profiles.map((p) => `${p} (gets ${PROFILES[p].clear * 100}% of each floor, keeps ${PROFILES[p].keep * 100}% of potions)`).join('; ')}`);
const traitLosses = {};
for (const preset of presets) {
  quiet(`\n=== ${preset} (boss on floor ${data.config.runPresets[preset]}) ===`);
  quiet(`  boss                     ${profiles.flatMap((p) => tactics.map((t) => `${p}/${t}`.padEnd(17))).join('')}`);
  for (const bossId of bosses) {
    const cells = {};
    const seeds = [];
    for (let s = 0; seeds.length < SEEDS;) { s = game.dev.seedFor(bossId, s + 1); if (s == null) break; seeds.push(s); }
    let logged = 0;
    for (const seed of seeds) {
      const run = survey(game, data, tools, preset, seed);
      for (const prof of profiles) {
        for (const tactic of tactics) {
          // Same hero for every tactic: the rng depends on the seed and profile only.
          const hero = buildHero(game, data, tools, run, prof, tools.createRng(tools.hashString(`fight:${prof}:${seed}`)));
          const state = game.getState();
          const b = state.lairBoss;
          if (b && (scaleHp !== 1 || scaleDmg !== 1)) {
            b.maxHp = b.hp = Math.round(b.maxHp * scaleHp);
            b.def = { ...b.def, damage: b.def.damage.map((d) => Math.round(d * scaleDmg)) };
          }
          state.monsters = state.monsters.filter((m) => m.boss || inRoom(state.lair, m) || (m.side && m.side === state.lairBoss?.side));
          if (COURT < 1) {
            const court = state.monsters.filter((m) => !m.boss && m.side && m.side === state.lairBoss?.side);
            const cut = new Set(court.slice(Math.round(court.length * COURT)));
            state.monsters = state.monsters.filter((m) => !cut.has(m));
          }
          let r;
          try { r = fight(game, data, ft, tactic); } catch (err) { r = { win: false, crash: err.message, traits: [] }; }
          (cells[`${prof}/${tactic}`] ??= []).push(r);
          if (!r.win) for (const t of r.traits) { const k = `${bossId} ${t}`; (traitLosses[k] ??= [0, 0])[0]++; }
          for (const t of r.traits) { const k = `${bossId} ${t}`; (traitLosses[k] ??= [0, 0])[1]++; }
          if (logged < LOG) {
            logged++;
            quiet(`    seed ${seed} ${prof}/${tactic}: L${hero.level} ${hero.hp}HP ${hero.damage} arm ${hero.armor} ${hero.weapon}+${hero.left} pack[${hero.pack.join(',')}] perks ${JSON.stringify(hero.perks)}`
              + ` -> ${r.crash ? `CRASH ${r.crash}` : r.win ? `WIN in ${r.turns} turns, ${Math.round(r.hpLeft * 100)}% lowest HP` : `LOSS (${r.killer}) boss at ${Math.round(r.bossHpLeft * 100)}% after ${r.turns}`}; drank ${r.drank}, threw ${r.threw}; traits ${r.traits.join(',')}`);
          }
        }
      }
    }
    const cell = (list) => {
      if (!list?.length) return '-'.padEnd(17);
      const wins = list.filter((r) => r.win);
      const crash = (list.some((r) => r.crash) ? '!' : '') + (list.some((r) => r.stalemate) ? `T${list.filter((r) => r.stalemate).length}` : '');
      const hp = wins.length ? ` (${Math.round(100 * pct(wins.map((r) => r.hpLeft), 0.5))})` : '';
      return `${Math.round((100 * wins.length) / list.length)}%${hp}${crash}`.padEnd(17);
    };
    quiet(`  ${bossId.padEnd(25)}${profiles.flatMap((p) => tactics.map((t) => cell(cells[`${p}/${t}`]))).join('')}`);
  }
}
if (opts.traits) {
  quiet('\nLosses by boss trait (all fights): losses / fights');
  for (const [k, [l, n]] of Object.entries(traitLosses).sort((a, b) => b[1][0] / b[1][1] - a[1][0] / a[1][1])) quiet(`  ${k.padEnd(40)} ${l}/${n} (${Math.round((100 * l) / n)}%)`);
}
