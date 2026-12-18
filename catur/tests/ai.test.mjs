// Catur's AI (js/ai.js): its move generator against the standard perft counts, and its choices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { perft, chooseMove, AI_LEVELS } from '../js/ai.js';
import { Chess } from '../vendor/chess.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const KIWIPETE = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
const POS3 = '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1';
const POS4 = 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1';

test('the move generator counts the standard perft positions right', () => {
  assert.equal(perft(START, 1), 20);
  assert.equal(perft(START, 2), 400);
  assert.equal(perft(START, 3), 8902);
  assert.equal(perft(KIWIPETE, 1), 48);
  assert.equal(perft(KIWIPETE, 2), 2039);
  assert.equal(perft(KIWIPETE, 3), 97862); // castling, en passant, promotions, pins
  assert.equal(perft(POS3, 4), 43238);
  assert.equal(perft(POS4, 3), 9467);
});

test('every level finds a mate in one', () => {
  // White: Qh5xf7# (the scholar's mate).
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
  for (const level of Object.keys(AI_LEVELS)) {
    const m = chooseMove(fen, level, { rng: () => 0.99 });
    assert.deepEqual(m, { from: 'h5', to: 'f7' }, level);
  }
});

test('Sukar takes a hanging queen, and promotes a pawn the king would take', () => {
  assert.deepEqual(chooseMove('4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1', 'sukar', { rng: () => 0.5 }), { from: 'd2', to: 'd5' });
  const m = chooseMove('8/P7/1k6/8/8/8/8/K7 w - - 0 1', 'sukar', { rng: () => 0.5 });
  assert.deepEqual(m, { from: 'a7', to: 'a8', promotion: 'q' });
});

test('the AI only ever plays legal moves (a few games against itself, checked by chess.js)', () => {
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const level of ['mudah', 'sederhana']) {
    const chess = new Chess();
    for (let ply = 0; ply < 60 && !chess.isGameOver(); ply++) {
      const m = chooseMove(chess.fen(), level, { rng, timeMs: 200 });
      assert.ok(m, 'a move while the game is on');
      chess.move(m); // throws on an illegal move
    }
  }
});

test('no move when the game is over', () => {
  assert.equal(chooseMove('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', 'sukar'), null); // stalemate
});
