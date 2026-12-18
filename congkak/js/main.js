// Congkak: screens, the osom that decides who starts, turns against the AI or a player online
// (the room kit: shared/room.js and shared/room-ui.js; js/online.js), results and the board.
import { AI, PLAYER, LEVELS, newGame, play, legalMoves, chooseMove, roundPoints, winner } from './rules.js';
import { boardToView, boardFromView, checkRoom, encode, toView, sideSeat, viewMove, ONLINE_SPEED } from './online.js';
import { setMuted, unlockSound, play as playSound } from './sound.js';
import { initAppsWarga, appsWargaHaptic, closeMiniApp, notifyAppReady } from '../../shared/appswarga.js';
import { initTouchButtons } from '../../shared/touch-buttons.js';
import { initFromArked, backToArked } from '../../shared/arked-link.js';
import { initProfile, loadProfile, withProfile } from '../../shared/profile.js';
import { gameKey, readShared, writeShared } from '../../shared/shared-store.js';
import { todayKL } from '../../shared/rng.js';
import * as lb from '../../shared/leaderboard.js';
import { createBoard } from '../../shared/board.js';
import { hardReload } from '../../shared/reload.js';
import {
  createRoomClient, readRoomParam, roomLink, clockFor, formatClock, timerLabel, myRooms, rememberRoom, forgetRoom,
  roomsConfigured, deciding,
} from '../../shared/room.js';
import { mountLobby } from '../../shared/room-ui.js';

const GAME_ID = 'congkak';
const board = createBoard({ game: GAME_ID }); // Papan Markah (shared/board.js)
const SCREENS = ['home', 'talian', 'game', 'result', 'board'];
const K = { stats: 'congkak.stats', settings: 'congkak.settings', seenHelp: 'congkak.seenHelp', view: 'congkak.view', osom: 'congkak.osom' };
const OSOM = { batu: '✊', gunting: '✌️', kain: '✋' };
const OSOM_NAME = { batu: 'Batu', gunting: 'Gunting', kain: 'Kain' };
const BEATS = { batu: 'gunting', gunting: 'kain', kain: 'batu' };
// Online, a time for each move only: congkak's choices are quick, a long sowing is not counted.
const TIMERS = [
  { group: 'Setiap langkah', name: 'Pantas', timer: { kind: 'move', per_s: 30 } },
  { group: 'Setiap langkah', name: 'Santai', timer: { kind: 'move', per_s: 60 } },
];
const QUICK_TIMER = TIMERS[0].timer; // Cari lawan: always 30 s, so anyone searching is paired
const PICK_MS = 30000; // the osom's time to pick without a per-move timer (as the room kit)
const LOW_MS = 10000; // a clock under this shows red
const REASONS = { rumah: 'Semua guli sudah dikira', serah: 'Menyerah', masa: 'Masa tamat' };
const $ = (sel) => document.querySelector(sel);
const number = (n) => Number(n).toLocaleString('ms-MY');
const sameTimer = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function storeGet(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function storeSet(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* unavailable */ } }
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
  toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}

/**
 * mode: 'ai' | 'online'; level (the AI's); timer and lobby (the online lobby's last choices).
 * fast (fast sowing) is for games against the AI: online, both phones always sow fast
 * (ONLINE_SPEED), so a long sowing keeps no one waiting and both see it end together.
 */
function settings() {
  const s = { mode: 'ai', level: 'mudah', sound: true, follow: true, fast: false, timer: QUICK_TIMER, lobby: 'quick', ...storeGet(K.settings, {}) };
  if (!LEVELS[s.level]) s.level = 'mudah';
  if (!['ai', 'online'].includes(s.mode)) s.mode = 'ai';
  if (!TIMERS.some((t) => sameTimer(t.timer, s.timer))) s.timer = QUICK_TIMER;
  if (!['quick', 'room'].includes(s.lobby)) s.lobby = 'quick';
  return s;
}
/** The sowing speed: online always fast; against the AI, as the player set it. */
const speedFor = (mode) => (mode === 'online' ? ONLINE_SPEED : settings().fast ? 2 : 1);
const stats = () => ({ played: 0, won: 0, best: 0, ...storeGet(K.stats, {}) });

/**
 * session (null when no round is open):
 *   { mode: 'ai', state, level, startedAt, busy, deciding }, or online
 *   { mode: 'online', state (the board as this phone sees it: its own row is PLAYER's), code,
 *     rs (the room's last state), me (seat, or null watching), applied (room moves on the board),
 *     busy (sowing on screen), deciding (the osom), invalid, presence, over, osomRounds, osomShown }
 */
let session = null;
let lastResult = null;
let scene = null;
let aiTimer = 0;

// ---------- routing (as in the other games: no game entry is left under home) ----------

