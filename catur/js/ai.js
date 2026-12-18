// Catur's AI: its own small engine, apart from chess.js (which is the authority on the moves
// played). chess.js builds a FEN for every move it lists, too slow to search with on a phone, so
// this file has a compact 0x88 move generator (checked against the standard perft counts in
// tests/ai.test.mjs), an evaluation from material and piece-square tables, and a negamax search
// with alpha-beta, capture ordering and a quiescence search. It runs in a Web Worker
// (ai-worker.js), so the page never freezes while it thinks.
//
//   chooseMove(fen, level, { rng, timeMs }) -> { from: 'e2', to: 'e4', promotion?: 'q' } | null

// Pieces: 1 pawn, 2 knight, 3 bishop, 4 rook, 5 queen, 6 king; black ones have 8 added.
const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6, BLACK = 8;
const LETTER = ['', 'p', 'n', 'b', 'r', 'q', 'k'];
const FROM_LETTER = { p: P, n: N, b: B, r: R, q: Q, k: K };
// 0x88: square = rank * 16 + file, rank 0 being rank 1 (White's home row).
const sqName = (s) => 'abcdefgh'[s & 7] + ((s >> 4) + 1);
const sqFrom = (name) => (Number(name[1]) - 1) * 16 + 'abcdefgh'.indexOf(name[0]);
const onBoard = (s) => (s & 0x88) === 0;

const KNIGHT = [33, 31, 18, 14, -33, -31, -18, -14];
const KING = [1, -1, 16, -16, 17, 15, -17, -15];
const DIAG = [17, 15, -17, -15];
const ORTHO = [1, -1, 16, -16];
// Castling rights: 1 White short, 2 White long, 4 Black short, 8 Black long. A move from or to
// one of these squares takes rights away.
const KEEP = new Array(128).fill(15);
KEEP[0x00] = 15 & ~2; KEEP[0x07] = 15 & ~1; KEEP[0x04] = 15 & ~3;
KEEP[0x70] = 15 & ~8; KEEP[0x77] = 15 & ~4; KEEP[0x74] = 15 & ~12;

const VALUE = [0, 100, 320, 330, 500, 900, 0];
// Piece-square tables (the "simplified evaluation function"), from White's side, rank 8 first.
const PST = {
  [P]: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [N]: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [B]: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [R]: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [Q]: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  [K]: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
};
// The king in the endgame: to the middle.
const KING_END = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];

const MATE = 100000;

/** A position the engine can play moves on and take them back. */
export class Position {
  constructor(fen) {
    const [placement, side, castling, ep] = fen.trim().split(/\s+/);
    this.board = new Int8Array(128);
    this.king = [0, 0]; // [white, black]
    const rows = placement.split('/');
    for (let i = 0; i < 8; i++) {
      let f = 0;
      for (const ch of rows[i]) {
        if (/\d/.test(ch)) { f += Number(ch); continue; }
        const type = FROM_LETTER[ch.toLowerCase()];
        const piece = type | (ch === ch.toLowerCase() ? BLACK : 0);
        const s = (7 - i) * 16 + f;
        this.board[s] = piece;
        if (type === K) this.king[piece & BLACK ? 1 : 0] = s;
        f++;
      }
    }
    this.side = side === 'b' ? BLACK : 0;
    this.castling = (castling.includes('K') ? 1 : 0) | (castling.includes('Q') ? 2 : 0) | (castling.includes('k') ? 4 : 0) | (castling.includes('q') ? 8 : 0);
    this.ep = ep && ep !== '-' ? sqFrom(ep) : -1;
    this.undo = [];
  }

  /** Is square `s` attacked by the side `by` (0 White, 8 Black)? */
  attacked(s, by) {
    const b = this.board;
    // Pawns: a White pawn attacks up the board, so it sits below the square.
    const pawn = P | by;
    const down = by ? 16 : -16;
    for (const d of [down - 1, down + 1]) { const t = s + d; if (onBoard(t) && b[t] === pawn) return true; }
    for (const d of KNIGHT) { const t = s + d; if (onBoard(t) && b[t] === (N | by)) return true; }
    for (const d of KING) { const t = s + d; if (onBoard(t) && b[t] === (K | by)) return true; }
    for (const d of DIAG) {
      for (let t = s + d; onBoard(t); t += d) {
        const x = b[t];
        if (!x) continue;
        if (x === (B | by) || x === (Q | by)) return true;
        break;
      }
    }
    for (const d of ORTHO) {
      for (let t = s + d; onBoard(t); t += d) {
        const x = b[t];
        if (!x) continue;
        if (x === (R | by) || x === (Q | by)) return true;
        break;
      }
    }
    return false;
  }

  inCheck(side = this.side) { return this.attacked(this.king[side ? 1 : 0], side ^ BLACK); }

