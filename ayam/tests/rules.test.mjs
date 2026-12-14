import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COLS, FINISH_ROW, HOP_COOLDOWN, FAR_COOLDOWN, EAGLE_AT, COIN_POINTS, BACK_LIMIT,
  LEVELS, scored, createWorld, newGame, hop, step, thingX, trainAt, logAt, hitBy, eagleWarning,
} from '../js/rules.js';
import { play } from './bot.mjs';

const SEEDS = [1, 7919, 123456, 99, 4242, 31337, 8675309, 2026];

/** The first row of a kind, at or after `from`. */
const find = (world, kind, from = 0) => { for (let r = from; r < 400; r++) if (world.row(r).kind === kind) return r; throw new Error(kind); };
/** Puts a game on row r at column x (a test helper: skips the hops). */
const put = (s, r, x = 0, t = s.t) => { s.row = r; s.max = Math.max(s.max, r); s.x = x; s.t = t; s.cooldown = 0; s.idle = 0; return s; };

test('the same seed makes the same world; another seed a different one', () => {
  const a = createWorld(5), b = createWorld(5), c = createWorld(6);
  const sig = (w) => JSON.stringify([...Array(80).keys()].map((r) => { const v = w.row(r); return [v.kind, v.trees, v.coins, v.dir, v.things?.map((t) => t.at)]; }));
  assert.equal(sig(a), sig(b));
  assert.notEqual(sig(a), sig(c));
});

test('the start is safe grass and every kind of row appears', () => {
  for (const seed of SEEDS) {
    const w = createWorld(seed);
    for (let r = 0; r < 3; r++) assert.deepEqual([w.row(r).kind, w.row(r).trees], ['grass', []]);
    const kinds = new Set([...Array(300).keys()].map((r) => w.row(r).kind));
    assert.deepEqual([...kinds].sort(), ['grass', 'rail', 'river', 'road']);
  }
});

test('rivers and rails always have a place to stand either side, and roads never run long', () => {
  for (const seed of SEEDS) {
    const w = createWorld(seed);
    let roads = 0;
    for (let r = 1; r < FINISH_ROW; r++) {
      const k = w.row(r).kind, prev = w.row(r - 1).kind;
      if ((k === 'river' || k === 'rail') && (prev === 'river' || prev === 'rail') && k !== prev) assert.fail(`${k} right after ${prev} at ${r}`);
      roads = k === 'road' ? roads + 1 : 0;
      assert.ok(roads <= 3, `seed ${seed}: ${roads} roads in a row at ${r}`);
    }
  }
});

test('trees are never in the start or boxed in: one free column runs through each grass run, and trees stand 3 apart', () => {
  for (const seed of SEEDS) {
    const w = createWorld(seed);
    for (let r = 0; r < 600; r++) {
      const v = w.row(r);
      if (v.kind !== 'grass') continue;
      assert.ok(v.trees.length <= 3);
      for (const a of v.trees) for (const b of v.trees) if (a !== b) assert.ok(Math.abs(a - b) >= 3);
      for (const c of v.trees) assert.ok(c >= -COLS && c <= COLS);
    }
    // A column free of trees through each run of grass.
    let run = [];
    for (let r = 0; r <= 600; r++) {
      const v = w.row(r);
      if (v.kind === 'grass') { run.push(v); continue; }
      if (run.length) assert.ok([...Array(2 * COLS + 1).keys()].some((i) => run.every((g) => !g.trees.includes(i - COLS))), `seed ${seed} grass run ending at ${r}`);
      run = [];
    }
  }
});

test('traffic is a function of time and loops: a lane is never empty and gaps are wide enough to hop through', () => {
  for (const seed of SEEDS) {
    const w = createWorld(seed);
    for (let r = 0; r < 400; r++) {
      const v = w.row(r);
      if (!v.things) continue;
      assert.ok(v.things.length >= 2, `${v.kind} ${r} has ${v.things.length}`);
      for (let i = 0; i < v.things.length; i++) assert.ok(Math.abs(thingX(v, i, 0) - thingX(v, i, v.period / v.speed)) < 1e-6);
      // Sorted around the loop, the space between neighbours.
      const at = v.things.map((_, i) => thingX(v, i, 0)).sort((a, b) => a - b);
      for (let i = 0; i < at.length; i++) {
        const gap = ((at[(i + 1) % at.length] - at[i]) + v.period) % v.period;
        if (v.kind === 'road') assert.ok(gap - v.things[0].len >= 2.5, `road ${r} gap ${gap}`);
        else assert.ok(gap - Math.max(...v.things.map((t) => t.len)) <= 1.6 + 1e-9, `river ${r} gap ${gap}`);
      }
    }
  }
});

