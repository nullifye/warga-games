// Cantum's levels, made up afresh every time: a random board, a random route of rooms from the
// student's start to the Dewan Kuliah door (rooms whose openings line up), random hazards on it
// (lamps, spikes, fans, a gate and its switch), maybe the kad matrik somewhere along it, maybe
// the hantu, and look-alike decoy rooms around it. Every edge's tabs and sockets are random too.
// The route is checked with the student's reach (reach.js) before the level is used, so it can
// always be done; shuffleLevel (puzzle.js) then scrambles it in ways that can always be undone.
import { P, DIRS, createState, canPlace, rebuildGrid, setTurn, tileAt, checkLevel, shuffleLevel } from './puzzle.js';
import { reach, touches } from './reach.js';
import { ROOM } from './levels.js';

/** A small seeded random number generator (mulberry32): the same seed, the same level. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = [
  'Kafe Siswa', 'Perpustakaan', 'Dewan Makan', 'Kolej Kediaman', 'Surau', 'Makmal Komputer',
  'Pusat Sukan', 'Bilik Tutorial', 'Stesen Bas', 'Tasik Kampus', 'Fakulti Sains', 'Pejabat HEP',
  'Kedai Fotostat', 'Padang', 'Koperasi', 'Bangunan Canselori', 'Gelanggang', 'Laluan Pejalan Kaki',
];

// ---------- the rooms ----------

const mirror = (map) => map.map((row) => [...row].reverse().join(''));
const strip = (map, ch) => map.map((row) => row.replaceAll(ch, '.'));

/** Where the openings are on each edge (top, right, bottom, left): tile positions along it. */
function openings(map) {
  const out = [[], [], [], []];
  for (let i = 1; i < P - 1; i++) {
    if (map[0][i] === 'o') out[0].push(i);
    if (map[i][P - 1] === 'o') out[1].push(i);
    if (map[P - 1][i] === 'o') out[2].push(i);
    if (map[i][0] === 'o') out[3].push(i);
  }
  return out.map((a) => a.join(','));
}

function kinds() {
  const plain = {
    hall: ROOM.hall, shaft: ROOM.shaft, stairs: ROOM.stairs, cornerDown: ROOM.cornerDown,
    spikes: ROOM.spikes, climb: ROOM.climb, hallHigh: ROOM.hallHigh, shaftR: ROOM.shaftR,
    lampHall: ROOM.lampHall, fanUp: ROOM.fanUp, gateDown: ROOM.gateDown, crossUp: ROOM.crossUp,
    dropR: strip(ROOM.cardDropR, 'K'), drop: strip(ROOM.cardDrop, 'K'), riseR: strip(ROOM.cardUp, 'K'),
  };
  const starts = { startR: ROOM.startR, startHoleR: ROOM.startHoleR, startHole: ROOM.startHole };
  const doors = { doorL: ROOM.doorL, doorTop: ROOM.doorTop, doorBottom: ROOM.doorBottom, doorTopR: ROOM.doorTopR, doorHighL: ROOM.doorHighL };
  const both = (set) => Object.entries(set).flatMap(([name, map]) => {
    const m = mirror(map);
    const same = m.every((row, y) => row === map[y]);
    return same ? [{ name, map }] : [{ name, map }, { name: `${name}~`, map: m }];
  });
  const add = (list) => list.map((k) => ({ ...k, open: openings(k.map), hazard: /[L^F]/.test(k.map.join('')), gate: k.map.join('').includes('G') }));
  return { rooms: add(both(plain)), starts: add(both(starts)), doors: add(both(doors)) };
}
const KINDS = kinds();

// ---------- making one ----------

const pick = (rand, a) => a[Math.floor(rand() * a.length)];
const shuffled = (rand, a) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/** How big and how busy level n (0-based) of a run is. */
export function levelSize(n) {
  const cols = 3 + (n >= 2) + (n >= 6);
  const rows = 3 + (n >= 4) + (n >= 7);
  return { cols, rows, route: Math.min(cols * rows - 3, 2 + Math.floor(n * 0.8)), hazard: Math.min(0.75, 0.25 + n * 0.07) };
}

/**
 * A route of rooms: [{ kind, c, r, in (edge it's entered by), out }], start first, door last,
 * each room's exit openings meeting the next room's entry openings exactly.
 */
