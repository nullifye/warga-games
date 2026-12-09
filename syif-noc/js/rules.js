// Syif NOC rules: a shift of tickets, the score and the summary. Pure functions on plain state
// with a seeded random-number generator, so they are unit-tested (tests/rules.test.mjs) and the
// Cabaran Harian gives everyone the same shift.
//
// A shift is TICKETS tickets, one at a time, each a question with 2 to 4 choices: subnet tickets
// (subnet.js), firewall tickets (firewall.js), configuration tickets (config.js), installation
// tickets (pasang.js), some of them cabling a small lab by hand, and diagnosis tickets (diagnos.js:
// a user's fault, what their PC printed, and its cause). A right answer scores the level's base, plus up
// to half again for speed, times the streak; a wrong one shows why, and the streak starts again.
import { mulberry32, hashString } from '../../shared/rng.js';
import { randomSubnetTicket, shuffled } from './subnet.js';
import { firewallTicket } from './firewall.js';
import { configTicket } from './config.js';
import { pasangTicket } from './pasang.js';
import { randomDiagnosTicket, diagnosDeck } from './diagnos.js';

/** 15: Campur gives each of the 5 types 3 tickets. */
export const TICKETS = 15;

/**
 * Levels. base: points for a right answer before the speed bonus and the streak. fast: answered
 * within this many seconds, by ticket type, +50% of the base, then less and less, none from twice
 * that (a firewall list is quicker to read than a subnet to work out; a config takes longest).
 */
export const LEVELS = {
  mudah: { name: 'Mudah', base: 10, fast: { subnet: 8, firewall: 6, config: 14, pasang: 8, diagnos: 10 }, hint: 'Subnet /24–/30 · ACL 3 baris · konfigurasi asas' },
  sederhana: { name: 'Sederhana', base: 20, fast: { subnet: 12, firewall: 9, config: 20, pasang: 12, diagnos: 14 }, hint: 'Subnet /16–/30 · ACL dengan subnet · laluan dan trunk' },
  susah: { name: 'Susah', base: 40, fast: { subnet: 18, firewall: 14, config: 26, pasang: 16, diagnos: 18 }, hint: 'Subnet /8–/30 · ACL bertindih · OSPF, PoE' },
};

export const TYPES = {
  campur: { name: 'Campur', hint: 'Semua jenis, 3 setiap satu' },
  subnet: { name: 'Subnet', hint: 'Rangkaian, broadcast, host, mask' },
  firewall: { name: 'Firewall', hint: 'Baca ACL: permit atau deny' },
  config: { name: 'Konfigurasi', hint: 'Arahan IOS, cari kesilapan, ramal show' },
  pasang: { name: 'Pasang', hint: 'Kabel, media, switch, bajet PoE' },
  diagnos: { name: 'Diagnos', hint: 'Baca ipconfig, ping, tracert: cari puncanya' },
};

/** Cabaran Harian: one shift at Sederhana, mixed, the same tickets for everyone that day. */
export const DAILY = { level: 'sederhana', type: 'campur' };
export const dailySeed = (date) => `syif-noc:${date}`;

/** The streak: ×2 from 3 right in a row, ×3 from 6. */
export const multiplier = (streak) => (streak >= 6 ? 3 : streak >= 3 ? 2 : 1);

/** A ticket's fast time: its own (a wiring ticket's, by its cables), or its type's at the level. */
export const fastFor = (level, t) => t.fast ?? (LEVELS[level] ?? LEVELS.mudah).fast[t.type] ?? 10;

export function speedBonus(level, type, seconds, fast = fastFor(level, { type })) {
  return 0.5 * Math.min(1, Math.max(0, (2 * fast - seconds) / fast));
}

export function pointsFor(level, type, streak, seconds, fast = undefined) {
  const { base } = LEVELS[level] ?? LEVELS.mudah;
  return Math.round(base * (1 + speedBonus(level, type, seconds, fast)) * multiplier(streak));
}

/**
 * The board's limits. Each ticket shows for at least MIN_TICKET_S (the choices open after a short
 * look, then the answer shows), so a ticket scores at most MAX_PER_SECOND a second. MAX_POINTS is
 * a perfect, instant Susah shift as the streak really builds (×1, ×1, ×2, ×2, ×2, then ×3): 2,280,
 * not 15 × the ×3 ticket, so the board can turn away a score no shift can reach.
 */