  /** Every move the side to move could make, before checking it leaves its king safe. */
  pseudoMoves(capturesOnly = false) {
    const b = this.board, us = this.side, them = us ^ BLACK, out = [];
    const add = (from, to, flags = 0, promo = 0) => out.push({ from, to, piece: b[from], captured: flags & 1 ? (P | them) : b[to], flags, promo });
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const piece = b[s];
      if (!piece || (piece & BLACK) !== us) continue;
      const type = piece & 7;
      if (type === P) {
        const up = us ? -16 : 16;
        const startRank = us ? 6 : 1, lastRank = us ? 0 : 7;
        const one = s + up;
        const promote = (from, to) => { for (const pr of [Q, R, B, N]) add(from, to, 0, pr); };
        if (!capturesOnly && onBoard(one) && !b[one]) {
          if (one >> 4 === lastRank) promote(s, one);
          else {
            add(s, one);
            const two = one + up;
            if (s >> 4 === startRank && !b[two]) add(s, two, 4);
          }
        }
        for (const d of [up - 1, up + 1]) {
          const t = s + d;
          if (!onBoard(t)) continue;
          if (b[t] && (b[t] & BLACK) === them) {
            if (t >> 4 === lastRank) promote(s, t);
            else add(s, t);
          } else if (t === this.ep) add(s, t, 1);
        }
        if (capturesOnly && onBoard(one) && !b[one] && one >> 4 === lastRank) add(s, one, 0, Q); // a queening counts as noisy
        continue;
      }
      const steps = type === N ? KNIGHT : type === K ? KING : type === B ? DIAG : type === R ? ORTHO : KING;
      const slide = type === B || type === R || type === Q;
      for (const d of steps) {
        for (let t = s + d; onBoard(t); t += d) {
          const x = b[t];
          if (x && (x & BLACK) === us) break;
          if (x || !capturesOnly) add(s, t);
          if (x || !slide) break;
        }
      }
      if (type === K && !capturesOnly) {
        const home = us ? 0x74 : 0x04;
        if (s === home && !this.attacked(s, them)) {
          const short = us ? 4 : 1, long = us ? 8 : 2;
          if (this.castling & short && !b[s + 1] && !b[s + 2] && b[s + 3] === (R | us) && !this.attacked(s + 1, them) && !this.attacked(s + 2, them)) add(s, s + 2, 2);
          if (this.castling & long && !b[s - 1] && !b[s - 2] && !b[s - 3] && b[s - 4] === (R | us) && !this.attacked(s - 1, them) && !this.attacked(s - 2, them)) add(s, s - 2, 2);
        }
      }
    }
    return out;
  }

  make(m) {
    const b = this.board, us = this.side;
    this.undo.push([m, this.castling, this.ep, b[m.to]]);
    b[m.to] = m.promo ? (m.promo | us) : m.piece;
    b[m.from] = 0;
    if (m.flags & 1) b[m.to + (us ? 16 : -16)] = 0; // en passant: the pawn passed by
    if (m.flags & 2) { // castling: the rook too
      if (m.to > m.from) { b[m.from + 1] = b[m.from + 3]; b[m.from + 3] = 0; }
      else { b[m.from - 1] = b[m.from - 4]; b[m.from - 4] = 0; }
    }
    if ((m.piece & 7) === K) this.king[us ? 1 : 0] = m.to;
    this.castling &= KEEP[m.from] & KEEP[m.to];
    this.ep = m.flags & 4 ? (m.from + m.to) >> 1 : -1;
    this.side ^= BLACK;
  }

  unmake() {
    const [m, castling, ep, target] = this.undo.pop();
    const b = this.board;
    this.side ^= BLACK;
    const us = this.side;
    b[m.from] = m.piece;
    b[m.to] = target;
    if (m.flags & 1) b[m.to + (us ? 16 : -16)] = P | (us ^ BLACK);
    if (m.flags & 2) {
      if (m.to > m.from) { b[m.from + 3] = b[m.from + 1]; b[m.from + 1] = 0; }
      else { b[m.from - 4] = b[m.from - 1]; b[m.from - 1] = 0; }
    }
    if ((m.piece & 7) === K) this.king[us ? 1 : 0] = m.from;
    this.castling = castling;
    this.ep = ep;
  }

  /** The legal moves: pseudo-moves that don't leave the mover's own king in check. */
  moves(capturesOnly = false) {
    const out = [];
    const us = this.side;
    for (const m of this.pseudoMoves(capturesOnly)) {
      this.make(m);
      if (!this.inCheck(us)) out.push(m);
      this.unmake();
    }
    return out;
  }

  /** The position's worth for the side to move, in centipawns. */
  evaluate() {
    const b = this.board;
    let score = 0, material = 0;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const x = b[s];
      if (x && (x & 7) !== K && (x & 7) !== P) material += VALUE[x & 7];
    }
    const endgame = material <= 2600; // queens off, or little left
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const x = b[s];
      if (!x) continue;
      const type = x & 7, black = x & BLACK;
      const r = s >> 4, f = s & 7;
      const i = black ? r * 8 + f : (7 - r) * 8 + f; // the tables are from White's side, rank 8 first
      const table = type === K && endgame ? KING_END : PST[type];
      const v = VALUE[type] + table[i];
      score += black ? -v : v;
    }
    return this.side ? -score : score;
  }
}

