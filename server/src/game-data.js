// The live game's data, read from GAME_DATA_URL (the GitHub Pages copy of app/data/): which
// dungeons have boards (all but testOnly ones) and how many floors each run length has.
// Kept in memory for a few minutes, so a new dungeon shows up without redeploying the server.

import rules from '../data/rules.json';

let cached = null; // { at, value }

async function getJson(base, file) {
  const res = await fetch(new URL(file, base), { cf: { cacheTtl: rules.gameDataCacheSeconds } });
  if (!res.ok) throw new Error(`game data ${file}: HTTP ${res.status}`);
  return res.json();
}

export async function loadGameData(env) {
  if (cached && Date.now() - cached.at < rules.gameDataCacheSeconds * 1000) return cached.value;
  const base = env.GAME_DATA_URL;
  const [manifest, config] = await Promise.all([getJson(base, 'manifest.json'), getJson(base, 'config.json')]);
  const files = manifest.filter((f) => f.startsWith('dungeons/'));
  const dungeons = await Promise.all(files.map((f) => getJson(base, f)));
  const value = {
    dungeons: dungeons.filter((d) => !d.testOnly).map((d) => d.id),
    activeDungeon: config.activeDungeon,
    daily: config.daily ?? null, // the daily pool (app/js/core/daily.js): which dungeon each day plays
    aliases: Object.fromEntries(Object.entries(config.dungeonAliases ?? {}).filter(([k]) => !k.startsWith('_'))), // old ids -> new
    presets: config.runPresets, // { short: 3, standard: 5, long: 8 }
    classes: config.player?.classes ?? [], // starting classes (0.20.27 on); a replay's k must be one
    savePrefix: config.save.codePrefix, // save codes start with this (e.g. DRK)
  };
  cached = { at: Date.now(), value };
  return value;
}
