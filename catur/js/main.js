// Catur: screens, a game against the AI or a friend on the same phone, online games (the shared
// room kit: shared/room.js and shared/room-ui.js), results and the board. chess.js (rules.js)
// is the authority on every move; the AI thinks in a Web Worker (ai-worker.js); the board is
// drawn in 3D (scene3d.js, loaded when first wanted) or from above (flat.js).
import {
  Chess, LEVELS, REASONS, colourName, other, uci, outcome, playUci, replay, aiPoints, movePairs, captured, kingSquare,
} from './rules.js';
import { pieceSvg } from './pieces.js';
import { createFlat } from './flat.js';
import { setMuted, unlockSound, play as playSound } from './sound.js';
import { initAppsWarga, appsWargaHaptic, inAppsWarga, closeMiniApp, notifyAppReady } from '../../shared/appswarga.js';
import { initTouchButtons } from '../../shared/touch-buttons.js';
import { initFromArked, backToArked } from '../../shared/arked-link.js';
import { initProfile, loadProfile, withProfile } from '../../shared/profile.js';
import { gameKey, readShared, writeShared } from '../../shared/shared-store.js';
import { todayKL } from '../../shared/rng.js';
import * as lb from '../../shared/leaderboard.js';
import { createBoard } from '../../shared/board.js';
import { hardReload } from '../../shared/reload.js';
import {
  createRoomClient, readRoomParam, roomLink, clockFor, formatClock, timerLabel, myRooms, rememberRoom, forgetRoom, roomsConfigured,
} from '../../shared/room.js';
import { mountLobby } from '../../shared/room-ui.js';

const GAME_ID = 'catur';
const board = createBoard({ game: GAME_ID }); // Papan Markah (shared/board.js)
const SCREENS = ['home', 'talian', 'game', 'result', 'board'];
const K = { stats: 'catur.stats', settings: 'catur.settings', seenHelp: 'catur.seenHelp', saved: 'catur.saved' };
const AI_MIN_MS = 600; // the AI takes at least this long a move (the board's points-per-second limit counts on it)
const LOW_MS = 10000; // a clock under this shows red and ticks
// The online timers, as the lobby offers them (quick match pairs only the same one).
const TIMERS = [
  { group: 'Jam catur', name: 'Kilat', timer: { kind: 'clock', base_s: 180, inc_s: 2 } },
  { group: 'Jam catur', name: 'Pantas', timer: { kind: 'clock', base_s: 300, inc_s: 3 } },
  { group: 'Jam catur', name: 'Biasa', timer: { kind: 'clock', base_s: 600, inc_s: 5 } },
  { group: 'Jam catur', name: 'Santai', timer: { kind: 'clock', base_s: 900, inc_s: 10 } },
  { group: 'Setiap langkah', timer: { kind: 'move', per_s: 30 } },
  { group: 'Setiap langkah', timer: { kind: 'move', per_s: 60 } },
];
const DEFAULT_TIMER = TIMERS[2].timer;
const QUICK_TIMER = TIMERS[2].timer; // Cari lawan: always 10+5, so anyone searching is paired
const $ = (sel) => document.querySelector(sel);
const number = (n) => Number(n).toLocaleString('ms-MY');
const sameTimer = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function storeGet(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function storeSet(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* unavailable */ } }
function storeDel(key) { try { localStorage.removeItem(key); } catch { /* unavailable */ } }
function h(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/**
 * mode: 'online' | 'ai' | 'duo'; level (the AI's); colour (yours against the AI, and in a room you
 * make): 'w' | 'b' | 'rawak'; view: '3d' | 'atas'; flip (2 Pemain: the board turns to the side to
 * move); timer (the last online timer chosen); sound; buzz.
 */
function settings() {
  const s = { mode: 'online', level: 'sederhana', colour: 'w', view: '3d', flip: false, timer: DEFAULT_TIMER, lobby: 'quick', sound: true, buzz: true, ...storeGet(K.settings, {}) };
  if (!['online', 'ai', 'duo'].includes(s.mode)) s.mode = 'online';
  if (!LEVELS[s.level]) s.level = 'sederhana';
  if (!['w', 'b', 'rawak'].includes(s.colour)) s.colour = 'w';
  if (!['3d', 'atas'].includes(s.view)) s.view = '3d';
  if (!['quick', 'room'].includes(s.lobby)) s.lobby = 'quick';
  if (!TIMERS.some((t) => sameTimer(t.timer, s.timer))) s.timer = DEFAULT_TIMER;
  return s;
}
function saveSetting(key, value) {
  storeSet(K.settings, { ...settings(), [key]: value });
  renderSettings();
  appsWargaHaptic('selection');
}

// ---------- vibration ----------

const canBuzz = () => inAppsWarga() || typeof navigator.vibrate === 'function';
const BUZZ = {
  move: { ms: 10, haptic: ['impact', 'light'] },
  capture: { ms: 22, haptic: ['impact', 'medium'] },
  check: { ms: [30, 40, 30], haptic: ['notification', 'warning'] },
  win: { ms: [40, 50, 120], haptic: ['notification', 'success'] },
  lose: { ms: [90], haptic: ['notification', 'warning'] },
  low: { ms: 15, haptic: ['impact', 'light'] },
};
function buzz(kind) {
  const b = BUZZ[kind];
  if (!b || !settings().buzz) return;
  if (inAppsWarga()) appsWargaHaptic(...b.haptic);
  else try { navigator.vibrate?.(b.ms); } catch { /* not allowed */ }
}
const stats = () => ({ played: 0, won: 0, best: 0, ...storeGet(K.stats, {}) });

/**
 * session: the game on screen, or null.
 * { mode: 'ai'|'duo'|'online', chess, me: 'w'|'b'|null (null: 2 Pemain, or watching online),
 *   level, startedAt, selected, targets, last (chess.js's last move), over ({ winner, reason } | null),
 *   thinking (the AI), and online: code, rs (the room's last state), pending (our move on its way),
 *   invalid (the room's moves don't replay), presence (seats with the room open) }
 */
let session = null;
let lastResult = null;
let view = null; // the board view (flat.js or scene3d.js), made once per kind
let timers = [];
const later = (ms) => new Promise((resolve) => { timers.push(setTimeout(resolve, ms)); });

const seatColour = (seat) => (seat === 0 ? 'w' : 'b'); // seat 0 is White, and moves first
const colourSeat = (c) => (c === 'w' ? 0 : 1);

// ---------- routing (as in the other games: no game entry is left under home) ----------

function show(name) {
  for (const s of SCREENS) $(`#screen-${s}`).hidden = s !== name;
  document.body.dataset.screen = name;
  if (name === 'game') view?.start();
  else view?.stop();
}

function go(name, { replace = false } = {}) {
  const hash = `#/${name}`;
  if (!name) {
    if (history.state?.up) return history.back();
    if (location.hash !== hash) history.replaceState({ ...(history.state ?? {}), up: false }, '', hash);
    return route();
  }
  if (location.hash === hash) return route();
  if (replace) history.replaceState({ ...(history.state ?? {}), up: true }, '', hash);
  else history.pushState({ up: true }, '', hash);
  route();
}

function route() {
  const name = location.hash.replace(/^#\/?/, '');
  if (name === 'main') {
    if (session) return showGame();
    const set = settings();
    if (set.mode === 'online' && !savedGame()) return go('talian', { replace: true });
    if ((savedGame()?.mode ?? set.mode) === 'duo') return startLocal();
    return withProfile(startLocal, { onCancel: () => go('') });
  }
  if (name === 'tamat' && lastResult) return renderResult();
  // Anywhere else: the game on screen is put away. A local one is saved (Sambung); an online one
  // goes on without us watching (its clock too), and is listed on home to go back to.
  endSession();
  if (name === 'talian') return openLobby();
  if (name === 'papan') return openBoard();
  leaveRoom({ waitingOnly: true });
  renderHome();
}

function endSession() {
  const s = session;
  if (!s) return;
  if (s.mode !== 'online' && !s.over) saveLocal(s);
  if (s.mode === 'online') room?.close();
  for (const t of timers) clearTimeout(t);
  timers = [];
  session = null;
}

// ---------- home ----------

function renderSettings() {
  const s = settings();
  setMuted(!s.sound);
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === s.mode));
  for (const b of document.querySelectorAll('[data-level]')) b.setAttribute('aria-pressed', String(b.dataset.level === s.level));
  for (const b of document.querySelectorAll('[data-colour]')) b.setAttribute('aria-pressed', String(b.dataset.colour === s.colour));
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === s.view));
  $('#mode-hint').textContent = {
    online: 'Lawan rakan atau sesiapa sahaja, dengan jam; tidak direkodkan',
    ai: 'Markah direkodkan di papan markah',
    duo: 'Bergilir pada satu telefon; tidak direkodkan',
  }[s.mode];
  $('#level-row').hidden = s.mode !== 'ai';
  $('#colour-row').hidden = s.mode !== 'ai';
  $('#level-hint').textContent = `Menang: ${number(LEVELS[s.level].base)} mata, +500 jika dalam 20 langkah`;
  $('#view-hint').textContent = s.view === '3d' ? 'Papan 3D: seret untuk pusing' : 'Papan rata dari atas: ringan';
  $('#set-flip').hidden = s.mode !== 'duo';
  $('#set-flip').setAttribute('aria-checked', String(s.flip));
  $('#set-flip-hint').textContent = s.flip ? 'Papan berpusing ke arah pemain yang bergerak' : 'Putih sentiasa di bawah';
  $('#set-sound').setAttribute('aria-checked', String(s.sound));
  $('#set-sound-hint').textContent = s.sound ? 'Kesan bunyi' : 'Senyap';
  $('#set-buzz').hidden = !canBuzz();
  $('#set-buzz').setAttribute('aria-checked', String(s.buzz));
  $('#set-buzz-hint').textContent = s.buzz ? 'Bergetar bila menawan, sekak dan masa suntuk' : 'Tiada getaran';
  renderPlayButtons();
}

