// Where the student can get to on the tile grid, a little more cautiously than the real physics
// (puzzle.js): stand where there is floor and two tiles of air; walk, fall, or jump up to two
// tiles up and three across with a tile of headroom; drop down through a plank; ride a fan's air
// up. Swinging lamps are taken as passable (with timing). Used by the level generator to make
// sure a level can be done, and by the tests' solver.
import { P, tileAt, updrafts } from './puzzle.js';

// The layout being searched, read once into flat arrays (load): its tiles as the student meets
// them (puzzle.js tileAt, wall off the mat) and the fans' air. Searches look at the same tiles
// many times over, so this is much quicker than asking tileAt each time.
let W = 0;
let H = 0;
let tiles = [];
let air = new Uint8Array(0);
const T = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : tiles[y * W + x]);

function load(s) {
  W = s.cols * P;
  H = s.rows * P;
  tiles = new Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) tiles[y * W + x] = tileAt(s, x, y);
  air = new Uint8Array(W * H);
  for (const cell of updrafts(s)) {
    const [x, y] = cell.split(',').map(Number);
    if (x >= 0 && y >= 0 && x < W && y < H) air[y * W + x] = 1;
  }
}

const hover = (s, x, y) => x >= 0 && y >= 0 && x < W && y < H && air[y * W + x] === 1 && clear(T(x, y)) && clear(T(x, y - 1));

const clear = (ch) => ch !== '#' && ch !== '^';
const support = (ch) => ch === '#' || ch === '=';

function standable(s, x, y) {
  return clear(T(x, y)) && clear(T(x, y - 1)) && support(T(x, y + 1));
}

/** Falls from (x, y) to where the student lands, or null onto spikes / nowhere. */
function fall(s, x, y) {
  for (let n = 0; n < 200; n++) {
    if (!clear(T(x, y)) || !clear(T(x, y - 1))) return null;
    if (support(T(x, y + 1)) || hover(s, x, y)) return [x, y];
    if (T(x, y + 1) === '^') return null;
    y++;
  }
  return null;
}

function colClear(s, x, yTop, yBottom) {
  for (let y = yTop; y <= yBottom; y++) if (!clear(T(x, y))) return false;
  return true;
}

/** Each cell one walk, fall, plank drop, fan lift or jump from (x, y): push(cell) for each. */
function onward(s, x, y, push) {
  for (const dx of [-1, 1]) {
    if (clear(T(x + dx, y)) && clear(T(x + dx, y - 1))) push(fall(s, x + dx, y));
  }
  // Down through a plank.
  if (T(x, y + 1) === '=') push(fall(s, x, y + 1));
  // In a fan's air: carried up it; no jumping from mid-air (walk out sideways instead).
  if (hover(s, x, y)) {
    if (hover(s, x, y - 1)) push([x, y - 1]);
    if (!standable(s, x, y)) return;
  }
  // Jumps: rise in this column to feet row a, cross at a, come down in the target column.
  for (let dy = -2; dy <= 6; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      if (!dx && dy >= 0) continue;
      const tx = x + dx;
      const ty = y + dy;
      if (!standable(s, tx, ty) && !hover(s, tx, ty)) continue;
      const a = dy < 0 ? ty : y - 1;
      if (!colClear(s, x, a - 1, y)) continue;
      let ok = true;
      for (let cx = Math.min(x, tx); cx <= Math.max(x, tx) && ok; cx++) ok = colClear(s, cx, a - 1, a);
      if (ok && colClear(s, tx, a - 1, ty)) push([tx, ty]);
    }
  }
}

/** Every standing cell reachable from (x, y). */
export function reach(s, x0, y0) {
  load(s);
  const seen = new Set();
  const out = [];
  const stack = [[x0, y0]];
  while (stack.length) {
    const [x, y] = stack.pop();
    const k = y * W + x;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([x, y]);
    onward(s, x, y, (c) => c && !seen.has(c[1] * W + c[0]) && stack.push(c));
  }
  return out;
}

/**
 * The fewest hops (walks, falls, drops, fan lifts, jumps) from (x0, y0) to the first cell where
 * `goal(x, y)` holds: [[x, y], …] from the start cell to that one, or null if none is reachable.
 */
export function route(s, x0, y0, goal) {
  load(s);
  const from = new Map([[y0 * W + x0, null]]);
  const queue = [[x0, y0]];
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    if (goal(x, y)) {
      const path = [];
      for (let k = y * W + x; k != null; k = from.get(k)) path.unshift([k % W, Math.floor(k / W)]);
      return path;
    }
    onward(s, x, y, (c) => {
      if (!c || from.has(c[1] * W + c[0])) return;
      from.set(c[1] * W + c[0], y * W + x);
      queue.push(c);
    });
  }
  return null;
}

/** Whether the student can stand in cell (x, y) (or float there, in a fan's air). */
export const standsAt = (s, x, y) => {
  load(s);
  return standable(s, x, y) || hover(s, x, y);
};

export const touches = (s, cells, kind) => cells.some(([x, y]) => tileAt(s, x, y) === kind || tileAt(s, x, y - 1) === kind);
