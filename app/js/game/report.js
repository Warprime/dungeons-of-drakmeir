// Debug report (the Copy report button): everything Claude needs to understand a run from one paste.

import { chebyshev } from './grid.js?v=0.20.15';
import { itemName } from './items.js?v=0.20.15';
import { packReplay } from './replay-code.js?v=0.20.15';
import { BUILD, isStale } from '../core/build.js?v=0.20.15';

export function runReport({ state, catalog, config, monsterDef, logTail, dungeon }) {
  const p = state.player;
  const r = state.run;
  const nm = (it) => (it ? itemName(catalog, it, state) + (it.hidden ? '(hidden+' + it.upgrade + ')' : '') : '-');
  const near = state.monsters.filter((m) => m.hp > 0 && chebyshev(m.x, m.y, p.x, p.y) <= 8)
    .map((m) => `${monsterDef(m).name}${m.boss ? '[boss]' : ''}${m.promo ? '[' + m.promo.tier + ']' : ''} ${m.hp}/${m.maxHp} @${m.x},${m.y}${m.aware ? ' aware' : ''}${m.broken ? ' broken' : ''}`);
  return [
    `Drakmeir report · v${BUILD}${isStale(config.version) ? ` (OUT OF DATE: data is v${config.version}, reload the page)` : ''} · ${state.tale?.name} · ${r.mode} · ${r.preset} · seed ${r.seed}`,
    `Result: ${state.dead ? `died on floor ${r.floor} (${state.killer})` : state.won ? `won on floor ${r.floor}` : `playing, floor ${r.floor}`} · turn ${r.turn}`,
    `Player: Lv ${p.level} (${p.xp} XP) · HP ${p.hp}/${p.maxHp} · DMG ${p.stats.damage.join('-')} · ARM ${p.stats.armor} · GLOW ${p.glow} · @${p.x},${p.y}`,
    `Perks: ${Object.entries(p.perks ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || '-'}`,
    `Equipped: ${Object.entries(p.equip).filter(([, it]) => it).map(([s, it]) => `${s}=${nm(it)}`).join(', ')}`,
    `Pack: ${p.pack.map(nm).join(', ') || '-'}`,
    `Nearby (8): ${near.join('; ') || '-'}`,
    'Log:', ...logTail,
    '',
    'Replay code (lets the developer play back your whole run: tools/replay.mjs):',
    packReplay(state, { version: BUILD, dungeonId: dungeon.id }),
  ].join('\n');
}
