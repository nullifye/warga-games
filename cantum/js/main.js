// Cantum: screens, the game loop, dragging pieces, the student's controls, results and the board.
// A run goes through the levels in order; each level's points come from reaching the door, its
// time and its moves (puzzle.js levelPoints). Leaving a run with points records it.
import { P, DT, PLAYER, createState, step, canPlace, rebuildGrid, pieceAt, lockReason, turnPiece, levelPoints, levelX, syncGhosts, respawn } from './puzzle.js';
import { playLevel } from './generate.js';
import { createFx, say, burst, drawScene } from './scene.js';
import { setMuted, unlockSound as unlockAudio, play as playSound, setMusic, startMusic, stopMusic } from './sound.js';
import { initAppsWarga, appsWargaHaptic, appsWargaShare, closeMiniApp, notifyAppReady } from '../../shared/appswarga.js';
import { initTouchButtons } from '../../shared/touch-buttons.js';
import { initFromArked, backToArked, shareUrl } from '../../shared/arked-link.js';
import { initProfile, loadProfile, withProfile } from '../../shared/profile.js';
import { gameKey, writeShared } from '../../shared/shared-store.js';
import * as lb from '../../shared/leaderboard.js';
import { createBoard } from '../../shared/board.js';
import { hardReload } from '../../shared/reload.js';
import { todayKL } from '../../shared/rng.js';
import { icon } from '../../shared/icons.js';

const GAME_ID = 'cantum';
const TITLE = 'Cantum';
const COUNT = 9; // levels in a run, each made up afresh (generate.js)
const board = createBoard({ game: GAME_ID }); // Papan Markah (shared/board.js)
const SCREENS = ['home', 'game', 'result', 'board'];
const $ = (sel) => document.querySelector(sel);
// For testing on this computer only: ?tahap=5 starts at level 5, and such runs aren't recorded.
const TEST_LEVEL = ['localhost', '127.0.0.1'].includes(location.hostname)
  ? Math.min(COUNT, Math.max(0, Math.floor(Number(new URLSearchParams(location.search).get('tahap')) || 0)))
  : 0;
const K = { best: 'cantum.best' };

function storeGet(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function storeSet(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* unavailable */ } }

let soundOn = true; // for this visit only: nothing is saved
let musicOn = true; // the calm music, likewise
let game = null;
// { index, s, phase: 'ready'|'running'|'paused'|'between'|'over', score, moves, levelTime,
//   totalTime, cleared: [], fx, acc, lastTs, prevJump, drag, L }
let lastResult = null;
let rafId = 0;
let toastTimer = 0;
let view = { w: 300, h: 300, dpr: 1, top: 0, bottom: 0 };
// jumpQueued: a jump press not yet seen by a step. A quick tap on a phone can land and lift
// between two frames; it still jumps.
const input = { left: false, right: false, down: false, jump: false, jumpQueued: false };

// ---------- helpers ----------

