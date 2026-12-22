// Low health: red closes in from the edges of the play area (Eric 2026-12-21: players died with
// Healing Potions in the pack). One layer for each step of health lost (visuals.json hud.lowHealth:
// a layer when health falls to or below each of its 'below' fractions), each snapping in from outside
// and reaching further toward the middle than the one before; the centre stays clear so the floor
// can still be seen. The last layer beats like a pulse. Looks only: nothing here touches the game.

export function createLowHealth(parent, look) {
  const box = document.createElement('div');
  box.className = 'low-health-box'; // clips the layers while they are still out past the edges
  parent.append(box);
  const layers = (look?.layers ?? []).map((l) => {
    const d = document.createElement('div');
    d.className = `low-health${l.pulse ? ' pulse' : ''}`;
    d.style.background = `radial-gradient(ellipse at center, transparent ${l.clear}%, ${l.color} 100%)`;
    box.append(d);
    return { el: d, below: l.below };
  });
  // hp / maxHp each turn. over: the run was won (all off); at death the red stays under the end screen.
  return function update(hp, maxHp, over = false) {
    const share = maxHp > 0 ? Math.max(0, hp) / maxHp : 1;
    for (const l of layers) l.el.classList.toggle('on', !over && share <= l.below);
  };
}
