// Board reads and ranks. Order (concept.md §4): win first, then floor, then gold, then fewest turns
// (Eric 2026-12-23: the tie-breaker; not known yet ranks after any number), then earliest.
// Scores whose replay didn't match (check_status 'mismatch') are left out of boards and ranks;
// each row says whether its replay check has passed (docs/replay-check-plan.md).

import rules from '../data/rules.json';

const NO_TURNS = 999999999; // turns not known yet (an old score): after any real count
const TURNS = `COALESCE(turns, ${NO_TURNS})`;
const ORDER = `won DESC, floor DESC, gold DESC, ${TURNS} ASC, id ASC`;
const COLUMNS = 'name, cls, won, floor, gold, turns, check_status';
const SHOWN = "check_status != 'mismatch'";

// UTC days as YYYY-MM-DD: today and yesterday, the two days a run can be submitted for.
export function utcDays(now = Date.now()) {
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  return { today: day(now), yesterday: day(now - 86400000) };
}

const toRows = (results) => results.map((r, i) => ({ rank: i + 1, name: r.name, cls: r.cls ?? null, won: !!r.won, floor: r.floor, gold: r.gold, turns: r.turns ?? null, checked: r.check_status === 'ok', check: r.check_status }));
// check: 'ok' (replay confirmed), 'pending' (being checked) or 'unchecked' (couldn't be checked; under review).

export async function readBoards(db, dungeon, preset) {
  const { today, yesterday } = utcDays();
  const dayBoard = db.prepare(`SELECT ${COLUMNS} FROM scores WHERE dungeon = ?1 AND preset = ?2 AND day = ?3 AND ${SHOWN} ORDER BY ${ORDER} LIMIT ?4`);
  const allBoard = db.prepare(`SELECT ${COLUMNS} FROM scores WHERE dungeon = ?1 AND preset = ?2 AND ${SHOWN} ORDER BY ${ORDER} LIMIT ?3`);
  const [t, y, a] = await db.batch([
    dayBoard.bind(dungeon, preset, today, rules.boardSize),
    dayBoard.bind(dungeon, preset, yesterday, rules.boardSize),
    allBoard.bind(dungeon, preset, rules.boardSize),
  ]);
  return {
    dungeon, preset,
    today: { day: today, rows: toRows(t.results) },
    yesterday: { day: yesterday, rows: toRows(y.results) },
    allTime: { rows: toRows(a.results) },
  };
}

// Where a stored score places: on its own day's board and on the all-time board.
export async function rankOf(db, row) {
  const above = `(won > ?3 OR (won = ?3 AND floor > ?4) OR (won = ?3 AND floor = ?4 AND gold > ?5)
    OR (won = ?3 AND floor = ?4 AND gold = ?5 AND ${TURNS} < ?7)
    OR (won = ?3 AND floor = ?4 AND gold = ?5 AND ${TURNS} = ?7 AND id < ?6))`;
  const args = [row.dungeon, row.preset, row.won, row.floor, row.gold, row.id, row.turns ?? NO_TURNS];
  const [day, all] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n FROM scores WHERE dungeon = ?1 AND preset = ?2 AND day = ?8 AND ${SHOWN} AND ${above}`).bind(...args, row.day),
    db.prepare(`SELECT COUNT(*) AS n FROM scores WHERE dungeon = ?1 AND preset = ?2 AND ${SHOWN} AND ${above}`).bind(...args),
  ]);
  return { day: day.results[0].n + 1, allTime: all.results[0].n + 1 };
}