function renderPlayButtons() {
  const s = settings();
  const g = s.mode !== 'online' ? savedGame() : null;
  $('#btn-play').textContent = s.mode === 'online' ? 'Main Dalam Talian' : g ? 'Sambung' : 'Main';
  $('#btn-new').hidden = !g;
  $('#resume-hint').hidden = !g;
  if (g) {
    const who = g.mode === 'ai' ? `Lawan AI · ${LEVELS[g.level].name}` : '2 Pemain';
    $('#resume-hint').textContent = `Permainan belum tamat: ${who} · langkah ${Math.floor(g.moves.length / 2) + 1}`;
  }
}

function renderHome() {
  show('home');
  renderSettings();
  const t = stats();
  $('#st-best').textContent = number(t.best);
  $('#st-played').textContent = number(t.played);
  $('#st-won').textContent = number(t.won);
  // Online games this phone is in, to go back to.
  const rooms = myRooms(GAME_ID).filter((r) => r.status === 'playing');
  const box = $('#my-rooms');
  box.hidden = !rooms.length;
  box.replaceChildren();
  if (rooms.length) {
    box.append(h('h2', null, 'Permainan dalam talian anda'));
    for (const r of rooms) {
      const b = h('button', 'ct-room');
      b.type = 'button';
      b.append(h('b', null, r.code), h('small', null, r.opponent ? `lawan ${r.opponent}` : 'sedang berjalan'), h('span', 'ct-go', 'Sambung ›'));
      b.addEventListener('click', () => withProfile(() => enterRoom(() => roomClient().join(r.code), r.code)));
      box.append(b);
    }
  }
}

// ---------- the board view ----------

