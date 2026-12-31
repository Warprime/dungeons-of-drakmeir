// Boot sequence: detect platform -> load data -> find any saved run -> show title.
// The game screen is built once, on the first start; "Main menu" shows the title over it.

import { EventBus } from './core/event-bus.js?v=0.20.27';
import { loadGameData } from './core/data-loader.js?v=0.20.27';
import { detectPlatform, cameFromPixelCrown } from './core/platform.js?v=0.20.27';
import { dailySeed } from './core/rng.js?v=0.20.27';
import { dailyDungeon, dailyPool, isReleased, latestRelease, utcDay } from './core/daily.js?v=0.20.27';
import { previewOn } from './core/preview.js?v=0.20.27';
import { showReleaseCard } from './ui/release-card.js?v=0.20.27';
import { createSaveStore } from './core/save-store.js?v=0.20.27';
import { createCloudSave } from './core/cloud-save.js?v=0.20.27';
import { showTitleScreen, showLoadError } from './ui/title-screen.js?v=0.20.27';
import { buildGameScreen } from './ui/game-screen.js?v=0.20.27';
import { createRenderer } from './render/renderer.js?v=0.20.27';
import { createInput } from './ui/input.js?v=0.20.27';
import { createGame } from './game/game.js?v=0.20.27';
import { decode } from './game/save-code.js?v=0.20.27';
import { dungeonName } from './game/lore.js?v=0.20.27';
import { buildCatalog, isMagical } from './game/items.js?v=0.20.27';
import { sneakPreview } from './game/stealth.js?v=0.20.27';
import { createInventoryScreen } from './ui/inventory-screen.js?v=0.20.27';
import { createMenuScreen } from './ui/menu-screen.js?v=0.20.27';
import { createQuickMenu } from './ui/quick-menu.js?v=0.20.27';
import { createMapScreen } from './ui/map-screen.js?v=0.20.27';
import { createLevelUi } from './ui/level-ui.js?v=0.20.27';
import { createLoreCard } from './ui/lore-card.js?v=0.20.27';
import { installBackButton } from './ui/back-button.js?v=0.20.27';
import { initSettings } from './core/settings.js?v=0.20.27';
import { installSfx } from './core/sfx.js?v=0.20.27';
import { installAmbience } from './core/ambience.js?v=0.20.27';
import { installSequencer } from './ui/sequencer.js?v=0.20.27';
import { createLeaderboardPanel } from './ui/leaderboard-panel.js?v=0.20.27';
import { createLeaderboardScreen } from './ui/leaderboard-screen.js?v=0.20.27';

const root = document.getElementById('game');
const FALLBACK_ERROR = 'Data failed to load'; // shown only if text.json itself is missing

EventBus.on('data:error', ({ errors, data }) => {
  showLoadError(root, data?.text?.loadFailed ?? FALLBACK_ERROR, errors);
  window.__drakmeirBoot = { ok: false, errors };
});

// Any failure while starting up is shown on screen (with the error), never a silent hang.
EventBus.on('data:loaded', (payload) => {
  boot(payload).catch((err) => {
    showLoadError(root, payload.data?.text?.loadFailed ?? FALLBACK_ERROR, [String(err?.stack ?? err)]);
    window.__drakmeirBoot = { ok: false, errors: [String(err)] };
  });
});

// Dungeons by id. Old ids (config.dungeonAliases: black-warren -> caves) still find theirs.
function dungeonFinder(data) {
  const all = Object.values(data.dungeons);
  const resolve = (id) => data.config.dungeonAliases?.[id] ?? id;
  return { all, resolve, byId: (id) => all.find((d) => d.id === resolve(id)) ?? null };
}

// Today's daily dungeon: drawn from the pool (core/daily.js, config.daily). ?dungeon=<id> makes
// Free Play use that one, for testing (e.g. ?dungeon=mines); an unreleased one only in preview
// (core/preview.js). The daily is always today's real dungeon: a daily run in any other dungeon
// could never be ranked (Eric 2026-12-26: a ?dungeon=sewers daily was refused as wrong-dungeon).
function askedDungeon(data, find, preview) {
  const d = find.byId(new URLSearchParams(location.search).get('dungeon'));
  return d && (preview || isReleased(data.config.daily, d.id)) ? d : null;
}
function pickDungeon(data, find) {
  return find.byId(dailyDungeon(data.config.daily)) || find.byId(data.config.activeDungeon) || find.all[0];
}

