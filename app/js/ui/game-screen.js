// Game screen layout: status row, map canvas, message log, action bar, death overlay.

import { EventBus } from '../core/event-bus.js?v=0.20.37';
import { format } from '../util/format.js?v=0.20.37';
import { copyText } from '../util/copy.js?v=0.20.37';
import { getCell, key } from '../game/grid.js?v=0.20.37';
import { itemName } from '../game/items.js?v=0.20.37';
import { monsterAt } from '../game/creatures.js?v=0.20.37';
import { gasLevel } from '../game/gas.js?v=0.20.37';
import { fullName } from '../game/promotion.js?v=0.20.37';
import { offGuard, sneakPreview } from '../game/stealth.js?v=0.20.37';
import { chestType } from '../game/treasure.js?v=0.20.37';
import { createLowHealth } from './low-health.js?v=0.20.37';

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

// Builds the inspect text for a tile: terrain, states, light, and any visible monster.
function inspectLines(state, data, x, y) {
  const { text } = data;
  const k = key(x, y);
  // Scrying Orb: a creature sensed here (game.js state.sensed), seen or not, remembered or not.
  const felt = state.sensed?.length ? monsterAt(state, x, y) : null;
  const sensedLine = felt && state.sensed.includes(felt.id) ? format(text.inspect.sensed, { monster: fullName(felt, felt.def ?? data.monsters.find((d) => d.id === felt.type)) }) : null;
  if (!state.memory.has(k)) return [sensedLine ?? text.inspect.unknown];
  const cell = getCell(state.grid, x, y);
  const chestHere = cell === 'chest' ? state.chests?.find((c) => c.x === x && c.y === y) : null;
  const secret = state.secretDoors?.some((d) => d.found && !d.opened && d.x === x && d.y === y); // found, not yet opened: still a wall
  const lines = [secret ? text.inspect.secretDoor : (chestHere?.type && chestType(data, chestHere.type)?.name) || state.terrain[cell].name];
  const tileState = state.env.get(k);
  if (tileState) {
    const names = Object.keys(text.inspect.states).filter((s) => tileState[s]).map((s) => text.inspect.states[s]);
    if (tileState.gas) names.push(text.inspect.gasLevels[gasLevel(data, tileState.gas)]);
    if (names.length) lines[0] += ` (${names.join(', ')})`;
  }
  // Acid pools and poison slime trails (Eric 2026-12-23: acid on the floor should show).
  const spill = [state.acid?.has(k) && text.inspect.acid, state.trails?.has(k) && text.inspect.slimeTrail].filter(Boolean);
  if (spill.length) lines[0] += ` (${spill.join(', ')})`;
  for (const g of state.items.filter((i) => i.x === x && i.y === y)) {
    lines.splice(1, 0, g.gold
      ? format(text.inspect.gold, { amount: g.gold })
      : g.ammo ? `${g.count} ${text.ammoNames[g.ammo] ?? g.ammo}`
        : format(text.inspect.item, { item: itemName(data.catalog, g.item, state) }));
  }
  const body = state.corpses?.find((c) => c.x === x && c.y === y);
  if (body && state.memory?.has(`${x},${y}`)) {
    lines.splice(1, 0, format(text.inspect.corpse, { monster: data.monsters.find((m) => m.id === body.type)?.name ?? body.type }));
  }
  const trap = state.traps?.find((t) => t.known && t.x === x && t.y === y);
  const isChest = getCell(state.grid, x, y) === 'chest' && state.chests?.some((c) => c.x === x && c.y === y);
  if (trap) {
    const def = data.traps.types.find((t) => t.id === trap.id);
    const turns = data.traps.disarm.turns - trap.disarm;
    if (def.origin === 'chest') lines.splice(1, 0, format(text.inspect.chestTrapped, { trap: def.name, turns }));
    else {
      lines.splice(1, 0, format(text.inspect.trap, { trap: def.name, description: def.description }));
      if (def.disarmable) lines.splice(2, 0, format(text.inspect.trapDisarm, { turns }));
    }
  } else if (isChest) {
    const lock = chestHere?.unlocked ? null : chestType(data, chestHere?.type)?.lock;
    const keyName = lock && (data.treasure.keys.find((k) => k.id === lock.key)?.name ?? lock.key);
    lines.splice(1, 0, lock ? format(lock.hp ? text.inspect.lockedChest : text.inspect.lockedOnlyKey, { key: keyName }) : text.inspect.chest);
  }
  // You: how much noise you make, as a word, no number (Eric 2026-12-23; text inspect.noiseWords, at least that much noise).
  if (state.player.x === x && state.player.y === y) {
    const noise = state.player.stats?.noise ?? 0;
    const word = text.inspect.noiseWords.filter((w) => noise >= w.atLeast).pop()?.word;
    lines.unshift(word ? format(text.inspect.youNoise, { noise: word }) : text.inspect.you);
  }
  const disguised = monsterAt(state, x, y);
  // A Mimic seen in disguise reads like a chest, even once its square is dark.
  // The Gargoyle Guardian reads like the statues round it (its lair's statue terrain).
  const statueName = (m) => m.disguisedAs === 'statue' && (data.terrain[m.statueLook]?.name ?? data.terrain.statue.name);
  const looksLike = (m) => statueName(m) || (m.chestLook && chestType(data, m.chestLook)?.name) || text.inspect.mimicChest;
  const disguiseLines = (m) => (statueName(m) ? [statueName(m)] : [looksLike(m), text.inspect.chest]);
  if (disguised?.disguised && !state.visible.has(k) && disguised.disguiseSeen) lines.splice(1, 0, ...disguiseLines(disguised));
  if (state.visible.has(k)) {
    const monster = monsterAt(state, x, y);
    if (monster?.disguised && monster.seenThrough) { // Detection saw through it: it's a Mimic, still waiting
      const def = monster.def ?? data.monsters.find((d) => d.id === monster.type);
      lines.splice(1, 0, format(text.inspect.mimicSeenThrough, { monster: fullName(monster, def), item: looksLike(monster) }));
      const sneak = sneakPreview(state, data.weapons, monster);
      if (sneak) lines.splice(2, 0, format(text.inspect.sneakChance, { damage: sneak }));
    } else if (monster?.disguised) {
      lines.splice(1, 0, ...disguiseLines(monster));
    } else if (monster && !monster.hidden) {
      const def = monster.def ?? data.monsters.find((d) => d.id === monster.type);
      lines.unshift(`${fullName(monster, def)} — ${format(text.inspect.hp, { hp: monster.hp, max: monster.maxHp })}`);
      if (monster.home) lines.splice(1, 0, format(text.inspect.home, { home: monster.home.name }));
      if (monster.keyItem) lines.splice(1, 0, format(text.inspect.carriesKey, { key: data.treasure.keys.find((k) => k.id === monster.keyItem)?.name ?? monster.keyItem }));
      const guard = offGuard(state, monster, data.weapons.sneakAttack);
      if (guard) lines.splice(1, 0, text.inspect.offGuard[guard]);
      const sneak = sneakPreview(state, data.weapons, monster);
      if (sneak) lines.splice(guard ? 2 : 1, 0, format(text.inspect.sneakChance, { damage: sneak }));
      if (monster.promo?.traits.length) {
        const traits = monster.promo.traits.map((id) => { const [t, v] = id.split(':'); const def = data.promotions.traits[t]; return def.variants?.find((x) => x.id === v)?.adjective ?? def.name; }).join(', ');
        lines.splice(1, 0, format(text.inspect.promoted, { tier: monster.promo.label, traits }));
      }
    }
    const light = state.light.get(k);
    if (light?.names?.size) lines.push(format(text.inspect.lit, { sources: [...light.names].join(', ') }));
  }
  if (sensedLine) lines.unshift(sensedLine);
  return lines;
}

