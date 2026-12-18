// Online rooms for turn-based games: two (or more) players, a room code to share, a quick match,
// both kinds of timer, and the room kept in step over Supabase Realtime. Game-agnostic: the
// server (hub repo, supabase/rooms.sql) keeps the seats, turns, clocks, offers and result; the
// game keeps its own rules, its own moves (text) and its own position (text), and checks every
// room it is sent (a broadcast is only a nudge: anyone with the public key can send one).
//
//   const room = createRoomClient({ game: 'catur', profile: loadProfile });
//   room.onState((s) => draw(s));            // every new state of the room (see below)
//   await room.create({ colour: 'w' }, { kind: 'clock', base_s: 600, inc_s: 5 }, 0);
//   await room.join('K7QX2M');               // or room.quick(timer), and room.leave() to stop
//   await room.move('e2e4', fen, 1);         // the move, the position after it, whose turn next
//   await room.act('resign');                // offer_draw, accept, decline, rematch, claim_timeout
//
// Who moves first is the game's choice, `start` (createRoomClient({ start })), decided on the
// server: 'seat0' (the default), 'random', 'osom' (each seat picks batu, gunting or kain, hidden
// until both have; a tie goes again) or 'coin' (seat 1 calls kepala or bunga). For osom and coin
// the game asks its players and sends room.start(pick); state.start says how it stands:
// { kind, done, picked: [bool…], rounds: [[pick0, pick1]…] (osom ties), result: { seat, picks |
// call, toss } }. A seat that doesn't pick in time is given a pick at random.
//
// A move may give the next turn a grace before its time starts (room.move(…, { graceMs })): the
// time the move takes to play out on screen, up to 60 s.
//
// A state: { code, game, status: 'waiting'|'playing'|'finished'|'cancelled', seats, turn, ply,
// state, moves, options, timer, quick, offer, result: { winner, reason } | null, next_code, start,
// players: [{ seat, nickname, user_type, campus, left_ms, rematch }], me (seat | null), at }
// `at` is when it arrived (performance.now()): clockFor() counts down from there.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { rpc as plainRpc } from './leaderboard.js';
import { markBanned } from './account.js';

export const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const QUICK_EVERY_MS = 8000; // while waiting for a quick match: keeps the room fresh, meets others
const POLL_MS = 3000; // without Realtime: how often to ask
const POLL_OWN_MS = 10000; // without Realtime on one's own turn: only offers, a resignation, a timeout can come
const POLL_LIVE_MS = 15000; // with Realtime too, slowly, in case a nudge is lost
const AFTER_END_MS = 120000; // a finished room is still asked about this long (a rematch), or while one is asked
const CLAIM_AFTER_MS = 1800; // a clock at zero: ask the server to end the game after this (its grace is 1.5 s)
const PICK_MS = 30000; // who starts, without a per-move timer: how long a seat has to pick

/** What each way of deciding who starts asks its players to pick (none for seat0 and random). */
export const START_PICKS = { seat0: [], random: [], osom: ['batu', 'gunting', 'kain'], coin: ['kepala', 'bunga'] };

/** Who starts is still being decided (osom, coin): no one moves and no clock runs yet. */
export const deciding = (state) => state?.status === 'playing' && state.start != null && !state.start.done;

/** How long until the turn's time starts (ms, from when the state came): a move's grace. */
const graceLeft = (state) => Math.max(0, (state?.turn_started_at ?? 0) - (state?.server_now ?? 0));

export const roomsConfigured = () => Boolean(SUPABASE_URL && SUPABASE_KEY);

