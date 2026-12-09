// Cantum: the rules, with no drawing and no page. A level is a campus map torn into square
// pieces lying on a cutting mat, on a grid of slots. Each piece is P×P tiles, and each of its
// four edges is flat (f), a tab (t, sticking out) or a socket (s, cut in). Pieces are dragged
// from slot to slot; a tab must sit against a socket or an empty slot, never against a flat
// edge or another tab. Where a tab meets a socket the two pieces join, and the openings (o) on
// that edge become a way through; anywhere else an opening is a wall.
//
// The student walks, jumps and falls through the joined pieces in real time (step()), on the
// way to the lecture-hall door (E), which may need the student card (K) first. The piece the
// student is in can't be moved, and neither can a pinned one.
//
// Tiles: # wall · . air · o opening on the edge · S start · E door · K student card ·
// = plank (stood on from above, jumped through from below; ↓ drops through) · ^ spikes (back to
// the start) · L a lamp hanging from the top of this tile, swinging (it knocks the student back
// to the start). Lamps always hang down, whichever way their piece is turned.
// F a fan on the floor: it blows the student up the air above it (an updraft, up to 6 tiles).
// T a switch: touch it and every gate G in the level opens, for good. G a gate: wall till then.
// H where a ghost (hantu) starts: it wakes after a moment and drifts after the student, through
// walls and all; a touch sends the student back to the start (and the ghost back to H).

export const P = 8; // tiles per piece side
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // top, right, bottom, left (edge order)
export const PLAYER = { w: 0.7, h: 1.1 };
export const DT = 1 / 120;
const GRAVITY = 40;
const JUMP_V = 14.2; // a full jump rises about 2.5 tiles: two tiles up, or three across
const RUN = 5.5;
const MAX_FALL = 18;
const COYOTE = 0.08;
const BUFFER = 0.12;

/**
 * Whether two facing edges may lie side by side: a tab needs a socket opposite, in the same
 * place along the edge (at, bt: knob positions, see knobAt).
 */
export function fits(a, b, at = 0, bt = 0) {
  if (a === 't' && b !== 's') return false;
  if (b === 't' && a !== 's') return false;
  if (joins(a, b) && Math.abs(at - (P - bt)) > 1e-6) return false;
  return true;
}

const knobCache = new WeakMap();
/**
 * Where along edge d of a piece its tab or socket sits, in tiles from the edge's start going
 * clockwise: on the middle of that edge's openings (so the knob shows the way through), or the
 * middle of the edge if it has none. Facing edges run in opposite directions, so two knobs line
 * up when one's position is P minus the other's.
 */
export function knobAt(p, d) {
  let spots = knobCache.get(p.map);
  if (!spots) {
    spots = [0, 1, 2, 3].map((e) => {
      const at = [];
      for (let i = 1; i < P - 1; i++) {
        const [x, y] = [[i, 0], [P - 1, i], [P - 1 - i, P - 1], [0, P - 1 - i]][e];
        if (p.map[y][x] === 'o') at.push(i);
      }
      if (!at.length) return P / 2;
      return Math.min(P - 1.2, Math.max(1.2, (Math.min(...at) + Math.max(...at) + 1) / 2));
    });
    knobCache.set(p.map, spots);
  }
  return spots[d];
}

/** Whether two facing edges join (a way through). */
export const joins = (a, b) => (a === 't' && b === 's') || (a === 's' && b === 't');

