// Cantum's helper: the hint (Petunjuk) and the solve-it-for-me run (Tunjuk jalan). Both start
// from the level as it is now, wherever the student and the pieces are.
//
// planMoves: which pieces to move, and where the student must be (or what to collect) first. A
// best-first search over layouts, steered towards the layout the level had before it was
// shuffled (level.goal, puzzle.js shuffleLevel), but it stops at the first layout where the
// student can really get to the door (reach.js, as the level generator checks it).
//
// hopInputs: how to get the student one hop along a route (reach.js route): a short search over
// the real step() physics from the game's own state, lamps and ghost and all, so playing the
// inputs back in the game does exactly what the search saw.
import { P, PLAYER, LAMP, createState, canPlace, rebuildGrid, setTurn, canTurn, piecesUnderPlayer, lockReason, tileAt, step, lamps } from './puzzle.js';
import { reach, touches, route, standsAt } from './reach.js';

// ---------- where things are ----------


/** The standing cell the student is in now (feet tile), or the one they'll land in. */
export function studentCell(s) {
  const pl = s.player;
  const feet = Math.floor(pl.y + PLAYER.h - 0.05);
  const mid = Math.floor(pl.x + PLAYER.w / 2);
  for (const x of [mid, Math.floor(pl.x), Math.floor(pl.x + PLAYER.w - 1e-6)]) if (standsAt(s, x, feet)) return [x, feet];
  for (let y = feet + 1; y < s.rows * P; y++) if (standsAt(s, mid, y)) return [mid, y];
  return null;
}

/**
 * The pieces locked while the student stands in cell (x, y) (puzzle.js piecesUnderPlayer),
 * anywhere in it: standing in a cell is having the middle of the body over it, so the body
 * may reach half a body-width past either side.
 */
function lockedAt(s, x, y) {
  const keep = s.player;
  const out = new Set();
  for (const px of [x - PLAYER.w / 2, x + 1 - PLAYER.w / 2 - 1e-3]) {
    s.player = { x: px, y: y + 1 - PLAYER.h };
    for (const p of piecesUnderPlayer(s)) out.add(p);
  }
  s.player = keep;
  return out;
}

/**
 * lockedAt, worked out once for each kind of cell: what's locked depends only on the piece the
 * cell is in and how near it is to that piece's edges.
 */
function lockCache(s) {
  const memo = new Map();
  return (x, y) => {
    const lx = x % P;
    const ly = y % P;
    const k = `${Math.floor(x / P)},${Math.floor(y / P)}|${lx < 2 ? lx : lx > P - 3 ? lx : 'm'}|${ly < 3 ? ly : ly > P - 3 ? ly : 'm'}`;
    let out = memo.get(k);
    if (!out) memo.set(k, (out = lockedAt(s, x, y)));
    return out;
  };
}

// ---------- which pieces to move ----------

/** A small binary heap on .f (lowest first). */
function heap() {
  const a = [];
  return {
    get size() { return a.length; },
    push(v) {
      a.push(v);
      for (let i = a.length - 1; i > 0;) {
        const j = (i - 1) >> 1;
        if (a[j].f <= a[i].f) break;
        [a[i], a[j]] = [a[j], a[i]];
        i = j;
      }
    },
    pop() {
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        a[0] = last;
        for (let i = 0; ;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < a.length && a[l].f < a[m].f) m = l;
          if (r < a.length && a[r].f < a[m].f) m = r;
          if (m === i) break;
          [a[i], a[m]] = [a[m], a[i]];
          i = m;
        }
      }
      return top;
    },
  };
}

/**
 * What the planner needs to know about the game now, as plain data (it can go to a worker):
 * the level, where each piece is, the student's cell, the card and the gates.
 */
export function snapshotFor(s) {
  if (s.pieces.some((p) => p.c == null)) return null; // a piece is up in a drag
  const cell = studentCell(s);
  if (!cell) return null;
  return { level: s.level, layout: s.pieces.map((p) => [p.c, p.r, p.rot]), cell, hasKey: s.hasKey, gateOpen: s.gateOpen };
}

