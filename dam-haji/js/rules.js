// Dam Haji rules and AI. Pure functions on plain state, so they are unit-tested
// (tests/rules.test.mjs) and js/papan.js only draws what a move did.
//
// Rules (https://gamedama.com/dam-haji/):
//   * 12×12 board (also 8×8 and 10×10, same rules); play on the dark squares. Each side starts with
//     its first n/2 − 1 rows full: 30 men a side on 12×12, 20 on 10×10, 12 on 8×8.
//   * A man (buah) moves one square diagonally forward, and captures diagonally forward only, by
//     jumping an enemy piece next to it onto the empty square beyond.
//   * Capturing is compulsory. After a capture the same piece goes on capturing while it can;
//     the longest chain is not required: any capture may be chosen.
//   * A man that ends its move on the far row becomes a haji (king). The haji flies: any distance
//     along a diagonal, forwards or back, and captures from afar (the one enemy piece on its line,
//     landing on any empty square beyond it).
//   * Within one move a piece is captured once; captured pieces stay on the board, in the way,
//     until the move ends.
//   * A side that can't move (no pieces, or all blocked) loses.
// The page says draw rules are simplified online; here 25 moves a side in a row with only hajis
// moving and nothing captured (DRAW_QUIET plies) is a draw. Men only go forward, so a game ends.
//
// State: { n, board, turn, quiet, plies, over, winner }. board[r * n + c], row 0 at the top:
//   0 empty · 1 / 2 the player's man / haji (light, from the bottom, moving up)
//   −1 / −2 the AI's (or the second player's) man / haji (dark, from the top, moving down).
// A move: { from, path: [landing squares], caps: [captured squares] }; path ends on its `to`.

export const PLAYER = 1;
export const AI = -1;
export const SIZES = [8, 10, 12];
export const DRAW_QUIET = 50;
export const MAN = 100;
export const HAJI = 320;

/** Points for a win: the level's maximum on 12×12, scaled for smaller boards (shorter games). */
export const SIZE_FACTOR = { 8: 0.6, 10: 0.8, 12: 1 };
export const LEVELS = {
  mudah: { name: 'Mudah', max: 150 },
  sederhana: { name: 'Sederhana', max: 400 },
  susah: { name: 'Susah', max: 800 },
  pakar: { name: 'Pakar', max: 1500 },
};

export const rowsFor = (n) => n / 2 - 1;
export const startCount = (n) => rowsFor(n) * (n / 2);
export const isDark = (r, c) => (r + c) % 2 === 1;
/** The row a side's men are promoted on. */
export const farRow = (side, n) => (side === PLAYER ? 0 : n - 1);

export function newGame(n = 12, turn = PLAYER) {
  if (!SIZES.includes(n)) n = 12;
  const board = Array(n * n).fill(0);
  const rows = rowsFor(n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!isDark(r, c)) continue;
      if (r < rows) board[r * n + c] = AI;
      else if (r >= n - rows) board[r * n + c] = PLAYER;
    }
  }
  return { n, board, turn, quiet: 0, plies: 0, over: false, winner: 0 };
}

export const clone = (s) => ({ ...s, board: s.board.slice() });

const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

/** Every complete capture sequence for the piece on `from` (empty when it can't capture). */
function captureSeqs(b, n, from, out) {
  const piece = b[from];
  const side = Math.sign(piece);
  const haji = Math.abs(piece) === 2;
  const fwd = side === PLAYER ? -1 : 1;
  const dirs = haji ? DIRS : [[fwd, -1], [fwd, 1]];
  const path = [];
  const caps = [];
  b[from] = 0; // lifted: its own square counts as empty while it jumps
  const visit = (sq) => {
    const r0 = (sq / n) | 0, c0 = sq % n;
    let extended = false;
    for (const [dr, dc] of dirs) {
      let r = r0 + dr, c = c0 + dc;
      if (haji) while (r >= 0 && r < n && c >= 0 && c < n && b[r * n + c] === 0) { r += dr; c += dc; }
      if (r < 0 || r >= n || c < 0 || c >= n) continue;
      const enemy = r * n + c;
      if (Math.sign(b[enemy]) !== -side || caps.includes(enemy)) continue;
      r += dr; c += dc;
      while (r >= 0 && r < n && c >= 0 && c < n && b[r * n + c] === 0) {
        const land = r * n + c;
        extended = true;
        path.push(land);
        caps.push(enemy);
        // A man on the far row stops there (it can only capture forward) and is promoted.
        visit(land);
        path.pop();
        caps.pop();
        if (!haji) break;
        r += dr; c += dc;
      }
    }
    if (!extended && caps.length) out.push({ from, path: path.slice(), caps: caps.slice() });
  };
  visit(from);
  b[from] = piece;
}

