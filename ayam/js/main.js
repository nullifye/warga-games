// Ayam Seberang: screens, the game loop, input, results and the board.
import { newGame, hop, step, eagleWarning, scored, LEVELS, FINISH_ROW, SPRINT_AFTER, SPRINT_GAP } from './rules.js';
import { makeQuests, applyRound, questText } from './quests.js';
import { themeAt, setStageTheme, ZONE } from './themes.js';
import { STAGES, STAGE_COUNT, stageOf, stageHint } from './stages.js';
import { setMuted, unlockSound, play as playSound } from './sound.js';
import { initAppsWarga, appsWargaHaptic, closeMiniApp, notifyAppReady } from '../../shared/appswarga.js';
import { initTouchButtons } from '../../shared/touch-buttons.js';
import { initFromArked, backToArked } from '../../shared/arked-link.js';
import { initProfile, loadProfile, withProfile } from '../../shared/profile.js';
import { gameKey, readShared, writeShared } from '../../shared/shared-store.js';
import { randomSeed, todayKL } from '../../shared/rng.js';
import * as lb from '../../shared/leaderboard.js';
import { createBoard } from '../../shared/board.js';
import { hardReload } from '../../shared/reload.js';

const GAME_ID = 'ayam';
const board = createBoard({ game: GAME_ID }); // Papan Markah (shared/board.js)
const SCREENS = ['home', 'game', 'result', 'board'];
const K = { stats: 'ayam.stats', settings: 'ayam.settings', seenHelp: 'ayam.seenHelp', quests: 'ayam.quests', wallet: 'ayam.wallet', stages: 'ayam.stages' };
const QUEUE_MS = 250; // a press made during a hop still counts if the hop ends within this
const CHARGE_MS = 300; // held this long, a press is a charged hop
const $ = (sel) => document.querySelector(sel);
const number = (n) => Number(n).toLocaleString('ms-MY');
const STEP = 1 / 60; // the rules advance in steps this long, however fast the screen refreshes
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const CAUSES = {
  kereta: ['Dilanggar kereta!', 'Tengok kiri, tengok kanan, kemudian lompat.'],
  bas: ['Dilanggar bas!', 'Bas besar, tetapi lajunya tidak menunggu.'],
  keretapi: ['Dilanggar keretapi!', 'Lampu merah berkelip bermaksud keretapi hampir tiba.'],
  sungai: ['Jatuh ke sungai!', 'Lompat tepat di atas kayu balak.'],
  tepi: ['Terbawa hanyut!', 'Kayu balak membawa anda ke tepi: lompat sebelum sampai.'],
  helang: ['Disambar helang!', 'Jangan berhenti lebih sebelas saat.'],
  tamat: ['Sampai ke seberang!', `Anda melepasi ${number(FINISH_ROW)} baris. Hebat!`], // a stage has its own words: see renderResult
};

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

const settings = () => {
  const s = { sound: true, pad: true, level: 'biasa', mode: 'peringkat', stage: 1, ...storeGet(K.settings, {}) };
  if (!LEVELS[s.level]) s.level = 'biasa';
  if (s.mode !== 'bebas') s.mode = 'peringkat';
  s.stage = Math.max(1, Math.min(progress().unlocked, Math.floor(Number(s.stage)) || 1)); // never a stage still locked
  return s;
};
/** How far the stages go on this device: the highest one open, and each one's best (seconds, coins). */
const progress = () => {
  const p = storeGet(K.stages, {});
  return { unlocked: Math.max(1, Math.min(STAGE_COUNT, Math.floor(Number(p.unlocked)) || 1)), best: p.best && typeof p.best === 'object' ? p.best : {} };
};
/** The stage being played (when the mode is Peringkat), or null for the endless road. */
const chosenStage = () => (settings().mode === 'peringkat' ? stageOf(settings().stage) : null);
const stats = () => ({ played: 0, best: 0, rows: 0, ...storeGet(K.stats, {}) });
/** Today's missions (new at midnight Malaysia time), with the progress kept on this device. */
function dayQuests() {
  const saved = storeGet(K.quests, null);
  const today = todayKL();
  return saved?.date === today && Array.isArray(saved.list) ? saved : makeQuests(today);
}
const wallet = () => Math.max(0, Number(storeGet(K.wallet, 0)) || 0);

