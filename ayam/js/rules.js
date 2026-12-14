// Ayam Seberang: the rules. Pure (no DOM, no Three.js), so the tests can play it.
//
// The world is an endless road forward, row by row, made from a seed: grass with trees, roads
// with cars, rails with a train, rivers with logs. A row is a function of (seed, row) and
// everything on it moves as a function of the game's clock `t`, so there is nothing to store
// but the chicken: `state.x` across (columns -7..7) and `state.row` forward.
//
// Points: 1 for each new row reached (2 while on a sprint: five new rows in a row, each within
// 0.7 s of the last) and 3 for each coin. A hop is 0.12 s at the fastest (5 points: a new row on
// a sprint and a coin, 42 a second); a charged hop is 0.2 s and two rows (7 points: 35 a second).
// A round ends at row 1,500 (a stage's own, much shorter), so at most 8,000 points. The board's limits: 8,000 and 50 a second.
import { mulberry32 } from '../../shared/rng.js';

export const COLS = 7; // columns run -7..7
export const HOP_COOLDOWN = 0.12;
export const FAR_COOLDOWN = 0.2; // a charged hop (two cells) takes longer
export const SPRINT_GAP = 0.7; // a new row within this long of the last one keeps a sprint going
export const SPRINT_AFTER = 5; // new rows in a row, and from then on each pays double
export const EAGLE_WARN = 7; // seconds without a hop until the warning
export const EAGLE_AT = 11; // …until the eagle takes the chicken
export const FINISH_ROW = 1500;
export const COIN_POINTS = 3;
export const BACK_LIMIT = 4; // you can't hop more than this many rows behind your furthest
export const HALF = 0.2; // the chicken's half width, in columns
const RIVER_EDGE = COLS + 0.7; // a log carries you this far before the screen's edge takes you
const WIDE = 36; // a lane's loop is at least this wide, so every lane is full of traffic

/**
 * Levels: how much space the traffic leaves (gap), how fast it goes (speed) and how much a point
 * is worth (mult; Mudah scores half, so an easy road can't top the board). Biasa sits between a
 * road that was too easy (Mudah) and one that was too hard (what Susah now is); the points a round can make never go past the board's limits at any level.
 */
export const LEVELS = {
  mudah: { name: 'Mudah', gap: 1.8, speed: 0.6, mult: 0.5, hint: 'Trafik jarang dan perlahan. Mata separuh.' },
  biasa: { name: 'Biasa', gap: 1.3, speed: 0.85, mult: 1, hint: 'Lorong laju yang jarang, lorong perlahan yang rapat.' },
  susah: { name: 'Susah', gap: 1, speed: 1.1, mult: 1, hint: 'Trafik rapat dan laju.' },
};

export const VEHICLES = {
  motor: { len: 0.8, speed: 1.2 },
  kereta: { len: 1.4, speed: 1 },
  van: { len: 1.7, speed: 0.9 },
  bas: { len: 3, speed: 0.75 },
};

/** The pace of traffic: 1 at the start, 1.4 by row 400. */
export const pace = (row) => 1 + Math.min(0.4, row / 1000);

function rngFor(seed, row, salt) {
  return mulberry32((Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(row + 1, 0x85ebca6b) ^ Math.imul(salt, 0xc2b2ae35)) >>> 0);
}
const between = (rng, a, b) => a + rng() * (b - a);
const pick = (rng, list) => list[Math.floor(rng() * list.length)];

/** Which kind each row is: runs of one kind, so the road feels like terrain, not noise. */
const RUNS = { grass: [1, 3], road: [1, 2], river: [1, 2], rail: [1, 1] };
function kinds(seed, stage = null) {
  const finish = stage ? stage.rows : FINISH_ROW;
  const mix = stage?.mix ?? { road: 0.4, river: 0.3, rail: 0.15, grass: 0.15 };
  const cut = [mix.road, mix.road + mix.river, mix.road + mix.river + mix.rail];
  const list = [];
  const pads = []; // pads[r]: a river row of lotus leaves, not logs (a whole run is one or the other)
  const rng = mulberry32((seed ^ 0x51ed270b) >>> 0);
  const push = (kind) => {
    const [lo, hi] = RUNS[kind];
    const n = lo + Math.floor(rng() * (hi - lo + 1));
    const leaves = kind === 'river' && list.length >= (stage ? 8 : 30) && rng() < (stage ? stage.leaves : 0.4);
    for (let i = 0; i < n; i++) { pads[list.length] = leaves; list.push(kind); }
  };
  for (let i = 0; i < 3; i++) list.push('grass'); // a safe start
  while (list.length < finish + 40) {
    const r = list.length;
    const prev = list[r - 1];
    const roll = rng();
    // Water and rails need somewhere to stand either side, so they follow grass or a road only.
    let kind = roll < cut[0] ? 'road' : roll < cut[1] ? 'river' : roll < cut[2] ? 'rail' : 'grass';
    if (r < 12 && kind === 'river') kind = 'road';
    if (r < 25 && kind === 'rail') kind = 'road';
    if (kind === prev) kind = 'grass';
    if (prev === 'road' && kind === 'road') kind = 'grass';
    if ((kind === 'river' || kind === 'rail') && (prev === 'river' || prev === 'rail')) kind = 'grass';
    // After a long road (3+ rows) always grass: a breather.
    if (prev === 'road' && list[r - 2] === 'road' && list[r - 3] === 'road') kind = 'grass';
    push(kind);
  }
  // A stage ends on calm grass: the chequered line is its own row, with two grass rows before it.
  if (stage) for (const r of [finish - 2, finish - 1, finish, finish + 1]) list[r] = 'grass';
  return { list, pads };
}

