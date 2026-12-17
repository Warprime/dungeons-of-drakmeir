// In-game menu (☰ in the HUD, or the M key): Resume, the current save code with a Copy
// button, and Main menu (leave the run). Text: data/text.json "menu".
// Listens: 'menu:toggle', 'run:saved', 'run:starting', 'save:persisted', 'ui:back'.
// Emits: 'ui:mainMenu', 'overlay:opened/closed', 'modal:changed'.

import { format } from '../util/format.js?v=0.19.16';
import { copyText } from '../util/copy.js?v=0.19.16';
import { EventBus } from '../core/event-bus.js?v=0.19.16';
import { getSettings, setSetting } from '../core/settings.js?v=0.19.16';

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
  let confirming = false;
  let run = null; // { seed, mode, preset } of the current run
  EventBus.on('state:changed', (s) => { run = s?.run ?? null; });

  function render() {
    const resume = el('button', null, t.resume);
    resume.addEventListener('click', close);

    const save = el('div', 'menu-save');
    save.append(el('h3', null, t.saveTitle));
    if (code) {
      const area = el('textarea', 'share-line');
      area.value = code;
      area.readOnly = true;
      area.rows = 3;
      const copy = el('button', null, t.copy);
      // execCommand works in the Rool sandbox (clipboard.writeText does not); the text stays selectable.
      copy.addEventListener('click', () => {
        area.focus();
        area.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        if (ok) copy.textContent = t.copied;
      });
      save.append(el('p', 'menu-help', t.saveHelp), area, copy);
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
      const line = el('textarea', 'share-line');
      line.value = String(run.seed);
      line.readOnly = true;
      line.rows = 1;
      const copySeed = el('button', null, t.copy);
      copySeed.addEventListener('click', () => {
        line.focus();
        line.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        if (ok) copySeed.textContent = t.copied;
      });
      seedBox.append(line, copySeed);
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
  EventBus.on('run:starting', () => { code = null; persisted = false; close(); });
  // A continued run starts with the code it was loaded from.
  EventBus.on('menu:setCode', (c) => { code = c; });
}