async function boot({ data, files }) {
  const platform = detectPlatform();
  initSettings(data.config);
  installSfx(data.sounds);
  installAmbience(data.sounds);
  installSequencer();
  const find = dungeonFinder(data);
  const preview = previewOn(data.config.release, platform.host);
  const dungeon = pickDungeon(data, find); // today's daily
  // The daily is picked when the page loads. A run you're playing when the UTC day turns over is
  // yours to finish (the server ranks yesterday's daily too); back on the main menu, the page reloads
  // to get the new day's (Eric 2026-12-29: players found yesterday's dungeon after midnight).
  const bootDay = utcDay();
  const dayTurned = () => utcDay() !== bootDay;
  const forced = askedDungeon(data, find, preview); // testing: Free Play plays this one
  // Boards for every dungeon in today's pool (the Leaderboards screen switches between them).
  const boardDungeons = [...new Set([dungeon.id, ...dailyPool(data.config.daily).filter((id) => find.byId(id))])];
  const boardPanel = createLeaderboardPanel(data); // end-screen leaderboard (docs/leaderboard-plan.md)
  createLeaderboardScreen(root, data, boardDungeons, boardPanel); // Leaderboards screen from the title
  const state = { platform, data, files, dungeon, seed: dailySeed(dungeon.id), mode: null, game: null,
    fromPixelCrown: cameFromPixelCrown(data.config.pixelCrown, platform.host) }; // shows the Pixel Crown link on the title
  const store = createSaveStore(platform, data.config.save);
  let latest = null; // { code, snap } of the newest save this session (or found at boot)
  // One run at a time, whatever its dungeon: saves live in one slot (RUN). Before v0.19.77 each
  // dungeon had its own; the old caves slot is still read once.
  const RUN = 'run';
  const cloud = createCloudSave(data.config.cloudSave, RUN, Object.keys(data.config.dungeonAliases ?? {})); // short codes (docs/cloud-save-plan.md)

  const catalog = buildCatalog(data); // item ids known to this build (old codes may name removed items)
  const decodeCode = async (code) => {
    const result = await decode(code, data.config.save, (id) => !!find.byId(id), (id) => !!catalog.get(id));
    if (result.ok) result.snap.d = find.resolve(result.snap.d);
    return result;
  };

  for (const slot of [RUN, ...Object.keys(data.config.dungeonAliases ?? {}).filter((k) => !k.startsWith('_'))]) {
    const found = await store.load(slot).catch(() => null);
    if (!found) continue;
    const result = await decodeCode(found);
    if (result.ok) { latest = { code: found, snap: result.snap }; break; }
  }

  function ensureGame() {
    if (state.game) return state.game;
    const game = createGame(data, dungeon);
    const { canvas, mapWrap } = buildGameScreen(root, { ...data, catalog: game.catalog });
    createRenderer(canvas, data.visuals, data.config.viewport.maxDevicePixelRatio, (item) => { const e = game.catalog.get(item.id); return e.look ?? e.kind; }, data.sprites, data.elements.gas,
      (player) => { // the hero's gear, for its look: body armor id, and the right hand's weapon family or ranged weapon id
        const hand = player.equip?.rightHand && game.catalog.get(player.equip.rightHand.id);
        const off = player.equip?.leftHand && game.catalog.get(player.equip.leftHand.id);
        const magic = hand?.kind === 'wand' ? hand.def.kind : off?.kind === 'wand' ? off.def.kind : null; // a wand or staff in hand: 'wand' / 'staff' (a weapon wins)
        return { armor: player.equip?.body?.id ?? null, weapon: hand?.kind === 'weapon' ? hand.family : hand?.kind === 'ranged' ? hand.id : magic };
      },
      (item) => isMagical(game.catalog, item),
      (st, m) => sneakPreview(st, data.weapons, m), data.terrain,
      { defs: data.lightSources, config: data.config.light, casters: data.wallCasters }); // wall shadows: the game's own light list and falloff, the wall art's outlines
    createInput(canvas, data.visuals, game.catalog, data.text.log);
    createInventoryScreen(mapWrap, data, game.catalog);
    createMenuScreen(mapWrap, data);
    createQuickMenu(mapWrap, data, game.catalog);
    createMapScreen(mapWrap, data);
    createLevelUi(root, mapWrap, data);
    createLoreCard(mapWrap, data);
    installBackButton();
    window.__drakmeirGame = game; // dev/testing hook
    window.__drakmeirBus = EventBus; // tests must use the game's own bus (module addresses are version-stamped)
    state.game = game;
    return game;
  }

  function continueRun(saved) {
    ensureGame().start({ restore: saved.snap, dungeon: find.byId(saved.snap.d) });
    EventBus.emit('menu:setCode', saved.code);
    cloud.announce();
  }

  function showTitle() {
    const s = latest?.snap;
    const typeOf = (d) => data.text.dungeonTypes?.[d.id] ?? d.id;
    const saved = s && find.byId(s.d);
    showTitleScreen(root, state, {
      todayName: dungeonName(data, dungeon, state.seed),
      todayType: typeOf(dungeon),
      continueInfo: saved ? { dungeon: dungeonName(data, saved, s.s), type: typeOf(saved), length: data.text.runLength[s.p], floor: s.f } : null,
      onStart: ({ preset, mode, cls }) => {
        if (mode !== 'free' && dayTurned()) { location.reload(); return; } // the menu sat open past midnight: today's daily
        // Free Play: a fresh random seed and any dungeon of the pool (crypto, not Math.random,
        // which the game never uses).
        const [seed, pick] = mode === 'free' ? crypto.getRandomValues(new Uint32Array(2)) : [state.seed, 0];
        const pool = dailyPool(data.config.daily).map(find.byId).filter(Boolean);
        const runDungeon = mode !== 'free' ? dungeon : forced ?? (pool.length ? pool[pick % pool.length] : dungeon);
        cloud.newRun();
        ensureGame().start({ preset, mode, seed, dungeon: runDungeon, cls });
      },
      onContinue: () => continueRun(latest),
      // A long save code, or a short cloud code (fetched from the server first).
      onCode: async (text) => {
        const short = cloud.normalize(text);
        let code = text.replace(/\s+/g, '');
        if (short) {
          const got = await cloud.load(short);
          if (!got.ok) return got;
          code = got.code;
        }
        const result = await decodeCode(code);
        if (result.ok) {
          // A short code keeps updating (where this browser made it); another long code is a new run's.
          if (short) cloud.resume(short); else if (code !== latest?.code) cloud.newRun();
          latest = { code, snap: result.snap };
          continueRun(latest);
        }
        return result;
      },
    });
  }

  EventBus.on('run:saved', async ({ code }) => {
    const result = await decodeCode(code);
    latest = { code, snap: result.snap };
    cloud.save(code);
    if (await store.save(RUN, code)) EventBus.emit('save:persisted');
  });
  // A finished run can't be continued (its cloud save is deleted too). Old per-dungeon slots go too.
  const finish = () => {
    latest = null;
    for (const slot of [RUN, ...Object.keys(data.config.dungeonAliases ?? {}).filter((k) => !k.startsWith('_'))]) store.clear(slot);
    cloud.finish();
  };
  EventBus.on('player:died', finish);
  EventBus.on('player:won', finish);
  EventBus.on('ui:mainMenu', () => { if (dayTurned()) location.reload(); else showTitle(); });

  showTitle();
  // A new dungeon is out (Eric 2026-12-23): its card, once per browser, until the next release.
  const release = latestRelease(data.config.daily);
  if (release) showReleaseCard(root, data, find.byId(release.id), dailyDungeon(data.config.daily) === release.id);
  window.__drakmeirCloud = cloud; // tests
  window.__drakmeirBoot = { ok: true, files: files.length, host: platform.host };
}

loadGameData();
