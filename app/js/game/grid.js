// Grid helpers shared by generation, FOV, pathing and AI.
import { hypot } from '../core/exact-math.js?v=0.19.77';

export const DIRS_8 = [
  [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
];

export const key = (x, y) => `${x},${y}`;

export function chebyshev(ax, ay, bx, by) {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

export function distance(ax, ay, bx, by) {
  return hypot(ax - bx, ay - by);
}

export function createGrid(width, height, fill) {
  return { width, height, cells: new Array(width * height).fill(fill) };
}

export function inBounds(grid, x, y) {
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height;
}

export function getCell(grid, x, y) {
  return inBounds(grid, x, y) ? grid.cells[y * grid.width + x] : null;
}

export function setCell(grid, x, y, value) {
  if (inBounds(grid, x, y)) grid.cells[y * grid.width + x] = value;
}

// Breadth-first walking distance from (sx, sy) over passable cells.
export function floodDistances(grid, sx, sy, passable) {
  const dist = new Map([[key(sx, sy), 0]]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift();
    const d = dist.get(key(x, y));
    for (const [dx, dy] of DIRS_8) {
      const nx = x + dx;
      const ny = y + dy;
      const k = key(nx, ny);
      if (!dist.has(k) && passable(nx, ny)) {
        dist.set(k, d + 1);
        queue.push([nx, ny]);
      }
    }
  }
  return dist;
}
