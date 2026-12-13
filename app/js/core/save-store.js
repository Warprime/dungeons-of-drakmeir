// Where the latest save code is kept, by platform (see docs/concept.md §14):
//   Pixel Crown / normal web: browser storage (persists).
//   Rool: browser storage works only until the page reloads, so we also try writing
//   save.json into the app's own folder with fetch(PUT). That succeeds only in an installed
//   copy; on a shared link it fails quietly and the save code is the way to continue.
// Settings: data/config.json "save" (storageKey, file).

export function createSaveStore(platform, saveConfig) {
  const key = (dungeonId) => `${saveConfig.storageKey}.${dungeonId}`;
  const tryFile = platform.host === 'rool';
  let fileWorks = null; // unknown until the first write

  function readStorage(dungeonId) {
    try { return localStorage.getItem(key(dungeonId)); } catch { return null; }
  }
  function writeStorage(dungeonId, code) {
    try {
      if (code) localStorage.setItem(key(dungeonId), code); else localStorage.removeItem(key(dungeonId));
      return true;
    } catch { return false; }
  }

  async function readFile(dungeonId) {
    if (!tryFile) return null;
    try {
      const res = await fetch(saveConfig.file, { cache: 'no-store' });
      if (!res.ok) return null;
      const json = await res.json();
      return json?.[dungeonId] ?? null;
    } catch { return null; }
  }
  async function writeFile(dungeonId, code) {
    if (!tryFile || fileWorks === false) return false;
    try {
      const res = await fetch(saveConfig.file, {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ [dungeonId]: code }),
      });
      fileWorks = res.ok;
    } catch { fileWorks = false; }
    return fileWorks;
  }

  return {
    async load(dungeonId) { return readStorage(dungeonId) ?? (await readFile(dungeonId)); },
    // Returns true if the save will survive a reload on this device.
    async save(dungeonId, code) {
      const stored = writeStorage(dungeonId, code);
      const filed = await writeFile(dungeonId, code);
      return filed || (stored && platform.host !== 'rool');
    },
    async clear(dungeonId) { writeStorage(dungeonId, null); await writeFile(dungeonId, null); },
  };
}