let scene3dModule = null;
function loadScene3d() {
  scene3dModule ??= import('./scene3d.js').catch((err) => { scene3dModule = null; throw err; });
  return scene3dModule;
}

/** The board view the settings ask for (3D falls back to Atas if the phone can't draw it). */
async function ensureView() {
  const want = settings().view;
  if (view?.kind === want) return view;
  let next = null;
  if (want === '3d') {
    try {
      const mod = await loadScene3d();
      if (view?.kind === '3d') return view;
      next = mod.createScene3d($('#ct-stage'), { onSquare, onTurned: renderViewButton });
    } catch (err) {
      console.error(err);
      toast('Peranti ini tidak dapat memaparkan 3D: papan rata digunakan.');
      storeSet(K.settings, { ...settings(), view: 'atas' });
    }
  }
  next ??= createFlat($('#ct-stage'), { onSquare });
  view?.dispose();
  view = next;
  if (session) {
    view.setOrientation(orientation(session), true);
    view.setPosition(session.chess);
    renderMarks();
  }
  if (document.body.dataset.screen === 'game') view.start();
  renderViewButton();
  return view;
}

/** Whose side is at the bottom: yours; in 2 Pemain the side to move when Pusing papan is on. */
function orientation(s) {
  if (s.mode === 'duo') return settings().flip ? s.chess.turn() : 'w';
  return s.me ?? 'w';
}

function renderViewButton() {
  const v = settings().view;
  const turned = !!view?.turned;
  const btn = $('#btn-view');
  btn.classList.toggle('turned', turned);
  $('#view-label').textContent = v === '3d' ? '3D' : 'Atas';
  btn.setAttribute('aria-label', turned ? 'Pandangan asal' : v === '3d' ? 'Paparan dari atas' : 'Paparan 3D');
}
async function viewButton() {
  if (view?.turned) return view.resetView();
  saveSetting('view', settings().view === '3d' ? 'atas' : '3d');
  await ensureView();
}

// ---------- drawing the game ----------

function renderMarks() {
  const s = session;
  if (!s || !view) return;
  view.setMarks({
    selected: s.selected,
    targets: s.targets,
    last: s.last ? { from: s.last.from, to: s.last.to } : null,
    check: s.chess.inCheck() ? kingSquare(s.chess, s.chess.turn()) : null,
  });
}

function nameOf(s, c) {
  if (s.mode === 'ai') return c === s.me ? (loadProfile()?.nickname || 'Anda') : `AI · ${LEVELS[s.level].name}`;
  if (s.mode === 'duo') return colourName(c);
  return s.rs?.players?.find((p) => p.seat === colourSeat(c))?.nickname ?? 'Menunggu…';
}

function noteOf(s, c) {
  const turn = s.chess.turn() === c;
  if (s.invalid) return { text: 'Permainan tidak sah', warn: true };
  if (s.over) return { text: s.over.winner === c ? 'Menang' : s.over.winner ? '' : 'Seri' };
  const notes = [];
  let warn = false;
  if (turn && s.chess.inCheck()) { notes.push('Sekak!'); warn = true; }
  if (turn) {
    if (s.mode === 'ai' && c !== s.me) notes.push(s.thinking ? 'Sedang berfikir…' : 'Giliran AI');
    else if (s.mode === 'online') notes.push(s.me == null ? 'Giliran' : c === s.me ? 'Giliran anda' : 'Giliran lawan');
    else notes.push(s.mode === 'duo' ? 'Giliran' : 'Giliran anda');
  }
  if (s.mode === 'online' && s.presence && s.me != null && c !== s.me && !s.presence.has(colourSeat(c))) {
    notes.push('di luar talian');
    warn = true;
  }
  return { text: notes.join(' · '), warn };
}

function renderSide(el, s, c) {
  el.dataset.colour = c;
  el.classList.toggle('on', !s.over && s.chess.turn() === c && !s.invalid);
  el.querySelector('.ct-name').textContent = nameOf(s, c);
  const n = noteOf(s, c);
  const note = el.querySelector('.ct-note');
  note.textContent = n.text;
  note.classList.toggle('warn', !!n.warn);
  const cap = captured(s.chess);
  const took = c === 'w' ? cap.byWhite : cap.byBlack;
  const lead = c === 'w' ? cap.diff : -cap.diff;
  el.querySelector('.ct-taken').innerHTML = took.map((t) => pieceSvg(t, other(c))).join('') + (lead > 0 ? `<b>+${lead}</b>` : '');
}

function renderSides() {
  const s = session;
  if (!s) return;
  const bottom = orientation(s);
  renderSide($('#side-bottom'), s, bottom);
  renderSide($('#side-top'), s, other(bottom));
  renderClocks();
}

function renderClocks() {
  const s = session;
  const timed = s?.mode === 'online' && !!s.rs?.timer;
  for (const id of ['#side-top', '#side-bottom']) {
    const el = $(id), clock = el.querySelector('.ct-clock');
    clock.hidden = !timed;
    if (!timed) continue;
    const ms = clockFor(s.rs, colourSeat(el.dataset.colour));
    clock.textContent = formatClock(ms);
    clock.classList.toggle('low', ms != null && ms < LOW_MS && s.rs.status === 'playing' && s.rs.turn === colourSeat(el.dataset.colour));
  }
}

function renderMoves() {
  const s = session;
  const list = $('#ct-moves');
  list.replaceChildren();
  if (!s) return;
  const sans = s.chess.history();
  const pairs = movePairs(sans);
  pairs.forEach((p, i) => {
    const li = h('li');
    li.append(h('i', null, `${p.n}.`));
    const w = h('span', null, p.w);
    li.append(w);
    if (p.b) li.append(' ', h('span', null, p.b));
    if (i === pairs.length - 1) li.lastElementChild.classList.add('now');
    list.append(li);
  });
  list.scrollLeft = list.scrollWidth;
}

