// POST /drakmeir/score: checks a finished run and stores it (docs/leaderboard-plan.md, "Server checks").
// Body (text/plain, JSON): { name, won, floor, gold, turns, saveVersion, replay }. turns (v0.19.93+) is
// the tie-breaker; the replay checker replaces it with the replay's own count.
// Dungeon, run length, mode, seed, class and "continued" come from the replay code, not from the claims.

import rules from '../data/rules.json';
import { dailySeed } from '../../app/js/core/rng.js';
import { dailyDungeon } from '../../app/js/core/daily.js';
import { unpackReplay } from '../../app/js/game/replay-code.js';
import { loadGameData } from './game-data.js';
import { cleanName, isBlocked } from './names.js';
import { utcDays, rankOf } from './boards.js';
import { Reject, sha256, deviceOf, readJson } from './util.js';

const isWhole = (n) => Number.isInteger(n) && n >= 0;

// Which UTC day the run's seed belongs to (today or yesterday), or null.
function seedDay(dungeon, seed) {
  const { today, yesterday } = utcDays();
  for (const day of [today, yesterday]) {
    if (dailySeed(dungeon, new Date(`${day}T12:00:00Z`)) === seed) return day;
  }
  return null;
}

async function check(request, env) {
  const body = await readJson(request);
  if (!body || typeof body.replay !== 'string') throw new Reject('bad-request');

  let run;
  try { run = unpackReplay(body.replay); } catch { throw new Reject('bad-replay'); }
  if (run.m !== 'daily') throw new Reject('not-daily');
  if (run.from) throw new Reject('continued');

  const game = await loadGameData(env);
  // A run from before the dungeons were renamed (black-warren -> caves) goes on the new id's board.
  const dungeon = game.aliases[run.d] ?? run.d;
  if (!game.dungeons.includes(dungeon)) throw new Reject('unknown-dungeon');
  const floors = game.presets[run.p];
  if (!floors) throw new Reject('unknown-preset');

  const day = seedDay(run.d, run.s);
  if (!day) throw new Reject('old-seed');
  // The daily pool (Eric 2026-12-21): only that day's dungeon is ranked. Old-id runs were started
  // before the pool, when the one dungeon was every day's.
  const pooled = game.daily && dailyDungeon(game.daily, day);
  if (pooled && !game.aliases[run.d] && pooled !== dungeon) throw new Reject('wrong-dungeon');

  const won = body.won === true;
  const { floor, gold } = body;
  if (!isWhole(floor) || floor < 1 || floor > floors) throw new Reject('bad-score');
  if (won && floor !== floors) throw new Reject('bad-score');
  if (!isWhole(gold) || gold > rules.maxGold) throw new Reject('bad-score');

  // The class comes from the replay (k), like everything else about the run; none before 0.20.27.
  const cls = run.k == null ? null : String(run.k);
  // (Game data cached from before the release that added classes has no list yet: any short id then.)
  if (cls !== null && (game.classes.length ? !game.classes.includes(cls) : !/^[a-z]{1,12}$/.test(cls))) throw new Reject('unknown-class');

  const name = cleanName(body.name);
  if (isBlocked(name)) throw new Reject('name-blocked');

  return {
    dungeon, preset: run.p, day, name, cls, won: won ? 1 : 0, floor, gold, turns: isWhole(body.turns) ? body.turns : null,
    gameVersion: String(run.v ?? ''), saveVersion: isWhole(body.saveVersion) ? body.saveVersion : null,
    replay: body.replay.replace(/\s+/g, ''),
  };
}

export async function submitScore(request, env) {
  let row;
  try { row = await check(request, env); } catch (e) {
    if (e instanceof Reject) return { status: e.status, body: { ok: false, error: e.code } };
    throw e;
  }

  const device = await deviceOf(request, env);
  const since = new Date(Date.now() - rules.rateLimit.minutes * 60000).toISOString();
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE device = ?1 AND created_at > ?2')
    .bind(device, since).first('n');
  if (recent >= rules.rateLimit.count) return { status: 429, body: { ok: false, error: 'too-many' } };

  // Same run from the same device = a resend. Two players whose runs happen to match (short daily
  // runs on the same seed can) both get on the board.
  const replayHash = await sha256(`${device}:${row.replay}`);
  const inserted = await env.DB.prepare(
    `INSERT INTO scores (dungeon, preset, day, name, won, floor, gold, game_version, save_version, replay, replay_hash, device, created_at, turns, cls)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
     ON CONFLICT (replay_hash) DO NOTHING RETURNING id`,
  ).bind(row.dungeon, row.preset, row.day, row.name, row.won, row.floor, row.gold, row.gameVersion, row.saveVersion,
    row.replay, replayHash, device, new Date().toISOString(), row.turns, row.cls).first('id');
  if (inserted == null) return { status: 409, body: { ok: false, error: 'duplicate' } };

  const rank = await rankOf(env.DB, { ...row, id: inserted });
  return { status: 200, body: { ok: true, name: row.name, dungeon: row.dungeon, preset: row.preset, day: row.day, rank } };
}
