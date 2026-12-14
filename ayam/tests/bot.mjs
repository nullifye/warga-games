// A careful made-up player for the tests: looks a little ahead before every hop, waits for gaps,
// rides logs and keeps away from the train. It proves every road the game makes can be crossed.
import { hop, step, logAt, hitBy, trainAt, HOP_COOLDOWN, COLS, BACK_LIMIT, HALF } from '../js/rules.js';

const WINDOW = 0.45; // how long a cell must stay safe

/** Is cell (r, x) safe to stand on from time t until t + span? */
function safe(s, r, x, t, span = WINDOW) {
  const row = s.world.row(r);
  for (let dt = 0; dt <= span + 1e-9; dt += 0.05) {
    if (row.kind === 'road' && hitBy(row, x, t + dt) >= 0) return false;
    if (row.kind === 'rail') {
      const tr = trainAt(row, t + dt + 0.9); // keep a margin: no train, no warning, within a second
      if (tr.phase !== 'idle') return false;
      if (trainAt(row, t + dt).phase !== 'idle') return false;
    }
    if (row.kind === 'river' && logAt(row, x, t + dt) < 0) return false;
  }
  return true;
}

const free = (s, r, x) => {
  if (r < 0 || r < s.max - BACK_LIMIT || x < -COLS || x > COLS) return false;
  const row = s.world.row(r);
  return !(row.kind === 'grass' && row.trees.includes(x));
};

/** A leaf worth landing on: from it the leaves run on to a column with a leaf (or ground) above. */
function viable(s, r, x) {
  const row = s.world.row(r);
  if (!row.pads) return true;
  const above = s.world.row(r + 1);
  const ok = (c) => (above.pads ? above.pads.includes(c) : above.kind !== 'river');
  for (const dx of [1, -1]) {
    for (let c = x; row.pads.includes(c); c += dx) if (ok(c)) return true;
  }
  return false;
}

/** Plays `seconds` of game time. Returns the state when the round ends or the time is up. */
export function play(s, seconds, { dt = 1 / 60 } = {}) {
  const stats = { waited: 0 };
  while (!s.over && s.t < seconds) {
    if (s.cooldown <= 0) act(s);
    step(s, dt);
  }
  return stats;
}

function act(s) {
  const x = Math.round(s.x);
  const t = s.t; // a hop lands at once
  const up = s.row + 1;
  // Escape first: the cell I stand on isn't safe for the next moment.
  const here = s.world.row(s.row);
  const ahead = s.x + (here.kind === 'river' ? (here.dir || 0) * (here.speed || 0) * 0.5 : 0);
  const staying = here.kind === 'river'
    ? logAt(here, ahead, s.t + 0.5) >= 0 && Math.abs(ahead) < COLS + 0.1
    : safe(s, s.row, s.x, s.t, 0.3);
  if (free(s, up, x) && safe(s, up, x, t) && viable(s, up, x)) { hop(s, 'up'); return; }
  if (!staying) {
    for (const d of ['up', 'left', 'right', 'down']) {
      const dx = d === 'left' ? -1 : d === 'right' ? 1 : 0;
      const dr = d === 'up' ? 1 : d === 'down' ? -1 : 0;
      if (free(s, s.row + dr, x + dx) && safe(s, s.row + dr, x + dx, t, 0.3)) { hop(s, d); return; }
    }
    return;
  }
  // A tree ahead: side-step toward a free column.
  const upRow = s.world.row(up);
  if (upRow.kind === 'grass' && upRow.trees.includes(x)) {
    for (const dx of [1, -1]) {
      if (free(s, s.row, x + dx) && safe(s, s.row, x + dx, t, 0.3) && !upRow.trees.includes(x + dx)) { hop(s, dx > 0 ? 'right' : 'left'); return; }
    }
    for (const dx of [1, -1]) {
      if (free(s, s.row, x + dx) && safe(s, s.row, x + dx, t, 0.3)) { hop(s, dx > 0 ? 'right' : 'left'); return; }
    }
    if (free(s, s.row - 1, x) && safe(s, s.row - 1, x, t, 0.3)) { hop(s, 'down'); return; }
  }
  // Lotus leaves ahead or underfoot: walk along the leaves to a column with a leaf (or ground) above.
  if (upRow.pads || here.pads) {
    for (const dx of [1, -1]) {
      for (let k = 1; k <= 8; k++) {
        const c = x + dx * k;
        if (!free(s, s.row, c) || !safe(s, s.row, c, t, 0.1)) break; // the leaves run out
        if (free(s, up, c) && safe(s, up, c, t, 0.1)) { hop(s, dx > 0 ? 'right' : 'left'); return; }
      }
    }
  }
  // Waiting too long: shuffle sideways to keep the eagle off (on solid ground only).
  if (s.idle > 6 && (here.kind !== 'river' || here.pads)) {
    for (const dx of [1, -1]) {
      if (free(s, s.row, x + dx) && safe(s, s.row, x + dx, t, 0.3)) { hop(s, dx > 0 ? 'right' : 'left'); return; }
    }
  }
}
