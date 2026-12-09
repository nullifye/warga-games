import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TICKETS, LEVELS, DAILY, MAX_POINTS, MAX_PER_SECOND, MIN_TICKET_S, MAX_TICKET_POINTS,
  TICKET_TYPES, TYPES, newRound, answer, summary, dailySeed, multiplier, pointsFor, currentTicket,
} from '../js/rules.js';
import { pasangTicket } from '../js/pasang.js';
import { mulberry32 } from '../../shared/rng.js';

test('Cabaran Harian: the same shift for everyone on a day, another the next day', () => {
  const a = newRound({ ...DAILY, seed: dailySeed('2026-12-08'), daily: true });
  const b = newRound({ ...DAILY, seed: dailySeed('2026-12-08'), daily: true });
  const c = newRound({ ...DAILY, seed: dailySeed('2026-12-09'), daily: true });
  assert.deepEqual(a.tickets, b.tickets);
  assert.notDeepEqual(a.tickets, c.tickets);
  assert.equal(a.tickets.length, TICKETS);
  // 15 tickets, Campur: 3 of each of the 5 types.
  assert.equal(TICKETS, 15);
  for (const type of TICKET_TYPES) assert.equal(a.tickets.filter((t) => t.type === type).length, 3);
});

test('a shift\'s diagnosis tickets are all different causes in Campur, and never one twice in a row on their own', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const mixed = newRound({ level: 'sederhana', type: 'campur', seed }).tickets.filter((t) => t.type === 'diagnos');
    assert.equal(new Set(mixed.map((t) => t.kind)).size, mixed.length);
    const only = newRound({ level: 'mudah', type: 'diagnos', seed }).tickets;
    for (let i = 1; i < only.length; i++) assert.notEqual(only[i].kind, only[i - 1].kind);
  }
});

test('Main Bebas by type: only that type', () => {
  for (const type of TICKET_TYPES) {
    const r = newRound({ level: 'susah', type, seed: 3 });
    assert.ok(r.tickets.every((t) => t.type === type));
  }
});

test('the streak multiplies: ×2 from 3 right, ×3 from 6; a wrong answer starts it again', () => {
  assert.deepEqual([0, 1, 2, 3, 5, 6, 12].map(multiplier), [1, 1, 1, 2, 2, 3, 3]);
  const r = newRound({ level: 'mudah', type: 'subnet', seed: 5 });
  for (let i = 0; i < 3; i++) answer(r, currentTicket(r).answer, 100);
  assert.equal(r.streak, 3);
  assert.equal(r.score, 10 + 10 + 20);
  const wrong = (currentTicket(r).answer + 1) % currentTicket(r).choices.length;
  assert.deepEqual(answer(r, wrong, 1), { right: false, points: 0 });
  assert.equal(r.streak, 0);
});

test('speed: +50% within the fast time, nothing from twice it', () => {
  assert.equal(pointsFor('sederhana', 'subnet', 1, 5), 30);
  assert.equal(pointsFor('sederhana', 'subnet', 1, 18), 25);
  assert.equal(pointsFor('sederhana', 'subnet', 1, 24), 20);
  assert.equal(pointsFor('sederhana', 'firewall', 1, 9), 30);
});

test('a shift ends after its last ticket, and the summary adds up', () => {
  const r = newRound({ ...DAILY, seed: 11 });
  r.tickets.forEach((t, i) => answer(r, i % 5 === 0 ? (t.answer + 1) % t.choices.length : t.answer, 4));
  assert.ok(r.over);
  assert.equal(r.endReason, 'all');
  assert.equal(currentTicket(r), null);
  const s = summary(r);
  assert.equal(s.total, TICKETS);
  assert.equal(s.right, TICKETS - 3);
  assert.equal(s.missed.length, 3);
  assert.equal(s.byType.reduce((n, t) => n + t.total, 0), TICKETS);
  assert.ok(s.missed.every((m) => m.explain));
});

test('the server bound holds: a perfect instant Susah shift stays within MAX_POINTS and the rate', () => {
  const r = newRound({ level: 'susah', type: 'campur', seed: 1 });
  while (!r.over) answer(r, currentTicket(r).answer, 0);
  // The bound is exact: a perfect instant shift reaches it, so it turns away only what no shift can score.
  assert.equal(r.score, MAX_POINTS);
  assert.equal(MAX_TICKET_POINTS, LEVELS.susah.base * 1.5 * 3);
  assert.ok(r.score / (TICKETS * MIN_TICKET_S) <= MAX_PER_SECOND);
  assert.equal(MAX_POINTS, 2280); // 60 × (1 + 1 + 2 + 2 + 2 + 3 × 10)
  assert.equal(MAX_PER_SECOND, 150);
});

test('every ticket type can be picked on its own, and has a name for the result screen', () => {
  for (const t of TICKET_TYPES) assert.ok(TYPES[t]?.name, t);
  assert.equal(Object.keys(TYPES).length, 6); // Campur and the 5 types: two rows of three on the picker
});

test('every level has a fast time for every ticket type (the bonus bar needs one)', () => {
  for (const L of Object.values(LEVELS)) for (const t of TICKET_TYPES) assert.ok(L.fast[t] > 0);
});

test('a wiring ticket: its own fast time, and each failed check costs a quarter', () => {
  const wire = (seed) => ({ type: 'pasang', ...pasangTicket('susah', mulberry32(seed), 'wire') });
  const r = newRound({ level: 'susah', type: 'pasang', seed: 2 });
  r.tickets = [wire(1), wire(2), wire(3), wire(4)];
  const fast = r.tickets[0].fast;
  assert.equal(fast, 40);
  assert.equal(answer(r, 0, fast).points, 60); // within its fast time: the full bonus
  assert.equal(answer(r, 0, 2 * fast, 1).points, 30); // no bonus, one miss: 40 × 0.75
  assert.equal(answer(r, 0, 2 * fast, 2).points, 40); // two misses: 40 × 0.5, then ×2 for the third in a row
  assert.deepEqual(answer(r, 1, 1, 3), { right: false, points: 0 });
});
