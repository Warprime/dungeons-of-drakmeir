// Endpoints for the replay checker (docs/replay-check-plan.md). Only the checker on GitHub Actions
// calls these, with the CHECKER_TOKEN secret; without it they answer 404 like any unknown path.
//   GET  /drakmeir/admin/pending     scores still waiting for their replay check
//   POST /drakmeir/admin/verdicts    { verdicts: [{ id, result: 'ok' | 'mismatch' | 'retry', found?, note? }] }

import rules from '../data/rules.json';
import { Reject, sha256, readJson } from './util.js';

const R = rules.replayCheck;

// Compares hashes, so the time taken says nothing about how much of the token matched.
export async function isChecker(request, env) {
  const token = env.CHECKER_TOKEN;
  const sent = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token || !sent) return false;
  return (await sha256(sent)) === (await sha256(token));
}

export async function pendingScores(env) {
  const { results } = await env.DB.prepare(
    `SELECT id, dungeon, preset, day, won, floor, gold, game_version, replay, check_tries, created_at
     FROM scores WHERE check_status = 'pending' ORDER BY id LIMIT ?1`,
  ).bind(R.batchSize).all();
  return {
    ok: true,
    scores: results.map((r) => ({ id: r.id, dungeon: r.dungeon, preset: r.preset, day: r.day, won: !!r.won, floor: r.floor, gold: r.gold, version: r.game_version, replay: r.replay, tries: r.check_tries, created: r.created_at })),
  };
}

// ok / mismatch settle a pending score; retry counts a failed attempt, and after maxTries the score
// is left 'unchecked'. Scores that are no longer pending (settled, or reviewed by Eric) are not touched.
export async function saveVerdicts(request, env) {
  const body = await readJson(request);
  const list = body?.verdicts;
  if (!Array.isArray(list) || list.length > R.batchSize) throw new Reject('bad-request');
  const now = new Date().toISOString();
  const statements = [];
  for (const v of list) {
    if (!Number.isInteger(v?.id) || !['ok', 'mismatch', 'retry'].includes(v.result)) throw new Reject('bad-request');
    const note = JSON.stringify({ found: v.found ?? null, note: v.note ?? null }).slice(0, 2000);
    statements.push(v.result === 'retry'
      ? env.DB.prepare(`UPDATE scores SET check_tries = check_tries + 1, check_note = ?2, checked_at = ?3,
          check_status = CASE WHEN check_tries + 1 >= ?4 THEN 'unchecked' ELSE 'pending' END
          WHERE id = ?1 AND check_status = 'pending'`).bind(v.id, note, now, R.maxTries)
      // ok: the replay's own turn count replaces the one the game sent (the tie-breaker, boards.js).
      : env.DB.prepare(`UPDATE scores SET check_status = ?2, check_note = ?3, checked_at = ?4,
          turns = CASE WHEN ?2 = 'ok' AND ?5 IS NOT NULL THEN ?5 ELSE turns END
          WHERE id = ?1 AND check_status = 'pending'`).bind(v.id, v.result, note, now, Number.isInteger(v.found?.turn) ? v.found.turn : null));
  }
  const results = statements.length ? await env.DB.batch(statements) : [];
  return { ok: true, updated: results.reduce((n, r) => n + (r.meta?.changes ?? 0), 0) };
}