/** A lane's moving things, spaced round a loop: `n` things of length `len`, each `step` apart. */
function lane(rng, { lens, gap, speedBase, scale }) {
  const dir = rng() < 0.5 ? -1 : 1;
  const things = [];
  const centres = [];
  let cursor = 0;
  // Each gap is its own length (never under gap[0]), so the traffic has a rhythm of bunches and
  // gaps instead of a regular row; the loop closes with one more gap.
  while (cursor < WIDE || centres.length < 2) {
    const len = pick(rng, lens);
    centres.push({ c: cursor + len / 2, len });
    cursor += len + between(rng, gap[0], gap[1]);
  }
  const period = cursor;
  const off = rng() * period;
  for (const { c, len } of centres) things.push({ at: (c + off) % period, len, kind: len });
  return { dir, period, things, speed: speedBase * scale };
}

/** The world: `world.row(r)` is the description of row r (made once, then kept). */
export function createWorld(seed, level = 'biasa', stage = null) {
  const L = stage ?? LEVELS[level] ?? LEVELS.biasa; // a stage brings its own gap and speed
  const { list: kindList, pads: padRow } = kinds(seed, stage);
  const cache = new Map();
  // Lotus leaves: a wandering path (one column to the left or right at most from row to row)
  // three leaves wide, so there is always a way on and room to side-step; more leaves round it.
  const padCol = (r) => {
    let s = r;
    while (s > 0 && padRow[s - 1] && kindList[s - 1] === 'river') s--;
    let c = Math.floor(rngFor(seed, s, 11)() * 5) - 2;
    for (let i = s + 1; i <= r; i++) c = Math.max(-COLS + 1, Math.min(COLS - 1, c + Math.floor(rngFor(seed, i, 11)() * 3) - 1));
    return c;
  };
  // One column on each run of grass that stays free of trees, so a run can always be crossed.
  const freeCol = (r) => {
    let s = r;
    while (s > 0 && kindList[s - 1] === 'grass') s--;
    return Math.floor(rngFor(seed, s, 7)() * (2 * COLS + 1)) - COLS;
  };
  function make(r) {
    const kind = r >= 0 && r < kindList.length ? kindList[r] : 'grass'; // behind the start and past the end: grass
    const rng = rngFor(seed, r, 1);
    const scale = pace(r);
    const row = { r, kind };
    if (kind === 'grass') {
      row.trees = [];
      row.coins = [];
      if (stage && r === stage.rows) row.finish = true; // the chequered line: bare
      else if (r >= 3) {
        const free = freeCol(r);
        const want = Math.floor(rng() * 4); // 0–3 trees
        for (let tries = 0; row.trees.length < want && tries < 20; tries++) {
          const c = Math.floor(rng() * (2 * COLS + 1)) - COLS;
          if (c === free || row.trees.some((t) => Math.abs(t - c) < 3)) continue; // never boxed in
          row.trees.push(c);
        }
      }
      if (!row.finish && r >= 3 && rng() < 0.28) {
        const c = Math.floor(rng() * (2 * COLS + 1)) - COLS;
        if (!row.trees.includes(c)) row.coins.push(c);
      }
    } else if (kind === 'road') {
      // Three kinds of lane, as on a real road: slow and heavy (buses, vans; bunched up), ordinary
      // cars, and fast and sparse (motorbikes, small cars).
      const cls = rng();
      const fast = cls > 0.65, heavy = cls < 0.3;
      const type = fast ? (rng() < 0.55 ? [VEHICLES.motor.len] : [VEHICLES.kereta.len]) : heavy ? (rng() < 0.5 ? [VEHICLES.bas.len] : [VEHICLES.van.len, VEHICLES.van.len]) : [VEHICLES.kereta.len, VEHICLES.van.len];
      const speedBase = fast ? between(rng, 2.4, 3.2) : heavy ? between(rng, 1, 1.5) : between(rng, 1.6, 2.3);
      const base = (r < 20 ? [6.5, 11] : [4.5, 9]).map((g) => g * L.gap * (fast ? 1.4 : heavy ? 0.8 : 1));
      Object.assign(row, lane(rng, { lens: type, gap: base, speedBase: speedBase * L.speed, scale }));
      row.coins = rng() < 0.12 ? [Math.floor(rng() * (2 * COLS + 1)) - COLS] : [];
    } else if (kind === 'river' && padRow[r]) {
      const c = padCol(r);
      row.pads = [];
      for (let x = -COLS; x <= COLS; x++) if (Math.abs(x - c) <= 1 || rng() < 0.22) row.pads.push(x);
      row.coins = [];
    } else if (kind === 'river') {
      Object.assign(row, lane(rng, { lens: [2, 3, 3], gap: [0.7, 1.5], speedBase: between(rng, 0.6, 1.2) * Math.min(1, L.speed + 0.2), scale: 1 + (scale - 1) * 0.3 }));
    } else { // rail: a train sweeps the whole row every `cycle` seconds, after a warning
      row.dir = rng() < 0.5 ? -1 : 1;
      row.cycle = between(rng, 6, 9);
      row.off = rng() * row.cycle;
      row.coins = [];
    }
    return row;
  }
  return {
    seed,
    row(r) {
      let v = cache.get(r);
      if (!v) { v = make(r); cache.set(r, v); }
      return v;
    },
    drop(r) { cache.delete(r); },
  };
}