function renderActions() {
  const s = session;
  if (!s) return;
  const playing = !s.over && !s.invalid;
  const seated = s.mode !== 'online' || s.me != null;
  $('#btn-undo').hidden = s.mode !== 'duo';
  $('#btn-undo').disabled = !playing || s.chess.history().length === 0;
  $('#btn-resign').hidden = s.mode === 'duo' || !seated || !playing;
  $('#btn-draw').hidden = s.mode !== 'online' || !seated || !playing;
  const mine = s.rs?.offer && s.rs.offer.by === s.rs.me;
  $('#btn-draw').disabled = !!s.rs?.offer || s.pending;
  $('#btn-draw').textContent = mine ? 'Seri ditawarkan' : 'Tawar seri';
  const theirs = s.mode === 'online' && playing && seated && s.rs?.offer?.kind === 'draw' && s.rs.offer.by !== s.rs.me;
  $('#ct-offer').hidden = !theirs;
  // Spectators and finished games: nothing to press, so the row goes.
  $('#ct-actions').hidden = !playing || !seated;
}

function renderGame() {
  const s = session;
  if (!s) return;
  const title = s.mode === 'ai' ? 'Lawan AI' : s.mode === 'duo' ? '2 Pemain' : s.me == null ? 'Menonton' : 'Dalam Talian';
  $('#game-title').textContent = title;
  $('#game-sub').textContent = s.mode === 'ai' ? LEVELS[s.level].name
    : s.mode === 'online' ? `${s.code} · ${timerLabel(s.rs?.timer)}` : '';
  renderSides();
  renderMoves();
  renderActions();
  renderMarks();
}

async function showGame() {
  show('game');
  renderGame();
  const v = await ensureView();
  if (!session) return;
  v.setOrientation(orientation(session), true);
  v.setPosition(session.chess);
  renderMarks();
  v.start();
}

// ---------- moving ----------

function canMove(s) {
  if (!s || s.over || s.thinking || s.invalid) return false;
  if (s.mode === 'ai') return s.chess.turn() === s.me;
  if (s.mode === 'duo') return true;
  return s.rs?.status === 'playing' && s.me != null && s.chess.turn() === s.me && !s.pending;
}

async function onSquare(sq) {
  const s = session;
  if (!s || document.querySelector('dialog[open]')) return;
  unlockSound();
  if (!canMove(s)) {
    const p = s.chess.get(sq);
    if (p && !s.over && s.mode !== 'duo' && p.color === s.me && s.chess.turn() !== s.me) toast('Tunggu giliran anda.');
    return;
  }
  if (s.selected && s.targets.some((t) => t.to === sq)) {
    const from = s.selected;
    const options = s.chess.moves({ square: from, verbose: true }).filter((m) => m.to === sq);
    let promotion;
    if (options.some((m) => m.promotion)) {
      promotion = await pickPromotion(s.chess.turn());
      if (!promotion || session !== s) return;
    }
    return makeMove(s, from, sq, promotion);
  }
  const piece = s.chess.get(sq);
  if (piece && piece.color === s.chess.turn() && s.selected !== sq) {
    s.selected = sq;
    s.targets = s.chess.moves({ square: sq, verbose: true }).map((m) => ({ to: m.to, capture: m.isCapture() }));
    appsWargaHaptic('selection');
  } else {
    s.selected = null;
    s.targets = [];
  }
  renderMarks();
}

function makeMove(s, from, to, promotion) {
  let move;
  try {
    move = s.chess.move({ from, to, promotion });
  } catch {
    return;
  }
  applied(s, move, true);
}

/** After a move is on the board (ours or theirs): draw it, sound it, then what comes next. */
function applied(s, move, mine) {
  s.selected = null;
  s.targets = [];
  s.last = move;
  view?.setPosition(s.chess, move);
  const check = s.chess.inCheck();
  playSound(move.isCapture() ? 'capture' : move.isKingsideCastle() || move.isQueensideCastle() ? 'castle' : 'move');
  if (check) { later(120).then(() => playSound('check')); buzz('check'); } else buzz(move.isCapture() ? 'capture' : 'move');
  if (s.mode === 'duo' && settings().flip && !outcome(s.chess)) later(450).then(() => { if (session === s) { view?.setOrientation(s.chess.turn()); renderSides(); } });
  if (s.mode === 'online') {
    if (mine) sendMove(s, move);
    renderGame();
    return;
  }
  saveLocal(s);
  renderGame();
  const o = outcome(s.chess);
  if (o) return finishLocal(s, o);
  if (s.mode === 'ai' && s.chess.turn() !== s.me) aiTurn(s);
}

async function pickPromotion(colour) {
  const dlg = $('#dlg-promo'), pick = $('#promo-pick');
  pick.replaceChildren();
  return new Promise((resolve) => {
    let chosen = null;
    for (const t of ['q', 'r', 'b', 'n']) {
      const b = h('button');
      b.type = 'button';
      b.innerHTML = pieceSvg(t, colour);
      b.setAttribute('aria-label', { q: 'Menteri', r: 'Tir', b: 'Gajah', n: 'Kuda' }[t]);
      b.addEventListener('click', () => { chosen = t; dlg.close(); });
      pick.append(b);
    }
    dlg.addEventListener('close', () => resolve(chosen), { once: true });
    dlg.showModal();
  });
}

function confirmBox(title, text, yes = 'Ya') {
  const dlg = $('#dlg-confirm');
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-yes').textContent = yes;
  return new Promise((resolve) => {
    let ok = false;
    const onYes = () => { ok = true; dlg.close(); };
    $('#confirm-yes').addEventListener('click', onYes, { once: true });
    dlg.addEventListener('close', () => { $('#confirm-yes').removeEventListener('click', onYes); resolve(ok); }, { once: true });
    dlg.showModal();
  });
}

// ---------- the AI ----------

