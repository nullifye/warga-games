// Boards for every game in Arked Warga, from Supabase (arcade repo: supabase/arked.sql), over
// plain fetch: recording a round, and the Hari Ini / Keseluruhan / Kampus lists.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { userTypeLabel } from './profile-options.js';
import { markBanned } from './account.js';
import { todayKL } from './rng.js';
import { PROFILE_KEY, readShared } from './shared-store.js';
import { uuid } from './uuid.js';

export const boardsConfigured = () => Boolean(SUPABASE_URL && SUPABASE_KEY);

function headers() {
  const h = { 'Content-Type': 'application/json', apikey: SUPABASE_KEY };
  // Legacy anon keys are JWTs and also go in Authorization; new sb_publishable_ keys don't.
  if (SUPABASE_KEY.startsWith('eyJ')) h.Authorization = `Bearer ${SUPABASE_KEY}`;
  return h;
}

export async function rpc(name, body, fetchImpl = globalThis.fetch) {
  const url = `${SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/${name}`;
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Tiada sambungan ke pelayan.'), { code: 'network' });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw Object.assign(new Error(data?.message || `Ralat pelayan (${res.status}).`), { code: data?.code, status: res.status });
  }
  return data;
}

/**
 * Sends one finished round for `game` with the player's profile, once (recordRound keeps it until
 * it has gone). `daily`: a daily challenge
 * round (one per player and day; a second one fails with code '23505'). `date`: the round's day
 * (YYYY-MM-DD, Malaysia), or null for today. A banned player id fails with code '42501'
 * ("Akaun disekat"), and the ban is kept on the phone (account.js).
 *
 * Optional: `roundId` (a uuid), so a round sent again is recorded once; `chainId` (a uuid), for
 * rounds that belong together (a Hikayat Warga family), checked against their play time
 * together. Sent only when given; a hub that does not know them yet gets the round without them.
 */
export function sendRound({ game, profile, points, seconds, daily = false, date = null, roundId = null, chainId = null }, fetchImpl) {
  const body = {
    p_player_id: profile.playerId,
    p_game: game,
    p_points: points,
    p_seconds: seconds,
    p_nickname: profile.nickname,
    p_user_type: profile.userType,
    p_campus: profile.campus,
    p_daily: daily,
    p_play_date: date,
  };
  const extra = { ...(roundId ? { p_round_id: roundId } : {}), ...(chainId ? { p_chain_id: chainId } : {}) };
  return rpc('arked_record', { ...body, ...extra }, fetchImpl)
    .catch((err) => {
      // PGRST202: no arked_record with those parameters (arked.sql not yet run): send it plainly.
      if (err?.code === 'PGRST202' && Object.keys(extra).length) return rpc('arked_record', body, fetchImpl);
      throw err;
    })
    .catch((err) => {
      // A banned player id (arked_banned_ids): remember it, so the next game won't start.
      if (err?.code === '42501') markBanned();
      throw err;
    });
}

// ---------- rounds kept until sent ----------
//
// Every game sends its rounds through recordRound (or queueRound + flushRounds), which keeps each
// round on the phone (localStorage, ROUNDS_KEY) under its own round id until the hub has it. A
// round that couldn't go (no connection, the server busy, too soon after the last one, no profile
// yet) goes again by itself: when any game opens, when the connection comes back, when the page
// is shown again, and on a timer while it stays open. The id makes the hub record it once however
// often it goes. What became of a round is remembered a while (roundStatus), and the same round
// sent again by hand soon after (Cuba semula) keeps its id.

export const ROUNDS_KEY = 'arked.rounds';
const ROUNDS_MAX = 50; // unsent rounds kept; the oldest go first when there are more
const DONE_MAX = 100; // sent or refused rounds remembered (roundStatus)
const DONE_KEEP_MS = 7 * 86_400_000;
const SAME_ROUND_MS = 30 * 60_000; // a sent round sent again within this is the same round
const RETRY_GAP_MS = 11_000; // arked_record takes one round a player and game every 10 s
const RETRY_LATER_MS = 60_000; // no connection, or the server in trouble
const sending = new Set(); // round ids on their way now, from this page
const listeners = new Set();
let flushing = false;
let flushTimer = 0;

function storage() {
  try {
    const s = globalThis.localStorage;
    return s && typeof s.getItem === 'function' ? s : null;
  } catch {
    return null;
  }
}

function readRounds() {
  try {
    const list = JSON.parse(storage()?.getItem(ROUNDS_KEY) ?? 'null');
    return Array.isArray(list)
      ? list.filter((r) => r && r.id && r.game && (r.profile === null || r.profile?.playerId) && Number.isFinite(r.points))
      : [];
  } catch {
    return [];
  }
}

const isDone = (r) => Boolean(r.sent || r.refused);

