// Levelling UI: the XP bar under the top bar, "+XP" numbers that drop from the bar
// (so your eye goes up to it, Eric), and the level-up card: a path, then three perk choices.

import { EventBus } from '../core/event-bus.js?v=0.20.12';
import { format } from '../util/format.js?v=0.20.12';
import { getSettings } from '../core/settings.js?v=0.20.12';
import { xpToReach, rankOf } from '../game/progression.js?v=0.20.12';

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

export function createLevelUi(root, mapWrap, data) {
  const prog = data.progression;
  const t = data.text.levelUp;
  const hud = root.querySelector('.hud');
  const bar = el('div', 'xp-bar');
  const fill = el('div', 'xp-fill');
  bar.append(fill);
  hud.append(bar);
  const floats = el('div', 'xp-floats');
  mapWrap.append(floats);
  const card = el('div', 'levelup hidden');
  mapWrap.append(card);

  let state = null;
  let playing = false;
  let waiting = null; // an offer to show once the turn has finished playing

  function renderBar() {
    if (!state) return;
    const p = state.player;
    const from = xpToReach(prog, p.level ?? 1);
    const to = xpToReach(prog, (p.level ?? 1) + 1);
    fill.style.width = `${Math.max(0, Math.min(1, ((p.xp ?? 0) - from) / Math.max(1, to - from))) * 100}%`;
  }

  // "+4 XP" drops down from the bar and fades.
  function floatXp(amount) {
    if (!getSettings().popups) return;
    const f = el('div', 'xp-float', format(t.xpGain, { amount }));
    f.style.left = `${8 + (floats.childElementCount % 3) * 46}px`;
    floats.append(f);
    f.addEventListener('animationend', () => f.remove());
  }

  // A new level: the gold burst on the hero first (visuals levelUpFx), then the card. While the card
  // is up, every blocked command re-sends the offer: that just redraws it.
  const cardLook = data.visuals.levelUpCard ?? { delayMs: 0, armMs: 0 };
  const celebrated = new Set(); // levels whose burst has played
  let holding = null; // the timer between the burst and the card

  function show(offer) {
    if (playing) { waiting = offer; return; }
    if (holding) return;
    if (!celebrated.has(offer.level)) {
      celebrated.add(offer.level);
      EventBus.emit('fx:levelUp', { text: t.banner });
      EventBus.emit('sfx', { name: 'levelUp' });
      holding = setTimeout(() => { holding = null; reveal(offer); }, cardLook.delayMs);
      return;
    }
    reveal(offer);
  }

  function reveal(offer) {
    const p = state.player;
    // Arm the card when it comes up, and again when it turns from paths to perks (a double click on a
    // path shouldn't pick the perk that appears under it).
    const fresh = card.classList.contains('hidden') || card.dataset.stage !== (offer.path ?? '');
    card.dataset.stage = offer.path ?? '';
    // First a path (Warrior, Rogue, Magic), then a perk from that path's offer (Eric 2026-12-23).
    const path = offer.path && t.paths[offer.path];
    card.replaceChildren(
      el('h2', null, format(t.title, { level: offer.level })),
      el('p', 'levelup-sub', path ? format(t.pathSubtitle, { path: path.name }) : format(t.subtitle, { hp: prog.levels.hpPerLevel })),
    );
    // Each card in its path's colour (Eric 2026-12-24): grey General, red Rogue, yellow Warrior, blue Magic (main.css .path-*).
    const button = (name, side, desc, onPick, group) => {
      const b = el('button', `perk path-${group}`);
      b.append(el('span', 'perk-name', name), el('span', 'perk-rank', side), el('span', 'perk-desc', desc));
      b.addEventListener('click', () => {
        if (card.classList.contains('arming')) return; // just came up: that click was meant for the map
        onPick();
      });
      card.append(b);
    };
    if (!offer.path) {
      for (const id of offer.paths) button(t.paths[id].name, '', t.paths[id].description, () => EventBus.emit('perk:path', id), id);
    } else {
      for (const id of offer.perks) {
        const perk = prog.perks.list[id];
        const isGeneral = !(perk.paths ?? []).includes(offer.path);
        const general = isGeneral ? `${t.general} · ` : '';
        button(perk.name, general + format(t.rank, { rank: rankOf(p, id) + 1, max: perk.maxRank }), perk.description, () => {
          card.classList.add('hidden');
          EventBus.emit('perk:choose', id);
        }, isGeneral ? 'general' : offer.path);
      }
    }
    card.classList.remove('hidden');
    if (fresh && cardLook.armMs) {
      card.classList.add('arming');
      setTimeout(() => card.classList.remove('arming'), cardLook.armMs);
    }
  }

  EventBus.on('state:changed', (s) => { state = s; renderBar(); });
  EventBus.on('xp:gain', ({ amount }) => { floatXp(amount); renderBar(); });
  EventBus.on('turn:begin', () => { playing = true; });
  EventBus.on('turn:end', () => {
    playing = false;
    if (waiting) { const o = waiting; waiting = null; show(o); }
  });
  EventBus.on('levelup:offer', show);
  EventBus.on('run:starting', () => {
    card.classList.add('hidden'); waiting = null; playing = false; floats.replaceChildren();
    celebrated.clear(); clearTimeout(holding); holding = null;
  });
}
