import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../../shared/rng.js';
import {
  makeTiles, powered, rot, turnsTo, turnTile, makeLogic, evalLogic, cycleGate, logicSolved,
  makePhone, ruleHolds, ruleNow, patch, unpatch, phoneSolved, makeRepair, probe, replacePart, volts, solved,
} from '../js/puzzles.js';

function perms(n) { return n === 1 ? [[0]] : perms(n - 1).flatMap((p) => Array.from({ length: n }, (_, i) => [...p.slice(0, i), n - 1, ...p.slice(i)])); }

test('tiles: start unsolved, and turning each tile back to its own solution powers every one in par turns', () => {
  for (const n of [4, 5, 6]) {
    const rng = mulberry32(n);
    for (let k = 0; k < 200; k++) {
      const P = makeTiles(n, rng);
      assert.ok(powered(P).size < n * n, 'starts solved');
      assert.ok(P.par >= (n * n) / 2);
      P.base.forEach((m, i) => { for (let t = turnsTo(m, P.sol[i]); t > 0; t--) turnTile(P, i); });
      assert.equal(powered(P).size, n * n);
      assert.equal(P.taps, P.par);
      assert.ok(solved(P));
      // a tree: n² tiles joined by n² − 1 links (each counted from both ends), plus the feed
      const ends = P.sol.reduce((s, m) => s + [0, 1, 2, 3].filter((d) => m & (1 << d)).length, 0);
      assert.equal(ends, 2 * (n * n - 1) + 1);
    }
  }
  assert.equal(rot(0b0001, 1), 0b0010);
  assert.equal(rot(0b1000, 1), 0b0001);
});

test('logic: exactly one choice of gates fits the rows, it is the answer, and par taps reach it', () => {
  for (const names of [['AND', 'OR'], ['AND', 'OR', 'XOR', 'NAND']]) {
    const rng = mulberry32(names.length);
    for (let k = 0; k < 300; k++) {
      const P = makeLogic(names, rng);
      assert.ok(P.rows.length >= 2 && P.rows.length <= 4);
      const fits = [];
      for (const a of names) for (const b of names) for (const c of names) if (P.rows.every((r) => evalLogic([a, b, c], r.inp).out === r.want)) fits.push([a, b, c]);
      assert.deepEqual(fits, [P.sol]);
      assert.ok(!logicSolved(P));
      for (let g = 0; g < 3; g++) while (P.gates[g] !== P.sol[g]) cycleGate(P, g);
      assert.ok(logicSolved(P));
      assert.equal(P.taps, P.par);
    }
  }
  assert.deepEqual(evalLogic(['AND', 'OR', 'XOR'], [1, 0, 1]), { x: 0, y: 1, out: 1 });
  assert.equal(evalLogic(['NAND', 'NAND', 'AND'], [1, 1, 1]).out, 0);
});

test('phone: the rules leave exactly one patching, the answer; Susah never names a line outright', () => {
  for (const [n, direct] of [[3, true], [4, true], [4, false]]) {
    const rng = mulberry32(n * 10 + direct);
    for (let k = 0; k < 300; k++) {
      const P = makePhone(n, direct, rng);
      assert.deepEqual(perms(n).filter((s) => P.rules.every((r) => ruleHolds(r, s))), [P.sol]);
      if (!direct) assert.ok(P.rules.every((r) => r.t !== 'is'));
      assert.ok(P.rules.every((r) => ruleNow(r, Array(n).fill(null)) === null), 'nothing is decided before a cord is in');
      assert.ok(!phoneSolved(P));
      P.sol.forEach((l, e) => patch(P, e, l));
      assert.ok(phoneSolved(P) && solved(P));
      assert.equal(P.taps, P.par);
      assert.ok(P.rules.every((r) => ruleNow(r, P.cords) === true));
    }
  }
  const P = makePhone(3, true, mulberry32(1));
  patch(P, 0, 2);
  patch(P, 1, 2); // the same line: the first cord comes out
  assert.deepEqual(P.cords, [null, 2, null]);
  unpatch(P, 1);
  assert.deepEqual(P.cords, [null, null, null]);
});

test('repair: the volts drop after the broken part; halving finds it within par', () => {
  for (const n of [5, 7, 9]) {
    const rng = mulberry32(n);
    for (let k = 0; k < 200; k++) {
      const P = makeRepair(n, rng);
      assert.equal(new Set(P.parts).size, n);
      for (let i = 0; i <= n; i++) assert.equal(volts(P, i), i <= P.broken ? 5 : 0);
      // binary search over test points: the last live point is the broken part's index
      let lo = 0, hi = n; // volts(lo) = 5 (the battery), volts(hi) = 0 (the camera)
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (probe(P, mid)) lo = mid; else hi = mid; }
      assert.equal(lo, P.broken);
      assert.ok(!solved(P));
      assert.ok(replacePart(P, lo));
      assert.ok(solved(P));
      assert.ok(P.taps <= P.par, `${P.taps} > ${P.par}`);
    }
  }
  const P = makeRepair(5, mulberry32(3));
  const good = (P.broken + 1) % 5;
  assert.equal(replacePart(P, good), false);
  replacePart(P, good); // the same part again costs nothing
  assert.equal(P.taps, 1);
});
