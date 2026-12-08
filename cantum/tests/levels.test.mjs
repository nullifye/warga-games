import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, levelSize, seeded, playLevel, solvedAsIs } from '../js/generate.js';
import { P, PLAYER, DT, GHOST, checkLevel, createState, step, canPlace, movePiece, turnPiece, tileAt, fits, joins, levelPoints, lockReason, lamps, ghostsAwake, shuffleLevel, levelX, MAX_LEVEL, BOARD_LIMITS } from '../js/puzzle.js';
import { solve } from './solver.mjs';

// Levels are made up afresh every time (generate.js): these check a spread of them, by seed.
const SEEDS = 12;
const made = (n, seed) => generateLevel(n, seeded(seed * 7919 + n * 104729));

test('every made-up level is well formed, and the student can walk it (card and switch too)', () => {
  for (let n = 0; n < 9; n++) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const l = made(n, seed);
      checkLevel(l);
      const r = solve(l, { maxMoves: 0 });
      assert.ok(r, `level ${n + 1} seed ${seed}: the student can't get to the door`);
    }
  }
});

test('levels grow through a run: bigger boards, more pieces', () => {
  const pieces = (n) => made(n, 1).pieces.length;
  assert.ok(levelSize(8).cols * levelSize(8).rows > levelSize(0).cols * levelSize(0).rows);
  assert.ok(pieces(8) > pieces(0));
});

test('everything is random: two plays of level 1 are different levels', () => {
  const seen = new Set();
  for (let i = 0; i < 20; i++) {
    const l = generateLevel(0);
    seen.add(JSON.stringify(l.pieces.map((p) => [p.map, p.edges, p.slot])));
  }
  assert.ok(seen.size >= 18, `only ${seen.size} different levels in 20`);
});

test('every random shuffle can be put back by the player, so it always has a solution', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let n = 0; n < 9; n++) {
    for (let k = 1; k <= 8; k++) {
      const l = made(n, k);
      const sh = shuffleLevel(l, rand);
      checkLevel(sh);
      // From the shuffled start, with the student at S, undo the shuffle move by move.
      const s = createState(sh);
      for (const u of sh.undo) {
        const p = s.pieces.find((q) => q.id === u.id);
        if (u.turns) for (let i = 0; i < u.turns; i++) assert.ok(turnPiece(s, p), `level ${n + 1}: can't turn ${p.id} back`);
        else assert.ok(movePiece(s, p, u.c, u.r), `level ${n + 1}: can't move ${p.id} back`);
      }
      const back = l.pieces.map((p) => { const q = s.pieces.find((x) => x.id === p.id); return [q.c, q.r, q.rot]; });
      assert.deepEqual(back, l.pieces.map((p) => [...p.slot, p.rot || 0]), `level ${n + 1}: not back where it was`);
    }
  }
});

test('tabs need sockets in the same place; only a tab and a socket join', () => {
  // Facing edges run opposite ways: a tab 4 along one edge meets a socket 4 along the other;
  // 5.5 along meets 2.5 along.
  assert.ok(fits('t', 's', 4, 4) && fits('s', 't', 5.5, 2.5) && fits('f', 'f') && fits('s', 's') && fits('s', 'f'));
  assert.ok(!fits('t', 't') && !fits('t', 'f') && !fits('f', 't'));
  assert.ok(!fits('t', 's', 4, 2), 'a tab cannot go into a socket further along the edge');
  assert.ok(joins('t', 's') && !joins('s', 's') && !joins('f', 'f'));
});

// Small made-up levels for the rules, so these tests don't depend on the real levels.
const BOX = ['########', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '########'];
/** BOX with some rows replaced: { 6: '#S....E#' }. */
const room = (rows) => BOX.map((row, y) => rows[y] ?? row);
const START = room({ 4: '#......o', 5: '#......o', 6: '#S.....o' });
const DOOR = room({ 4: 'o......#', 5: 'o......#', 6: 'o.....E#' });
const HALL = room({ 4: 'o......o', 5: 'o......o', 6: 'o......o' });
const mini = (cols, pieces) => checkLevel({ name: 'mini', cols, rows: 1, pieces });

test('an opening is a wall until the piece beside it joins', () => {
  const s = createState(mini(3, [
    { id: 'mula', edges: 'fsff', slot: [0, 0], map: START },
    { id: 'dewan', edges: 'ffft', slot: [2, 0], map: DOOR },
  ]));
  assert.equal(tileAt(s, P - 1, 5), '#');
  assert.ok(movePiece(s, s.pieces[1], 1, 0));
  assert.equal(tileAt(s, P - 1, 5), '.');
  assert.equal(tileAt(s, P, 5), '.');
  assert.equal(s.moves, 1);
});