/** A 53-bit hash of a layout and a few small numbers (for the search's seen-sets). */
function hashOf(lay, a, b) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ a;
  for (let i = 0; i < lay.length; i++) {
    h1 = Math.imul(h1 ^ (lay[i] + 7), 0x01000193);
    h2 = Math.imul(h2 ^ (lay[i] + 3), 0x5bd1e995);
  }
  h1 = Math.imul(h1 ^ a, 0x01000193) ^ Math.imul(b + 1, 0x9e3779b1);
  h2 = Math.imul(h2 ^ b, 0x5bd1e995);
  return (h1 >>> 0) * 0x200000 + ((h2 >>> 0) & 0x1fffff);
}

/**
 * A way to the door from `snap` (snapshotFor): { steps, moves }; { dead: true } if there is
 * none at all (pieces turned or moved where they can't come back from: the player can do that);
 * or null if none was found in the time. steps, in order:
 *   { get: ['T'|'K'…], id, c, r, rot, turn, at: [x, y] }  collect these first (the switch, the
 *     card), stand somewhere the piece isn't locked (`at` is one place), then move piece `id`
 *     to slot (c, r), or turn it a quarter turn (to `rot`);
 *   { get: […], door: true }  last: collect these, then walk to the door.
 * Weighted best-first: close to the fewest moves, and quick.
 */
export function planMoves(snap, { maxMs = 2500, maxNodes = 150000, weight = 2 } = {}) {
  if (!snap) return null;
  const t0 = Date.now();
  const s = createState(snap.level);
  s.noGhost = true;
  const n = s.pieces.length;
  const W = s.cols * P;
  const slots = s.cols * s.rows;

  // Steering: the route pieces (r…) back where they were before the shuffle, turned as they
  // were. Decoys (d…) only count when they are in a route piece's way.
  const goal = snap.level.goal ?? {};
  const aim = s.pieces.map((p) => (p.id.startsWith('r') && goal[p.id] ? goal[p.id] : null));
  const occ = new Int16Array(slots);
  const guess = (lay) => {
    occ.fill(-1);
    for (let i = 0; i < n; i++) occ[lay[i * 3 + 1] * s.cols + lay[i * 3]] = i;
    let h = 0;
    for (let i = 0; i < n; i++) {
      const g = aim[i];
      if (!g) continue;
      if (lay[i * 3] !== g[0] || lay[i * 3 + 1] !== g[1]) {
        h += 1;
        if (occ[g[1] * s.cols + g[0]] >= 0) h += 1;
      }
      h += (g[2] - lay[i * 3 + 2] + 4) % 4;
    }
    return h;
  };
  const setLayout = (lay) => {
    s.pieces.forEach((p, i) => {
      p.c = lay[i * 3];
      p.r = lay[i * 3 + 1];
      if (p.rot !== lay[i * 3 + 2]) setTurn(p, lay[i * 3 + 2]);
    });
    rebuildGrid(s);
  };

  const lay0 = new Int8Array(snap.layout.flat());
  const first = { lay: lay0, who: snap.cell, key: snap.hasKey, gate: snap.gateOpen, g: 0, f: weight * guess(lay0), prev: null, move: null };
  const open = heap();
  open.push(first);
  const closed = new Set();
  const queued = new Set();
  let nodes = 0;
  while (open.size) {
    if (++nodes > maxNodes || (nodes % 64 === 0 && Date.now() - t0 > maxMs)) return null;
    const st = open.pop();
    setLayout(st.lay);
    s.gateOpen = st.gate;
    let cells = reach(s, st.who[0], st.who[1]);
    if (!s.gateOpen && touches(s, cells, 'T')) {
      s.gateOpen = true;
      cells = reach(s, st.who[0], st.who[1]);
    }
    const gate = s.gateOpen;
    const key = st.key || (s.needsKey && touches(s, cells, 'K'));
    let low = Infinity;
    for (const [x, y] of cells) low = Math.min(low, y * W + x);
    const ck = hashOf(st.lay, low, (key ? 1 : 0) + (gate ? 2 : 0));
    if (closed.has(ck)) continue;
    closed.add(ck);
    const get = [...(gate && !st.gate ? ['T'] : []), ...(key && !st.key ? ['K'] : [])];
    if (touches(s, cells, 'E') && (key || !s.needsKey)) {
      const steps = [{ get, door: true }];
      for (let k = st; k.prev; k = k.prev) steps.unshift(k.move);
      return { steps, moves: st.g };
    }
    // Where the student waits matters only by which pieces that locks: one cell for each such
    // group, the one they're in first (so most hints need no walking).
    const groups = new Map();
    const lockOf = lockCache(s);
    for (const [x, y] of [st.who, ...cells]) {
      const locked = lockOf(x, y);
      const g = [...locked].map((p) => s.pieces.indexOf(p)).sort((a, b) => a - b).join(',');
      if (!groups.has(g)) groups.set(g, { at: [x, y], locked });
    }
    for (const { at, locked } of groups.values()) {
      for (let i = 0; i < n; i++) {
        const m = s.pieces[i];
        if (m.pin || locked.has(m)) continue;
        const add = (c, r, rot, turn) => {
          const lay = st.lay.slice();
          lay[i * 3] = c;
          lay[i * 3 + 1] = r;
          lay[i * 3 + 2] = rot;
          const tk = hashOf(lay, at[1] * W + at[0], (key ? 1 : 0) + (gate ? 2 : 0));
          if (queued.has(tk)) return;
          queued.add(tk);
          const g = st.g + 1;
          open.push({ lay, who: at, key, gate, g, f: g + weight * guess(lay), prev: st, move: { get, id: m.id, c, r, rot, turn, at } });
        };
        for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
          if (!s.grid[r][c] && canPlace(s, m, c, r)) add(c, r, m.rot, false);
        }
        if (canTurn(m)) {
          const was = m.rot;
          setTurn(m, was + 1);
          if (canPlace(s, m, m.c, m.r)) add(m.c, m.r, m.rot, true);
          setTurn(m, was);
        }
      }
    }
  }
  return { dead: true };
}

