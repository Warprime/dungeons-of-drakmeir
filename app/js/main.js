// Boot sequence: detect platform -> load data -> find any saved run -> show title.
// The game screen is built once, on the first start; "Main menu" shows the title over it.

import { EventBus } from './core/event-bus.js?v=0.19.74';
import { loadGameData } from './core/data-loader.js?v=0.19.74';
import { detectPlatform, cameFromPixelCrown } from './core/platform.js?v=0.19.74';
import { dailySeed } from './core/rng.js?v=0.19.74';
import { createSaveStore } from './core/save-store.js?v=0.19.74';
import { createCloudSave } from './core/cloud-save.js?v=0.19.74';
import { showTitleScreen, showLoadError } from './ui/title-screen.js?v=0.19.74';
import { buildGameScreen } from './ui/game-screen.js?v=0.19.74';
import { createRenderer } from './render/renderer.js?v=0.19.74';
import { createInput } from './ui/input.js?v=0.19.74';
import { createGame } from './game/game.js?v=0.19.74';
import { decode } from './game/save-code.js?v=0.19.74';
import { dungeonName } from './game/lore.js?v=0.19.74';
import { buildCatalog, isMagical } from './game/items.js?v=0.19.74';
import { sneakPreview } from './game/stealth.js?v=0.19.74';
import { createInventoryScreen } from './ui/inventory-screen.js?v=0.19.74';
import { createMenuScreen } from './ui/menu-screen.js?v=0.19.74';
import { createQuickMenu } from './ui/quick-menu.js?v=0.19.74';
import { createMapScreen } from './ui/map-screen.js?v=0.19.74';
import { createLevelUi } from './ui/level-ui.js?v=0.19.74';
import { createLoreCard } from './ui/lore-card.js?v=0.19.74';
import { installBackButton } from './ui/back-button.js?v=0.19.74';
import { initSettings } from './core/settings.js?v=0.19.74';
import { installSfx } from './core/sfx.js?v=0.19.74';
import { installAmbience } from './core/ambience.js?v=0.19.74';
import { installSequencer } from './ui/sequencer.js?v=0.19.74';
import { createLeaderboardPanel } from './ui/leaderboard-panel.js?v=0.19.74';
import { createLeaderboardScreen } from './ui/leaderboard-screen.js?v=0.19.74';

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

// The dungeon this build plays (config.activeDungeon). ?dungeon=<id> picks another one, for
// test-only dungeons in the harness (e.g. ?dungeon=test-mine).
function pickDungeon(data) {
  const all = Object.values(data.dungeons);
  const asked = new URLSearchParams(location.search).get('dungeon');
  return all.find((d) => d.id === asked) ?? all.find((d) => d.id === data.config.activeDungeon) ?? all[0];
}

async function boot({ data, files }) {
  const platform = detectPlatform();
  initSettings(data.config);
  installSfx(data.sounds);
  installAmbience(data.sounds);
  installSequencer();
  const dungeon = pickDungeon(data);
  const boardPanel = createLeaderboardPanel(data, dungeon.id); // end-screen leaderboard (docs/leaderboard-plan.md)
  createLeaderboardScreen(root, data, dungeon.id, boardPanel); // Leaderboards screen from the title
  const state = { platform, data, files, dungeon, seed: dailySeed(dungeon.id), mode: null, game: null,
    fromPixelCrown: cameFromPixelCrown(data.config.pixelCrown, platform.host) }; // shows the Pixel Crown link on the title
  const store = createSaveStore(platform, data.config.save);
  let latest = null; // { code, snap } of the newest save this session (or found at boot)
  const cloud = createCloudSave(data.config.cloudSave, dungeon.id); // short codes (docs/cloud-save-plan.md)

  const catalog = buildCatalog(data); // item ids known to this build (old codes may name removed items)
  const decodeCode = (code) => decode(code, data.config.save, (id) => id === dungeon.id, (id) => !!catalog.get(id));

  const found = await store.load(dungeon.id).catch(() => null);
  if (found) {
    const result = await decodeCode(found);
    if (result.ok) latest = { code: found, snap: result.snap };
  }

  function ensureGame() {
    if (state.game) return state.game;
    const game = createGame(data, dungeon);
    const { canvas, mapWrap } = buildGameScreen(root, { ...data, catalog: game.catalog });
    createRenderer(canvas, data.visuals, data.config.viewport.maxDevicePixelRatio, (item) => { const e = game.catalog.get(item.id); return e.look ?? e.kind; }, data.sprites, data.elements.gas,
      (player) => { // the hero's gear, for its look: body armor id, and the right hand's weapon family or ranged weapon id
        const hand = player.equip?.rightHand && game.catalog.get(player.equip.rightHand.id);
        return { armor: player.equip?.body?.id ?? null, weapon: hand?.kind === 'weapon' ? hand.family : hand?.kind === 'ranged' ? hand.id : null };
      },
      (item) => isMagical(game.catalog, item),
      (st, m) => sneakPreview(st, data.weapons, m), data.terrain);
    createInput(canvas, data.visuals);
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
    ensureGame().start({ restore: saved.snap });
    EventBus.emit('menu:setCode', saved.code);
    cloud.announce();
  }

  function showTitle() {
    const s = latest?.snap;
    showTitleScreen(root, state, {
      todayName: dungeonName(data, dungeon, state.seed),
      continueInfo: s ? { dungeon: dungeonName(data, dungeon, s.s), length: data.text.runLength[s.p], floor: s.f } : null,
      onStart: ({ preset, mode }) => {
        // Free Play: a fresh random seed (crypto, not Math.random, which the game never uses).
        const seed = mode === 'free' ? crypto.getRandomValues(new Uint32Array(1))[0] : state.seed;
        cloud.newRun();
        ensureGame().start({ preset, mode, seed });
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

  EventBus.on('run:saved', async ({ code, dungeonId }) => {
    const result = await decodeCode(code);
    latest = { code, snap: result.snap };
    cloud.save(code);
    if (await store.save(dungeonId, code)) EventBus.emit('save:persisted');
  });
  // A finished run can't be continued (its cloud save is deleted too).
  const finish = () => { latest = null; store.clear(dungeon.id); cloud.finish(); };
  EventBus.on('player:died', finish);
  EventBus.on('player:won', finish);
  EventBus.on('ui:mainMenu', showTitle);

  showTitle();
  window.__drakmeirCloud = cloud; // tests
  window.__drakmeirBoot = { ok: true, files: files.length, host: platform.host };
}

loadGameData();