function route(rand, cols, rows, middle, hazard) {
  const used = new Set();
  const key = (c, r) => `${c},${r}`;
  const path = [];
  const roomWeight = (k) => (k.hazard || k.gate ? hazard : 1 - hazard);
  const go = (c, r, kind, din, left) => {
    path.push({ kind, c, r, in: din, out: -1 });
    used.add(key(c, r));
    for (const dout of shuffled(rand, [0, 1, 2, 3])) {
      if (dout === din || !kind.open[dout]) continue;
      const nc = c + DIRS[dout][0];
      const nr = r + DIRS[dout][1];
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || used.has(key(nc, nr))) continue;
      const need = kind.open[dout];
      const back = (dout + 2) % 4;
      path.at(-1).out = dout;
      if (left === 0) {
        const doors = KINDS.doors.filter((k) => k.open[back] === need);
        if (doors.length) {
          path.push({ kind: pick(rand, doors), c: nc, r: nr, in: back, out: -1 });
          return true;
        }
        continue;
      }
      // Rooms that fit, hazards more often as the run goes on; at most one gate per level.
      const fit = KINDS.rooms.filter((k) => k.open[back] === need && !(k.gate && path.some((p) => p.kind.gate)));
      const order = fit.map((k) => ({ k, w: rand() * (0.2 + roomWeight(k)) })).sort((a, b) => b.w - a.w);
      for (const { k } of order.slice(0, 4)) if (go(nc, nr, k, back, left - 1)) return true;
    }
    path.pop();
    used.delete(key(c, r));
    return false;
  };
  for (let n = 0; n < 40; n++) {
    const start = pick(rand, KINDS.starts);
    if (go(Math.floor(rand() * cols), Math.floor(rand() * rows), start, -1, middle)) return path;
  }
  return null;
}

const EDGE = (rand) => { const x = rand(); return x < 0.4 ? 'f' : x < 0.75 ? 's' : 't'; };

/** Edges for a piece: its route joins as given, openings on a tab or socket, the rest anything. */
function edgesFor(rand, kind, joins = {}) {
  return [0, 1, 2, 3].map((d) => joins[d] ?? (kind.open[d] ? (rand() < 0.5 ? 's' : 't') : EDGE(rand))).join('');
}

/** Where the student can get to in the level's own layout, card and gate as they are. */
function reachable(s) {
  for (const p of s.pieces) for (let y = 0; y < P; y++) {
    const x = p.map[y].indexOf('S');
    if (x >= 0) return reach(s, p.c * P + x, p.r * P + y);
  }
  return [];
}

/** Puts `ch` on a tile of a piece's map (a new map). */
const putTile = (map, x, y, ch) => map.map((row, j) => (j === y ? row.slice(0, x) + ch + row.slice(x + 1) : row));

/**
 * Level n (0-based) of a run, made from `rand`: { name, cols, rows, pieces } with the
 * pieces where they make the way through (shuffleLevel scrambles them).
 */
