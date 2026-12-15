// Turn playback. The game resolves a whole turn at once and sends what the player should
// see as 'seq' { event, payload, delay }: visible actions are spaced out, off-screen ones have
// delay 0. This replays each as a normal EventBus event at its time.
// A new turn ('turn:begin') first plays anything still pending at once, so the player never
// waits on an animation to act. Timing: data/config.json "turnPlayback".

import { EventBus } from '../core/event-bus.js?v=0.18.13';

export function installSequencer() {
  let pending = []; // { at, event, payload, timer }

  function fire(entry) {
    pending = pending.filter((p) => p !== entry);
    EventBus.emit(entry.event, entry.payload);
  }

  EventBus.on('seq', ({ event, payload, delay }) => {
    if (!delay || delay <= 0) { EventBus.emit(event, payload); return; }
    const entry = { at: delay, event, payload, timer: null };
    entry.timer = setTimeout(() => fire(entry), delay);
    pending.push(entry);
  });

  // Play out everything still waiting, in order.
  EventBus.on('turn:begin', () => {
    const queue = [...pending].sort((a, b) => a.at - b.at);
    for (const entry of queue) { clearTimeout(entry.timer); fire(entry); }
  });
  EventBus.on('run:starting', () => { for (const p of pending) clearTimeout(p.timer); pending = []; });
}
