// Groups what happens in a turn into beats for playback (see ui/sequencer.js).
// The game still resolves the whole turn at once; this only decides *when the player sees*
// each part. Your action is beat 0; each monster the player can see gets the next slot
// (stepMs later); anything unseen plays at once. Damage numbers and effect words are worked
// out per beat by comparing health and conditions before and after it. Monsters that never move
// (the Blob and its cells) all share one slot: the mass acts at once, instead of a cell at a time.
//
// emit(event, payload) is EventBus.emit. Settings: data/config.json "turnPlayback".

import { key, chebyshev } from './grid.js?v=0.19.87';

export function createBeats(emit, settings, text) {
  let slot = 0;
  let buffer = null; // events held back while a beat is open
  let before = null;
  let moved = []; // monster ids whose slide waits for their beat
  let rootedSlot = null; // the slot every rooted monster plays in this turn

  function snapshot(state) {
    const snap = new Map();
    const take = (id, c, blood) => snap.set(id, { hp: c.hp, held: c.held ?? 0, heldBy: c.heldBy, burned: c.burned ?? 0, bleeding: c.bleeding ?? 0, x: c.x, y: c.y, feeding: c.feeding ?? 0, blood });
    take('player', state.player, 'flesh');
    for (const m of state.monsters) take(m.id, m, bloodOf(state, m));
    return snap;
  }

  // What a creature sprays when hit (renderer: visuals.json fx.blood looks): the risen, else its material.
  function bloodOf(state, m) {
    const def = m.def ?? state.rules?.defs?.get(m.type); // m.def: only a promoted monster has its own copy
    if (m.risen || def?.undead) return 'risen'; // the undead (risen, the Undead trait, skeletons and zombies) spray bone dust, not blood
    return def?.material ?? 'flesh';
  }

  // Floating numbers and words for what changed during a beat (only on tiles you can see).
  function popups(state, start) {
    const out = [];
    const seen = (x, y) => state.visible?.has(key(x, y));
    const creatures = [['player', state.player], ...state.monsters.map((m) => [m.id, m])];
    for (const [id, c] of creatures) {
      const was = start.get(id);
      if (!was || !seen(c.x, c.y)) continue;
      const add = (label, kind, extra) => out.push({ x: c.x, y: c.y, text: label, kind, id, ...extra });
      const dhp = Math.max(0, c.hp) - Math.max(0, was.hp);
      if (dhp < 0) add(String(dhp), 'damage', { blood: was.blood });
      if (dhp > 0) add(`+${dhp}`, 'heal');
      if ((c.held ?? 0) > 0 && !was.held) add(c.heldBy === 'web' ? text.popups.webbed : text.popups.stuck, 'status');
      if ((c.burned ?? 0) > 0 && !was.burned) add(text.popups.burning, 'status');
      if ((c.bleeding ?? 0) > 0 && !was.bleeding) add(text.popups.bleeding, 'status');
      if ((c.feeding ?? 0) > 0 && !was.feeding) add(text.popups.eating, 'status');
    }
    // Creatures that died this beat still show the final blow where they fell.
    for (const [id, was] of start) {
      if (id === 'player' || state.monsters.some((m) => m.id === id) || !seen(was.x, was.y)) continue;
      if (was.hp > 0) out.push({ x: was.x, y: was.y, text: `-${was.hp}`, kind: 'damage', id, blood: was.blood });
    }
    return out;
  }

  return {
    beginTurn() { slot = 0; moved = []; rootedSlot = null; emit('turn:begin'); },

    // Everything the game shows goes through here: held back during a beat, else sent now.
    present(event, payload) {
      if (buffer) buffer.push([event, payload]);
      else emit(event, payload);
    },

    open(state) { buffer = []; before = snapshot(state); },

    // Ends a beat. who: 'player', a monster, or null (the environment).
    close(state, who) {
      const held = buffer ?? [];
      buffer = null;
      const shown = popups(state, before);
      const { player } = state;
      let visible;
      if (who === 'player') visible = true;
      else if (who) {
        const was = before.get(who.id);
        const near = (x, y) => state.visible?.has(key(x, y)) || chebyshev(x, y, player.x, player.y) <= settings.nearbyTiles;
        visible = near(who.x, who.y) || (was && near(was.x, was.y));
        if (visible && was && (was.x !== who.x || was.y !== who.y)) {
          moved.push(who.id);
          held.unshift(['fx:move', { id: who.id }]);
        }
      } else visible = shown.length > 0;
      if (shown.length) visible = true;
      // Nothing to show: no slot used.
      if (!held.length && !shown.length && who !== 'player') return;
      const rooted = who && who !== 'player' && (who.def ?? state.rules?.defs?.get(who.type))?.rooted;
      let delay = 0;
      if (visible && rooted) delay = (rootedSlot ??= slot++) * settings.stepMs;
      else if (visible) delay = slot++ * settings.stepMs;
      for (const [event, payload] of held) emit('seq', { event, payload, delay });
      for (const p of shown) emit('seq', { event: 'fx:popup', payload: p, delay });
    },

    // Slides that wait for their beat; sent just before 'state:changed'.
    announceMoves() { emit('turn:moves', { ids: moved }); },
    endTurn(payloads) {
      const delay = Math.max(0, slot - 1) * settings.stepMs;
      for (const [event, payload] of payloads) emit('seq', { event, payload, delay });
      emit('seq', { event: 'turn:end', payload: null, delay });
    },
  };
}