export function generateLevel(n, rand = Math.random) {
  const size = levelSize(n);
  for (let attempt = 0; attempt < 300; attempt++) {
    const { cols, rows } = size;
    const path = route(rand, cols, rows, size.route, size.hazard);
    if (!path) continue;
    // Tabs and sockets: each join a tab one side, a socket the other.
    const joins = path.map(() => ({}));
    for (let i = 0; i + 1 < path.length; i++) {
      const d = path[i].out;
      const tab = rand() < 0.5;
      joins[i][d] = tab ? 't' : 's';
      joins[i + 1][(d + 2) % 4] = tab ? 's' : 't';
    }
    let pieces = path.map((p, i) => ({ id: `r${i}`, edges: edgesFor(rand, p.kind, joins[i]), slot: [p.c, p.r], map: p.kind.map }));
    const level = { name: pick(rand, NAMES), cols, rows, pieces };
    let s = createState(level);
    if (!s.pieces.every((p) => canPlace(s, p, p.c, p.r))) continue;
    // The gate's switch: somewhere the student gets to with the gate still shut.
    if (path.some((p) => p.kind.gate)) {
      const cells = reachable(s).filter(([x, y]) => {
        const p = s.grid[Math.floor(y / P)][Math.floor(x / P)];
        return p && p.id !== 'r0' && tileAt(s, x, y) === '.';
      });
      if (!cells.length) continue;
      const [x, y] = pick(rand, cells);
      const p = pieces.find((q) => q.slot[0] === Math.floor(x / P) && q.slot[1] === Math.floor(y / P));
      p.map = putTile(p.map, x % P, y % P, 'T');
      s = createState(level);
      s.gateOpen = true;
    }
    // The way must reach the door.
    let cells = reachable(s);
    if (!touches(s, cells, 'E')) continue;
    // The kad matrik (more often as the run goes on): on the way, away from the start room.
    if (rand() < Math.min(0.75, 0.4 + n * 0.05)) {
      const spots = cells.filter(([x, y]) => {
        const p = s.grid[Math.floor(y / P)][Math.floor(x / P)];
        return p && p.id !== 'r0' && tileAt(s, x, y) === '.' && tileAt(s, x, y - 1) !== 'E';
      });
      if (spots.length) {
        const [x, y] = pick(rand, spots);
        const p = pieces.find((q) => q.slot[0] === Math.floor(x / P) && q.slot[1] === Math.floor(y / P));
        p.map = putTile(p.map, x % P, y % P, 'K');
      }
    }
    // Decoys around it: rooms that look as if they might help.
    const want = Math.round(cols * rows * 0.8) - pieces.length;
    s = createState(level);
    for (let k = 0, tries = 0; k < want && tries < want * 6; tries++) {
      const kind = pick(rand, KINDS.rooms.filter((r) => !r.gate));
      const piece = { id: `d${k}`, edges: edgesFor(rand, kind), slot: [0, 0], map: kind.map };
      const q = { ...piece, base: piece.map, baseEdges: piece.edges, c: null, r: null, pin: false };
      const spots = [];
      for (let rot = 0; rot < 4; rot++) {
        setTurn(q, rot);
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!s.grid[r][c] && canPlace(s, q, c, r)) spots.push([c, r, rot]);
      }
      if (!spots.length) continue;
      const [c, r, rot] = pick(rand, spots);
      pieces.push({ ...piece, slot: [c, r], rot });
      s = createState(level);
      k++;
    }
    // The hantu (more often as the run goes on): in some room other than the start.
    if (rand() < Math.min(0.85, 0.25 + n * 0.08)) {
      const homes = pieces.filter((p) => p.id !== 'r0');
      const p = pick(rand, homes);
      const free = [];
      for (let y = 1; y < P - 2; y++) for (let x = 1; x < P - 1; x++) if (p.map[y][x] === '.' && p.map[y + 1][x] === '.') free.push([x, y]);
      if (free.length) {
        const [x, y] = pick(rand, free);
        // The decoy maps are turned by rot; H goes in the unturned map, which is what's stored.
        p.map = putTile(p.map, x, y, 'H');
      }
    }
    // Check it all once more, as it will be played (card in hand, gate as the switch leaves it).
    s = createState(level);
    let all = reachable(s);
    if (touches(s, all, 'T')) {
      s.gateOpen = true;
      all = reachable(s);
    }
    if (!touches(s, all, 'E') || (s.needsKey && !touches(s, all, 'K'))) continue;
    if (s.pieces.some((p) => !canPlace(s, p, p.c, p.r))) continue;
    rebuildGrid(s);
    return level;
  }
  throw new Error(`no level ${n} could be made`);
}

/**
 * Whether a level can be done as it lies, no piece moved: the switch and the card as the student
 * finds them (the same cautious reach as the generator's check).
 */
export function solvedAsIs(level) {
  const s = createState(level);
  let all = reachable(s);
  if (touches(s, all, 'T')) {
    s.gateOpen = true;
    all = reachable(s);
  }
  return touches(s, all, 'E') && (!s.needsKey || touches(s, all, 'K'));
}

/**
 * Level n of a run, ready to play: made up, checked and scrambled (puzzle.js shuffleLevel). A
 * scramble that leaves the way through already open is thrown away: there would be no puzzle,
 * and a free door to farm points from.
 */
export function playLevel(n, rand = Math.random) {
  for (let tries = 0; tries < 40; tries++) {
    const level = checkLevel(generateLevel(n, rand));
    for (let k = 0; k < 6; k++) {
      const sh = shuffleLevel(level, rand);
      if (!solvedAsIs(sh)) return sh;
    }
  }
  throw new Error(`no level ${n} could be scrambled`);
}
