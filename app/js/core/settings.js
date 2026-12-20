// Player settings (damage numbers, sound). Defaults: data/config.json "settings".
// Saved in browser storage when it works; on Rool that lasts until a reload, which is fine.
// Emits 'settings:changed' with the full settings object.

import { EventBus } from './event-bus.js?v=0.19.61';

let current = null;
let storageKey = null;

export function initSettings(config) {
  storageKey = config.settings.storageKey;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}') ?? {}; } catch { saved = {}; }
  current = { ...config.settings.defaults, ...saved };
  EventBus.emit('settings:changed', current);
  return current;
}

export const getSettings = () => current;

export function setSetting(name, value) {
  current = { ...current, [name]: value };
  try { localStorage.setItem(storageKey, JSON.stringify(current)); } catch { /* not saved, still applies */ }
  EventBus.emit('settings:changed', current);
}
