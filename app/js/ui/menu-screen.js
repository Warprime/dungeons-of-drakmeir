// In-game menu (☰ in the HUD, or the M key): Resume, the run's short cloud code and its long
// save code with Copy buttons, and Main menu (leave the run). Text: data/text.json "menu".
// Listens: 'menu:toggle', 'run:saved', 'run:starting', 'save:persisted', 'ui:back',
//   'cloud:pending', 'cloud:saved', 'cloud:failed' (core/cloud-save.js).
// Emits: 'ui:mainMenu', 'overlay:opened/closed', 'modal:changed'.

import { format } from '../util/format.js?v=0.19.30';
import { copyText } from '../util/copy.js?v=0.19.30';
import { EventBus } from '../core/event-bus.js?v=0.19.30';
import { getSettings, setSetting } from '../core/settings.js?v=0.19.30';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createMenuScreen(parent, data) {
  const t = data.text.menu;
  const panel = el('div', 'menu-panel hidden');
  parent.append(panel);
  let code = null;
  let persisted = false;
  let cloud = { status: 'none', shown: null, replaced: null, mine: true }; // the run's short code
  let confirming = false;
  let run = null; // { seed, mode, preset } of the current run
  EventBus.on('state:changed', (s) => { run = s?.run ?? null; });

  // A read-only text box and its Copy button. execCommand works in the Rool sandbox
  // (clipboard.writeText does not); the text stays selectable.
  function copyBox(value, rows, extra) {
    const area = el('textarea', `share-line${extra ? ` ${extra}` : ''}`);
    area.value = value;
    area.readOnly = true;
    area.rows = rows;
    const copy = el('button', null, t.copy);
    copy.addEventListener('click', () => {
      area.focus();
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      if (ok) copy.textContent = t.copied;
    });
    return [area, copy];
  }

  function render() {
    const resume = el('button', null, t.resume);
    resume.addEventListener('click', close);

    const save = el('div', 'menu-save');
    save.append(el('h3', null, t.saveTitle));
    if (code) {
      // The short code first (any device, while the server has it), then the long one (works offline).
      if (cloud.shown) {
        save.append(el('p', 'menu-help', format(t.cloudHelp, { days: data.config.cloudSave.keepDays })), ...copyBox(cloud.shown, 1, 'cloud-code'));
        if (cloud.replaced) save.append(el('p', 'menu-help', format(t.cloudReplaced, { old: cloud.replaced })));
        else if (!cloud.mine) save.append(el('p', 'menu-help', t.cloudNotMine));
      }
      if (cloud.status === 'pending' && !cloud.shown) save.append(el('p', 'menu-help', t.cloudPending));
      if (cloud.status === 'failed') save.append(el('p', 'menu-help cloud-failed', cloud.shown ? t.cloudBehind : t.cloudFailed));
      save.append(el('h4', null, t.longTitle), el('p', 'menu-help', t.saveHelp), ...copyBox(code, 3));
      if (persisted) save.append(el('p', 'menu-help', t.savedLocal));
    } else save.append(el('p', 'menu-help', t.saveNone));

    const quit = el('div', 'menu-quit');
    if (confirming) {
      const yes = el('button', null, t.confirmYes);
      const no = el('button', null, t.confirmNo);
      yes.addEventListener('click', () => { close(); EventBus.emit('ui:mainMenu'); });
      no.addEventListener('click', () => { confirming = false; render(); });
      quit.append(el('p', 'menu-help', t.confirmQuit), yes, no);
    } else {
      const leave = el('button', null, t.mainMenu);
      leave.addEventListener('click', () => { confirming = true; render(); });
      quit.append(leave);
    }
    // Settings: each is a toggle showing On / Off in words (not just a color).
    const settings = el('div', 'menu-save');
    settings.append(el('h3', null, t.settingsTitle));
    for (const [name, label] of [['popups', t.popupsSetting], ['sound', t.soundSetting]]) {
      const on = getSettings()?.[name] !== false;
      const b = el('button', `setting${on ? ' on' : ''}`, `${label}: ${on ? t.on : t.off}`);
      b.dataset.setting = name;
      b.addEventListener('click', () => { setSetting(name, !on); render(); });
      settings.append(b);
    }
    // Speed: how fast a turn plays back (config.settings.speeds; ui/sequencer.js, renderer.js).
    const speeds = data.config.settings.speeds ?? [1];
    if (speeds.length > 1) {
      const nowSpeed = getSettings()?.speed || 1;
      const at = Math.max(0, speeds.findIndex((v) => v >= nowSpeed));
      const say = (v) => `${t.speedSetting}: ${v === 1 ? t.speedNormal : format(t.speedTimes, { n: v })}`;
      const label = el('label', 'setting-range');
      const words = el('span', null, say(speeds[at]));
      const slider = el('input');
      Object.assign(slider, { type: 'range', min: 0, max: speeds.length - 1, step: 1, value: at });
      slider.setAttribute('aria-label', t.speedSetting);
      slider.addEventListener('input', () => { const v = speeds[Number(slider.value)]; words.textContent = say(v); setSetting('speed', v); });
      label.append(words, slider);
      settings.append(label);
    }
    // Display: ASCII letters or sprite art (only when the build has art: data/sprites.json enabled).
    if (data.sprites?.enabled) {
      const sprites = getSettings()?.display === 'sprites';
      const b = el('button', `setting${sprites ? ' on' : ''}`, `${t.displaySetting}: ${sprites ? t.displaySprites : t.displayAscii}`);
      b.dataset.setting = 'display';
      b.addEventListener('click', () => { setSetting('display', sprites ? 'ascii' : 'sprites'); render(); });
      settings.append(b);
    }
    // The run's seed, so a dungeon can be shared (and reported).
    const seedBox = el('div', 'menu-save');
    if (run) {
      seedBox.append(el('h3', null, t.seedTitle), el('p', 'menu-help', format(t.seedHelp, { mode: t.modes[run.mode] ?? run.mode, length: data.text.runLength[run.preset] ?? run.preset })));
      seedBox.append(...copyBox(String(run.seed), 1));
    }
    if (run) {
      const report = el('button', null, data.text.report.copy);
      report.addEventListener('click', () => EventBus.emit('report:request', (r) => { if (copyText(r)) report.textContent = data.text.report.copied; }));
      seedBox.append(report);
    }
    const story = el('button', null, data.text.lore.menuButton);
    story.addEventListener('click', () => { close(); EventBus.emit('lore:request'); });
    const world = el('button', null, data.text.world.menuButton);
    world.addEventListener('click', () => { close(); EventBus.emit('lore:world'); });
    panel.replaceChildren(el('h2', null, t.title), resume, story, world, save, seedBox, settings, quit);
  }

  function open() {
    confirming = false;
    render();
    panel.classList.remove('hidden');
    EventBus.emit('overlay:opened');
    EventBus.emit('modal:changed', true);
  }
  function close() {
    if (panel.classList.contains('hidden')) return;
    panel.classList.add('hidden');
    EventBus.emit('overlay:closed');
    EventBus.emit('modal:changed', false);
  }

  EventBus.on('menu:toggle', () => (panel.classList.contains('hidden') ? open() : close()));
  EventBus.on('ui:back', close);
  EventBus.on('run:saved', (s) => { code = s.code; persisted = false; });
  EventBus.on('save:persisted', () => { persisted = true; });
  EventBus.on('run:starting', () => { code = null; persisted = false; cloud = { status: 'none', shown: null, replaced: null, mine: true }; close(); });
  // Redrawn when open, so the short code appears as soon as the server answers.
  const redraw = () => { if (!panel.classList.contains('hidden') && !confirming) render(); };
  EventBus.on('cloud:pending', () => { cloud = { ...cloud, status: 'pending' }; redraw(); });
  EventBus.on('cloud:failed', () => { cloud = { ...cloud, status: 'failed' }; redraw(); });
  // A new code made on this device stays marked as replacing the old one for the rest of the run.
  EventBus.on('cloud:saved', (c) => { cloud = { status: 'ok', shown: c.shown, replaced: c.replaced ?? cloud.replaced, mine: c.mine }; redraw(); });
  // A continued run starts with the code it was loaded from.
  EventBus.on('menu:setCode', (c) => { code = c; });
}