function writeRounds(list, now = Date.now()) {
  const done = list.filter((r) => isDone(r) && now - (r.doneAt ?? 0) < DONE_KEEP_MS).slice(-DONE_MAX);
  const unsent = list.filter((r) => !isDone(r)).slice(-ROUNDS_MAX);
  try {
    storage()?.setItem(ROUNDS_KEY, JSON.stringify([...done, ...unsent].sort((a, b) => a.at - b.at)));
  } catch { /* full or unavailable */ }
}

/** Rounds still waiting to go, oldest first. */
export const unsentRounds = () => readRounds().filter((r) => !isDone(r));

/**
 * What became of round `id`: { status: 'unsent' }, { status: 'done', capped } (capped: the points
 * it went with, when cut to its play time), { status: 'refused', message }, or null (not known
 * here, or too long ago).
 */
export function roundStatus(id) {
  const r = readRounds().find((x) => x.id === id);
  if (!r) return null;
  if (r.sent) return { status: 'done', capped: r.capped ? r.points : null };
  if (r.refused) return { status: 'refused', message: r.refused };
  return { status: 'unsent' };
}

/**
 * Calls `fn({ id, game, status, message, capped })` as each kept round moves: 'sending', 'done',
 * 'dup' (a daily round already in), 'queued' (kept; goes again by itself), 'profile' (waits for a
 * profile) or 'refused' (the hub won't take it). Returns a function that stops it.
 */
export function onRound(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(r, status, message = null) {
  for (const fn of listeners) {
    try {
      fn({ id: r.id, game: r.game, status, message, capped: r.capped ? r.points : null });
    } catch { /* a listener's trouble is its own */ }
  }
}

const sameRound = (r, a) => r.game === a.game && (r.profile?.playerId ?? null) === (a.profile?.playerId ?? null)
  && r.points === a.points && r.seconds === a.seconds && r.daily === Boolean(a.daily)
  && (r.date ?? null) === (a.date ?? null) && (r.chainId ?? null) === (a.chainId ?? null);

/** The kept round for these arguments: the same one again if it is still waiting or just went, else a new one. */
function keepRound(args, now = Date.now()) {
  const list = readRounds();
  const found = args.roundId
    ? list.find((r) => r.id === args.roundId)
    : list.find((r) => !r.refused && sameRound(r, args) && (!r.sent || now - r.sent < SAME_ROUND_MS));
  if (found) return found;
  const p = args.profile;
  const round = {
    id: args.roundId || uuid(), game: args.game,
    profile: p ? { playerId: p.playerId, nickname: p.nickname, userType: p.userType, campus: p.campus } : null,
    points: args.points, seconds: args.seconds, daily: Boolean(args.daily), date: args.date ?? null,
    chainId: args.chainId ?? null, capPerSec: args.capPerSec ?? null, capped: Boolean(args.capped),
    at: args.at ?? now, sent: 0, refused: null,
  };
  writeRounds([...list, round], now);
  return round;
}

/** Changes kept round `id` and returns it as it now is. */
function patchRound(id, patch, now = Date.now()) {
  let out = null;
  writeRounds(readRounds().map((r) => (r.id === id ? (out = { ...r, ...patch }) : r)), now);
  return out;
}

/**
 * Who a round goes as: the profile it was played with, freshened from the current one when that
 * is the same player (a new nickname or campus); a round played with no profile goes as the
 * current one, once there is one.
 */
function profileFor(r) {
  const now = readShared(PROFILE_KEY);
  if (now?.playerId && (!r.profile || now.playerId === r.profile.playerId)) return now;
  return r.profile;
}

/** The hub's date rule: yesterday, today or tomorrow. An older free round counts today; a daily one keeps its day. */
function roundDate(r) {
  if (r.daily || !r.date) return r.date ?? null;
  const day = (d) => Date.parse(`${d}T00:00:00Z`);
  return Math.abs(day(r.date) - day(todayKL())) <= 86_400_000 ? r.date : null;
}

const roundArgs = (r, profile) => ({
  game: r.game, profile, points: r.points, seconds: r.seconds, daily: r.daily,
  date: roundDate(r), roundId: r.id, chainId: r.chainId,
});

/** A failure that sending again can mend: no connection, too soon after the last round, the server in trouble. */
const passing = (err) => err?.code === 'network' || err?.code === '54000'
  || (err?.status ?? 0) >= 500 || err?.status === 408 || err?.status === 429;

const keptMessage = (err) => (err?.code === '54000'
  ? 'Terlalu cepat selepas pusingan lalu. Markah akan dihantar sebentar lagi.'
  : err?.code === 'network'
    ? 'Tiada sambungan ke pelayan. Markah akan dihantar semula.'
    : 'Pelayan sibuk. Markah akan dihantar semula.');
const NO_PROFILE = 'Tetapkan profil untuk masuk Papan Markah. Markah disimpan sehingga dihantar.';

/** Refused for its points, over what its own play time allows: it may go once more with that much. */
const canCap = (r, err) => err?.code === '22023' && /munasabah/i.test(err.message ?? '') && r.capPerSec
  && !r.capped && r.points > r.seconds * r.capPerSec;

/**
 * Sends kept round `r` once (and once more, cut to its play time, when `capPerSec` allows) and
 * keeps what became of it. Resolves to { status, err }: 'done', 'dup', 'queued', 'profile' or
 * 'refused'.
 */
async function sendKept(r, fetchImpl) {
  const profile = profileFor(r);
  if (!profile) {
    emit(r, 'profile', NO_PROFILE);
    return { status: 'profile' };
  }
  sending.add(r.id);
  emit(r, 'sending');
  try {
    for (;;) {
      try {
        await sendRound(roundArgs(r, profile), fetchImpl);
        const now = Date.now();
        patchRound(r.id, { sent: now, doneAt: now }, now);
        emit(r, 'done');
        return { status: 'done' };
      } catch (err) {
        if (canCap(r, err)) {
          r = patchRound(r.id, { points: r.seconds * r.capPerSec, capped: true }) ?? r;
          emit(r, 'sending');
          continue;
        }
        if (passing(err)) {
          emit(r, 'queued', keptMessage(err));
          return { status: 'queued', err };
        }
        if (err?.code === '22023' && /profil/i.test(err.message ?? '')) {
          // The profile the hub won't take: the round waits for a better one.
          emit(r, 'profile', err.message);
          return { status: 'profile', err };
        }
        const now = Date.now();
        if (err?.code === '23505') {
          // A daily round already in: as good as sent.
          patchRound(r.id, { sent: now, doneAt: now }, now);
          emit(r, 'dup');
          return { status: 'dup', err };
        }
        // A round the hub will never take (its points, its day, a ban): sending it again can't help.
        const message = err?.message || 'Ditolak.';
        patchRound(r.id, { refused: message, doneAt: now }, now);
        emit(r, 'refused', message);
        return { status: 'refused', err };
      }
    }
  } finally {
    sending.delete(r.id);
  }
}

function later(ms, fetchImpl) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => flushRounds(fetchImpl), ms);
  flushTimer?.unref?.(); // node (tests): don't keep the process up for it
}

