// Player names for the boards: cleaned the way the arcade does it, then checked against
// data/blocked-names.json (Eric: block rude names).

import rules from '../data/rules.json';
import blocked from '../data/blocked-names.json';

const LOOKALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const notAllowed = new RegExp(`[^${rules.name.allowed}]`, 'g');

// Upper case, allowed characters only, single spaces, cut to length. Empty becomes the default name.
export function cleanName(raw) {
  const name = String(raw ?? '').replace(notAllowed, '').replace(/\s+/g, ' ').trim()
    .toUpperCase().slice(0, rules.name.maxLength).trim();
  return name || rules.name.defaultName;
}

const unLeet = (text) => text.toLowerCase().replace(/[0134578@$!]/g, (c) => LOOKALIKES[c] ?? c);
// Repeated letters squeezed to at most `max` in a row ("fuuuck" -> "fuck" with max 1).
const squeeze = (text, max) => text.replace(/(.)\1+/g, (run, c) => c.repeat(Math.min(run.length, max)));

export function isBlocked(name) {
  const plain = unLeet(name);
  const joined = plain.replace(/[^a-z]/g, '');
  const forms = [joined, squeeze(joined, 1), squeeze(joined, 2)];
  if (blocked.anywhere.some((w) => forms.some((f) => f.includes(w)))) return true;
  const words = plain.split(/[^a-z]+/).filter(Boolean);
  const wordForms = [...words, ...words.map((w) => squeeze(w, 1)), ...forms];
  return blocked.wholeWord.some((w) => wordForms.includes(w));
}