/** Checks a level's data; throws on a mistake (used by the tests and when a level opens). */
export function checkLevel(level) {
  const ids = new Set();
  let starts = 0;
  let doors = 0;
  for (const p of level.pieces) {
    if (ids.has(p.id)) throw new Error(`${level.name}: two pieces called ${p.id}`);
    ids.add(p.id);
    if (p.map.length !== P || p.map.some((row) => row.length !== P)) throw new Error(`${level.name}/${p.id}: map must be ${P}×${P}`);
    if (!/^[tsf]{4}$/.test(p.edges)) throw new Error(`${level.name}/${p.id}: edges must be four of t, s, f`);
    for (let y = 0; y < P; y++) {
      for (let x = 0; x < P; x++) {
        const ch = p.map[y][x];
        if (!'#.oSEK=^LFTGH'.includes(ch)) throw new Error(`${level.name}/${p.id}: unknown tile ${ch}`);
        const edge = edgeOf(x, y);
        if (edge < 0 && ch === 'o') throw new Error(`${level.name}/${p.id}: opening inside the piece at ${x},${y}`);
        if (edge >= 0 && !'#o'.includes(ch)) throw new Error(`${level.name}/${p.id}: the border must be # or o (${x},${y})`);
        if (ch === 'o' && p.edges[edge] === 'f') throw new Error(`${level.name}/${p.id}: opening on a flat edge (${x},${y})`);
        if (ch === 'S') starts++;
        if (ch === 'E') doors++;
      }
    }
    const [c, r] = p.slot;
    if (c < 0 || r < 0 || c >= level.cols || r >= level.rows) throw new Error(`${level.name}/${p.id}: slot off the mat`);
  }
  if (starts !== 1 || doors !== 1) throw new Error(`${level.name}: needs one S and one E`);
  const s = createState(level);
  for (const p of s.pieces) {
    if (!canPlace(s, p, p.c, p.r)) throw new Error(`${level.name}/${p.id}: starts where it doesn't fit`);
  }
  return level;
}

/** Which edge a border tile is on (corners: none, they are always wall), or -1 inside. */
export function edgeOf(x, y) {
  const corner = (x === 0 || x === P - 1) && (y === 0 || y === P - 1);
  if (corner) return -1;
  if (y === 0) return 0;
  if (x === P - 1) return 1;
  if (y === P - 1) return 2;
  if (x === 0) return 3;
  return -1;
}

/** A fresh try at a level: every piece in its starting slot, the student at S. */
// ---------- turning ----------

const turnCache = new WeakMap();
/** A map turned `rot` quarter turns clockwise (the same array each time, for caches). */
export function turned(map, rot) {
  rot = ((rot % 4) + 4) % 4;
  if (!rot) return map;
  let all = turnCache.get(map);
  if (!all) turnCache.set(map, (all = [map]));
  if (!all[rot]) {
    const prev = turned(map, rot - 1);
    all[rot] = prev.map((_, y) => prev.map((__, x) => prev[P - 1 - x][y]).join(''));
  }
  return all[rot];
}

/** Edges (top, right, bottom, left) after `rot` quarter turns clockwise: the left edge goes on top. */
export function turnedEdges(edges, rot) {
  let e = edges;
  for (let i = 0; i < ((rot % 4) + 4) % 4; i++) e = e[3] + e.slice(0, 3);
  return e;
}

/** Sets a piece's turn (0–3): its map and edges follow. */
export function setTurn(p, rot) {
  p.rot = ((rot % 4) + 4) % 4;
  p.map = turned(p.base, p.rot);
  p.edges = turnedEdges(p.baseEdges, p.rot);
}

/** The start and the door never turn (nor does a pinned piece). */
export const canTurn = (p) => !p.pin && !p.base.some((row) => /[SE]/.test(row));

export function createState(level) {
  const pieces = level.pieces.map((p) => {
    const q = { ...p, base: p.map, baseEdges: p.edges, c: p.slot[0], r: p.slot[1], pin: Boolean(p.pin) };
    setTurn(q, p.rot || 0);
    return q;
  });
  const s = {
    level, cols: level.cols, rows: level.rows, pieces,
    grid: [],
    needsKey: pieces.some((p) => p.map.some((row) => row.includes('K'))),
    hasKey: false,
    gateOpen: false,
    won: false,
    t: 0,
    moves: 0,
    player: null,
  };
  rebuildGrid(s);
  s.player = spawn(s);
  s.ghosts = ghostStarts(s);
  s.calm = 0; // when the ghosts last went back to sleep
  return s;
}

// ---------- the ghost ----------

export const GHOST = { sleep: 2, speed: 1.6, r: 0.5 };

/**
 * Ghosts at their H tiles. A ghost belongs to the piece it is in, at a spot in that piece's own
 * (unturned) frame, so it goes wherever the piece goes, turns and all; x, y are where that is
 * on the mat now (syncGhosts).
 */
