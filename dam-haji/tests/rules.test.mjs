import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI, PLAYER, DRAW_QUIET, LEVELS, SIZES, newGame, clone, play, legalMoves, moveTo, chooseMove, roundPoints,
  countPieces, startCount, restore,
} from '../js/rules.js';

function seeded(seed = 7) {
  let a = seed;
  return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
/** An empty n×n game with pieces at { 'r,c': value }. */
function position(pieces, turn = PLAYER, n = 12) {
  const s = { n, board: Array(n * n).fill(0), turn, quiet: 0, plies: 0, over: false, winner: 0 };
  for (const [at, v] of Object.entries(pieces)) {
    const [r, c] = at.split(',').map(Number);
    assert.equal((r + c) % 2, 1, `${at} is not a dark square`);
    s.board[r * n + c] = v;
  }
  return s;
}
const sq = (r, c, n = 12) => r * n + c;
const paths = (moves) => moves.map((m) => [m.from, ...m.path].join('>')).sort();

test('a new game: 30 men a side on 12×12, 20 on 10×10, 12 on 8×8, on the dark squares', () => {
  for (const [n, count] of [[12, 30], [10, 20], [8, 12]]) {
    const s = newGame(n);
    assert.equal(startCount(n), count);
    assert.equal(countPieces(s, PLAYER).total, count);
    assert.equal(countPieces(s, AI).total, count);
    s.board.forEach((v, i) => { if (v) assert.equal((((i / n) | 0) + (i % n)) % 2, 1); });
  }
  // The player's front row: every man can step forward-left or forward-right.
  const s = newGame(12);
  assert.ok(legalMoves(s).every((m) => m.caps.length === 0 && moveTo(m) < m.from));
  assert.equal(legalMoves(s).length, 11); // 6 men on row 7, the edge one has one way
});

test('a man moves one square diagonally forward, never back', () => {
  const s = position({ '6,5': PLAYER, '3,6': AI });
  assert.deepEqual(paths(legalMoves(s)), [`${sq(6, 5)}>${sq(5, 4)}`, `${sq(6, 5)}>${sq(5, 6)}`].sort());
  s.turn = AI;
  assert.deepEqual(paths(legalMoves(s)), [`${sq(3, 6)}>${sq(4, 5)}`, `${sq(3, 6)}>${sq(4, 7)}`].sort());
});

test('capturing is compulsory, forward only for a man', () => {
  // The man on 6,5 can capture 5,4; the other man may not just step.
  const s = position({ '6,5': PLAYER, '6,9': PLAYER, '5,4': AI, '7,6': AI });
  const moves = legalMoves(s);
  assert.equal(moves.length, 1);
  assert.deepEqual(moves[0], { from: sq(6, 5), path: [sq(4, 3)], caps: [sq(5, 4)] });
  // The AI man behind it (7,6, below the player's man) can't be captured backward.
  const back = position({ '6,5': PLAYER, '7,6': AI, '7,4': AI });
  assert.ok(legalMoves(back).every((m) => m.caps.length === 0));
});

test('a capture goes on while it can; the longest chain is not required', () => {
  // Two ways: a double jump to the left, a single jump to the right. Both are allowed.
  const s = position({ '8,5': PLAYER, '7,4': AI, '5,4': AI, '7,6': AI });
  const moves = legalMoves(s);
  assert.deepEqual(paths(moves), [
    `${sq(8, 5)}>${sq(6, 3)}>${sq(4, 5)}`,
    `${sq(8, 5)}>${sq(6, 7)}`,
  ].sort());
  const double = moves.find((m) => m.path.length === 2);
  play(s, double);
  assert.equal(countPieces(s, AI).total, 1);
  assert.equal(s.board[sq(4, 5)], PLAYER);
});

test('a man reaching the far row becomes a haji, and stops there', () => {
  const s = position({ '1,2': PLAYER, '9,2': AI });
  const m = legalMoves(s).find((x) => moveTo(x) === sq(0, 1));
  assert.deepEqual(play(s, m), { promoted: true, captured: 0 });
  assert.equal(s.board[sq(0, 1)], 2);
  // Capturing onto the far row: promoted, and the move ends.
  const c = position({ '2,3': PLAYER, '1,4': AI, '9,2': AI });
  const [cap] = legalMoves(c);
  assert.deepEqual(cap.path, [sq(0, 5)]);
  play(c, cap);
  assert.equal(c.board[sq(0, 5)], 2);
});

test('a haji flies any distance, forwards and back', () => {
  const s = position({ '6,5': 2, '0,1': AI });
  const moves = legalMoves(s);
  // Up-left 5 (to 1,0), up-right 5 (to 1,10; 0,11 is the edge), down-left 5, down-right 5.
  const ends = moves.map(moveTo).sort((a, b) => a - b);
  assert.ok(ends.includes(sq(1, 0)) && ends.includes(sq(11, 10)) && ends.includes(sq(11, 0)) && ends.includes(sq(0, 11)));
  assert.equal(moves.length, 5 + 6 + 5 + 5);
});

test('a haji captures from afar and lands on any empty square beyond', () => {
  const s = position({ '9,0': 2, '5,4': AI, '0,11': AI });
  const moves = legalMoves(s);
  assert.ok(moves.every((m) => m.caps.length === 1 && m.caps[0] === sq(5, 4)));
  // Beyond 5,4 up-right: 4,5 3,6 2,7 1,8 0,9.
  assert.deepEqual(moves.map(moveTo).sort((a, b) => a - b), [sq(0, 9), sq(1, 8), sq(2, 7), sq(3, 6), sq(4, 5)].sort((a, b) => a - b));
  // Two pieces in a row can't be jumped.
  const blocked = position({ '9,0': 2, '5,4': AI, '4,5': AI });
  assert.ok(legalMoves(blocked).every((m) => m.caps.length === 0));
});

test('a haji chains captures, each piece once, and a captured piece stays in the way', () => {
  // The haji on 7,0 takes 5,2. Landing on 4,3 it can go on to take 3,2, so from there it must;
  // landing further (3,4 … 0,7) it can't, and the move ends there.
  const s = position({ '7,0': 2, '5,2': AI, '3,2': AI, '11,4': AI });
  const moves = legalMoves(s);
  const double = moves.filter((m) => m.caps.length === 2);
  assert.ok(double.length > 0);
  for (const m of double) {
    assert.deepEqual(m.caps, [sq(5, 2), sq(3, 2)]);
    assert.equal(m.path[0], sq(4, 3));
  }
  const single = moves.filter((m) => m.caps.length === 1).map(moveTo).sort((a, b) => a - b);
  assert.deepEqual(single, [sq(0, 7), sq(1, 6), sq(2, 5), sq(3, 4)]);
  // Going round a ring of pieces, none is jumped twice.
  const ring = position({ '6,1': 2, '5,2': AI, '3,4': AI, '1,0': AI });
  for (const m of legalMoves(ring)) assert.equal(new Set(m.caps).size, m.caps.length);
});

test('a side that can\'t move loses; a long quiet spell of hajis is a draw', () => {
  const s = position({ '6,5': PLAYER, '5,4': AI });
  play(s, legalMoves(s)[0]);
  assert.equal(s.over, true);
  assert.equal(s.winner, PLAYER);
  // Blocked: the AI man on 10,1 has the player's men below it and the edge beyond them (and the
  // player's men on 9,0 and 9,2 stop those two from capturing it).
  const b = position({ '6,5': PLAYER, '10,1': AI, '11,0': PLAYER, '11,2': PLAYER, '9,0': PLAYER, '9,2': PLAYER });
  play(b, legalMoves(b).find((m) => moveTo(m) === sq(5, 4)));
  assert.equal(b.over, true);
  assert.equal(b.winner, PLAYER);

  const d = position({ '11,0': 2, '0,11': -2 });
  d.quiet = DRAW_QUIET - 1;
  const m = legalMoves(d).find((x) => moveTo(x) === sq(10, 1));
  play(d, m);
  assert.equal(d.over, true);
  assert.equal(d.winner, 0);
});

test('the AI takes a free piece and avoids losing one, at every level but Mudah', () => {
  // AI to move: capture is forced anyway; check a quiet choice. The AI man on 4,5 can step to
  // 5,4 (then the player's 6,3 takes it) or 5,6 (safe).
  const s = position({ '4,5': AI, '0,1': AI, '6,3': PLAYER, '11,10': PLAYER }, AI);
  for (const level of ['sederhana', 'susah', 'pakar']) {
    for (let k = 0; k < 4; k++) {
      const m = chooseMove(clone(s), level, seeded(k + 1));
      assert.ok(!(m.from === sq(4, 5) && moveTo(m) === sq(5, 4)), `${level} walked into a capture`);
    }
  }
});

test('the AI always plays a legal move, and games against itself end', () => {
  for (const n of SIZES) {
    const s = newGame(n, n === 12 ? AI : PLAYER);
    const random = seeded(n);
    let guard = 0;
    while (!s.over && guard++ < 600) {
      const m = chooseMove(s, s.turn === AI ? 'sederhana' : 'mudah', random);
      assert.ok(legalMoves(s).some((x) => x.from === m.from && x.path.join() === m.path.join()));
      play(s, m);
    }
    assert.ok(s.over, `${n}×${n} did not end`);
    const total = countPieces(s, PLAYER).total + countPieces(s, AI).total;
    assert.ok(total <= 2 * startCount(n));
  }
});

test('Sederhana beats Mudah, Susah beats Sederhana, most of the time', () => {
  const duel = (strong, weak, seed) => {
    const s = newGame(8, seed % 2 ? PLAYER : AI);
    const random = seeded(seed);
    while (!s.over) play(s, chooseMove(s, s.turn === AI ? strong : weak, random));
    return s.winner === AI;
  };
  for (const [strong, weak] of [['sederhana', 'mudah'], ['susah', 'sederhana']]) {
    let wins = 0;
    for (let i = 0; i < 6; i++) wins += duel(strong, weak, i + 11);
    assert.ok(wins >= 4, `${strong} won ${wins} of 6 against ${weak}`);
  }
});

test('Pakar stays within its time', () => {
  const s = newGame(12);
  const t = Date.now();
  chooseMove(s, 'pakar', seeded(3));
  assert.ok(Date.now() - t < 2500);
});

test('points: only a win scores, 55–100% of the level\'s maximum, scaled by board size', () => {
  const s = position({ '0,1': 2 }, AI);
  s.over = true;
  s.winner = PLAYER;
  for (const [level, { max }] of Object.entries(LEVELS)) {
    const p = roundPoints(s, level);
    assert.ok(p >= max * 0.55 && p < max, `${level}: ${p}`);
  }
  const full = newGame(8);
  full.over = true;
  full.winner = PLAYER;
  assert.equal(roundPoints(full, 'pakar'), 900);
  full.winner = AI;
  assert.equal(roundPoints(full, 'pakar'), 0);
  full.winner = 0;
  assert.equal(roundPoints(full, 'pakar'), 0);
  const big = newGame(12);
  big.over = true;
  big.winner = PLAYER;
  assert.equal(roundPoints(big, 'pakar'), LEVELS.pakar.max);
});

test('a saved game comes back; a broken one is dropped', () => {
  const s = newGame(10, AI);
  play(s, legalMoves(s)[0]);
  const back = restore(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back.board, s.board);
  assert.equal(back.turn, s.turn);
  assert.equal(restore({ n: 9, board: [] }), null);
  assert.equal(restore({ n: 8, board: Array(64).fill(7) }), null);
  assert.equal(restore(null), null);
});