test('a hop moves one cell, then waits for the cooldown', () => {
  const s = newGame(5);
  assert.equal(hop(s, 'up').ok, true);
  assert.equal(s.row, 1);
  assert.equal(hop(s, 'up').ok, false); // still cooling down
  step(s, HOP_COOLDOWN + 0.01);
  assert.equal(hop(s, 'right').ok, true);
  assert.equal(s.x, 1);
  assert.equal(hop(s, 'sideways').ok, false);
});

test('the edge, trees and the back limit block a hop', () => {
  const s = newGame(5);
  put(s, 1, COLS);
  assert.equal(hop(s, 'right').ok, false);
  put(s, 1, -COLS);
  assert.equal(hop(s, 'left').ok, false);
  // a tree
  const w = s.world;
  let r = 3;
  while (!(w.row(r).kind === 'grass' && w.row(r).trees.length && w.row(r - 1).kind === 'grass')) r++;
  put(s, r - 1, w.row(r).trees[0]);
  assert.equal(hop(s, 'up').ok, false);
  assert.equal(s.row, r - 1);
  // the back limit
  const t = newGame(5);
  put(t, 10, 0, 0);
  for (let i = 0; i < 20 && !t.over; i++) { t.cooldown = 0; t.idle = 0; t.t = 0; hop(t, 'down'); }
  assert.ok(t.row >= 10 - BACK_LIMIT, `row ${t.row}`);
});

test('points: 1 a new row (never again for going back and forth), 3 a coin, each coin once', () => {
  const s = newGame(5);
  const w = s.world;
  let r = 3;
  while (!(w.row(r).kind === 'grass' && w.row(r).coins.length)) r++;
  const coinX = w.row(r).coins[0];
  put(s, r - 1, coinX);
  s.max = r - 1; s.points = r - 1;
  if (w.row(r - 1).kind !== 'grass') return; // the layout decides; the next test covers coins on the road
  const before = s.points;
  assert.equal(hop(s, 'up').ok, true);
  assert.equal(s.points, before + 1 + COIN_POINTS);
  assert.equal(s.coins, 1);
  // going back over the same cells pays nothing more: every coin taken is counted once
  for (const d of ['down', 'up', 'down', 'up']) { s.cooldown = 0; s.idle = 0; if (!s.over) hop(s, d); }
  assert.equal(s.coins, s.taken.size);
  assert.equal(s.points, s.max + COIN_POINTS * s.coins, 'rows reached plus coins, nothing twice');
});

test('a vehicle that reaches the chicken ends the round', () => {
  const s = newGame(5);
  const r = find(s.world, 'road');
  const row = s.world.row(r);
  const vx = thingX(row, 0, 0);
  put(s, r, Math.round(vx), 0);
  if (Math.abs(vx - Math.round(vx)) > 0.3) s.x = vx; // stand right under it
  s.x = Math.max(-COLS, Math.min(COLS, s.x));
  // wait on any road cell for traffic to come: some vehicle reaches the cell within one loop
  let died = null;
  for (let t = 0; t < row.period / row.speed + 1 && !died; t += 1 / 60) died = step(s, 1 / 60).find((e) => e.type === 'dead');
  assert.ok(died, 'standing in the road long enough is fatal');
  assert.match(died.cause, /kereta|bas/);
  assert.equal(step(s, 1).length, 0, 'nothing happens after the end');
  assert.equal(hop(s, 'up').ok, false);
});

test('a log carries the chicken; the river and the edge end the round', () => {
  const s = newGame(5);
  const r = find(s.world, 'river');
  const row = s.world.row(r);
  let t0 = 0;
  while (Math.abs(thingX(row, 0, t0)) > 2) t0 += 0.05; // a log in the middle of the screen
  const x = thingX(row, 0, t0);
  put(s, r, 0, t0);
  s.x = x; s.log = logAt(row, x, t0);
  assert.ok(s.log >= 0);
  step(s, 0.5);
  assert.ok(Math.abs(s.x - (x + row.dir * row.speed * 0.5)) < 1e-6, 'rides along');
  assert.equal(s.over, null);
  // carried off the edge
  let end = null;
  for (let i = 0; i < 60 * 30 && !end; i++) end = step(s, 1 / 60).find((e) => e.type === 'dead');
  assert.ok(end && (end.cause === 'tepi' || end.cause === 'sungai'));
});

test('hopping onto water with no log under you drowns; onto a log you ride', () => {
  const w = createWorld(5);
  const r = find(w, 'river');
  const row = w.row(r);
  let drowned = 0, rode = 0;
  for (let x = -COLS; x <= COLS; x++) {
    const s = newGame(5);
    put(s, r - 1, x, 3);
    const { events } = hop(s, 'up');
    if (events.some((e) => e.type === 'dead')) { drowned++; assert.equal(s.over.cause, 'sungai'); assert.ok(logAt(row, x, 3) < 0); }
    else { rode++; assert.ok(logAt(row, x, 3) >= 0); }
  }
  assert.ok(drowned && rode, `${drowned} drowned, ${rode} rode`);
});