function ghostStarts(s) {
  const out = [];
  for (const p of s.pieces) {
    if (p.c == null) continue;
    p.base.forEach((row, y) => [...row].forEach((ch, x) => ch === 'H' && out.push({ p, bx: x + 0.5, by: y + 0.5, x: 0, y: 0, face: 1, to: null })));
  }
  for (const g of out) placeGhost(g);
  return out;
}

// A spot in a piece's own frame, turned clockwise `rot` times, and back.
const turnSpot = (x, y, rot) => { for (let i = 0; i < rot; i++) [x, y] = [P - y, x]; return [x, y]; };
const unturnSpot = (x, y, rot) => { for (let i = 0; i < rot; i++) [x, y] = [y, P - x]; return [x, y]; };

/** Sets the ghost's x, y from its piece (hidden while that piece is lifted off the mat). */
function placeGhost(g) {
  g.hidden = g.p.c == null;
  if (g.hidden) return;
  const [x, y] = turnSpot(g.bx, g.by, g.p.rot);
  g.x = g.p.c * P + x;
  g.y = g.p.r * P + y;
}

/** Re-homes the ghost in whichever piece it is now over (it has drifted across a join). */
function rehomeGhost(s, g) {
  const p = pieceAt(s, Math.floor(g.x / P), Math.floor(g.y / P));
  if (!p) return;
  [g.bx, g.by] = unturnSpot(g.x - p.c * P, g.y - p.r * P, p.rot);
  g.p = p;
}

/** Brings each ghost's x, y up to date with its piece (after a piece moves or turns). */
export function syncGhosts(s) {
  for (const g of s.ghosts ?? []) placeGhost(g);
}

/**
 * How many tile steps from each tile to the student, through open space only (not walls, closed
 * openings or closed gates): the ghost's map. -1 where the student can't be reached from.
 */
function ghostField(s, tx, ty) {
  const W = s.cols * P;
  const H = s.rows * P;
  const dist = new Int16Array(W * H).fill(-1);
  const open = (x, y) => x >= 0 && y >= 0 && x < W && y < H && tileAt(s, x, y) !== '#';
  if (!open(tx, ty)) return { W, H, dist };
  const q = [ty * W + tx];
  dist[q[0]] = 0;
  for (let i = 0; i < q.length; i++) {
    const k = q[i];
    const x = k % W;
    const y = (k - x) / W;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!open(nx, ny) || dist[ny * W + nx] >= 0) continue;
      dist[ny * W + nx] = dist[k] + 1;
      q.push(ny * W + nx);
    }
  }
  return { W, H, dist };
}

/** One step of a ghost: along the open tiles towards the student (it never goes through a wall). */
function moveGhost(s, g, field) {
  const at = (x, y) => (x < 0 || y < 0 || x >= field.W || y >= field.H ? -1 : field.dist[y * field.W + x]);
  const cx = Math.floor(g.x);
  const cy = Math.floor(g.y);
  const reached = g.to && Math.hypot(g.to[0] + 0.5 - g.x, g.to[1] + 0.5 - g.y) < GHOST.speed * DT * 1.5;
  if (!g.to || reached || at(g.to[0], g.to[1]) < 0) {
    // Next: the neighbouring open tile nearest the student (or this tile's middle).
    let best = null;
    let bestD = at(cx, cy) >= 0 ? at(cx, cy) : Infinity;
    for (const [dx, dy] of DIRS) {
      const d = at(cx + dx, cy + dy);
      if (d >= 0 && d < bestD) { bestD = d; best = [cx + dx, cy + dy]; }
    }
    g.to = best ?? (bestD < Infinity ? [cx, cy] : null);
    if (!g.to) {
      // No way through to the student: it drifts as near as its own open space allows, and
      // presses against the wall there.
      const pl = s.player;
      const far = (x, y) => Math.hypot(pl.x + PLAYER.w / 2 - (x + 0.5), pl.y + PLAYER.h / 2 - (y + 0.5));
      let nearD = far(cx, cy);
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= field.W || ny >= field.H || tileAt(s, nx, ny) === '#') continue;
        if (far(nx, ny) < nearD - 1e-6) { nearD = far(nx, ny); g.to = [nx, ny]; }
      }
    }
  }
  if (!g.to) return;
  const dx = g.to[0] + 0.5 - g.x;
  const dy = g.to[1] + 0.5 - g.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return;
  const step = Math.min(d, GHOST.speed * DT);
  g.x += (dx / d) * step;
  g.y += (dy / d) * step;
  if (Math.abs(dx) > 0.05) g.face = Math.sign(dx);
  rehomeGhost(s, g);
}