export function buildGameScreen(root, data) {
  const { text } = data;
  const screen = el('div', 'game-screen');
  const hud = el('div', 'hud');
  const hudText = el('span', 'hud-text');
  const menuBtn = el('button', 'menu-button', text.menu.button);
  menuBtn.addEventListener('click', () => EventBus.emit('menu:toggle'));
  // The floor map (ui/map-screen.js; Eric 2026-12-18: in the top bar). M on PC; the menu is Tab or Escape.
  const mapBtn = el('button', 'menu-button map-button', text.map.button);
  mapBtn.dataset.key = 'M';
  menuBtn.dataset.key = 'Tab';
  mapBtn.addEventListener('click', () => EventBus.emit('map:toggle'));
  hud.append(hudText, mapBtn, menuBtn);
  const mapWrap = el('div', 'map-wrap');
  const canvas = el('canvas', 'map');
  const death = el('div', 'death hidden');
  const logBox = el('div', 'log');
  const actions = el('div', 'actions');
  const waitBtn = el('button', null, text.actions.wait);
  const descendBtn = el('button', null, text.actions.descend);
  const packBtn = el('button', null, text.actions.pack);
  const tooltip = el('div', 'inspect hidden');
  let camera = null;
  EventBus.on('camera:changed', (c) => { camera = c; });

  // Standing on the stairs: a Descend button over the play area, just above the action bar (Eric
  // 2026-12-18: it used to replace Throw rock, easy to miss). The > and Enter keys still work.
  const stairsBtn = el('button', 'stairs-float hidden', text.actions.descend);
  stairsBtn.dataset.key = '>';
  stairsBtn.addEventListener('click', () => EventBus.emit('command', { t: 'descend' }));
  // Next to an open door (the Keep): Close door, over the play area above where Descend sits. Key O.
  const doorBtn = el('button', 'stairs-float door-float hidden', text.actions.closeDoor);
  doorBtn.dataset.key = 'O';
  let doorAt = null;
  doorBtn.addEventListener('click', () => { if (doorAt) EventBus.emit('command', { t: 'close', x: doorAt[0], y: doorAt[1] }); });
  EventBus.on('hotkey', (k) => { if (k === 'closeDoor' && doorAt) EventBus.emit('command', { t: 'close', x: doorAt[0], y: doorAt[1] }); });
  mapWrap.append(canvas);
  const lowHealth = createLowHealth(mapWrap, data.visuals.hud?.lowHealth); // red closing in as health falls
  mapWrap.append(tooltip, stairsBtn, doorBtn, death);
  // No Torch button (Eric 2026-12-24): the light you hold is the Pack menu's first row (Burn / Put away).
  actions.append(waitBtn, packBtn, descendBtn);
  // Hotkeys (shown on PC only, via CSS): I presses Pack; T sets something alight with the flame you
  // hold (or cancels aiming); S, R and F are handled in input.js.
  EventBus.on('hotkey', (k) => { if (k === 'torch' && (targetingActive || holdsFlame())) EventBus.emit('torch:start'); if (k === 'pack') packBtn.click(); if (k === 'ranged' && canShoot && !targetingActive) descendBtn.click(); });
  const holdsFlame = () => !!latestState && Object.values(latestState.player.equip)
    .some((it) => it && data.catalog.get(it.id)?.kind === 'light' && data.catalog.get(it.id)?.def.element === 'fire');
  const keyLabel = (btn, k) => { btn.dataset.key = k; };
  keyLabel(waitBtn, 'Space'); keyLabel(packBtn, 'I');
  let latestState = null;
  screen.append(hud, mapWrap, logBox, actions);
  root.replaceChildren(screen);

  const messages = [];
  const MAX_LINES = 2;

  waitBtn.addEventListener('click', () => EventBus.emit(aiming ? 'aim:confirm' : 'command', aiming ? undefined : { t: 'wait' }));

  // Aiming a throw, shot or zap (Eric 2026-12-31: players missed the log line and the dotted path):
  // what you're doing and how to finish it, across the top of the map; the first action button turns
  // into Throw / Fire / Zap once a target is picked (the fourth is already Cancel).
  const aimBanner = el('div', 'aim-banner hidden');
  mapWrap.append(aimBanner);
  let mouse = typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
  window.addEventListener('pointerdown', (e) => { mouse = e.pointerType === 'mouse'; }, { capture: true, passive: true }); // the last thing used: finger or mouse
  let aiming = null;
  function aimItemName(a) {
    const p = latestState?.player;
    if (!p) return '';
    const eq = Object.values(p.equip ?? {}).filter(Boolean);
    const item = a.mode === 'shoot' ? p.equip.rightHand
      : a.mode === 'torch-throw' ? eq.find((i) => data.catalog.get(i.id)?.def?.element === 'fire' && data.catalog.get(i.id)?.kind === 'light')
      : [...p.pack, ...eq].find((i) => i.uid === a.uid);
    return item ? itemName(data.catalog, item, latestState) : '';
  }
  EventBus.on('aim:changed', (a) => {
    aiming = a;
    const ta = text.aim;
    if (!a) { aimBanner.classList.add('hidden'); waitBtn.textContent = text.actions.wait; waitBtn.disabled = false; keyLabel(waitBtn, 'Space'); return; }
    const thrown = a.mode === 'shoot' && latestState?.player?.stats?.ranged?.throws; // throwing knives: Throw, not Fire
    const verb = thrown ? ta.confirm.throw : ta.confirm[a.mode] ?? ta.confirm.throw;
    const hint = !a.target ? (mouse ? ta.pickMouse : ta.pickTouch) : format(mouse ? ta.againMouse : ta.againTouch, { confirm: verb, verb: verb.toLowerCase() });
    aimBanner.replaceChildren(el('div', 'aim-title', format(thrown ? ta.title.throw : ta.title[a.mode] ?? ta.title.throw, { item: aimItemName(a) })), el('div', 'aim-hint', hint));
    aimBanner.classList.remove('hidden');
    waitBtn.textContent = verb;
    waitBtn.disabled = !a.target;
    keyLabel(waitBtn, 'Enter');
  });
  // Fourth button: Descend while you stand on the stairs down; otherwise, with a ranged weapon in
  // hand, Fire (a menu: Throw rock or Fire), else Throw rock. While aiming, it cancels.
  let onStairs = false;
  let canShoot = false;
  descendBtn.addEventListener('click', () => {
    if (targetingActive) EventBus.emit('torch:start');
    else if (canShoot) EventBus.emit('quick:shoot', { anchor: descendBtn });
    else EventBus.emit('aim:start', { mode: 'rock' });
  });
  // With the Pack screen open, the Pack button closes it (like the I key); otherwise it opens the quick menu.
  let packShown = false;
  EventBus.on('pack:shown', (open) => { packShown = open; });
  packBtn.addEventListener('click', () => (packShown ? EventBus.emit('pack:toggle') : EventBus.emit('quick:pack', { anchor: packBtn })));

  let targetingActive = false;
  EventBus.on('targeting:changed', (t) => {
    if (t && !targetingActive && !t.aim) EventBus.emit('log', text.log.torchTargeting); // aiming has its own banner (aim-banner)
    targetingActive = !!t;
    setFourth();
  });
  // The fourth button: Cancel while aiming or choosing a square, else Fire or Throw rock.
  function setFourth() { descendBtn.textContent = targetingActive ? text.actions.cancel : canShoot ? text.actions.ranged : text.actions.rock; }

  // Inspect panel sits along the top edge of the map, above the tile it describes and out of
  // the way of the center. If the tile itself is near the top, the panel drops to the bottom edge.
  // The renderer outlines the inspected tile (under the creatures, so it never covers a sprite).
  EventBus.on('inspect:show', ({ x, y, left: pointerX }) => {
    if (!latestState || !camera) return;
    tooltip.replaceChildren(...inspectLines(latestState, data, x, y).map((text_) => el('div', null, text_)));
    tooltip.classList.remove('hidden');

    const size = camera.tile;
    const cx = camera.originX + (x + 0.5) * size;
    const cy = camera.originY + (y + 0.5) * size;
    const W = mapWrap.clientWidth;
    const H = mapWrap.clientHeight;
    const pw = tooltip.offsetWidth;
    const ph = tooltip.offsetHeight;
    const margin = 8;
    const nearTop = cy - size / 2 < ph + margin * 2;
    // Follows the pointer smoothly; the outline still marks the exact tile.
    const anchor = pointerX ?? cx;
    tooltip.style.left = `${Math.max(margin, Math.min(W - pw - margin, anchor - pw / 2))}px`;
    tooltip.style.top = `${nearTop ? H - ph - margin : margin}px`;
  });
  EventBus.on('inspect:hide', () => {
    tooltip.classList.add('hidden');
  });

  EventBus.on('run:starting', () => { messages.length = 0; logBox.replaceChildren(); });

  EventBus.on('log', (line) => {
    messages.push(line);
    while (messages.length > MAX_LINES) messages.shift();
    logBox.replaceChildren(...messages.map((m, i) => el('div', i === messages.length - 1 ? 'new' : null, m)));
  });

  // The HUD updates when the turn finishes playing (so health drops as the hits land).
  let turnPlaying = false;
  EventBus.on('turn:begin', () => { turnPlaying = true; });
  EventBus.on('run:starting', () => { turnPlaying = false; });
  EventBus.on('turn:end', () => { turnPlaying = false; if (latestState) renderHud(latestState); });
  EventBus.on('state:changed', (state) => {
    latestState = state;
    if (!turnPlaying) renderHud(state);
    const cell = getCell(state.grid, state.player.x, state.player.y);
    onStairs = state.terrain[cell].action === 'descend';
    // Ranged (Eric 2026-12-26): a bow, sling or crossbow in hand, or any wand or staff (held or in the pack).
    canShoot = !!state.player.stats.ranged || [...state.player.pack, state.player.equip.rightHand, state.player.equip.leftHand].some((i) => i && data.catalog?.get(i.id)?.kind === 'wand');
    setFourth();
    descendBtn.dataset.key = canShoot ? 'F' : 'R';
    // The boss dead: Exit Dungeon shows wherever you are (Eric), not only on the way out.
    stairsBtn.textContent = state.bossSlain ? text.actions.exitDungeon : state.terrain[cell].win ? text.actions.leave : text.actions[state.terrain[cell].actionText ?? 'descend'];
    stairsBtn.classList.toggle('hidden', !(onStairs || state.bossSlain) || !!state.dead || !!state.won);
    // An open door beside you, straight sides first (none if you stand in a doorway's way: it's beside you, not under you).
    const { x: px, y: py } = state.player;
    doorAt = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([dx, dy]) => [px + dx, py + dy])
      .find(([x, y]) => state.terrain[getCell(state.grid, x, y)]?.closesTo) ?? null;
    doorBtn.classList.toggle('hidden', !doorAt || !!state.dead || !!state.won);
    if (!state.dead && !state.won) death.classList.add('hidden'); // the end screen stays up once the run is over (won or lost)
  });

  function renderHud(state) {
    const { player, run } = state;
    const h = text.hud;
    const [lo, hi] = player.stats.damage.map((d) => d + player.stats.upgrade);
    const r = player.stats.ranged;
    const ammo = !r ? null : r.ammo === 'unlimited' ? '∞'
      : `${player.quiver[r.ammo] ?? 0}${player.stats.rangedItem?.unloaded ? '*' : ''}`;
    // Each stat in its own span: short words on a phone's top bar, full ones on wider screens
    // (text.json hud.wide; main.css shows one or the other). The floor comes first (Eric).
    const w = h.wide ?? h;
    // Keys on the ring (Eric: a key next to Gold): '🔑 2' on a phone, their names on wider screens.
    const keysStat = (keys) => {
      if (!keys.length) return null;
      const names = new Map();
      for (const k of keys) { const n = data.treasure.keys.find((d) => d.id === k.id)?.name ?? k.id; names.set(n, (names.get(n) ?? 0) + 1); }
      const s = document.createElement('span');
      s.className = 'hud-stat hud-keys';
      const short = document.createElement('span');
      short.className = 'hud-short';
      short.textContent = `${h.keys} ${keys.length}`;
      const long = document.createElement('span');
      long.className = 'hud-long';
      long.textContent = `${w.keys ?? h.keys} ${[...names].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n)).join(', ')}`;
      s.append(short, long);
      return s;
    };
    const stat = (id, value, cls = '') => {
      const s = document.createElement('span');
      s.className = `hud-stat ${cls}`.trim();
      const short = document.createElement('span');
      short.className = 'hud-short';
      short.textContent = id === 'floorOf' ? format(h.floorOf, value) : `${h[id]} ${value}`;
      const long = document.createElement('span');
      long.className = 'hud-long';
      long.textContent = id === 'floorOf' ? format(w.floorOf, value) : `${w[id] ?? h[id]} ${value}`;
      s.append(short, long);
      return s;
    };
    hudText.replaceChildren(...[
      stat('floorOf', { floor: run.floor, total: run.totalFloors }, 'hud-floor'),
      stat('level', player.level ?? 1), stat('health', `${Math.max(0, player.hp)}/${player.maxHp}${player.gear?.ward > 0 && player.ward > 0 ? ` +${player.ward}` : ''}`, 'hud-health'), stat('damage', `${lo}–${hi}`),
      stat('armor', player.stats.armor), stat('glow', player.glow), ammo !== null ? stat('ammo', ammo) : null, stat('gold', player.gold),
      keysStat(player.keys ?? []),
    ].filter(Boolean));
    hud.classList.toggle('low', player.hp <= player.maxHp / 3); // only Health turns red (Eric 2026-12-28: a red bar was misread)
    lowHealth(player.hp, player.maxHp, !!state.won);
  }

  // The result, shown whole (Eric: no scrolling box), with a Copy button (copy.js works in the Rool
  // sandbox; the text is also selectable).
  function shareBlock(share) {
    const box = el('div', 'share');
    const line = el('div', 'share-line', share);
    const copy = el('button', null, text.victory.copy);
    copy.addEventListener('click', () => { if (copyText(share)) copy.textContent = text.victory.copied; });
    box.append(line, copy);
    return box;
  }

  function endScreen(title, detail, share, againLabel, won, run) {
    const again = el('button', null, againLabel);
    again.addEventListener('click', () => EventBus.emit('run:restart'));
    const menu = el('button', null, text.death.mainMenu);
    menu.addEventListener('click', () => EventBus.emit('ui:mainMenu'));
    const heading = el('h2', won ? 'won' : null, title);
    // Copy report: the run's seed, state and last log lines, for sending to Claude when something looks wrong.
    const report = el('button', 'report-button', text.report.copy);
    report.addEventListener('click', () => EventBus.emit('report:request', (r) => { if (copyText(r)) report.textContent = text.report.copied; }));
    const board = el('div', 'board-slot'); // filled by leaderboard-panel.js
    death.replaceChildren(heading, el('p', null, detail), shareBlock(share), board, again, menu, report);
    death.classList.remove('hidden');
    if (run) EventBus.emit('leaderboard:show', { slot: board, run });
  }

  EventBus.on('player:died', ({ floor, killer, share, run }) => {
    EventBus.emit('sfx', { name: 'death' });
    endScreen(text.death.title, format(text.death.detail, { floor, killer }), share, text.death.restart, false, run);
  });

  EventBus.on('player:won', ({ floor, boss, gold, share, run }) => {
    const detail = `${format(text.victory.detail, { boss, floor })} ${format(text.victory.gold, { gold })}`;
    endScreen(text.victory.title, detail, share, text.victory.again, true, run);
  });

  return { canvas, mapWrap };
}
