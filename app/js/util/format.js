// Fills "{name}" placeholders in data text: format("Hit {target}", { target: "goblin" }).
// Proper names (named bosses and uniques) drop a "the" or "a" in front of them, so
// "The {monster} hits you" reads "Vorrak Bone-Cracker hits you", not "The Vorrak...",
// and "A {monster} notices you" reads "Vorrak Bone-Cracker notices you". "a"/"an" follows the
// word after it: "A {monster}" reads "An Imp", "a {item}" reads "an amulet".
const properNames = new Set();

export function markProper(name) {
  if (name) properNames.add(name);
}

export function format(template, values = {}) {
  return template.replace(/(\b(?:[Tt]he|[Aa]n?) )?\{(\w+)\}/g, (whole, article, name) => {
    if (!(name in values)) return whole;
    const value = values[name];
    if (properNames.has(value)) return String(value);
    // "a" or "an" agrees with the word after it (A Imp -> An Imp, a Ogre -> an Ogre).
    if (article && /^an? $/i.test(article)) {
      const an = /^[aeiou]/i.test(String(value));
      const cap = article[0] === 'A';
      return (an ? (cap ? 'An ' : 'an ') : (cap ? 'A ' : 'a ')) + value;
    }
    return (article ?? '') + value;
  });
}