// ---------- walking the student ----------

/** The next cells to walk to, to stand somewhere `goal(x, y)` holds (start cell first), or null. */
export function walkRoute(s, goal) {
  const at = studentCell(s);
  return at && route(s, at[0], at[1], goal);
}

/** A goal for walkRoute: a cell where the student touches a tile of `kind` (the switch, the card, the door), as reach.js touches() counts it. */
export const touchesTile = (s, kind) => (x, y) => tileAt(s, x, y) === kind || tileAt(s, x, y - 1) === kind;

/** Whether a swinging lamp can reach the student standing in cell (x, y) at some point of its swing. */
function underLamp(s, x, y) {
  const x0 = x + (1 - PLAYER.w) / 2;
  const y0 = y + 1 - PLAYER.h;
  for (const l of lamps(s)) {
    for (let i = 0; i <= 24; i++) {
      const a = LAMP.swing * (i / 12 - 1);
      const bx = l.ax + Math.sin(a) * LAMP.rope;
      const by = l.ay + Math.cos(a) * LAMP.rope;
      const nx = Math.max(x0, Math.min(bx, x0 + PLAYER.w));
      const ny = Math.max(y0, Math.min(by, y0 + PLAYER.h));
      if ((nx - bx) ** 2 + (ny - by) ** 2 < (LAMP.r + 0.15) ** 2) return true;
    }
  }
  return false;
}

/** A goal for walkRoute: a cell, clear of the lamps, from which `piece` can be moved. */
export const freeing = (s, piece) => (x, y) => !lockedAt(s, x, y).has(piece) && !underLamp(s, x, y);

/**
 * The next cell of `path` (from walkRoute) to head for: the next one, unless it's under a
 * swinging lamp, then the first one past it that isn't (stopping under a lamp is a knock).
 */
export function nextStop(s, path) {
  for (let i = 1; i < path.length; i++) if (i === path.length - 1 || !underLamp(s, ...path[i])) return path[i];
  return null;
}

