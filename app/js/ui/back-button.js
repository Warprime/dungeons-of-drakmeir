// Phone back button: while an overlay (Pack, torch targeting) is open, Back closes the
// overlay instead of leaving the game. We add a history entry when an overlay opens and
// listen for it being popped. If the host app ignores history, this simply does nothing.

import { EventBus } from '../core/event-bus.js?v=0.19.41';

export function installBackButton() {
  let pushed = false;
  let ignoreNextPop = false;

  // An overlay that closes and hands straight over to another (the Map closing the Pack) keeps the
  // history entry: the step back waits a moment and is called off if an overlay opens meanwhile.
  // Doing both at once raced and could step back out of the game.
  let pendingBack = null;

  EventBus.on('overlay:opened', () => {
    if (pendingBack) { clearTimeout(pendingBack); pendingBack = null; return; }
    if (pushed) return;
    try {
      history.pushState({ drakmeirOverlay: true }, '');
      pushed = true;
    } catch { /* history unavailable in this sandbox */ }
  });

  // Overlay closed from inside the game: remove our history entry quietly.
  EventBus.on('overlay:closed', () => {
    if (!pushed || pendingBack) return;
    pendingBack = setTimeout(() => {
      pendingBack = null;
      pushed = false;
      ignoreNextPop = true;
      try { history.back(); } catch { ignoreNextPop = false; }
    }, 0);
  });

  window.addEventListener('popstate', () => {
    if (ignoreNextPop) { ignoreNextPop = false; return; }
    if (!pushed) return;
    if (pendingBack) { clearTimeout(pendingBack); pendingBack = null; } // already closing: this Back is the step
    pushed = false;
    EventBus.emit('ui:back');
  });
}