/** Where thing `i` of a road or river lane is (its centre) at time `t`. */
export function thingX(row, i, t) {
  const th = row.things[i];
  const p = (((th.at + row.dir * row.speed * t) % row.period) + row.period) % row.period;
  return p - row.period / 2;
}

/** Rail: 'idle', 'warn' (lights and bell) or 'pass' (the train is on the row), and the train's span. */
const TRAIN_WARN = 2.8;
const TRAIN_PASS = 1.1;
const TRAIN_LEN = 22;
export function trainAt(row, t) {
  const c = (((t + row.off) % row.cycle) + row.cycle) % row.cycle;
  if (c < row.cycle - TRAIN_WARN) return { phase: 'idle' };
  if (c < row.cycle - TRAIN_PASS) return { phase: 'warn' };
  const s = (c - (row.cycle - TRAIN_PASS)) / TRAIN_PASS;
  const head = row.dir * (-14 + s * 38);
  const tail = head - row.dir * TRAIN_LEN;
  return { phase: 'pass', head, lo: Math.min(head, tail), hi: Math.max(head, tail) };
}

/** The log (or lotus leaf) under a chicken at x, or -1. */
export function logAt(row, x, t) {
  if (row.pads) return row.pads.includes(Math.round(x)) ? 0 : -1;
  for (let i = 0; i < row.things.length; i++) {
    if (Math.abs(x - thingX(row, i, t)) <= row.things[i].len / 2 + 0.1) return i;
  }
  return -1;
}

/** The vehicle (or -1) the chicken at x would be hit by. */
export function hitBy(row, x, t) {
  for (let i = 0; i < row.things.length; i++) {
    if (Math.abs(x - thingX(row, i, t)) < row.things[i].len / 2 + HALF) return i;
  }
  return -1;
}

const trainHits = (row, x, t) => {
  const tr = trainAt(row, t);
  return tr.phase === 'pass' && x + HALF > tr.lo && x - HALF < tr.hi;
};

/** A new round. `seed` makes the same road for everyone who has it. */
export function newGame(seed, level = 'biasa', stage = null) {
  return {
    seed,
    level: LEVELS[level] ? level : 'biasa',
    stage: stage?.n ?? 0, // 0 = the endless road, else the stage's number
    finish: stage ? stage.rows : FINISH_ROW, // the row that ends the round
    world: createWorld(seed, LEVELS[level] ? level : 'biasa', stage),
    t: 0,
    row: 0,
    x: 0,
    max: 0, // the furthest row reached
    coins: 0,
    points: 0,
    idle: 0,
    cooldown: 0,
    taken: new Set(), // coins picked up, as "row,col"
    log: -1, // the log being ridden
    over: null, // null, or { cause: 'kereta' | 'bas' | 'keretapi' | 'sungai' | 'helang' | 'tepi' | 'tamat' }
    hops: 0,
    streak: 0, // new rows reached in a row, each within SPRINT_GAP of the last
    bestStreak: 0,
    lastRowAt: -99,
    supports: 0, // logs and leaves landed on
    rails: new Set(), // rail rows landed on
  };
}

