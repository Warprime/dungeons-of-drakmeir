// Phone back button: while an overlay (Pack, torch targeting) is open, Back closes the
// overlay instead of leaving the game. We add a history entry when an overlay opens and
// listen for it being popped. If the host app ignores history, this simply does nothing.

import { EventBus } from '../core/event-bus.js?v=0.18.17';

export function installBackButton() {
  let pushed = false;
  let ignoreNextPop = false;

  EventBus.on('overlay:opened', () => {
    if (pushed) return;
    try {
      history.pushState({ drakmeirOverlay: true }, '');
      pushed = true;
    } catch { /* history unavailable in this sandbox */ }
  });

  // Overlay closed from inside the game: remove our history entry quietly.
  EventBus.on('overlay:closed', () => {
    if (!pushed) return;
    pushed = false;
    ignoreNextPop = true;
    try { history.back(); } catch { ignoreNextPop = false; }
  });

  window.addEventListener('popstate', () => {
    if (ignoreNextPop) { ignoreNextPop = false; return; }
    if (!pushed) return;
    pushed = false;
    EventBus.emit('ui:back');
  });
}