let worker = null, workerBroken = false, aiSeq = 0;
function aiThink(fen, level) {
  return new Promise((resolve) => {
    const onMain = () => import('./ai.js').then((m) => resolve(m.chooseMove(fen, level)), () => resolve(null));
    if (workerBroken) return onMain();
    try {
      worker ??= new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    } catch {
      workerBroken = true;
      return onMain();
    }
    const id = ++aiSeq;
    const done = (move) => { worker?.removeEventListener('message', onMsg); worker?.removeEventListener('error', onErr); resolve(move); };
    const onMsg = (e) => { if (e.data?.id === id) done(e.data.move); };
    const onErr = (e) => { e.preventDefault?.(); workerBroken = true; worker = null; onMain(); };
    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', onErr);
    worker.postMessage({ id, fen, level });
  });
}

async function aiTurn(s) {
  s.thinking = true;
  renderSides();
  const t0 = performance.now();
  const m = await aiThink(s.chess.fen(), s.level);
  const wait = AI_MIN_MS - (performance.now() - t0);
  if (wait > 0) await later(wait);
  if (session !== s || s.over) return;
  s.thinking = false;
  if (!m) return renderSides();
  let move;
  try { move = s.chess.move(m); } catch { return renderSides(); }
  applied(s, move, false);
}

// ---------- local games (AI, 2 Pemain): saved after every move, so Sambung goes on ----------

function saveLocal(s) {
  if (!s || s.mode === 'online' || s.over) return;
  storeSet(K.saved, {
    v: 1, mode: s.mode, level: s.level, me: s.me,
    moves: s.chess.history({ verbose: true }).map(uci),
    elapsed: (performance.now() - s.startedAt) / 1000,
  });
}
function savedGame() {
  const g = storeGet(K.saved, null);
  return g?.v === 1 && ['ai', 'duo'].includes(g.mode) && Array.isArray(g.moves) && LEVELS[g.level] ? g : null;
}

async function startLocal() {
  unlockSound();
  const saved = savedGame();
  const set = settings();
  const mode = saved?.mode ?? set.mode;
  const level = saved?.level ?? set.level;
  let chess = new Chess();
  if (saved) {
    const r = replay(saved.moves);
    chess = r.chess;
    if (!r.ok) storeDel(K.saved);
  }
  const me = mode === 'ai' ? (saved?.me ?? (set.colour === 'rawak' ? (Math.random() < 0.5 ? 'w' : 'b') : set.colour)) : null;
  const now = performance.now();
  session = {
    mode, chess, me, level, startedAt: now - (saved?.elapsed ?? 0) * 1000,
    selected: null, targets: [], last: chess.history({ verbose: true }).at(-1) ?? null, over: null, thinking: false,
  };
  if (mode === 'ai') writeShared(gameKey(GAME_ID), { ...readShared(gameKey(GAME_ID)), lastPlayedAt: Date.now() });
  saveLocal(session);
  const s = session;
  await showGame();
  if (session !== s) return;
  const o = outcome(s.chess);
  if (o) return finishLocal(s, o);
  if (mode === 'ai' && s.chess.turn() !== s.me) aiTurn(s);
}

function finishLocal(s, o) {
  s.over = o;
  s.thinking = false;
  storeDel(K.saved);
  const seconds = Math.min(86400, Math.max(1, Math.round((performance.now() - s.startedAt) / 1000)));
  const ai = s.mode === 'ai';
  const result = o.winner == null ? 'draw' : o.winner === s.me ? 'win' : 'loss';
  const points = ai ? aiPoints(s.level, result, s.chess.moveNumber()) : 0;
  lastResult = {
    kind: s.mode, result, winner: o.winner, reason: o.reason, level: s.level, points, seconds,
    moves: s.chess.history().length, names: { w: nameOf(s, 'w'), b: nameOf(s, 'b') }, me: s.me,
    submit: { status: ai ? 'pending' : 'duo' },
  };
  if (ai) {
    const t = stats();
    t.played++;
    if (result === 'win') t.won++;
    t.best = Math.max(t.best, points);
    storeSet(K.stats, t);
    submitResult(lastResult);
  }
  const good = !ai || result !== 'loss';
  playSound(result === 'draw' ? 'draw' : good ? 'win' : 'lose');
  buzz(good ? 'win' : 'lose');
  renderGame();
  timers.push(setTimeout(() => {
    if (document.body.dataset.screen === 'game' && session === s) go('tamat', { replace: true });
  }, 1600));
}

async function undo() {
  const s = session;
  if (!s || s.mode !== 'duo' || s.over) return;
  if (!s.chess.undo()) return;
  s.selected = null;
  s.targets = [];
  s.last = s.chess.history({ verbose: true }).at(-1) ?? null;
  view?.setPosition(s.chess);
  if (settings().flip) view?.setOrientation(s.chess.turn());
  saveLocal(s);
  renderGame();
}

async function resign() {
  const s = session;
  if (!s || s.over) return;
  if (!(await confirmBox('Menyerah kalah?', s.mode === 'ai' ? 'Permainan ini dikira kalah.' : 'Lawan anda akan menang.', 'Menyerah'))) return;
  if (session !== s || s.over) return;
  if (s.mode === 'online') return roomAct('resign');
  finishLocal(s, { winner: other(s.me), reason: 'serah' });
}

// ---------- online ----------

let room = null;
let lobby = null;
let enteringNext = null; // the rematch room being joined
let clockTimer = 0, lastTick = 0;

function roomClient() {
  if (!room) {
    room = createRoomClient({ game: GAME_ID, profile: loadProfile });
    room.onState(onRoomState);
    room.onPresence((seats) => {
      if (session?.mode !== 'online') return;
      session.presence = seats;
      renderSides();
    });
  }
  return room;
}

