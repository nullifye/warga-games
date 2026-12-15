// Dam Haji: screens, the game against the AI or a friend on the same phone, results and the board.
import {
  PLAYER, AI, LEVELS, SIZES, SIZE_FACTOR, DRAW_QUIET, newGame, legalMoves, play, chooseMove, roundPoints,
  countPieces, restore,
} from './rules.js';
import { createPapan } from './papan.js';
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

const GAME_ID = 'dam-haji';
const board = createBoard({ game: GAME_ID }); // Papan Markah (shared/board.js)
const SCREENS = ['home', 'game', 'result', 'board'];
const K = {
  stats: 'damhaji.stats',
  settings: 'damhaji.settings',
  seenHelp: 'damhaji.seenHelp',
  saved: 'damhaji.saved', // the game under way, kept at every move
  first: 'damhaji.first', // the side that starts the next new game
  view: 'damhaji.view', // the 3D view: 3D or Atas, and how far it was turned
};
const $ = (sel) => document.querySelector(sel);
const number = (n) => Number(n).toLocaleString('ms-MY');
const unique = (list) => [...new Set(list)];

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

function settings() {
  const s = { mode: 'ai', level: 'sederhana', size: 12, sound: true, ...storeGet(K.settings, {}) };
  if (!LEVELS[s.level]) s.level = 'sederhana';
  if (!SIZES.includes(s.size)) s.size = 12;
  if (s.mode !== 'duo') s.mode = 'ai';
  return s;
}
const stats = () => ({ played: 0, won: 0, best: 0, ...storeGet(K.stats, {}) });

/** The names of the two sides: you and the AI, or White and Black for two players. */
const names = (mode) => (mode === 'duo' ? { [PLAYER]: 'Putih', [AI]: 'Hitam' } : { [PLAYER]: 'Anda', [AI]: 'AI' });
const maxPoints = (level, size) => Math.round(LEVELS[level].max * SIZE_FACTOR[size]);

/**
 * session: { st, mode, level, first, elapsed, since, busy, moves, sel, prefix, last, cursor }
 * — null when no game is open. `sel` is the piece chosen, `prefix` the squares it has hopped to
 * so far in a capture; `elapsed` the play time before `since`.
 */
let session = null;
let lastResult = null;
let papan = null; // the board: js/scene.js in 3D, or js/papan.js where WebGL can't run
let aiTimer = 0;

// ---------- routing (as in the other games: no game entry is left under home) ----------

function show(name) {
  for (const s of SCREENS) $(`#screen-${s}`).hidden = s !== name;
  document.body.dataset.screen = name;
  if (name === 'game') papan?.start();
  else papan?.stop();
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
    const saved = loadSaved();
    const mode = saved ? saved.mode : settings().mode;
    // Only games against the AI are recorded, so only they need a profile.
    if (mode === 'duo') return startGame(saved);
    return withProfile(() => startGame(saved), { onCancel: () => go('') });
  }
  endSession(); // leaving a game (‹ or the phone's Back) keeps it for Sambung
  if (name === 'tamat' && lastResult) return renderResult();
  if (name === 'papan') return openBoard();
  renderHome();
}

// ---------- home ----------

function renderSettings() {
  const s = settings();
  setMuted(!s.sound);
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === s.mode));
  for (const b of document.querySelectorAll('[data-level]')) b.setAttribute('aria-pressed', String(b.dataset.level === s.level));
  for (const b of document.querySelectorAll('[data-size]')) b.setAttribute('aria-pressed', String(Number(b.dataset.size) === s.size));
  $('#level-row').hidden = s.mode === 'duo';
  $('#mode-hint').textContent = s.mode === 'duo' ? 'Dua pemain bergilir di telefon ini (tidak direkodkan)' : 'Lawan komputer';
  $('#level-hint').textContent = `Menang hingga ${number(maxPoints(s.level, s.size))} mata`;
  $('#size-hint').textContent = `${s.size / 2 - 1} baris, ${(s.size / 2 - 1) * (s.size / 2)} buah setiap pihak`;
  $('#set-sound').setAttribute('aria-checked', String(s.sound));
  $('#set-sound-hint').textContent = s.sound ? 'Kesan bunyi buah' : 'Senyap';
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
  // A game left unfinished: Sambung, or start afresh.
  const g = loadSaved();
  $('#btn-play').textContent = g ? 'Sambung' : 'Main';
  $('#btn-new').hidden = !g;
  $('#resume-hint').hidden = !g;
  if (g) {
    const who = g.mode === 'duo' ? '2 Pemain' : `AI ${LEVELS[g.level].name}`;
    $('#resume-hint').textContent = `Permainan belum tamat: ${who} · ${g.st.n}×${g.st.n}`;
  }
}