function snapshot(s) {
  return {
    player: { ...s.player }, t: s.t, calm: s.calm, hasKey: s.hasKey, gateOpen: s.gateOpen, won: s.won,
    lockedShown: s.lockedShown, ghostMap: s.ghostMap, ghosts: s.ghosts.map((g) => ({ ...g })),
  };
}

function restore(s, snap) {
  Object.assign(s, snap, { player: { ...snap.player }, ghosts: snap.ghosts.map((g) => ({ ...g })) });
}

const ACTIONS = [];
for (const dir of [1, -1, 0]) for (const jump of [false, true]) ACTIONS.push({ dir, jump });
ACTIONS.push({ dir: 0, jump: false, down: true });
const HOLD = 6; // steps an action is held for, in the search (0.05 s)

/**
 * Inputs (one per step of DT, as step() takes them) that take the student from where they are to
 * stand in cell `to`, found by a search over the real physics. `ends(ev)` counts an event as
 * arriving too (the win, picking up the card); with `needEvent`, only that does. Leaves `s` as
 * it was. null if no way was found within the budget (a ghost in the way, say).
 */
export function hopInputs(s, prevJump, to, { budget = 2500, ends = () => false, needEvent = false } = {}) {
  const home = snapshot(s);
  const target = { x: to[0] + 0.5, y: to[1] + 1 - PLAYER.h / 2 };
  const there = (pl) => {
    const cx = Math.floor(pl.x + PLAYER.w / 2);
    const fy = Math.floor(pl.y + PLAYER.h - 0.05);
    return cx === to[0] && fy === to[1] && (pl.onGround || pl.blown);
  };
  const far = (pl) => Math.abs(pl.x + PLAYER.w / 2 - target.x) + Math.abs(pl.y + PLAYER.h / 2 - target.y);
  const timed = s.ghosts.length > 0 || s.pieces.some((p) => p.c != null && p.map.some((row) => row.includes('L')));
  const keyOf = (pl, t) => `${Math.round(pl.x * 6)},${Math.round(pl.y * 6)},${Math.round(pl.vy)},${pl.onGround}${timed ? `,${Math.round(t * 4)}` : ''}`;
  const open = heap();
  open.push({ snap: home, held: prevJump, inputs: null, f: far(s.player) });
  const seen = new Set();
  let found = null;
  for (let n = 0; n < budget && open.size && !found; n++) {
    const cur = open.pop();
    for (const a of ACTIONS) {
      restore(s, cur.snap);
      let held = cur.held;
      let bad = false;
      let done = false;
      const ins = [];
      for (let i = 0; i < HOLD && !done; i++) {
        const input = { left: a.dir < 0, right: a.dir > 0, down: Boolean(a.down), jump: a.jump, jumpPressed: a.jump && !held };
        held = a.jump;
        ins.push(input);
        const ev = step(s, input);
        if (ev.some((e) => e.type === 'spike' || e.type === 'lamp' || e.type === 'ghost')) bad = true;
        else if (ev.some(ends) || (!needEvent && there(s.player))) done = true;
        if (bad) break;
      }
      if (bad) continue;
      const inputs = { ins, prev: cur.inputs };
      if (done) {
        found = inputs;
        break;
      }
      const k = keyOf(s.player, s.t);
      if (seen.has(k)) continue;
      seen.add(k);
      open.push({ snap: snapshot(s), held, inputs, f: far(s.player) + (s.t - home.t) * 0.5 });
    }
  }
  restore(s, home);
  if (!found) return null;
  const out = [];
  for (let k = found; k; k = k.prev) out.unshift(...k.ins);
  return out;
}

// ---------- what to show, what to do ----------

/** Where the first tile of `kind` is on the mat (world tiles), or null. */
function tileCell(s, kind) {
  for (const p of s.pieces) {
    if (p.c == null) continue;
    for (let y = 0; y < P; y++) {
      const x = p.map[y].indexOf(kind);
      if (x >= 0) return [p.c * P + x, p.r * P + y];
    }
  }
  return null;
}

