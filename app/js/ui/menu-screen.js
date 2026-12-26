// In-game menu (☰ in the HUD, or the M key), one centred column (Eric 2026-12-18: it was a mess):
// Resume, story and world, then labelled boxes: Save (the short cloud code, the long offline code
// folded under it), Share this dungeon (the seed), Settings; at the bottom the bug report and Main menu. Text: data/text.json "menu".
// Listens: 'menu:toggle', 'run:saved', 'run:starting', 'save:persisted', 'ui:back',
//   'cloud:pending', 'cloud:saved', 'cloud:failed' (core/cloud-save.js).
// Emits: 'ui:mainMenu', 'overlay:opened/closed', 'modal:changed'.

import { format } from '../util/format.js?v=0.20.13';
import { copyText } from '../util/copy.js?v=0.20.13';
import { EventBus } from '../core/event-bus.js?v=0.20.13';
import { getSettings, setSetting } from '../core/settings.js?v=0.20.13';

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

  // A read-only box and its Copy button side by side. execCommand works in the Rool sandbox
  // (clipboard.writeText does not); the text stays selectable. rows 1: a one-line box.
  function copyRow(value, { rows = 1, extra = '' } = {}) {
    const box = el(rows > 1 ? 'textarea' : 'input', `share-line${extra ? ` ${extra}` : ''}`);
    box.value = value;
    box.readOnly = true;
    if (rows > 1) box.rows = rows; else box.type = 'text';
    const copy = el('button', 'copy-btn', t.copy);
    copy.addEventListener('click', () => {
      box.focus();
      box.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      if (ok) copy.textContent = t.copied;
    });
    const row = el('div', `copy-row${rows > 1 ? ' tall' : ''}`);
    row.append(box, copy);
    return row;
  }

  // A labelled box: Save, Share this dungeon, Settings.
  function card(title, ...children) {
    const c = el('section', 'menu-card');
    c.append(el('h3', null, title), ...children);
    return c;
  }

  // Save: the short code (any device) big, the long one (works offline) folded away under it.
  function saveCard() {
    if (!code) return card(t.saveTitle, el('p', 'menu-help', t.saveNone));
    const parts = [];
    if (cloud.shown) {
      parts.push(copyRow(cloud.shown, { extra: 'cloud-code' }), el('p', 'menu-help', format(t.cloudHelp, { days: data.config.cloudSave.keepDays })));
      if (cloud.replaced) parts.push(el('p', 'menu-help', format(t.cloudReplaced, { old: cloud.replaced })));
      else if (!cloud.mine) parts.push(el('p', 'menu-help', t.cloudNotMine));
    }
    if (cloud.status === 'pending' && !cloud.shown) parts.push(el('p', 'menu-help', t.cloudPending));
    if (cloud.status === 'failed') parts.push(el('p', 'menu-help cloud-failed', cloud.shown ? t.cloudBehind : t.cloudFailed));
    const offline = el('details', 'offline-code');
    // No short code (server down): the long code is the one to use, so it starts open.
    if (!cloud.shown) offline.open = true;
    offline.append(el('summary', null, t.longTitle), el('p', 'menu-help', t.saveHelp), copyRow(code, { rows: 3 }));
    if (persisted) offline.append(el('p', 'menu-help', t.savedLocal));
    parts.push(offline);
    return card(t.saveTitle, ...parts);
  }

  // Share: the seed, so someone else can play the same dungeon.
  function shareCard() {
    const help = format(t.seedHelp, { mode: t.modes[run.mode] ?? run.mode, length: data.text.runLength[run.preset] ?? run.preset });
    const seedRow = el('div', 'seed-row');
    seedRow.append(el('span', 'seed-label', t.seedTitle), copyRow(String(run.seed)));
    return card(t.shareTitle, seedRow, el('p', 'menu-help', help));
  }

  // Settings: a row each, the name on the left and its value on a button (On / Off in words).
  function settingsCard() {
    const rows = [];
    const toggle = (name, label, value, onClick) => {
      const r = el('div', 'setting-row');
      const b = el('button', `setting${value.on ? ' on' : ''}`, value.text);
      b.dataset.setting = name;
      b.addEventListener('click', onClick);
      r.append(el('span', null, label), b);
      rows.push(r);
    };
    for (const [name, label] of [['popups', t.popupsSetting], ['sound', t.soundSetting], ...(data.sprites?.enabled ? [['idleMotion', t.idleMotionSetting], ['shadows', t.shadowsSetting]] : [])]) { // idle motion: render/squish.js; shadows: render/light-layer.js
      const on = getSettings()?.[name] !== false;
      toggle(name, label, { on, text: on ? t.on : t.off }, () => { setSetting(name, !on); render(); });
    }
    // Display: ASCII letters or sprite art (only when the build has art: data/sprites.json enabled).
    if (data.sprites?.enabled) {
      const sprites = getSettings()?.display === 'sprites';
      toggle('display', t.displaySetting, { on: sprites, text: sprites ? t.displaySprites : t.displayAscii },
        () => { setSetting('display', sprites ? 'ascii' : 'sprites'); render(); });
    }
    // Speed: how fast a turn plays back (config.settings.speeds; ui/sequencer.js, renderer.js).
    const speeds = data.config.settings.speeds ?? [1];
    if (speeds.length > 1) {
      const nowSpeed = getSettings()?.speed || 1;
      const at = Math.max(0, speeds.findIndex((v) => v >= nowSpeed));
      const say = (v) => (v === 1 ? t.speedNormal : format(t.speedTimes, { n: v }));
      const r = el('label', 'setting-row setting-range');
      const words = el('span', 'speed-value', say(speeds[at]));
      const slider = el('input');
      Object.assign(slider, { type: 'range', min: 0, max: speeds.length - 1, step: 1, value: at });
      slider.setAttribute('aria-label', t.speedSetting);
      slider.addEventListener('input', () => { const v = speeds[Number(slider.value)]; words.textContent = say(v); setSetting('speed', v); });
      r.append(el('span', null, t.speedSetting), slider, words);
      rows.push(r);
    }
    return card(t.settingsTitle, ...rows);
  }

  function render() {
    const resume = el('button', 'menu-resume', t.resume);
    resume.addEventListener('click', close);
    const story = el('button', null, data.text.lore.menuButton);
    story.addEventListener('click', () => { close(); EventBus.emit('lore:request'); });
    const world = el('button', null, data.text.world.menuButton);
    world.addEventListener('click', () => { close(); EventBus.emit('lore:world'); });
    const pair = el('div', 'menu-pair');
    pair.append(story, world);

    // Bottom: the bug report (copies a text for the developer) and leaving the run.
    const foot = el('div', 'menu-foot');
    if (confirming) {
      const yes = el('button', null, t.confirmYes);
      const no = el('button', null, t.confirmNo);
      yes.addEventListener('click', () => { close(); EventBus.emit('ui:mainMenu'); });
      no.addEventListener('click', () => { confirming = false; render(); });
      const ask = el('div', 'menu-confirm');
      ask.append(el('p', 'menu-help', t.confirmQuit), yes, no);
      foot.append(ask);
    } else {
      if (run) {
        const report = el('button', 'menu-report', t.reportButton);
        report.addEventListener('click', () => EventBus.emit('report:request', (r) => { if (copyText(r)) report.textContent = data.text.report.copied; }));
        foot.append(report);
      }
      const leave = el('button', null, t.mainMenu);
      leave.addEventListener('click', () => { confirming = true; render(); });
      foot.append(leave);
    }

    const column = el('div', 'menu-column');
    column.append(el('h2', null, t.title), resume, pair, saveCard());
    if (run) column.append(shareCard());
    column.append(settingsCard(), foot);
    panel.replaceChildren(column);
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
