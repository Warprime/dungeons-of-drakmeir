// Loads every JSON file listed in data/manifest.json.
// Relative fetch only (Rool sandbox rule). Emits 'data:loaded' or 'data:error'.

import { EventBus } from './event-bus.js?v=0.18.11';

const DATA_ROOT = 'data/';

async function fetchJson(path) {
  const response = await fetch(DATA_ROOT + path, { cache: 'no-cache' }); // always check for a newer version
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

// "dungeons/black-warren.json" -> ["dungeons", "black-warren"]
function keyPath(path) {
  return path.replace(/\.json$/, '').split('/');
}

function toCamel(name) {
  return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

export async function loadGameData() {
  const data = {};
  const errors = [];
  let manifest;

  try {
    manifest = await fetchJson('manifest.json');
  } catch (err) {
    EventBus.emit('data:error', { errors: [err.message] });
    return null;
  }

  await Promise.all(manifest.map(async (path) => {
    try {
      const json = await fetchJson(path);
      const keys = keyPath(path).map(toCamel);
      let node = data;
      for (const key of keys.slice(0, -1)) node = node[key] ??= {};
      node[keys[keys.length - 1]] = json;
    } catch (err) {
      errors.push(err.message);
    }
  }));

  if (errors.length) {
    EventBus.emit('data:error', { errors, data });
    return null;
  }

  EventBus.emit('data:loaded', { data, files: manifest });
  return data;
}
