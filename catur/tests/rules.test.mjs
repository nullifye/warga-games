// Catur's rules layer (js/rules.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess, outcome, playUci, replay, aiPoints, quickBonus, movePairs, captured, kingSquare, MAX_POINTS } from '../js/rules.js';

const play = (...moves) => { const c = new Chess(); for (const m of moves) assert.ok(playUci(c, m), m); return c; };

test('a game ends by mate, stalemate, too little material, repetition or 50 moves', () => {
  assert.equal(outcome(new Chess()), null);
  assert.deepEqual(outcome(play('f2f3', 'e7e5', 'g2g4', 'd8h4')), { winner: 'b', reason: 'mat' }); // the fool's mate
  assert.deepEqual(outcome(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')), { winner: null, reason: 'stalemate' });
  assert.deepEqual(outcome(new Chess('8/8/4k3/8/8/3NK3/8/8 w - - 0 1')), { winner: null, reason: 'bahan' });
  assert.deepEqual(outcome(play('g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8')), { winner: null, reason: 'ulangan' });
  assert.deepEqual(outcome(new Chess('8/8/4k3/8/8/3RK3/8/8 w - - 100 80')), { winner: null, reason: '50-langkah' });
});

test('UCI moves: legal ones play, anything else is refused', () => {
  const c = new Chess();
  assert.equal(playUci(c, 'e2e4').san, 'e4');
  assert.equal(playUci(c, 'e2e4'), null); // no pawn there now
  assert.equal(playUci(c, 'zz'), null);
  assert.equal(playUci(c, 42), null);
  const p = new Chess('8/P6k/8/8/8/8/8/K7 w - - 0 1');
  assert.equal(playUci(p, 'a7a8n').san, 'a8=N');
});

test('replay checks an online game: every move legal, and the position as stored', () => {
  const ok = replay(['e2e4', 'e7e5', 'g1f3']);
  assert.equal(ok.ok, true);
  assert.equal(ok.chess.history().length, 3);
  assert.equal(replay(['e2e4', 'e2e4']).bad, 1);
  assert.equal(replay(['e2e4'], 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1').ok, true);
  assert.equal(replay(['e2e4'], 'rnbqkbnr/pppppppp/8/8/8/4P3/PPPP1PPP/RNBQKBNR b KQkq - 0 1').ok, false); // e3, not e4
});

test('points against the AI: base by level, a quick-win bonus, a third for a draw, none for a loss', () => {
  assert.equal(quickBonus(10), 500);
  assert.equal(quickBonus(20), 500);
  assert.equal(quickBonus(40), 250);
  assert.equal(quickBonus(60), 0);
  assert.equal(quickBonus(90), 0);
  assert.equal(aiPoints('sukar', 'win', 15), 1500);
  assert.equal(aiPoints('sukar', 'win', 15), MAX_POINTS);
  assert.equal(aiPoints('mudah', 'win', 60), 300);
  assert.equal(aiPoints('sederhana', 'draw', 30), 200);
  assert.equal(aiPoints('sukar', 'loss', 30), 0);
});

test('the move list in pairs, the pieces taken and the kings', () => {
  assert.deepEqual(movePairs(['e4', 'e5', 'Nf3']), [{ n: 1, w: 'e4', b: 'e5' }, { n: 2, w: 'Nf3', b: '' }]);
  const c = play('e2e4', 'd7d5', 'e4d5', 'd8d5');
  assert.deepEqual(captured(c), { byWhite: ['p'], byBlack: ['p'], diff: 0 });
  assert.equal(kingSquare(c, 'b'), 'e8');
});
