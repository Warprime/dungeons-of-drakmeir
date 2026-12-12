// Title screen + Phase 0 boot report. All text comes from data/text.json.

import { EventBus } from '../core/event-bus.js';
import { format } from '../util/format.js';
import { unlockAudio, playBlip } from '../core/audio.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function reportLines(state) {
  const { platform, files, data, seed, audio } = state;
  const lines = [
    `host: ${platform.host} (origin ${platform.origin})`,
    `input: ${platform.touch ? 'touch' : 'mouse'}${platform.hover ? ' + hover' : ''}`,
    `viewport: ${platform.viewport.width}×${platform.viewport.height} @${platform.dpr}x`,
    `localStorage: ${platform.localStorage ? 'yes' : 'no'}`,
    `rool hooks: ${platform.roolHooks ? platform.roolHooks.join(', ') || '(none)' : 'absent'}`,
    `data files: ${files.length} loaded`,
    `monsters: ${data.monsters.length}, weapons: ${data.weapons.melee.length + data.weapons.ranged.length}`,
    `daily seed (${data.dungeons.blackWarren.id}): ${seed}`,
  ];
  if (audio) lines.push(`audio: ${audio.state} @ ${audio.sampleRate} Hz`);
  return lines;
}

export function showTitleScreen(root, state) {
  const { text } = state.data;
  root.replaceChildren();

  const screen = el('div', 'title-screen');
  // Run length: Short / Standard / Long (floors from config.runPresets).
  const choices = el('div', 'run-choices');
  for (const preset of Object.keys(state.data.config.runPresets)) {
    const b = el('button', 'run-choice');
    b.dataset.preset = preset;
    b.append(el('span', 'run-name', text.runLength[preset]),
      el('span', 'run-floors', format(text.runLength.floors, { n: state.data.config.runPresets[preset] })));
    choices.append(b);
  }
  screen.append(
    el('h1', 'title', text.title),
    el('p', 'subtitle', text.subtitle),
    el('p', 'tap-prompt', text.runLength.prompt),
    choices,
  );

  const report = el('pre', 'boot-report');
  const reportBox = el('details', 'report-box');
  reportBox.append(el('summary', null, `${text.bootReport} · ${text.phase}`), report);
  screen.append(reportBox);
  root.append(screen);

  const render = () => { report.textContent = reportLines(state).join('\n'); };
  render();

  EventBus.on('audio:state', (audio) => { state.audio = audio; render(); });

  choices.addEventListener('click', (event) => {
    const button = event.target.closest('.run-choice');
    if (!button || screen.classList.contains('started')) return;
    // Never let audio block the game: if the browser holds audio back, play on in silence.
    unlockAudio().then(playBlip).catch(() => {});
    screen.classList.add('started');
    EventBus.emit('title:start', { preset: button.dataset.preset });
  });
}

export function showLoadError(root, message, errors) {
  root.replaceChildren(el('div', 'title-screen'));
  const box = root.firstChild;
  box.append(el('h1', 'title', message), el('pre', 'boot-report', errors.join('\n')));
}