/** session: { state, startedAt, started (the first hop), paused, raf, last, acc, ending } — null between rounds. */
let session = null;
let lastResult = null;
let scene = null;

// ---------- routing (as in the other games: no game entry is left under home) ----------

function show(name) {
  for (const s of SCREENS) $(`#screen-${s}`).hidden = s !== name;
  document.body.dataset.screen = name;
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
    return withProfile(startGame, { onCancel: () => go('') });
  }
  leaveRound(); // leaving a round (‹ or the phone's Back) ends it
  if (name === 'tamat' && lastResult) return renderResult();
  if (name === 'papan') return openBoard();
  renderHome();
}

// ---------- home ----------

function renderSettings() {
  const s = settings();
  setMuted(!s.sound);
  for (const b of document.querySelectorAll('.ay-levels [data-level]')) b.setAttribute('aria-pressed', String(b.dataset.level === s.level));
  $('#level-hint').textContent = LEVELS[s.level].hint;
  $('#set-sound').setAttribute('aria-checked', String(s.sound));
  $('#set-sound-hint').textContent = s.sound ? 'Kesan bunyi' : 'Senyap';
  $('#set-pad').setAttribute('aria-checked', String(s.pad));
  $('#set-pad-hint').textContent = s.pad ? 'Butang arah di skrin' : 'Leret sahaja';
  renderStages(s);
  $('#screen-game').classList.toggle('no-pad', !s.pad);
}

