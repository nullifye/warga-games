// Where the student can get to on the tile grid, a little more cautiously than the real physics
// (puzzle.js): stand where there is floor and two tiles of air; walk, fall, or jump up to two
// tiles up and three across with a tile of headroom; drop down through a plank; ride a fan's air
// up. Swinging lamps are taken as passable (with timing). Used by the level generator to make
// sure a level can be done, and by the tests' solver.
import { P, tileAt, updrafts } from './puzzle.js';

let drafts = new Set(); // the fans' air for the layout being searched (reach sets it)
const hover = (s, x, y) => drafts.has(`${x},${y}`) && clear(tileAt(s, x, y)) && clear(tileAt(s, x, y - 1));

const clear = (ch) => ch !== '#' && ch !== '^';
const support = (ch) => ch === '#' || ch === '=';

function standable(s, x, y) {
  return clear(tileAt(s, x, y)) && clear(tileAt(s, x, y - 1)) && support(tileAt(s, x, y + 1));
}

/** Falls from (x, y) to where the student lands, or null onto spikes / nowhere. */
function fall(s, x, y) {
  for (let n = 0; n < 200; n++) {
    if (!clear(tileAt(s, x, y)) || !clear(tileAt(s, x, y - 1))) return null;
    if (support(tileAt(s, x, y + 1)) || hover(s, x, y)) return [x, y];
    if (tileAt(s, x, y + 1) === '^') return null;
    y++;
  }
  return null;
}

function colClear(s, x, yTop, yBottom) {
  for (let y = yTop; y <= yBottom; y++) if (!clear(tileAt(s, x, y))) return false;
  return true;
}

/** Every standing cell reachable from (x, y). */
export function reach(s, x0, y0) {
  drafts = updrafts(s);
  const seen = new Set();
  const out = [];
  const W = s.cols * P;
  const stack = [[x0, y0]];
  while (stack.length) {
    const [x, y] = stack.pop();
    const k = y * W + x;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([x, y]);
    const push = (c) => c && !seen.has(c[1] * W + c[0]) && stack.push(c);
    for (const dx of [-1, 1]) {
      if (clear(tileAt(s, x + dx, y)) && clear(tileAt(s, x + dx, y - 1))) push(fall(s, x + dx, y));
    }
    // Down through a plank.
    if (tileAt(s, x, y + 1) === '=') push(fall(s, x, y + 1));
    // In a fan's air: carried up it; no jumping from mid-air (walk out sideways instead).
    if (hover(s, x, y)) {
      if (hover(s, x, y - 1)) push([x, y - 1]);
      if (!standable(s, x, y)) continue;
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
  return out;
}

export const touches = (s, cells, kind) => cells.some(([x, y]) => tileAt(s, x, y) === kind || tileAt(s, x, y - 1) === kind);
