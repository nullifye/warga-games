// Detektif Litar: the four puzzles that put the power back in a room. Pure functions on plain
// state with a seeded random-number generator (tests/puzzles.test.mjs), so a Cabaran Harian is
// the same for everyone. Each maker returns a puzzle that is solvable, starts unsolved, and
// carries `par`, the fewest actions that solve it; each action below adds one to `taps`.
//
//   tiles   rotate wire tiles until power from the source reaches every tile
//   logic   pick the three gates of a lock so it reads right for every row of its table
//   phone   patch each extension to a line so every rule on the operator's note holds
//   repair  a series circuit with one part open: probe the test points, then replace the part
import { shuffle } from '../../shared/rng.js';

const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, list) => list[Math.floor(rng() * list.length)];

// ---------- tiles ----------

// Directions: 0 up, 1 right, 2 down, 3 left. A tile is a 4-bit mask of the sides it reaches.
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
/** A mask turned clockwise k quarter turns. */
export const rot = (m, k) => ((m << k) | (m >> (4 - k))) & 15;

/**
 * An n × n grid from a random spanning tree grown out of the source (the left edge, middle row,
 * fed from the left), so every tile can be reached; then each tile turned at random, with at least
 * half a turn a tile still to make.
 */
export function makeTiles(n, rng) {
  const sol = Array(n * n).fill(0);
  const seen = Array(n * n).fill(false);
  const src = Math.floor(n / 2) * n;
  sol[src] |= 8;
  const front = [src];
  seen[src] = true;
  while (front.length) {
    const i = front[Math.floor(rng() * front.length)];
    const x = i % n, y = Math.floor(i / n);
    const open = [0, 1, 2, 3].filter((d) => {
      const X = x + DX[d], Y = y + DY[d];
      return X >= 0 && Y >= 0 && X < n && Y < n && !seen[Y * n + X];
    });
    if (!open.length) { front.splice(front.indexOf(i), 1); continue; }
    const d = pick(rng, open), j = (y + DY[d]) * n + x + DX[d];
    sol[i] |= 1 << d;
    sol[j] |= 1 << ((d + 2) % 4);
    seen[j] = true;
    front.push(j);
  }
  for (;;) {
    const base = sol.map((m) => rot(m, int(rng, 0, 3)));
    const par = base.reduce((s, m, i) => s + turnsTo(m, sol[i]), 0);
    if (par >= (n * n) / 2) return { kind: 'tiles', n, src, base, sol, turns: base.map(() => 0), par, taps: 0 };
  }
}
/** The fewest clockwise turns from mask m to mask to (a straight piece matches in two ways). */
export const turnsTo = (m, to) => [0, 1, 2, 3].find((k) => rot(m, k) === to);
export const tileMask = (P, i) => rot(P.base[i], P.turns[i] % 4);
export function turnTile(P, i) { P.turns[i]++; P.taps++; }

/** The tiles power reaches: from the source (open to the left) through sides that meet. */
export function powered(P) {
  const { n } = P;
  const on = new Set();
  if (!(tileMask(P, P.src) & 8)) return on;
  const queue = [P.src];
  on.add(P.src);
  while (queue.length) {
    const i = queue.shift(), x = i % n, y = Math.floor(i / n), m = tileMask(P, i);
    for (let d = 0; d < 4; d++) {
      const X = x + DX[d], Y = y + DY[d], j = Y * n + X;
      if (!(m & (1 << d)) || X < 0 || Y < 0 || X >= n || Y >= n || on.has(j)) continue;
      if (tileMask(P, j) & (1 << ((d + 2) % 4))) { on.add(j); queue.push(j); }
    }
  }
  return on;
}

// ---------- logic ----------

export const GATES = { AND: (a, b) => a & b, OR: (a, b) => a | b, XOR: (a, b) => a ^ b, NAND: (a, b) => 1 - (a & b) };
/** The lock: x = G1(A, B), y = G2(B, C), out = G3(x, y). */
export function evalLogic(gates, [A, B, C]) {
  const x = GATES[gates[0]](A, B), y = GATES[gates[1]](B, C);
  return { x, y, out: GATES[gates[2]](x, y) };
}
const ALL_INPUTS = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [(k >> 2) & 1, (k >> 1) & 1, k & 1]);

/**
 * Gates from `names` (cycled in that order by a tap); rows of the truth table added one at a time,
 * each ruling out some gate choices, until only the answer is left (2 to 4 rows).
 */
export function makeLogic(names, rng) {
  const all = [];
  for (const a of names) for (const b of names) for (const c of names) all.push([a, b, c]);
  for (;;) {
    const sol = [pick(rng, names), pick(rng, names), pick(rng, names)];
    const rows = [];
    let left = all;
    for (const inp of shuffle(ALL_INPUTS, rng)) {
      if (left.length === 1) break;
      const want = evalLogic(sol, inp).out;
      const next = left.filter((g) => evalLogic(g, inp).out === want);
      if (next.length < left.length) { rows.push({ inp, want }); left = next; }
    }
    if (left.length !== 1 || rows.length > 4 || rows.length < 2) continue;
    let gates;
    do gates = [pick(rng, names), pick(rng, names), pick(rng, names)]; while (logicSolved({ gates, rows }));
    const par = gates.reduce((s, g, i) => s + ((names.indexOf(sol[i]) - names.indexOf(g) + names.length) % names.length), 0);
    return { kind: 'logic', names, sol, rows, gates, par, taps: 0 };
  }
}
export function cycleGate(P, k) {
  P.gates[k] = P.names[(P.names.indexOf(P.gates[k]) + 1) % P.names.length];
  P.taps++;
}
export const logicSolved = (P) => P.rows.every((r) => evalLogic(P.gates, r.inp).out === r.want);