function show(name) {
  for (const s of SCREENS) $(`#screen-${s}`).hidden = s !== name;
  document.body.dataset.screen = name;
  if (name === 'game') scene?.start();
  else scene?.stop();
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
    if (session) return show('game');
    if (settings().mode === 'online') return go('talian', { replace: true });
    return withProfile(startGame, { onCancel: () => go('') });
  }
  if (name === 'tamat' && lastResult) return renderResult(); // an online room is still followed (a rematch)
  // Anywhere else: the round on screen is given up. An online game goes on without us watching
  // (‹ asks first and resigns it; the phone's Back can't ask): it is listed on home to go back to.
  endSession();
  if (name === 'talian') return openLobby();
  if (name === 'papan') return openBoard();
  leaveRoom({ waitingOnly: true });
  renderHome();
}

/** Puts the round on screen away (its timers, the sowing, the osom), keeping the room followed. */
function dropSession() {
  clearTimeout(aiTimer);
  if ($('#dlg-osom').open) $('#dlg-osom').close();
  if (session) scene?.abort();
  session = null;
}
function endSession() {
  const online = session?.mode === 'online';
  dropSession();
  if (online) room?.close();
}

// ---------- home ----------

function renderSettings() {
  const s = settings();
  setMuted(!s.sound);
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === s.mode));
  $('#mode-hint').textContent = s.mode === 'online' ? 'Lawan rakan atau sesiapa sahaja; tidak direkodkan' : 'Markah direkodkan di papan markah';
  $('#level-row').hidden = s.mode !== 'ai';
  $('#set-fast').hidden = s.mode !== 'ai'; // online always sows fast
  for (const b of document.querySelectorAll('.cg-levels [data-level]')) b.setAttribute('aria-pressed', String(b.dataset.level === s.level));
  $('#level-hint').textContent = `Menang hingga ${number(LEVELS[s.level].max)} mata`;
  $('#btn-play').textContent = s.mode === 'online' ? 'Main Dalam Talian' : 'Main';
  for (const [id, key, on, off] of [
    ['#set-sound', 'sound', 'Kesan bunyi guli', 'Senyap'],
    ['#set-follow', 'follow', 'Kamera ikut tangan', 'Pandangan seluruh papan'],
    ['#set-fast', 'fast', 'Guli diagih dua kali lebih laju', 'Kelajuan biasa'],
  ]) {
    $(id).setAttribute('aria-checked', String(s[key]));
    $(`${id}-hint`).textContent = s[key] ? on : off;
  }
}

function saveSetting(key, value) {
  storeSet(K.settings, { ...settings(), [key]: value });
  renderSettings();
  appsWargaHaptic('selection');
}

function renderHome() {
  show('home');
  renderSettings();
  const s = stats();
  $('#st-best').textContent = number(s.best);
  $('#st-played').textContent = number(s.played);
  $('#st-won').textContent = number(s.won);
  // Online games this phone is in, to go back to.
  const rooms = myRooms(GAME_ID).filter((r) => r.status === 'playing');
  const box = $('#my-rooms');
  box.hidden = !rooms.length;
  box.replaceChildren();
  if (rooms.length) {
    box.append(h('h2', null, 'Permainan dalam talian anda'));
    for (const r of rooms) {
      const b = h('button', 'cg-room');
      b.type = 'button';
      b.append(h('b', null, r.code), h('small', null, r.opponent ? `lawan ${r.opponent}` : 'sedang berjalan'), h('span', 'cg-go', 'Sambung ›'));
      b.addEventListener('click', () => withProfile(() => enterRoom(() => roomClient().join(r.code), r.code)));
      box.append(b);
    }
  }
}

// ---------- the round ----------

async function ensureScene() {
  if (scene) return scene;
  const { createScene } = await import('./scene.js');
  scene = createScene($('#cg-stage'), {
    onPitTap: playerMove,
    sound: playSound,
    // How far down the scene the bar and status line reach (they float over it).
    topInset: () => $('#game-status').getBoundingClientRect().bottom - $('#cg-stage').getBoundingClientRect().top,
    // The camera angle the player turned to is kept for later games.
    view: storeGet(K.view, null),
    onViewChange: (view) => storeSet(K.view, view),
  });
  return scene;
}

async function startGame() {
  unlockSound();
  const { level } = settings();
  try {
    await ensureScene();
  } catch (err) {
    console.error(err);
    toast('Peranti ini tidak dapat memaparkan 3D.');
    return go('', { replace: true });
  }
  scene.setSpeed(speedFor('ai'));
  scene.setNames('anda', 'AI');
  session = { mode: 'ai', state: newGame(), level, startedAt: Date.now(), busy: false, deciding: true };
  writeShared(gameKey(GAME_ID), { ...readShared(gameKey(GAME_ID)), lastPlayedAt: Date.now() });
  show('game');
  scene.reset(session.state);
  scene.setTurn(session.state, false);
  renderScores(session.state);
  $('#game-mode').textContent = LEVELS[level].name;
  $('#game-clock').hidden = true;
  // An osom stands until its round is played out: leaving and starting again keeps who starts,
  // so the osom can't be played again until the player goes first.
  const kept = storeGet(K.osom, null);
  if (kept === PLAYER || kept === AI) {
    session.deciding = false;
    session.state.turn = kept;
    toast(kept === PLAYER ? 'Osom tadi masih dikira: anda mula dahulu.' : 'Osom tadi masih dikira: AI mula dahulu.');
    return nextTurn();
  }
  setStatus('Osom dahulu: siapa mula?', null);
  openOsom();
}

