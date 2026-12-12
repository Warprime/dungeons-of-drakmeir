// Pack screen: equipped slots + backpack, with Equip / Off hand / Unequip / Drop actions.
// Opening it is free; each action is a normal turn-taking command.

import { EventBus } from '../core/event-bus.js';
import { format } from '../util/format.js';
import { SLOTS, slotsFor } from '../game/equipment.js';
import { itemName } from '../game/items.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createInventoryScreen(container, data, catalog) {
  const { text, visuals } = data;
  const t = text.inventory;
  const eqConfig = { offHandAllowed: data.weapons.offHandAllowed, backpackSize: data.config.inventory.backpackSize };
  const panel = el('div', 'pack hidden');
  container.append(panel);
  let state = null;
  let selected = null; // { uid } or { slot }

  function details(item) {
    const entry = catalog.get(item.id);
    const def = entry.def;
    const s = t.stats;
    const bits = [];
    if (entry.kind === 'weapon') {
      bits.push(format(s.damage, { lo: def.damage[0] + item.upgrade, hi: def.damage[1] + item.upgrade }));
      bits.push(format(s.hands, { hands: entry.hands }));
      const trait = data.weapons.families[entry.family]?.trait;
      if (trait) bits.push(t.traits[trait]);
      if (eqConfig.offHandAllowed.includes(item.id)) bits.push(s.offhandTrait);
    }
    if (def.armor !== undefined && (entry.kind === 'armor' || entry.kind === 'shield')) {
      bits.push(format(s.armor, { armor: def.armor + item.upgrade }));
      if (def.noise) bits.push(format(s.noise, { noise: def.noise }));
    }
    if (entry.kind === 'light') bits.push(format(s.glow, { glow: def.glow }));
    if (entry.kind === 'consumable') {
      for (const use of ['drink', 'throw', 'read']) {
        if (def[use]) bits.push(format(t.effects[use], { effect: describeEffect(def[use]) }));
      }
    }
    return bits.join(' · ');
  }

  // "heals 15 HP, 15 damage to undead" from an effect block like { heal: 15, undeadDamage: 15 }.
  function describeEffect(block) {
    const e = t.effects;
    return Object.entries(block)
      .filter(([k]) => e[k])
      .map(([k, value]) => format(e[k], { value }))
      .join(', ');
  }

  function glyphFor(item) {
    const entry = catalog.get(item.id);
    const look = visuals.items[entry.look ?? entry.kind] ?? visuals.items.weapon;
    const g = el('span', 'glyph', look.glyph);
    g.style.color = look.color;
    return g;
  }

  function button(label, onClick, disabled = false) {
    const b = el('button', null, label);
    b.disabled = disabled;
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  }

  function act(cmd) {
    selected = null;
    EventBus.emit('command', cmd);
  }

  function row(item, label, sel, actions) {
    const r = el('div', 'pack-row');
    const isSel = selected && ((sel.uid && selected.uid === sel.uid) || (sel.slot && selected.slot === sel.slot));
    if (isSel) r.classList.add('selected');
    const main = el('div', 'pack-main');
    if (label) main.append(el('span', 'slot', label));
    if (item) {
      main.append(glyphFor(item), el('span', 'name', itemName(catalog, item)));
    } else {
      main.append(el('span', 'empty', t.empty));
    }
    r.append(main);
    if (item && isSel) {
      r.append(el('div', 'pack-detail', details(item)));
      const bar = el('div', 'pack-actions');
      actions.forEach((a) => bar.append(a));
      r.append(bar);
    }
    if (item) r.addEventListener('click', () => { selected = isSel ? null : sel; render(); });
    return r;
  }

  function render() {
    if (!state || panel.classList.contains('hidden')) return;
    const { player } = state;
    const twoHanded = player.equip.rightHand && catalog.get(player.equip.rightHand.id).hands === 2;

    const header = el('div', 'pack-header');
    header.append(el('h3', null, t.title), button(t.close, close));
    const list = el('div', 'pack-list');

    list.append(el('div', 'pack-section', t.equipped));
    for (const slot of SLOTS) {
      const item = player.equip[slot];
      if (slot === 'leftHand' && twoHanded) {
        const r = el('div', 'pack-row');
        r.append(el('div', 'pack-main', `${t.slots[slot]} ${t.twoHanded}`));
        list.append(r);
        continue;
      }
      list.append(row(item, t.slots[slot], { slot }, [button(t.unequip, () => act({ t: 'unequip', slot }))]));
    }

    list.append(el('div', 'pack-section', `${t.backpack} (${player.pack.length}/${eqConfig.backpackSize})`));
    if (!player.pack.length) list.append(el('div', 'pack-row empty', t.empty));
    for (const item of player.pack) {
      const slots = slotsFor(catalog, eqConfig, item);
      const actions = [];
      if (slots.length) actions.push(button(t.equip, () => act({ t: 'equip', uid: item.uid, slot: slots[0] })));
      if (slots.includes('leftHand') && slots[0] !== 'leftHand') {
        actions.push(button(t.slots.leftHand, () => act({ t: 'equip', uid: item.uid, slot: 'leftHand' })));
      }
      actions.push(button(t.drop, () => act({ t: 'drop', uid: item.uid })));
      list.append(row(item, null, { uid: item.uid }, actions));
    }
    panel.replaceChildren(header, list);
    list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }

  function open() { panel.classList.remove('hidden'); selected = null; render(); EventBus.emit('overlay:opened'); }
  function close() {
    if (panel.classList.contains('hidden')) return;
    panel.classList.add('hidden');
    EventBus.emit('overlay:closed');
  }

  EventBus.on('pack:toggle', () => (panel.classList.contains('hidden') ? open() : close()));
  EventBus.on('state:changed', (s) => { state = s; render(); });
  EventBus.on('run:restart', close);
  EventBus.on('ui:back', close);
  EventBus.on('player:died', close);
}
