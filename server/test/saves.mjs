// Cloud save checks (docs/cloud-save-plan.md): starts a local server on a fresh, empty database and
// checks making, loading, updating and deleting saves, the key, expiry and the limits.
// Run from server/: npm test (runs check.mjs too). Needs internet (the live game's config for the code prefix).

import { spawn, execSync } from 'node:child_process';
import { rmSync, readFileSync } from 'node:fs';
import { encode } from '../../app/js/game/save-code.js';

const PORT = 8797;
const BASE = `http://localhost:${PORT}`;
const STATE = '.wrangler/saves-test-state';
const SAVE = { codePrefix: 'DRK', version: 12 };
const ALPHABET = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;

let failures = 0;
const ok = (cond, label, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && extra ? `  -> ${extra}` : ''}`);
  if (!cond) failures++;
};

// The game's short-code settings (app/data/config.json cloudSave) must match the server's.
const rules = JSON.parse(readFileSync(new URL('../data/rules.json', import.meta.url))).cloudSave;
const app = JSON.parse(readFileSync(new URL('../../app/data/config.json', import.meta.url))).cloudSave;
for (const k of ['keepDays', 'shortLength', 'alphabet']) ok(app[k] === rules[k], `game and server agree on cloudSave.${k}`, `${app[k]} vs ${rules[k]}`);

let floor = 1;
const makeCode = () => encode({ d: 'black-warren', m: 'daily', s: 123, p: 'standard', f: ++floor, hp: 20, g: floor * 10, k: [] }, SAVE);

async function call(method, path, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method, headers: { 'Content-Type': 'text/plain', Origin: 'null', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, cors: res.headers.get('access-control-allow-origin'), cache: res.headers.get('cache-control'), json: await res.json() };
}
const put = (body) => call('POST', '/drakmeir/save', body);
const get = (short) => call('GET', `/drakmeir/save/${encodeURIComponent(short)}`);
const del = (body) => call('POST', '/drakmeir/save/delete', body);
const sql = (command) => execSync(`npx wrangler d1 execute drakmeir-scores --local --persist-to ${STATE} --json --command "${command}"`,
  { shell: true, stdio: ['ignore', 'pipe', 'ignore'] }).toString();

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
const child = spawn(`npx wrangler dev --port ${PORT} --persist-to ${STATE} --test-scheduled`, { shell: true, stdio: 'ignore' });

let made = 0; // new short codes made from this device (the hourly limit counts them)
try {
  await waitForServer(child);

  // Make
  const code1 = await makeCode();
  const a = await put({ code: code1 });
  made++;
  ok(a.status === 200 && a.json.created === true, 'a save makes a short code', JSON.stringify(a.json));
  ok(ALPHABET.test(a.json.short), 'short code: 8 characters, no look-alikes', a.json.short);
  ok(/^[0-9a-f]{64}$/.test(a.json.key), 'a secret key comes with it');
  const days = (Date.parse(a.json.expires) - Date.now()) / 86400000;
  ok(days > 6.99 && days <= 7, 'expires in 7 days', String(days));
  ok(a.cors === '*', 'answers carry ACAO * (works from the Rool sandbox)');

  // Load
  const g1 = await get(a.json.short);
  ok(g1.status === 200 && g1.json.code === code1, 'loading the short code gives the save back');
  ok(g1.cache === 'no-store', 'loads are never cached');
  const messy = `${a.json.short.slice(0, 4).toLowerCase()}- ${a.json.short.slice(4).toLowerCase()}`;
  ok((await get(messy)).json.code === code1, `typing is forgiving ("${messy}")`);
  ok(!('key' in g1.json), 'loading never reveals the key');

  // Update with the key: same short code
  const code2 = await makeCode();
  const b = await put({ code: code2, short: a.json.short, key: a.json.key });
  ok(b.status === 200 && b.json.short === a.json.short && !b.json.created && !('key' in b.json), 'the next floor updates the same code', JSON.stringify(b.json));
  ok((await get(a.json.short)).json.code === code2, 'loading gives the newest save');

  // Wrong key: refused, save untouched
  const w = await put({ code: await makeCode(), short: a.json.short, key: 'f'.repeat(64) });
  ok(w.status === 403 && w.json.error === 'wrong-key', 'a wrong key cannot overwrite a save');
  ok((await get(a.json.short)).json.code === code2, 'the save is untouched after a wrong key');

  // Short code without a key (another device): a new code
  const other = await put({ code: await makeCode(), short: a.json.short });
  made++;
  ok(other.json.created && other.json.short !== a.json.short, 'no key (another device): a new short code', JSON.stringify(other.json));
  ok((await get(a.json.short)).json.code === code2, 'the original save is untouched');

  // Not a save code
  ok((await put({ code: 'hello' })).json.error === 'bad-code', 'not a save code: refused');
  ok((await put({ code: code1.replace(/^DRK/, 'XYZ') })).json.error === 'bad-code', 'wrong prefix: refused');
  const broken = code1.slice(0, -1) + (code1.endsWith('a') ? 'b' : 'a');
  ok((await put({ code: broken })).json.error === 'bad-code', 'wrong checksum (mistyped code): refused');
  ok((await put({ code: `DRK12.j${'A'.repeat(21000)}.abcd` })).status === 413, 'over 20 KB: refused');
  ok((await put('not json')).json.error === 'bad-request', 'garbage body: refused');

  // Unknown and malformed short codes
  ok((await get('ZZZZ-ZZZZ')).status === 404, 'unknown short code: not-found');
  ok((await get('abc')).json.error === 'bad-short', 'malformed short code: bad-short');
  ok((await get('O0O0-I1I1')).json.error === 'bad-short', 'look-alike characters are never in a code');

  // Delete (a run ends)
  ok((await del({ short: a.json.short, key: 'f'.repeat(64) })).status === 403, 'delete with a wrong key: refused');
  ok((await get(a.json.short)).status === 200, 'still there after a wrong-key delete');
  ok((await del({ short: a.json.short, key: a.json.key })).json.ok === true, 'delete with the key');
  ok((await get(a.json.short)).status === 404, 'gone after delete');
  ok((await del({ short: a.json.short, key: a.json.key })).json.ok === true, 'deleting twice is fine');

  // Expiry
  const c = await put({ code: await makeCode() });
  made++;
  sql(`UPDATE saves SET expires_at = '2000-01-01T00:00:00.000Z' WHERE short = '${c.json.short}'`);
  ok((await get(c.json.short)).status === 404, 'an expired save no longer loads');
  const revived = await put({ code: await makeCode(), short: c.json.short, key: c.json.key });
  made++;
  ok(revived.json.created && revived.json.short !== c.json.short, 'saving to an expired code makes a new one');
  const before = JSON.parse(sql("SELECT COUNT(*) AS n FROM saves WHERE expires_at < '2001-01-01'"))[0].results[0].n;
  await fetch(`${BASE}/__scheduled?cron=17+4+*+*+*`);
  await new Promise((r) => setTimeout(r, 1000));
  const after = JSON.parse(sql("SELECT COUNT(*) AS n FROM saves WHERE expires_at < '2001-01-01'"))[0].results[0].n;
  ok(before === 1 && after === 0, 'the daily job deletes expired saves', `${before} -> ${after}`);
  const kept = JSON.parse(sql('SELECT COUNT(*) AS n FROM saves'))[0].results[0].n;
  ok(kept === 2, 'the daily job keeps live saves', String(kept));

  // Limit: 20 new codes per hour per device
  const statuses = [];
  for (let i = made; i < 21; i++) statuses.push((await put({ code: await makeCode() })).status);
  ok(statuses.slice(0, -1).every((s) => s === 200) && statuses.at(-1) === 429, '21st new code in an hour refused (deleted ones still count)', statuses.join(','));
  const live = (await call('GET', '/drakmeir/info')).json;
  ok(live.savePrefix === 'DRK', 'the code prefix comes from the game data');
} catch (e) {
  failures++;
  console.error('ERROR', e);
} finally {
  stop(child);
}

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
