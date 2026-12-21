// Drakmeir leaderboard server (Cloudflare Worker + D1). See docs/leaderboard-plan.md.
//   POST /drakmeir/score                          submit a finished daily run (text/plain JSON body)
//   GET  /drakmeir/boards?dungeon=..&preset=..    yesterday's, today's and all-time top 100
//   GET  /drakmeir/info                           dungeons with boards, run lengths, today's UTC day
//   POST /drakmeir/save, GET /drakmeir/save/<short>, POST /drakmeir/save/delete   cloud saves (saves.js)
//   GET /drakmeir/admin/pending, POST /drakmeir/admin/verdicts   the replay checker only (admin.js)
// A daily scheduled job deletes expired cloud saves (wrangler.jsonc triggers).
// Every answer carries Access-Control-Allow-Origin: * so the game works from the Rool sandbox
// (origin null), GitHub Pages and pixelcrowngames.com.

import { submitScore } from './submit.js';
import { readBoards, utcDays } from './boards.js';
import { loadGameData } from './game-data.js';
import { dailyDungeon } from '../../app/js/core/daily.js';
import { putSave, getSave, deleteSave, cleanUp } from './saves.js';
import { isChecker, pendingScores, saveVerdicts } from './admin.js';
import { Reject } from './util.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...extra },
  });
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');

  if (path === '/drakmeir/score' && request.method === 'POST') {
    const { status, body } = await submitScore(request, env);
    return json(status, body);
  }

  if (path === '/drakmeir/boards' && request.method === 'GET') {
    const game = await loadGameData(env);
    const dungeon = url.searchParams.get('dungeon') || (game.daily && dailyDungeon(game.daily)) || game.activeDungeon;
    const preset = url.searchParams.get('preset') || 'standard';
    if (!game.dungeons.includes(dungeon)) return json(400, { ok: false, error: 'unknown-dungeon' });
    if (!game.presets[preset]) return json(400, { ok: false, error: 'unknown-preset' });
    return json(200, { ok: true, ...(await readBoards(env.DB, dungeon, preset)) }, { 'Cache-Control': 'public, max-age=30' });
  }

  if (path === '/drakmeir/info' && request.method === 'GET') {
    const game = await loadGameData(env);
    const days = utcDays();
    // Which dungeon the daily plays today and played yesterday (the leaderboards page opens on today's).
    const daily = game.daily ? { todayDungeon: dailyDungeon(game.daily, days.today), yesterdayDungeon: dailyDungeon(game.daily, days.yesterday) } : {};
    return json(200, { ok: true, ...game, ...days, ...daily }, { 'Cache-Control': 'public, max-age=300' });
  }

  if (path === '/drakmeir/save' && request.method === 'POST') return json(200, await putSave(request, env));
  if (path === '/drakmeir/save/delete' && request.method === 'POST') return json(200, await deleteSave(request, env));
  const load = /^\/drakmeir\/save\/([^/]+)$/.exec(path);
  if (load && request.method === 'GET') return json(200, await getSave(decodeURIComponent(load[1]), env), { 'Cache-Control': 'no-store' });

  // The replay checker (docs/replay-check-plan.md). Without its token these look like unknown paths.
  if (path.startsWith('/drakmeir/admin/') && await isChecker(request, env)) {
    if (path === '/drakmeir/admin/pending' && request.method === 'GET') return json(200, await pendingScores(env), { 'Cache-Control': 'no-store' });
    if (path === '/drakmeir/admin/verdicts' && request.method === 'POST') return json(200, await saveVerdicts(request, env));
  }

  return json(404, { ok: false, error: 'not-found' });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      return await route(request, env);
    } catch (e) {
      if (e instanceof Reject) return json(e.status, { ok: false, error: e.code });
      console.error('drakmeir-api', e?.stack || e);
      return json(500, { ok: false, error: 'server' });
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(cleanUp(env));
  },
};
