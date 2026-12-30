// Room doors (Eric 2026-12-30): in dungeons with generator.doors (the Sewers, Tombs and Mines; the
// Keep finds its own doorways, floor-keep.js), every one-square-wide way into a room gets a door.
// A doorway is the square just outside a room's edge that is plain floor, has rock on both sides
// along that edge, and leads on to open ground (so a tomb's body niche, rock on three sides, never
// counts), and never right beside another doorway (one door per short corridor). Pure: no dice; floor-gen.js decides which doors start shut.

import { getCell } from './grid.js?v=0.20.26';

const key = (x, y) => `${x},${y}`;

// Returns [[x, y], ...], each square once, in a fixed order (rooms in order, then edge by edge).
export function roomDoorways(grid, rooms) {
  const out = [];
  const seen = new Set();
  const rock = (x, y) => getCell(grid, x, y) === 'wall';
  const floor = (x, y) => getCell(grid, x, y) === 'floor';
  const open = (x, y) => { const c = getCell(grid, x, y); return c !== null && c !== 'wall'; };
  const inRoom = (x, y) => rooms.some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1);
  const consider = (x, y, ox, oy, sx, sy) => {
    // (x, y): the square outside the edge; (ox, oy): one step further out; (sx, sy): along the edge.
    if (seen.has(key(x, y)) || !floor(x, y) || inRoom(x, y)) return;
    // Two rooms a short corridor apart: one door, not one at each end, back to back.
    if (seen.has(key(x + ox, y + oy)) || seen.has(key(x - ox, y - oy))) return;
    if (!rock(x - sx, y - sy) || !rock(x + sx, y + sy) || !open(x + ox, y + oy)) return;
    seen.add(key(x, y));
    out.push([x, y]);
  };
  for (const r of rooms) {
    for (let x = r.x0; x <= r.x1; x++) {
      consider(x, r.y0 - 1, 0, -1, 1, 0); // north edge
      consider(x, r.y1 + 1, 0, 1, 1, 0); // south edge
    }
    for (let y = r.y0; y <= r.y1; y++) {
      consider(r.x0 - 1, y, -1, 0, 0, 1); // west edge
      consider(r.x1 + 1, y, 1, 0, 0, 1); // east edge
    }
  }
  return out;
}