test('the piece the student is in, and a pinned piece, cannot be moved', () => {
  const s = createState(mini(3, [
    { id: 'mula', edges: 'fsff', slot: [0, 0], map: START },
    { id: 'dewan', edges: 'ffft', slot: [2, 0], pin: true, map: DOOR },
  ]));
  assert.equal(lockReason(s, s.pieces[0]), 'player');
  assert.equal(lockReason(s, s.pieces[1]), 'pin');
  assert.ok(!movePiece(s, s.pieces[0], 1, 0));
  assert.ok(!movePiece(s, s.pieces[1], 1, 0));
});

test('a piece may not be dropped where a tab meets a flat edge', () => {
  const s = createState(mini(3, [
    { id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 6: '#S....E#' }) },
    { id: 'lorong', edges: 'ftft', slot: [2, 0], map: HALL },
  ]));
  assert.ok(!canPlace(s, s.pieces[1], 1, 0), "the hall's left tab would meet the start's flat edge");
});

test('a tap turns a piece a quarter turn clockwise: its edges and its map turn with it', () => {
  const s = createState(mini(3, [
    { id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 6: '#S....E#' }) },
    { id: 'lorong', edges: 'ftft', slot: [2, 0], map: HALL },
  ]));
  const hall = s.pieces[1];
  assert.ok(turnPiece(s, hall));
  assert.equal(hall.edges, 'tftf');
  assert.ok(hall.map[0].includes('o') && !hall.map.some((row) => row[0] === 'o'), 'the side openings are now in the top and bottom');
  assert.equal(s.moves, 1);
  // Now its left edge is flat, so it fits beside the start.
  assert.ok(movePiece(s, hall, 1, 0));
  // The start room never turns; a turn that wouldn't fit where the piece lies doesn't happen.
  assert.ok(!turnPiece(s, s.pieces[0]));
  const t = createState(mini(2, [
    { id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 6: '#S...E.#' }) },
    { id: 'kotak', edges: 'fftf', slot: [1, 0], map: BOX },
  ]));
  t.player.x = 1; // away from the edge, so the box isn't locked
  assert.ok(!turnPiece(t, t.pieces[1]), 'its tab would turn to meet the flat edge');
  assert.equal(t.moves, 0);
});

test('points: 400 to finish, up to 300 for speed and 300 for few moves', () => {
  assert.equal(levelPoints(0, 0), 1000);
  assert.equal(levelPoints(10, 0), 960);
  assert.equal(levelPoints(0, 10), 850);
  assert.equal(levelPoints(200, 40), 400);
});

test('later levels are worth more: ×1 at level 1 up to ×3 at level 9', () => {
  assert.deepEqual([0, 1, 4, 8].map(levelX), [1, 1.25, 2, 3]);
  assert.equal(levelPoints(0, 0, 8), 3000);
  assert.equal(levelPoints(200, 40, 4), 800);
  assert.ok(levelPoints(10, 2, 1) > levelPoints(10, 2, 0));
});

test('a run stays within the board\'s limits, even played as fast as the physics allows', () => {
  const run = Array.from({ length: 9 }, (_, n) => MAX_LEVEL(n)).reduce((a, b) => a + b, 0);
  assert.equal(run, 18000);
  assert.ok(run <= BOARD_LIMITS.maxPoints);
  // The least time each level can be walked to the door (a search over step() with the way
  // already open, 40 levels each). Every level needs a move now,
  // and a run's time is rounded up (main.js): after any level, the points so far over the time so
  // far stay under the limit.
  const FASTEST_S = [2.32, 2.33, 3.82, 5.13, 5.35, 7.08, 6.84, 6.19, 8.68];
  let points = 0;
  let seconds = 0;
  FASTEST_S.forEach((t, n) => {
    points += levelPoints(t, 1, n);
    seconds += t;
    assert.ok(points / Math.ceil(seconds) <= BOARD_LIMITS.maxPerSec, `after level ${n + 1}: ${points} in ${seconds.toFixed(2)} s`);
  });
});

test('a level is never dealt with its way already open: there is always a puzzle', () => {
  for (let n = 0; n < 9; n++) {
    for (let k = 1; k <= 6; k++) {
      const l = playLevel(n, seeded(k * 6151 + n * 31));
      assert.ok(!solvedAsIs(l), `level ${n + 1}, deal ${k}: open by the grid model`);
      assert.equal(solve(l, { maxMoves: 0 }), null, `level ${n + 1}, deal ${k}: open by the solver`);
    }
  }
});

