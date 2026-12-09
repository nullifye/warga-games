// A solver for Cantum's levels, for the tests: the fewest piece moves that get the student to
// the door. The student is modelled on the tile grid, a little more cautiously than the real
// physics (puzzle.js): stand where there is floor and two tiles of air; walk, fall, or jump up
// to two tiles up and three across with a tile of headroom; drop down through a plank. A move
// is a piece dragged to another slot or turned a quarter turn. Breadth-first over (layout with
// turns, where the student can reach, card taken). Swinging lamps are taken as passable (with
// timing); levels.test.mjs checks that with the real, moving lamps.
import { P, createState, canPlace, rebuildGrid, pieceAt, setTurn, canTurn } from '../js/puzzle.js';
import { reach, touches } from '../js/reach.js';

export { reach };

function findTile(s, kind) {
  for (const p of s.pieces) for (let y = 0; y < P; y++) {
    const x = p.map[y].indexOf(kind);
    if (x >= 0) return { p, x, y };
  }
  return null;
}

/**
 * The fewest moves to the door, and one way to do it ([{ id, c, r, rot }]), or null if there is none
 * within maxMoves.
 */
export function solve(level, { maxMoves = 8, maxStates = 400000 } = {}) {
  const s = createState(level);
  const start = findTile(s, 'S');
  const n = s.pieces.length;
  const layoutKey = () => s.pieces.map((p) => `${p.c},${p.r},${p.rot}`).join(';');
  const setLayout = (layout) => {
    s.pieces.forEach((p, i) => { p.c = layout[i][0]; p.r = layout[i][1]; setTurn(p, layout[i][2]); });
    rebuildGrid(s);
  };
  const init = { layout: s.pieces.map((p) => [p.c, p.r, p.rot]), who: { i: s.pieces.indexOf(start.p), x: start.x, y: start.y }, key: false, gate: false, path: [] };
  let frontier = [init];
  const seen = new Set();
  let states = 0;
  for (let depth = 0; depth <= maxMoves; depth++) {
    const next = [];
    for (const st of frontier) {
      setLayout(st.layout);
      const home = s.pieces[st.who.i];
      s.gateOpen = st.gate;
      let cells = reach(s, home.c * P + st.who.x, home.r * P + st.who.y);
      // The switch opens the gates, and that can open up more of the map.
      if (!s.gateOpen && touches(s, cells, 'T')) {
        s.gateOpen = true;
        cells = reach(s, home.c * P + st.who.x, home.r * P + st.who.y);
      }
      const gate = s.gateOpen;
      const key = st.key || touches(s, cells, 'K');
      const ck = `${layoutKey()}|${key}|${gate}|${Math.min(...cells.map(([x, y]) => y * 1000 + x))}`;
      if (seen.has(ck)) continue;
      seen.add(ck);
      if (++states > maxStates) return null;
      if (touches(s, cells, 'E') && (key || !s.needsKey)) return { moves: depth, path: st.path };
      if (depth === maxMoves) continue;
      // The student waits somewhere in reach; then one piece moves.
      const tried = new Set();
      // Where the student waits matters only by which piece it is in and which pieces that
      // locks: one cell for each such group is enough.
      const groups = new Set();
      for (const [x, y] of cells) {
        const locked = new Set();
        for (const [cx, cy] of [[x, y], [x, y - 1], [x - 1, y], [x + 1, y], [x, y - 2], [x, y + 1], [x - 1, y - 1], [x + 1, y - 1]]) {
          const p = pieceAt(s, Math.floor(cx / P), Math.floor(cy / P));
          if (p) locked.add(p);
        }
        const host = pieceAt(s, Math.floor(x / P), Math.floor(y / P));
        const g = `${s.pieces.indexOf(host)}|${[...locked].map((p) => s.pieces.indexOf(p)).sort().join(',')}`;
        if (groups.has(g)) continue;
        groups.add(g);
        const who = { i: s.pieces.indexOf(host), x: x - host.c * P, y: y - host.r * P };
        for (let i = 0; i < n; i++) {
          const m = s.pieces[i];
          if (m.pin || locked.has(m)) continue;
          const add = (c, r, rot) => {
            const layout = st.layout.map((l, j) => (j === i ? [c, r, rot] : l));
            const tk = `${layout.join(';')}|${who.i},${who.x},${who.y}|${key}|${gate}`;
            if (tried.has(tk)) return;
            tried.add(tk);
            next.push({ layout, who, key, gate, path: [...st.path, { id: m.id, c, r, rot }] });
          };
          for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
            if (s.grid[r][c] || !canPlace(s, m, c, r)) continue;
            add(c, r, m.rot);
          }
          // A quarter turn where it lies.
          if (canTurn(m)) {
            const was = m.rot;
            setTurn(m, was + 1);
            if (canPlace(s, m, m.c, m.r)) add(m.c, m.r, m.rot);
            setTurn(m, was);
          }
        }
      }
    }
    frontier = next;
    if (!frontier.length) break;
  }
  return null;
}
