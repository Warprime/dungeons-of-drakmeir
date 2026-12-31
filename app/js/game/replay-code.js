// Replay codes (debug): the seed and every action of a run, packed into a short text a player can
// paste to us. The run rebuilds exactly from it (all randomness is seeded), so tools/replay.mjs
// can play it back step by step. Part of the Copy report.
// Built synchronously (no compression stream), so the copy stays inside the tap that asked for it.
//   Moves pack to one letter each (8 directions), waits to '.', everything else to a {json} block.

const DIRS = { '0,-1': 'n', '1,-1': 'u', '1,0': 'e', '1,1': 'm', '0,1': 's', '-1,1': 'b', '-1,0': 'w', '-1,-1': 'y' };
const BACK = Object.fromEntries(Object.entries(DIRS).map(([k, v]) => [v, k.split(',').map(Number)]));

function packCommands(commands) {
  let out = '';
  for (const c of commands) {
    const keys = Object.keys(c);
    if (c.t === 'move' && keys.length === 3 && DIRS[`${c.dx},${c.dy}`]) out += DIRS[`${c.dx},${c.dy}`];
    else if (c.t === 'wait' && keys.length === 1) out += '.';
    else out += JSON.stringify(c);
  }
  return out;
}

function unpackCommands(text) {
  const out = [];
  for (let i = 0; i < text.length;) {
    const ch = text[i];
    if (ch === '{') {
      let depth = 0;
      let j = i;
      for (; j < text.length; j++) {
        if (text[j] === '{') depth++;
        else if (text[j] === '}' && --depth === 0) break;
      }
      out.push(JSON.parse(text.slice(i, j + 1)));
      i = j + 1;
    } else {
      if (ch === '.') out.push({ t: 'wait' });
      else if (BACK[ch]) out.push({ t: 'move', dx: BACK[ch][0], dy: BACK[ch][1] });
      i++;
    }
  }
  return out;
}

const toB64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
};
const fromB64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));

// meta: { version, dungeonId }. k: the class (from 0.20.27). state.run.from is the save it continued from (null for a fresh run).
export function packReplay(state, meta) {
  const r = state.run;
  const body = { v: meta.version, d: meta.dungeonId, m: r.mode, p: r.preset, s: r.seed, k: state.player.cls, from: r.from ?? null, c: packCommands(r.commands) };
  return `REPLAY1.${toB64(JSON.stringify(body))}`;
}

export function unpackReplay(code) {
  const text = code.replace(/\s+/g, '');
  const m = /^REPLAY1\.(.+)$/.exec(text);
  if (!m) throw new Error('Not a replay code (should start with REPLAY1.)');
  const body = JSON.parse(fromB64(m[1]));
  return { ...body, commands: unpackCommands(body.c) };
}