function renderStages(s) {
  const peringkat = s.mode === 'peringkat';
  for (const b of document.querySelectorAll('.ay-levels [data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === s.mode));
  $('#mode-hint').textContent = peringkat ? 'Sepuluh peringkat, setiap satu dunia baharu.' : 'Jalan tanpa penghujung untuk papan markah.';
  $('#stage-box').hidden = !peringkat;
  $('#level-row').hidden = peringkat;
  const prog = progress();
  $('#stage-grid').replaceChildren(...STAGES.map((st) => {
    const li = h('li');
    const b = h('button');
    b.type = 'button';
    b.disabled = st.n > prog.unlocked;
    b.setAttribute('aria-pressed', String(st.n === s.stage));
    b.dataset.done = String(!!prog.best[st.n]);
    b.setAttribute('aria-label', `Peringkat ${st.n}: ${st.name}${b.disabled ? ' (berkunci)' : ''}`);
    b.append(document.createTextNode(b.disabled ? '🔒' : String(st.n)), h('small', null, prog.best[st.n] ? '✓' : ''));
    b.addEventListener('click', () => saveSetting('stage', st.n));
    li.append(b);
    return li;
  }));
  const cur = stageOf(s.stage);
  const info = $('#stage-info');
  const best = prog.best[cur.n];
  info.replaceChildren(h('b', null, `Peringkat ${cur.n}: ${cur.name}`), document.createTextNode(` · ${stageHint(cur)}${best ? ` · terbaik ${lb.formatDuration(best.seconds)}` : ''}`));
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
  $('#st-rows').textContent = number(s.rows);
  $('#st-played').textContent = number(s.played);
  renderQuests();
}

function renderQuests() {
  $('#wallet').textContent = `${number(wallet())} syiling`;
  $('#quest-list').replaceChildren(...dayQuests().list.map((q) => {
    const li = h('li', 'ay-quest');
    li.dataset.done = String(q.done);
    li.append(h('span', null, questText(q)), h('b', null, q.done ? `Siap · +${q.reward}` : `${q.progress}/${q.goal} · +${q.reward}`));
    const bar = h('progress');
    bar.max = q.goal;
    bar.value = q.progress;
    li.append(bar);
    return li;
  }));
}

// ---------- the round ----------

async function ensureScene() {
  if (scene) return scene;
  const { createScene } = await import('./scene.js');
  scene = createScene($('#ay-stage'));
  return scene;
}

async function startGame() {
  unlockSound();
  try {
    await ensureScene();
  } catch (err) {
    console.error(err);
    toast('Peranti ini tidak dapat memaparkan 3D.');
    return go('', { replace: true });
  }
  if (session) return;
  const stage = chosenStage();
  setStageTheme(stage?.theme ?? null); // before the scene builds its rows: the stage's own world
  const state = newGame(randomSeed(), stage ? 'biasa' : settings().level, stage);
  session = { state, stage, startedAt: 0, started: false, paused: false, raf: 0, last: 0, acc: 0, ending: false, zone: 0 };
  writeShared(gameKey(GAME_ID), { ...readShared(gameKey(GAME_ID)), lastPlayedAt: Date.now() });
  show('game');
  scene.resize();
  scene.reset(state);
  $('#overlay').hidden = true;
  renderHud();
  setStatus(stage ? `Peringkat ${stage.n}: ${stage.name}` : 'Leret atau ketik untuk melompat!');
  scene.frame(state, 0);
  session.raf = requestAnimationFrame(loop);
}

/** Ends the loop and, if the round has points and was not finished, records it as the Back button does. */
function leaveRound() {
  const s = session;
  if (!s) return;
  cancelAnimationFrame(s.raf);
  session = null;
  $('#overlay').hidden = true;
  if (!s.ending && scored(s.state) > 0) {
    finish(s, { quiet: true });
    toast('Pusingan direkodkan.');
  }
}

function setStatus(text, warn = false) {
  const el = $('#game-status');
  if (el.textContent !== text) el.textContent = text;
  el.dataset.warn = String(warn);
}

function renderHud() {
  const st = session.state;
  $('#game-score').textContent = `${number(scored(st))}`;
  $('#game-sub').textContent = session.stage
    ? `Peringkat ${session.stage.n} · Baris ${number(st.max)}/${st.finish} · Syiling ${st.coins}`
    : `Baris ${number(st.max)} · Syiling ${st.coins} · Terbaik ${number(Math.max(stats().best, scored(st)))}`;
}

function loop(ts) {
  const s = session;
  if (!s) return;
  s.raf = requestAnimationFrame(loop);
  const dt = Math.min(0.1, Math.max(0, (ts - (s.last || ts)) / 1000));
  s.last = ts;
  if (s.paused) return;
  // The clock doesn't run until the first hop, so a slow start costs nothing.
  if (s.started && !s.state.over) {
    s.acc += dt;
    while (s.acc >= STEP && !s.state.over) {
      s.acc -= STEP;
      handle(step(s.state, STEP));
    }
  }
  const warn = eagleWarning(s.state);
  if (warn > 0 && !s.warned) { s.warned = true; playSound('eagle'); }
  if (warn === 0) s.warned = false;
  if (s.queued && s.state.cooldown <= 0 && !s.state.over) {
    const q = s.queued;
    s.queued = null;
    if (performance.now() - q.at < QUEUE_MS) act(q.action, q.far);
  }
  const st = s.state;
  if (warn > 0) setStatus(`Helang datang! Lompat! (${Math.ceil(warn)})`, true);
  else if (st.streak >= SPRINT_AFTER && st.t - st.lastRowAt <= SPRINT_GAP) setStatus(`Sprint ×${st.streak}! Mata dua kali ganda`);
  else if (s.started && !st.over) setStatus('');
  // A held press squashes the chicken ready for a charged hop.
  scene.setCharge(hold ? Math.max(0, Math.min(1, (performance.now() - hold.at - 100) / (CHARGE_MS - 100))) : 0);
  scene.frame(s.state, reduceMotion ? 0 : dt);
}

function handle(events) {
  const s = session;
  for (const e of events) {
    if (e.type === 'row') {
      renderHud();
      const zone = Math.floor(e.row / ZONE);
      if (s.stage) { if (e.row % 10 === 0 && e.row < s.state.finish) { playSound('row'); toast(`Baris ${e.row} daripada ${s.state.finish}`); } }
      else if (zone > s.zone) { s.zone = zone; toast(`${themeAt(e.row).name}: baris ${e.row}`); }
      else if (e.row % 25 === 0) { playSound('row'); toast(`Baris ${e.row}!`); }
    } else if (e.type === 'coin') {
      playSound('coin');
      appsWargaHaptic('impact', 'light');
      renderHud();
    } else if (e.type === 'dead') {
      scene.die(e.cause);
      playSound(e.cause === 'tamat' ? 'win' : e.cause === 'sungai' || e.cause === 'tepi' ? 'splash' : e.cause === 'helang' ? 'eagle' : 'splat');
      appsWargaHaptic('notification', e.cause === 'tamat' ? 'success' : 'error');
      setStatus(s.stage && e.cause === 'tamat' ? `Peringkat ${s.stage.n} lulus!` : CAUSES[e.cause][0], e.cause !== 'tamat');
      s.ending = true;
      finish(s);
      setTimeout(() => {
        if (session === s) go('tamat', { replace: true });
      }, e.cause === 'helang' ? 1700 : 1200);
    }
  }
}

function act(action, far = false) {
  const s = session;
  if (!s || s.paused || s.state.over || s.ending || document.body.dataset.screen !== 'game') return;
  unlockSound();
  // Still in the last hop: remember the press for a moment instead of dropping it, so quick
  // taps and a held arrow key keep the chicken moving.
  if (s.state.cooldown > 0) { s.queued = { action, far, at: performance.now() }; return; }
  const { ok, events } = hop(s.state, action, far);
  if (!ok) return;
  if (!s.started) { s.started = true; s.startedAt = Date.now(); }
  scene.onHop(action, far);
  playSound('hop');
  handle(events);
  if (!s.state.over) renderHud();
}

// ---------- pause ----------

function pause() {
  const s = session;
  if (!s || s.paused || s.state.over || s.ending) return;
  s.paused = true;
  $('#overlay-title').textContent = 'Rehat';
  $('#overlay-text').textContent = 'Jalan ditahan sehingga anda sambung.';
  $('#overlay').hidden = false;
}

function resume() {
  const s = session;
  if (!s || !s.paused) return;
  s.paused = false;
  s.last = 0;
  $('#overlay').hidden = true;
}

// ---------- result ----------

function finish(s, { quiet = false } = {}) {
  const st = s.state;
  const seconds = s.started ? Math.min(86400, Math.max(1, Math.round((Date.now() - s.startedAt) / 1000))) : 1;
  const prev = stats();
  const points = scored(st);
  const stage = s.stage;
  const won = st.over?.cause === 'tamat';
  const result = { cause: st.over?.cause ?? 'keluar', level: st.level, points, rows: st.max, coins: st.coins, seconds, record: !stage && points > prev.best, submit: { status: 'pending' }, stage: stage?.n ?? 0, finish: st.finish, won };
  // The endless road keeps the board's best and furthest row; a stage only counts as played.
  storeSet(K.stats, stage ? { ...prev, played: prev.played + 1 } : { played: prev.played + 1, best: Math.max(prev.best, points), rows: Math.max(prev.rows, st.max) });
  if (stage && won) {
    const prog = progress();
    const old = prog.best[stage.n];
    const best = { ...prog.best, [stage.n]: !old || seconds < old.seconds ? { seconds, coins: st.coins } : old };
    storeSet(K.stages, { unlocked: Math.min(STAGE_COUNT, Math.max(prog.unlocked, stage.n + 1)), best });
    result.opened = stage.n < STAGE_COUNT && prog.unlocked <= stage.n ? stage.n + 1 : 0; // a stage opened just now
  }
  // Missions and the syiling kept on this device (nothing here touches the board's points).
  if (s.started) {
    const done = applyRound(dayQuests(), { rows: st.max, coins: st.coins, supports: st.supports, rails: st.rails.size, bestStreak: st.bestStreak });
    storeSet(K.quests, done.quests);
    storeSet(K.wallet, wallet() + st.coins + done.reward);
    result.missions = done.finished.map((q) => `Misi siap: ${questText(q)} (+${q.reward} syiling)`);
  }
  lastResult = result;
  submitResult(result, { quiet });
}

function renderResult() {
  const r = lastResult;
  show('result');
  let [title, hint] = CAUSES[r.cause] ?? ['Pusingan tamat', ''];
  if (r.stage && r.won) {
    title = r.stage === STAGE_COUNT ? 'Semua peringkat tamat!' : `Peringkat ${r.stage} lulus!`;
    hint = r.opened ? `Peringkat ${r.opened} dibuka.` : r.stage === STAGE_COUNT ? 'Anda juara jalan raya.' : `${stageOf(r.stage).name} selesai.`;
  }
  $('#res-title').textContent = title;
  $('#res-detail').textContent = r.stage
    ? `${hint} Baris ${number(r.rows)}/${r.finish} · ${r.coins} syiling · ${stageOf(r.stage).name}`
    : `${hint} Baris ${number(r.rows)} · ${r.coins} syiling · Tahap ${LEVELS[r.level]?.name ?? ''}`;
  $('#res-next').hidden = !(r.stage && r.won && r.stage < STAGE_COUNT);
  $('#res-again').className = r.stage && r.won && r.stage < STAGE_COUNT ? 'btn btn-ghost' : 'btn btn-primary';
  $('#res-score').textContent = number(r.points);
  $('#res-time').textContent = `Masa ${lb.formatDuration(r.seconds)}`;
  $('#res-record').hidden = !(r.record && r.points > 0);
  const missions = $('#res-quests');
  missions.replaceChildren(...(r.missions ?? []).map((t) => h('li', null, t)));
  missions.hidden = !r.missions?.length;
  renderSubmit();
}

function renderSubmit() {
  if (!lastResult || document.body.dataset.screen !== 'result') return;
  const r = lastResult, box = $('#res-submit');
  box.replaceChildren();
  box.className = 'res-submit';
  const st = r.submit.status;
  box.textContent = st === 'none' ? 'Peringkat tidak masuk papan markah: main mod Bebas untuk bersaing.'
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

async function submitResult(r, { quiet = false } = {}) {
  if (r.stage) { r.submit = { status: 'none' }; if (!quiet) renderSubmit(); return; } // stages are not on the board
  if (r.sending) return;
  const profile = loadProfile();
  if (!profile || !lb.boardsConfigured()) { r.submit = { status: 'offline' }; if (!quiet) renderSubmit(); return; }
  r.sending = true;
  r.submit = { status: 'sending' };
  if (!quiet) renderSubmit();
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

// ---------- leaderboard ----------

function openBoard() { show('board'); board.open(); } // shared/board.js: always opens on Hari Ini

// ---------- input: swipes and taps on the road, keys, the on-screen arrows ----------

// Space is the one key that charges: arrows and WASD hop at once.
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
const SWIPE = 22; // CSS pixels
/** A press being held on the road or on Space: { at, key? }. Let go after CHARGE_MS and the hop is a charged one. */
let hold = null;
const release = (src) => {
  const h0 = hold;
  hold = null;
  if (!h0 || h0.src !== src) return;
  act('up', performance.now() - h0.at >= CHARGE_MS);
};

function initInput() {
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    if (document.body.dataset.screen !== 'game') return;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      if (session?.paused) resume(); else pause();
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat && !hold) hold = { at: performance.now(), src: 'key' };
      return;
    }
    const action = KEYS[e.code];
    if (!action) return;
    e.preventDefault();
    act(action); // a held key keeps hopping (one at a time, queued)
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') release('key'); });
  const area = $('#ay-stage');
  let from = null;
  area.addEventListener('pointerdown', (e) => {
    from = { x: e.clientX, y: e.clientY, id: e.pointerId };
    hold = { at: performance.now(), src: 'touch' };
  });
  area.addEventListener('pointermove', (e) => {
    if (!from || e.pointerId !== from.id) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    from = null; // one hop per swipe, the moment it is clear which way
    hold = null;
    act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy < 0 ? 'up' : 'down');
  });
  area.addEventListener('pointerup', (e) => {
    if (from && e.pointerId === from.id) release('touch'); // a tap: straight ahead; held a moment: a charged hop
    from = null;
    hold = null;
  });
  for (const ev of ['pointercancel', 'pointerleave']) area.addEventListener(ev, () => { from = null; hold = null; });
  for (const b of document.querySelectorAll('#pad .dpad-btn')) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); act(b.dataset.action); }); // the hop happens as the finger lands
    b.addEventListener('click', (e) => { if (e.detail === 0) act(b.dataset.action); }); // Enter / Space on a focused button
  }
}

