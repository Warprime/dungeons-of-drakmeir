// Cloud saves (docs/cloud-save-plan.md): each floor's save code is also kept on the Pixel Crown
// server under a short code like K7QM-2XPA, so a run can move to another device.
// One short code per run: the first save makes it, later saves update it. Updating needs the
// secret key the server gave this browser with the code; another device gets a new code instead.
// Settings: data/config.json "cloudSave". Server: server/src/saves.js.
// Rool sandbox rules: plain fetch, text/plain bodies (no preflight), never credentials.
// Emits: 'cloud:pending', 'cloud:saved' { short, shown, replaced, mine }, 'cloud:failed'.
//   shown: K7QM-2XPA; replaced: the run's old short code when a new one was made; mine: this browser can update it.

import { EventBus } from './event-bus.js?v=0.20.18';

const DAY = 86400000;

function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked: the key lives in memory only */ }
}

// slot: the key the run being played is kept under ('run'); oldSlots: keys older versions used
// (one per dungeon id, before v0.19.77), read if the slot is empty and dropped on the next change.
export function createCloudSave(config, slot, oldSlots = []) {
  const shortPattern = new RegExp(`^[${config.alphabet}]{${config.shortLength}}$`);
  // Kept in memory too, for browsers that block storage.
  const keys = readJson(config.keysKey) ?? {}; // { [short]: { key, at } }: codes this browser made
  const currents = readJson(config.currentKey) ?? {}; // { [slot]: short } of the run being played
  let current = currents[slot] ?? oldSlots.map((k) => currents[k]).find(Boolean) ?? null;
  let queue = Promise.resolve(); // saves, deletes in order, so each sees the last one's short code

  // Forget keys for codes the server will have deleted by now.
  for (const [short, entry] of Object.entries(keys)) {
    if (!(entry?.at > Date.now() - config.keepDays * DAY)) delete keys[short];
  }
  writeJson(config.keysKey, keys);

  function setCurrent(short) {
    current = short;
    if (short) currents[slot] = short; else delete currents[slot];
    for (const k of oldSlots) delete currents[k];
    writeJson(config.currentKey, currents);
  }
  function keepKey(short, key) {
    keys[short] = { key: key ?? keys[short]?.key, at: Date.now() };
    writeJson(config.keysKey, keys);
  }
  function dropKey(short) {
    delete keys[short];
    writeJson(config.keysKey, keys);
  }

  async function call(path, init = {}) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), config.timeoutMs);
    try {
      const res = await fetch(config.url + path, { ...init, cache: 'no-store', credentials: 'omit', signal: abort.signal });
      const body = await res.json().catch(() => null);
      if (body && typeof body.ok === 'boolean') return body;
      return { ok: false, error: 'network' };
    } catch {
      return { ok: false, error: 'network' };
    } finally {
      clearTimeout(timer);
    }
  }
  const post = (path, body) => call(path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) });
  const later = (job) => (queue = queue.then(job, job));

  async function upload(code) {
    const before = current;
    const mine = before && keys[before]?.key;
    let res = await post('save', mine ? { code, short: before, key: mine } : { code });
    if (!res.ok && res.error === 'wrong-key') { // the key went stale: start a new code
      dropKey(before);
      res = await post('save', { code });
    }
    if (!res.ok) { EventBus.emit('cloud:failed'); return; }
    keepKey(res.short, res.key);
    setCurrent(res.short);
    // A new code for a run that had one: it was loaded here without its key, or it expired.
    tell(res.short, before && before !== res.short ? before : null);
  }

  const format = (short) => short.match(new RegExp(`.{1,${config.groupSize}}`, 'g')).join('-');
  const tell = (short, replaced) => EventBus.emit('cloud:saved',
    { short, shown: format(short), replaced: replaced && format(replaced), mine: !!keys[short]?.key });

  return {
    // "k7qm 2xpa", "K7QM-2XPA" -> "K7QM2XPA"; null if the text isn't a short code.
    normalize(text) {
      const s = String(text ?? '').toUpperCase().replace(/[\s-]+/g, '');
      return shortPattern.test(s) ? s : null;
    },
    format, // "K7QM2XPA" -> "K7QM-2XPA"
    // Called with every floor's save code (run:saved).
    save(code) {
      EventBus.emit('cloud:pending');
      return later(() => upload(code));
    },
    // The long save code stored under a short code: { ok, code } or { ok: false, error }.
    async load(short) {
      const res = await call(`save/${short}`);
      if (res.ok) return res;
      const errors = { 'not-found': 'notFound', 'bad-short': 'notFound', 'too-many': 'busy' };
      return { ok: false, error: errors[res.error] ?? 'network' };
    },
    // A fresh run: its first save makes a new short code.
    newRun() { later(() => setCurrent(null)); },
    // Continuing the run saved under this short code (loaded from it, or Continue on this device).
    resume(short) { later(() => setCurrent(short)); },
    // Tell the menu the current short code (after a continue).
    announce() { later(() => { if (current) tell(current, null); }); },
    // The run is over (death or win): delete its cloud save if this browser made it.
    finish() {
      later(async () => {
        const short = current;
        setCurrent(null);
        if (!short || !keys[short]?.key) return;
        const res = await post('save/delete', { short, key: keys[short].key });
        if (res.ok || res.error === 'wrong-key') dropKey(short);
      });
    },
    whenIdle: () => queue, // tests
  };
}