/**
 * Real physics: with the level's pieces where they make the way (and the card in hand),
 * can a player of step() actually walk and jump from S to the door? Best-first search over
 * inputs held for 0.1 s.
 */
function physicsReach(s, budget = 60000) {
  s.hasKey = true;
  s.gateOpen = true;
  s.noGhost = true; // the ghost is about speed, not about whether the way exists
  let door = null;
  for (const p of s.pieces) for (let y = 0; y < P; y++) {
    const x = p.map[y].indexOf('E');
    if (x >= 0) door = { x: p.c * P + x + 0.5, y: p.r * P + y + 0.5 };
  }
  const ACTIONS = [];
  for (const dir of [1, 0, -1]) for (const jump of [false, true]) ACTIONS.push({ dir, jump });
  ACTIONS.push({ dir: 0, jump: false, down: true });
  // Time matters too (the lamps swing): a coarse phase of it is part of the state.
  const key = (pl, t) => `${Math.round(pl.x * 5)},${Math.round(pl.y * 5)},${Math.round(pl.vy)},${pl.onGround},${Math.round((t % 2.62) * 4)}`;
  const dist = (pl) => Math.abs(pl.x + PLAYER.w / 2 - door.x) + Math.abs(pl.y + PLAYER.h / 2 - door.y);
  const open = [{ pl: { ...s.player }, d: dist(s.player), held: false, t: 0 }];
  const seen = new Set();
  for (let n = 0; n < budget && open.length; n++) {
    open.sort((a, b) => b.d - a.d);
    const cur = open.pop();
    for (const a of ACTIONS) {
      s.player = { ...cur.pl };
      s.t = cur.t;
      s.won = false;
      let held = cur.held;
      let won = false;
      for (let i = 0; i < 12; i++) {
        const jumpPressed = a.jump && !held;
        held = a.jump;
        const ev = step(s, { left: a.dir < 0, right: a.dir > 0, down: a.down, jump: a.jump, jumpPressed });
        if (ev.some((e) => e.type === 'win')) won = true;
        if (ev.some((e) => e.type === 'spike' || e.type === 'lamp')) break;
      }
      if (won) return true;
      const k = key(s.player, s.t);
      if (seen.has(k)) continue;
      seen.add(k);
      open.push({ pl: { ...s.player }, d: dist(s.player), held, t: s.t });
    }
  }
  return false;
}

test('the student can really get to the door in made-up levels (physics, not the grid model)', () => {
  // One of each level of a run: the real step() physics, jumping and all, from S to the door.
  for (let n = 0; n < 9; n++) {
    const s = createState(made(n, 3));
    assert.ok(physicsReach(s, 400000), `level ${n + 1}: the physics can't reach the door`);
  }
});

test('spikes send the student back to the start', () => {
  const s = createState(mini(1, [{ id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 6: '#S.^..E#' }) }]));
  const x0 = s.player.x;
  let hit = false;
  for (let i = 0; i < 300 && !hit; i++) hit = step(s, { right: true }).some((e) => e.type === 'spike');
  assert.ok(hit);
  assert.equal(s.player.x, x0);
  assert.ok(DT > 0);
});

test('down on a plank drops through it; on the floor it does nothing', () => {
  const s = createState(mini(1, [{ id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 4: '#.====.#', 6: '#S....E#' }) }]));
  for (let i = 0; i < 30; i++) assert.ok(!step(s, { down: true }).some((e) => e.type === 'drop'));
  s.player = { ...s.player, x: 2.15, y: 4 - PLAYER.h, vy: 0, onGround: true };
  const y0 = s.player.y;
  let dropped = false;
  for (let i = 0; i < 60; i++) dropped = step(s, { down: i < 2 }).some((e) => e.type === 'drop') || dropped;
  assert.ok(dropped);
  assert.ok(s.player.y > y0 + 1, 'the student fell below the plank');
});

test('a swinging lamp knocks the student back to the start', () => {
  const s = createState(mini(1, [{ id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 1: '#..L...#', 6: '#S....E#' }) }]));
  s.noGhost = true;
  const x0 = s.player.x;
  const [l] = lamps(s);
  s.player = { ...s.player, x: l.x - PLAYER.w / 2, y: l.y - PLAYER.h / 2, vy: 0, onGround: false };
  assert.ok(step(s, {}).some((e) => e.type === 'lamp'));
  assert.equal(s.player.x, x0);
});

test('a fan blows the student up', () => {
  const s = createState(mini(1, [{ id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 6: '#S.F..E#' }) }]));
  s.player.x = 3.15; // standing over the fan
  const y0 = s.player.y;
  for (let i = 0; i < 60; i++) step(s, {});
  assert.ok(s.player.y < y0 - 1, 'the student rose over the fan');
});

