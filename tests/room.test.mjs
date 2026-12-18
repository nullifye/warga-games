// The online-room kit (shared/room.js), against a fake server and fake timers.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const {
  createRoomClient, clockFor, deciding, START_PICKS, formatClock, readRoomParam, roomLink, cleanCode, timerLabel, myRooms,
} = await import('../shared/room.js');

const PROFILE = { playerId: 'p1', nickname: 'Ali', userType: 'pelajar', campus: 'Shah Alam' };

/** A fake clock and timers: advance(ms) runs what falls due. */
function fakeTime() {
  let t = 0, id = 0;
  const due = new Map();
  return {
    now: () => t,
    setTimer: (fn, ms) => { due.set(++id, { fn, at: t + ms }); return id; },
    clearTimer: (i) => due.delete(i),
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...due.entries()].filter(([, d]) => d.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        due.delete(next[0]);
        t = next[1].at;
        await next[1].fn();
        await new Promise((r) => setImmediate(r));
      }
      t = end;
    },
    pending: () => due.size,
  };
}

const room = (over = {}) => ({
  code: 'K7QX2M', game: 'catur', status: 'playing', seats: 2, turn: 0, ply: 0, state: '', moves: [],
  options: {}, timer: { kind: 'clock', base_s: 180, inc_s: 2 }, quick: false, offer: null, result: null,
  next_code: null, me: 0,
  players: [{ seat: 0, nickname: 'Ali', left_ms: 180000 }, { seat: 1, nickname: 'Bala', left_ms: 180000 }],
  ...over,
});

/** A client whose server answers from `answers[name]` (a value, or a function of the body). */
function client(answers, time = fakeTime(), realtime = async () => { throw new Error('offline'); }, extra = {}) {
  const calls = [];
  const rpc = async (name, body) => {
    calls.push({ name, body });
    const a = answers[name];
    const v = typeof a === 'function' ? a(body, calls) : a;
    if (v instanceof Error) throw v;
    return structuredClone(v);
  };
  // Realtime never connects unless a test passes one, so the client polls.
  const c = createRoomClient({ game: 'catur', profile: () => PROFILE, rpc, realtime, ...time, ...extra });
  return { c, calls, time };
}

beforeEach(() => store.clear());

test('room codes from the address, typed codes, links and timers', () => {
  assert.equal(readRoomParam('?bilik=k7qx2m'), 'K7QX2M');
  assert.equal(readRoomParam('?room=K7QX2M&dari=arked'), 'K7QX2M');
  assert.equal(readRoomParam('?bilik=K7QX2O'), null); // O is never used
  assert.equal(readRoomParam(''), null);
  assert.equal(cleanCode(' k7q-x2m '), 'K7QX2M');
  assert.equal(cleanCode('K7Q'), null);
  assert.equal(roomLink('K7QX2M', 'https://nullifye.github.io/warga-games/catur/?dari=arked#/talian'), 'https://nullifye.github.io/warga-games/catur/?bilik=K7QX2M');
  assert.equal(timerLabel({ kind: 'clock', base_s: 600, inc_s: 5 }), '10+5');
  assert.equal(timerLabel({ kind: 'move', per_s: 30 }), '30 s / langkah');
  assert.equal(timerLabel(null), 'Tiada had masa');
});

test('clocks: only the seat to move counts down, from when the state arrived', () => {
  const s = room({ at: 1000 });
  assert.equal(clockFor(s, 0, 1000), 180000);
  assert.equal(clockFor(s, 0, 31000), 150000);
  assert.equal(clockFor(s, 1, 31000), 180000);
  assert.equal(clockFor(s, 0, 999999), 0);
  assert.equal(clockFor({ ...s, status: 'finished' }, 0, 31000), 180000);
  assert.equal(clockFor({ ...s, timer: null }, 0, 31000), null);
  assert.equal(formatClock(600000), '10:00');
  assert.equal(formatClock(61000), '1:01');
  assert.equal(formatClock(60001), '1:01'); // rounds up: 0:00 only at zero
  assert.equal(formatClock(9450), '0:09.4');
  assert.equal(formatClock(-5), '0:00.0');
  assert.equal(formatClock(3723000), '1:02:03');
});

