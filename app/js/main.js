// Boot sequence: detect platform -> load data -> show title.

import { EventBus } from './core/event-bus.js';
import { loadGameData } from './core/data-loader.js';
import { detectPlatform } from './core/platform.js';
import { dailySeed } from './core/rng.js';
import { showTitleScreen, showLoadError } from './ui/title-screen.js';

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
  window.__drakmeirBoot = { ok: true, files: files.length, host: state.platform.host };
});

loadGameData();