/** Counts the leaf positions `depth` moves deep (for testing the move generator). */
export function perft(fen, depth) {
  const pos = new Position(fen);
  const walk = (d) => {
    if (d === 0) return 1;
    let n = 0;
    for (const m of pos.moves()) { pos.make(m); n += walk(d - 1); pos.unmake(); }
    return n;
  };
  return walk(depth);
}

// Captures first (most valuable victim, least valuable attacker), then promotions, then the rest.
const order = (m) => (m.captured ? 10 * VALUE[m.captured & 7] - VALUE[m.piece & 7] + 1000 : 0) + (m.promo ? VALUE[m.promo] : 0);
function sortMoves(moves, first) {
  for (const m of moves) m.k = order(m) + (first && m.from === first.from && m.to === first.to && m.promo === first.promo ? 1e6 : 0);
  return moves.sort((a, b) => b.k - a.k);
}

class OutOfTime extends Error {}

/**
 * Levels: depth (how many half-moves it looks ahead), quiet (a quiescence search: it plays out
 * the captures at the end, so it doesn't stop half-way through an exchange), noise (centipawns of
 * random added to each first move's score: Mudah misjudges), timeMs (the most it thinks).
 */
export const AI_LEVELS = {
  mudah: { depth: 1, quiet: false, noise: 160, timeMs: 400 },
  sederhana: { depth: 2, quiet: true, noise: 30, timeMs: 900 },
  sukar: { depth: 6, quiet: true, noise: 0, timeMs: 1500 },
};

export function chooseMove(fen, level = 'sederhana', { rng = Math.random, timeMs, now = () => Date.now() } = {}) {
  const L = AI_LEVELS[level] ?? AI_LEVELS.sederhana;
  const pos = new Position(fen);
  const root = pos.moves();
  if (!root.length) return null;
  const deadline = now() + (timeMs ?? L.timeMs);
  let nodes = 0;

  const quiesce = (alpha, beta, ply) => {
    if ((++nodes & 1023) === 0 && now() > deadline) throw new OutOfTime();
    const stand = pos.evaluate();
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (ply > 8) return alpha;
    for (const m of sortMoves(pos.moves(true))) {
      pos.make(m);
      const v = -quiesce(-beta, -alpha, ply + 1);
      pos.unmake();
      if (v >= beta) return beta;
      if (v > alpha) alpha = v;
    }
    return alpha;
  };
  const search = (depth, alpha, beta, ply) => {
    if ((++nodes & 1023) === 0 && now() > deadline) throw new OutOfTime();
    const moves = pos.moves();
    if (!moves.length) return pos.inCheck() ? -MATE + ply : 0; // mated (sooner is worse), or stalemate
    if (depth === 0) return L.quiet ? quiesce(alpha, beta, ply) : pos.evaluate();
    for (const m of sortMoves(moves)) {
      pos.make(m);
      const v = -search(depth - 1, -beta, -alpha, ply + 1);
      pos.unmake();
      if (v >= beta) return beta;
      if (v > alpha) alpha = v;
    }
    return alpha;
  };

  // Iterative deepening: each finished depth's scores stand; a depth the clock cuts short is dropped.
  let scored = root.map((m) => ({ m, v: 0 }));
  let best = null;
  for (let depth = 1; depth <= L.depth; depth++) {
    try {
      const next = [];
      let alpha = -Infinity;
      for (const m of sortMoves(root, best)) {
        pos.make(m);
        // Each first move gets an exact score (a full window) when it is noisy, so the noise
        // compares real values; otherwise only the best one matters.
        const v = L.noise ? -search(depth - 1, -MATE - 1, MATE + 1, 1) : -search(depth - 1, -MATE - 1, -alpha, 1);
        pos.unmake();
        next.push({ m, v });
        if (v > alpha) alpha = v;
      }
      scored = next;
      best = scored.reduce((a, b) => (b.v > a.v ? b : a)).m;
      if (alpha >= MATE - 100) break; // a mate found: no need to look further
    } catch (err) {
      if (!(err instanceof OutOfTime)) throw err;
      if (depth === 1) scored = root.map((m) => { pos.make(m); const v = -pos.evaluate(); pos.unmake(); return { m, v }; });
      break;
    }
  }
  // A mate in one is never missed, whatever the level; otherwise the noise picks among near ones.
  for (const s of scored) s.n = s.v >= MATE - 100 ? s.v : s.v + (rng() - 0.5) * 2 * L.noise;
  const { m } = scored.reduce((a, b) => (b.n > a.n ? b : a));
  return { from: sqName(m.from), to: sqName(m.to), ...(m.promo ? { promotion: LETTER[m.promo] } : {}) };
}