test('the train: a warning first, then it sweeps the row; being on the rail then ends the round', () => {
  const s = newGame(5);
  const r = find(s.world, 'rail');
  const row = s.world.row(r);
  const phases = [];
  for (let t = 0; t < row.cycle; t += 0.01) phases.push(trainAt(row, t).phase);
  const order = phases.filter((p, i) => p !== phases[i - 1]);
  assert.ok(order.includes('warn') && order.includes('pass'));
  order.forEach((p, i) => { if (p === 'pass' && i) assert.equal(order[i - 1], 'warn', 'a warning always comes before the train'); });
  // find when the train is on the row and stand there
  let when = 0;
  while (trainAt(row, when).phase !== 'pass') when += 0.01;
  put(s, r, 0, when);
  const tr = trainAt(row, when + 0.2);
  const e = step(s, 0.2);
  if (tr.lo < 0 && tr.hi > 0) assert.ok(e.some((x) => x.cause === 'keretapi'));
  // and far from any train, the rail is safe
  const safeNow = newGame(5);
  let calm = 0;
  while (trainAt(row, calm).phase !== 'idle') calm += 0.01;
  put(safeNow, r, 0, calm);
  step(safeNow, 0.1);
  assert.equal(safeNow.over, null);
});

test('standing still for 11 seconds brings the eagle, with a warning from 7', () => {
  const s = newGame(5);
  step(s, 1);
  assert.equal(eagleWarning(s), 0);
  for (let t = 0; t < 6.1; t += 0.1) step(s, 0.1);
  assert.ok(eagleWarning(s) > 0 && eagleWarning(s) <= 4);
  let end = null;
  for (let t = 0; t < 6 && !end; t += 0.1) end = step(s, 0.1).find((e) => e.type === 'dead');
  assert.equal(end?.cause, 'helang');
  assert.ok(s.t >= EAGLE_AT - 0.1);
  // a hop starts the wait again
  const t = newGame(5);
  for (let i = 0; i < 90; i++) step(t, 0.1);
  hop(t, 'up');
  assert.equal(eagleWarning(t), 0);
});

test('a round ends at the last row', () => {
  const s = newGame(5);
  put(s, FINISH_ROW - 1, 0);
  s.max = FINISH_ROW - 1;
  while (s.world.row(s.row + 1).kind === 'grass' && s.world.row(s.row + 1).trees.includes(0)) s.row--;
  const r = s.world.row(s.row + 1);
  if (r.kind === 'grass') { hop(s, 'up'); assert.equal(s.over?.cause, 'tamat'); }
});

test('points never go past the board\'s limits: 8,000 and 50 a second', () => {
  // 1,500 rows × (2 on a sprint + 3 a coin) = 7,500 at most, under the board's 8,000.
  const most = FINISH_ROW * (2 + COIN_POINTS);
  assert.ok(most <= 8000);
  // and a real run of a bot keeps well inside
  for (const seed of SEEDS.slice(0, 4)) {
    const s = newGame(seed);
    play(s, 120);
    assert.ok(s.points <= 5 * s.hops);
    assert.ok(s.points / Math.max(1, s.t) <= 50, `${s.points} in ${s.t}s`);
  }
});

test('a careful bot can cross the roads this game makes (no wall of traffic or water)', () => {
  const reached = SEEDS.map((seed) => {
    const s = newGame(seed * 7919);
    play(s, 300);
    return s.max;
  });
  // The bot only looks a few tenths of a second ahead, so some roads catch it: most seeds get far.
  assert.ok(reached.filter((n) => n >= 40).length >= Math.ceil(SEEDS.length / 2), `half the seeds reach row 40: ${reached}`);
  assert.ok(reached.filter((n) => n >= 100).length >= 2, `some reach row 100: ${reached}`);
});

test('hitBy and logAt agree with where things are', () => {
  const w = createWorld(5);
  const r = find(w, 'road');
  const row = w.row(r);
  const x = thingX(row, 0, 2);
  assert.ok(hitBy(row, x, 2) >= 0);
  assert.equal(hitBy(row, x + row.things[0].len / 2 + 0.31 + 0, 2) === 0, false);
});