/**
 * What a plan step asks of the player right now, for the hint and the run:
 *   { kind: 'T' | 'K' | 'door', cell }  go to the switch, the card, the door (cell: where it is);
 *   { kind: 'free', piece, cell, slot, turn }  walk to `cell` first: from here the piece is locked;
 *   { kind: 'move', piece, slot } | { kind: 'turn', piece }  then move or turn the piece.
 * null if the step no longer fits the level (a piece moved since): plan again.
 */
export function explain(s, st) {
  if (!st) return null;
  for (const g of st.get) {
    if (g === 'T' && !s.gateOpen) return { kind: 'T', cell: tileCell(s, 'T') };
    if (g === 'K' && !s.hasKey) return { kind: 'K', cell: tileCell(s, 'K') };
  }
  if (st.door) return { kind: 'door', cell: tileCell(s, 'E') };
  const piece = s.pieces.find((p) => p.id === st.id);
  if (!piece || piece.c == null || piece.pin) return null;
  const slot = st.turn ? null : [st.c, st.r];
  if (st.turn ? piece.rot === st.rot : piece.c === st.c && piece.r === st.r) return null;
  if (lockReason(s, piece) === 'player') return { kind: 'free', piece, cell: st.at, slot, turn: st.turn };
  return { kind: st.turn ? 'turn' : 'move', piece, slot };
}

/**
 * The solve-it-for-me run (Tunjuk jalan), one decision at a time, with nothing drawn: the game
 * (main.js) and the tests carry the decisions out. pilot.next(s, prevJump) gives one of:
 *   { kind: 'plan' }               ask planMoves(snapshotFor(s)), then pilot.setPlan(the answer);
 *   { kind: 'walk', inputs, guide }  play the inputs through step(), one a step (stop early if the
 *                                  student is sent back to the start), then ask again;
 *   { kind: 'move', piece, c, r, guide } | { kind: 'turn', piece, guide }  if it can't be done,
 *                                  pilot.failed(); else pilot.done();
 *   { kind: 'wait', seconds }      step with no input for a moment (a ghost in the way), then ask;
 *   { kind: 'stuck' }              no way found: give up.
 * guide is explain()'s answer, to show what is being done.
 */
export function autopilot() {
  let steps = null;
  let i = 0;
  let fails = 0;
  let asks = 0;
  const again = () => {
    steps = null;
    return ++fails > 6 ? { kind: 'stuck' } : { kind: 'plan' };
  };
  return {
    setPlan(plan) {
      if (!plan?.steps) {
        fails = 99;
        return;
      }
      steps = plan.steps;
      i = 0;
    },
    failed() {
      steps = null;
      fails++;
    },
    /** Plan afresh, without counting it as going wrong (the game was paused mid-move, say). */
    replan() {
      steps = null;
    },
    done() {
      fails = 0;
      i++;
    },
    next(s, prevJump) {
      if (fails > 6 || ++asks > 3000) return { kind: 'stuck' };
      if (!steps) return { kind: 'plan' };
      const guide = explain(s, steps[i]);
      if (!guide) return again();
      const walk = (goal, ends) => {
        const path = walkRoute(s, goal);
        if (!path) return again();
        const to = path.length === 1 ? path[0] : nextStop(s, path);
        const last = to === path.at(-1);
        const inputs = hopInputs(s, prevJump, to, { ends: ends ?? (() => false), needEvent: Boolean(ends) && last });
        if (!inputs) return ++fails > 8 ? { kind: 'stuck' } : { kind: 'wait', seconds: 0.5 };
        return { kind: 'walk', inputs, guide };
      };
      switch (guide.kind) {
        case 'T': return walk(touchesTile(s, 'T'), (e) => e.type === 'gate');
        case 'K': return walk(touchesTile(s, 'K'), (e) => e.type === 'key');
        case 'door': return walk(touchesTile(s, 'E'), (e) => e.type === 'win');
        case 'free': return walk(freeing(s, guide.piece));
        case 'turn': return { kind: 'turn', piece: guide.piece, guide };
        default: return { kind: 'move', piece: guide.piece, c: guide.slot[0], r: guide.slot[1], guide };
      }
    },
  };
}
