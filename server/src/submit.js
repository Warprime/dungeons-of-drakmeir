// POST /drakmeir/score: checks a finished run and stores it (docs/leaderboard-plan.md, "Server checks").
// Body (text/plain, JSON): { name, won, floor, gold, saveVersion, replay }.
// Dungeon, run length, mode, seed and "continued" come from the replay code, not from the claims.

import rules from '../data/rules.json';
import { dailySeed } from '../../app/js/core/rng.js';
import { unpackReplay } from '../../app/js/game/replay-code.js';
import { loadGameData } from './game-data.js';
import { cleanName, isBlocked } from './names.js';
import { utcDays, rankOf } from './boards.js';

class Reject extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}

async function sha256(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const isWhole = (n) => Number.isInteger(n) && n >= 0;

async function readBody(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > rules.maxBodyBytes) throw new Reject('too-big', 413);
  const text = await request.text();
  if (text.length > rules.maxBodyBytes) throw new Reject('too-big', 413);
  try { return JSON.parse(text); } catch { throw new Reject('bad-request'); }
}

// Which UTC day the run's seed belongs to (today or yesterday), or null.
function seedDay(dungeon, seed) {
  const { today, yesterday } = utcDays();
  for (const day of [today, yesterday]) {
    if (dailySeed(dungeon, new Date(`${day}T12:00:00Z`)) === seed) return day;
  }
  return null;
}

async function check(request, env) {
  const body = await readBody(request);
  if (!body || typeof body.replay !== 'string') throw new Reject('bad-request');

  let run;
  try { run = unpackReplay(body.replay); } catch { throw new Reject('bad-replay'); }
  if (run.m !== 'daily') throw new Reject('not-daily');
  if (run.from) throw new Reject('continued');

  const game = await loadGameData(env);
  if (!game.dungeons.includes(run.d)) throw new Reject('unknown-dungeon');
  const floors = game.presets[run.p];
  if (!floors) throw new Reject('unknown-preset');

  const day = seedDay(run.d, run.s);
  if (!day) throw new Reject('old-seed');

  const won = body.won === true;
  const { floor, gold } = body;
  if (!isWhole(floor) || floor < 1 || floor > floors) throw new Reject('bad-score');
  if (won && floor !== floors) throw new Reject('bad-score');
  if (!isWhole(gold) || gold > rules.maxGold) throw new Reject('bad-score');

  const name = cleanName(body.name);
  if (isBlocked(name)) throw new Reject('name-blocked');

  return {
    dungeon: run.d, preset: run.p, day, name, won: won ? 1 : 0, floor, gold,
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

  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const device = (await sha256(`${env.IP_SALT || 'dev-salt'}:${ip}`)).slice(0, 32);
  const since = new Date(Date.now() - rules.rateLimit.minutes * 60000).toISOString();
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE device = ?1 AND created_at > ?2')
    .bind(device, since).first('n');
  if (recent >= rules.rateLimit.count) return { status: 429, body: { ok: false, error: 'too-many' } };

  // Same run from the same device = a resend. Two players whose runs happen to match (short daily
  // runs on the same seed can) both get on the board.
  const replayHash = await sha256(`${device}:${row.replay}`);
  const inserted = await env.DB.prepare(
    `INSERT INTO scores (dungeon, preset, day, name, won, floor, gold, game_version, save_version, replay, replay_hash, device, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
     ON CONFLICT (replay_hash) DO NOTHING RETURNING id`,
  ).bind(row.dungeon, row.preset, row.day, row.name, row.won, row.floor, row.gold, row.gameVersion, row.saveVersion,
    row.replay, replayHash, device, new Date().toISOString()).first('id');
  if (inserted == null) return { status: 409, body: { ok: false, error: 'duplicate' } };

  const rank = await rankOf(env.DB, { ...row, id: inserted });
  return { status: 200, body: { ok: true, name: row.name, dungeon: row.dungeon, preset: row.preset, day: row.day, rank } };
}
