// Turn playback. The game resolves a whole turn at once and sends what the player should
// see as 'seq' { event, payload, delay }: visible actions are spaced out, off-screen ones have
// delay 0. This replays each as a normal EventBus event at its time.
// While anything is still to play it says so ('playback:busy' true / false): input holds your next
// click or key until the turn has played, so you see what the monsters did. A new turn
// ('turn:begin', e.g. from a menu action) still plays anything pending at once.
// Timing: data/config.json "turnPlayback", divided by the Speed setting (☰ menu).

import { EventBus } from '../core/event-bus.js?v=0.19.98';
import { getSettings } from '../core/settings.js?v=0.19.98';

export function installSequencer() {
  let pending = []; // { at, event, payload, timer }
  let busy = false;
  const setBusy = (b) => { if (b !== busy) { busy = b; EventBus.emit('playback:busy', b); } };

  function fire(entry) {
    pending = pending.filter((p) => p !== entry);
    EventBus.emit(entry.event, entry.payload);
    if (!pending.length) setBusy(false);
  }

  EventBus.on('seq', ({ event, payload, delay }) => {
    if (!delay || delay <= 0) { EventBus.emit(event, payload); return; }
    const ms = delay / (getSettings()?.speed || 1);
    const entry = { at: ms, event, payload, timer: null };
    entry.timer = setTimeout(() => fire(entry), ms);
    pending.push(entry);
    setBusy(true);
  });

  // Play out everything still waiting, in order.
  EventBus.on('turn:begin', () => {
    const queue = [...pending].sort((a, b) => a.at - b.at);
    for (const entry of queue) { clearTimeout(entry.timer); fire(entry); }
    setBusy(false);
  });
  EventBus.on('run:starting', () => { for (const p of pending) clearTimeout(p.timer); pending = []; setBusy(false); });
}
