// Cloud saves (docs/cloud-save-plan.md): a run's long save code kept under a short code.
//   POST /drakmeir/save          { code, short?, key? }  -> { ok, short, key?, expires }
//   GET  /drakmeir/save/<short>                          -> { ok, code, expires } | not-found
//   POST /drakmeir/save/delete   { short, key }          -> { ok }
// The secret key (made with the short code, only sent once) is needed to update or delete a save.

import rules from '../data/rules.json';
import { hashString } from '../../app/js/core/rng.js';
import { loadGameData } from './game-data.js';
import { Reject, sha256, deviceOf, readJson, isoAgo } from './util.js';

const C = rules.cloudSave;
const HOUR = 3600000;
const SHORT = new RegExp(`^[${C.alphabet}]{${C.shortLength}}$`);

// "k7qm-2xpa", "K7QM 2XPA" -> "K7QM2XPA"; null if it can't be a short code.
export function normalizeShort(text) {
  const s = String(text ?? '').toUpperCase().replace(/[\s-]+/g, '');
  return SHORT.test(s) ? s : null;
}

function randomShort() {
  const out = [];
  const bytes = new Uint8Array(32);
  while (out.length < C.shortLength) {
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      // Rejection sampling keeps every character equally likely.
      if (b < 256 - (256 % C.alphabet.length) && out.length < C.shortLength) out.push(C.alphabet[b % C.alphabet.length]);
    }
  }
  return out.join('');
}

const randomKey = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
const expiresFrom = (now) => new Date(now + C.keepDays * 86400000).toISOString();

// Same shape and checksum as app/js/game/save-code.js: <prefix><version>.<z|j><base64url>.<4-char check>.
function looksLikeSave(code, prefix) {
  const m = /^([A-Z]+)(\d+)\.([zj][A-Za-z0-9_-]+)\.([0-9a-z]{4})$/.exec(code);
  if (!m || m[1] !== prefix) return false;
  return hashString(m[3]).toString(36).padStart(4, '0').slice(-4) === m[4];
}

async function readSaveBody(request, env) {
  const body = await readJson(request, C.maxCodeBytes + 1024);
  if (!body || typeof body !== 'object') throw new Reject('bad-request');
  return body;
}

export async function putSave(request, env) {
  const body = await readSaveBody(request, env);
  const code = String(body.code ?? '').replace(/\s+/g, '');
  if (code.length > C.maxCodeBytes) throw new Reject('too-big', 413);
  const { savePrefix } = await loadGameData(env);
  if (!looksLikeSave(code, savePrefix)) throw new Reject('bad-code');

  const device = await deviceOf(request, env);
  const writes = await env.DB.prepare('SELECT COUNT(*) AS n FROM save_writes WHERE device = ?1 AND at > ?2')
    .bind(device, isoAgo(HOUR)).first('n');
  if (writes >= C.maxWritesPerHour) throw new Reject('too-many', 429);

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expires = expiresFrom(now);
  const logWrite = (created) => env.DB.prepare('INSERT INTO save_writes (device, at, created) VALUES (?1, ?2, ?3)').bind(device, nowIso, created ? 1 : 0);

  // Update the run's own short code when the key matches.
  const short = normalizeShort(body.short);
  if (short && typeof body.key === 'string') {
    const row = await env.DB.prepare('SELECT key_hash FROM saves WHERE short = ?1 AND expires_at > ?2').bind(short, nowIso).first();
    if (row) {
      if (row.key_hash !== await sha256(body.key)) throw new Reject('wrong-key', 403);
      await env.DB.batch([
        env.DB.prepare('UPDATE saves SET code = ?2, updated_at = ?3, expires_at = ?4 WHERE short = ?1').bind(short, code, nowIso, expires),
        logWrite(false),
      ]);
      return { ok: true, short, expires };
    }
    // Gone (expired or deleted): fall through and make a new one.
  }

  const made = await env.DB.prepare('SELECT COUNT(*) AS n FROM save_writes WHERE device = ?1 AND at > ?2 AND created = 1')
    .bind(device, isoAgo(HOUR)).first('n');
  if (made >= C.maxNewPerHour) throw new Reject('too-many', 429);

  const key = randomKey();
  const keyHash = await sha256(key);
  for (let tries = 0; tries < 5; tries++) {
    const fresh = randomShort();
    const inserted = await env.DB.prepare(
      `INSERT INTO saves (short, key_hash, code, device, created_at, updated_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6) ON CONFLICT (short) DO NOTHING RETURNING short`,
    ).bind(fresh, keyHash, code, device, nowIso, expires).first('short');
    if (inserted) {
      await logWrite(true).run();
      return { ok: true, short: fresh, key, expires, created: true };
    }
  }
  throw new Error('could not find a free short code');
}

export async function getSave(shortText, env) {
  const short = normalizeShort(shortText);
  if (!short) throw new Reject('bad-short');
  const row = await env.DB.prepare('SELECT code, expires_at FROM saves WHERE short = ?1 AND expires_at > ?2')
    .bind(short, new Date().toISOString()).first();
  if (!row) throw new Reject('not-found', 404);
  return { ok: true, short, code: row.code, expires: row.expires_at };
}

export async function deleteSave(request, env) {
  const body = await readSaveBody(request, env);
  const short = normalizeShort(body.short);
  if (!short || typeof body.key !== 'string') throw new Reject('bad-request');
  const row = await env.DB.prepare('SELECT key_hash FROM saves WHERE short = ?1').bind(short).first();
  if (!row) return { ok: true }; // already gone
  if (row.key_hash !== await sha256(body.key)) throw new Reject('wrong-key', 403);
  await env.DB.prepare('DELETE FROM saves WHERE short = ?1').bind(short).run();
  return { ok: true };
}

// Daily job: drop expired saves and old write records.
export async function cleanUp(env) {
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM saves WHERE expires_at <= ?1').bind(now),
    env.DB.prepare('DELETE FROM save_writes WHERE at <= ?1').bind(isoAgo(86400000)),
  ]);
}
