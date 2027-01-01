// Levelling UI: the XP bar under the top bar, "+XP" numbers that drop from the bar
// (so your eye goes up to it, Eric), and the level-up card: three perks from your class, a reroll, and
// the list of every General perk you haven't taken (Eric 2026-12-31: always on offer, one rank each).

import { EventBus } from '../core/event-bus.js?v=0.20.31';
import { format } from '../util/format.js?v=0.20.31';
import { getSettings } from '../core/settings.js?v=0.20.31';
import { xpToReach, rankOf } from '../game/progression.js?v=0.20.31';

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
  let generalView = false; // the card is showing the General list (reset for each new card)
  let shown = null; // the offer on the card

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
    // Arm the card when it comes up, and again after a reroll (a double click on the button shouldn't
    // pick the perk that appears under it).
    const stage = `${offer.level}:${p.rerolls ?? 0}`;
    const fresh = card.classList.contains('hidden') || card.dataset.stage !== stage;
    if (card.dataset.stage !== stage) generalView = !offer.perks.length; // no class perks left: straight to the list
    card.dataset.stage = stage;
    shown = offer;
    // Three perks from your class (Eric 2026-12-31), each card in its class's colour (main.css .path-*):
    // grey General, yellow Warrior, red Rogue, blue Mage, green Ranger.
    const path = t.paths[offer.path];
    const armed = () => !card.classList.contains('arming'); // just came up: that click was meant for the map
    const perkButton = (id, general) => {
      const perk = prog.perks.list[id];
      const b = el('button', `perk path-${general ? 'general' : offer.path}${general ? ' perk-compact' : ''}`);
      b.append(el('span', 'perk-name', perk.name),
        el('span', 'perk-rank', general ? t.general : format(t.rank, { rank: rankOf(p, id) + 1, max: perk.maxRank })),
        el('span', 'perk-desc', perk.description));
      b.addEventListener('click', () => { if (!armed()) return; card.classList.add('hidden'); EventBus.emit('perk:choose', id); });
      return b;
    };
    const generals = offer.generals ?? [];
    if (generalView && generals.length) {
      const list = el('div', 'levelup-generals');
      for (const id of generals) list.append(perkButton(id, true));
      const back = el('button', 'mode-choice levelup-reroll', format(t.generalBack, { path: path?.name ?? '' }));
      back.addEventListener('click', () => { generalView = false; reveal(shown); });
      card.replaceChildren(el('h2', null, format(t.title, { level: offer.level })), el('p', 'levelup-sub', t.generalSubtitle), list);
      if (offer.perks.length) card.append(back);
      card.classList.remove('hidden');
      return;
    }
    card.replaceChildren(
      el('h2', null, format(t.title, { level: offer.level })),
      el('p', 'levelup-sub', format(t.subtitle, { hp: prog.levels.hpPerLevel, path: path?.name ?? '' })),
    );
    for (const id of offer.perks) card.append(perkButton(id, false));
    // Every General perk not yet taken, on a list of its own (it won't fit beside the cards on a phone).
    if (generals.length) {
      const g = el('button', 'mode-choice levelup-reroll levelup-general', format(t.generalButton, { count: generals.length }));
      g.addEventListener('click', () => { if (!armed()) return; generalView = true; reveal(shown); });
      card.append(g);
    }
    // Gold for three new ones (takes no turn); greyed out when you can't pay.
    const reroll = el('button', 'mode-choice levelup-reroll', format(t.reroll, { cost: offer.rerollCost }));
    reroll.title = format(t.rerollTitle, { path: path?.name ?? '' });
    reroll.disabled = (p.gold ?? 0) < offer.rerollCost;
    reroll.addEventListener('click', () => { if (armed()) EventBus.emit('perk:reroll'); });
    card.append(reroll);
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
    card.classList.add('hidden'); waiting = null; playing = false; floats.replaceChildren(); generalView = false;
    celebrated.clear(); clearTimeout(holding); holding = null;
  });
}
