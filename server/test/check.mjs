// Leaderboard server check: starts a local server on a fresh, empty database, sends real-looking
// runs, and checks every rule in docs/leaderboard-plan.md. Run from server/: npm test
// Needs internet (the server reads the live game's dungeon list from GitHub Pages).

import { spawn, execSync } from 'node:child_process';
import { rmSync, readFileSync } from 'node:fs';
import { dailySeed } from '../../app/js/core/rng.js';
import { dailyDungeon, dailyPool } from '../../app/js/core/daily.js';

const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const STATE = '.wrangler/test-state';
// The daily pool picks each day's dungeon (app/js/core/daily.js). Read from this copy of the game
// data, which must match the live one the server reads.
const DAILY = JSON.parse(readFileSync(new URL('../../app/data/config.json', import.meta.url), 'utf8')).daily;
const dayText = (d) => d.toISOString().slice(0, 10);
const dayAt = (offset) => new Date(Date.now() + offset * 86400000);
const DUNGEON = dailyDungeon(DAILY, dayText(dayAt(0)));
const YESTERDAY = dailyDungeon(DAILY, dayText(dayAt(-1))) ?? DUNGEON; // before the pool began: any dungeon
const OTHER = dailyPool(DAILY).find((id) => id !== DUNGEON);

let failures = 0;
const ok = (cond, label, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && extra ? `  -> ${extra}` : ''}`);
  if (!cond) failures++;
};

const day = (offset) => new Date(Date.now() + offset * 86400000);
let unique = 0;
// A replay code shaped like app/js/game/replay-code.js packReplay makes.
function replay({ d = DUNGEON, m = 'daily', p = 'standard', s = dailySeed(d, day(0)), from = null, k } = {}) {
  const c = 'nesw'.repeat(3) + 'e'.repeat(++unique); // different commands each time, so no duplicates
  return `REPLAY1.${Buffer.from(JSON.stringify({ v: '0.19.21', d, m, p, s, from, c, ...(k !== undefined ? { k } : {}) })).toString('base64')}`;
}

async function post(body, headers = {}) {
  const res = await fetch(`${BASE}/drakmeir/score`, {
    method: 'POST', headers: { 'Content-Type': 'text/plain', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, cors: res.headers.get('access-control-allow-origin'), json: await res.json() };
}
const run = (over = {}, rep = {}, headers = {}) =>
  post({ name: 'TESTER', won: false, floor: 2, gold: 50, saveVersion: 11, replay: replay(rep), ...over }, headers);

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
const child = spawn(`npx wrangler dev --port ${PORT} --persist-to ${STATE}`, { shell: true, stdio: 'ignore' });

try {
  await waitForServer(child);

  // Info and CORS
  const info = await (await fetch(`${BASE}/drakmeir/info`)).json();
  ok(info.dungeons.includes(DUNGEON) && !info.dungeons.includes('test-mine'), 'info lists real dungeons, not old ids', JSON.stringify(info.dungeons));
  ok(info.todayDungeon === DUNGEON, "info names today's daily dungeon", `${info.todayDungeon} vs ${DUNGEON}`);
  ok(info.presets.standard === 5, 'info reads run lengths from the game data');
  const pre = await fetch(`${BASE}/drakmeir/score`, { method: 'OPTIONS', headers: { Origin: 'null', 'Access-Control-Request-Method': 'POST' } });
  ok(pre.status === 204 && pre.headers.get('access-control-allow-origin') === '*', 'preflight answered with ACAO *');

  // Rejections (none of these are stored, so they don't use up the rate limit)
  ok((await run({}, { m: 'free' })).json.error === 'not-daily', 'free play rejected');
  ok((await run({}, { from: 'abc' })).json.error === 'continued', 'continued run rejected');
  ok((await run({}, { d: 'nowhere', s: dailySeed('nowhere', day(0)) })).json.error === 'unknown-dungeon', 'unknown dungeon rejected');
  ok((await run({}, { d: OTHER, s: dailySeed(OTHER, day(0)) })).json.error === 'wrong-dungeon', "a pool dungeon that isn't today's rejected", OTHER);
  ok((await run({}, { p: 'huge' })).json.error === 'unknown-preset', 'unknown run length rejected');
  ok((await run({}, { k: 'Not A Class!' })).json.error === 'unknown-class', 'made-up class rejected');
  ok((await run({}, { s: dailySeed(DUNGEON, day(-2)) })).json.error === 'old-seed', 'seed from two days ago rejected');
  ok((await run({}, { s: 12345 })).json.error === 'old-seed', 'made-up seed rejected');
  ok((await run({ floor: 6 })).json.error === 'bad-score', 'floor past the last floor rejected');
  ok((await run({ floor: 0 })).json.error === 'bad-score', 'floor 0 rejected');
  ok((await run({ won: true, floor: 4 })).json.error === 'bad-score', 'win before the last floor rejected');
  ok((await run({ gold: -5 })).json.error === 'bad-score', 'negative gold rejected');
  ok((await run({ gold: 2.5 })).json.error === 'bad-score', 'fractional gold rejected');
  ok((await post('not json')).json.error === 'bad-request', 'garbage body rejected');
  ok((await post({ name: 'X', replay: 'REPLAY1.!!!' })).json.error === 'bad-replay', 'broken replay code rejected');
  for (const rude of ['fuck', 'F U C K', 'fuuuuck', 'Sh1t', 'B!tch', 'ass', 'big ass', 'n1gg3r', 'Torpedo pedo']) {
    ok((await run({ name: rude })).json.error === 'name-blocked', `rude name blocked: "${rude}"`);
  }

  // Stored runs (5): also checks that innocent names pass and the ranking order
  const r1 = await run({ name: 'Classic', floor: 2, gold: 100 }, {}, { Origin: 'null' });
  ok(r1.status === 200 && r1.cors === '*', 'good run stored, with ACAO *', JSON.stringify(r1));
  ok(r1.json.name === 'CLASSIC', 'name upper-cased; CLASSIC not blocked');
  const r2 = await run({ name: 'Grape', floor: 3, gold: 10 });
  ok(r2.json.rank?.day === 1, 'deeper floor beats more gold', JSON.stringify(r2.json));
  const r3 = await run({ name: 'Cockatrice', won: true, floor: 5, gold: 5 });
  ok(r3.json.rank?.day === 1 && r3.json.rank?.allTime === 1, 'a win beats every death', JSON.stringify(r3.json));
  const r4 = await run({ name: 'Janus<script>', floor: 2, gold: 100 });
  ok(r4.json.name === 'JANUSSCRIPT' && r4.json.rank?.day === 4, 'odd characters dropped; a tie ranks after the earlier run', JSON.stringify(r4.json));
  const r5 = await run({ name: 'Torpedo', floor: 1, gold: 999 }, { d: YESTERDAY, s: dailySeed(YESTERDAY, day(-1)) });
  ok(r5.json.day === new Date(day(-1)).toISOString().slice(0, 10) && r5.json.rank?.day === 1, "yesterday's seed goes on yesterday's board", JSON.stringify(r5.json));

  const dupCode = replay();
  const dupBody = { name: 'TWICE', floor: 1, gold: 1, replay: dupCode };
  ok((await post(dupBody)).status === 200, 'first copy of a run stored'); // 6th stored
  ok((await post(dupBody)).json.error === 'duplicate', 'same run sent twice rejected');
  // A run started before the rename (black-warren) goes on the caves board, if caves is today's.
  if (DUNGEON === 'caves') {
    const old = await run({ name: 'Oldie', floor: 1, gold: 1 }, { d: 'black-warren', p: 'long', s: dailySeed('black-warren', day(0)) });
    ok(old.json.dungeon === 'caves', 'an old black-warren run is stored as caves', JSON.stringify(old.json));
  } else {
    await run({ name: 'Filler', floor: 1, gold: 1 }, { p: 'long' });
  }

  // Boards
  const boards = await (await fetch(`${BASE}/drakmeir/boards?dungeon=${DUNGEON}&preset=standard`)).json();
  ok(boards.today.rows.map((r) => r.name).join(',') === 'COCKATRICE,GRAPE,CLASSIC,JANUSSCRIPT,TWICE', "today's board order", boards.today.rows.map((r) => r.name).join(','));
  const yBoards = YESTERDAY === DUNGEON ? boards : await (await fetch(`${BASE}/drakmeir/boards?dungeon=${YESTERDAY}&preset=standard`)).json();
  ok(yBoards.yesterday.rows.length === 1 && yBoards.yesterday.rows[0].name === 'TORPEDO', "yesterday's board");
  const both = YESTERDAY === DUNGEON ? 6 : 5;
  ok(boards.allTime.rows.length === both && boards.allTime.rows[0].name === 'COCKATRICE', 'all-time board holds both days');
  ok(!('replay' in boards.today.rows[0]) && !('device' in boards.today.rows[0]), 'boards never show replay codes or devices');
  const shortBoards = await (await fetch(`${BASE}/drakmeir/boards?dungeon=${DUNGEON}&preset=short`)).json();
  ok(shortBoards.today.rows.length === 0, 'run lengths have separate boards');
  ok((await fetch(`${BASE}/drakmeir/boards?dungeon=nowhere`)).status === 400, 'board for an unknown dungeon rejected');

  // Turns break ties on gold (Eric 2026-12-23): fewer first; a score sent without turns goes after (short board).
  for (const [name, turns] of [['SLOWPOKE', 900], ['QUICK', 400], ['OLDTIMER', undefined]]) await run({ name, won: false, floor: 2, gold: 77, turns }, { p: 'short' });
  const tie = (await (await fetch(`${BASE}/drakmeir/boards?dungeon=${DUNGEON}&preset=short`)).json()).today.rows;
  ok(tie.map((r) => r.name).join(',') === 'QUICK,SLOWPOKE,OLDTIMER', 'equal gold: fewer turns first, no turns last', tie.map((r) => `${r.name}:${r.turns}`).join(','));
  ok(tie[0].turns === 400, 'boards show turns');
  ok(tie.every((r) => 'cls' in r && r.cls === null), 'boards carry the class (none before classes)');

  // Rate limit: 10 stored per 5 minutes from one device; 10 so far
  const more = [];
  for (let i = 0; i < 1; i++) more.push((await run({ name: `FILL ${i}` })).status);
  ok(more[0] === 429, '11th score in 5 minutes refused', more.join(','));
} catch (e) {
  failures++;
  console.error('ERROR', e);
} finally {
  stop(child);
}

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
