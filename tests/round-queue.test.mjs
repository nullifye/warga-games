// recordRound keeps each round on the phone until the hub has it (shared/leaderboard.js).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const { recordRound, flushRounds, unsentRounds, ROUNDS_KEY } = await import('../shared/leaderboard.js');
const { todayKL } = await import('../shared/rng.js');

const profile = { playerId: '11111111-1111-4111-8111-111111111111', nickname: 'Siti', userType: 'pelajar', campus: 'UiTM Arau' };
const round = (more = {}) => ({ game: 'congak', profile, points: 7240, seconds: 60, date: todayKL(), ...more });

/** A server: `answer(body, n)` returns null (taken), or { code, status } to refuse; 'down' = no connection. */
function server(answer = () => null) {
  const calls = [];
  const f = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const a = answer(body, calls.length);
    if (a === 'down') throw new TypeError('Failed to fetch');
    if (a) return { ok: false, status: a.status ?? 400, json: async () => ({ code: a.code, message: a.message ?? a.code }) };
    return { ok: true, json: async () => null };
  };
  f.calls = calls;
  return f;
}

beforeEach(() => store.clear());

test('a round that goes is sent with its own id and not kept waiting', async () => {
  const f = server();
  await recordRound(round(), f);
  assert.match(f.calls[0].p_round_id, /^[0-9a-f-]{36}$/);
  assert.equal(f.calls[0].p_points, 7240);
  assert.equal(unsentRounds().length, 0);
});

test('with no connection the round is kept, says so, and goes later under the same id', async () => {
  const down = server(() => 'down');
  await assert.rejects(recordRound(round(), down), (err) => err.code === 'queued' && /dihantar semula/.test(err.message));
  assert.equal(unsentRounds().length, 1);
  const up = server();
  assert.equal(await flushRounds(up), 0);
  assert.equal(up.calls.length, 1);
  assert.equal(up.calls[0].p_round_id, down.calls[0].p_round_id);
  assert.equal(up.calls[0].p_points, 7240);
  assert.equal(up.calls[0].p_nickname, 'Siti');
});

test('the same round sent again by hand (Cuba semula) keeps its id, and once in is not sent twice', async () => {
  const down = server(() => 'down');
  await assert.rejects(recordRound(round(), down));
  const up = server();
  await recordRound(round(), up);
  assert.equal(up.calls[0].p_round_id, down.calls[0].p_round_id);
  assert.equal(unsentRounds().length, 0);
  await recordRound(round(), up); // tapped again after it went
  assert.equal(up.calls.length, 1);
  // A different round is a new one.
  await recordRound(round({ points: 5000 }), up);
  assert.equal(up.calls.length, 2);
  assert.notEqual(up.calls[1].p_round_id, up.calls[0].p_round_id);
});

test('a round the hub refuses is not kept; a daily round already in counts as sent', async () => {
  const refuse = server(() => ({ code: '22023', message: 'Markah tidak munasabah' }));
  await assert.rejects(recordRound(round({ points: 99999 }), refuse), (err) => err.code === '22023');
  const dup = server(() => ({ code: '23505', status: 409 }));
  await assert.rejects(recordRound(round({ daily: true, points: 3000 }), dup), (err) => err.code === '23505');
  assert.equal(unsentRounds().length, 0);
});

test('too soon after the last round, or the server in trouble: kept for later', async () => {
  await assert.rejects(recordRound(round(), server(() => ({ code: '54000', status: 500, message: 'Terlalu kerap' }))), (err) => err.code === 'queued' && err.reason === '54000');
  await assert.rejects(recordRound(round({ game: 'ular', points: 10 }), server(() => ({ status: 503 }))), (err) => err.code === 'queued');
  assert.equal(unsentRounds().length, 2);
});

test('flushRounds sends the oldest first, drops refused ones, and stops when the connection goes', async () => {
  const down = server(() => 'down');
  for (const points of [100, 200, 300]) await assert.rejects(recordRound(round({ game: 'ular', points }), down));
  // The first goes, the second is refused, the connection drops on the third.
  const mixed = server((b) => (b.p_points === 200 ? { code: '22023', message: 'Markah tidak munasabah' } : b.p_points === 300 ? 'down' : null));
  assert.equal(await flushRounds(mixed), 1);
  assert.deepEqual(mixed.calls.map((b) => b.p_points), [100, 200, 300]);
  assert.deepEqual(unsentRounds().map((r) => r.points), [300]);
});

