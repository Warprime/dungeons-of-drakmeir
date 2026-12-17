// Shared by scores (submit.js) and cloud saves (saves.js).

import rules from '../data/rules.json';

export class Reject extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}

export async function sha256(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// A device = a salted hash of its IP (IP_SALT is a Worker secret). The IP itself is never stored.
export async function deviceOf(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  return (await sha256(`${env.IP_SALT || 'dev-salt'}:${ip}`)).slice(0, 32);
}

// A text/plain JSON body, refused if bigger than maxBytes.
export async function readJson(request, maxBytes = rules.maxBodyBytes) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new Reject('too-big', 413);
  const text = await request.text();
  if (text.length > maxBytes) throw new Reject('too-big', 413);
  try { return JSON.parse(text); } catch { throw new Reject('bad-request'); }
}

export const isoAgo = (ms) => new Date(Date.now() - ms).toISOString();
