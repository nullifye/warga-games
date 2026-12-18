// The Atas view: the board seen from straight above, as 64 buttons (light on slow phones, and
// read out square by square). The same interface as the 3D view (scene3d.js), so main.js
// swaps one for the other:
//   setPosition(chess, move?)  draw the position; `move` (chess.js's) slides the piece there
//   setMarks({ selected, targets: [{ to, capture }], last: { from, to }, check })
//   setOrientation('w'|'b')     whose side is at the bottom
//   start() · stop() · dispose()
import { pieceSvg, PIECE_NAMES } from './pieces.js';
import { colourName } from './rules.js';

const FILES = 'abcdefgh';

export function createFlat(stage, { onSquare = () => {} } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'ct-flat';
  const grid = document.createElement('div');
  grid.className = 'ct-grid';
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', 'Papan catur');
  wrap.append(grid);
  stage.append(wrap);

  const cells = {};
  for (let r = 7; r >= 0; r--) {
    for (let f = 0; f < 8; f++) {
      const sq = FILES[f] + (r + 1);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ct-sq ${(r + f) % 2 ? 'light' : 'dark'}`;
      b.dataset.sq = sq;
      b.addEventListener('click', () => onSquare(sq));
      cells[sq] = b;
    }
  }
  let orientation = 'w';
  let pieces = {}; // square -> 'wp' etc.
  function layout() {
    const order = [];
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        const r = orientation === 'w' ? 7 - i : i, f = orientation === 'w' ? j : 7 - j;
        order.push(cells[FILES[f] + (r + 1)]);
      }
    }
    grid.replaceChildren(...order);
    for (const sq of Object.keys(cells)) drawSquare(sq);
  }
  layout();

  function label(sq) {
    const p = pieces[sq];
    return p ? `${sq}, ${PIECE_NAMES[p[1]]} ${colourName(p[0])}` : sq;
  }
  /** The piece on it, and the coordinates along the bottom row and the left column, as on a printed board. */
  function drawSquare(sq) {
    const p = pieces[sq];
    const f = FILES.indexOf(sq[0]), r = Number(sq[1]) - 1;
    const bottom = orientation === 'w' ? r === 0 : r === 7;
    const left = orientation === 'w' ? f === 0 : f === 7;
    cells[sq].innerHTML = (p ? pieceSvg(p[1], p[0], 'class="ct-piece"') : '')
      + (bottom ? `<i class="ct-coord f" aria-hidden="true">${sq[0]}</i>` : '')
      + (left ? `<i class="ct-coord r" aria-hidden="true">${sq[1]}</i>` : '');
    cells[sq].setAttribute('aria-label', label(sq));
  }

  function setPosition(chess, move = null) {
    const next = {};
    for (const row of chess.board()) for (const x of row) if (x) next[x.square] = x.color + x.type;
    const changed = new Set([...Object.keys(pieces), ...Object.keys(next)].filter((sq) => pieces[sq] !== next[sq]));
    pieces = next;
    for (const sq of changed) drawSquare(sq);
    // The piece moved slides from where it was (a FLIP: drawn at the end, started at the start).
    if (move && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const slide = [[move.from, move.to]];
      if (move.flags?.includes('k')) slide.push([`h${move.to[1]}`, `f${move.to[1]}`]);
      if (move.flags?.includes('q')) slide.push([`a${move.to[1]}`, `d${move.to[1]}`]);
      for (const [from, to] of slide) {
        const el = cells[to].querySelector('.ct-piece');
        if (!el) continue;
        const a = cells[from].getBoundingClientRect(), b = cells[to].getBoundingClientRect();
        el.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
      }
    }
  }

  function setMarks({ selected = null, targets = [], last = null, check = null } = {}) {
    for (const [sq, b] of Object.entries(cells)) {
      b.classList.toggle('sel', sq === selected);
      b.classList.toggle('last', !!last && (sq === last.from || sq === last.to));
      b.classList.toggle('check', sq === check);
      const t = targets.find((x) => x.to === sq);
      b.classList.toggle('dot', !!t && !t.capture);
      b.classList.toggle('ring', !!t && t.capture);
      b.setAttribute('aria-label', label(sq) + (t ? ', boleh gerak ke sini' : ''));
    }
  }

  function setOrientation(c) {
    if (c === orientation) return;
    orientation = c;
    layout();
  }

  return {
    kind: 'atas',
    setPosition, setMarks, setOrientation,
    start() {}, stop() {}, resetView() {}, get turned() { return false; },
    dispose() { wrap.remove(); },
  };
}
