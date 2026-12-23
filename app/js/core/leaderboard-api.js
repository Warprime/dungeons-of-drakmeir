// Talks to the leaderboard server (server/ in this repo; docs/leaderboard-plan.md).
// Rool sandbox rules: plain fetch, text/plain bodies (no preflight), never credentials.
// Settings: data/config.json "leaderboard". Every call resolves (never throws):
//   { ok: true, ...answer } or { ok: false, error: '<server code>' | 'network' }.

export function createLeaderboardApi(config) {
  const base = config.url;

  async function call(path, init = {}) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), config.timeoutMs);
    try {
      const res = await fetch(base + path, { ...init, cache: 'no-store', credentials: 'omit', signal: abort.signal });
      const body = await res.json().catch(() => null);
      if (body && typeof body.ok === 'boolean') return body;
      return { ok: false, error: 'network' };
    } catch {
      return { ok: false, error: 'network' };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    // run: { won, floor, gold, replay } from the end of a run (game.js shareInfo).
    submit(run, name, saveVersion) {
      const body = JSON.stringify({ name, won: run.won, floor: run.floor, gold: run.gold, turns: run.turns, saveVersion, replay: run.replay });
      return call('score', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body });
    },
    // { today: { day, rows }, yesterday: { day, rows }, allTime: { rows } }; rows: { rank, name, won, floor, gold }.
    boards(dungeon, preset) {
      return call(`boards?dungeon=${encodeURIComponent(dungeon)}&preset=${encodeURIComponent(preset)}`);
    },
  };
}