/** Legal moves for `side` on board `b`: only captures when there are any. */
export function movesOn(b, n, side) {
  const caps = [];
  for (let i = 0; i < b.length; i++) if (Math.sign(b[i]) === side) captureSeqs(b, n, i, caps);
  if (caps.length) return caps;
  const out = [];
  const fwd = side === PLAYER ? -1 : 1;
  for (let i = 0; i < b.length; i++) {
    if (Math.sign(b[i]) !== side) continue;
    const r0 = (i / n) | 0, c0 = i % n;
    if (Math.abs(b[i]) === 1) {
      for (const dc of [-1, 1]) {
        const r = r0 + fwd, c = c0 + dc;
        if (r >= 0 && r < n && c >= 0 && c < n && b[r * n + c] === 0) out.push({ from: i, path: [r * n + c], caps: [] });
      }
    } else {
      for (const [dr, dc] of DIRS) {
        let r = r0 + dr, c = c0 + dc;
        while (r >= 0 && r < n && c >= 0 && c < n && b[r * n + c] === 0) {
          out.push({ from: i, path: [r * n + c], caps: [] });
          r += dr; c += dc;
        }
      }
    }
  }
  return out;
}

export const legalMoves = (s, side = s.turn) => (s.over ? [] : movesOn(s.board, s.n, side));
export const moveTo = (m) => m.path[m.path.length - 1];
export const sameMove = (a, b) => a.from === b.from && a.path.length === b.path.length && a.path.every((p, i) => p === b.path[i]);

/** Makes a move on a bare board; returns what `undo` needs. */
function make(b, n, m) {
  const piece = b[m.from];
  const to = moveTo(m);
  const taken = m.caps.map((c) => b[c]);
  b[m.from] = 0;
  for (const c of m.caps) b[c] = 0;
  const side = Math.sign(piece);
  const promoted = Math.abs(piece) === 1 && ((to / n) | 0) === farRow(side, n);
  b[to] = promoted ? piece * 2 : piece;
  return { piece, taken, promoted };
}

function undo(b, m, u) {
  b[moveTo(m)] = 0;
  m.caps.forEach((c, i) => { b[c] = u.taken[i]; });
  b[m.from] = u.piece;
}

/**
 * Plays `m` for the side to move, changing `s`; ends the game when the next side can't move or
 * the quiet count reaches DRAW_QUIET. Returns { promoted, captured }.
 */
export function play(s, m) {
  const { piece, promoted } = make(s.board, s.n, m);
  s.quiet = m.caps.length || Math.abs(piece) === 1 ? 0 : s.quiet + 1;
  s.plies++;
  s.turn = -s.turn;
  if (!movesOn(s.board, s.n, s.turn).length) {
    s.over = true;
    s.winner = -s.turn;
  } else if (s.quiet >= DRAW_QUIET) {
    s.over = true;
    s.winner = 0;
  }
  return { promoted, captured: m.caps.length };
}

/** Pieces left a side: { men, hajis, total }. */
export function countPieces(s, side) {
  let men = 0, hajis = 0;
  for (const v of s.board) {
    if (Math.sign(v) !== side) continue;
    if (Math.abs(v) === 2) hajis++;
    else men++;
  }
  return { men, hajis, total: men + hajis };
}

// ---------- AI ----------

const WIN = 1e6;

/** How good board `b` is for `side` (higher is better). */
export function evaluate(b, n, side) {
  let score = 0;
  let mine = 0, theirs = 0;
  const mid = (n - 1) / 2;
  for (let i = 0; i < b.length; i++) {
    const v = b[i];
    if (!v) continue;
    const s = Math.sign(v);
    const r = (i / n) | 0, c = i % n;
    let value;
    if (Math.abs(v) === 2) value = HAJI;
    else {
      const advance = s === PLAYER ? n - 1 - r : r; // rows from its own back row
      value = MAN + advance * 3 + (advance === 0 ? 8 : 0); // the back row guards against hajis
      if (advance >= n - 3) value += 10; // close to promotion
    }
    value += 4 - Math.min(4, Math.abs(c - mid)); // the middle is worth a little more
    if (s === side) { score += value; mine++; } else { score -= value; theirs++; }
  }
  // Ahead, trade down: the same lead counts for more with fewer pieces on the board.
  if (mine !== theirs) score += Math.sign(mine - theirs) * Math.round(400 / (mine + theirs + 4));
  return score;
}

const QUIESCE = 10; // extra plies searched while captures are forced

class Timeout extends Error {}

