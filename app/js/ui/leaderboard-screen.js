// Leaderboards screen, opened from the title (docs/leaderboard-plan.md, phase 3): run length
// (Short / Standard / Long) and period (Yesterday / Today / All time), top 100 each. Rows with
// the player's saved name are lit. One server call per run length; switching periods is instant.
// Listens: 'leaderboard:open' (title-screen.js), 'ui:back' (phone Back, Escape). Wording: text.json "leaderboard".

import { EventBus } from '../core/event-bus.js?v=0.19.24';
import { format } from '../util/format.js?v=0.19.24';
import { boardList } from './leaderboard-panel.js?v=0.19.24';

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

// panel: { api, savedName } from createLeaderboardPanel.
export function createLeaderboardScreen(root, data, dungeonId, panel) {
  const t = data.text.leaderboard;
  const presets = Object.keys(data.config.runPresets);
  let preset = presets.includes('standard') ? 'standard' : presets[0];
  let period = 'today';

  function open() {
    if (root.querySelector('.boards-screen')) return;
    const screen = el('div', 'boards-screen');
    const cache = new Map(); // preset -> server answer (fetched fresh each time the screen opens)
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
      const res = cache.get(preset);
      if (res === undefined) { list.replaceChildren(el('p', 'board-note', t.loading)); return; }
      if (!res.ok) { list.replaceChildren(el('p', 'board-note', t.unavailable)); return; }
      const rows = res[period].rows;
      const empty = { yesterday: t.emptyYesterday, today: t.empty, allTime: t.emptyAllTime }[period];
      list.replaceChildren(rows.length ? boardList(rows, t, isMine) : el('p', 'board-note', empty));
      list.scrollTop = 0;
    }

    function render() {
      toggle(presetRow, presets, (id) => data.text.runLength[id], preset, (id) => { preset = id; render(); });
      toggle(periodRow, PERIODS, (id) => t.tabs[id], period, (id) => { period = id; render(); });
      showList();
      if (!cache.has(preset)) {
        const asked = preset;
        cache.set(asked, undefined);
        panel.api.boards(dungeonId, asked).then((res) => {
          cache.set(asked, res);
          if (preset === asked && screen.isConnected) showList();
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

    screen.append(el('h2', 'boards-title', t.screenTitle), presetRow, periodRow,
      el('p', 'mode-hint', format(t.dayNote, { time: utcMidnightHere() })), list, back);
    root.append(screen);
    EventBus.emit('overlay:opened'); // phone Back closes this screen
    render();
  }

  EventBus.on('leaderboard:open', open);
}