// ---------- saving ----------

function loadSaved() {
  const g = storeGet(K.saved, null);
  const st = g && restore(g.state);
  if (!st || !LEVELS[g.level] || !['ai', 'duo'].includes(g.mode)) return null;
  return { st, mode: g.mode, level: g.level, first: g.first === AI ? AI : PLAYER, elapsed: Number(g.elapsed) || 0, last: Array.isArray(g.last) ? g.last : [] };
}

const elapsed = (s) => s.elapsed + (Date.now() - s.since);

function save() {
  const s = session;
  if (!s || s.st.over) return;
  storeSet(K.saved, { state: s.st, mode: s.mode, level: s.level, first: s.first, elapsed: elapsed(s), last: s.last });
}

const discardSaved = () => storeSet(K.saved, null);

// ---------- the game ----------

/** The 3D board, loaded on first use (Three.js is large; it's fetched while home shows). */
async function ensureBoard() {
  if (papan) return papan;
  const stage = $('#dh-stage');
  try {
    const { createScene } = await import('./scene.js');
    papan ??= createScene(stage, {
      onTap: tap,
      // The bar and status line float over the top of the scene, the tallies over its bottom.
      topInset: () => $('#game-status').getBoundingClientRect().bottom - stage.getBoundingClientRect().top + 6,
      bottomInset: () => stage.getBoundingClientRect().bottom - $('#dh-hud').getBoundingClientRect().top + 6,
      controls: $('#dh-hud-row'),
      view: storeGet(K.view, null),
      onViewChange: (view) => storeSet(K.view, view),
    });
  } catch (err) {
    console.error(err);
    if (papan) return papan;
    stage.classList.add('flat');
    const el = document.createElement('div');
    stage.append(el);
    papan = createPapan(el, { onTap: tap });
    toast('Papan 2D: peranti ini tidak dapat memaparkan 3D.');
  }
  return papan;
}

async function startGame(saved = null) {
  unlockSound();
  await ensureBoard();
  if (session) return;
  const set = settings();
  if (saved) {
    session = { ...saved, since: Date.now() };
  } else {
    const first = storeGet(K.first, PLAYER) === AI ? AI : PLAYER;
    session = { st: newGame(set.size, first), mode: set.mode, level: set.level, first, elapsed: 0, since: Date.now(), last: [] };
  }
  Object.assign(session, { busy: false, moves: [], sel: -1, prefix: [], cursor: -1 });
  if (session.mode === 'ai') writeShared(gameKey(GAME_ID), { ...readShared(gameKey(GAME_ID)), lastPlayedAt: Date.now() });
  if (session.mode === 'ai') aiWorker(); // fetched now, ready for the AI's first turn
  save();
  show('game');
  document.body.dataset.mode = session.mode;
  const nm = names(session.mode);
  $('#tally-top-name').textContent = nm[AI];
  $('#tally-bottom-name').textContent = nm[PLAYER];
  $('#game-mode').textContent = `${session.mode === 'duo' ? '2 Pemain' : LEVELS[session.level].name} · ${session.st.n}×${session.st.n}`;
  papan.render(session.st);
  renderTally();
  if (saved) toast('Permainan disambung.');
  else if (session.st.turn === AI) toast(session.mode === 'duo' ? 'Hitam mula dahulu.' : 'AI mula dahulu pusingan ini.');
  nextTurn();
}

function endSession() {
  clearTimeout(aiTimer);
  if (session) save();
  session = null;
}