function negamax(b, n, side, depth, alpha, beta, ply, quiet, ctx) {
  if ((++ctx.nodes & 1023) === 0 && ctx.deadline && ctx.now() > ctx.deadline) throw new Timeout();
  const moves = movesOn(b, n, side);
  if (!moves.length) return -WIN + ply;
  if (quiet >= DRAW_QUIET) return 0;
  const forced = moves[0].caps.length > 0;
  if (depth <= 0 && (!forced || depth <= -QUIESCE)) return evaluate(b, n, side);
  if (forced) moves.sort((a, c) => c.caps.length - a.caps.length);
  let best = -Infinity;
  for (const m of moves) {
    const u = make(b, n, m);
    const q = m.caps.length || Math.abs(u.piece) === 1 ? 0 : quiet + 1;
    const v = -negamax(b, n, -side, depth - 1, -beta, -alpha, ply + 1, q, ctx);
    undo(b, m, u);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

/** Each root move with its exact value `depth` plies deep, best first. */
function rankMoves(s, moves, depth, ctx) {
  const b = s.board.slice();
  return moves.map((m) => {
    const u = make(b, s.n, m);
    const q = m.caps.length || Math.abs(u.piece) === 1 ? 0 : s.quiet + 1;
    const value = -negamax(b, s.n, -s.turn, depth - 1, -Infinity, Infinity, 1, q, ctx);
    undo(b, m, u);
    return { m, value };
  }).sort((a, c) => c.value - a.value);
}

/** The best root move `depth` plies deep (ties go to the first, so shuffle `moves`). */
function bestMove(s, moves, depth, ctx) {
  const b = s.board.slice();
  let best = null, alpha = -Infinity;
  for (const m of moves) {
    const u = make(b, s.n, m);
    const q = m.caps.length || Math.abs(u.piece) === 1 ? 0 : s.quiet + 1;
    const v = -negamax(b, s.n, -s.turn, depth - 1, -Infinity, -alpha, 1, q, ctx);
    undo(b, m, u);
    if (!best || v > alpha) { best = m; alpha = v; }
  }
  return { m: best, value: alpha };
}

function shuffle(list, random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** How each level plays: `depth` plies; `near` picks at random within that much of the best. */
export const AI_PLAY = {
  mudah: { depth: 1, near: 40, wild: 0.35 },
  sederhana: { depth: 3, near: 12 },
  susah: { maxDepth: 5, ms: 1200 },
  pakar: { maxDepth: 12, ms: 1100 },
};

/**
 * The move for the side to move at `level`. Mudah looks one move ahead (with forced captures
 * played out) and sometimes plays at random; Sederhana 3 plies; Susah 5; Pakar deepens until
 * `ms` is spent (Susah too stops there, on a slow phone). Ties are broken at random, so the same player moves don't replay the same game.
 * `random` and `now` are injectable for tests.
 */
export function chooseMove(s, level = 'mudah', random = Math.random, now = Date.now) {
  const moves = legalMoves(s);
  if (moves.length <= 1) return moves[0] ?? null;
  const cfg = AI_PLAY[level] ?? AI_PLAY.mudah;
  const ctx = { nodes: 0, deadline: 0, now };
  if (cfg.wild && random() < cfg.wild) return moves[Math.floor(random() * moves.length)];
  if (cfg.near != null) {
    const ranked = rankMoves(s, shuffle(moves, random), cfg.depth, ctx);
    const close = ranked.filter((x) => x.value >= ranked[0].value - cfg.near);
    return close[Math.floor(random() * close.length)].m;
  }
  // Susah and Pakar: iterative deepening, the last depth finished within the time wins; its best
  // move is searched first at the next depth. Susah stops at 5 plies (on a laptop it takes
  // 50 ms a move, at most 300); Pakar goes on until its time is spent.
  ctx.deadline = now() + cfg.ms;
  let order = shuffle(moves, random);
  let best = order[0];
  for (let depth = 1; depth <= cfg.maxDepth; depth++) {
    try {
      const found = bestMove(s, order, depth, ctx);
      best = found.m;
      if (Math.abs(found.value) > WIN / 2) break; // a forced win or loss: no need to look further
      order = [best, ...order.filter((m) => m !== best)];
    } catch (err) {
      if (err instanceof Timeout) break;
      throw err;
    }
  }
  return best;
}

/**
 * Points for a finished game against the AI: nothing unless the player won; a win earns 55–100%
 * of the level's maximum (scaled by board size), more for more of the player's pieces left.
 */
export function roundPoints(s, level) {
  if (!s.over || s.winner !== PLAYER) return 0;
  const max = (LEVELS[level] ?? LEVELS.mudah).max * (SIZE_FACTOR[s.n] ?? 1);
  const left = countPieces(s, PLAYER).total / startCount(s.n);
  return Math.max(1, Math.round(max * (0.55 + 0.45 * Math.min(1, left))));
}

/** A saved game, back to a state (null when it doesn't make sense). */
export function restore(saved) {
  const n = saved?.n;
  if (!SIZES.includes(n) || !Array.isArray(saved.board) || saved.board.length !== n * n) return null;
  if (!saved.board.every((v) => [0, 1, 2, -1, -2].includes(v))) return null;
  const s = {
    n,
    board: saved.board.slice(),
    turn: saved.turn === AI ? AI : PLAYER,
    quiet: Number.isInteger(saved.quiet) ? saved.quiet : 0,
    plies: Number.isInteger(saved.plies) ? saved.plies : 0,
    over: false,
    winner: 0,
  };
  return legalMoves(s).length ? s : null;
}