function roomError(err) {
  if (err?.code === 'network') return 'Tiada sambungan ke pelayan. Cuba lagi.';
  if (err?.code === 'P0002') return 'Bilik tidak dijumpai. Semak kod bilik.';
  if (err?.code === '42501') return 'Akaun anda disekat.';
  if (err?.code === '54000') return err.message;
  if (err?.code === 'PGRST202' || err?.status === 404) return 'Permainan dalam talian belum disediakan di pelayan.';
  return err?.message || 'Ralat tidak dijangka.';
}

function openLobby() {
  show('talian');
  if (!lobby) {
    lobby = mountLobby($('#lobby'), {
      timers: TIMERS,
      timer: settings().timer,
      quickTimer: QUICK_TIMER,
      stats: () => roomClient().stats(),
      path: settings().lobby,
      roomChoices: [{
        icon: 'warna', label: 'Warna', note: 'Putih mula dahulu',
        items: [['w', 'Putih'], ['b', 'Hitam'], ['rawak', 'Rawak']],
        value: settings().colour, onPick: (c) => saveSetting('colour', c),
      }],
      onTimer: (t) => saveSetting('timer', t),
      onPath: (p) => saveSetting('lobby', p),
      onQuick: (timer) => withProfile(() => enterRoom(() => roomClient().quick(timer), null, 'Mencari lawan…')),
      onCreate: (timer) => withProfile(() => {
        const c = settings().colour;
        return enterRoom(() => roomClient().create({}, timer, c === 'rawak' ? null : colourSeat(c)), null, 'Membuat bilik…');
      }),
      onJoin: (code) => withProfile(() => enterRoom(() => roomClient().join(code), code, 'Masuk bilik…')),
      onCancel: () => leaveRoom({ waitingOnly: true }).then(() => lobby.showLobby()),
    });
  }
  $('#talian-sub').textContent = roomsConfigured() ? '' : 'Pelayan belum dikonfigurasi';
  const rs = room?.state;
  if (rs?.status === 'waiting') lobby.showWaiting({ code: rs.code, link: roomLink(rs.code), quick: rs.quick, timer: rs.timer });
  else lobby.showLobby();
}

/** Asks the server (create, join or quick); the room's states then come to onRoomState. */
async function enterRoom(ask, code = null, busyText = 'Menyambung…') {
  if (!roomsConfigured()) return toast('Pelayan belum dikonfigurasi.');
  unlockSound();
  if (document.body.dataset.screen !== 'talian') go('talian');
  lobby?.busy(busyText);
  if (code) lobby?.setCode(code);
  try {
    await ask();
    lobby?.busy(false);
  } catch (err) {
    lobby?.error(roomError(err));
  }
}

/** Leaves the room being waited in (calls it off); with waitingOnly false, also resigns a game. */
async function leaveRoom({ waitingOnly = false } = {}) {
  const rs = room?.state;
  if (!rs) return;
  if (waitingOnly && rs.status !== 'waiting') return room.close();
  try { await room.leave(); } catch { /* it goes on: the server finishes it when the time runs out */ }
}

function onRoomState(rs) {
  if (rs.status === 'waiting') {
    if (document.body.dataset.screen !== 'talian') go('talian');
    lobby?.showWaiting({ code: rs.code, link: roomLink(rs.code), quick: rs.quick, timer: rs.timer });
    return;
  }
  if (rs.status === 'cancelled') {
    if (document.body.dataset.screen === 'talian') { lobby?.showLobby(); lobby?.error('Bilik ini sudah dibatalkan.'); }
    return;
  }
  if (session?.mode === 'online' && session.code === rs.code) return syncOnline(session, rs);
  startOnline(rs);
}

function startOnline(rs) {
  endTimers();
  const r = replay(rs.moves, rs.state || null);
  const me = rs.me == null ? null : seatColour(rs.me);
  session = {
    mode: 'online', code: rs.code, rs, chess: r.chess, me, level: null, invalid: !r.ok,
    startedAt: performance.now(), selected: null, targets: [], last: r.chess.history({ verbose: true }).at(-1) ?? null,
    over: null, thinking: false, pending: false, presence: null, finishedShown: false,
  };
  enteringNext = null;
  if (rs.status === 'playing' && rs.ply === 0) { playSound('join'); buzz('move'); }
  const opponent = rs.players.find((p) => p.seat !== rs.me)?.nickname;
  if (me && opponent) rememberRoom(GAME_ID, rs.code, { opponent });
  if (rs.status === 'finished') setOver(session, rs, false);
  go('main', { replace: document.body.dataset.screen !== 'home' });
  startClock();
}

function syncOnline(s, rs) {
  s.rs = rs;
  const local = s.chess.history({ verbose: true }).map(uci);
  const prefix = (a, b) => a.length <= b.length && a.every((m, i) => m === b[i]);
  if (rs.moves.length > local.length && prefix(local, rs.moves)) {
    // The other side's move(s): play them on, the last one animated.
    let move = null;
    for (const m of rs.moves.slice(local.length)) move = playUci(s.chess, m);
    if (!move) s.invalid = true;
    else applied(s, move, false);
  } else if (s.pending && prefix(rs.moves, local)) {
    // Our own move is still on its way: keep it on the board.
  } else if (rs.moves.length !== local.length || !prefix(local, rs.moves)) {
    const r = replay(rs.moves, rs.state || null);
    s.chess = r.chess;
    s.invalid = !r.ok;
    s.last = r.chess.history({ verbose: true }).at(-1) ?? null;
    s.selected = null;
    s.targets = [];
    view?.setPosition(s.chess);
  }
  if (rs.state && !s.invalid && !s.pending) {
    const same = (a, b) => a.split(' ').slice(0, 4).join(' ') === b.split(' ').slice(0, 4).join(' ');
    if (!same(rs.state, s.chess.fen())) s.invalid = true;
  }
  if (rs.status === 'finished' && !s.over) setOver(s, rs, true);
  if (rs.next_code && rs.me != null && enteringNext !== rs.next_code) {
    enteringNext = rs.next_code;
    roomClient().join(rs.next_code).catch((err) => toast(roomError(err)));
  }
  renderGame();
  if (document.body.dataset.screen === 'result') renderResult();
}

