// The leaderboard part of the end screen (docs/leaderboard-plan.md, phase 2): a name box and
// Submit for a fresh daily run, then where it placed and today's top 100 for this run length.
// Free play and continued runs only see the board.
// Listens: 'leaderboard:show' { slot, run } from game-screen.js. Wording: text.json "leaderboard".

import { EventBus } from '../core/event-bus.js?v=0.20.34';
import { format } from '../util/format.js?v=0.20.34';
import { createLeaderboardApi } from '../core/leaderboard-api.js?v=0.20.34';

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

// One board as a list. isMine(row) marks the player's own rows.
// Replay check marks (docs/replay-check-plan.md): row.check is 'ok' (✓), 'pending' (⏳) or
// 'unchecked' (no mark). A symbol, not just a colour; its label is read out by screen readers.
function checkMark(row, t) {
  const mark = { ok: ['checked', t.checkedMark, t.checkedLabel], pending: ['checking', t.checkingMark, t.checkingLabel] }[row.check];
  if (!mark) return null;
  const span = el('span', `board-check ${mark[0]}`, mark[1]);
  span.title = mark[2];
  span.setAttribute('aria-label', mark[2]);
  return span;
}

export function boardList(rows, t, isMine = () => false) {
  const list = el('ol', 'board-rows');
  for (const row of rows) {
    const li = el('li', isMine(row) ? 'me' : null);
    const name = el('span', 'board-name');
    name.append(el('span', 'board-name-text', row.name));
    const mark = checkMark(row, t);
    if (mark) name.append(mark);
    // The class the run was played with (from 0.20.27; Eric 2026-12-31), in its colour (main.css .path-*).
    if (row.cls && t.classTags?.[row.cls]) name.append(el('span', `board-class path-${row.cls}`, t.classTags[row.cls]));
    li.append(
      el('span', 'board-rank', `#${row.rank}`),
      name,
      el('span', 'board-result', row.won ? t.rowWin : format(t.rowFloor, { floor: row.floor })),
      el('span', 'board-gold', row.turns != null ? format(t.rowGoldTurns, { gold: row.gold, turns: row.turns.toLocaleString('en-US') }) : format(t.rowGold, { gold: row.gold })),
    );
    list.append(li);
  }
  if (rows.some((r) => r.check)) list.append(el('li', 'board-legend', t.checkLegend));
  return list;
}

// Each run's board is its own dungeon's (run.dungeon; the daily pool changes it day to day).
export function createLeaderboardPanel(data) {
  const { config } = data;
  const t = data.text.leaderboard;
  const api = createLeaderboardApi(config.leaderboard);

  const savedName = () => { try { return localStorage.getItem(config.leaderboard.nameKey) ?? ''; } catch { return ''; } };
  const keepName = (name) => { try { localStorage.setItem(config.leaderboard.nameKey, name); } catch { /* Rool shared link */ } };
  const errorText = (code) => t.errors[code] ?? format(t.errors.other, { code });

  function show(slot, run) {
    const box = el('section', 'board-panel');
    const status = el('p', 'board-status');
    const listWrap = el('div', 'board-list');
    const dungeonId = run.dungeon;
    box.append(el('h3', null, format(t.title, { type: data.text.dungeonTypes?.[dungeonId] ?? dungeonId })));

    async function loadBoard(highlightRank = null) {
      if (!listWrap.firstChild) listWrap.replaceChildren(el('p', 'board-note', t.loading));
      const res = await api.boards(dungeonId, run.preset);
      if (!res.ok) { listWrap.replaceChildren(el('p', 'board-note', t.unavailable)); return; }
      const rows = res.today.rows;
      listWrap.replaceChildren(rows.length ? boardList(rows, t, (row) => row.rank === highlightRank) : el('p', 'board-note', t.empty));
      listWrap.querySelector('.me')?.scrollIntoView({ block: 'nearest' });
    }

    if (run.mode !== 'daily' || run.continued) {
      box.append(el('p', 'board-note', run.mode !== 'daily' ? t.freePlay : t.continued), listWrap);
    } else {
      // Not a <form>: the Rool sandbox has no 'allow-forms', so a form's submit is silently blocked there.
      const form = el('div', 'board-form');
      const input = el('input', 'board-input');
      Object.assign(input, { type: 'text', value: savedName(), maxLength: config.leaderboard.nameMaxLength, placeholder: t.namePlaceholder,
        autocomplete: 'off', spellcheck: false, enterKeyHint: 'send' });
      input.setAttribute('autocapitalize', 'characters');
      const send = el('button', null, t.submit);
      send.type = 'button';
      form.append(input, send);
      // Typing must not reach the game's keyboard controls (Space, movement letters, M for the menu).
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); if (!send.disabled) submit(); }
      });
      send.addEventListener('click', () => submit());
      async function submit() {
        send.disabled = true;
        input.disabled = true;
        status.textContent = t.sending;
        status.classList.remove('bad');
        const res = await api.submit(run, input.value, config.save.version);
        if (res.ok) {
          keepName(res.name);
          form.remove();
          status.textContent = format(t.placed, res.rank);
          loadBoard(res.rank.day);
          return;
        }
        status.textContent = errorText(res.error);
        status.classList.add('bad');
        const final = res.error === 'duplicate' || res.error === 'old-seed' || res.error === 'wrong-dungeon';
        if (final) { form.remove(); return; }
        send.disabled = false;
        input.disabled = false;
      }
      box.append(form, status, listWrap);
    }

    slot.replaceChildren(box);
    loadBoard();
  }

  EventBus.on('leaderboard:show', ({ slot, run }) => show(slot, run));
  return { api, savedName };
}