function h(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

const fmt = (n) => n.toLocaleString('ms-MY');
const formatTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- routing ----------

function show(name) {
  for (const s of SCREENS) $(`#screen-${s}`).hidden = s !== name;
  document.body.dataset.screen = name;
}

// History follows the screens, as in the other games: a screen above home is pushed (marked
// `up`), so the phone's Back returns home, and going home steps back over it.
function go(path, replace = false) {
  const target = `#/${path}`;
  if (!path) {
    if (history.state?.up) return history.back();
    if (location.hash !== target) history.replaceState({ ...(history.state ?? {}), up: false }, '', target);
    return route();
  }
  if (location.hash === target) return route();
  if (replace) history.replaceState({ ...(history.state ?? {}), up: true }, '', target);
  else history.pushState({ up: true }, '', target);
  route();
}

/** A run with points on the board: leaving must not throw it away. */
const atStake = () => Boolean(game && game.phase !== 'over' && game.score > 0);

/** ‹ or Back with points: the first press pauses; a second, while paused, ends and records. */
function requestLeave() {
  if (game.phase === 'paused') return finish(false);
  // Between levels (a win's 1.3 s): wait for the next level's card; a pause card now would let
  // Langkau or Ulang race the move on to the next level.
  if (game.phase === 'between') return;
  if (game.phase === 'ready') return showPause();
  pause();
}

function route() {
  const path = location.hash.replace(/^#\/?/, '');
  if (path !== 'main' && atStake()) {
    history.pushState({ up: true }, '', '#/main');
    return requestLeave();
  }
  if (path !== 'main') stopGame();
  switch (path) {
    case 'main':
      if (game) return show('game');
      return withProfile(startGame, { onCancel: () => go('') });
    case 'tamat':
      return lastResult ? renderResult() : go('', true);
    case 'papan':
      return openBoard();
    default:
      return renderHome();
  }
}

// ---------- home ----------

function renderSound() {
  $('#set-sound').setAttribute('aria-checked', String(soundOn));
  $('#set-sound-hint').textContent = soundOn ? 'Kesan bunyi' : 'Senyap';
  setMuted(!soundOn);
  $('#set-music').setAttribute('aria-checked', String(musicOn));
  $('#set-music-hint').textContent = musicOn ? 'Muzik tenang' : 'Senyap';
  setMusic(musicOn);
}

/** Wakes the audio (browsers need a tap first), and with it the music. */
function unlockSound() {
  unlockAudio();
  startMusic();
}

function renderHome() {
  show('home');
  renderSound();
  $('#fact-levels').textContent = String(COUNT);
  const best = storeGet(K.best, null);
  $('#home-best').hidden = !best;
  if (best) $('#home-best').textContent = `Terbaik anda: ${fmt(best.score)} mata · ${best.cleared}/${COUNT} tahap`;
}

/** Tells Arked Warga this game was played (arked.game.cantum). */
function recordProgress() {
  writeShared(gameKey(GAME_ID), { lastPlayedAt: Date.now() });
}

// ---------- the run ----------

function startGame() {
  stopGame();
  game = {
    index: Math.max(0, TEST_LEVEL - 1),
    s: null, phase: 'ready', score: 0, moves: 0, levelTime: 0, totalTime: 0,
    cleared: [], skipped: 0, fx: createFx(), acc: 0, lastTs: 0, prevJump: false, drag: null, L: null,
  };
  show('game');
  recordProgress();
  fitCanvas();
  openLevel();
}

/** This level as it is being played: shuffled afresh each time it opens or restarts. */
function level() {
  return game.lv;
}

/** A brand-new level for this stage of the run (board, route, hazards, all of it), scrambled, never already open. */
const shuffled = () => playLevel(game.index);

function openLevel() {
  game.lv = shuffled();
  const lv = level();
  game.s = createState(lv);
  game.fx = createFx();
  game.levelTime = 0;
  game.phase = 'ready';
  renderHud();
  draw(performance.now(), 0);
  const card = h('div');
  card.append(
    h('p', 'ct-level', `Tahap ${game.index + 1}/${COUNT}`),
    h('h2', null, lv.name),
  );
  // Later levels are worth more (puzzle.js levelX).
  if (game.index > 0) card.append(h('p', 'ct-worth', `Mata ×${levelX(game.index)}`));
  const btn = h('button', 'btn btn-gold', game.index === 0 || TEST_LEVEL ? 'Mula' : 'Teruskan');
  btn.type = 'button';
  btn.addEventListener('click', start);
  card.append(btn);
  overlay(card);
  btn.focus();
}

function start() {
  if (!game || !['ready', 'paused'].includes(game.phase)) return;
  unlockSound();
  playSound('go');
  game.phase = 'running';
  game.lastTs = 0;
  game.acc = 0;
  overlay(null);
  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(loop);
}

/** Pause, when the player looks away or presses Back (between levels, the next one opens on its own card). */
function pause() {
  if (game?.phase === 'running') showPause();
}

function showPause() {
  dropDrag(false);
  game.phase = 'paused';
  releaseAll();
  playSound('rest');
  const card = h('div');
  card.append(h('h2', 'ct-pause-title', 'Rehat'));
  const row = h('div', 'ct-card-actions');
  const btn = h('button', 'btn btn-gold', 'Sambung');
  btn.type = 'button';
  btn.addEventListener('click', start);
  const again = h('button', 'btn btn-ghost', 'Ulang tahap');
  again.type = 'button';
  again.addEventListener('click', () => {
    restartLevel();
    start();
  });
  // Stuck for good? Move on, without this level's points.
  const skip = h('button', 'btn btn-ghost', game.index < COUNT - 1 ? 'Langkau tahap (0 mata)' : 'Langkau (tamat)');
  skip.type = 'button';
  skip.addEventListener('click', skipLevel);
  const end = h('button', 'btn btn-ghost', game.score > 0 ? 'Tamatkan & rekod markah' : 'Tamatkan');
  end.type = 'button';
  end.addEventListener('click', () => finish(false));
  row.append(btn, again, skip, end);
  card.append(row);
  overlay(card);
}

function stopGame() {
  cancelAnimationFrame(rafId);
  releaseAll();
  game = null;
}

function overlay(card) {
  $('#overlay').hidden = !card;
  $('#overlay-card').replaceChildren(...(card ? [card] : []));
}

/** Fixed-step loop: the rules always move in steps of DT, whatever the frame rate. */
function loop(ts) {
  if (!game) return;
  const dt = game.lastTs ? Math.min(ts - game.lastTs, 100) / 1000 : 0;
  game.lastTs = ts;
  if (game.phase === 'running') {
    game.acc += dt;
    while (game.acc >= DT && game.phase === 'running') {
      game.acc -= DT;
      game.levelTime += DT;
      game.totalTime += DT;
      const jumpPressed = (input.jump && !game.prevJump) || input.jumpQueued;
      input.jumpQueued = false;
      game.prevJump = input.jump;
      for (const e of step(game.s, { ...input, jumpPressed })) onEvent(e);
    }
  }
  renderHud();
  draw(ts, dt);
  if (game && ['running', 'between'].includes(game.phase)) rafId = requestAnimationFrame(loop);
}

function onEvent(e) {
  const { s, fx } = game;
  const cx = s.player.x + PLAYER.w / 2;
  const cy = s.player.y;
  switch (e.type) {
    case 'jump':
      playSound('jump');
      break;
    case 'land':
      playSound('land');
      break;
    case 'drop':
      playSound('jump');
      break;
    case 'key':
      playSound('key');
      appsWargaHaptic('notification', 'success');
      burst(fx, cx, cy + 0.5, '#ffd54a', 14);
      say(fx, cx, cy - 0.4, 'Dapat kad matrik!', '#9dffb0');
      break;
    case 'locked':
      playSound('locked');
      break;
    case 'spike':
      settleRespawn();
      playSound('spike');
      appsWargaHaptic('notification', 'error');
      fx.shake = 0.8;
      burst(fx, e.x, e.y, '#ff6b6b', 12);
      say(fx, e.x, e.y - 0.6, 'Aduh, duri!', '#fff');
      break;
    case 'lamp':
      settleRespawn();
      playSound('lamp');
      appsWargaHaptic('notification', 'error');
      fx.shake = 0.8;
      burst(fx, e.x, e.y, '#ffe27a', 14);
      say(fx, e.x, e.y - 0.6, 'Bonk! Lampu!', '#fff');
      break;
    case 'ghost':
      settleRespawn();
      playSound('ghost');
      appsWargaHaptic('notification', 'error');
      fx.shake = 0.9;
      burst(fx, e.x, e.y, '#dfe8ff', 18);
      say(fx, e.x, e.y - 0.8, 'Boo! Kena hantu!', '#fff');
      break;
    case 'gate':
      playSound('gate');
      appsWargaHaptic('impact', 'medium');
      fx.shake = 0.3;
      break;
    case 'win': {
      game.phase = 'between';
      dropDrag(false);
      releaseAll();
      const lv = level();
      const points = levelPoints(game.levelTime, s.moves, game.index);
      game.score += points;
      game.moves += s.moves;
      game.cleared.push({ name: lv.name, moves: s.moves, seconds: game.levelTime, points });
      const last = game.index === COUNT - 1;
      playSound(last ? 'done' : 'win');
      appsWargaHaptic('notification', 'success');
      burst(fx, cx, cy + 0.5, '#9dffb0', 22);
      say(fx, cx, cy - 0.4, `Sampai! +${points}`, '#ffd54a');
      later(() => {
        if (game.phase !== 'between') return;
        if (last) return finish(true);
        game.index += 1;
        openLevel();
      }, 1300);
      break;
    }
  }
}

/** Ulang: a whole new level (made up and scrambled afresh), the student at S. Time and moves carry on. */
function restartLevel() {
  if (!game) return;
  dropDrag(false);
  const moves = game.s.moves;
  game.lv = shuffled();
  renderHud();
  game.s = createState(level());
  game.s.moves = moves;
  game.fx = createFx();
}

function skipLevel() {
  if (!game) return;
  game.skipped += 1;
  if (game.index === COUNT - 1) return finish(false);
  game.index += 1;
  openLevel();
}

/**
 * Sent back to the start while a piece is up in a drag: that piece goes back down first (it may
 * be S's, or hold a ghost), then the start again, with every piece on the mat.
 */
function settleRespawn() {
  if (!game?.drag?.lifted) return;
  dropDrag(false);
  respawn(game.s);
}

/** Runs `fn` after `ms`, unless the game was left meanwhile. */
function later(fn, ms) {
  const g = game;
  setTimeout(() => game === g && game && fn(), ms);
}

function finish(allDone) {
  const g = game;
  g.phase = 'over';
  dropDrag(false);
  releaseAll();
  const status = TEST_LEVEL ? 'test' : g.score > 0 ? 'pending' : 'skipped';
  lastResult = {
    allDone: allDone && g.skipped === 0,
    score: g.score,
    cleared: g.cleared,
    moves: g.moves,
    reached: g.index + 1,
    total: COUNT,
    // Up, not to the nearest: a fast level rounded down would look faster than it can be played
    // (the board's per-second limit).
    seconds: Math.max(1, Math.ceil(g.totalTime)),
    submit: { status },
  };
  const best = storeGet(K.best, null);
  if (!TEST_LEVEL && g.score > 0 && (!best || g.score > best.score)) {
    storeSet(K.best, { score: g.score, cleared: g.cleared.length });
    lastResult.newBest = Boolean(best);
  }
  if (status === 'pending') submitResult(lastResult);
  go('tamat', true);
}

// ---------- dragging pieces ----------

/** Keeps a pointer's moves coming to `el` even off it (not every pointer can be captured). */
function capture(el, id) {
  try {
    el.setPointerCapture(id);
  } catch {
    // An already-lifted or synthetic pointer: moves still arrive while it's over the element.
  }
}

/** Canvas px from a pointer event. */
function at(e) {
  const box = $('#mat').getBoundingClientRect();
  return { x: e.clientX - box.left, y: e.clientY - box.top };
}

function onPointerDown(e) {
  if (!game || game.drag || !['running', 'ready'].includes(game.phase) || !game.L) return;
  const { x, y } = at(e);
  const { ts, ox, oy } = game.L;
  const c = Math.floor((x - ox) / (P * ts));
  const r = Math.floor((y - oy) / (P * ts));
  const s = game.s;
  const piece = pieceAt(s, c, r);
  if (!piece) return;
  e.preventDefault();
  if (game.phase === 'ready') start();
  unlockSound();
  // A pinned piece, or the one the student is in, just doesn't come up: no message, no clue.
  if (lockReason(s, piece)) return;
  capture($('#mat'), e.pointerId);
  const px = ox + piece.c * P * ts;
  const py = oy + piece.r * P * ts;
  // Not lifted yet: a tap turns the piece, a drag (past a few px) moves it.
  game.drag = { piece, id: e.pointerId, x0: x, y0: y, lifted: false, from: [piece.c, piece.r], dx: x - px, dy: y - py, px, py, slot: [piece.c, piece.r], ok: true };
}

/** The piece comes up off the mat, to be dragged. */
function lift(d) {
  d.lifted = true;
  $('#mat').classList.add('dragging');
  d.piece.c = null;
  d.piece.r = null;
  rebuildGrid(game.s);
  game.s.ghostMap = null;
  syncGhosts(game.s); // a ghost in it goes up with it
  playSound('lift');
  appsWargaHaptic('selection');
}

function onPointerMove(e) {
  const d = game?.drag;
  if (!d || e.pointerId !== d.id) return;
  const { x, y } = at(e);
  const { ts, ox, oy } = game.L;
  if (!d.lifted) {
    if (Math.hypot(x - d.x0, y - d.y0) < 9) return;
    // Still free to come up? (The student may have walked into it meanwhile.)
    if (lockReason(game.s, d.piece)) {
      game.drag = null;
      return;
    }
    lift(d);
  }
  d.px = x - d.dx;
  d.py = y - d.dy;
  const c = Math.round((d.px - ox) / (P * ts));
  const r = Math.round((d.py - oy) / (P * ts));
  const s = game.s;
  if (c < 0 || r < 0 || c >= s.cols || r >= s.rows) {
    d.slot = null;
    d.ok = false;
    return;
  }
  d.slot = [c, r];
  d.ok = canPlace(s, d.piece, c, r);
}

function onPointerUp(e) {
  const d = game?.drag;
  if (!d || e.pointerId !== d.id) return;
  if (!d.lifted) {
    // A tap: a quarter turn, if it can turn and still fits there. Otherwise nothing at all.
    game.drag = null;
    if (turnPiece(game.s, d.piece)) {
      game.fx.turns.set(d.piece, performance.now() / 1000);
      playSound('turn');
      appsWargaHaptic('impact', 'light');
    }
    return;
  }
  dropDrag(true);
}

/**
 * Puts the dragged piece down: in the slot under it if `place` and it fits there (one move),
 * otherwise back where it came from.
 */
function dropDrag(place) {
  const d = game?.drag;
  if (!d) return;
  const s = game.s;
  game.drag = null;
  if (!d.lifted) return;
  $('#mat').classList.remove('dragging');
  const moved = d.slot && (d.slot[0] !== d.from[0] || d.slot[1] !== d.from[1]);
  if (place && d.ok && moved) {
    [d.piece.c, d.piece.r] = d.slot;
    s.moves += 1;
    playSound('snap');
    appsWargaHaptic('impact', 'light');
  } else {
    // No words: the piece just goes back where it was.
    [d.piece.c, d.piece.r] = d.from;
  }
  rebuildGrid(s);
  s.ghostMap = null;
  syncGhosts(s); // and comes down with it
}

// ---------- drawing ----------

function fitCanvas() {
  const stage = $('#stage');
  const w = stage.clientWidth;
  const hgt = stage.clientHeight;
  if (!w || !hgt) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const canvas = $('#mat');
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(hgt * dpr);
  const box = stage.getBoundingClientRect();
  const top = $('.ct-status').getBoundingClientRect().bottom - box.top + 10;
  const bottom = box.bottom - $('.ct-pads').getBoundingClientRect().top + 8;
  view = { w, h: hgt, dpr, top, bottom };
}

function draw(t, dt) {
  if (!game?.s) return;
  game.L = drawScene($('#mat').getContext('2d'), view, game.s, game.fx, t / 1000, dt, game.drag);
}

/** Sets an element's text only when it changes (renderHud runs every frame). */
function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function renderHud() {
  if (!game) return;
  setText($('#game-title'), `Tahap ${game.index + 1}/${COUNT}`);
  setText($('#game-sub'), `${fmt(game.score)} mata`);
  const moves = game.s?.moves ?? 0;
  const el = $('#moves');
  const text = `Langkah ${moves}`;
  if (el.dataset.text !== text) {
    el.dataset.text = text;
    el.replaceChildren('Langkah ', h('b', null, String(moves)));
  }
  setText($('#clock'), formatTime(game.levelTime));
}

// ---------- controls ----------

function releaseAll() {
  input.left = input.right = input.down = input.jump = input.jumpQueued = false;
  for (const b of document.querySelectorAll('.ct-pad.on')) b.classList.remove('on');
}

function initPads() {
  for (const b of document.querySelectorAll('.ct-pad')) {
    const key = b.dataset.key;
    const set = (on) => {
      if (key === 'jump' && on && !input.jump) input.jumpQueued = true;
      input[key] = on;
      b.classList.toggle('on', on);
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      unlockSound();
      if (game?.phase === 'ready') start();
      capture(b, e.pointerId);
      set(true);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => set(false));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}

const KEYS = {
  ArrowLeft: 'left', a: 'left', A: 'left',
  ArrowRight: 'right', d: 'right', D: 'right',
  ArrowUp: 'jump', w: 'jump', W: 'jump', ' ': 'jump',
  ArrowDown: 'down', s: 'down', S: 'down',
};

function onKey(e, down) {
  if (document.body.dataset.screen !== 'game' || !game || document.querySelector('dialog[open]')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = KEYS[e.key];
  if (k && !(e.key === ' ' && e.target.closest?.('button'))) {
    e.preventDefault();
    if (down && game.phase === 'ready') start();
    if (k === 'jump' && down && !input.jump) input.jumpQueued = true;
    input[k] = down;
    document.querySelector(`.ct-pad[data-key="${k}"]`)?.classList.toggle('on', down);
  } else if (down && (e.key === 'p' || e.key === 'P' || e.key === 'Escape')) {
    e.preventDefault();
    if (game.phase === 'running') pause();
    else if (game.phase === 'paused') start();
  } else if (down && (e.key === 'r' || e.key === 'R') && game.phase === 'running') {
    e.preventDefault();
    restartLevel();
  }
}

// ---------- result ----------

function renderResult() {
  const r = lastResult;
  show('result');
  $('#res-badge').replaceChildren(icon(r.allDone ? 'trophy' : r.cleared.length ? 'flag' : 'house'));
  $('#res-title').textContent = r.allDone ? 'Sampai Dewan Kuliah!' : 'Rehat Dulu';
  $('#res-mode').textContent = r.allDone
    ? `Semua ${r.total} tahap · ${formatTime(r.seconds)}`
    : `${r.cleared.length} daripada ${r.total} tahap · ${formatTime(r.seconds)}. Main lagi bermula dari Tahap 1.`;
  $('#res-levels').textContent = `${r.cleared.length}/${r.total}`;
  $('#res-moves').textContent = r.cleared.length ? `${r.moves}` : '–';
  $('#res-score').textContent = fmt(r.score);
  $('#res-extra').textContent = r.newBest
    ? 'Rekod baharu anda!'
    : r.cleared.length ? `${r.moves} langkah dalam ${r.cleared.length} tahap` : '';
  renderSubmit();
}

function renderSubmit() {
  if (document.body.dataset.screen !== 'result' || !lastResult) return;
  const r = lastResult;
  const box = $('#res-submit');
  box.replaceChildren();
  box.className = 'res-submit';
  const msg = (text, cls) => {
    box.append(h('span', null, text));
    if (cls) box.classList.add(cls);
  };
  switch (r.submit.status) {
    case 'test':
      return msg('Ujian (?tahap): markah tidak direkodkan.');
    case 'skipped':
      return msg('Habiskan sekurang-kurangnya satu tahap untuk direkodkan.');
    case 'offline':
      return msg('Papan markah belum dikonfigurasi.');
    case 'pending':
    case 'sending':
      return msg('Menghantar markah…', 'busy');
    case 'done':
      return msg('Markah direkodkan.', 'ok');
    case 'error': {
      msg(`Gagal menghantar: ${r.submit.msg}`, 'err');
      const retry = h('button', 'btn btn-link', 'Cuba semula');
      retry.type = 'button';
      retry.addEventListener('click', () => submitResult(r));
      box.append(retry);
    }
  }
}

async function submitResult(r) {
  const profile = loadProfile();
  if (!lb.boardsConfigured() || !profile) {
    r.submit = { status: 'offline' };
    return renderSubmit();
  }
  r.submit = { status: 'sending' };
  renderSubmit();
  try {
    await lb.recordRound({ game: GAME_ID, profile, points: r.score, seconds: r.seconds, daily: false, date: todayKL() });
    r.submit = { status: 'done' };
  } catch (err) {
    r.submit = { status: 'error', msg: err.message };
  }
  renderSubmit();
}

async function shareResult() {
  const r = lastResult;
  const text = `${TITLE} · ${r.cleared.length}/${r.total} tahap\n🧩 ${r.moves} langkah · ${fmt(r.score)} mata`;
  const url = shareUrl();
  const viaApp = await appsWargaShare({ text, url, title: TITLE });
  if (viaApp) return;
  try {
    if (navigator.share) return await navigator.share({ text, url, title: TITLE });
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    toast('Disalin ke papan klip');
  } catch {
    toast('Tidak dapat berkongsi');
  }
}

// ---------- leaderboard ----------

function openBoard() {
  show('board');
  board.open(); // shared/board.js: always opens on Hari Ini
}

// ---------- wiring ----------

function init() {
  initFromArked();
  initTouchButtons();
  initAppsWarga();
  initProfile();

  $('#btn-help').addEventListener('click', () => $('#dlg-help').showModal());
  $('#help-close').addEventListener('click', () => $('#dlg-help').close());
  $('#btn-close-app').addEventListener('click', closeMiniApp);
  $('#btn-hub').addEventListener('click', backToArked);
  $('#btn-version').addEventListener('click', () => {
    $('#btn-version').disabled = true;
    toast('Memuat semula…');
    hardReload();
  });
  $('#set-music').addEventListener('click', () => {
    musicOn = !musicOn;
    appsWargaHaptic('selection');
    unlockSound();
    renderSound();
  });
  $('#set-sound').addEventListener('click', () => {
    soundOn = !soundOn;
    renderSound();
    appsWargaHaptic('selection');
    unlockSound();
    playSound('snap');
  });
  $('#btn-play').addEventListener('click', () => go('main'));
  $('#btn-board').addEventListener('click', () => go('papan'));

  $('#btn-quit').addEventListener('click', () => (atStake() ? requestLeave() : go('')));
  $('#btn-pause').addEventListener('click', () => (game?.phase === 'running' ? pause() : start()));
  $('#btn-reset').addEventListener('click', () => {
    if (!game || !['running', 'ready'].includes(game.phase)) return;
    restartLevel();
    if (game.phase === 'ready') start();
    appsWargaHaptic('selection');
  });
  initPads();
  document.addEventListener('keydown', (e) => onKey(e, true));
  document.addEventListener('keyup', (e) => onKey(e, false));

  const mat = $('#mat');
  mat.addEventListener('pointerdown', onPointerDown);
  mat.addEventListener('pointermove', onPointerMove);
  mat.addEventListener('pointerup', onPointerUp);
  mat.addEventListener('pointercancel', () => dropDrag(false));
  // Capture lost mid-drag (the page hidden, a system gesture): the piece goes back, as on cancel.
  mat.addEventListener('lostpointercapture', (e) => { if (game?.drag?.id === e.pointerId) dropDrag(false); });
  mat.addEventListener('contextmenu', (e) => e.preventDefault());

  $('#res-again').addEventListener('click', () => go('main', true));
  $('#res-share').addEventListener('click', shareResult);
  $('#res-board').addEventListener('click', () => go('papan'));
  $('#res-home').addEventListener('click', () => go(''));
  $('#btn-board-back').addEventListener('click', () => go(''));

  // Pause when the player looks away: the page is hidden, or AppsWarga goes to the background.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      stopMusic();
    } else startMusic();
  });
  // The first tap anywhere wakes the audio, so the music can start on the home screen too.
  document.addEventListener('pointerdown', unlockSound, { once: true });
  window.addEventListener('appswargaDeactivated', pause);
  window.addEventListener('blur', pause);
  new ResizeObserver(() => {
    if (document.body.dataset.screen === 'game' && game) {
      fitCanvas();
      draw(performance.now(), 0);
    }
  }).observe($('#stage'));

  for (const el of document.querySelectorAll('i[data-icon]')) el.replaceWith(icon(el.dataset.icon));
  window.addEventListener('hashchange', route);
  route();
  requestAnimationFrame(() => notifyAppReady());
}

init();