const DIRS = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };

/**
 * Hops: 'up' | 'down' | 'left' | 'right'; `far` is a charged hop of two cells (over a gap, a tree
 * or a lane's worth of nothing: only where it lands counts). Returns { ok, events } where the
 * events are { type: 'hop' | 'row' | 'coin' | 'dead', … }. Not ok when you are dead, mid-cooldown,
 * or the way is blocked (a tree where you land, the side, or too far back).
 */
export function hop(s, dir, far = false) {
  const events = [];
  if (s.over || s.cooldown > 0 || !DIRS[dir]) return { ok: false, events };
  const [dx, dz] = DIRS[dir];
  const n = far ? 2 : 1;
  const row = s.row + dz * n;
  if (row < 0 || row < s.max - BACK_LIMIT) return { ok: false, events };
  // From a log the chicken is between columns: it lands on the nearest one.
  const x = Math.round(s.x) + dx * n;
  if (x < -COLS || x > COLS) return { ok: false, events };
  const next = s.world.row(row);
  if (next.kind === 'grass' && next.trees.includes(x)) return { ok: false, events };
  s.row = row;
  s.x = x;
  s.cooldown = far ? FAR_COOLDOWN : HOP_COOLDOWN;
  s.idle = 0;
  s.hops++;
  s.log = -1;
  events.push({ type: 'hop', dir, far });
  if (row > s.max) {
    const gained = row - s.max;
    s.max = row;
    // A sprint: new rows in quick succession, and from the fifth the rows pay double.
    s.streak = s.t - s.lastRowAt <= SPRINT_GAP ? s.streak + gained : gained;
    s.lastRowAt = s.t;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
    s.points += gained * (s.streak >= SPRINT_AFTER ? 2 : 1);
    events.push({ type: 'row', row, streak: s.streak });
  }
  // A coin on this cell.
  if (next.coins?.includes(x)) {
    const key = `${row},${x}`;
    if (!s.taken.has(key)) {
      s.taken.add(key);
      s.coins++;
      s.points += COIN_POINTS;
      events.push({ type: 'coin', row, x });
    }
  }
  if (next.kind === 'river') {
    s.log = logAt(next, x, s.t);
    if (s.log < 0) die(s, 'sungai', events);
    else s.supports++;
  } else if (next.kind === 'rail') {
    s.rails.add(row);
  }
  if (!s.over && s.max >= s.finish) { s.over = { cause: 'tamat' }; events.push({ type: 'dead', cause: 'tamat' }); }
  // Landed under a vehicle or the train.
  if (!s.over) check(s, events);
  return { ok: true, events };
}

function die(s, cause, events) {
  s.over = { cause };
  events.push({ type: 'dead', cause });
}

/** Whether something is on the chicken's cell right now. */
function check(s, events) {
  const row = s.world.row(s.row);
  if (row.kind === 'road') {
    const i = hitBy(row, s.x, s.t);
    if (i >= 0) die(s, row.things[i].len >= VEHICLES.bas.len ? 'bas' : 'kereta', events);
  } else if (row.kind === 'rail') {
    if (trainHits(row, s.x, s.t)) die(s, 'keretapi', events);
  }
}

/** Moves the clock on by `dt` seconds (call in steps of at most 1/30 s). Returns the events. */
export function step(s, dt) {
  const events = [];
  if (s.over) return events;
  s.t += dt;
  s.cooldown = Math.max(0, s.cooldown - dt);
  s.idle += dt;
  const row = s.world.row(s.row);
  if (row.kind === 'river') {
    // Ride the log; if it has gone (or carried you to the edge), you are in the river.
    const i = logAt(row, s.x, s.t);
    if (s.log >= 0 && i >= 0 && !row.pads) s.x += row.dir * row.speed * dt;
    else if (i < 0) die(s, 'sungai', events);
    s.log = i;
    if (!s.over && Math.abs(s.x) > RIVER_EDGE) die(s, 'tepi', events);
  } else {
    check(s, events);
  }
  if (!s.over && s.idle >= EAGLE_AT) die(s, 'helang', events);
  return events;
}

/** Seconds of the eagle's warning left (0 when none). The scene shows it coming. */
export const eagleWarning = (s) => (s.over || s.idle < EAGLE_WARN ? 0 : EAGLE_AT - s.idle);

/** The points a round is worth at its level (Mudah halves them). */
export const scored = (s) => Math.round(s.points * LEVELS[s.level].mult);
