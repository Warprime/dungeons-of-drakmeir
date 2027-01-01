// Character screen (it was 'Pack'): two tabs. Character: equipped slots + backpack, with Equip / Off hand /
// Unequip / Drop actions. Abilities: the perks you've picked, with their ranks (Eric 2026-12-17).
// Opening it is free; each action is a normal turn-taking command.

import { EventBus } from '../core/event-bus.js?v=0.20.35';
import { format } from '../util/format.js?v=0.20.35';
import { SLOTS, slotsFor } from '../game/equipment.js?v=0.20.35';
import { itemName, isUnknown, needsIdentify, isMagical, looksBad, canUpgrade, maxCharges } from '../game/items.js?v=0.20.35';
import { rankOf } from '../game/progression.js?v=0.20.35';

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
  let upgrading = null; // uid of the scroll being read, while choosing a target
  let tab = 'character'; // 'character' | 'abilities'

  function details(item) {
    const entry = catalog.get(item.id);
    const def = entry.def;
    const s = t.stats;
    const bits = [];
    const jewel = entry.kind === 'ring' || entry.kind === 'amulet';
    if (isUnknown(state, catalog, item)) return entry.kind === 'wand' ? t.unknownWand : jewel ? t.unknownJewelry : t.unknownEffect;
    if (item.hidden) return t.unknownEnchant;
    if (entry.kind === 'ranged') {
      bits.push(format(s.damage, { lo: def.damage[0] + item.upgrade, hi: def.damage[1] + item.upgrade }));
      bits.push(format(s.hands, { hands: entry.hands }), format(s.range, { range: def.range }));
      bits.push(format(s.ammo, { ammo: def.ammo === 'unlimited' ? s.unlimited : text.ammoNames[def.ammo] }));
      if (def.reloadTurns) bits.push(s.reload);
      if (def.piercing) bits.push(s.piercing);
    }
    if (entry.kind === 'wand') {
      if (def.endless) bits.push(t.endlessNote); // Magic Missile
      else bits.push(format(t.charges, { charges: item.charges, max: maxCharges(catalog.get(item.id), item) })); // + Attunement, upgrades
      const up = def.endless ? item.upgrade ?? 0 : 0; // Magic Missile: an upgrade adds damage
      bits.push(Array.isArray(def.damage) ? format(s.damage, { lo: def.damage[0] + up, hi: def.damage[1] + up }) : format(t.effects.damage, { value: def.damage }));
      if (def.burst) bits.push(format(t.burstNote, { radius: def.burst, size: def.burst * 2 + 1, half: Math.ceil(def.damage / 2) }));
      if (def.chain) bits.push(format(t.chainNote, { jumps: def.chain, half: Math.ceil(def.damage / 2) }));
      if (def.holdTurns) bits.push(format(def.burst ? t.holdAllNote : t.holdNote, { turns: def.holdTurns }));
      if (def.range) bits.push(format(s.range, { range: def.range }));
      bits.push(format(s.hands, { hands: entry.hands }));
      if (def.melee) bits.push(format(t.staffMelee, { lo: def.melee.damage[0], hi: def.melee.damage[1] })); // a staff hits up close
      const steps = state.player.rechargeSteps; // Mana Charge
      if (!def.endless) bits.push(steps ? format(t.rechargeNote, { steps }) : t.noRechargeNote);
    }
    if (entry.kind === 'weapon') {
      bits.push(format(s.damage, { lo: def.damage[0] + item.upgrade, hi: def.damage[1] + item.upgrade }));
      bits.push(format(s.hands, { hands: entry.hands }));
      const trait = data.weapons.families[entry.family]?.trait;
      if (trait) bits.push(t.traits[trait]);
      if (eqConfig.offHandAllowed.includes(item.id)) bits.push(s.offhandTrait);
      if (def.attackNoise) bits.push(format(s.attackNoise, { noise: def.attackNoise }));
    }
    if (def.armor !== undefined && (entry.kind === 'armor' || entry.kind === 'shield')) {
      bits.push(format(s.armor, { armor: def.armor + item.upgrade }));
      if (def.noise) bits.push(format(s.noise, { noise: def.noise }));
    }
    if (entry.kind === 'light') bits.push(format(s.glow, { glow: def.glow }));
    if (jewel) {
      bits.push(def.description);
      if (item.curse && item.curseHidden) bits.push(t.unknownCurse);
      else if (item.curse) bits.push(format(t.curseDetail, { curse: state.curseNames.get(item.curse), description: state.curseText.get(item.curse) }));
    }
    if (entry.kind === 'key' || entry.kind === 'book' || entry.kind === 'focus') bits.push(def.description); // a book: what it teaches while carried (books.js)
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
    g.style.color = state.appearances?.get(item.id)?.color ?? look.color;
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
      main.append(glyphFor(item), el('span', `name${looksBad(item) ? ' cursed' : isMagical(catalog, item) ? ' magic' : ''}`, itemName(catalog, item, state)));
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

    // Tabs and Close sit together in the middle, not at the far edges of a wide screen (Eric).
    const header = el('div', 'pack-header');
    for (const id of ['character', 'abilities']) {
      const b = button(t.tabs[id], () => { tab = id; selected = null; upgrading = null; render(); });
      if (tab === id) b.classList.add('selected');
      header.append(b);
    }
    header.append(button(t.close, () => close()));
    const list = el('div', 'pack-list');
    if (tab === 'abilities') {
      abilities(list);
      panel.replaceChildren(header, list);
      return;
    }

    const upgradable = (item) => canUpgrade(catalog, item);
    if (upgrading) {
      // The scroll decides what it can target: Identify → unknown potions; Upgrade → gear, wands and staffs.
      const scroll = player.pack.find((i) => i.uid === upgrading);
      const identify = !!catalog.get(scroll?.id)?.def.read?.identify;
      list.append(el('div', 'pack-section', identify ? t.chooseIdentify : t.chooseUpgrade));
      const all = identify
        ? [...player.pack, ...Object.values(player.equip).filter(Boolean)].filter((i) => needsIdentify(state, catalog, i))
        : [...SLOTS.map((s) => player.equip[s]).filter(Boolean), ...player.pack].filter(upgradable);
      if (!all.length) list.append(el('div', 'pack-row empty', t.noUnknown));
      for (const item of all) {
        const r = el('div', 'pack-row');
        const main = el('div', 'pack-main');
        main.append(glyphFor(item), el('span', 'name', itemName(catalog, item, state)));
        const bar = el('div', 'pack-actions');
        bar.append(button(identify ? t.identifyBtn : t.upgrade, () => { upgrading = null; act({ t: 'read', uid: scroll.uid, target: item.uid }); }));
        r.append(main, bar);
        list.append(r);
      }
      list.append(button(t.cancel, () => { upgrading = null; render(); }));
      panel.replaceChildren(header, list);
      return;
    }

    list.append(el('div', 'pack-section', t.equipped));
    for (const slot of SLOTS) {
      const item = player.equip[slot];
      if (slot === 'leftHand' && twoHanded) {
        const r = el('div', 'pack-row');
        r.append(el('div', 'pack-main', `${t.slots[slot]} ${t.twoHanded}`));
        list.append(r);
        continue;
      }
      const slotActions = [button(t.unequip, () => act({ t: 'unequip', slot }))];
      if (item && catalog.get(item.id).kind === 'wand') slotActions.unshift(button(t.zap, () => { close(true); EventBus.emit('aim:start', { mode: 'zap', uid: item.uid }); })); // a wand in hand zaps too
      if (item) {
        const lit = catalog.get(item.id).def.staysLitWhenDropped;
        slotActions.push(button(lit ? t.putDown : t.drop, () => act({ t: 'drop', slot })));
      }
      list.append(row(item, t.slots[slot], { slot }, slotActions));
    }

    const packHeader = el('div', 'pack-section pack-backpack', `${t.backpack} (${player.pack.length}/${eqConfig.backpackSize + (player.packBonus ?? 0)})`);
    if (player.pack.length > 1) packHeader.append(button(t.sort, () => EventBus.emit('pack:sort')));
    list.append(packHeader);
    if (!player.pack.length) list.append(el('div', 'pack-row empty', t.empty));
    for (const item of player.pack) {
      const slots = slotsFor(catalog, eqConfig, item, player);
      const entry = catalog.get(item.id);
      const actions = [];
      if (entry.def.drink) actions.push(button(t.drink, () => act({ t: 'drink', uid: item.uid })));
      if (entry.def.throw) actions.push(button(t.throw, () => { close(true); EventBus.emit('aim:start', { mode: 'throw', uid: item.uid }); }));
      if (entry.def.read) actions.push(button(t.read, () => { upgrading = item.uid; render(); }));
      if (entry.kind === 'wand') actions.push(button(t.zap, () => { close(true); EventBus.emit('aim:start', { mode: 'zap', uid: item.uid }); }));
      if (slots.length) actions.push(button(t.equip, () => act({ t: 'equip', uid: item.uid, slot: slots[0] })));
      if (slots.includes('leftHand') && slots[0] !== 'leftHand') {
        actions.push(button(t.slots.leftHand, () => act({ t: 'equip', uid: item.uid, slot: 'leftHand' })));
      }
      // A weapon can be thrown (game/throw-weapon.js; Eric 2026-12-24).
      if (entry.kind === 'weapon' || entry.kind === 'ranged') actions.push(button(t.throw, () => { close(true); EventBus.emit('aim:start', { mode: 'throw', uid: item.uid }); }));
      actions.push(button(t.drop, () => act({ t: 'drop', uid: item.uid })));
      list.append(row(item, null, { uid: item.uid }, actions));
    }
    // The key ring: keys take no pack slot; a key is used up by the chest it opens.
    if (player.keys?.length) {
      list.append(el('div', 'pack-section pack-keys', t.keys));
      for (const item of player.keys) list.append(row(item, null, { uid: item.uid }, []));
    }
    panel.replaceChildren(header, list);
    list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }

  // The perks you've picked, in the order you took them, with rank and what they do; then what carried
  // books add (books.js), marked as from a book.
  function abilities(list) {
    const prog = data.progression;
    const ranks = state.player.perkRanks ?? state.player.perks ?? {};
    const taken = Object.keys(ranks).filter((id) => ranks[id] > 0 && prog.perks.list[id]);
    list.append(el('div', 'pack-section', format(t.abilitiesLevel, { level: state.player.level ?? 1 })));
    if (!taken.length) list.append(el('div', 'pack-row empty', t.noAbilities));
    for (const id of taken) {
      const perk = prog.perks.list[id];
      const r = el('div', 'pack-row ability');
      const main = el('div', 'pack-main');
      const fromBook = ranks[id] > rankOf(state.player, id) ? t.fromBook : '';
      main.append(el('span', 'name magic', perk.name), el('span', 'ability-rank', format(text.levelUp.rank, { rank: ranks[id], max: perk.maxRank }) + fromBook));
      r.append(main, el('div', 'pack-detail', perk.description));
      list.append(r);
    }
  }

  function open() { panel.classList.remove('hidden'); selected = null; upgrading = null; tab = 'character'; render(); EventBus.emit('overlay:opened'); EventBus.emit('pack:shown', true); }
  // handOff: the pack closes because aiming takes over, so the Back-button entry stays.
  function close(handOff = false) {
    if (panel.classList.contains('hidden')) return;
    panel.classList.add('hidden');
    EventBus.emit('pack:shown', false);
    if (handOff !== true) EventBus.emit('overlay:closed');
  }

  EventBus.on('pack:toggle', () => (panel.classList.contains('hidden') ? open() : close()));
  // Read from the quick menu: scrolls that need a target open the Pack at the chooser.
  EventBus.on('pack:read', ({ uid }) => { open(); upgrading = uid; render(); });
  EventBus.on('state:changed', (s) => { state = s; render(); });
  EventBus.on('run:restart', close);
  EventBus.on('ui:back', close);
  EventBus.on('player:died', close);
}
