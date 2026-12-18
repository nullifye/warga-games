import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyLevel } from '../daily.js';
import { dailyConfig } from '../daily-config.js';
import { createDailyService } from '../server/local-daily.mjs';

const profile = (id) => ({ p_player_id: id, p_nickname: id, p_user_type: 'pelajar', p_campus: 'Shah Alam' });
const flawless = { throws: 1, answers: 1 };
const miss = { throws: 2, answers: 1 };
const wrong = { throws: 2, answers: 2 };
const report = (api, open, player, p_rounds) => api.finish({ ...profile(player), p_attempt_id: open.attempt_id, p_rounds });

test('daily is the same for two players and every released mascot is in rotation', () => {
  const api = createDailyService({ now: () => new Date('2026-12-11T15:59:59Z') });
  const { attempt_id: one, ...a } = api.open(profile('A'));
  const { attempt_id: two, ...b } = api.open(profile('B'));
  assert.notEqual(one, two);
  assert.deepEqual(a, b);
  assert.deepEqual(dailyLevel(a).mission.rounds, dailyLevel(b).mission.rounds);
  const eightDays = Array.from({ length: 8 }, (_, index) => dailyConfig('2026-12-' + (11 + index)));
  assert.equal(new Set(eightDays.map(day => day.mascot)).size, 8);
  for (const day of eightDays) assert.equal(new Set(day.questions).size, 3);
});

test('240 → 280 → 260 keeps 280 and increases the total only by 40', () => {
  const api = createDailyService({ now: () => new Date('2026-12-11T15:59:59Z') });
  const start = () => api.open(profile('A'));
  const first = start(), improved = start(), lower = start();
  assert.deepEqual(report(api, first, 'A', [miss, wrong, miss]), { date: first.date, points: 240, best: 240, total: 240 });
  assert.deepEqual(report(api, improved, 'A', [miss, flawless, flawless]), { date: first.date, points: 280, best: 280, total: 280 });
  assert.deepEqual(report(api, lower, 'A', [flawless, wrong, miss]), { date: first.date, points: 260, best: 280, total: 280 });
  assert.deepEqual(report(api, improved, 'A', [flawless, flawless, flawless]), { date: first.date, points: 280, best: 280, total: 280 });
  for (const scope of [true, false]) {
    const rows = api.top({ p_today: scope, p_player_id: 'A' });
    assert.equal(rows[0].total_points, 280);
    assert.equal(rows[0].plays, 1);
    assert.ok(rows[0].is_me);
  }
  assert.throws(() => report(api, start(), 'A', [flawless, flawless]), /tiga pusingan/);
  assert.throws(() => report(api, start(), 'B', [flawless, flawless, flawless]), /tidak dijumpai/);
});

test('the attempt keeps its Malaysia date across midnight and a new attempt has the next date', () => {
  let time = new Date('2026-12-11T15:59:59Z');
  const api = createDailyService({ now: () => time });
  const yesterday = api.open(profile('A'));
  time = new Date('2026-12-11T16:00:01Z');
  const today = api.open(profile('A'));
  assert.equal(yesterday.date, '2026-12-11');
  assert.equal(today.date, '2026-12-12');
  assert.notEqual(today.mascot, yesterday.mascot);
  assert.notDeepEqual(today.questions, yesterday.questions);
  assert.notEqual(today.pattern, yesterday.pattern);
  report(api, yesterday, 'A', [flawless, flawless, flawless]);
  assert.deepEqual(api.top({ p_today: true }), []);
  assert.equal(report(api, today, 'A', [flawless, flawless, flawless]).total, 600);
  assert.equal(api.top({ p_today: true })[0].total_points, 300);
  assert.equal(api.top({ p_today: false })[0].total_points, 600);
});

test('an uninstalled production daily RPC shows a clear status and preserves other errors', async () => {
  const { dailyRPC, dailyUnavailable } = await import('../daily.js');
  const unavailable = async (url, request) => {
    assert.match(url, /\/rpc\/arked_ar_daily_open$/);
    assert.deepEqual(JSON.parse(request.body), { p_player_id: 'A' });
    return Response.json({ code: 'PGRST202', message: 'Could not find the function in the schema cache' }, { status: 404 });
  };
  await assert.rejects(dailyRPC('open', { p_player_id: 'A' }, unavailable), {
    code: 'PGRST202', message: dailyUnavailable,
  });
  await assert.rejects(dailyRPC('open', {}, async () =>
    Response.json({ code: '42501', message: 'Akaun disekat.' }, { status: 403 })), {
    code: '42501', message: 'Akaun disekat.',
  });
});

test('missing RPC falls back to the same Malaysia schedule, with no ranking attempt', async () => {
  const { dailyTicket } = await import('../daily.js');
  const missing = async () => Response.json({ code: 'PGRST202' }, { status: 404 });
  const before = new Date('2026-12-14T15:59:59Z');
  const after = new Date('2026-12-14T16:00:00Z');
  const preview = await dailyTicket('today', {}, missing, before);
  const attempt = await dailyTicket('open', { p_player_id: 'A' }, missing, before);
  assert.deepEqual(preview, { ...dailyConfig('2026-12-14'), deviceOnly: true });
  assert.deepEqual(attempt, preview);
  assert.equal(attempt.attempt_id, undefined);
  assert.equal(dailyLevel(attempt).mission.rounds.length, 3);
  assert.equal((await dailyTicket('open', {}, missing, after)).date, '2026-12-15');
  const ranked = { ...dailyConfig('2026-12-14'), attempt_id: 'server-attempt' };
  assert.deepEqual(await dailyTicket('open', {}, async () => Response.json(ranked), before), ranked);
  await assert.rejects(dailyTicket('open', {}, async () =>
    Response.json({ code: '42501', message: 'Akaun disekat.' }, { status: 403 }), before), { code: '42501' });
});

test('device records retain only the best score for each day in separate storage', async () => {
  const { readDeviceBest, saveDeviceBest } = await import('../daily.js');
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  assert.deepEqual([240, 280, 260].map(points => saveDeviceBest('2026-12-14', points, storage)), [240, 280, 280]);
  assert.equal(readDeviceBest('2026-12-15', storage), null);
  assert.equal(saveDeviceBest('2026-12-15', 260, storage), 260);
  assert.equal(readDeviceBest('2026-12-14', storage), 280);
  assert.ok([...values.keys()].every(key => key.startsWith('arked.ar-daily.device-best:')));
});
