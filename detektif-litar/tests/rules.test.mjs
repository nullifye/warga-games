import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS, DAILY, MAX_POINTS, MAX_PER_SECOND, MIN_CASE_S, SAFE_TRIES, newRound, dailySeed, nextRoom, checkRoom,
  litCount, trySafe, accuse, scoreParts, toggleOut,
} from '../js/rules.js';
import { turnsTo, turnTile, cycleGate, patch, probe, replacePart } from '../js/puzzles.js';

/** Solves a puzzle at par, as a careful player would. */
function solve(P) {
  if (P.kind === 'tiles') P.base.forEach((m, i) => { for (let t = turnsTo(m, P.sol[i]); t > 0; t--) turnTile(P, i); });
  if (P.kind === 'logic') for (let g = 0; g < 3; g++) while (P.gates[g] !== P.sol[g]) cycleGate(P, g);
  if (P.kind === 'phone') P.sol.forEach((l, e) => patch(P, e, l));
  if (P.kind === 'repair') {
    let lo = 0, hi = P.parts.length;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (probe(P, mid)) lo = mid; else hi = mid; }
    replacePart(P, lo);
  }
}

test('Cabaran Harian: the same case for everyone on a day, another the next', () => {
  const a = newRound({ ...DAILY, seed: dailySeed('2026-12-15'), daily: true });
  const b = newRound({ ...DAILY, seed: dailySeed('2026-12-15'), daily: true });
  const c = newRound({ ...DAILY, seed: dailySeed('2026-12-16'), daily: true });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.rooms, c.rooms);
});

test('rooms light in power order, only once solved', () => {
  const r = newRound({ level: 'mudah', seed: 7 });
  assert.equal(nextRoom(r), 0);
  assert.equal(checkRoom(r, 0), false, 'unsolved');
  solve(r.rooms[1].P);
  assert.equal(checkRoom(r, 1), false, 'not its turn');
  solve(r.rooms[0].P);
  assert.equal(checkRoom(r, 0), true);
  assert.equal(checkRoom(r, 0), false, 'already lit');
  assert.equal(nextRoom(r), 1);
  assert.equal(checkRoom(r, 1), true);
  assert.equal(litCount(r), 2);
});

test('the safe: three tries, then locked; the right code opens it', () => {
  const r = newRound({ level: 'sederhana', seed: 3 });
  const wrong = r.safe.code.map((d) => (d % 4) + 1);
  assert.equal(trySafe(r, wrong), 'wrong');
  assert.equal(r.safeTries, SAFE_TRIES - 1);
  assert.equal(trySafe(r, r.safe.code), 'open');
  assert.equal(trySafe(r, r.safe.code), 'locked');
  const s = newRound({ level: 'sederhana', seed: 4 });
  const bad = s.safe.code.map((d) => (d % 4) + 1);
  for (let i = 0; i < SAFE_TRIES; i++) trySafe(s, bad);
  assert.equal(trySafe(s, s.safe.code), 'locked');
  assert.equal(s.safeOpen, false);
});

test('points: the base at par with every room lit; dark rooms and the safe add; waste costs; wrong is 0', () => {
  for (const level of Object.keys(LEVELS)) {
    const { base } = LEVELS[level];
    const r = newRound({ level, seed: 11 });
    assert.equal(accuse(r, r.culprit), null, 'no accusing in the dark');
    for (let i = 0; i < 4; i++) { solve(r.rooms[i].P); checkRoom(r, i); }
    assert.equal(scoreParts(r, true).points, base);
    trySafe(r, r.safe.code);
    assert.equal(scoreParts(r, true).points, Math.round(base * 1.3));
    r.rooms[0].P.taps += 10;
    assert.equal(scoreParts(r, true).points, Math.round(base * 1.3 - base * 0.1));
    r.rooms[0].P.taps += 1000;
    assert.equal(scoreParts(r, true).points, Math.round(base * 0.9), 'the waste costs 40% at most');
    toggleOut(r, 0); toggleOut(r, 0);
    assert.deepEqual(r.out, []);
    const wrong = (r.culprit + 1) % 3;
    assert.deepEqual(accuse(r, wrong), { right: false, points: 0 });
    assert.ok(r.over);
    assert.equal(accuse(r, r.culprit), null, 'one accusation');
  }
});

test('the board bound: the most a case can score, and a gamble that pays it', () => {
  assert.equal(MAX_POINTS, 410);
  assert.equal(MAX_PER_SECOND, Math.ceil(410 / MIN_CASE_S));
  let best = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const r = newRound({ level: 'susah', seed });
    solve(r.rooms[0].P);
    checkRoom(r, 0);
    trySafe(r, r.safe.code);
    best = Math.max(best, accuse(r, r.culprit).points);
  }
  assert.equal(best, MAX_POINTS);
});