test('create sends the profile, follows the room and remembers it', async () => {
  const { c, calls } = client({ arked_room_create: room({ status: 'waiting', players: [{ seat: 0, nickname: 'Ali', left_ms: null }] }) });
  const seen = [];
  c.onState((s) => seen.push(s.status));
  const s = await c.create({ colour: 'w' }, { kind: 'clock', base_s: 180, inc_s: 2 }, 0);
  assert.equal(s.status, 'waiting');
  assert.deepEqual(calls[0], {
    name: 'arked_room_create',
    body: { p_game: 'catur', p_player_id: 'p1', p_nickname: 'Ali', p_user_type: 'pelajar', p_campus: 'Shah Alam', p_options: { colour: 'w' }, p_timer: { kind: 'clock', base_s: 180, inc_s: 2 }, p_seat: 0 },
  });
  assert.deepEqual(seen, ['waiting']);
  assert.equal(myRooms('catur')[0].code, 'K7QX2M');
  c.dispose();
});

test('a move sends the next ply; a stale one asks for the room again', async () => {
  let ply = 0;
  const { c, calls } = client({
    arked_room_join: room(),
    arked_room_move: (b) => (b.p_ply === ply + 1 ? (ply = b.p_ply, room({ ply, turn: 1, moves: ['e2e4'] })) : Object.assign(new Error('Kedudukan sudah berubah'), { code: '40001' })),
    arked_room_state: () => room({ ply: 1, turn: 1, moves: ['e2e4'] }),
  });
  await c.join('K7QX2M');
  const s = await c.move('e2e4', 'fen', 1);
  assert.equal(s.ply, 1);
  assert.equal(calls.at(-1).body.p_ply, 1);
  assert.deepEqual(calls.at(-1).body.p_result, null);
  // As if the client still thought ply 0 (another tab moved): refused, then the room is fetched.
  ply = 5;
  await assert.rejects(c.move('d2d4', 'fen', 1), { code: '40001' });
  assert.equal(calls.at(-1).name, 'arked_room_state');
  c.dispose();
});

test('an older state never replaces a newer one', async () => {
  const { c } = client({ arked_room_join: room({ ply: 3 }), arked_room_state: room({ ply: 2 }) });
  await c.join('K7QX2M');
  await c.refresh();
  assert.equal(c.state.ply, 3);
  c.dispose();
});

test('without Realtime it polls: quickly while waiting for the other side, slowly on its own turn', async () => {
  const time = fakeTime();
  let turn = 1;
  const { c, calls } = client({ arked_room_join: room({ turn: 1 }), arked_room_state: () => room({ turn, ply: turn === 0 ? 1 : 0 }) }, time);
  await c.join('K7QX2M');
  await new Promise((r) => setImmediate(r));
  const asked = () => calls.filter((x) => x.name === 'arked_room_state').length;
  await time.advance(3000);
  assert.equal(asked(), 1);
  turn = 0; // the other side moved: now it is ours
  await time.advance(3000);
  const before = asked();
  await time.advance(9000);
  assert.equal(asked(), before, 'no quick polling on our own turn');
  await time.advance(1000);
  assert.equal(asked(), before + 1, 'but now and then (an offer, a resignation)');
  c.dispose();
});

test('with Realtime live it still asks now and then, in case a nudge is lost', async () => {
  const time = fakeTime();
  const channel = {
    on() { return channel; },
    subscribe(cb) { cb('SUBSCRIBED'); return channel; },
    track: async () => {},
    presenceState: () => ({}),
  };
  const realtime = async () => ({ channel: () => channel, removeChannel: async () => {} });
  const { c, calls } = client({ arked_room_join: room({ turn: 1 }), arked_room_state: room({ turn: 1 }) }, time, realtime);
  await c.join('K7QX2M');
  await new Promise((r) => setImmediate(r));
  const asked = () => calls.filter((x) => x.name === 'arked_room_state').length;
  const first = asked(); // once on subscribing
  await time.advance(3000); // the first poll was already due: after it, slow
  const afterFirst = asked();
  await time.advance(12000);
  assert.equal(asked(), afterFirst, 'no fast polling while live');
  await time.advance(3000);
  assert.equal(asked(), afterFirst + 1, 'a slow poll');
  assert.ok(first >= 1);
  c.dispose();
});