test('a free round from days ago goes as today; a daily round keeps its day', async () => {
  const old = '2020-01-01';
  store.set(ROUNDS_KEY, JSON.stringify([
    { id: '22222222-2222-4222-8222-222222222222', game: 'ular', profile, points: 50, seconds: 30, daily: false, date: old, chainId: null, at: 1, sent: 0 },
    { id: '33333333-3333-4333-8333-333333333333', game: 'sudoku', profile, points: 900, seconds: 300, daily: true, date: old, chainId: null, at: 2, sent: 0 },
  ]));
  const f = server();
  await flushRounds(f);
  assert.equal(f.calls[0].p_play_date, null);
  assert.equal(f.calls[1].p_play_date, old);
});

test('queue: false sends once and keeps nothing (a game with its own queue)', async () => {
  await assert.rejects(recordRound(round({ queue: false }), server(() => 'down')), (err) => err.code === 'network');
  assert.equal(unsentRounds().length, 0);
});

test('a round id given by the game is the one kept and sent', async () => {
  const roundId = '44444444-4444-4444-8444-444444444444';
  const down = server(() => 'down');
  await assert.rejects(recordRound(round({ daily: true, roundId }), down));
  assert.equal(down.calls[0].p_round_id, roundId);
  assert.equal(unsentRounds()[0].id, roundId);
});

test('a round kept with no profile waits for one, then goes as that player', async () => {
  const { queueRound, onRound } = await import('../shared/leaderboard.js');
  const seen = [];
  const stop = onRound((e) => seen.push(e.status));
  const id = queueRound({ game: 'simulasi-hidup', profile: null, points: 4000, seconds: 300, date: todayKL() });
  const f = server();
  assert.equal(await flushRounds(f), 1);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(seen, ['profile']);
  store.set('arked.profile', JSON.stringify(profile));
  assert.equal(await flushRounds(f), 0);
  assert.equal(f.calls[0].p_round_id, id);
  assert.equal(f.calls[0].p_player_id, profile.playerId);
  assert.deepEqual(seen, ['profile', 'sending', 'done']);
  stop();
});

test('a round refused for its points goes once more cut to its play time, when the game says how', async () => {
  const { queueRound, roundStatus } = await import('../shared/leaderboard.js');
  const id = queueRound({ game: 'simulasi-hidup', profile, points: 50000, seconds: 20, date: todayKL(), capPerSec: 1000 });
  const f = server((b) => (b.p_points > 20000 ? { code: '22023', message: 'Markah tidak munasabah' } : null));
  await flushRounds(f);
  assert.deepEqual(f.calls.map((b) => b.p_points), [50000, 20000]);
  assert.deepEqual(roundStatus(id), { status: 'done', capped: 20000 });
  // Without capPerSec it is refused, and stays refused.
  const other = queueRound({ game: 'ular', profile, points: 99999, seconds: 20, date: todayKL() });
  await flushRounds(f);
  assert.equal(roundStatus(other).status, 'refused');
  assert.match(roundStatus(other).message, /munasabah/);
});

test('a profile the hub won\'t take keeps the round waiting; the others behind a dropped connection hear so too', async () => {
  const { queueRound, onRound, roundStatus } = await import('../shared/leaderboard.js');
  const a = queueRound({ game: 'ular', profile, points: 1, seconds: 5, date: todayKL() });
  await flushRounds(server(() => ({ code: '22023', message: 'Profil tidak sah' })));
  assert.equal(roundStatus(a).status, 'unsent');
  const b = queueRound({ game: 'ular', profile, points: 2, seconds: 5, date: todayKL() });
  const seen = [];
  const stop = onRound((e) => seen.push([e.id, e.status]));
  await flushRounds(server(() => 'down'));
  assert.deepEqual(seen, [[a, 'sending'], [a, 'queued'], [b, 'queued']]);
  stop();
});
