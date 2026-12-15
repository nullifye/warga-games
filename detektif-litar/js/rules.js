// Detektif Litar rules: a round is one case. Rooms are lit in power order, the safe may be tried,
// and one accusation ends it. Pure functions on plain state (tests/rules.test.mjs), seeded so the
// Cabaran Harian is the same case for everyone.
//
// Points, for a right accusation only: the level's base; +¼ base for each room still dark (the
// case can't be settled before the third room, so accusing before it is a guess); +0.3 base for
// the safe; minus 1% of base for each action past the rooms' par (40% at most); never under 40%.
import { mulberry32, hashString } from '../../shared/rng.js';
import { makeCase } from './case.js';
import { solved } from './puzzles.js';

export const LEVELS = {
  mudah: { name: 'Mudah', base: 100, hint: 'Jubin 4 × 4 · get AND, OR · 3 talian · 5 komponen' },
  sederhana: { name: 'Sederhana', base: 150, hint: 'Jubin 5 × 5 · 4 jenis get · 4 talian · 7 komponen' },
  susah: { name: 'Susah', base: 200, hint: 'Jubin 6 × 6 · nota operator tanpa jawapan terus · 9 komponen' },
};
export const ROOMS = 4;
export const SAFE_TRIES = 3;
export const DARK_BONUS = 0.25;
export const SAFE_BONUS = 0.3;
export const MAX_PENALTY = 0.4;

/** Cabaran Harian: one case at Sederhana, the same for everyone that day. */
export const DAILY = { level: 'sederhana' };
export const dailySeed = (date) => `detektif-litar:${date}`;

/**
 * The board's limits. A right accusation with every other room dark and the safe open is the most
 * a case can score. A case can't be accused within MIN_CASE_S of opening (main.js waits for it), so
 * the points a second are bounded too.
 */
export const MIN_CASE_S = 2;
export const MAX_POINTS = Math.round(Math.max(...Object.values(LEVELS).map((l) => l.base)) * (1 + (ROOMS - 1) * DARK_BONUS + SAFE_BONUS));
export const MAX_PER_SECOND = Math.ceil(MAX_POINTS / MIN_CASE_S);

export function newRound({ level = 'mudah', seed = 1, daily = false } = {}) {
  const rng = mulberry32(typeof seed === 'string' ? hashString(seed) : seed);
  const c = makeCase(level, rng);
  return { level, daily, ...c, lit: Array(ROOMS).fill(false), out: [], safeTries: SAFE_TRIES, safeOpen: false, accused: null, over: false, endReason: null, points: 0 };
}

export const litCount = (r) => r.lit.filter(Boolean).length;
/** The room whose puzzle is open to play: the first dark one (power flows in order). */
export const nextRoom = (r) => r.lit.indexOf(false);

/** After an action in room i: lights it once its puzzle is solved. True when it just lit. */
export function checkRoom(r, i) {
  if (r.over || r.lit[i] || i !== nextRoom(r) || !solved(r.rooms[i].P)) return false;
  r.lit[i] = true;
  return true;
}

/** The player's own marks on the suspects' cards. */
export function toggleOut(r, i) {
  r.out = r.out.includes(i) ? r.out.filter((x) => x !== i) : [...r.out, i];
}

/** A try at the safe: 'open', 'wrong' or 'locked' (no tries left, or already open). */
export function trySafe(r, code) {
  if (r.over || r.safeOpen || r.safeTries <= 0) return 'locked';
  if (code.every((d, i) => d === r.safe.code[i])) { r.safeOpen = true; return 'open'; }
  r.safeTries--;
  return 'wrong';
}

/** Actions past par, over the rooms lit. */
export const extraActions = (r) => r.rooms.reduce((s, room, i) => s + (r.lit[i] ? Math.max(0, room.P.taps - room.P.par) : 0), 0);

export function scoreParts(r, right) {
  const { base } = LEVELS[r.level];
  if (!right) return { base: 0, dark: 0, safe: 0, penalty: 0, points: 0 };
  const dark = (ROOMS - litCount(r)) * DARK_BONUS * base;
  const safe = r.safeOpen ? SAFE_BONUS * base : 0;
  const penalty = Math.min(MAX_PENALTY * base, extraActions(r) * base / 100);
  const points = Math.round(Math.max(MAX_PENALTY * base, base + dark + safe - penalty));
  return { base, dark: Math.round(dark), safe: Math.round(safe), penalty: Math.round(penalty), points };
}

/** The one accusation: ends the case. Needs at least one room lit. */
export function accuse(r, i) {
  if (r.over || !litCount(r)) return null;
  const right = i === r.culprit;
  r.accused = i;
  r.points = scoreParts(r, right).points;
  end(r, right ? 'right' : 'wrong');
  return { right, points: r.points };
}

export function end(r, reason) {
  if (r.over) return;
  r.over = true;
  r.endReason = reason;
}

export function summary(r) {
  return {
    points: r.points,
    right: r.endReason === 'right',
    accused: r.accused,
    culprit: r.culprit,
    lit: litCount(r),
    safeOpen: r.safeOpen,
    parts: scoreParts(r, r.endReason === 'right'),
    rooms: r.rooms.map((room, i) => ({ kind: room.kind, name: room.name, lit: r.lit[i], taps: room.P.taps, par: room.P.par, text: room.text, rules: room.rules })),
  };
}
