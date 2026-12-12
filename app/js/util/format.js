// Fills "{name}" placeholders in data text: format("Hit {target}", { target: "goblin" }).
export function format(template, values = {}) {
  return template.replace(/\{(\w+)\}/g, (_, name) => (name in values ? values[name] : `{${name}}`));
}