/** A room code from the page's address (?bilik=, or ?room=), or null. */
export function readRoomParam(search = globalThis.location?.search ?? '') {
  const params = new URLSearchParams(search);
  const code = (params.get('bilik') ?? params.get('room') ?? '').trim().toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

/** A link that opens the room: this page, without the hub's ?dari=arked or the screen's #hash. */
export function roomLink(code, href = globalThis.location?.href) {
  const url = new URL(href);
  url.hash = '';
  url.search = '';
  url.searchParams.set('bilik', code);
  return url.href;
}

/** A typed code tidied: capitals, no spaces or dashes; null until it is a whole valid code. */
export function cleanCode(text) {
  const code = String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return CODE_RE.test(code) ? code : null;
}

/** The timer in words: "10+5", "30 s / langkah", or "Tiada had masa". */
export function timerLabel(t) {
  if (!t) return 'Tiada had masa';
  if (t.kind === 'clock') return `${t.base_s % 60 ? (t.base_s / 60).toFixed(1) : t.base_s / 60}+${t.inc_s ?? 0}`;
  return `${t.per_s} s / langkah`;
}
export function timerLong(t) {
  if (!t) return 'Tiada had masa';
  if (t.kind === 'clock') return `${Math.round(t.base_s / 60)} minit seorang, +${t.inc_s ?? 0} s setiap langkah`;
  return `${t.per_s} saat setiap langkah`;
}

/** m:ss (or 0:ss.s under 10 s), from milliseconds. */
export function formatClock(ms) {
  if (ms == null) return '';
  const t = Math.max(0, ms);
  if (t < 10000) return `0:0${(Math.floor(t / 100) / 10).toFixed(1)}`;
  const s = Math.ceil(t / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/** A seat's time left now (ms), counting down for the seat to move; null without a timer. */
export function clockFor(state, seat, now = performance.now()) {
  const p = state?.players?.find((x) => x.seat === seat);
  if (!state?.timer || p?.left_ms == null) return null;
  if (state.status !== 'playing' || state.turn !== seat || deciding(state)) return p.left_ms;
  return Math.max(0, p.left_ms - Math.max(0, now - (state.at ?? now) - graceLeft(state)));
}

// ---------- the rooms this phone is in (for "Sambung" on the game's home) ----------

const roomsKey = (game) => `${game}.rooms`;
export function myRooms(game) {
  try {
    const list = JSON.parse(localStorage.getItem(roomsKey(game)) ?? '[]');
    return Array.isArray(list) ? list.filter((r) => CODE_RE.test(r?.code)) : [];
  } catch {
    return [];
  }
}
/** Keeps a room in the list (newest first), with what is known of it (status, opponent, …). */
export function rememberRoom(game, code, info = {}) {
  const rooms = myRooms(game);
  const old = rooms.find((r) => r.code === code);
  const list = [{ ...old, code, at: Date.now(), ...info }, ...rooms.filter((r) => r.code !== code)].slice(0, 8);
  try { localStorage.setItem(roomsKey(game), JSON.stringify(list)); } catch { /* unavailable */ }
}
export function forgetRoom(game, code) {
  try { localStorage.setItem(roomsKey(game), JSON.stringify(myRooms(game).filter((r) => r.code !== code))); } catch { /* unavailable */ }
}

// ---------- Realtime: one connection for the page ----------

let realtimeClient = null;
async function defaultRealtime() {
  if (!realtimeClient) {
    const { RealtimeClient } = await import('./vendor/realtime.es.js');
    realtimeClient = new RealtimeClient(`${SUPABASE_URL.replace(/^http/, 'ws').replace(/\/+$/, '')}/realtime/v1`, {
      params: { apikey: SUPABASE_KEY },
    });
  }
  return realtimeClient;
}

/**
 * A client for one room at a time (entering another leaves the first's channel).
 *   game      the game's id (as in arked_games)
 *   profile   () => the player's profile ({ playerId, nickname, userType, campus })
 *   start     who moves first: 'seat0' (default), 'random', 'osom' or 'coin' (see the top)
 *   rpc, realtime, now, setTimer, clearTimer: for tests
 */
export function createRoomClient({
  game, profile, start: startKind = null, rpc = plainRpc, realtime = defaultRealtime, now = () => performance.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id),
} = {}) {
  let state = null;
  let channel = null, client = null, live = false;
  let quickTimer = null, pollTimer = null, claimTimer = null, quickTimerArg = null;
  let generation = 0; // bumped on each room entered or left: late answers for an old room are dropped
  const listeners = { state: new Set(), presence: new Set(), connection: new Set() };
  const emit = (kind, value) => { for (const fn of listeners[kind]) { try { fn(value); } catch (err) { console.error(err); } } };

  const me = () => {
    const p = profile();
    if (!p?.playerId) throw Object.assign(new Error('Tetapkan profil dahulu.'), { code: 'profile' });
    return { p_player_id: p.playerId, p_nickname: p.nickname, p_user_type: p.userType, p_campus: p.campus };
  };
  async function call(name, body) {
    try {
      return await rpc(name, body);
    } catch (err) {
      if (err.code === '42501') markBanned();
      throw err;
    }
  }

  /** Takes a state from the server, unless it is older than the one we have. */
  function accept(s, gen = generation) {
    if (!s?.code || gen !== generation) return state;
    if (state && s.code === state.code && (s.ply < state.ply || (s.ply === state.ply && rank(s.status) < rank(state.status)))) return state;
    state = { ...s, at: now(), endedAt: state?.code === s.code ? state.endedAt : null };
    if (state.status === 'cancelled') forgetRoom(game, state.code);
    else if (state.me != null) rememberRoom(game, state.code, { status: state.status });
    schedule();
    emit('state', state);
    return state;
  }
  const rank = (status) => ({ waiting: 0, playing: 1, finished: 2, cancelled: 2 }[status] ?? 0);

  /** Timers that follow the state: the quick-match heartbeat, polling, and claiming a timeout. */
  function schedule() {
    clearTimer(claimTimer);
    claimTimer = null;
    if (deciding(state) && state.me != null) {
      // A seat that hasn't picked by then is given one at random by the next read.
      const limit = (state.timer?.kind === 'move' ? state.timer.per_s * 1000 : PICK_MS);
      const left = limit - Math.max(0, (state.server_now ?? 0) - (state.turn_started_at ?? 0)) - (now() - state.at);
      claimTimer = setTimer(() => { if (deciding(state)) refresh().catch(() => {}); }, Math.max(0, left) + CLAIM_AFTER_MS);
    } else if (state?.status === 'playing' && state.timer && state.me != null) {
      const left = clockFor(state, state.turn, now());
      if (left != null) {
        claimTimer = setTimer(() => {
          if (state?.status === 'playing') act('claim_timeout').catch(() => refresh().catch(() => {}));
        }, left + CLAIM_AFTER_MS);
      }
    }
    if (state?.status !== 'waiting' || !state.quick) stopQuick();
    if (state?.status === 'finished' && state.endedAt == null) state.endedAt = now();
    if (!state || state.status === 'cancelled' || (state.status === 'finished' && !rematchOpen())) stopPolling();
    else startPolling();
  }

  /** A finished room where a rematch may still come: one is asked for, or it only just ended. */
  function rematchOpen() {
    if (state?.me == null || state.next_code != null) return false;
    return state.players?.some((p) => p.rematch) || now() - state.endedAt < AFTER_END_MS;
  }

  /** How long until the next ask: quick while the other side may act, slower otherwise. */
  function pace() {
    if (live) return POLL_LIVE_MS;
    if (state?.status === 'finished') return state.players?.find((p) => p.seat === state.me)?.rematch ? POLL_MS : POLL_OWN_MS;
    return state?.status === 'playing' && state.turn === state.me && !deciding(state) ? POLL_OWN_MS : POLL_MS;
  }

  let pollPace = 0;
  function startPolling() {
    if (pollTimer && pace() < pollPace) stopPolling(); // something to hear sooner now
    if (pollTimer || !state) return;
    const tick = () => {
      pollPace = pace();
      const id = (pollTimer = setTimer(async () => {
        if (state) await refresh().catch(() => {});
        if (pollTimer !== id) return; // stopped, or restarted meanwhile: that chain goes on, not this one
        if (state?.status === 'finished' && !rematchOpen()) stopPolling();
        else tick();
      }, pollPace));
    };
    tick();
  }
  function stopPolling() { clearTimer(pollTimer); pollTimer = null; }
  function stopQuick() { clearTimer(quickTimer); quickTimer = null; }

  async function subscribe(code) {
    const gen = generation;
    try {
      client = await realtime();
    } catch {
      startPolling();
      return;
    }
    if (gen !== generation) return;
    try {
      channel = client.channel(`room:${code}`, { config: { presence: { key: `${Math.random().toString(36).slice(2)}` } } });
      channel.on('broadcast', { event: 'ubah' }, () => { refresh().catch(() => {}); });
      channel.on('presence', { event: 'sync' }, () => {
        const seats = new Set();
        for (const metas of Object.values(channel.presenceState())) for (const m of metas) if (Number.isInteger(m.seat)) seats.add(m.seat);
        emit('presence', seats);
      });
      channel.subscribe((status) => {
        if (gen !== generation) return;
        if (status === 'SUBSCRIBED') {
          live = true; // polling slows down from its next tick
          emit('connection', true);
          if (state?.me != null) channel.track({ seat: state.me }).catch(() => {});
          refresh().catch(() => {}); // anything missed while joining
        } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
          live = false;
          emit('connection', false);
          stopPolling(); // back to the quick pace now, not after a slow tick
          startPolling();
        }
      });
    } catch {
      // No websocket here (old browser, a blocked network): polling it is.
      channel = null;
      live = false;
      startPolling();
    }
  }

  function unsubscribe() {
    generation++;
    stopQuick();
    stopPolling();
    clearTimer(claimTimer);
    claimTimer = null;
    live = false;
    if (channel && client) client.removeChannel(channel).catch?.(() => {});
    channel = null;
  }

  function enter(s) {
    if (!state || state.code !== s.code) {
      unsubscribe();
      state = null;
      const gen = generation;
      accept(s, gen);
      subscribe(s.code);
    } else {
      accept(s);
      if (state.me != null && channel) channel.track({ seat: state.me }).catch(() => {});
    }
    return state;
  }

  async function refresh() {
    if (!state) return null;
    const gen = generation;
    return accept(await call('arked_room_state', { p_code: state.code, p_player_id: profile()?.playerId ?? null }), gen);
  }

  const onVisible = () => { if (document.visibilityState === 'visible' && state) refresh().catch(() => {}); };
  const onOnline = () => { if (state) refresh().catch(() => {}); };
  globalThis.document?.addEventListener('visibilitychange', onVisible);
  globalThis.addEventListener?.('online', onOnline);

  return {
    get state() { return state; },
    get live() { return live; },

    /** A room to share. `seat`: the maker's seat (null for a random one). */
    async create(options = {}, timer = null, seat = null) {
      const opts = startKind ? { ...options, start: startKind } : options;
      return enter(await call('arked_room_create', { p_game: game, ...me(), p_options: opts, p_timer: timer, p_seat: seat }));
    },
    /** A seat in the room, or one's own seat again, or watching when it is full. */
    async join(code) {
      return enter(await call('arked_room_join', { p_code: code, ...me() }));
    },
    /** Quick match: pairs with someone waiting for the same timer, or waits (call leave() to stop). */
    async quick(timer = null) {
      quickTimerArg = timer;
      // Only a game with its own way to start sends options (older servers don't take them).
      const quickArgs = () => ({ p_game: game, p_timer: quickTimerArg, ...me(), ...(startKind ? { p_options: { start: startKind } } : {}) });
      const s = enter(await call('arked_room_quick', quickArgs()));
      const beat = () => {
        quickTimer = setTimer(async () => {
          if (state?.status !== 'waiting' || !state.quick) return;
          const gen = generation;
          try {
            const next = await call('arked_room_quick', quickArgs());
            if (gen === generation) enter(next);
          } catch { /* the next beat tries again */ }
          if (state?.status === 'waiting' && state.quick) beat();
        }, QUICK_EVERY_MS);
      };
      stopQuick();
      if (s.status === 'waiting') beat();
      return s;
    },
    async refresh() { return refresh(); },
    /**
     * One's move: the game's move text, its position after it, the seat to move next, and the
     * result if it ends the game. `graceMs`: how long the move takes to play out on screen; the
     * next turn's time starts after it (the server allows up to 60 s).
     */
    async move(move, position, nextTurn, result = null, { graceMs = 0 } = {}) {
      if (!state) throw new Error('Tiada bilik.');
      const gen = generation;
      try {
        return accept(await call('arked_room_move', {
          p_code: state.code, p_player_id: profile().playerId, p_ply: state.ply + 1,
          p_move: move, p_state: position, p_next_turn: nextTurn, p_result: result,
          ...(graceMs > 0 ? { p_grace_ms: Math.min(60000, Math.round(graceMs)) } : {}),
        }), gen);
      } catch (err) {
        if (['40001', '55000'].includes(err.code)) await refresh().catch(() => {});
        throw err;
      }
    },
    async act(action) { return act(action); },
    /** One's pick for who starts (osom: batu, gunting, kain; coin: kepala, bunga, seat 1 only). */
    async start(pick) {
      if (!state) throw new Error('Tiada bilik.');
      const gen = generation;
      return accept(await call('arked_room_start', { p_code: state.code, p_player_id: profile().playerId, p_pick: pick }), gen);
    },
    /** How busy online play is: { playing, searching } (one's own search not counted). */
    async stats() {
      const s = await rpc('arked_room_stats', { p_game: game, p_player_id: profile()?.playerId ?? null });
      return { playing: Number(s?.playing) || 0, searching: Number(s?.searching) || 0 };
    },
    /** Leaves: a waiting room is called off; in a game, it resigns. Then lets the room go. */
    async leave() {
      const s = state;
      try {
        if (s && s.me != null && ['waiting', 'playing'].includes(s.status)) {
          const done = await call('arked_room_leave', { p_code: s.code, p_player_id: profile().playerId });
          if (done.status === 'cancelled') forgetRoom(game, s.code);
        }
      } finally {
        close();
      }
    },
    /** Stops following the room (it goes on without us). */
    close,
    onState(fn) { listeners.state.add(fn); return () => listeners.state.delete(fn); },
    /** Which seats have the room open now (a Set), as Realtime presence reports it. */
    onPresence(fn) { listeners.presence.add(fn); return () => listeners.presence.delete(fn); },
    /** Realtime connected (true) or not (false: the client polls instead). */
    onConnection(fn) { listeners.connection.add(fn); return () => listeners.connection.delete(fn); },
    dispose() {
      close();
      globalThis.document?.removeEventListener('visibilitychange', onVisible);
      globalThis.removeEventListener?.('online', onOnline);
    },
  };

  async function act(action) {
    if (!state) throw new Error('Tiada bilik.');
    const gen = generation;
    return accept(await call('arked_room_act', { p_code: state.code, p_player_id: profile().playerId, p_action: action }), gen);
  }
  function close() {
    unsubscribe();
    state = null;
  }
}