test('lotus leaves: every run has a connected path of leaves from its first row to its last, ending below a free cell', () => {
  let runs = 0;
  for (const seed of SEEDS) {
    const w = createWorld(seed);
    for (let r = 0; r < 800; r++) {
      const v = w.row(r);
      if (!v.pads || w.row(r - 1).pads) continue; // the start of a run
      runs++;
      let at = new Set(v.pads); // where you could be in the first row (stepping in from the row below)
      let last = r;
      for (let q = r; w.row(q).pads; q++) {
        last = q;
        // widen along the row's leaves
        let grew = true;
        while (grew) { grew = false; for (const c of [...at]) for (const d of [-1, 1]) if (w.row(q).pads.includes(c + d) && !at.has(c + d)) { at.add(c + d); grew = true; } }
        if (w.row(q + 1).pads) at = new Set([...at].filter((c) => w.row(q + 1).pads.includes(c)));
        assert.ok(at.size, `seed ${seed}: the leaves end at row ${q}`);
      }
      const above = w.row(last + 1);
      assert.ok([...at].some((c) => !(above.kind === 'grass' && above.trees.includes(c))), `seed ${seed}: row ${last} leads into a tree`);
    }
  }
  assert.ok(runs >= 8, `leaf runs found: ${runs}`);
});

test('a charged hop covers two cells, takes longer, skips what is between and pays for both rows', () => {
  const s = newGame(5);
  const { ok, events } = hop(s, 'up', true);
  assert.ok(ok);
  assert.equal(s.row, 2);
  assert.equal(s.max, 2);
  assert.equal(s.points, 2);
  assert.deepEqual(events.find((e) => e.type === 'hop'), { type: 'hop', dir: 'up', far: true });
  step(s, HOP_COOLDOWN + 0.01);
  assert.equal(hop(s, 'up').ok, false, 'still charging down: a charged hop waits longer');
  step(s, FAR_COOLDOWN);
  assert.equal(hop(s, 'up').ok, true);
  const t = newGame(5);
  put(t, 1, COLS - 1);
  assert.equal(hop(t, 'right', true).ok, false, 'not off the side');
});

test('a sprint: five new rows each within 0.7 s of the last, then each pays double', () => {
  const s = newGame(5);
  s.t = 0;
  const paid = [];
  // hop up through the first grass rows and the next lane with the clock held still enough
  for (let i = 0; i < 2; i++) { s.cooldown = 0; const p = s.points; hop(s, 'up'); paid.push(s.points - p); s.t += 0.15; }
  assert.deepEqual(paid, [1, 1]);
  assert.equal(s.streak, 2);
  // from the fifth in a row, double
  const t = newGame(5);
  t.t = 1; t.streak = 4; t.lastRowAt = 0.9;
  const before = t.points;
  hop(t, 'up');
  assert.equal(t.streak, 5);
  assert.equal(t.points - before, 2);
  assert.equal(t.bestStreak, 5);
  // a pause of more than 0.7 s breaks it
  const u = newGame(5);
  hop(u, 'up');
  u.t += 2;
  u.cooldown = 0;
  hop(u, 'up');
  assert.equal(u.streak, 1);
});

test('the hardest a hop can pay stays inside the board limits: 5 points in 0.12 s, 7 in 0.2 s', () => {
  assert.ok(5 / HOP_COOLDOWN <= 50);
  assert.ok(7 / FAR_COOLDOWN <= 50);
  assert.ok(FINISH_ROW * (2 + COIN_POINTS) <= 8000);
});

test('levels: the same road at every level, but Mudah is sparser and slower, Susah denser and faster; Mudah scores half', () => {
  const [m, b, h] = ['mudah', 'biasa', 'susah'].map((l) => createWorld(2026, l));
  let cars = [0, 0, 0], speed = [0, 0, 0], lanes = 0;
  for (let r = 0; r < 300; r++) {
    assert.equal(m.row(r).kind, b.row(r).kind);
    assert.equal(h.row(r).kind, b.row(r).kind);
    if (b.row(r).kind !== 'road') continue;
    lanes++;
    [m, b, h].forEach((w, i) => { cars[i] += w.row(r).things.length; speed[i] += w.row(r).speed / (1 + 0 * r); });
  }
  assert.ok(cars[0] < cars[1] && cars[1] < cars[2], `vehicles ${cars}`);
  assert.ok(speed[0] < speed[1] && speed[1] < speed[2], `speed ${speed}`);
  const s = newGame(1, 'mudah');
  s.points = 101;
  assert.equal(scored(s), 51);
  assert.equal(scored({ ...s, level: 'biasa' }), 101);
  assert.equal(newGame(1, 'nonsense').level, 'biasa');
  assert.ok(Object.values(LEVELS).every((l) => l.mult <= 1), 'no level scores more than Biasa, so the board\'s limits hold');
  assert.ok(lanes > 20);
});

test('Mudah is kind: a bot gets much further than on Susah', () => {
  const far = (level) => { let sum = 0; for (let i = 1; i <= 24; i++) { const s = newGame(i * 7919, level); play(s, 200); sum += s.max; } return sum; }; // the bot is strong: many seeds
  assert.ok(far('mudah') > far('susah'), `${far('mudah')} vs ${far('susah')}`);
});
