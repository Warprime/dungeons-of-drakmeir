// Leaderboards screen, opened from the title (docs/leaderboard-plan.md, phase 3): dungeon (today's
// first, then the rest of the daily pool), run length (Short / Standard / Long) and period (Yesterday / Today / All time), top 100 each. Rows with
// the player's saved name are lit. One server call per run length; switching periods is instant.
// Listens: 'leaderboard:open' (title-screen.js), 'ui:back' (phone Back, Escape). Wording: text.json "leaderboard".

import { EventBus } from '../core/event-bus.js?v=0.20.18';
import { format } from '../util/format.js?v=0.20.18';
import { boardList } from './leaderboard-panel.js?v=0.20.18';

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

const PERIODS = ['yesterday', 'today', 'allTime'];

// "7:00 PM" (or the local equivalent) for the next midnight UTC.
function utcMidnightHere() {
  const now = new Date();
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return midnight.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// dungeons: ids, today's daily first. panel: { api, savedName } from createLeaderboardPanel.
export function createLeaderboardScreen(root, data, dungeons, panel) {
  const t = data.text.leaderboard;
  const presets = Object.keys(data.config.runPresets);
  let preset = presets.includes('standard') ? 'standard' : presets[0];
  let period = 'today';
  let dungeonId = dungeons[0];
  const typeOf = (id) => data.text.dungeonTypes?.[id] ?? id;

  function open() {
    if (root.querySelector('.boards-screen')) return;
    const screen = el('div', 'boards-screen');
    const cache = new Map(); // "dungeon|preset" -> server answer (fetched fresh each time the screen opens)
    const dungeonRow = el('div', 'mode-choices');
    const presetRow = el('div', 'mode-choices');
    const periodRow = el('div', 'mode-choices');
    const list = el('div', 'board-list');
    const back = el('button', 'mode-choice board-back', t.back);
    const mine = (panel.savedName() || '').toUpperCase();
    const isMine = (row) => !!mine && row.name === mine;

    const toggle = (row, items, label, current, pick) => {
      row.replaceChildren(...items.map((id) => {
        const b = el('button', `mode-choice${id === current ? ' selected' : ''}`, `${id === current ? '✓ ' : ''}${label(id)}`);
        b.dataset.id = id;
        b.addEventListener('click', () => pick(id));
        return b;
      }));
    };

    function showList() {
      const res = cache.get(`${dungeonId}|${preset}`);
      if (res === undefined) { list.replaceChildren(el('p', 'board-note', t.loading)); return; }
      if (!res.ok) { list.replaceChildren(el('p', 'board-note', t.unavailable)); return; }
      const rows = res[period].rows;
      const empty = { yesterday: t.emptyYesterday, today: t.empty, allTime: t.emptyAllTime }[period];
      list.replaceChildren(rows.length ? boardList(rows, t, isMine) : el('p', 'board-note', empty));
      list.scrollTop = 0;
    }

    function render() {
      if (dungeons.length > 1) toggle(dungeonRow, dungeons, typeOf, dungeonId, (id) => { dungeonId = id; render(); });
      toggle(presetRow, presets, (id) => data.text.runLength[id], preset, (id) => { preset = id; render(); });
      toggle(periodRow, PERIODS, (id) => t.tabs[id], period, (id) => { period = id; render(); });
      showList();
      const key = `${dungeonId}|${preset}`;
      if (!cache.has(key)) {
        cache.set(key, undefined);
        panel.api.boards(dungeonId, preset).then((res) => {
          cache.set(key, res);
          if (`${dungeonId}|${preset}` === key && screen.isConnected) showList();
        });
      }
    }

    let closed = false;
    const offBack = EventBus.on('ui:back', () => close());
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    function close() {
      if (closed) return;
      closed = true;
      offBack();
      window.removeEventListener('keydown', onKey, true);
      screen.remove();
      EventBus.emit('overlay:closed');
    }
    back.addEventListener('click', close);
    window.addEventListener('keydown', onKey, true);

    screen.append(el('h2', 'boards-title', t.screenTitle), dungeonRow, presetRow, periodRow,
      el('p', 'mode-hint', format(t.dayNote, { time: utcMidnightHere() })), list, back);
    root.append(screen);
    EventBus.emit('overlay:opened'); // phone Back closes this screen
    render();
  }

  EventBus.on('leaderboard:open', open);
}