/**
 * Keeps one finished round for the hub without sending it now; flushRounds sends it. Takes what
 * recordRound takes; `profile` may be null (it goes as the player's profile once there is one).
 * `capPerSec`: the game's max_points_per_sec, so a round refused for its points goes once more
 * cut to its play time. Returns the round's id.
 */
export function queueRound(args) {
  return keepRound(args).id;
}

/**
 * Records one finished round for `game` with the player's profile, through arked_record (see
 * sendRound for the arguments). The round is kept on the phone until the hub has it: when it
 * can't go now (no connection, the server busy, too soon after the last one) this rejects with
 * code 'queued' and a message saying so, and the round goes again by itself. A round the hub
 * refuses (its points, its day, a ban, a daily round already played: '23505') rejects with the
 * hub's error, as before, and is not sent again. `queue: false`: send once and keep nothing.
 */
export async function recordRound(args, fetchImpl) {
  if (args.queue === false || !storage()) return sendRound(args, fetchImpl);
  const round = keepRound(args);
  if (round.sent) return null; // just went: the same round again
  const { status, err } = await sendKept(round, fetchImpl);
  if (status === 'done') return null;
  if (status === 'queued') {
    later(err?.code === '54000' ? RETRY_GAP_MS : RETRY_LATER_MS, fetchImpl);
    throw Object.assign(new Error(keptMessage(err)), { code: 'queued', reason: err?.code ?? null, cause: err });
  }
  throw err ?? Object.assign(new Error(NO_PROFILE), { code: 'profile' });
}

/**
 * Sends the rounds still waiting, oldest first, one at a time. Resolves to how many are still
 * waiting. Runs by itself when a page with this module opens, when the connection comes back and
 * when the page is shown again; never two at once.
 */
export async function flushRounds(fetchImpl) {
  if (flushing || !boardsConfigured() || !storage()) return unsentRounds().length;
  flushing = true;
  clearTimeout(flushTimer);
  let wait = 0;
  try {
    const waiting = unsentRounds();
    for (const [i, round] of waiting.entries()) {
      if (sending.has(round.id)) continue;
      const { status, err } = await sendKept(round, fetchImpl);
      if (status !== 'queued') continue;
      if (err?.code === '54000') {
        wait = wait || RETRY_GAP_MS; // this game waits its turn; other games' rounds can still go
        continue;
      }
      // No connection, or the server in trouble: the rest wait too, and say so.
      wait = RETRY_LATER_MS;
      for (const rest of waiting.slice(i + 1)) emit(rest, 'queued', keptMessage(err));
      break;
    }
  } finally {
    flushing = false;
    if (wait && unsentRounds().length) later(wait, fetchImpl);
  }
  return unsentRounds().length;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && storage()) {
  // A moment after the page opens, so the game's own first requests go first.
  setTimeout(() => flushRounds(), 3000);
  window.addEventListener('online', () => flushRounds());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') flushRounds();
  });
}

