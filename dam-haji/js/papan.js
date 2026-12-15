// Dam Haji's flat board, where the 3D one (js/scene.js) can't run (no WebGL): a wooden board of n×n squares, the pieces on it (each its own
// element, so a move can glide square to square), and the marks for your turn: the pieces that
// may move, the one chosen, where it may land, and the last move.
//
//   const papan = createPapan(el, { onTap(square) })
//   papan.render(state)              the board as `state` has it, at once
//   papan.mark({ movable, selected, targets, trail, last, cursor })
//   await papan.hop(from, to, cap)   one step of a move (cap: the piece jumped, or -1)
//   await papan.settle(move, promoted) captured pieces go, a new haji is crowned

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A haji: a second piece of the same kind, stacked on the first. */
function topPiece() {
  const top = document.createElement('div');
  top.className = 'dh-top';
  return top;
}

export function createPapan(el, { onTap }) {
  let n = 12;
  const pieces = new Map(); // square → element
  el.classList.add('dh-board');
  el.setAttribute('role', 'grid');
  el.setAttribute('aria-label', 'Papan dam');
  const marks = document.createElement('div');
  marks.className = 'dh-marks';
  const layer = document.createElement('div');
  layer.className = 'dh-pieces';
  el.replaceChildren(marks, layer);
  let cells = [];

  const place = (node, sq) => {
    node.style.translate = `${(sq % n) * 100}% ${Math.floor(sq / n) * 100}%`;
  };

  function makePiece(v, sq) {
    const p = document.createElement('div');
    p.className = `dh-piece ${v > 0 ? 'light' : 'dark'}`;
    if (Math.abs(v) === 2) { p.classList.add('haji'); p.append(topPiece()); }
    place(p, sq);
    return p;
  }

  function render(state) {
    n = state.n;
    el.style.setProperty('--n', n);
    // Only the dark squares are played on; each holds a mark (a dot, a ring) when needed.
    cells = [];
    const frag = document.createDocumentFragment();
    for (let sq = 0; sq < n * n; sq++) {
      const r = Math.floor(sq / n), c = sq % n;
      if ((r + c) % 2 !== 1) continue;
      const cell = document.createElement('div');
      cell.className = 'dh-cell';
      place(cell, sq);
      cells[sq] = cell;
      frag.append(cell);
    }
    marks.replaceChildren(frag);
    pieces.clear();
    layer.replaceChildren();
    state.board.forEach((v, sq) => {
      if (!v) return;
      const p = makePiece(v, sq);
      pieces.set(sq, p);
      layer.append(p);
    });
  }

  function mark({ movable = [], selected = -1, targets = [], trail = [], last = [], cursor = -1 } = {}) {
    const sets = { movable: new Set(movable), targets: new Set(targets), trail: new Set(trail), last: new Set(last) };
    cells.forEach((cell, sq) => {
      if (!cell) return;
      cell.classList.toggle('target', sets.targets.has(sq));
      cell.classList.toggle('trail', sets.trail.has(sq));
      cell.classList.toggle('last', sets.last.has(sq));
      cell.classList.toggle('cursor', sq === cursor);
    });
    for (const [sq, p] of pieces) {
      p.classList.toggle('movable', sets.movable.has(sq));
      p.classList.toggle('selected', sq === selected);
    }
  }

  /** One step of a move: the piece glides from `from` to `to`; the piece on `cap` is taken. */
  async function hop(from, to, cap = -1) {
    const p = pieces.get(from);
    if (!p) return;
    pieces.delete(from);
    pieces.set(to, p);
    const dist = Math.abs((to % n) - (from % n));
    const ms = reduced() ? 0 : 150 + 45 * dist;
    p.style.transitionDuration = `${ms}ms`;
    p.classList.add('moving');
    place(p, to);
    if (ms) await wait(ms);
    p.classList.remove('moving');
    const taken = pieces.get(cap);
    if (taken) taken.classList.add('taken');
  }

  /** The move is over: taken pieces fade out; a man on the far row is crowned. */
  async function settle(move, promoted) {
    const gone = move.caps.map((c) => pieces.get(c)).filter(Boolean);
    for (const c of move.caps) pieces.delete(c);
    for (const g of gone) g.classList.add('taken', 'gone');
    if (promoted) {
      const p = pieces.get(move.path[move.path.length - 1]);
      if (p) { p.classList.add('haji', 'crowned'); p.append(topPiece()); }
    }
    if (gone.length || promoted) await wait(reduced() ? 0 : 260);
    for (const g of gone) g.remove();
  }

  // A tap anywhere on the board finds its square, so a near miss on a small square still counts.
  el.addEventListener('click', (e) => {
    const box = el.getBoundingClientRect();
    const inner = el.clientWidth;
    const pad = (box.width - inner) / 2;
    const c = Math.floor(((e.clientX - box.left - pad) / inner) * n);
    const r = Math.floor(((e.clientY - box.top - pad) / inner) * n);
    if (r >= 0 && r < n && c >= 0 && c < n) onTap(r * n + c);
  });

  // The 3D board's other calls (js/scene.js), which the flat board doesn't need.
  const none = () => {};
  const screenOf = (sq) => {
    const box = marks.getBoundingClientRect();
    return { x: box.left + ((sq % n) + 0.5) * (box.width / n), y: box.top + (Math.floor(sq / n) + 0.5) * (box.height / n) };
  };
  return { render, mark, hop, settle, start: none, stop: none, refit: none, toggleView: none, resetView: none, screenOf, get n() { return n; } };
}
