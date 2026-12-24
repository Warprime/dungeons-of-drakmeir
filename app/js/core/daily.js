// Which dungeon the daily plays on a given UTC day (Eric 2026-12-21). Settings: config.json "daily".
// The pool is shuffled and played through, one dungeon a day; when the last one has been drawn it
// is reshuffled. A new round never starts with the dungeon the last round ended on, so no dungeon
// is played two days running. Everyone gets the same order: the shuffles are seeded by the era and
// the round number. Used by the game (main.js) and the leaderboard server (server/src/submit.js).
//
// daily: { eras: [{ from: 'YYYY-MM-DD', pool: [dungeon ids], debut? }] }. A day uses the latest era
// that has started; to add a dungeon, add a new era (old eras keep past days' dungeons as they were).
// Releases (Eric 2026-12-23: a new dungeon every other Wednesday): an era's debut is the dungeon it
// releases; its first day is always that dungeon's. A dungeon in no started era is unreleased.

import { createRng, hashString } from './rng.js?v=0.19.97';

const DAY_MS = 86400000;
const dayNumber = (day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const dayText = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);

// The UTC day of a date, as YYYY-MM-DD (the same day dailySeed uses).
export const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);

function erasOf(daily) {
  return (daily?.eras ?? []).filter((e) => e?.from && e.pool?.length).slice().sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}

// The pool's order in one round of an era. avoid: the dungeon the day before played (never first).
function roundOrder(era, round, avoid) {
  const order = era.pool.slice();
  const rng = createRng(hashString(`daily-pool:${era.from}:${round}`));
  for (let i = order.length - 1; i > 0; i--) { // Fisher-Yates
    const j = rng.int(0, i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  // Release day is the new dungeon's day (the rest of the first round stays shuffled).
  if (round === 0 && era.debut && order.includes(era.debut)) {
    const j = order.indexOf(era.debut);
    [order[0], order[j]] = [order[j], order[0]];
    return order;
  }
  if (order.length > 1 && order[0] === avoid) {
    const j = rng.int(1, order.length - 1);
    [order[0], order[j]] = [order[j], order[0]];
  }
  return order;
}

// day: 'YYYY-MM-DD' (UTC) or a Date. Returns a dungeon id, or null when no era has started yet.
export function dailyDungeon(daily, day = new Date()) {
  const eras = erasOf(daily);
  const target = dayNumber(typeof day === 'string' ? day : utcDay(day));
  let last = null; // the dungeon of the day before the current era's round
  for (let k = 0; k < eras.length; k++) {
    const era = eras[k];
    const start = dayNumber(era.from);
    if (start > target) break;
    const end = k + 1 < eras.length ? Math.min(dayNumber(eras[k + 1].from) - 1, target) : target;
    const size = era.pool.length;
    const lastRound = Math.floor((end - start) / size);
    let order = null;
    for (let r = 0; r <= lastRound; r++) {
      order = roundOrder(era, r, last);
      last = order[size - 1];
    }
    // The era's final day (or the target) sits in its last round, maybe partway through.
    last = order[(end - start) % size];
    if (end === target) return last;
  }
  return null;
}

// The pool of the era a day falls in (Free Play picks from it; the Leaderboards screen lists it).
export function dailyPool(daily, day = new Date()) {
  const target = typeof day === 'string' ? day : utcDay(day);
  const started = erasOf(daily).filter((e) => e.from <= target);
  return (started[started.length - 1] ?? erasOf(daily)[0])?.pool.slice() ?? [];
}

// Has this dungeon been released by that day (is it in the pool of an era that has started)?
export function isReleased(daily, id, day = new Date()) {
  const target = typeof day === 'string' ? day : utcDay(day);
  return erasOf(daily).some((e) => e.from <= target && e.pool.includes(id));
}

// The newest release by that day: { id, from } of the latest started era with a debut, or null.
// The game's "new dungeon" card shows it until the next one comes out.
export function latestRelease(daily, day = new Date()) {
  const target = typeof day === 'string' ? day : utcDay(day);
  const era = erasOf(daily).filter((e) => e.from <= target && e.debut).pop();
  return era ? { id: era.debut, from: era.from } : null;
}

// Every day's dungeon from one day to another (inclusive), for checks and tools.
export function dailySchedule(daily, from, to) {
  const out = [];
  for (let n = dayNumber(from); n <= dayNumber(to); n++) out.push({ day: dayText(n), dungeon: dailyDungeon(daily, dayText(n)) });
  return out;
}