/** The names on the board: the near side's and the far side's. */
function sideName(side, s = session) {
  if (s?.mode !== 'online') return side === PLAYER ? 'Anda' : 'AI';
  const seat = sideSeat(side, s.me ?? 0);
  const name = s.rs?.players?.find((p) => p.seat === seat)?.nickname ?? 'Lawan';
  return side === PLAYER && s.me != null ? 'Anda' : name;
}

function renderScores(st) {
  $('#game-score').textContent = `${sideName(PLAYER)} ${st.stores[PLAYER]} – ${st.stores[AI]} ${sideName(AI)}`;
}

function setStatus(text, who) {
  $('#game-status-text').textContent = text;
  $('#game-status').dataset.who = who === PLAYER ? 'player' : who === AI ? 'ai' : '';
}

/** Osom (batu, gunting, kain) decides who sows first. */
const OSOM_SHAKE_MS = 900; // three bobs of the fists before the hands show
const shakeMs = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 150 : OSOM_SHAKE_MS);
function resetOsom(sub) {
  $('#osom-sub').textContent = sub;
  $('#osom-you').textContent = OSOM.batu;
  $('#osom-ai').textContent = OSOM.batu;
  $('#osom-arena').classList.remove('shaking');
  $('#osom-side-you').classList.remove('won');
  $('#osom-side-ai').classList.remove('won');
  $('#osom-result').replaceChildren();
  for (const b of document.querySelectorAll('#osom-choices button')) {
    b.disabled = false;
    b.setAttribute('aria-pressed', 'false');
  }
}

function openOsom() {
  $('#osom-them').textContent = 'AI';
  $('#osom-time').hidden = true;
  resetOsom('Siapa mula dahulu? Pilih tangan anda.');
  $('#dlg-osom').showModal();
}

/** Both fists shake, then the hands show; `then` runs after (unless the round has changed). */
function revealOsom(s, mine, theirs, then) {
  $('#osom-you').textContent = OSOM.batu;
  $('#osom-ai').textContent = OSOM.batu;
  $('#osom-side-you').classList.remove('won');
  $('#osom-side-ai').classList.remove('won');
  $('#osom-result').replaceChildren();
  $('#osom-sub').textContent = 'Osom… osom… som!';
  const arena = $('#osom-arena');
  arena.classList.remove('shaking');
  void arena.offsetWidth; // restart the animation
  arena.classList.add('shaking');
  setTimeout(() => {
    if (session !== s) return;
    arena.classList.remove('shaking');
    $('#osom-you').textContent = OSOM[mine];
    $('#osom-ai').textContent = OSOM[theirs];
    then();
  }, shakeMs());
}

function chooseOsom(mine) {
  const s = session;
  if (!s?.deciding || $('#osom-arena').classList.contains('shaking')) return;
  unlockSound();
  appsWargaHaptic('selection');
  for (const b of document.querySelectorAll('#osom-choices button')) {
    b.disabled = true;
    b.setAttribute('aria-pressed', String(b.dataset.osom === mine));
  }
  if (s.mode === 'online') return pickOsomOnline(s, mine);
  const options = Object.keys(OSOM);
  const theirs = options[crypto.getRandomValues(new Uint32Array(1))[0] % 3];
  // Osom… osom… som! Both fists shake, then the hands show.
  revealOsom(s, mine, theirs, () => {
    const result = $('#osom-result');
    if (mine === theirs) {
      $('#osom-sub').textContent = `Sama-sama ${OSOM_NAME[mine]}.`;
      result.replaceChildren(h('span', 'draw', 'Seri! Pilih sekali lagi.'));
      playSound('draw');
      setTimeout(() => { if (session === s && s.deciding) resetOsom('Seri tadi. Pilih tangan anda.'); }, 1100);
      return;
    }
    const playerFirst = BEATS[mine] === theirs;
    storeSet(K.osom, playerFirst ? PLAYER : AI);
    $(playerFirst ? '#osom-side-you' : '#osom-side-ai').classList.add('won');
    $('#osom-sub').textContent = playerFirst ? `${OSOM_NAME[mine]} menang ${OSOM_NAME[theirs]}.` : `${OSOM_NAME[theirs]} menang ${OSOM_NAME[mine]}.`;
    result.replaceChildren(h('span', playerFirst ? 'win' : 'lose', playerFirst ? 'Anda mula dahulu!' : 'AI mula dahulu.'));
    playSound(playerFirst ? 'capture' : 'turn');
    setTimeout(() => {
      if (session !== s) return;
      $('#dlg-osom').close();
      s.deciding = false;
      s.state.turn = playerFirst ? PLAYER : AI;
      nextTurn();
    }, 1500);
  });
}