// ---------- wiring ----------

function init() {
  initFromArked();
  initTouchButtons();
  initAppsWarga();
  initProfile();
  $('#btn-help').addEventListener('click', () => $('#dlg-help').showModal());
  $('#help-close').addEventListener('click', () => $('#dlg-help').close());
  $('#btn-hub').addEventListener('click', backToArked);
  $('#btn-close-app').addEventListener('click', closeMiniApp);
  $('#btn-version').addEventListener('click', () => { $('#btn-version').disabled = true; toast('Memuat semula…'); hardReload(); });

  $('#set-sound').addEventListener('click', () => { saveSetting('sound', !settings().sound); unlockSound(); playSound('coin'); });
  $('#set-pad').addEventListener('click', () => saveSetting('pad', !settings().pad));
  for (const b of document.querySelectorAll('.ay-levels [data-level]')) b.addEventListener('click', () => saveSetting('level', b.dataset.level));
  for (const b of document.querySelectorAll('.ay-levels [data-mode]')) b.addEventListener('click', () => saveSetting('mode', b.dataset.mode));

  $('#btn-play').addEventListener('click', () => go('main'));
  $('#btn-board').addEventListener('click', () => go('papan'));
  $('#btn-quit').addEventListener('click', () => go(''));
  $('#btn-pause').addEventListener('click', () => (session?.paused ? resume() : pause()));
  $('#overlay-btn').addEventListener('click', resume);
  $('#overlay-quit').addEventListener('click', () => go(''));

  $('#res-home').addEventListener('click', () => go(''));
  $('#res-again').addEventListener('click', () => go('main', { replace: true }));
  $('#res-next').addEventListener('click', () => { saveSetting('stage', lastResult.stage + 1); go('main', { replace: true }); });
  $('#res-board').addEventListener('click', () => go('papan'));
  $('#btn-board-back').addEventListener('click', () => go(''));

  initInput();
  // A pause when the page is hidden or AppsWarga goes to the background.
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('appswargaDeactivated', pause);
  window.addEventListener('blur', pause);
  window.addEventListener('hashchange', route);
  if (!storeGet(K.seenHelp, false)) {
    storeSet(K.seenHelp, true);
    $('#dlg-help').showModal();
  }
  route();
  requestAnimationFrame(() => notifyAppReady());
  // Fetch the 3D code (Three.js is large) while the home screen shows, so Main starts at once.
  setTimeout(() => import('./scene.js').catch(() => {}), 800);
}

init();