/**
 * Back to the start: the student at S, the ghosts at H, asleep again. Every piece must be on the
 * mat (S's piece lifted would put the student nowhere; a ghost's, lose the ghost): the game puts
 * a dragged piece back and calls this again.
 */
export function respawn(s) {
  s.player = spawn(s);
  s.ghosts = ghostStarts(s);
  s.ghostMap = null;
  s.calm = s.t;
}

/** Whether the ghosts are awake (they doze for a moment after each start). */
export const ghostsAwake = (s) => s.t - s.calm >= GHOST.sleep;

export function rebuildGrid(s) {
  s.grid = Array.from({ length: s.rows }, () => Array(s.cols).fill(null));
  for (const p of s.pieces) if (p.c != null) s.grid[p.r][p.c] = p;
}

/** Where S is now (its piece may have moved): the student stands there. */
export function spawnPoint(s) {
  for (const p of s.pieces) {
    for (let y = 0; y < P; y++) {
      const x = p.map[y].indexOf('S');
      if (x >= 0) return { x: p.c * P + x + (1 - PLAYER.w) / 2, y: p.r * P + y + 1 - PLAYER.h };
    }
  }
  return { x: 1, y: 1 };
}

function spawn(s) {
  const at = spawnPoint(s);
  return { x: at.x, y: at.y, vx: 0, vy: 0, onGround: true, face: 1, coyote: 0, buffer: 0, walk: 0, air: 0 };
}

export const pieceAt = (s, c, r) => (c < 0 || r < 0 || c >= s.cols || r >= s.rows ? null : s.grid[r][c]);

/**
 * The tile at world tile (tx, ty), as the student meets it: openings resolve to air or wall,
 * S, K (taken or not) and E count as air. Outside every piece is wall.
 */
export function tileAt(s, tx, ty) {
  const c = Math.floor(tx / P);
  const r = Math.floor(ty / P);
  const p = pieceAt(s, c, r);
  if (!p) return '#';
  const lx = tx - c * P;
  const ly = ty - r * P;
  const ch = p.map[ly][lx];
  if (ch === 'G') return s.gateOpen ? '.' : '#';
  if (ch === 'o') {
    const d = edgeOf(lx, ly);
    const n = pieceAt(s, c + DIRS[d][0], r + DIRS[d][1]);
    return n && joins(p.edges[d], n.edges[(d + 2) % 4]) ? '.' : '#';
  }
  return ch;
}

/** Whether `piece` may be put in slot (c, r): on the mat, the slot free, every edge fitting. */
export function canPlace(s, piece, c, r) {
  if (c < 0 || r < 0 || c >= s.cols || r >= s.rows) return false;
  const here = s.grid[r][c];
  if (here && here !== piece) return false;
  for (let d = 0; d < 4; d++) {
    const n = pieceAt(s, c + DIRS[d][0], r + DIRS[d][1]);
    if (!n || n === piece) continue;
    const o = (d + 2) % 4;
    if (!fits(piece.edges[d], n.edges[o], knobAt(piece, d), knobAt(n, o))) return false;
  }
  return true;
}

/**
 * The pieces the student is in or next to (they can't be moved). Next to: standing in a
 * piece's border tile, the neighbour across that edge counts too, or taking it away would
 * close the opening around the student.
 */
export function piecesUnderPlayer(s) {
  const pl = s.player;
  const out = new Set();
  const m = 0.95;
  const x0 = Math.floor((pl.x - m) / P);
  const x1 = Math.floor((pl.x + PLAYER.w + m) / P);
  const y0 = Math.floor((pl.y - m) / P);
  const y1 = Math.floor((pl.y + PLAYER.h + m) / P);
  for (let r = y0; r <= y1; r++) for (let c = x0; c <= x1; c++) {
    const p = pieceAt(s, c, r);
    if (p) out.add(p);
  }
  return out;
}

