// Review scores the replay checker flagged (docs/replay-check-plan.md). Run from server/:
//   node tools/scores.mjs flagged          hidden (mismatch) and uncheckable scores, with what the replay found
//   node tools/scores.mjs keep <id>        put a hidden score back on the boards (shown without a check mark)
//   node tools/scores.mjs recheck <id>     send a score back to the checker
//   node tools/scores.mjs delete <id>      remove a score for good
// Add --local to use the local test database instead of the live one. Uses Wrangler (logged in).

import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
const persistAt = args.indexOf('--persist'); // --local --persist <dir>: a test database (e.g. .wrangler/admin-test-state)
const where = args.includes('--local') ? `--local${persistAt >= 0 ? ` --persist-to ${args[persistAt + 1]}` : ''}` : '--remote';
const [command, idText] = args.filter((a, i) => !a.startsWith('--') && i !== persistAt + 1);
const id = Number(idText);

function sql(statement) {
  const out = execSync(`npx wrangler d1 execute drakmeir-scores ${where} --json --command "${statement.replace(/\s+/g, " ").replace(/"/g, "\\\"")}"`,
    { encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
  return JSON.parse(out)[0];
}
const needId = () => { if (!Number.isInteger(id) || id < 1) { console.log('Give the score id (from "flagged").'); process.exit(1); } };

if (command === 'flagged') {
  const { results } = sql(`SELECT id, day, preset, name, won, floor, gold, game_version, check_status, check_tries, check_note
    FROM scores WHERE check_status IN ('mismatch', 'unchecked') ORDER BY id DESC LIMIT 200`);
  if (!results.length) console.log('Nothing flagged.');
  for (const r of results) {
    const note = JSON.parse(r.check_note ?? '{}');
    const f = note.found;
    console.log(`#${r.id}  ${r.day} ${r.preset.padEnd(8)} ${r.name.padEnd(12)} claimed ${r.won ? 'win' : `floor ${r.floor}`}, ${r.gold} gold  (v${r.game_version}, ${r.check_status})`);
    if (f) console.log(`      replay: ${f.ended ? (f.won ? 'won' : 'died') : 'did not end'} on floor ${f.floor} with ${f.gold} gold at turn ${f.turn}${f.commit ? ` (code ${f.commit})` : ''}`);
    if (note.note) console.log(`      ${note.note}`);
  }
} else if (command === 'keep') {
  needId();
  console.log(sql(`UPDATE scores SET check_status = 'reviewed' WHERE id = ${id} RETURNING id`).results.length ? `#${id} is back on the boards.` : `No score #${id}.`);
} else if (command === 'recheck') {
  needId();
  console.log(sql(`UPDATE scores SET check_status = 'pending', check_tries = 0 WHERE id = ${id} RETURNING id`).results.length ? `#${id} goes back to the checker.` : `No score #${id}.`);
} else if (command === 'delete') {
  needId();
  console.log(sql(`DELETE FROM scores WHERE id = ${id} RETURNING id`).results.length ? `#${id} deleted.` : `No score #${id}.`);
} else {
  console.log('Usage: node tools/scores.mjs flagged | keep <id> | recheck <id> | delete <id>  [--local]');
}
