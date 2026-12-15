// Dev tool (never shipped): loads the game's data and code in Node, the same way check_bosses.mjs does.
// Shared by tools/check_power.mjs and tools/boss_fights.mjs.

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = path.join(ROOT, 'app');

// Same layout as core/data-loader.js: "dungeons/black-warren.json" -> data.dungeons.blackWarren.
export function loadData() {
  const data = {};
  for (const file of JSON.parse(fs.readFileSync(path.join(APP, 'data', 'manifest.json'), 'utf8'))) {
    const keys = file.replace(/\.json$/, '').split('/').map((k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()));
    let node = data;
    for (const k of keys.slice(0, -1)) node = node[k] ??= {};
    node[keys[keys.length - 1]] = JSON.parse(fs.readFileSync(path.join(APP, 'data', file), 'utf8'));
  }
  return data;
}

export const loadModule = (data, rel) => import(`${pathToFileURL(path.join(APP, 'js', rel)).href}?v=${data.config.version}`);

// Command-line options: --name value. Bare words are returned in `rest`.
export function parseArgs(argv) {
  const opts = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) opts[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] == null ? true : argv[++i];
    else rest.push(argv[i]);
  }
  return { opts, rest };
}

// Percentile of a sorted-or-not number list (p in 0..1).
export function pct(list, p) {
  if (!list.length) return NaN;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
}