function nextTurn() {
  const s = session;
  if (!s) return;
  if (s.mode === 'online') return afterTurn(s);
  const st = s.state;
  if (st.over) return finish();
  if (st.turn === PLAYER) {
    scene.setTurn(st, true);
    setStatus('Giliran anda: pilih satu lubang di baris anda.', PLAYER);
    playSound('turn');
    return;
  }
  scene.setTurn(st, false);
  setStatus('AI sedang berfikir…', AI);
  aiTimer = setTimeout(() => {
    if (session !== s) return;
    const move = chooseMove(st, s.level);
    if (move >= 0) sow(move);
  }, s.level === 'pakar' ? 500 : 800);
}

function playerMove(i) {
  const s = session;
  if (!s || s.busy || s.deciding || s.state.turn !== PLAYER || !legalMoves(s.state).includes(i)) return;
  if (s.mode === 'online') return onlineMove(s, i);
  unlockSound();
  appsWargaHaptic('selection');
  sow(i);
}

async function sow(i) {
  const s = session;
  const st = s.state;
  const player = st.turn;
  s.busy = true;
  scene.setTurn(st, false);
  setStatus(player === PLAYER ? `Anda mengagih guli dari lubang ${i + 1}…` : `AI mengagih guli dari lubang ${14 - i}…`, player);
  const events = play(st, i, true);
  const done = await scene.playEvents(events, player, { follow: settings().follow, onStep: renderScores });
  if (!done || session !== s) return;
  s.busy = false;
  scene.sync(st);
  renderScores(st);
  if (!st.over && st.turn === player) {
    toast(player === PLAYER ? 'Masuk rumah! Giliran tambahan.' : 'AI dapat giliran tambahan.');
  }
  nextTurn();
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

/** ‹ in a round: an online game still being played is resigned, after asking. */
async function quitGame() {
  const s = session;
  if (s?.mode === 'online' && s.me != null && s.rs?.status === 'playing' && !s.over) {
    if (!(await confirmBox('Tinggalkan permainan?', 'Anda dikira menyerah dan lawan anda menang.', 'Tinggalkan'))) {
      if (session === s && s.deciding && s.me != null && !$('#dlg-osom').open) $('#dlg-osom').showModal();
      return;
    }
    try { await room?.leave(); } catch { /* it goes on: the server finishes it when the time runs out */ }
  }
  go('');
}

// ---------- online ----------

let room = null;
let lobby = null;
let enteringNext = null; // the rematch room being joined
let clockTimer = 0;

function roomClient() {
  if (!room) {
    room = createRoomClient({ game: GAME_ID, profile: loadProfile, start: 'osom' });
    room.onState(onRoomState);
    room.onPresence((seats) => {
      if (session?.mode !== 'online') return;
      session.presence = seats;
      renderBar(session);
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
      quickFact: { icon: 'mula', label: 'Mula', value: 'Osom' },
      stats: () => roomClient().stats(),
      path: settings().lobby,
      onTimer: (t) => saveSetting('timer', t),
      onPath: (p) => saveSetting('lobby', p),
      onQuick: (timer) => withProfile(() => enterRoom(() => roomClient().quick(timer), null, 'Mencari lawan…')),
      onCreate: (timer) => withProfile(() => enterRoom(() => roomClient().create({}, timer, null), null, 'Membuat bilik…')),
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
  try { await room.leave(); } catch { /* it goes on */ }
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
  if (startingCode === rs.code) return; // the 3D scene is still loading for it
  startOnline(rs);
}

let startingCode = null;
async function startOnline(rs) {
  startingCode = rs.code;
  try {
    await ensureScene();
  } catch (err) {
    console.error(err);
    startingCode = null;
    return toast('Peranti ini tidak dapat memaparkan 3D.');
  }
  startingCode = null;
  rs = room?.state?.code === rs.code ? room.state : rs; // what came in while the scene loaded
  dropSession();
  const me = rs.me;
  const c = checkRoom(rs);
  const s = {
    mode: 'online', code: rs.code, rs, me, state: boardToView(c.state, me ?? 0), applied: rs.moves.length,
    invalid: !c.ok, busy: false, deciding: deciding(rs), presence: null, over: null,
    osomRounds: rs.start?.rounds?.length ?? 0, osomShown: !deciding(rs), startedAt: Date.now(),
  };
  session = s;
  enteringNext = null;
  const opponent = rs.players.find((p) => p.seat !== rs.me)?.nickname;
  if (me != null && opponent) rememberRoom(GAME_ID, rs.code, { opponent });
  scene.setSpeed(speedFor('online'));
  scene.setNames(me == null ? sideName(PLAYER, s) : 'anda', sideName(AI, s));
  scene.reset(s.state);
  scene.setTurn(s.state, false);
  renderScores(s.state);
  renderBar(s);
  go('main', { replace: document.body.dataset.screen !== 'home' });
  if (rs.status === 'playing' && rs.ply === 0) playSound('turn');
  startClock();
  if (rs.status === 'finished') setOver(s, rs, false);
  if (s.deciding) return showOsomOnline(s);
  afterTurn(s);
}

function renderBar(s) {
  if (session !== s) return;
  const away = s.presence && s.me != null && !s.over && !s.presence.has(1 - s.me);
  $('#game-mode').textContent = `${s.me == null ? 'Menonton · ' : ''}${s.code} · ${timerLabel(s.rs?.timer)}${away ? ' · lawan di luar talian' : ''}`;
}

function syncOnline(s, rs) {
  s.rs = rs;
  renderBar(s);
  hurry(s);
  if (rs.next_code && rs.me != null && enteringNext !== rs.next_code) {
    enteringNext = rs.next_code;
    roomClient().join(rs.next_code).catch((err) => toast(roomError(err)));
  }
  if (rs.status === 'finished' && !s.over) setOver(s, rs, true);
  if (s.deciding && rs.status === 'finished') {
    // Over before anyone moved (a resignation during the osom).
    s.deciding = false;
    if ($('#dlg-osom').open) $('#dlg-osom').close();
    return rebuild(s);
  }
  if (s.deciding) {
    showOsomOnline(s);
    if (s.deciding) return;
  }
  catchUp(s);
  if (document.body.dataset.screen === 'result') renderResult();
}

/** The osom against the other player: picks go to the room, both hands show when both are in. */
function showOsomOnline(s) {
  const st = s.rs.start;
  if (s.me == null) {
    setStatus('Osom: siapa mula…', null);
    if (!st?.done) return;
    s.deciding = false;
    return rebuild(s);
  }
  const dlg = $('#dlg-osom');
  if (!dlg.open && !s.osomShown && document.body.dataset.screen === 'game') {
    $('#osom-them').textContent = sideName(AI, s);
    resetOsom('Siapa mula dahulu? Pilih tangan anda.');
    dlg.showModal();
  }
  setStatus('Osom dahulu: siapa mula?', null);
  if (s.revealing) return; // the hands are showing; the next state is looked at after
  const rounds = st?.rounds ?? [];
  if (rounds.length > s.osomRounds) {
    // A tie: both hands show, then both pick again.
    const [a, b] = rounds[rounds.length - 1];
    s.osomRounds = rounds.length;
    const mine = s.me === 0 ? a : b, theirs = s.me === 0 ? b : a;
    s.revealing = true;
    revealOsom(s, mine, theirs, () => {
      $('#osom-sub').textContent = `Sama-sama ${OSOM_NAME[mine]}.`;
      $('#osom-result').replaceChildren(h('span', 'draw', 'Seri! Pilih sekali lagi.'));
      playSound('draw');
      setTimeout(() => {
        if (session !== s) return;
        s.revealing = false;
        resetOsom('Seri tadi. Pilih tangan anda.');
        showOsomOnline(s);
      }, 1100);
    });
    return;
  }
  if (st?.done) {
    if (s.osomShown) return;
    s.osomShown = true;
    const [a, b] = st.result?.picks ?? ['batu', 'batu'];
    const mine = s.me === 0 ? a : b, theirs = s.me === 0 ? b : a;
    const first = st.result?.seat === s.me;
    s.revealing = true;
    revealOsom(s, mine, theirs, () => {
      const them = sideName(AI, s);
      $(first ? '#osom-side-you' : '#osom-side-ai').classList.add('won');
      $('#osom-sub').textContent = first ? `${OSOM_NAME[mine]} menang ${OSOM_NAME[theirs]}.` : `${OSOM_NAME[theirs]} menang ${OSOM_NAME[mine]}.`;
      $('#osom-result').replaceChildren(h('span', first ? 'win' : 'lose', first ? 'Anda mula dahulu!' : `${them} mula dahulu.`));
      $('#osom-time').hidden = true;
      playSound(first ? 'capture' : 'turn');
      setTimeout(() => {
        if (session !== s) return;
        s.revealing = false;
        if ($('#dlg-osom').open) $('#dlg-osom').close();
        s.deciding = false;
        rebuild(s);
      }, 1500);
    });
    return;
  }
  // Still picking: one's own pick waits for the other's.
  const picked = st?.picked?.[s.me];
  for (const b of document.querySelectorAll('#osom-choices button')) b.disabled = !!picked;
  if (picked) $('#osom-sub').textContent = `Menunggu ${sideName(AI, s)} memilih…`;
}

async function pickOsomOnline(s, mine) {
  $('#osom-sub').textContent = `Menunggu ${sideName(AI, s)} memilih…`;
  try {
    await roomClient().start(mine);
  } catch (err) {
    toast(roomError(err));
    if (session === s && s.deciding) resetOsom('Pilih tangan anda.');
  }
}

/**
 * The sowing on screen never eats into one's own time: a slow phone plays it slower than the
 * time the mover allowed for it, so once the room says one's turn has begun, the rest is shown
 * at once.
 */
function hurry(s) {
  clearTimeout(s.hurryTimer);
  if (s.me == null || s.rs.status !== 'playing' || s.rs.turn !== s.me || !s.rs.timer) return;
  const startsIn = (s.rs.turn_started_at ?? 0) - (s.rs.server_now ?? 0) - (performance.now() - s.rs.at);
  s.hurryTimer = setTimeout(() => {
    if (session === s && s.busy && !s.deciding) rebuild(s);
  }, Math.max(0, startsIn) + 300);
}

/** The board from the room again, without sowing it out (a reload, a move refused, an odd state). */
function rebuild(s) {
  if (session !== s) return;
  clearTimeout(s.hurryTimer);
  const c = checkRoom(s.rs);
  scene.abort();
  s.busy = false;
  s.invalid = !c.ok;
  s.state = boardToView(c.state, s.me ?? 0);
  s.applied = s.rs.moves.length;
  scene.reset(s.state);
  renderScores(s.state);
  afterTurn(s);
}

/** Sows the room's moves that aren't on the board yet (the other side's), one after another. */
async function catchUp(s) {
  if (s.busy || s.deciding || s.invalid || session !== s) return;
  const seat = s.me ?? 0;
  while (session === s && s.applied < s.rs.moves.length) {
    const i = toView(Number(s.rs.moves[s.applied]), seat);
    const side = s.state.turn;
    if (s.state.over || !legalMoves(s.state).includes(i)) return rebuild(s);
    s.busy = true;
    scene.setTurn(s.state, false);
    setStatus(`${sideName(side, s)} mengagih guli dari lubang ${side === PLAYER ? i + 1 : 14 - i}…`, side);
    const events = play(s.state, i, true);
    s.applied++;
    const done = await scene.playEvents(events, side, { follow: settings().follow, onStep: renderScores });
    if (!done || session !== s) return;
    s.busy = false;
    scene.sync(s.state);
    renderScores(s.state);
    if (!s.state.over && s.state.turn === side && side === AI) toast(`${sideName(AI, s)} dapat giliran tambahan.`);
  }
  if (session !== s) return;
  // The board must be the room's: otherwise build it again from the room's moves.
  if (s.rs.state && encode(boardFromView(s.state, seat)) !== s.rs.state) return rebuild(s);
  afterTurn(s);
}

/** After a move (or none yet): whose turn it is, or the end. */
function afterTurn(s) {
  if (session !== s || s.busy) return;
  if (s.invalid) {
    scene.setTurn(s.state, false);
    return setStatus('Permainan tidak sah: papan tidak sepadan dengan langkah.', null);
  }
  if (s.over) {
    scene.setTurn(s.state, false);
    const w = s.over.winner;
    const text = w == null ? 'Seri!' : s.me == null ? `${s.rs.players.find((p) => p.seat === w)?.nickname ?? 'Lawan'} menang.`
      : w === s.me ? 'Anda menang!' : `${sideName(AI, s)} menang.`;
    setStatus(text, w == null ? null : sideSeat(w, s.me ?? 0) === PLAYER ? PLAYER : AI);
    return showResultSoon(s);
  }
  const mine = s.me != null && s.state.turn === PLAYER;
  scene.setTurn(s.state, mine);
  if (mine) {
    setStatus('Giliran anda: pilih satu lubang di baris anda.', PLAYER);
    if (s.turnSounded !== s.applied) { s.turnSounded = s.applied; playSound('turn'); }
  } else {
    setStatus(`Giliran ${sideName(s.state.turn, s)}…`, s.state.turn);
  }
  renderClock();
}

async function onlineMove(s, i) {
  if (s.me == null || s.invalid || s.over || s.rs.status !== 'playing' || s.applied !== s.rs.moves.length) return;
  unlockSound();
  appsWargaHaptic('selection');
  const mv = viewMove(s.state, i, s.me);
  s.applied++;
  s.busy = true;
  scene.setTurn(s.state, false);
  setStatus(`Anda mengagih guli dari lubang ${i + 1}…`, PLAYER);
  let failed = false;
  const sent = roomClient().move(mv.send.move, mv.send.position, mv.send.nextTurn, mv.send.result, { graceMs: mv.send.graceMs })
    .then((next) => { if (next?.refused === 'masa') { toast('Masa anda sudah tamat.'); failed = true; } })
    .catch((err) => { toast(roomError(err)); failed = true; });
  const done = await scene.playEvents(mv.events, PLAYER, { follow: settings().follow, onStep: renderScores });
  if (!done || session !== s) return;
  s.busy = false;
  scene.sync(s.state);
  renderScores(s.state);
  await sent;
  if (session !== s) return;
  if (failed) return rebuild(s);
  if (!s.state.over && s.state.turn === PLAYER) toast('Masuk rumah! Giliran tambahan.');
  catchUp(s);
}

function setOver(s, rs, live) {
  const r = rs.result ?? { winner: null, reason: 'rumah' };
  s.over = r;
  const result = s.me == null ? null : r.winner == null ? 'draw' : r.winner === s.me ? 'win' : 'loss';
  const names = [0, 1].map((seat) => rs.players.find((p) => p.seat === seat)?.nickname ?? 'Lawan');
  const stores = checkRoom(rs).state.stores.slice(); // the room's board at the end, by seat
  lastResult = { kind: 'online', result, winner: r.winner, reason: r.reason, me: s.me, code: rs.code, names, stores, live, submit: { status: 'online' } };
  forgetRoom(GAME_ID, rs.code);
  if (!live) return;
  playSound(result === 'draw' ? 'draw' : result === 'loss' ? 'lose' : 'win');
  appsWargaHaptic('notification', result === 'win' ? 'success' : 'warning');
}

/** Once the last sowing is over: the result screen. */
function showResultSoon(s) {
  if (s.resultSoon || !lastResult?.live || lastResult.code !== s.code) return;
  s.resultSoon = true;
  setTimeout(() => {
    if (document.body.dataset.screen === 'game' && session === s) go('tamat', { replace: true });
  }, 1400);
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

/** The move's time left (and the osom's), counted down on screen. */
function renderClock() {
  const s = session;
  const el = $('#game-clock');
  if (s?.mode !== 'online' || !s.rs?.timer || s.rs.status !== 'playing' || s.over || s.deciding || s.busy) {
    el.hidden = true;
  } else {
    const ms = clockFor(s.rs, s.rs.turn);
    el.hidden = ms == null;
    el.textContent = formatClock(ms);
    el.classList.toggle('low', ms != null && ms < LOW_MS);
  }
  const t = $('#osom-time');
  if (s?.mode === 'online' && s.deciding && $('#dlg-osom').open && !s.revealing) {
    const limit = s.rs.timer?.kind === 'move' ? s.rs.timer.per_s * 1000 : PICK_MS;
    const used = Math.max(0, (s.rs.server_now ?? 0) - (s.rs.turn_started_at ?? 0)) + (performance.now() - s.rs.at);
    t.hidden = false;
    t.textContent = `Masa memilih: ${formatClock(Math.max(0, limit - used))}`;
  } else {
    t.hidden = true;
  }
}
function startClock() {
  clearInterval(clockTimer);
  clockTimer = setInterval(() => {
    if (session?.mode === 'online' && document.body.dataset.screen === 'game') renderClock();
  }, 200);
}

// ---------- result ----------

function finish() {
  const s = session;
  const st = s.state;
  const win = winner(st);
  const points = roundPoints(st, s.level);
  const seconds = Math.min(86400, Math.max(1, Math.round((Date.now() - s.startedAt) / 1000)));
  lastResult = { kind: 'ai', stores: st.stores.slice(), win, points, seconds, level: s.level, submit: { status: 'pending' } };
  storeSet(K.osom, null); // the next round has its own osom
  const t = stats();
  t.played++;
  if (win === PLAYER) t.won++;
  t.best = Math.max(t.best, points);
  storeSet(K.stats, t);
  playSound(win === PLAYER ? 'win' : win === AI ? 'lose' : 'draw');
  appsWargaHaptic('notification', win === PLAYER ? 'success' : 'warning');
  setStatus(win === PLAYER ? 'Anda menang!' : win === AI ? 'AI menang.' : 'Seri!', win === -1 ? null : win);
  submitResult(lastResult);
  session = null;
  setTimeout(() => {
    if (document.body.dataset.screen === 'game' && !session) go('tamat', { replace: true });
  }, 1400);
}

function renderResult() {
  const r = lastResult;
  show('result');
  const online = r.kind === 'online';
  $('#res-score').hidden = online;
  $('#res-time').hidden = online;
  $('#res-again').textContent = online ? 'Main Semula' : 'Main Lagi';
  $('#res-again').hidden = online && r.me == null;
  if (online) {
    const me = r.me ?? 0, them = 1 - me;
    const youName = r.me == null ? r.names[me] : 'Anda';
    $('#res-title').textContent = r.result == null ? (r.winner == null ? 'Seri' : `${r.names[r.winner]} Menang`)
      : r.result === 'win' ? 'Anda Menang!' : r.result === 'draw' ? 'Seri' : 'Anda Kalah';
    $('#res-detail').textContent = `${youName} ${r.stores[me]} – ${r.stores[them]} ${r.names[them]}`;
    const who = r.winner == null ? null : r.names[1 - r.winner];
    $('#res-level').textContent = r.reason === 'serah' ? `${r.me != null && r.winner !== r.me ? 'Anda' : who} menyerah`
      : REASONS[r.reason] ?? '';
  } else {
    $('#res-title').textContent = r.win === PLAYER ? 'Anda Menang!' : r.win === AI ? 'AI Menang' : 'Seri';
    $('#res-detail').textContent = `Anda ${r.stores[PLAYER]} – ${r.stores[AI]} AI`;
    $('#res-level').textContent = `Tahap ${LEVELS[r.level].name}`;
    $('#res-score').textContent = number(r.points);
    $('#res-time').textContent = `Masa ${lb.formatDuration(r.seconds)}`;
  }
  renderSubmit();
}

function renderSubmit() {
  if (!lastResult || document.body.dataset.screen !== 'result') return;
  const r = lastResult, box = $('#res-submit');
  box.replaceChildren();
  box.className = 'res-submit';
  const st = r.submit.status;
  if (st === 'online') {
    const rs = room?.state?.code === r.code ? room.state : null;
    const meAsked = rs?.players?.find((p) => p.seat === rs.me)?.rematch;
    const theyAsked = rs?.players?.some((p) => p.seat !== rs.me && p.rematch);
    box.textContent = meAsked ? 'Menunggu lawan bersetuju main semula…'
      : theyAsked ? 'Lawan anda mahu main semula!' : 'Permainan dalam talian tidak direkodkan di papan markah.';
    $('#res-again').disabled = !!meAsked;
    return;
  }
  $('#res-again').disabled = false;
  box.textContent = st === 'offline' ? 'Papan markah belum dikonfigurasi. Markah disimpan dalam peranti ini sahaja.'
    : st === 'sending' || st === 'pending' ? 'Menghantar markah…'
      : st === 'done' ? (r.points ? 'Markah direkodkan.' : 'Pusingan direkodkan. Menang untuk dapat markah!')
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
    r.submit = { status: 'error', message: err.code === '54000' ? 'Terlalu cepat. Tunggu sebentar.' : err.message };
  } finally {
    r.sending = false;
    if (lastResult === r) renderSubmit();
  }
}

/** Main Lagi (a new round against the AI) or Main Semula (a rematch: both players must ask). */
function playAgain() {
  const r = lastResult;
  if (r?.kind === 'online') {
    if (room?.state?.code === r.code) return roomAct('rematch').then(renderSubmit);
    return go('talian', { replace: true });
  }
  go('main', { replace: true });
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
  for (const b of document.querySelectorAll('.cg-levels [data-level]')) b.addEventListener('click', () => saveSetting('level', b.dataset.level));
  $('#set-sound').addEventListener('click', () => { saveSetting('sound', !settings().sound); unlockSound(); playSound('drop'); });
  $('#set-follow').addEventListener('click', () => saveSetting('follow', !settings().follow));
  $('#set-fast').addEventListener('click', () => {
    saveSetting('fast', !settings().fast);
    if (session?.mode === 'ai') scene?.setSpeed(speedFor('ai'));
  });

  $('#btn-play').addEventListener('click', () => go(settings().mode === 'online' ? 'talian' : 'main'));
  $('#btn-board').addEventListener('click', () => go('papan'));
  $('#btn-quit').addEventListener('click', quitGame);
  $('#btn-talian-back').addEventListener('click', () => go(''));
  for (const b of document.querySelectorAll('#osom-choices button')) b.addEventListener('click', () => chooseOsom(b.dataset.osom));
  // The osom can't be dismissed: it decides who starts. ‹ (or Back) leaves the round instead.
  $('#dlg-osom').addEventListener('cancel', (e) => {
    e.preventDefault();
    if (session?.mode === 'online') { $('#dlg-osom').close(); quitGame(); } else go('');
  });
  $('#confirm-no').addEventListener('click', () => $('#dlg-confirm').close());

  $('#res-home').addEventListener('click', () => go(''));
  $('#res-again').addEventListener('click', playAgain);
  $('#res-board').addEventListener('click', () => go('papan'));
  $('#btn-board-back').addEventListener('click', () => go(''));


  // Arrow keys turn the camera round the board (← →) or tilt it (↑ ↓); 0 puts it back.
  document.addEventListener('keydown', (e) => {
    if (document.body.dataset.screen !== 'game' || !scene || document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const turn = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key];
    if (turn) { e.preventDefault(); scene.turnView(...turn); }
    else if (e.key === '0' || e.key === 'Home') { e.preventDefault(); scene.resetView(); }
  });
  window.addEventListener('hashchange', route);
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
    // A reload on the game screen online: back to home, where the game is listed to go back to.
    if (location.hash === '#/main' && settings().mode === 'online') history.replaceState(history.state, '', '#/');
    route();
  }
  requestAnimationFrame(() => notifyAppReady());
  // Fetch the 3D code (Three.js is large) while the home screen shows, so Main starts at once.
  setTimeout(() => import('./scene.js').catch(() => {}), 800);
}

init();