/** Why a piece can't be picked up ('pin', 'player'), or null if it can. */
export function lockReason(s, piece) {
  if (piece.pin) return 'pin';
  if (piecesUnderPlayer(s).has(piece)) return 'player';
  return null;
}

/** Moves a piece to slot (c, r) if it may go there; true if it moved. */
export function movePiece(s, piece, c, r) {
  if (lockReason(s, piece) || !canPlace(s, piece, c, r)) return false;
  if (piece.c === c && piece.r === r) return false;
  piece.c = c;
  piece.r = r;
  s.moves += 1;
  rebuildGrid(s);
  s.ghostMap = null;
  syncGhosts(s);
  return true;
}

/**
 * Turns a piece a quarter turn clockwise where it lies, if it may turn and still fits there;
 * true if it turned (one move).
 */
export function turnPiece(s, piece) {
  if (lockReason(s, piece) || !canTurn(piece) || piece.c == null) return false;
  const was = piece.rot;
  setTurn(piece, was + 1);
  if (!canPlace(s, piece, piece.c, piece.r)) {
    setTurn(piece, was);
    return false;
  }
  s.moves += 1;
  s.ghostMap = null;
  syncGhosts(s);
  return true;
}

// ---------- the student ----------

const solid = (ch) => ch === '#';

/** Is any solid tile in the box? (One-way planks are handled when landing.) */
function hitsSolid(s, x, y, w, h) {
  const x0 = Math.floor(x);
  const x1 = Math.floor(x + w - 1e-6);
  const y0 = Math.floor(y);
  const y1 = Math.floor(y + h - 1e-6);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (solid(tileAt(s, tx, ty))) return true;
  return false;
}

/** Tiles of a kind the box overlaps (for spikes, the card and the door). */
function touching(s, x, y, w, h, kind, inset = 0) {
  const x0 = Math.floor(x + inset);
  const x1 = Math.floor(x + w - inset - 1e-6);
  const y0 = Math.floor(y + inset);
  const y1 = Math.floor(y + h - 1e-6);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (tileAt(s, tx, ty) === kind) return { tx, ty };
  return null;
}

/** Standing on planks only (no wall under the feet): the student can drop down from here. */
export function onPlank(s, pl) {
  const ty = Math.round(pl.y + PLAYER.h);
  let plank = false;
  for (let tx = Math.floor(pl.x); tx <= Math.floor(pl.x + PLAYER.w - 1e-6); tx++) {
    const ch = tileAt(s, tx, ty);
    if (ch === '#') return false;
    if (ch === '=') plank = true;
  }
  return plank;
}

// ---------- swinging lamps ----------

export const LAMP = { rope: 2.6, swing: 1.0, speed: 2.4, r: 0.42 };
const lampCache = new WeakMap();

/** Where each lamp's bulb is now, in world tiles: [{ ax, ay (anchor), x, y (bulb) }]. */
export function lamps(s) {
  const out = [];
  for (const p of s.pieces) {
    if (p.c == null) continue;
    let spots = lampCache.get(p.map);
    if (!spots) {
      spots = [];
      p.map.forEach((row, y) => [...row].forEach((ch, x) => ch === 'L' && spots.push([x, y])));
      lampCache.set(p.map, spots);
    }
    for (const [lx, ly] of spots) {
      const ax = p.c * P + lx + 0.5;
      const ay = p.r * P + ly;
      const a = LAMP.swing * Math.sin(s.t * LAMP.speed + lx * 0.7);
      out.push({ ax, ay, x: ax + Math.sin(a) * LAMP.rope, y: ay + Math.cos(a) * LAMP.rope, a });
    }
  }
  return out;
}

// ---------- fans ----------

export const FAN = { reach: 6, lift: 75, top: -6.5 };

