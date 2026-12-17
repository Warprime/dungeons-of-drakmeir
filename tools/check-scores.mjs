// Replay checker for the Drakmeir leaderboards (docs/replay-check-plan.md). Runs on GitHub Actions
// (.github/workflows/check-scores.yml); can also be run by hand from the repo root:
//   CHECKER_TOKEN=... node tools/check-scores.mjs [--api URL] [--dry]
// It asks the server for scores waiting to be checked, finds the game code each one was played on
// (by its version number, in main's history), replays it with tools/replay-check-run.mjs, and sends
// back a verdict: ok (ends where the score says), mismatch (it doesn't; hidden for review) or
// retry (couldn't check this time; after a few tries the server leaves it 'unchecked').
// --dry prints the verdicts instead of sending them. Needs the full git history (not a shallow clone).

import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNNER = path.join(ROOT, 'tools', 'replay-check-run.mjs');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const API = (opt('api') ?? process.env.CHECKER_API ?? 'https://api.pixelcrowngames.com/drakmeir/').replace(/\/?$/, '/');
const TOKEN = process.env.CHECKER_TOKEN;
const DRY = args.includes('--dry');
const MAX_CANDIDATES = 8; // commits tried per version (a version normally has 1 or 2)
const NEW_VERSION_GRACE_MS = 3600000; // a version not in main yet may just have been pushed
const MAX_BATCHES = 20;
const CACHE = path.join(os.tmpdir(), 'drakmeir-check');

if (!TOKEN) { console.error('CHECKER_TOKEN is not set.'); process.exit(2); }

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const lines = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean);