function renderTally() {
  const s = session;
  if (!s) return;
  for (const [side, id] of [[AI, 'top'], [PLAYER, 'bottom']]) {
    const c = countPieces(s.st, side);
    $(`#tally-${id}-count`).textContent = `${c.men} buah${c.hajis ? ` · ${c.hajis} haji` : ''}`;
    $(`#tally-${id}`).classList.toggle('active', !s.st.over && s.st.turn === side);
  }
  const quiet = s.st.quiet;
  $('#quiet-note').hidden = quiet < 20;
  $('#quiet-note').textContent = `Seri dalam ${Math.ceil((DRAW_QUIET - quiet) / 2)} langkah jika tiada yang dimakan`;
}

let statusHeight = 0;
function setStatus(text, who) {
  const el = $('#game-status');
  el.textContent = text;
  el.dataset.who = who === PLAYER ? 'light' : who === AI ? 'dark' : '';
  // A status line that wraps to two lines takes room from the board: fit it again.
  if (el.offsetHeight !== statusHeight) { statusHeight = el.offsetHeight; papan?.refit(); }
}

const humanTurn = (s) => s && !s.st.over && (s.mode === 'duo' || s.st.turn === PLAYER);

function nextTurn() {
  const s = session;
  if (!s) return;
  const st = s.st;
  renderTally();
  if (st.over) return finish();
  if (!humanTurn(s)) return aiTurn();
  s.moves = legalMoves(st);
  s.sel = -1;
  s.prefix = [];
  const froms = unique(s.moves.map((m) => m.from));
  if (froms.length === 1) s.sel = froms[0]; // only one piece can move: it's chosen already
  const forced = s.moves[0]?.caps.length > 0;
  const who = s.mode === 'duo' ? `Giliran ${names('duo')[st.turn]}` : 'Giliran anda';
  setStatus(forced ? `${who}: wajib makan!` : `${who}: pilih buah, kemudian petak.`, st.turn);
  if (s.mode === 'ai') playSound('turn');
  renderMarks();
}

/** The moves still open for the chosen piece, given the squares it has hopped to so far. */
function candidates(s) {
  return s.moves.filter((m) => m.from === s.sel && s.prefix.every((p, i) => m.path[i] === p));
}

function renderMarks() {
  const s = session;
  if (!s || !papan) return;
  if (!humanTurn(s) || s.busy) return papan.mark({ last: s.last });
  const at = s.prefix.length ? s.prefix[s.prefix.length - 1] : s.sel;
  const targets = s.sel >= 0 ? unique(candidates(s).map((m) => m.path[s.prefix.length])) : [];
  papan.mark({
    movable: s.prefix.length ? [] : unique(s.moves.map((m) => m.from)),
    selected: at,
    targets,
    trail: s.prefix.length ? [s.sel, ...s.prefix.slice(0, -1)] : [],
    last: s.prefix.length ? [] : s.last,
    cursor: s.cursor,
  });
}

function deny(msg) {
  playSound('deny');
  appsWargaHaptic('notification', 'warning');
  toast(msg);
}

/** A tap on a square of the board (or Enter on the keyboard's square). */
function tap(sq) {
  const s = session;
  if (!humanTurn(s) || s.busy) return;
  unlockSound();
  const st = s.st;
  if (s.sel >= 0 && candidates(s).some((m) => m.path[s.prefix.length] === sq)) return hopTo(sq);
  if (s.prefix.length) return deny('Teruskan makan dengan buah yang sama.');
  const froms = s.moves.map((m) => m.from);
  if (froms.includes(sq)) {
    if (s.sel !== sq) {
      s.sel = sq;
      playSound('select');
      appsWargaHaptic('selection');
    }
    return renderMarks();
  }
  if (Math.sign(st.board[sq]) === st.turn) {
    return deny(s.moves[0]?.caps.length ? 'Wajib makan! Pilih buah yang bercahaya.' : 'Buah ini tidak boleh bergerak.');
  }
  if (s.sel >= 0 && unique(froms).length > 1) { s.sel = -1; renderMarks(); }
}

