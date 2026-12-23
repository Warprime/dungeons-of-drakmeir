// Phone back button: while an overlay (Pack, torch targeting) is open, Back closes the
// overlay instead of leaving the game. We add a history entry when an overlay opens and
// listen for it being popped. If the host app ignores history, this simply does nothing.
//
// Stepping back (history.back) lands a moment later. Two races are handled (2026-12-18):
// - An overlay that closes and hands straight over to another (the Map closing the Pack) keeps the
//   history entry: the step back waits a tick and is called off if an overlay opens meanwhile.
// - An overlay that opens while a step back is still landing (a new floor's story card right after
//   closing one) waits for it to land before adding its entry; adding it at once lost the entry, and
//   the next close stepped out of the game.

import { EventBus } from '../core/event-bus.js?v=0.19.92';

export function installBackButton() {
  let pushed = false; // an overlay is open and owns a history entry (or will, once a step back lands)
  let pendingBack = null; // timer: the step back for an overlay that just closed
  let backing = null; // timer: a step back is landing (safety: gives up if the host never reports it)
  let pushWhenLanded = false;

  const push = () => {
    try { history.pushState({ drakmeirOverlay: true }, ''); } catch { pushed = false; /* history unavailable in this sandbox */ }
  };
  const landed = () => {
    clearTimeout(backing);
    backing = null;
    if (pushWhenLanded) { pushWhenLanded = false; push(); }
  };

  EventBus.on('overlay:opened', () => {
    if (pendingBack) { clearTimeout(pendingBack); pendingBack = null; return; } // handed over: keep the entry
    if (pushed) return;
    pushed = true;
    if (backing) pushWhenLanded = true;
    else push();
  });

  // Overlay closed from inside the game: remove our history entry quietly.
  EventBus.on('overlay:closed', () => {
    if (!pushed || pendingBack) return;
    if (pushWhenLanded) { pushWhenLanded = false; pushed = false; return; } // its entry was never added
    pendingBack = setTimeout(() => {
      pendingBack = null;
      pushed = false;
      backing = setTimeout(landed, 600);
      try { history.back(); } catch { landed(); }
    }, 0);
  });

  window.addEventListener('popstate', () => {
    if (backing) { landed(); return; } // our own step back
    if (!pushed) return;
    if (pendingBack) { clearTimeout(pendingBack); pendingBack = null; } // already closing: this Back is the step
    pushed = false;
    EventBus.emit('ui:back');
  });
}