/** The air each fan blows up through: a Set of "x,y" world tiles (from the fan up, to a wall). */
export function updrafts(s) {
  // Asked for every physics step and every frame: worked out again only when the layout or the
  // gates change (the solver and reach.js move pieces about, so the key is the layout itself).
  const key = `${s.gateOpen}|${s.pieces.map((p) => `${p.c},${p.r},${p.rot}`).join(';')}`;
  if (s.draftMemo?.key === key) return s.draftMemo.out;
  const out = new Set();
  s.draftMemo = { key, out };
  for (const p of s.pieces) {
    if (p.c == null || !p.map.some((row) => row.includes('F'))) continue;
    p.map.forEach((row, ly) => [...row].forEach((ch, lx) => {
      if (ch !== 'F') return;
      const x = p.c * P + lx;
      for (let y = p.r * P + ly, n = 0; n <= FAN.reach; y--, n++) {
        const t = tileAt(s, x, y);
        if (t === '#' || t === '=') break;
        out.add(`${x},${y}`);
      }
    }));
  }
  return out;
}

function inDraft(drafts, x, y, w, h) {
  if (!drafts.size) return false;
  for (let ty = Math.floor(y); ty <= Math.floor(y + h - 1e-6); ty++) {
    for (let tx = Math.floor(x + 0.15); tx <= Math.floor(x + w - 0.15); tx++) if (drafts.has(`${tx},${ty}`)) return true;
  }
  return false;
}

function lampHits(s) {
  const pl = s.player;
  for (const l of lamps(s)) {
    const nx = Math.max(pl.x, Math.min(l.x, pl.x + PLAYER.w));
    const ny = Math.max(pl.y, Math.min(l.y, pl.y + PLAYER.h));
    if ((nx - l.x) ** 2 + (ny - l.y) ** 2 < (LAMP.r * 0.85) ** 2) return l;
  }
  return null;
}

/**
 * One fixed step of DT. input: { left, right, down, jump (held), jumpPressed (just pressed) }.
 * Returns events: jump, land, drop, key, gate, locked, spike, lamp, ghost, win.
 */