function setOver(s, rs, live) {
  const r = rs.result ?? { winner: null, reason: 'setuju' };
  s.over = { winner: r.winner == null ? null : seatColour(r.winner), reason: r.reason };
  s.selected = null;
  s.targets = [];
  const result = s.me == null ? null : s.over.winner == null ? 'draw' : s.over.winner === s.me ? 'win' : 'loss';
  lastResult = {
    kind: 'online', result, winner: s.over.winner, reason: s.over.reason, me: s.me, code: rs.code,
    moves: s.chess.history().length, names: { w: nameOf(s, 'w'), b: nameOf(s, 'b') },
    seconds: Math.round((performance.now() - s.startedAt) / 1000), submit: { status: 'online' },
  };
  forgetRoom(GAME_ID, rs.code);
  if (!live) return;
  playSound(result === 'draw' ? 'draw' : result === 'loss' ? 'lose' : 'win');
  buzz(result === 'loss' ? 'lose' : 'win');
  timers.push(setTimeout(() => {
    if (document.body.dataset.screen === 'game' && session === s) go('tamat', { replace: true });
  }, 1600));
}

async function sendMove(s, move) {
  s.pending = true;
  renderActions();
  const o = outcome(s.chess);
  const result = o ? { winner: o.winner ? colourSeat(o.winner) : null, reason: o.reason } : null;
  try {
    const next = await roomClient().move(uci(move), s.chess.fen(), colourSeat(s.chess.turn()), result);
    if (next?.refused === 'masa') toast('Masa anda sudah tamat.');
  } catch (err) {
    toast(roomError(err));
    // Back to what the room has.
    const rs = room?.state;
    if (rs && session === s) {
      s.pending = false;
      const r = replay(rs.moves, rs.state || null);
      s.chess = r.chess;
      s.last = r.chess.history({ verbose: true }).at(-1) ?? null;
      view?.setPosition(s.chess);
    }
  } finally {
    s.pending = false;
    if (session === s) renderGame();
  }
}

async function roomAct(action) {
  try {
    await roomClient().act(action);
    return true;
  } catch (err) {
    toast(roomError(err));
    return false;
  }
}

/** The clocks tick on screen, and a low clock of one's own ticks out loud each second. */
function startClock() {
  clearInterval(clockTimer);
  clockTimer = setInterval(() => {
    const s = session;
    if (s?.mode !== 'online' || !s.rs?.timer || document.body.dataset.screen !== 'game') return;
    renderClocks();
    if (s.rs.status !== 'playing' || s.me == null || s.rs.turn !== s.rs.me) return;
    const ms = clockFor(s.rs, s.rs.me);
    if (ms != null && ms < LOW_MS && ms > 0 && Math.ceil(ms / 1000) !== lastTick) {
      lastTick = Math.ceil(ms / 1000);
      playSound('tick');
      buzz('low');
    }
  }, 100);
}
function endTimers() {
  for (const t of timers) clearTimeout(t);
  timers = [];
}

// ---------- result ----------

function renderResult() {
  const r = lastResult;
  show('result');
  const reason = REASONS[r.reason] ?? '';
  if (r.kind === 'duo') {
    $('#res-title').textContent = r.winner ? `${colourName(r.winner)} Menang!` : 'Seri';
  } else if (r.result == null) {
    $('#res-title').textContent = r.winner ? `${r.names[r.winner]} Menang` : 'Seri';
  } else {
    $('#res-title').textContent = r.result === 'win' ? 'Anda Menang!' : r.result === 'draw' ? 'Seri' : r.kind === 'ai' ? 'AI Menang' : 'Anda Kalah';
  }
  $('#res-detail').textContent = `${reason} · ${Math.ceil(r.moves / 2)} langkah`;
  $('#res-level').textContent = r.kind === 'ai' ? `Lawan AI · ${LEVELS[r.level].name}`
    : r.kind === 'duo' ? '2 Pemain' : `${r.names.w} (Putih) lawan ${r.names.b} (Hitam)`;
  $('#res-score').textContent = r.kind === 'ai' ? number(r.points) : '';
  $('#res-score').hidden = r.kind !== 'ai';
  $('#res-time').textContent = r.kind === 'online' ? '' : `Masa ${lb.formatDuration(r.seconds)}`;
  $('#res-again').textContent = r.kind === 'online' ? 'Main Semula' : 'Main Lagi';
  $('#res-again').hidden = r.kind === 'online' && r.me == null;
  renderSubmit();
}

function renderSubmit() {
  if (!lastResult || document.body.dataset.screen !== 'result') return;
  const r = lastResult, box = $('#res-submit');
  box.replaceChildren();
  box.className = 'res-submit';
  const st = r.submit.status;
  if (st === 'online') {
    const rs = session?.mode === 'online' && session.code === r.code ? session.rs : null;
    const meAsked = rs?.players?.find((p) => p.seat === rs.me)?.rematch;
    const theyAsked = rs?.players?.some((p) => p.seat !== rs.me && p.rematch);
    box.textContent = meAsked ? 'Menunggu lawan bersetuju main semula…'
      : theyAsked ? 'Lawan anda mahu main semula!' : 'Permainan dalam talian tidak direkodkan di papan markah.';
    $('#res-again').disabled = !!meAsked;
    return;
  }
  $('#res-again').disabled = false;
  box.textContent = st === 'duo' ? 'Permainan dua pemain tidak direkodkan.'
    : st === 'offline' ? 'Papan markah belum dikonfigurasi. Markah disimpan dalam peranti ini sahaja.'
      : st === 'sending' || st === 'pending' ? 'Menghantar markah…'
        : st === 'done' ? 'Markah direkodkan.'
          : `Gagal menghantar: ${r.submit.message}`;
  if (st === 'done') box.classList.add('ok');
  if (st === 'error') {
    box.classList.add('err');
    const retry = h('button', 'btn btn-link', 'Cuba semula');
    retry.type = 'button';
    retry.addEventListener('click', () => submitResult(r));
    box.append(retry);
  }
}