/** The chosen piece goes to `sq`: one step of its move, or all of it. */
async function hopTo(sq) {
  const s = session;
  const i = s.prefix.length;
  const from = i ? s.prefix[i - 1] : s.sel;
  const m = candidates(s).find((x) => x.path[i] === sq);
  const cap = m.caps.length ? m.caps[i] : -1;
  s.busy = true;
  s.prefix.push(sq);
  appsWargaHaptic('selection');
  papan.mark({});
  await papan.hop(from, sq, cap);
  if (session !== s) return;
  playSound(cap >= 0 ? 'capture' : 'move');
  const open = candidates(s);
  const done = open.find((x) => x.path.length === s.prefix.length);
  if (done) return finishMove(done);
  // More to capture. If there is only one way on, it goes by itself.
  const nexts = unique(open.map((x) => x.path[s.prefix.length]));
  s.busy = false;
  if (nexts.length === 1) return hopTo(nexts[0]);
  setStatus('Makan lagi: pilih petak seterusnya.', s.st.turn);
  renderMarks();
}

function finishMove(m) {
  const s = session;
  const { promoted } = play(s.st, m);
  s.last = [m.from, ...m.path];
  s.sel = -1;
  s.prefix = [];
  save();
  renderTally();
  // Taken pieces fade out while the next turn starts: a tap at once counts (both boards update
  // which piece is where before the fade).
  papan.settle(m, promoted);
  if (promoted) {
    playSound('haji');
    toast(s.mode === 'ai' && s.st.turn === PLAYER ? 'AI dapat haji.' : s.mode === 'ai' ? 'Haji! Buah anda kini terbang.' : `${names('duo')[-s.st.turn]} dapat haji!`);
  }
  s.busy = false;
  nextTurn();
}

// ---------- the AI, off the main thread ----------

let worker = null;
let workerFailed = false;
let aiJob = 0;
const aiJobs = new Map(); // id → { st, level, resolve, timer }: moves asked of the worker

/** Works out a move on the main thread after a moment, so the status line shows first. */
const thinkOnMain = (job) => setTimeout(() => job.resolve(chooseMove(job.st, job.level)), 30);

/**
 * The AI's worker (js/ai-worker.js), started once; null where module workers can't run. Its
 * error handler is there from the start: a worker that can't load says so before it's asked.
 */
function aiWorker() {
  if (!worker && !workerFailed) {
    try {
      const w = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
      w.addEventListener('message', (e) => {
        const job = aiJobs.get(e.data?.id);
        if (!job) return;
        aiJobs.delete(e.data.id);
        clearTimeout(job.timer);
        job.resolve(e.data.move);
      });
      w.addEventListener('error', (e) => { e.preventDefault(); giveUpWorker(); });
      w.addEventListener('messageerror', giveUpWorker);
      worker = w;
    } catch {
      workerFailed = true;
    }
  }
  return worker;
}

/** No worker from now on: any move still asked of it is worked out on the main thread. */
function giveUpWorker() {
  workerFailed = true;
  worker?.terminate();
  worker = null;
  for (const [id, job] of aiJobs) {
    aiJobs.delete(id);
    clearTimeout(job.timer);
    thinkOnMain(job);
  }
}

/** The AI's move for `st`, worked out in the worker so the screen stays responsive. */
function think(st, level) {
  return new Promise((resolve) => {
    const job = { st, level, resolve, timer: 0 };
    const w = aiWorker();
    if (!w) return thinkOnMain(job);
    const id = ++aiJob;
    aiJobs.set(id, job);
    // Pakar takes about a second; a worker that hasn't answered in 5 is given up.
    job.timer = setTimeout(() => { if (aiJobs.has(id)) giveUpWorker(); }, 5000);
    w.postMessage({ id, state: { ...st, board: st.board.slice() }, level });
  });
}

function aiTurn() {
  const s = session;
  s.busy = true;
  setStatus('AI sedang berfikir…', AI);
  papan.mark({ last: s.last });
  // The AI thinks during its short pause, and moves once both are over.
  const pause = new Promise((resolve) => { aiTimer = setTimeout(resolve, s.level === 'mudah' ? 650 : 450); });
  Promise.all([think(s.st, s.level), pause]).then(async ([m]) => {
    if (session !== s || !m) return;
    setStatus(m.caps.length > 1 ? `AI makan ${m.caps.length} buah!` : m.caps.length ? 'AI makan.' : 'AI bergerak.', AI);
    let from = m.from;
    for (let i = 0; i < m.path.length; i++) {
      await papan.hop(from, m.path[i], m.caps.length ? m.caps[i] : -1);
      if (session !== s) return;
      playSound(m.caps.length ? 'capture' : 'move');
      from = m.path[i];
    }
    finishMove(m);
  });
}

