// Fills "{name}" placeholders in data text: format("Hit {target}", { target: "goblin" }).
// Proper names (named bosses and uniques) drop a "the" or "a" in front of them, so
// "The {monster} hits you" reads "Vorrak Bone-Cracker hits you", not "The Vorrak...",
// and "A {monster} notices you" reads "Vorrak Bone-Cracker notices you".
const properNames = new Set();

export function markProper(name) {
  if (name) properNames.add(name);
}

export function format(template, values = {}) {
  return template.replace(/(\b(?:[Tt]he|[Aa]n?) )?\{(\w+)\}/g, (whole, article, name) => {
    if (!(name in values)) return whole;
    const value = values[name];
    return properNames.has(value) ? String(value) : (article ?? '') + value;
  });
}
