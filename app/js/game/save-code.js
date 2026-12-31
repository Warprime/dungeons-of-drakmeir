// Save codes. A code is made on arrival at each new floor and holds only the run and the
// character: floors are rebuilt from the seed, so the layout never needs saving.
// Format: <prefix><version>.<z|j><base64url body>.<check>
//   z = deflated JSON (when the browser has CompressionStream), j = plain JSON.
//   check = 4-character hash of the body, so a code that was cut short or mistyped is caught.
// Settings: data/config.json "save". Bump save.version when old codes would no longer load.

import { hashString } from '../core/rng.js?v=0.20.29';

// What a save holds. Items keep every field except their uid (uids are reissued on load).
export function snapshot(state, meta) {
  const p = state.player;
  const item = (it) => { if (!it) return null; const { uid, ...rest } = it; return rest; };
  return {
    d: meta.dungeonId, m: meta.mode, s: state.run.seed, p: state.run.preset, f: state.run.floor,
    t: state.run.turn, w: state.run.wanderingBeforeFloor ?? null, u: state.run.uniquesBeforeFloor ?? [],
    hp: p.hp, mh: p.maxHp, g: p.gold, fc: p.facing, c: p.conditions, q: p.quiver,
    e: Object.fromEntries(Object.entries(p.equip).filter(([, it]) => it).map(([slot, it]) => [slot, item(it)])),
    k: p.pack.map(item),
    ky: (p.keys ?? []).map(item),
    id: [...state.identified],
    x: p.xp ?? 0, pk: p.perks ?? {}, cl: p.cls, rr: p.rerolls ?? 0,
  };
}

const toB64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const check = (body) => hashString(body).toString(36).padStart(4, '0').slice(-4);

async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function encode(snap, saveConfig) {
  const json = new TextEncoder().encode(JSON.stringify(snap));
  let body;
  if (typeof CompressionStream === 'function') body = `z${toB64(await pipe(json, new CompressionStream('deflate-raw')))}`;
  else body = `j${toB64(json)}`;
  return `${saveConfig.codePrefix}${saveConfig.version}.${body}.${check(body)}`;
}

// Returns { ok: true, snap } or { ok: false, error: 'invalid' | 'version' | 'dungeon' }.
// isKnownDungeon(id) and isKnownItem(id) check the code against this build's data.
export async function decode(code, saveConfig, isKnownDungeon, isKnownItem) {
  const text = (code ?? '').replace(/\s+/g, '');
  const match = /^([A-Z]+)(\d+)\.([zj][A-Za-z0-9_-]+)\.([0-9a-z]{4})$/.exec(text);
  if (!match || match[1] !== saveConfig.codePrefix) return { ok: false, error: 'invalid' };
  if (Number(match[2]) !== saveConfig.version) return { ok: false, error: 'version' };
  const body = match[3];
  if (check(body) !== match[4]) return { ok: false, error: 'invalid' };
  let snap;
  try {
    let bytes = fromB64(body.slice(1));
    if (body[0] === 'z') {
      if (typeof DecompressionStream !== 'function') return { ok: false, error: 'invalid' };
      bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    }
    snap = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { ok: false, error: 'invalid' };
  }
  if (!isKnownDungeon(snap.d)) return { ok: false, error: 'dungeon' };
  const items = [...Object.values(snap.e ?? {}), ...(snap.k ?? []), ...(snap.ky ?? [])];
  if (!items.every((it) => it && isKnownItem(it.id))) return { ok: false, error: 'version' };
  return { ok: true, snap };
}