async function api(method, route, body) {
  const send = () => fetch(API + route, {
    method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'text/plain' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // Replays can take a while; a connection left idle meanwhile may have been closed. Try once more.
  const res = await send().catch(() => new Promise((r) => setTimeout(r, 2000)).then(send));
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(`${method} ${route}: ${res.status} ${JSON.stringify(json)}`);
  return json;
}

// config.json's version along main's first-parent line, newest first.
let history = null;
function versionHistory() {
  if (history) return history;
  history = lines(git('log', '--first-parent', '--format=%H', 'HEAD', '--', 'app/data/config.json')).map((c) => {
    try { return { c, v: JSON.parse(git('show', `${c}:app/data/config.json`)).version }; } catch { return { c, v: null }; }
  });
  return history;
}

// The commits that were main while config.json said version v (newest first): from the commit that
// set it to the one before the next change. Usually one; more if a version was pushed in parts.
function commitsFor(v) {
  const h = versionHistory();
  const newest = h.findIndex((e) => e.v === v);
  if (newest < 0) return [];
  let oldest = newest;
  while (oldest + 1 < h.length && h[oldest + 1].v === v) oldest++;
  const end = newest > 0 ? `${h[newest - 1].c}^` : 'HEAD';
  let list;
  try { list = lines(git('rev-list', '--first-parent', `${h[oldest].c}^..${end}`)); } catch { list = lines(git('rev-list', '--first-parent', end)).slice(0, MAX_CANDIDATES); }
  return list.slice(0, MAX_CANDIDATES);
}

// That commit's app/ code and data (.js and .json only), extracted once. Read straight from git
// (one cat-file process), so it works the same on Windows and Linux without tar.
function appAt(commit) {
  const dir = path.join(CACHE, commit);
  const done = path.join(dir, '.complete');
  if (!fs.existsSync(done)) {
    fs.rmSync(dir, { recursive: true, force: true });
    const files = lines(git('ls-tree', '-r', '--name-only', commit, 'app')).filter((f) => /\.(js|json)$/.test(f));
    const out = execFileSync('git', ['cat-file', '--batch'], { cwd: ROOT, input: files.map((f) => `${commit}:${f}`).join('\n') + '\n', maxBuffer: 1 << 30 });
    let at = 0;
    for (const file of files) {
      const header = out.subarray(at, out.indexOf(10, at)).toString(); // "<sha> blob <size>"
      const size = Number(header.split(' ')[2]);
      const start = at + header.length + 1;
      const target = path.join(dir, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, out.subarray(start, start + size));
      at = start + size + 1; // content, then a newline
    }
    fs.writeFileSync(done, commit);
  }
  return path.join(dir, 'app');
}

function replayAll(commit, scores) {
  const run = spawnSync(process.execPath, [RUNNER, appAt(commit)], {
    input: JSON.stringify(scores.map((s) => ({ id: s.id, replay: s.replay }))),
    encoding: 'utf8', maxBuffer: 1 << 28, timeout: 20 * 60000,
  });
  if (run.status !== 0) throw new Error(`replay runner failed (${run.status ?? run.signal}): ${(run.stderr || '').slice(-400)}`);
  return new Map(JSON.parse(run.stdout).map((r) => [r.id, r]));
}

const matches = (r, s) => r && !r.error && r.ended && r.won === s.won && r.floor === s.floor && r.gold === s.gold;
const found = (r) => (r && !r.error ? { ended: r.ended, won: r.won, floor: r.floor, gold: r.gold, turn: r.turn } : null);

function judgeVersion(version, scores) {
  const verdicts = [];
  const candidates = commitsFor(version);
  if (!candidates.length) {
    for (const s of scores) {
      const young = Date.now() - Date.parse(s.created) < NEW_VERSION_GRACE_MS;
      verdicts.push({ id: s.id, result: young ? 'retry' : 'mismatch', note: `no game version ${version} on main` });
    }
    return verdicts;
  }
  let left = scores;
  const first = new Map(); // what the newest candidate found, for the note
  try {
    for (const commit of candidates) {
      const results = replayAll(commit, left);
      for (const s of left) if (!first.has(s.id)) first.set(s.id, { commit, r: results.get(s.id) });
      const settled = left.filter((s) => matches(results.get(s.id), s));
      for (const s of settled) verdicts.push({ id: s.id, result: 'ok', found: { ...found(results.get(s.id)), commit: commit.slice(0, 10) } });
      left = left.filter((s) => !settled.includes(s));
      if (!left.length) break;
    }
  } catch (e) {
    // The checker itself failed (not the run): try again next time.
    for (const s of left) verdicts.push({ id: s.id, result: 'retry', note: String(e.message).slice(0, 400) });
    return verdicts;
  }
  // No version of the code reproduces these. A replay that crashes the game counts too: a real run can't.
  for (const s of left) {
    const { commit, r } = first.get(s.id) ?? {};
    verdicts.push({ id: s.id, result: 'mismatch', found: found(r) && { ...found(r), commit: commit?.slice(0, 10) },
      note: r?.error ? `replay crashed: ${r.error}` : !r?.ended ? 'the replay does not end the run' : 'the replay ends differently' });
  }
  return verdicts;
}

const seen = new Set();
const tally = { ok: 0, mismatch: 0, retry: 0 };
for (let batch = 0; batch < MAX_BATCHES; batch++) {
  const { scores } = await api('GET', 'admin/pending');
  const fresh = scores.filter((s) => !seen.has(s.id));
  if (!fresh.length) break;
  fresh.forEach((s) => seen.add(s.id));
  const byVersion = new Map();
  for (const s of fresh) byVersion.set(s.version, [...(byVersion.get(s.version) ?? []), s]);
  const verdicts = [];
  for (const [version, list] of byVersion) {
    const t0 = Date.now();
    const v = judgeVersion(version, list);
    verdicts.push(...v);
    console.log(`v${version}: ${list.length} score(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${v.map((x) => `#${x.id} ${x.result}${x.note ? ` (${x.note})` : ''}`).join(', ')}`);
  }
  verdicts.forEach((v) => tally[v.result]++);
  if (DRY) { console.log(JSON.stringify(verdicts, null, 1)); break; }
  await api('POST', 'admin/verdicts', { verdicts });
  if (fresh.length === verdicts.filter((v) => v.result === 'retry').length) break; // nothing settled: don't spin
}
console.log(`Checked ${seen.size} score(s): ${tally.ok} ok, ${tally.mismatch} mismatch, ${tally.retry} to retry.`);