// ---------- result ----------

function finish() {
  const s = session;
  const st = s.st;
  const win = st.winner;
  const points = s.mode === 'ai' ? roundPoints(st, s.level) : 0;
  const seconds = Math.min(86400, Math.max(1, Math.round(elapsed(s) / 1000)));
  const loser = countPieces(st, -win);
  lastResult = {
    mode: s.mode, level: s.level, n: st.n, win, points, seconds,
    left: { [PLAYER]: countPieces(st, PLAYER).total, [AI]: countPieces(st, AI).total },
    blocked: win !== 0 && loser.total > 0,
    submit: { status: s.mode === 'ai' ? 'pending' : 'duo' },
  };
  discardSaved();
  storeSet(K.first, -s.first); // the other side starts the next game
  if (s.mode === 'ai') {
    const t = stats();
    t.played++;
    if (win === PLAYER) t.won++;
    t.best = Math.max(t.best, points);
    storeSet(K.stats, t);
  }
  const good = s.mode === 'duo' ? win !== 0 : win === PLAYER;
  playSound(win === 0 ? 'draw' : good ? 'win' : 'lose');
  appsWargaHaptic('notification', good ? 'success' : 'warning');
  const nm = names(s.mode);
  setStatus(win === 0 ? 'Seri!' : s.mode === 'ai' ? (win === PLAYER ? 'Anda menang!' : 'AI menang.') : `${nm[win]} menang!`, win || null);
  papan.mark({ last: s.last });
  if (s.mode === 'ai') submitResult(lastResult);
  session = null;
  setTimeout(() => {
    if (document.body.dataset.screen === 'game' && !session) go('tamat', { replace: true });
  }, 1600);
}

function renderResult() {
  const r = lastResult;
  show('result');
  const nm = names(r.mode);
  $('#res-title').textContent = r.win === 0 ? 'Seri'
    : r.mode === 'duo' ? `${nm[r.win]} Menang!` : r.win === PLAYER ? 'Anda Menang!' : 'AI Menang';
  const why = r.win === 0 ? `${DRAW_QUIET / 2} langkah setiap pihak tanpa makan.`
    : r.blocked ? `${nm[-r.win]} tidak boleh bergerak.` : `Semua buah ${r.mode === 'ai' && r.win === AI ? 'anda' : nm[-r.win]} dimakan.`;
  $('#res-detail').textContent = `Buah tinggal: ${nm[PLAYER]} ${r.left[PLAYER]} – ${r.left[AI]} ${nm[AI]}. ${why}`;
  $('#res-level').textContent = `${r.mode === 'duo' ? '2 Pemain' : `Tahap ${LEVELS[r.level].name}`} · Papan ${r.n}×${r.n}`;
  $('#res-score').textContent = r.mode === 'ai' ? number(r.points) : '';
  $('#res-score').hidden = r.mode !== 'ai';
  $('#res-time').textContent = `Masa ${lb.formatDuration(r.seconds)}`;
  renderSubmit();
}

function renderSubmit() {
  if (!lastResult || document.body.dataset.screen !== 'result') return;
  const r = lastResult, box = $('#res-submit');
  box.replaceChildren();
  box.className = 'res-submit';
  const st = r.submit.status;
  box.textContent = st === 'duo' ? 'Permainan dua pemain tidak direkodkan.'
    : st === 'offline' ? 'Papan markah belum dikonfigurasi. Markah disimpan dalam peranti ini sahaja.'
      : st === 'sending' || st === 'pending' ? 'Menghantar markah…'
        : st === 'done' ? (r.points ? 'Markah direkodkan.' : 'Pusingan direkodkan. Menang untuk dapat markah!')
          : st === 'queued' ? r.submit.message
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
    // 'queued': kept on the phone, and sent again by itself (shared/leaderboard.js).
    r.submit = err.code === 'queued' ? { status: 'queued', message: err.message }
      : { status: 'error', message: err.code === '54000' ? 'Terlalu cepat. Tunggu sebentar.' : err.message };
  } finally {
    r.sending = false;
    if (lastResult === r) renderSubmit();
  }
}

// ---------- leaderboard ----------

