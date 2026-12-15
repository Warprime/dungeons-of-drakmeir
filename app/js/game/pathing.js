// A* pathfinding (rot.js), 8-directional.

import AStar from '../../vendor/rot/path/astar.js?v=0.18.12';

// Returns [[x,y], ...] excluding the start, or [] if unreachable.
export function findPath(fromX, fromY, toX, toY, passable) {
  const astar = new AStar(toX, toY, (x, y) => (x === fromX && y === fromY) || passable(x, y), { topology: 8 });
  const path = [];
  astar.compute(fromX, fromY, (x, y) => path.push([x, y]));
  return path.slice(1);
}
