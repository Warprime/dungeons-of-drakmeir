// Quick menus that pop up above the action bar, so common things don't need the full Pack:
//   Fire:  with a ranged weapon in hand, Throw rock or Fire (aim at any square, lit or not).
//   Pack:  the light you hold (Burn, Put away), then every backpack item with its uses (weapons
//          Equip / Throw, potions Drink / Throw, scrolls Read, wands Zap, lights Hold), plus "Open
//          pack" for everything else (dropping is done there: Eric 2026-12-25, the menu was too crowded).
// Tapping the same button again, any choice, or Back closes it.
// Listens: 'quick:pack', 'quick:shoot', 'state:changed', 'ui:back', 'run:starting', 'player:died'.
// Emits: 'command', 'torch:start', 'aim:start', 'pack:toggle', 'pack:read', 'overlay:opened/closed'.

import { EventBus } from '../core/event-bus.js?v=0.20.36';
import { format } from '../util/format.js?v=0.20.36';
import { itemName, isMagical, looksBad } from '../game/items.js?v=0.20.36';
import { slotsFor } from '../game/equipment.js?v=0.20.36';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createQuickMenu(parent, data, catalog) {
  const t = data.text.quick;
  const eqConfig = { offHandAllowed: data.weapons.offHandAllowed, backpackSize: data.config.inventory.backpackSize };
  const panel = el('div', 'quick-menu hidden');
  parent.append(panel);
  let state = null;
  let showing = null; // 'pack' | 'shoot' | null

  const name = (item) => itemName(catalog, item, state);
  const send = (cmd) => { close(); EventBus.emit('command', cmd); };
  const then = (fn) => () => { close(true); fn(); };

  function choice(label, onClick, extraClass = '') {
    const b = el('button', `quick-row ${extraClass}`.trim(), label);
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  }

  // One row per backpack item. A single use is the whole row; more get a button each. Weapons can be
  // thrown (Eric 2026-12-24: throw daggers and spears; the Torch button went, so the light you hold is
  // the first row: Burn / Put away, and lights in the pack: Hold). No Drop here (Eric 2026-12-25: too
  // crowded); the Pack screen has it.
  function packRows() {
    const rows = [];
    const held = Object.entries(state.player.equip).find(([, it]) => it && catalog.get(it.id).kind === 'light');
    if (held) {
      const [slot, item] = held;
      const uses = [];
      if (catalog.get(item.id).def.element === 'fire') uses.push([t.burn, then(() => EventBus.emit('torch:start'))]);
      if (catalog.get(item.id).def.element === 'fire' && catalog.get(item.id).def.staysLitWhenDropped) uses.push([t.throwTorch, then(() => EventBus.emit('aim:start', { mode: 'torch-throw' }))]); // Eric 2026-12-31: light oil from afar
      uses.push([t.putAway, () => send({ t: 'unequip', slot })]);
      const row = el('div', 'quick-row split');
      row.append(el('span', 'quick-label', format(t.burnHeld, { item: name(item) })));
      for (const [useLabel, fn] of uses) row.append(choice(useLabel, fn, 'quick-use'));
      rows.push(row);
    }
    // Wands and staffs in your hands (they recharge there): Zap / Put away.
    for (const slot of ['rightHand', 'leftHand']) {
      const item = state.player.equip[slot];
      if (!item || catalog.get(item.id).kind !== 'wand') continue;
      const row = el('div', 'quick-row split');
      row.append(el('span', 'quick-label magic', name(item)));
      row.append(choice(t.zap, then(() => EventBus.emit('aim:start', { mode: 'zap', uid: item.uid })), 'quick-use'));
      row.append(choice(t.putAway, () => send({ t: 'unequip', slot }), 'quick-use'));
      rows.push(row);
    }
    for (const item of state.player.pack) {
      const entry = catalog.get(item.id);
      const label = name(item);
      const uses = [];
      if (entry.def.drink) uses.push([t.drink, () => send({ t: 'drink', uid: item.uid })]);
      if (entry.def.throw) uses.push([t.throw, then(() => EventBus.emit('aim:start', { mode: 'throw', uid: item.uid }))]);
      if (entry.def.read) uses.push([t.read, then(() => EventBus.emit('pack:read', { uid: item.uid }))]);
      if (entry.kind === 'wand') uses.push([t.zap, then(() => EventBus.emit('aim:start', { mode: 'zap', uid: item.uid }))]);
      const slots = slotsFor(catalog, eqConfig, item, state.player);
      if (!uses.length && slots.length) uses.push([entry.kind === 'light' ? t.hold : t.equip, () => send({ t: 'equip', uid: item.uid, slot: slots[0] })]);
      if (entry.kind === 'wand' && slots.length) uses.push([t.hold, () => send({ t: 'equip', uid: item.uid, slot: slots[0] })]); // in hand it recharges
      if (entry.kind === 'weapon' || entry.kind === 'ranged') uses.push([t.throw, then(() => EventBus.emit('aim:start', { mode: 'throw', uid: item.uid }))]);
      const magic = looksBad(item) ? 'cursed' : isMagical(catalog, item) ? 'magic' : ''; // red: cursed or feels wrong; blue: worth identifying
      if (uses.length === 1) { rows.push(choice(`${label} · ${uses[0][0]}`, uses[0][1], magic)); continue; }
      const row = el('div', 'quick-row split');
      row.append(el('span', `quick-label ${magic}`.trim(), label));
      for (const [useLabel, fn] of uses) row.append(choice(useLabel, fn, 'quick-use'));
      if (!uses.length) row.classList.add('inert');
      rows.push(row);
    }
    if (!rows.length) rows.push(el('div', 'quick-row inert', t.emptyPack));
    rows.push(choice(t.openPack, then(() => EventBus.emit('pack:toggle')), 'quick-more'));
    return rows;
  }

  // Ranged button (Eric 2026-12-26): throw a rock (lure monsters, trip traps and mimics), fire the bow,
  // sling or crossbow in hand, or zap a wand or staff (those in hand first, then the pack's).
  function shootRows() {
    const aim = (mode, uid) => then(() => EventBus.emit('aim:start', { mode, uid }));
    const rows = [choice(data.text.actions.rock, aim('rock'))];
    if (state.player.stats.ranged) rows.push(choice(data.text.actions.fire, aim('shoot')));
    const eq = state.player.equip;
    for (const item of [eq.rightHand, eq.leftHand, ...state.player.pack]) {
      if (!item || catalog.get(item.id).kind !== 'wand') continue;
      const magic = looksBad(item) ? 'cursed' : 'magic';
      rows.push(choice(`${t.zap} · ${name(item)}`, aim('zap', item.uid), magic));
    }
    return rows;
  }

  function render() {
    if (!showing || !state) return;
    const rows = showing === 'shoot' ? shootRows() : packRows();
    panel.replaceChildren(...rows);
    panel.dataset.menu = showing;
  }

  // Sits right above the button that opened it, as an extension of it: the button's width,
  // but never narrower than visuals.quickMenu.minWidth (phone buttons are small).
  function place(anchor) {
    if (!anchor) return;
    const wrap = parent.getBoundingClientRect();
    const b = anchor.getBoundingClientRect();
    const width = Math.min(wrap.width - 8, Math.max(b.width, data.visuals.quickMenu.minWidth));
    const left = Math.max(4, Math.min(wrap.width - width - 4, b.left - wrap.left + (b.width - width) / 2));
    panel.style.width = `${width}px`;
    panel.style.left = `${left}px`;
  }

  function open(which, anchor) {
    if (showing === which) { close(); return; }
    if (!state || state.dead) return;
    const wasOpen = !!showing;
    showing = which;
    render();
    panel.classList.remove('hidden');
    place(anchor);
    if (!wasOpen) EventBus.emit('overlay:opened');
  }
  // handOff: something else (aiming, the Pack) takes over, so the Back-button entry stays.
  function close(handOff = false) {
    if (!showing) return;
    showing = null;
    panel.classList.add('hidden');
    if (handOff !== true) EventBus.emit('overlay:closed');
  }

  EventBus.on('quick:pack', (e) => open('pack', e?.anchor));
  EventBus.on('quick:shoot', (e) => open('shoot', e?.anchor));
  EventBus.on('state:changed', (s) => { state = s; render(); });
  EventBus.on('ui:back', () => close());
  EventBus.on('run:starting', () => close());
  EventBus.on('player:died', () => close());

  return { isOpen: () => !!showing, hasLights: (s) => [...Object.values(s.player.equip), ...s.player.pack].some((it) => it && catalog.get(it.id).kind === 'light') };
}