test('the switch opens the gates', () => {
  const s = createState(mini(1, [{ id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 6: '#S.T.GE#' }) }]));
  assert.equal(tileAt(s, 5, 6), '#');
  let opened = false;
  let won = false;
  for (let i = 0; i < 400 && !won; i++) {
    const ev = step(s, { right: true });
    opened ||= ev.some((e) => e.type === 'gate');
    won = ev.some((e) => e.type === 'win');
  }
  assert.ok(opened && s.gateOpen && won);
  assert.equal(tileAt(s, 5, 6), '.');
});

test('a ghost dozes, then floats after the student, and a touch sends both back', () => {
  const s = createState(mini(1, [{ id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 2: '#.....H#', 6: '#S.....#', 5: '#E.....#' }) }]));
  const start = { ...s.ghosts[0] };
  const x0 = s.player.x;
  for (let i = 0; i < 60; i++) step(s, {});
  assert.ok(!ghostsAwake(s));
  assert.deepEqual(s.ghosts[0], start, 'asleep: it stays put');
  for (let i = 0; i < GHOST.sleep / DT; i++) step(s, {});
  assert.ok(ghostsAwake(s));
  const gap = (g) => Math.hypot(s.player.x + PLAYER.w / 2 - g.x, s.player.y + PLAYER.h / 2 - g.y);
  assert.ok(gap(s.ghosts[0]) < gap(start), 'awake: it comes for the student');
  // Walk right into it.
  let caught = false;
  for (let i = 0; i < 1200 && !caught; i++) caught = step(s, { right: true }).some((e) => e.type === 'ghost');
  assert.ok(caught);
  assert.equal(s.player.x, x0);
  assert.deepEqual(s.ghosts[0].x, start.x);
  assert.ok(!ghostsAwake(s), 'and it dozes again');
});

/** Steps with the student standing still; true if a ghost caught them. */
const waitFor = (s, seconds) => {
  for (let i = 0; i < seconds / DT; i++) if (step(s, {}).some((e) => e.type === 'ghost')) return true;
  return false;
};

test('a ghost stays inside the map: it never crosses a wall into a room that is not joined', () => {
  const ghostRoom = room({ 3: '#..H...#' });
  // The ghost's room next to the student's, but with flat edges: no way through.
  const s = createState(mini(2, [
    { id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 1: '#E.....#', 6: '#S.....#' }) },
    { id: 'hantu', edges: 'ffff', slot: [1, 0], map: ghostRoom },
  ]));
  s.player.x = 6.2; // right by the wall between them
  assert.ok(!waitFor(s, 12), 'it got through the wall');
  assert.ok(!s.won && s.t > 11, 'the whole 12 s were played');
  const g = s.ghosts[0];
  assert.ok(Math.hypot(g.x - (P + 3.5), g.y - 3.5) > 0.5, 'it did try to come closer');
  assert.ok(g.x > P + 0.4 && g.x < 2 * P - 0.4 && g.y > 0.4 && g.y < P - 0.4, 'it stayed in its own room');
});

test('a ghost goes from room to room where the pieces are joined', () => {
  const s = createState(mini(2, [
    { id: 'mula', edges: 'fsff', slot: [0, 0], map: room({ 1: '#E.....#', 4: '#......o', 5: '#......o', 6: '#S.....o' }) },
    { id: 'hantu', edges: 'ffft', slot: [1, 0], map: room({ 3: '#..H...#', 4: 'o......#', 5: 'o......#', 6: 'o......#' }) },
  ]));
  s.player.x = 1.15;
  assert.ok(waitFor(s, 20), 'it came through the join and caught the student');
});

test('a ghost rides along with its piece when the piece moves or turns', () => {
  const s = createState(mini(3, [
    { id: 'mula', edges: 'ffff', slot: [0, 0], map: room({ 6: '#S...E.#' }) },
    { id: 'hantu', edges: 'ffff', slot: [1, 0], map: room({ 2: '#.H....#' }) },
  ]));
  const g = s.ghosts[0];
  const before = [g.x, g.y];
  assert.ok(movePiece(s, s.pieces[1], 2, 0));
  assert.deepEqual([g.x, g.y], [before[0] + P, before[1]], 'moved one slot right with its piece');
  assert.ok(turnPiece(s, s.pieces[1]));
  // A quarter turn clockwise: (2.5, 2.5) in the room goes to (8 - 2.5, 2.5).
  assert.deepEqual([g.x - 2 * P, g.y], [P - 2.5, 2.5]);
});
