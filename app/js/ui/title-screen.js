// Title screen: Daily / Free Play, run length, then the class; Continue, and loading a save code.
// Shown at boot, and again over the game when the player picks "Main menu".
// All text comes from data/text.json ("title_screen", "runLength", "leaderboard").
//
// options: {
//   todayName, todayType: today's daily dungeon (its rolled name, its kind: "Mines")
//   continueInfo: { dungeon, type, length, floor } | null   -> shows a Continue button
//   onStart({ preset, mode, cls }), onContinue(), onCode(long or short code) -> Promise<{ ok, error }>
// }

import { EventBus } from '../core/event-bus.js?v=0.20.35';
import { format } from '../util/format.js?v=0.20.35';
import { BUILD, isStale } from '../core/build.js?v=0.20.35';
import { unlockAudio, playBlip } from '../core/audio.js?v=0.20.35';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Developer details, shown only when running locally.
function reportLines(state) {
  const { platform, files, data, seed } = state;
  return [
    `host: ${platform.host} (origin ${platform.origin})`,
    `viewport: ${platform.viewport.width}×${platform.viewport.height} @${platform.dpr}x`,
    `localStorage: ${platform.localStorage ? 'yes' : 'no'} · data files: ${files.length}`,
    `daily seed (${state.dungeon.id}): ${seed}`,
  ];
}

export function showTitleScreen(root, state, options) {
  const { text, config } = state.data;
  const t = text.title_screen;
  const overlay = !!root.querySelector('.game-screen');
  root.querySelector('.title-screen')?.remove();
  const screen = el('div', `title-screen${overlay ? ' overlay' : ''}`);
  let mode = state.mode ?? config.save.defaultMode;
  let busy = false;

  const close = () => {
    screen.remove();
    EventBus.emit('modal:changed', false);
  };
  const begin = (fn) => {
    if (busy) return;
    busy = true;
    // Never let audio block the game: if the browser holds audio back, play on in silence.
    unlockAudio().then(playBlip).catch(() => {});
    fn();
    close();
  };

  // Daily / Free Play. The chosen one gets a check mark, not just a color.
  const modes = el('div', 'mode-choices');
  const hint = el('p', 'mode-hint');
  const modeButtons = Object.keys(t.modes).map((m) => {
    const b = el('button', 'mode-choice');
    b.dataset.mode = m;
    b.addEventListener('click', () => { mode = m; state.mode = m; renderModes(); });
    modes.append(b);
    return b;
  });
  function renderModes() {
    for (const b of modeButtons) {
      const on = b.dataset.mode === mode;
      b.classList.toggle('selected', on);
      b.textContent = `${on ? '✓ ' : ''}${t.modes[b.dataset.mode]}`;
    }
    hint.textContent = t.modeHint[mode];
  }
  renderModes();

  // Run length: Short / Standard / Long (floors from config.runPresets).
  const choices = el('div', 'run-choices');
  for (const preset of Object.keys(config.runPresets)) {
    const b = el('button', 'run-choice');
    b.dataset.preset = preset;
    b.append(el('span', 'run-name', text.runLength[preset]),
      el('span', 'run-floors', format(text.runLength.floors, { n: config.runPresets[preset] })));
    b.addEventListener('click', () => pickClass(preset));
    choices.append(b);
  }

  screen.append(el('h1', 'title', text.title), el('p', 'subtitle', format(text.subtitle, { dungeon: options.todayName ?? '', type: options.todayType ?? '' })), modes, hint,
    el('p', 'tap-prompt', text.runLength.prompt), choices);

  // Then the class (Eric 2026-12-31): four cards in the class colours; the kit, then how it plays.
  const front = [];
  function pickClass(preset) {
    if (busy) return;
    front.splice(0, front.length, ...screen.children);
    const cards = el('div', 'class-choices');
    for (const cls of config.player.classes) {
      const path = text.levelUp.paths[cls];
      const b = el('button', `class-choice path-${cls}`);
      b.append(el('span', 'class-name', path.name), el('span', 'class-kit', t.classKits[cls]), el('span', 'class-desc', path.description));
      b.addEventListener('click', () => begin(() => options.onStart({ preset, mode, cls })));
      cards.append(b);
    }
    const back = el('button', 'mode-choice class-back', t.classBack);
    back.addEventListener('click', () => screen.replaceChildren(...front));
    screen.replaceChildren(el('h1', 'title', text.title), el('p', 'tap-prompt', format(t.classPrompt, { length: text.runLength[preset] })), cards, back);
  }

  if (options.continueInfo) {
    const c = options.continueInfo;
    const b = el('button', 'continue-run');
    b.append(el('span', 'run-name', t.continue), el('span', 'run-floors', format(t.continueDetail, c)));
    b.addEventListener('click', () => begin(options.onContinue));
    screen.append(b);
  }

  // Leaderboards (ui/leaderboard-screen.js opens over the title).
  const boards = el('button', 'mode-choice boards-open', text.leaderboard.open);
  boards.addEventListener('click', () => EventBus.emit('leaderboard:open'));
  screen.append(boards);

  // Save code entry (folded away until asked for).
  const codeBox = el('details', 'code-box');
  const area = el('textarea', 'code-input');
  area.placeholder = t.codePlaceholder;
  area.rows = 3;
  area.spellcheck = false;
  const load = el('button', null, t.codeLoad);
  const error = el('p', 'code-error');
  // A short code is fetched from the save server first (main.js onCode), so it can take a moment.
  let loading = false;
  load.addEventListener('click', async () => {
    if (busy || loading) return;
    loading = true;
    load.textContent = t.codeLoading;
    error.textContent = '';
    const result = await options.onCode(area.value).finally(() => { loading = false; load.textContent = t.codeLoad; });
    if (!result.ok) {
      const message = t[`code${result.error[0].toUpperCase()}${result.error.slice(1)}`] ?? t.codeInvalid;
      error.textContent = format(message, { days: config.cloudSave.keepDays });
      return;
    }
    begin(() => {});
  });
  codeBox.append(el('summary', null, t.codeToggle), area, load, error);
  // The running code's version (not the data's): an old cached build can't pass for the new one.
  screen.append(codeBox, el('p', 'version', format(t.version, { version: BUILD })));
  if (isStale(config.version)) screen.prepend(el('p', 'stale-banner', format(t.staleBuild, { running: BUILD, latest: config.version })));

  if (state.platform.host === 'local') {
    const report = el('pre', 'boot-report', reportLines(state).join('\n'));
    const box = el('details', 'report-box');
    box.append(el('summary', null, text.bootReport), report);
    screen.append(box);
  }

  // Back to pixelcrowngames.com, only for players who came from there (main.js state.fromPixelCrown).
  if (state.fromPixelCrown) {
    const home = el('a', 'mode-choice home-link', t.pixelCrown);
    home.href = config.pixelCrown.url;
    home.setAttribute('aria-label', t.pixelCrownLabel);
    home.addEventListener('click', (e) => e.stopPropagation());
    screen.prepend(home);
  }

  if (overlay) root.append(screen); else root.replaceChildren(screen);
  if (overlay) EventBus.emit('modal:changed', true);
}

export function showLoadError(root, message, errors) {
  root.replaceChildren(el('div', 'title-screen'));
  const box = root.firstChild;
  box.append(el('h1', 'title', message), el('pre', 'boot-report', errors.join('\n')));
}
