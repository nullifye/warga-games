// Congkak online (js/online.js): the mirrored view plays exactly as the room's board, the room's
// moves replay and are checked, and what a move sends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER, AI, newGame, play, legalMoves, clone } from '../js/rules.js';
import {
  mirror, toView, boardToView, boardFromView, encode, replay, checkRoom, boardResult, playTime, viewMove, sideSeat,
} from '../js/online.js';

/** A seeded random number generator, so a failure can be replayed. */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

test('mirror swaps the rows and the stores, and twice gives the hole back', () => {
  assert.equal(mirror(0), 7);
  assert.equal(mirror(13), 6);
  assert.equal(mirror(14), 15);
  assert.equal(mirror(15), 14);
  for (let i = 0; i < 16; i++) assert.equal(mirror(mirror(i)), i);
  assert.equal(toView(3, 0), 3);
  assert.equal(toView(3, 1), 10);
  assert.equal(sideSeat(PLAYER, 1), 1);
  assert.equal(sideSeat(AI, 1), 0);
});

test('a game played in seat 1\'s mirrored view is the room\'s game, move for move', () => {
  for (let g = 0; g < 200; g++) {
    const r = rng(g + 1);
    const room = newGame(g % 2 ? AI : PLAYER);
    const view = boardToView(room, 1);
    const moves = [];
    while (!room.over) {
      const legal = legalMoves(room);
      const m = legal[Math.floor(r() * legal.length)];
      moves.push(String(m));
      // The same move made on the mirrored board, from seat 1's phone.
      assert.ok(legalMoves(view).includes(toView(m, 1)));
      play(room, m);
      play(view, toView(m, 1));
      assert.deepEqual(boardFromView(view, 1), room, `game ${g}, move ${moves.length}`);
    }
    const back = replay(moves, g % 2 ? 1 : 0);
    assert.ok(back.ok);
    assert.equal(encode(back.state), encode(room));
  }
});

test('a room is checked: its moves must replay to its board and turn', () => {
  const room = newGame(PLAYER);
  play(room, 2);
  const rs = { status: 'playing', start: { kind: 'osom', done: true, result: { seat: 0 } }, moves: ['2'], state: encode(room), turn: room.turn };
  assert.equal(checkRoom(rs).ok, true);
  assert.equal(checkRoom({ ...rs, state: encode(newGame()) }).ok, false, 'a board that does not follow');
  assert.equal(checkRoom({ ...rs, turn: 1 - room.turn }).ok, false, 'the wrong side to move');
  assert.equal(checkRoom({ ...rs, moves: ['9'] }).ok, false, 'a hole on the other side');
  assert.equal(checkRoom({ ...rs, moves: ['2.0'] }).ok, false, 'not a hole number');
  assert.equal(checkRoom({ ...rs, start: { kind: 'osom', done: false } }).ok, true, 'nothing to check before the start');
});

test('a move from the view: the room\'s move, board, next turn and result', () => {
  const room = newGame(AI); // seat 1 starts
  const view = boardToView(room, 1);
  assert.equal(view.turn, PLAYER);
  const m = viewMove(view, 0, 1);
  const expect = clone(room);
  play(expect, 7);
  assert.equal(m.send.move, '7');
  assert.equal(m.send.position, encode(expect));
  assert.equal(m.send.nextTurn, expect.turn);
  assert.equal(m.mover, 1);
  assert.equal(m.send.result, null);
  assert.ok(m.send.graceMs >= 900 && m.send.graceMs <= 60000);
});

test('the result at the end, and the play time stays within the room\'s 60 s', () => {
  assert.equal(boardResult(newGame()), null);
  assert.deepEqual(boardResult({ holes: Array(14).fill(0), stores: [50, 48], over: true }), { winner: 0, reason: 'rumah' });
  assert.deepEqual(boardResult({ holes: Array(14).fill(0), stores: [49, 49], over: true }), { winner: null, reason: 'rumah' });
  const many = Array.from({ length: 400 }, () => ({ type: 'drop' }));
  assert.equal(playTime(many), 60000);
  assert.ok(playTime([{ type: 'pickup' }, { type: 'drop' }]) < 3000);
  // Online sows twice as fast: about half the time to wait.
  const some = Array.from({ length: 20 }, () => ({ type: 'drop' }));
  assert.ok(playTime(some, 2) < playTime(some) * 0.6);
});