export const MIN_TICKET_S = 1.2;
const TOP_TICKET = Math.max(...Object.values(LEVELS).map((l) => l.base)) * 1.5;
export const MAX_TICKET_POINTS = TOP_TICKET * 3;
export const MAX_POINTS = Array.from({ length: TICKETS }, (_, i) => Math.round(TOP_TICKET * multiplier(i + 1)))
  .reduce((a, b) => a + b, 0);
export const MAX_PER_SECOND = Math.ceil(MAX_TICKET_POINTS / MIN_TICKET_S);

export const TICKET_TYPES = ['subnet', 'firewall', 'config', 'pasang', 'diagnos'];

/** The order of a shift's tickets: for Campur, an even share of each type, shuffled. */
export function ticketTypes(type, rng) {
  if (type !== 'campur') return Array(TICKETS).fill(type);
  const each = TICKETS / TICKET_TYPES.length;
  return shuffled(TICKET_TYPES.flatMap((t) => Array(each).fill(t)), rng);
}

const MAKE = { subnet: randomSubnetTicket, firewall: firewallTicket, config: configTicket, pasang: pasangTicket, diagnos: randomDiagnosTicket };
export function makeTicket(type, level, rng) {
  return { type, ...MAKE[type](level, rng) };
}

export function newRound({ level = 'mudah', type = 'campur', seed = 1, daily = false } = {}) {
  const rng = mulberry32(typeof seed === 'string' ? hashString(seed) : seed);
  // A shift's diagnosis tickets come from one deck: every cause before any comes back (diagnos.js).
  const diagnos = diagnosDeck(level, rng);
  const tickets = ticketTypes(type, rng).map((t) => (t === 'diagnos' ? { type: t, ...diagnos() } : makeTicket(t, level, rng)));
  return { level, type, daily, tickets, index: 0, score: 0, streak: 0, bestStreak: 0, answered: [], over: false, endReason: null };
}

export const currentTicket = (r) => (r.over ? null : r.tickets[r.index] ?? null);

/**
 * Choice `given` (an index) for the current ticket, `seconds` after the choices opened. A wiring
 * ticket answers 0 (done) or 1 (not done), with `misses` failed checks first: each costs a quarter.
 */
export function answer(r, given, seconds, misses = 0) {
  const t = currentTicket(r);
  if (!t) return { right: false, points: 0 };
  const right = given === t.answer;
  let points = 0;
  if (right) {
    r.streak++;
    r.bestStreak = Math.max(r.bestStreak, r.streak);
    points = Math.round(pointsFor(r.level, t.type, r.streak, seconds, t.fast) * Math.max(0, 1 - misses / 4));
    r.score += points;
  } else {
    r.streak = 0;
  }
  r.answered.push({ type: t.type, kind: t.kind, prompt: t.prompt, detail: t.detail, lines: t.lines, packetLine: t.packetLine, note: t.note,
    choices: t.choices, answer: t.answer, given, right, seconds, points, explain: t.explain });
  r.index++;
  if (r.index >= r.tickets.length) end(r, 'all');
  return { right, points };
}

export function end(r, reason) {
  if (r.over) return;
  r.over = true;
  r.endReason = reason;
}

export function summary(r) {
  const n = r.answered.length;
  const right = r.answered.filter((x) => x.right).length;
  const byType = TICKET_TYPES.filter((t) => r.answered.some((x) => x.type === t)).map((type) => {
    const all = r.answered.filter((x) => x.type === type);
    const ok = all.filter((x) => x.right).length;
    return { type, name: TYPES[type].name, total: all.length, right: ok, pct: Math.round((ok / all.length) * 100) };
  });
  return {
    score: r.score,
    total: n,
    right,
    accuracy: n ? Math.round((right / n) * 100) : 0,
    bestStreak: r.bestStreak,
    avgSeconds: n ? r.answered.reduce((s, x) => s + x.seconds, 0) / n : 0,
    byType,
    missed: r.answered.filter((x) => !x.right),
  };
}
