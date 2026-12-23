// Replay-check server checks (docs/replay-check-plan.md): starts a local server on a fresh, empty
// database with a test checker token, and checks the admin endpoints and what boards show.
// Run from server/: npm test. Needs internet (the live game's dungeon list).

import { spawn, execSync } from 'node:child_process';
import { rmSync, readFileSync } from 'node:fs';
import { dailySeed } from '../../app/js/core/rng.js';
import { dailyDungeon } from '../../app/js/core/daily.js';

const PORT = 8796;
const BASE = `http://localhost:${PORT}`;
const STATE = '.wrangler/admin-test-state';
const TOKEN = 'local-test-token-not-a-secret';
// Today's daily dungeon (the pool, app/js/core/daily.js).
const DUNGEON = dailyDungeon(JSON.parse(readFileSync(new URL('../../app/data/config.json', import.meta.url), 'utf8')).daily);

let failures = 0;
const ok = (cond, label, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && extra ? `  -> ${extra}` : ''}`);
  if (!cond) failures++;
};

let unique = 0;
function replay() {
  const c = 'nesw'.repeat(3) + 'e'.repeat(++unique);
  return `REPLAY1.${Buffer.from(JSON.stringify({ v: '0.19.30', d: DUNGEON, m: 'daily', p: 'standard', s: dailySeed(DUNGEON), from: null, c })).toString('base64')}`;
}
async function call(method, path, { body, token } = {}) {
  const headers = { 'Content-Type': 'text/plain' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}
const submit = (name, gold) => call('POST', '/drakmeir/score', { body: { name, won: false, floor: 3, gold, saveVersion: 14, replay: replay() } });
const pending = (token = TOKEN) => call('GET', '/drakmeir/admin/pending', { token });
const verdicts = (list, token = TOKEN) => call('POST', '/drakmeir/admin/verdicts', { body: { verdicts: list }, token });
const today = async () => (await call('GET', `/drakmeir/boards?dungeon=${DUNGEON}&preset=standard`)).json.today.rows;

async function waitForServer(child) {
  for (let i = 0; i < 90; i++) {
    if (child.exitCode !== null) throw new Error('wrangler dev exited');
    try { if ((await fetch(`${BASE}/drakmeir/info`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('server did not start');
}
function stop(child) {
  if (process.platform === 'win32') { try { execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ } } else child.kill();
}

rmSync(STATE, { recursive: true, force: true });
execSync(`npx wrangler d1 migrations apply drakmeir-scores --local --persist-to ${STATE}`, { stdio: 'ignore', shell: true });
const child = spawn(`npx wrangler dev --port ${PORT} --persist-to ${STATE} --var CHECKER_TOKEN:${TOKEN}`, { shell: true, stdio: 'ignore' });

try {
  await waitForServer(child);

  // Without the token the admin paths look like any unknown path.
  ok((await pending(null)).status === 404, 'pending without a token: 404');
  ok((await pending('wrong-token')).status === 404, 'pending with a wrong token: 404');
  ok((await verdicts([], null)).status === 404, 'verdicts without a token: 404');

  const ids = {};
  for (const [name, gold] of [['ALICE', 400], ['BORIS', 300], ['CARLA', 200], ['DMITRI', 100]]) {
    const r = await submit(name, gold);
    ok(r.json.ok, `submit ${name}`, JSON.stringify(r.json));
  }
  const p1 = await pending();
  ok(p1.status === 200 && p1.json.scores.length === 4, 'all new scores are pending', JSON.stringify(p1.json).slice(0, 200));
  for (const s of p1.json.scores) ids[s.gold] = s.id;
  const first = p1.json.scores[0];
  ok(first.version === '0.19.30' && first.replay.startsWith('REPLAY1.') && first.floor === 3 && first.won === false && first.tries === 0,
    'pending scores carry version, replay and claims', JSON.stringify(first).slice(0, 200));
  ok((await today()).every((r) => r.checked === false), 'boards mark unchecked rows (checked: false)');

  // ALICE passes, BORIS fails, CARLA can't be checked (5 tries), DMITRI waits.
  const v = await verdicts([
    { id: ids[400], result: 'ok', found: { won: false, floor: 3, gold: 400, turn: 812 } },
    { id: ids[300], result: 'mismatch', found: { won: false, floor: 2, gold: 12, turn: 300 }, note: 'gold differs' },
  ]);
  ok(v.json.ok && v.json.updated === 2, 'ok and mismatch verdicts saved', JSON.stringify(v.json));
  for (let i = 0; i < 5; i++) await verdicts([{ id: ids[200], result: 'retry', note: 'no commit for 0.19.30' }]);

  const rows = await today();
  const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
  ok(byName.ALICE?.checked === true, 'a passed score shows checked');
  ok(byName.ALICE?.turns === 812, "an ok verdict stores the replay's turn count", JSON.stringify(byName.ALICE));
  ok(!byName.BORIS, 'a mismatched score is hidden from the board');
  ok(byName.CARLA && byName.CARLA.checked === false, 'an uncheckable score stays on the board, unmarked');
  ok(byName.DMITRI && byName.DMITRI.rank === 3, 'ranks close the gap left by the hidden score', JSON.stringify(rows));

  const p2 = await pending();
  ok(p2.json.scores.length === 1 && p2.json.scores[0].id === ids[100], 'only the untouched score is still pending', JSON.stringify(p2.json.scores.map((s) => s.id)));

  // Settled scores can't be changed by the checker again.
  const again = await verdicts([{ id: ids[300], result: 'ok' }, { id: ids[400], result: 'mismatch' }]);
  ok(again.json.updated === 0, 'verdicts on settled scores change nothing', JSON.stringify(again.json));
  ok((await today()).some((r) => r.name === 'ALICE' && r.checked) && !(await today()).some((r) => r.name === 'BORIS'), 'boards unchanged after that');

  // A new score's rank on submit ignores the hidden one.
  const e = await submit('ELENA', 250);
  ok(e.json.ok && e.json.rank.day === 2, 'rank on submit skips hidden scores', JSON.stringify(e.json.rank));

  // Bad verdict bodies.
  ok((await verdicts([{ id: 'x', result: 'ok' }])).status === 400, 'verdict with a bad id rejected');
  ok((await verdicts([{ id: ids[100], result: 'maybe' }])).status === 400, 'unknown verdict rejected');
  ok((await call('POST', '/drakmeir/admin/verdicts', { body: 'nonsense', token: TOKEN })).status === 400, 'garbage body rejected');
  ok((await pending()).json.scores.length === 2, 'rejected bodies changed nothing (DMITRI and ELENA pending)');
} finally {
  stop(child);
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