async function submitResult(r) {
  if (r.sending) return;
  const profile = loadProfile();
  if (!profile || !lb.boardsConfigured()) { r.submit = { status: 'offline' }; renderSubmit(); return; }
  r.sending = true;
  r.submit = { status: 'sending' };
  renderSubmit();
  try {
    await lb.recordRound({ game: GAME_ID, profile, points: r.points, seconds: r.seconds, date: todayKL() });
    r.submit = { status: 'done' };
  } catch (err) {
    r.submit = err.code === 'queued'
      ? { status: 'error', message: 'disimpan, akan dihantar semula sendiri.' }
      : { status: 'error', message: err.code === '54000' ? 'Terlalu cepat. Tunggu sebentar.' : err.message };
  } finally {
    r.sending = false;
    if (lastResult === r) renderSubmit();
  }
}

function playAgain() {
  const r = lastResult;
  if (r?.kind === 'online') {
    if (session?.mode === 'online' && session.code === r.code) return roomAct('rematch').then(renderSubmit);
    return go('talian', { replace: true });
  }
  session = null;
  go('main', { replace: true });
}

function newLocalGame() {
  const g = savedGame();
  if (!g) return go('main');
  confirmBox('Permainan baharu?', 'Permainan yang belum tamat akan dibuang.', 'Mula baharu').then((ok) => {
    if (!ok) return;
    storeDel(K.saved);
    renderHome();
    go('main');
  });
}

// ---------- leaderboard ----------

function openBoard() { show('board'); board.open(); } // shared/board.js: always opens on Hari Ini

// ---------- wiring ----------

function init() {
  initFromArked();
  initTouchButtons();
  initAppsWarga();
  initProfile();
  const help = () => $('#dlg-help').showModal();
  for (const id of ['#btn-help', '#btn-game-help', '#btn-talian-help']) $(id).addEventListener('click', help);
  $('#help-close').addEventListener('click', () => $('#dlg-help').close());
  $('#btn-hub').addEventListener('click', backToArked);
  $('#btn-close-app').addEventListener('click', closeMiniApp);
  $('#btn-version').addEventListener('click', () => { $('#btn-version').disabled = true; toast('Memuat semula…'); hardReload(); });

  for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => saveSetting('mode', b.dataset.mode));
  for (const b of document.querySelectorAll('[data-level]')) b.addEventListener('click', () => saveSetting('level', b.dataset.level));
  for (const b of document.querySelectorAll('.screen-home [data-colour]')) b.addEventListener('click', () => saveSetting('colour', b.dataset.colour));
  for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => saveSetting('view', b.dataset.view));
  $('#set-flip').addEventListener('click', () => saveSetting('flip', !settings().flip));
  $('#set-sound').addEventListener('click', () => { saveSetting('sound', !settings().sound); unlockSound(); playSound('move'); });
  $('#set-buzz').addEventListener('click', () => { saveSetting('buzz', !settings().buzz); buzz('capture'); });
  window.addEventListener('appswargaReady', renderSettings);

  $('#btn-play').addEventListener('click', () => go(settings().mode === 'online' ? 'talian' : 'main'));
  $('#btn-new').addEventListener('click', newLocalGame);
  $('#btn-board').addEventListener('click', () => go('papan'));
  $('#btn-quit').addEventListener('click', () => go(''));
  $('#btn-talian-back').addEventListener('click', () => go(''));
  $('#btn-view').addEventListener('click', viewButton);
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-resign').addEventListener('click', resign);
  $('#btn-draw').addEventListener('click', () => roomAct('offer_draw').then((ok) => ok && toast('Tawaran seri dihantar.')));
  $('#offer-yes').addEventListener('click', () => roomAct('accept'));
  $('#offer-no').addEventListener('click', () => roomAct('decline'));
  $('#promo-cancel').addEventListener('click', () => $('#dlg-promo').close());
  $('#confirm-no').addEventListener('click', () => $('#dlg-confirm').close());

  $('#res-home').addEventListener('click', () => go(''));
  $('#res-again').addEventListener('click', playAgain);
  $('#res-review').addEventListener('click', () => (session ? go('main', { replace: true }) : go('')));
  $('#res-board').addEventListener('click', () => go('papan'));
  $('#btn-board-back').addEventListener('click', () => go(''));

  // Keys: V turns the view between 3D and Atas; 0 puts a turned 3D view back.
  document.addEventListener('keydown', (e) => {
    if (document.body.dataset.screen !== 'game' || document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input')) return;
    if (e.key === 'v' || e.key === 'V') viewButton();
    else if (e.key === '0' || e.key === 'Home') view?.resetView();
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('pagehide', () => { if (session && session.mode !== 'online') saveLocal(session); });

  renderViewButton();
  // A link to a room (?bilik=CODE): straight into it.
  const code = readRoomParam();
  if (code) {
    storeSet(K.settings, { ...settings(), mode: 'online' });
    history.replaceState(history.state, '', location.pathname + location.search.replace(/([?&])(bilik|room)=[^&]*&?/, '$1').replace(/[?&]$/, '') + '#/');
    route();
    withProfile(() => enterRoom(() => roomClient().join(code), code, 'Masuk bilik…'));
  } else {
    if (!storeGet(K.seenHelp, false)) {
      storeSet(K.seenHelp, true);
      help();
    }
    // A reload on a game screen: local games go on (saved); online ones start from home.
    if (location.hash === '#/main' && settings().mode === 'online' && !savedGame()) history.replaceState(history.state, '', '#/');
    route();
  }
  requestAnimationFrame(() => notifyAppReady());
  if (settings().view === '3d') setTimeout(() => loadScene3d().catch(() => {}), 800);
}

init();
