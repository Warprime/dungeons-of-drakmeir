// Fills "{name}" placeholders in data text: format("Hit {target}", { target: "goblin" }).
// Proper names (named bosses and uniques) drop a "the" in front of them, so
// "The {monster} hits you" reads "Vorrak Bone-Cracker hits you", not "The Vorrak...".
const properNames = new Set();

export function markProper(name) {
  if (name) properNames.add(name);
}

export function format(template, values = {}) {
  return template.replace(/(\b[Tt]he )?\{(\w+)\}/g, (whole, article, name) => {
    if (!(name in values)) return whole;
    const value = values[name];
    return properNames.has(value) ? String(value) : (article ?? '') + value;
  });
}
