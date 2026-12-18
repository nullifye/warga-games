// Catur's rules: a thin layer over chess.js (vendor/chess.js, the authority on every move), with
// how a game ends, the moves in UCI (e2e4, e7e8q: what online rooms store), replaying a list
// of them to check an online game, and the points against the AI.
import { Chess } from '../vendor/chess.js';

export { Chess };

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The AI's levels: name, and the points for a win before the quick-win bonus. */
export const LEVELS = {
  mudah: { name: 'Mudah', base: 300 },
  sederhana: { name: 'Sederhana', base: 600 },
  sukar: { name: 'Sukar', base: 1000 },
};
export const BONUS_MAX = 500; // a win by move 20; nothing by move 60
export const MAX_POINTS = LEVELS.sukar.base + BONUS_MAX;

/** Why a game ended, as the result screen says it. */
export const REASONS = {
  mat: 'Checkmate',
  stalemate: 'Buntu (stalemate)',
  ulangan: 'Kedudukan berulang tiga kali',
  '50-langkah': 'Peraturan 50 langkah',
  bahan: 'Buah tidak cukup untuk checkmate',
  serah: 'Menyerah kalah',
  masa: 'Masa tamat',
  setuju: 'Seri dipersetujui',
  tinggal: 'Lawan meninggalkan permainan',
};

export const colourName = (c) => (c === 'w' ? 'Putih' : 'Hitam');
export const other = (c) => (c === 'w' ? 'b' : 'w');
export const uci = (m) => m.from + m.to + (m.promotion ?? '');

/** How the game on `chess` has ended by the board: { winner: 'w'|'b'|null, reason }, or null. */
export function outcome(chess) {
  if (chess.isCheckmate()) return { winner: other(chess.turn()), reason: 'mat' };
  if (chess.isStalemate()) return { winner: null, reason: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { winner: null, reason: 'bahan' };
  if (chess.isThreefoldRepetition()) return { winner: null, reason: 'ulangan' };
  if (chess.isDrawByFiftyMoves()) return { winner: null, reason: '50-langkah' };
  return null;
}

/** Plays a UCI move; the move (chess.js's) or null when it isn't legal here. */
export function playUci(chess, move) {
  if (typeof move !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) return null;
  try {
    return chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
  } catch {
    return null;
  }
}

/**
 * Plays a list of UCI moves from the start, as an online room stores them: { chess, ok, bad }, bad
 * being the index of the first illegal one (and ok false). `fen`, when given, must match the end.
 */
export function replay(moves, fen = null) {
  const chess = new Chess();
  for (let i = 0; i < moves.length; i++) {
    if (!playUci(chess, moves[i])) return { chess, ok: false, bad: i };
  }
  if (fen && chess.fen().split(' ').slice(0, 4).join(' ') !== fen.split(' ').slice(0, 4).join(' ')) return { chess, ok: false, bad: moves.length };
  return { chess, ok: true, bad: -1 };
}

/** Points for a game against the AI: a win is the level's base plus up to 500 for a quick one; a draw a third of the base; a loss none. */
export function aiPoints(level, result, fullMoves) {
  const base = LEVELS[level]?.base ?? 0;
  if (result === 'win') return base + quickBonus(fullMoves);
  if (result === 'draw') return Math.round(base / 3);
  return 0;
}
export function quickBonus(fullMoves) {
  const k = (60 - fullMoves) / 40; // 1 at move 20, 0 at move 60
  return Math.round(BONUS_MAX * Math.max(0, Math.min(1, k)) / 10) * 10;
}

/** The moves as numbered pairs for the list under the board: [{ n, w, b }]. */
export function movePairs(sans) {
  const out = [];
  for (let i = 0; i < sans.length; i += 2) out.push({ n: i / 2 + 1, w: sans[i], b: sans[i + 1] ?? '' });
  return out;
}

/** Pieces each side has taken, worth-ordered, and the material difference (White's side). */
export function captured(chess) {
  const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const row of chess.board()) for (const x of row) if (x && x.type !== 'k') have[x.color][x.type]++;
  const worth = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const lost = (c) => Object.keys(start).flatMap((t) => Array(Math.max(0, start[t] - have[c][t])).fill(t)).sort((a, z) => worth[z] - worth[a]);
  const material = (c) => Object.keys(worth).reduce((n, t) => n + have[c][t] * worth[t], 0);
  // White took Black's lost pieces, and the other way round.
  return { byWhite: lost('b'), byBlack: lost('w'), diff: material('w') - material('b') };
}

/** The square of `colour`'s king, or null. */
export function kingSquare(chess, colour) {
  for (const row of chess.board()) for (const x of row) if (x && x.type === 'k' && x.color === colour) return x.square;
  return null;
}
