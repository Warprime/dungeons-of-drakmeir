// Boot sequence: detect platform -> load data -> show title.

import { EventBus } from './core/event-bus.js';
import { loadGameData } from './core/data-loader.js';
import { detectPlatform } from './core/platform.js';
import { dailySeed } from './core/rng.js';
import { showTitleScreen, showLoadError } from './ui/title-screen.js';
import { buildGameScreen } from './ui/game-screen.js';
import { createRenderer } from './render/renderer.js';
import { createInput } from './ui/input.js';
import { createGame } from './game/game.js';
import { createInventoryScreen } from './ui/inventory-screen.js';
import { installBackButton } from './ui/back-button.js';

const root = document.getElementById('game');
const FALLBACK_ERROR = 'Data failed to load'; // shown only if text.json itself is missing

EventBus.on('data:error', ({ errors, data }) => {
  showLoadError(root, data?.text?.loadFailed ?? FALLBACK_ERROR, errors);
  window.__drakmeirBoot = { ok: false, errors };
});

EventBus.on('data:loaded', ({ data, files }) => {
  const state = {
    platform: detectPlatform(),
    data,
    files,
    seed: dailySeed(data.dungeons.blackWarren.id),
    audio: null,
  };
  showTitleScreen(root, state);
  EventBus.once('title:start', ({ preset }) => startGame(state, preset));
  window.__drakmeirBoot = { ok: true, files: files.length, host: state.platform.host };
});

function startGame({ data, seed }, preset) {
  const game = createGame(data, seed);
  const { canvas, mapWrap } = buildGameScreen(root, { ...data, catalog: game.catalog });
  createRenderer(canvas, data.visuals, data.config.viewport.maxDevicePixelRatio, (item) => { const e = game.catalog.get(item.id); return e.look ?? e.kind; }, data.sprites, data.elements.gas);
  createInput(canvas, data.visuals);
  createInventoryScreen(mapWrap, data, game.catalog);
  installBackButton();
  game.start(preset);
  window.__drakmeirGame = game; // dev/testing hook
}

loadGameData();