function openBoard() { show('board'); board.open(); } // shared/board.js: always opens on Hari Ini

// ---------- keyboard ----------

/**
 * Arrow keys move a cursor over the dark squares; Enter or Space taps it; Esc lets go.
 * V turns the view between 3D and Atas; 0 puts a turned view back.
 */
function onKey(e) {
  const s = session;
  if (document.body.dataset.screen !== 'game' || document.querySelector('dialog[open]')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'v' || e.key === 'V') return papan?.toggleView();
  if (e.key === '0') return papan?.resetView();
  if (!humanTurn(s)) return;
  const n = s.st.n;
  const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
  if (step) {
    e.preventDefault();
    if (s.cursor < 0) s.cursor = s.sel >= 0 ? s.sel : s.moves[0]?.from ?? 0;
    else {
      let r = Math.floor(s.cursor / n) + step[0], c = (s.cursor % n) + step[1];
      // Stay on dark squares: a sideways or vertical step also moves one square the other way.
      if ((r + c) % 2 !== 1) { if (step[0]) c += c + 1 < n ? 1 : -1; else r += r + 1 < n ? 1 : -1; }
      r = Math.max(0, Math.min(n - 1, r));
      c = Math.max(0, Math.min(n - 1, c));
      if ((r + c) % 2 === 1) s.cursor = r * n + c;
    }
    renderMarks();
  } else if ((e.key === 'Enter' || e.key === ' ') && s.cursor >= 0) {
    e.preventDefault();
    tap(s.cursor);
  } else if (e.key === 'Escape' && !s.prefix.length && unique(s.moves.map((m) => m.from)).length > 1) {
    s.sel = -1;
    renderMarks();
  }
}

// ---------- wiring ----------

function init() {
  initFromArked();
  initTouchButtons();
  initAppsWarga();
  initProfile();
  const help = () => $('#dlg-help').showModal();
  $('#btn-help').addEventListener('click', help);
  $('#btn-game-help').addEventListener('click', help);
  $('#help-close').addEventListener('click', () => $('#dlg-help').close());
  $('#btn-hub').addEventListener('click', backToArked);
  $('#btn-close-app').addEventListener('click', closeMiniApp);
  $('#btn-version').addEventListener('click', () => { $('#btn-version').disabled = true; toast('Memuat semula…'); hardReload(); });

  for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => saveSetting('mode', b.dataset.mode));
  for (const b of document.querySelectorAll('[data-level]')) b.addEventListener('click', () => saveSetting('level', b.dataset.level));
  for (const b of document.querySelectorAll('[data-size]')) b.addEventListener('click', () => saveSetting('size', Number(b.dataset.size)));
  $('#set-sound').addEventListener('click', () => { saveSetting('sound', !settings().sound); unlockSound(); playSound('move'); });

  $('#btn-play').addEventListener('click', () => go('main'));
  $('#btn-new').addEventListener('click', () => { discardSaved(); renderHome(); go('main'); });
  $('#btn-board').addEventListener('click', () => go('papan'));
  $('#btn-quit').addEventListener('click', () => go(''));

  $('#res-home').addEventListener('click', () => go(''));
  $('#res-again').addEventListener('click', () => go('main', { replace: true }));
  $('#res-board').addEventListener('click', () => go('papan'));
  $('#btn-board-back').addEventListener('click', () => go(''));

  document.addEventListener('keydown', onKey);
  // The phone closing the page mid-game: the game is already saved at every move; keep its time.
  addEventListener('pagehide', save);
  window.addEventListener('hashchange', route);
  if (!storeGet(K.seenHelp, false)) {
    storeSet(K.seenHelp, true);
    help();
  }
  route();
  requestAnimationFrame(() => notifyAppReady());
  // On localhost only: where a square is on the screen, so the browser tests can tap it.
  if (['localhost', '127.0.0.1'].includes(location.hostname)) window.damHajiUji = { screenOf: (sq) => papan?.screenOf(sq), pieces: () => papan?.pieceCount?.(), ai: () => ({ worker: Boolean(worker), workerFailed }) };
  // Fetch the 3D code (Three.js is large) while the home screen shows, so Main starts at once.
  setTimeout(() => import('./scene.js').catch(() => {}), 800);
}

init();
