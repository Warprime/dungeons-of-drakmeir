// "New dungeon" card (Eric 2026-12-23): when a dungeon has been released (core/daily.js
// latestRelease), shown over the title screen when the game loads, once per browser, until the
// next release. Everyone sees it, new players too (it shows the game is still growing).
// Its words and pictures: the dungeon file's "release" block; the button: text.json release.

import { EventBus } from '../core/event-bus.js?v=0.20.10';
import { getSettings, setSetting } from '../core/settings.js?v=0.20.10';
import { format } from '../util/format.js?v=0.20.10';

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

// A monster's picture from the actors sheet (sprites.json), drawn into a small canvas.
function portrait(sprites, id) {
  const ref = sprites?.actors?.[id];
  const sheet = ref && sprites.sheets?.[ref.sheet];
  if (!sheet) return null;
  const c = el('canvas', 'release-monster');
  c.width = sheet.cell; c.height = sheet.cell;
  const img = new Image();
  img.onload = () => {
    const step = sheet.cell + (sheet.spacing ?? 0);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, ref.col * step, ref.row * step, sheet.cell, sheet.cell, 0, 0, sheet.cell, sheet.cell);
  };
  img.src = sheet.file;
  return c;
}

export function showReleaseCard(root, data, dungeon, isToday) {
  const info = dungeon?.release;
  const seenKey = data.config.release?.seenSetting ?? 'seenRelease';
  if (!info || getSettings()?.[seenKey] === dungeon.id) return;
  const type = data.text.dungeonTypes?.[dungeon.id] ?? dungeon.id;
  const card = el('div', 'lore release-card');
  const pics = el('div', 'release-monsters');
  for (const id of info.showcase ?? []) { const p = portrait(data.sprites, id); if (p) pics.append(p); }
  const go = el('button', null, data.text.release?.button ?? 'Enter');
  card.append(
    el('h3', 'release-kicker', info.kicker),
    el('h2', null, info.title),
    ...(pics.childElementCount ? [pics] : []),
    ...(info.lines ?? []).map((line) => el('p', null, format(line, { type }))),
    el('p', 'release-when', format(isToday ? info.todayLine : info.laterLine, { type })),
    go,
  );
  root.append(card);
  EventBus.emit('modal:changed', true);
  const close = () => {
    setSetting(seenKey, dungeon.id);
    card.remove();
    document.removeEventListener('keydown', onKey, true);
    EventBus.emit('modal:changed', false);
  };
  const onKey = (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  go.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  go.focus?.();
}