test('a finished room is asked about while a rematch is wanted, and then it is let go', async () => {
  const time = fakeTime();
  const done = (over = {}) => room({ status: 'finished', result: { winner: 0, reason: 'mat' }, ...over });
  let answer = done();
  const { c, calls } = client({ arked_room_join: done(), arked_room_state: () => answer, arked_room_act: () => (answer = done({ players: [{ seat: 0, nickname: 'Ali', rematch: true }, { seat: 1, nickname: 'Bala', rematch: false }] })) }, time);
  await c.join('K7QX2M');
  const asked = () => calls.filter((x) => x.name === 'arked_room_state').length;
  await c.act('rematch');
  await time.advance(3000);
  assert.ok(asked() >= 1, 'waiting for the other side: asking');
  answer = done({ next_code: 'P8RT4W' }); // they agreed: the new room
  await time.advance(10000);
  assert.equal(c.state.next_code, 'P8RT4W');
  const n = asked();
  await time.advance(200000);
  assert.equal(asked(), n, 'nothing more to hear');
  c.dispose();
});

test('a finished room nobody wants again stops being asked about after a while', async () => {
  const time = fakeTime();
  const { c, calls } = client({ arked_room_join: room({ status: 'finished', result: { winner: 1, reason: 'serah' } }), arked_room_state: room({ status: 'finished', result: { winner: 1, reason: 'serah' } }) }, time);
  await c.join('K7QX2M');
  await time.advance(130000);
  const n = calls.filter((x) => x.name === 'arked_room_state').length;
  assert.ok(n >= 5 && n <= 14, `asked ${n} times`);
  await time.advance(300000);
  assert.equal(calls.filter((x) => x.name === 'arked_room_state').length, n);
  c.dispose();
});

test('when the clock to move runs out, the client claims the game', async () => {
  const time = fakeTime();
  const { c, calls } = client({
    arked_room_join: room({ turn: 1, players: [{ seat: 0, left_ms: 100000 }, { seat: 1, left_ms: 5000 }] }),
    // The server's clock runs too: what it reports goes down as time passes.
    arked_room_state: () => room({ turn: 1, players: [{ seat: 0, left_ms: 100000 }, { seat: 1, left_ms: Math.max(0, 5000 - time.now()) }] }),
    arked_room_act: () => room({ status: 'finished', result: { winner: 0, reason: 'masa' } }),
  }, time);
  await c.join('K7QX2M');
  await time.advance(6900);
  assert.ok(!calls.some((x) => x.name === 'arked_room_act'));
  await time.advance(1000);
  assert.deepEqual(calls.find((x) => x.name === 'arked_room_act')?.body.p_action, 'claim_timeout');
  assert.equal(c.state.result.reason, 'masa');
  c.dispose();
});

test('quick match beats while waiting, moves to the room it is paired into, and leave cancels', async () => {
  const time = fakeTime();
  let paired = false;
  const { c, calls } = client({
    arked_room_quick: () => (paired ? room({ code: 'ZZZZZZ', me: 1 }) : room({ status: 'waiting', quick: true, players: [{ seat: 0 }] })),
    arked_room_state: () => room({ status: 'waiting', quick: true }),
    arked_room_leave: room({ status: 'cancelled', quick: true }),
  }, time);
  const timer = { kind: 'move', per_s: 30 };
  const s = await c.quick(timer);
  assert.equal(s.status, 'waiting');
  await time.advance(8000);
  assert.equal(calls.filter((x) => x.name === 'arked_room_quick').length, 2);
  assert.deepEqual(calls.at(-1).body.p_timer, timer);
  paired = true;
  await time.advance(8000);
  assert.equal(c.state.code, 'ZZZZZZ');
  assert.equal(c.state.status, 'playing');
  const beats = calls.filter((x) => x.name === 'arked_room_quick').length;
  await time.advance(30000);
  assert.equal(calls.filter((x) => x.name === 'arked_room_quick').length, beats, 'no more beats once playing');
  c.dispose();

  // Leaving while waiting calls the room off and forgets it.
  store.clear();
  const w = client({ arked_room_quick: room({ status: 'waiting', quick: true }), arked_room_leave: room({ status: 'cancelled' }) });
  await w.c.quick(timer);
  await w.c.leave();
  assert.equal(w.calls.at(-1).name, 'arked_room_leave');
  assert.equal(w.c.state, null);
  assert.deepEqual(myRooms('catur'), []);
  w.c.dispose();
});