// ---------- phone ----------

export const EXTS = ['Bilik CEO', 'Pantri', 'Lobi', 'Bilik Server'];

function perms(n) {
  if (n === 1) return [[0]];
  return perms(n - 1).flatMap((p) => Array.from({ length: n }, (_, i) => [...p.slice(0, i), n - 1, ...p.slice(i)]));
}

/** Every true statement of a few shapes about `sol` (sol[e]: the line, from 0, extension e is on). */
function trueRules(n, sol, direct) {
  const R = [];
  for (let e = 0; e < n; e++) for (let l = 0; l < n; l++) {
    if (sol[e] === l && direct) R.push({ t: 'is', e, l });
    if (sol[e] !== l) R.push({ t: 'not', e, l });
  }
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b && sol[a] > sol[b]) R.push({ t: 'gt', a, b });
  for (let e = 0; e < n; e++) if (sol[e] === 0 || sol[e] === n - 1) R.push({ t: 'edge', e });
  return R;
}
export function ruleHolds(r, s) {
  if (r.t === 'is') return s[r.e] === r.l;
  if (r.t === 'not') return s[r.e] !== r.l;
  if (r.t === 'gt') return s[r.a] > s[r.b];
  return s[r.e] === 0 || s[r.e] === s.length - 1;
}
/** On a part-patched board: true, false, or null while a cord it needs isn't in. */
export function ruleNow(r, cords) {
  const need = r.t === 'gt' ? [r.a, r.b] : [r.e];
  return need.some((e) => cords[e] == null) ? null : ruleHolds(r, cords);
}
export function ruleText(r, n) {
  if (r.t === 'is') return `${EXTS[r.e]} di Talian ${r.l + 1}.`;
  if (r.t === 'not') return `${EXTS[r.e]} bukan di Talian ${r.l + 1}.`;
  if (r.t === 'gt') return `Nombor talian ${EXTS[r.a]} lebih besar daripada ${EXTS[r.b]}.`;
  return `${EXTS[r.e]} di talian hujung (1 atau ${n}).`;
}

/** n extensions; rules drawn from the true ones until one patching is left (none naming it outright at Susah). */
export function makePhone(n, direct, rng) {
  const all = perms(n);
  for (;;) {
    const sol = pick(rng, all);
    const rules = [];
    let left = all;
    for (const r of shuffle(trueRules(n, sol, direct), rng)) {
      if (left.length === 1) break;
      const next = left.filter((s) => ruleHolds(r, s));
      if (next.length < left.length) { rules.push(r); left = next; }
    }
    if (left.length !== 1 || rules.length > n + 1) continue;
    return { kind: 'phone', n, sol, rules: rules.map((r) => ({ ...r, text: ruleText(r, n) })), cords: Array(n).fill(null), par: n, taps: 0 };
  }
}
/** A cord from extension e to line l (a cord already in either is taken out first). */
export function patch(P, e, l) {
  const owner = P.cords.indexOf(l);
  if (owner >= 0) P.cords[owner] = null;
  P.cords[e] = l;
  P.taps++;
}
export function unpatch(P, e) { if (P.cords[e] != null) { P.cords[e] = null; P.taps++; } }
export const phoneSolved = (P) => P.cords.every((l, e) => l === P.sol[e]);

// ---------- repair ----------

export const PARTS = ['Fius', 'Suis kuasa', 'Perintang 220 Ω', 'Diod', 'Penyambung', 'Geganti', 'Kapasitor', 'Wayar pita', 'Pengatur voltan', 'Induktor'];

/**
 * n parts in a line from the battery to the camera; one is open. Test point i sits after part
 * i − 1 (point 0 at the battery, point n at the camera) and reads 5 V while i ≤ the broken part.
 * Halving finds it in ⌈log2(n + 1)⌉ probes, then one replacement: that is par.
 */
export function makeRepair(n, rng) {
  return { kind: 'repair', parts: shuffle(PARTS, rng).slice(0, n), broken: int(rng, 0, n - 1), probes: {}, replaced: [],
    par: Math.ceil(Math.log2(n + 1)) + 1, taps: 0 };
}
export const volts = (P, i) => (i <= P.broken ? 5 : 0);
export function probe(P, i) {
  if (P.probes[i] != null) return P.probes[i];
  P.probes[i] = volts(P, i);
  P.taps++;
  return P.probes[i];
}
/** Replaces part i: true when it was the broken one. */
export function replacePart(P, i) {
  if (!P.replaced.includes(i)) { P.replaced.push(i); P.taps++; }
  return i === P.broken;
}
export const repairSolved = (P) => P.replaced.includes(P.broken);

// ---------- any puzzle ----------

export function solved(P) {
  if (P.kind === 'tiles') return powered(P).size === P.n * P.n;
  if (P.kind === 'logic') return logicSolved(P);
  if (P.kind === 'phone') return phoneSolved(P);
  return repairSolved(P);
}
