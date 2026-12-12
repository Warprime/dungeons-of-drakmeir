// EventBus — the only way systems talk to each other.
// Usage: EventBus.on('data:loaded', fn); EventBus.emit('data:loaded', payload);

const listeners = new Map();

export const EventBus = {
  on(event, handler) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(handler);
    return () => this.off(event, handler);
  },

  once(event, handler) {
    const off = this.on(event, (payload) => {
      off();
      handler(payload);
    });
    return off;
  },

  off(event, handler) {
    const set = listeners.get(event);
    if (set) set.delete(handler);
  },

  emit(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[EventBus] handler for "${event}" failed:`, err);
      }
    }
  },
};
