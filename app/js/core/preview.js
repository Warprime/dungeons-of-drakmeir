// Preview of unreleased dungeons (Eric 2026-12-23; config.json "release"). Unreleased dungeons
// (core/daily.js isReleased) open only in preview: always on your own computer (localhost), and in
// any other browser after one visit with ?preview=<the word> (only its hash is in the config);
// ?preview=off turns it off again. Not security: the game's files are public. It keeps players from
// wandering into a dungeon before its release day.

import { hashString } from './rng.js?v=0.20.15';

export function previewOn(release, host) {
  if (host === 'local') return true;
  const key = release?.previewKey ?? 'drakmeir.preview';
  const word = new URLSearchParams(location.search).get('preview');
  try {
    if (word === 'off') localStorage.removeItem(key);
    else if (word && release?.previewHash != null && hashString(word) === release.previewHash) localStorage.setItem(key, '1');
    return localStorage.getItem(key) === '1';
  } catch {
    return false; // no storage: no preview
  }
}