test('stats asks for the game and gives numbers', async () => {
  const { c, calls } = client({ arked_room_stats: { playing: '4', searching: 1 } });
  assert.deepEqual(await c.stats(), { playing: 4, searching: 1 });
  assert.deepEqual(calls.at(-1), { name: 'arked_room_stats', body: { p_game: 'catur', p_player_id: PROFILE.playerId } });
  c.dispose();
});

test('a banned player is marked on the phone', async () => {
  const { c } = client({ arked_room_create: Object.assign(new Error('Akaun disekat'), { code: '42501' }) });
  await assert.rejects(c.create(), { code: '42501' });
  c.dispose();
});

test('a move\'s grace: the next turn\'s clock waits for it, and the grace is sent capped', async () => {
  const s = { ...room({ timer: { kind: 'move', per_s: 30 }, turn: 1, server_now: 1000, turn_started_at: 6000 }), at: 0 };
  s.players = s.players.map((p) => ({ ...p, left_ms: 30000 }));
  assert.equal(clockFor(s, 1, 4000), 30000); // still in the grace
  assert.equal(clockFor(s, 1, 7000), 28000); // 2 s after it ended
  const { c, calls } = client({ arked_room_create: room(), arked_room_move: room({ ply: 1, turn: 1 }) });
  await c.create();
  await c.move('3', 'x', 1, null, { graceMs: 90000.4 });
  assert.equal(calls.at(-1).body.p_grace_ms, 60000);
  await c.move('4', 'x', 0);
  assert.equal('p_grace_ms' in calls.at(-1).body, false); // none sent without one (older servers)
});

test('who starts: the kind goes with create and quick; picks go to the server; no clock meanwhile', async () => {
  assert.deepEqual(START_PICKS.osom, ['batu', 'gunting', 'kain']);
  const open = room({ timer: { kind: 'move', per_s: 30 }, start: { kind: 'osom', done: false, picked: [false, false], rounds: [] },
    server_now: 0, turn_started_at: 0 });
  open.players = open.players.map((p) => ({ ...p, left_ms: 30000 }));
  const picked = { ...open, start: { ...open.start, picked: [true, false] } };
  const time = fakeTime();
  const { c, calls } = client({ arked_room_create: open, arked_room_quick: { ...open, status: 'waiting' }, arked_room_start: picked, arked_room_state: open },
    time, undefined, { start: 'osom' });
  await c.create({ x: 1 });
  assert.deepEqual(calls[0].body.p_options, { x: 1, start: 'osom' });
  assert.equal(deciding(c.state), true);
  assert.equal(clockFor(c.state, 0, 20000), 30000); // not running while it is decided
  await c.start('batu');
  assert.deepEqual(calls.at(-1), { name: 'arked_room_start', body: { p_code: 'K7QX2M', p_player_id: 'p1', p_pick: 'batu' } });
  assert.deepEqual(c.state.start.picked, [true, false]);
  // Nobody picks: after the pick's time the client asks again (the server then picks at random).
  calls.length = 0;
  await time.advance(31900);
  assert.ok(calls.some((x) => x.name === 'arked_room_state'));
  c.close();
  const q = client({ arked_room_quick: { ...open, status: 'waiting', quick: true } }, fakeTime(), undefined, { start: 'osom' });
  await q.c.quick({ kind: 'move', per_s: 30 });
  assert.deepEqual(q.calls[0].body.p_options, { start: 'osom' });
  q.c.close();
  const plain = client({ arked_room_quick: { ...open, status: 'waiting', quick: true } });
  await plain.c.quick(null);
  assert.equal('p_options' in plain.calls[0].body, false); // Catur: as before
  plain.c.close();
});