/**
 * Opens today's daily challenge round as it starts, before the game shows it (arked_open_daily):
 * a row of 0 points that recordRound fills in later, sent with the same `roundId`. The day's one
 * try is then taken from the first look, so a round seen on one phone can't be played again on
 * another. Resolves to 'open'; 'taken' (code 23505: today's round was already played, on another
 * phone or before the phone's data was cleared); or 'skip' when it can't be asked (no boards, no
 * connection, a hub without arked_open_daily, any other error), and the game plays on as before.
 * Never waits more than `waitMs`.
 */
export async function openDaily({ game, profile, date = null, roundId, waitMs = 4000 }, fetchImpl) {
  if (!boardsConfigured() || !profile || !roundId) return 'skip';
  const ask = rpc('arked_open_daily', {
    p_player_id: profile.playerId,
    p_game: game,
    p_play_date: date,
    p_round_id: roundId,
    p_nickname: profile.nickname,
    p_user_type: profile.userType,
    p_campus: profile.campus,
  }, fetchImpl).then(() => 'open', (err) => {
    if (err?.code === '42501') markBanned();
    return err?.code === '23505' ? 'taken' : 'skip';
  });
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve('skip'), waitMs); });
  try {
    return await Promise.race([ask, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Players by total points for `game` (null = every game): one day (`date`, YYYY-MM-DD) or all
 * time (null). Top 50 plus the caller's own row. Rows: { rank, nickname, user_type, campus,
 * total_points, total_seconds, plays, is_me }.
 */
export const topPlayers = (game, playerId, date = null, fetchImpl) =>
  rpc('arked_top', { p_game: game, p_player_id: playerId ?? null, p_play_date: date, p_limit: 50 }, fetchImpl);

/** Campuses by total points for `game`. Rows: { rank, campus, players, total_points, total_seconds, plays }. */
export const topCampuses = (game, fetchImpl) => rpc('arked_campus_rank', { p_game: game, p_limit: 50 }, fetchImpl);

/** Total play time: "45s", "12m 30s", "3j 05m". */
export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (hrs) return `${hrs}j ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${s}s`;
}

function h(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

function rankCell(rank) {
  const medal = { 1: '🥇', 2: '🥈', 3: '🥉' }[rank];
  return h('span', `lb-rank${medal ? ' medal' : ''}`, medal ?? String(rank));
}

/** Hari Ini / Keseluruhan list (Teka Kata's look). Rounds played ("4x") only when `showPlays`. */
export function playersList(rows, { showPlays = false } = {}) {
  const ol = h('ol', 'lb-list');
  let prevRank = 0;
  for (const r of rows) {
    // Top 50 plus the player's own row further down: mark the jump in rank.
    if (Number(r.rank) > prevRank + 1) {
      const gap = h('li', 'lb-gap');
      gap.setAttribute('aria-hidden', 'true');
      gap.append(h('span', null, '⋯'));
      ol.append(gap);
    }
    prevRank = Number(r.rank);
    const li = h('li', `lb-row${r.is_me ? ' me' : ''}`);
    const who = h('div', 'lb-who');
    const name = h('div', 'lb-name');
    name.append(h('span', null, r.nickname), h('span', `badge badge-${r.user_type}`, userTypeLabel(r.user_type)));
    const meta = [`⏱ ${formatDuration(Number(r.total_seconds))}`];
    if (showPlays) meta.push(`${r.plays}x`);
    if (r.user_type !== 'awam') meta.push(r.campus); // Orang Awam: no campus
    who.append(name, h('div', 'lb-meta', meta.join(' · ')));
    li.append(rankCell(Number(r.rank)), who, h('span', 'lb-score', Number(r.total_points).toLocaleString('ms-MY')));
    ol.append(li);
  }
  return ol;
}

/** Kampus list; the player's own campus is highlighted. */
export function campusList(rows, myCampus) {
  const ol = h('ol', 'lb-list');
  for (const r of rows) {
    const li = h('li', `lb-row${r.campus === myCampus ? ' me' : ''}`);
    const who = h('div', 'lb-who');
    who.append(h('div', 'lb-name', r.campus), h('div', 'lb-meta', `⏱ ${formatDuration(Number(r.total_seconds))} · ${r.players} pemain`));
    li.append(rankCell(Number(r.rank)), who, h('span', 'lb-score', Number(r.total_points).toLocaleString('ms-MY')));
    ol.append(li);
  }
  return ol;
}