export function step(s, input) {
  const ev = [];
  if (s.won) return ev;
  s.t += DT;
  const pl = s.player;
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  pl.vx = dir * RUN;
  if (dir) pl.face = dir;
  pl.walk = dir && pl.onGround ? pl.walk + DT : 0;

  // Down, standing on a plank: drop through it (planks are one-way, so this is the only way down).
  pl.drop = Math.max(0, (pl.drop || 0) - DT);
  if (input.down && pl.onGround && !pl.drop && onPlank(s, pl)) {
    pl.drop = 0.25;
    pl.onGround = false;
    pl.coyote = 0;
    pl.vy = Math.max(pl.vy, 2);
    ev.push({ type: 'drop' });
  }
  pl.coyote = pl.onGround ? COYOTE : Math.max(0, pl.coyote - DT);
  pl.buffer = input.jumpPressed ? BUFFER : Math.max(0, pl.buffer - DT);
  if (pl.buffer > 0 && pl.coyote > 0) {
    pl.vy = -JUMP_V;
    pl.onGround = false;
    pl.coyote = 0;
    pl.buffer = 0;
    ev.push({ type: 'jump' });
  }
  // Let go early for a smaller hop.
  if (!input.jump && pl.vy < -6) pl.vy = -6;
  pl.vy = Math.min(MAX_FALL, pl.vy + GRAVITY * DT);
  // Over a fan: blown up, to a hover at the top of its air.
  pl.blown = inDraft(updrafts(s), pl.x, pl.y, PLAYER.w, PLAYER.h);
  if (pl.blown) pl.vy = Math.max(FAN.top, pl.vy - FAN.lift * DT);

  // Across, then up or down, a tile edge at a time.
  const nx = pl.x + pl.vx * DT;
  if (!hitsSolid(s, nx, pl.y, PLAYER.w, PLAYER.h)) pl.x = nx;
  else if (pl.vx > 0) pl.x = Math.floor(nx + PLAYER.w) - PLAYER.w - 1e-4;
  else if (pl.vx < 0) pl.x = Math.floor(nx) + 1 + 1e-4;

  const was = pl.onGround;
  const ny = pl.y + pl.vy * DT;
  pl.onGround = false;
  if (pl.vy > 0) {
    const footBefore = pl.y + PLAYER.h;
    const foot = ny + PLAYER.h;
    let landAt = null;
    if (hitsSolid(s, pl.x, ny, PLAYER.w, PLAYER.h)) landAt = Math.floor(foot);
    else {
      // A plank catches the feet only if they were above it a moment ago.
      const ty = Math.floor(foot);
      if (ty > Math.floor(footBefore - 1e-6) || Math.abs(footBefore - ty) < 1e-6) {
        for (let tx = Math.floor(pl.x); tx <= Math.floor(pl.x + PLAYER.w - 1e-6); tx++) {
          if (!pl.drop && tileAt(s, tx, ty) === '=' && footBefore <= ty + 1e-6) landAt = ty;
        }
      }
    }
    if (landAt != null) {
      pl.y = landAt - PLAYER.h;
      pl.vy = 0;
      pl.onGround = true;
      if (!was) ev.push({ type: 'land', plank: onPlank(s, pl) });
    } else pl.y = ny;
  } else if (pl.vy < 0) {
    if (hitsSolid(s, pl.x, ny, PLAYER.w, PLAYER.h)) {
      pl.y = Math.floor(ny) + 1 + 1e-4;
      pl.vy = 0;
    } else pl.y = ny;
  }
  // Standing still on the ground: is the ground still there? (A piece may have gone.)
  if (pl.vy === 0 && !pl.onGround) {
    const below = pl.y + PLAYER.h + 0.01;
    if (hitsSolid(s, pl.x, below - 0.02, PLAYER.w, 0.03) || (!pl.drop && touching(s, pl.x, below - 0.02, PLAYER.w, 0.03, '='))) pl.onGround = true;
  }
  pl.air = pl.onGround ? 0 : pl.air + DT;

  if (touching(s, pl.x, pl.y + PLAYER.h * 0.45, PLAYER.w, PLAYER.h * 0.55, '^', 0.12)) {
    ev.push({ type: 'spike', x: pl.x + PLAYER.w / 2, y: pl.y + PLAYER.h / 2 });
    respawn(s);
    return ev;
  }
  const hit = lampHits(s);
  if (hit) {
    ev.push({ type: 'lamp', x: hit.x, y: hit.y });
    respawn(s);
    return ev;
  }
  // The ghosts float after the student, but only through the map's open space: within their
  // room, and into the next one only where the pieces are joined.
  if (!s.noGhost && s.ghosts.length) {
    syncGhosts(s);
    const cx = pl.x + PLAYER.w / 2;
    const cy = pl.y + PLAYER.h / 2;
    if (ghostsAwake(s)) {
      // The way to the student, worked out again a few times a second.
      if (!s.ghostMap || s.t - s.ghostMap.t > 0.2) s.ghostMap = { t: s.t, ...ghostField(s, Math.floor(cx), Math.floor(cy)) };
      for (const g of s.ghosts) if (!g.hidden) moveGhost(s, g, s.ghostMap);
    }
    for (const g of s.ghosts) {
      if (g.hidden || !ghostsAwake(s) || Math.hypot(cx - g.x, cy - g.y) >= GHOST.r + 0.3) continue;
      ev.push({ type: 'ghost', x: g.x, y: g.y });
      respawn(s);
      return ev;
    }
  }
  if (!s.gateOpen && touching(s, pl.x, pl.y, PLAYER.w, PLAYER.h, 'T')) {
    s.gateOpen = true;
    ev.push({ type: 'gate' });
  }
  if (!s.hasKey && touching(s, pl.x, pl.y, PLAYER.w, PLAYER.h, 'K')) {
    s.hasKey = true;
    ev.push({ type: 'key' });
  }
  if (touching(s, pl.x, pl.y, PLAYER.w, PLAYER.h, 'E', 0.15)) {
    if (s.needsKey && !s.hasKey) {
      if (!s.lockedShown) ev.push({ type: 'locked' });
      s.lockedShown = true;
    } else {
      s.won = true;
      ev.push({ type: 'win' });
    }
  } else s.lockedShown = false;
  return ev;
}

/** What a level's points are worth through a run: ×1 at level 1, a quarter more each level, ×3 at 9. */
export const levelX = (n) => 1 + Math.max(0, n) / 4;

