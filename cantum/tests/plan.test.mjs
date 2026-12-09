import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playLevel, seeded } from '../js/generate.js';
import { DT, createState, step, movePiece, turnPiece, canPlace, lockReason, levelPoints } from '../js/puzzle.js';
import { planMoves, snapshotFor, autopilot, explain } from '../js/plan.js';
import { solve } from './solver.mjs';

const RESET = new Set(['spike', 'lamp', 'ghost']);

/**
 * Plays a level the way the game's Tunjuk jalan does (main.js), with no page: the autopilot's
 * decisions, carried out with the real rules and physics.
 */
function autoplay(level) {
  const s = createState(level);
  const pilot = autopilot();
  let prevJump = false;
  for (let n = 0; n < 4000 && !s.won; n++) {
    const d = pilot.next(s, prevJump);
    if (d.kind === 'stuck') break;
    if (d.kind === 'plan') pilot.setPlan(planMoves(snapshotFor(s), { maxMs: 20000 }));
    else if (d.kind === 'wait') {
      for (let i = 0; i < d.seconds / DT; i++) step(s, {});
      prevJump = false;
    } else if (d.kind === 'walk') {
      for (const input of d.inputs) {
        const ev = step(s, input);
        prevJump = input.jump;
        if (s.won || ev.some((e) => RESET.has(e.type))) break;
      }
    } else {
      const ok = d.kind === 'turn' ? turnPiece(s, d.piece) : movePiece(s, d.piece, d.c, d.r);
      if (ok) pilot.done();
      else pilot.failed();
    }
  }
  return s;
}

test('Tunjuk jalan takes the student to the door in dealt levels of every stage (real physics, ghosts and all)', () => {
  for (let n = 0; n < 9; n++) {
    for (let k = 1; k <= 4; k++) {
      const s = autoplay(playLevel(n, seeded(k * 911 + n * 17)));
      assert.ok(s.won, `level ${n + 1}, deal ${k}: the run didn't reach the door`);
    }
  }
});

test('a hint works from wherever the player has got to, and its first move is one the player can make', () => {
  let seed = 11;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let dead = 0;
  for (let n = 0; n < 9; n++) {
    const s = createState(playLevel(n, seeded(n * 101 + 5)));
    // A few moves of the player's own first, any that are allowed.
    for (let tries = 0; tries < 200 && s.moves < 3; tries++) {
      const p = s.pieces[Math.floor(rand() * s.pieces.length)];
      if (rand() < 0.3) turnPiece(s, p);
      else movePiece(s, p, Math.floor(rand() * s.cols), Math.floor(rand() * s.rows));
    }
    const plan = planMoves(snapshotFor(s), { maxMs: 20000 });
    assert.ok(plan, `level ${n + 1}: no hint in the time`);
    // The player's moves may have left no way at all (the hint then says so: main.js).
    if (plan.dead) {
      dead++;
      continue;
    }
    const g = explain(s, plan.steps[0]);
    assert.ok(g, `level ${n + 1}: the hint doesn't fit the level`);
    if (g.kind === 'move') {
      assert.equal(lockReason(s, g.piece), null);
      assert.ok(canPlace(s, g.piece, ...g.slot), `level ${n + 1}: the hinted slot doesn't fit`);
    }
    if (g.kind === 'turn') assert.ok(turnPiece(s, g.piece), `level ${n + 1}: the hinted turn can't be made`);
  }
  assert.ok(dead <= 3, `${dead} of 9 dead ends`);
});

test('a dead end is only called one when there really is no way (the tests\' exhaustive solver agrees)', () => {
  // Level 1 of this deal, after these three moves of the player's: no way to the door is left.
  let seed = 11;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const s = createState(playLevel(0, seeded(5)));
  for (let tries = 0; tries < 200 && s.moves < 3; tries++) {
    const p = s.pieces[Math.floor(rand() * s.pieces.length)];
    if (rand() < 0.3) turnPiece(s, p);
    else movePiece(s, p, Math.floor(rand() * s.cols), Math.floor(rand() * s.rows));
  }
  assert.deepEqual(planMoves(snapshotFor(s)), { dead: true });
  const now = { ...s.level, pieces: s.level.pieces.map((p) => { const q = s.pieces.find((x) => x.id === p.id); return { ...p, slot: [q.c, q.r], rot: q.rot }; }) };
  assert.equal(solve(now, { maxMoves: 12, maxStates: 2e6 }), null);
});

test('the planner leaves the game alone, and gives up quietly mid-drag', () => {
  const s = createState(playLevel(3, seeded(42)));
  const before = JSON.stringify(s.pieces.map((p) => [p.c, p.r, p.rot]));
  planMoves(snapshotFor(s));
  assert.equal(JSON.stringify(s.pieces.map((p) => [p.c, p.r, p.rot])), before);
  s.pieces[1].c = null; // up in a drag
  assert.equal(snapshotFor(s), null);
  assert.equal(planMoves(null), null);
});

test('each hint costs 15% of the level\'s points', () => {
  assert.equal(levelPoints(0, 0, 0, 1), 850);
  assert.equal(levelPoints(10, 2, 4, 2), Math.round(levelPoints(10, 2, 4) * 0.85 * 0.85));
  assert.equal(levelPoints(10, 2, 4, 0), levelPoints(10, 2, 4));
});