/**
 * Points for level n (0-based): 400 for reaching the door, up to 300 for speed (−4 a second) and
 * up to 300 for few moves (−15 a move: the layout is shuffled afresh, so there's no fixed par to
 * beat), all × levelX(n). Later levels are bigger and harder, so worth more: playing level 1 over
 * and over isn't the way up the board. Then × 0.85 for each hint (Petunjuk) taken on it, as in
 * Sudoku. (A level done by Tunjuk jalan earns nothing: main.js.)
 */
export function levelPoints(seconds, moves, n = 0, hints = 0) {
  const speed = Math.max(0, Math.round(300 - 4 * seconds));
  const tidy = Math.max(0, 300 - 15 * moves);
  return Math.round((400 + speed + tidy) * levelX(n) * HINT_COST ** hints);
}

/** What's left of a level's points after each hint. */
export const HINT_COST = 0.85;

/** The most one level can earn (at once, no moves); a whole run of 9: 18,000. */
export const MAX_LEVEL = (n) => levelPoints(0, 0, n);
/** The hub's limits for a round (arked_games: README, tested against the levels). */
export const BOARD_LIMITS = { maxPoints: 20000, maxPerSec: 500 };

// ---------- a fresh shuffle each time ----------

/**
 * A copy of `level` with its pieces shuffled at random: `steps` random legal moves (drags, and
 * turns of a piece that fits every way round where it lies) away from the layout in the level,
 * which is solvable. Every one of those moves can be undone from the start, with the student
 * standing at S (pieces near S and pinned ones never move), so the shuffle always has a
 * solution. Also returns the moves that undo it, for the tests, and `goal`: where each piece
 * was before the shuffle ({ id: [c, r, rot] }), which the hints (plan.js) steer towards.
 */
export function shuffleLevel(level, rand = Math.random, steps = 60) {
  const s = createState(level);
  const sp = s.player;
  const m = 0.95;
  const near = new Set(); // slots the student at S keeps still
  for (let r = Math.floor((sp.y - m) / P); r <= Math.floor((sp.y + PLAYER.h + m) / P); r++) {
    for (let c = Math.floor((sp.x - m) / P); c <= Math.floor((sp.x + PLAYER.w + m) / P); c++) near.add(`${c},${r}`);
  }
  const free = (p) => !p.pin && !near.has(`${p.c},${p.r}`) && !p.map.some((row) => row.includes('S'));
  const fitsAllWays = (p) => {
    if (!canTurn(p)) return false;
    const was = p.rot;
    let ok = true;
    for (let k = 1; k < 4 && ok; k++) {
      setTurn(p, was + k);
      ok = canPlace(s, p, p.c, p.r);
    }
    setTurn(p, was);
    return ok;
  };
  const undo = [];
  let last = null;
  for (let n = 0; n < steps; n++) {
    const opts = [];
    for (const p of s.pieces) {
      if (!free(p)) continue;
      for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
        if (s.grid[r][c] || near.has(`${c},${r}`) || !canPlace(s, p, c, r)) continue;
        if (last && last.p === p && last.c === c && last.r === r) continue; // not straight back
        opts.push({ p, c, r });
      }
      if (fitsAllWays(p)) for (let k = 0; k < 4; k++) opts.push({ p, turn: true }); // turns, often
    }
    if (!opts.length) break;
    const o = opts[Math.floor(rand() * opts.length)];
    if (o.turn) {
      setTurn(o.p, o.p.rot + 1);
      undo.unshift({ id: o.p.id, turns: 3 });
      last = null;
    } else {
      undo.unshift({ id: o.p.id, c: o.p.c, r: o.p.r });
      last = { p: o.p, c: o.p.c, r: o.p.r };
      o.p.c = o.c;
      o.p.r = o.r;
      rebuildGrid(s);
    }
  }
  const byId = new Map(s.pieces.map((p) => [p.id, p]));
  return {
    ...level,
    pieces: level.pieces.map((p) => {
      const q = byId.get(p.id);
      return { ...p, slot: [q.c, q.r], rot: q.rot };
    }),
    undo,
    goal: Object.fromEntries(level.pieces.map((p) => [p.id, [p.slot[0], p.slot[1], p.rot || 0]])),
  };
}
