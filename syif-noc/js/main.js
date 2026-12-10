// Syif NOC: screens, Cabaran Harian and Main Bebas, the ticket queue (a ticket at a time, its
// choices, the speed bonus draining, the explanation after a wrong answer), results and the board.
import {
  LEVELS, TYPES, DAILY, TICKETS, newRound, currentTicket, answer, end, summary, dailySeed, multiplier, fastFor,
} from './rules.js';
import { WIRE_DEVICES, WIRE_CABLES, WIRE_TRIES, checkWiring, portName } from './pasang.js';
import { setMuted, unlockSound, play as playSound } from './sound.js';
import { initAppsWarga, appsWargaHaptic, closeMiniApp, notifyAppReady } from '../../shared/appswarga.js';
import { initTouchButtons } from '../../shared/touch-buttons.js';
import { initFromArked, backToArked } from '../../shared/arked-link.js';
import { initProfile, loadProfile, withProfile } from '../../shared/profile.js';
import { gameKey, readShared, writeShared } from '../../shared/shared-store.js';
import { todayKL, randomSeed } from '../../shared/rng.js';
import { uuid } from '../../shared/uuid.js';
import * as lb from '../../shared/leaderboard.js';
import { createBoard } from '../../shared/board.js';
import { hardReload } from '../../shared/reload.js';

const GAME_ID = 'syif-noc';
const board = createBoard({ game: GAME_ID }); // Papan Markah (shared/board.js)
const PROGRESS_KEY = gameKey(GAME_ID);
const SCREENS = ['home', 'game', 'result', 'board'];
const K = { stats: 'sn.stats', settings: 'sn.settings', daily: 'sn.daily', seenHelp: 'sn.seenHelp' };
// Timing: the choices open LOCK_MS after a ticket shows, and a right answer shows for RIGHT_MS,
// so every ticket takes at least rules.MIN_TICKET_S (1.2 s); that bounds the points a second.
const LOCK_MS = 600;
const RIGHT_MS = 600;
// Who sent the ticket: flavour only.
const UNITS = ['Fakulti Sains Komputer', 'Perpustakaan', 'Pejabat Bendahari', 'Kolej Kediaman', 'Fakulti Kejuruteraan',
  'Makmal Komputer', 'Dewan Kuliah', 'Hal Ehwal Pelajar', 'Pusat Sukan', 'Fakulti Perakaunan', 'Pusat Kesihatan', 'Kafeteria'];
const $ = (sel) => document.querySelector(sel);
const number = (n) => Number(n).toLocaleString('ms-MY');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
}

function settings() {
  const s = { level: 'mudah', type: 'campur', sound: true, terminal: true, ...storeGet(K.settings, {}) };
  if (!LEVELS[s.level]) s.level = 'mudah';
  if (!TYPES[s.type]) s.type = 'campur';
  return s;
}
const stats = () => ({ played: 0, best: 0, bestStreak: 0, ...storeGet(K.stats, {}) });
const todaysDaily = () => { const d = storeGet(K.daily, null); return d?.date === todayKL() ? d : null; };

/** session: { r, startedAt, locked, waiting, openedAt, bonusClock } — null when no shift is open. */
let session = null;
let lastResult = null;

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
  if (name === 'harian' || name === 'bebas') {
    if (session) return show('game');
    return withProfile(name === 'harian' ? startDaily : startFree, { onCancel: () => go('') });
  }
  // The phone's Back during Cabaran Harian: stay on the shift and ask first (one try a day).
  if (session?.r.daily && !session.r.over && !session.leaving) {
    history.pushState({ up: true }, '', '#/harian');
    return askLeaveDaily();
  }
  leaveRound(); // ‹ or the phone's Back during a shift
  if (name === 'tamat' && lastResult) return renderResult();
  if (name === 'papan') return openBoard();
  // Anything else shows home: #/tamat after a reload (the result isn't kept), or an unknown address.
  // Its address becomes home's too. Left as #/tamat, the next shift's result (#/tamat again) would
  // sit on top of it, and ‹ (history.back) would land on the same address: no hashchange, so
  // nothing would happen.
  if (name) history.replaceState({ ...(history.state ?? {}), up: false }, '', '#/');
  renderHome();
}

// ---------- home ----------

function renderSettings() {
  const s = settings();
  setMuted(!s.sound);
  for (const b of document.querySelectorAll('.sn-pick [data-level]')) b.setAttribute('aria-pressed', String(b.dataset.level === s.level));
  for (const b of document.querySelectorAll('.sn-pick [data-type]')) b.setAttribute('aria-pressed', String(b.dataset.type === s.type));
  $('#level-hint').textContent = LEVELS[s.level].hint;
  $('#type-hint').textContent = TYPES[s.type].hint;
  $('#set-sound').setAttribute('aria-checked', String(s.sound));
  $('#set-sound-hint').textContent = s.sound ? 'Kesan bunyi' : 'Senyap';
  applyTheme(s.terminal);
  $('#set-theme').setAttribute('aria-checked', String(s.terminal));
  $('#set-theme-hint').textContent = s.terminal ? 'Hijau atas hitam, seperti konsol' : 'Tema biasa permainan';
}

/**
 * The terminal look (green on black) or the game's normal theme: a class on <html> that
 * css/syif-noc.css keys on. index.html sets it before the first paint from the same setting, so
 * this only matters when the switch is pressed. The phone's top bar follows (AppsWarga sets its own).
 */
function applyTheme(terminal) {
  document.documentElement.classList.toggle('sn-terminal', terminal);
  if (!document.documentElement.classList.contains('in-appswarga')) {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', terminal ? '#000000' : '#1e3a5f');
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
  $('#daily-date').textContent = new Intl.DateTimeFormat('ms-MY', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date());
  const d = todaysDaily();
  if (d?.status === 'done' && !d.result) {
    $('#daily-status').textContent = 'Sudah dimainkan hari ini (pada peranti lain). Cabaran baharu esok!';
    $('#btn-daily').textContent = 'Papan Markah';
  } else if (d?.status === 'done') {
    $('#daily-status').textContent = `Selesai: ${number(d.result.points)} mata, ${d.result.accuracy}% tepat. Cabaran baharu esok!`;
    $('#btn-daily').textContent = 'Keputusan';
  } else {
    $('#daily-status').textContent = `${TICKETS} tiket yang sama untuk semua pemain hari ini. Satu cubaan.`;
    $('#btn-daily').textContent = 'Main';
  }
  const t = stats();
  $('#st-best').textContent = number(t.best);
  $('#st-streak').textContent = number(t.bestStreak);
  $('#st-played').textContent = number(t.played);
}

/** Tells Arked Warga what was played (arked.game.syif-noc): when, and today's Cabaran Harian. */
function recordProgress(daily) {
  const prev = readShared(PROGRESS_KEY);
  const keep = prev?.daily?.date === todayKL() ? prev.daily : null;
  writeShared(PROGRESS_KEY, { lastPlayedAt: Date.now(), daily: daily === undefined ? keep : daily });
}

// ---------- the shift ----------

let opening = false; // today's Cabaran Harian being opened on the board (openDaily)

/**
 * Cabaran Harian: opened on the board first (lb.openDaily), so the day's one try is taken from the
 * first look at a ticket, not from when its score is sent; a shift seen here and closed can't be
 * played again on another phone. Played already (on another phone): to the board instead.
 */
async function startDaily() {
  const d = todaysDaily();
  if (d?.status === 'done') {
    if (!d.result) return go('papan', { replace: true }); // played on another phone
    lastResult = { ...d.result, submit: { status: 'saved' } };
    return go('tamat', { replace: true });
  }
  if (opening) return;
  unlockSound(); // while the tap still counts as one (iOS): the wait below loses it
  const date = todayKL();
  const roundId = d?.roundId ?? uuid();
  // Kept before asking: closed mid-ask, the next try reopens the same row rather than being turned away.
  if (!d) storeSet(K.daily, { date, status: 'opening', roundId });
  opening = true;
  const btn = $('#btn-daily');
  btn.disabled = true;
  btn.textContent = 'Membuka…';
  const opened = await lb.openDaily({ game: GAME_ID, profile: loadProfile(), date, roundId });
  opening = false;
  btn.disabled = false;
  // Left while it was asked (home or the board is showing now): only the button needs its label back.
  if (location.hash !== '#/harian' || session) {
    if (document.body.dataset.screen === 'home') renderHome();
    return;
  }
  if (opened === 'taken') {
    storeSet(K.daily, { date, status: 'done', result: null });
    recordProgress({ date, status: 'done' });
    toast('Cabaran Harian hari ini sudah dimainkan (mungkin pada peranti lain).');
    return go('', { replace: true });
  }
  recordProgress({ date, status: 'playing' });
  const r = newRound({ ...DAILY, seed: dailySeed(date), daily: true });
  r.date = date; // the challenge's day, sent with its score
  r.roundId = roundId; // the row opened on the board, filled in when the shift ends
  startRound(r);
  saveDailyProgress();
}

/**
 * Cabaran Harian is one try. While it plays, the result so far is kept on the phone, so a shift
 * cut off by closing the app (or the page reloading) still counts: see settleClosedDaily.
 */
function saveDailyProgress() {
  const s = session;
  if (!s?.r.daily) return;
  // Kept after the last answer too, until finish() marks it done: closing the app then still counts.
  storeSet(K.daily, { date: s.r.date ?? todayKL(), status: 'playing', roundId: s.r.roundId,
    result: resultOf(s.r, secondsSince(s.startedAt), s.r.over ? 'all' : 'closed') });
}

/** Today's Cabaran Harian still marked as playing on opening: it was cut off, and counts as played. */
function settleClosedDaily() {
  const d = todaysDaily();
  if (d?.status !== 'playing' || session) return;
  const result = { ...(d.result ?? resultOf(newRound({ ...DAILY, seed: dailySeed(d.date), daily: true }), 1, 'closed')),
    date: d.date, roundId: d.result?.roundId ?? d.roundId ?? null };
  record(result);
  toast('Cabaran Harian yang terhenti tadi telah direkodkan.');
}

function startFree() {
  const { level, type } = settings();
  recordProgress();
  startRound(newRound({ level, type, seed: randomSeed() }));
}

function startRound(r) {
  unlockSound();
  session = { r, startedAt: Date.now(), locked: true, waiting: false, openedAt: 0, bonusClock: 0 };
  show('game');
  $('#game-mode').textContent = r.daily ? 'Cabaran Harian' : `${LEVELS[r.level].name} · ${TYPES[r.type].name}`;
  showTicket();
}

/**
 * Leaving (‹ or the phone's Back): Cabaran Harian counts as played with its score so far; Main
 * Bebas is recorded if it has points, and dropped if not. A shift whose last ticket is answered
 * (its explanation still showing, or the moment before the result) is recorded as finished.
 */
function leaveRound() {
  const s = session;
  if (!s) return;
  if (s.r.over || s.r.daily || s.r.score > 0) {
    finish('quit', { navigate: false });
    if (!s.r.daily) toast(`Syif tamat: ${number(s.r.score)} mata disimpan`);
  }
  stopRound();
}

/** ‹ during a shift: Main Bebas just leaves; Cabaran Harian asks first. */
function quitRound() {
  if (session?.r.daily && !session.r.over) return askLeaveDaily();
  go('');
}

function askLeaveDaily() {
  const dlg = $('#dlg-leave');
  if (dlg.open) return;
  pauseTicket();
  dlg.showModal();
}

// ---------- a pause ----------

/**
 * A dialog over a shift (Cara Bermain, or the question before leaving Cabaran Harian) stops the
 * ticket's clock, and the ticket and its choices are hidden until it closes: a pause is a rest,
 * not free time to work the ticket out. Opened during the first look (the choices still locked),
 * the clock starts paused (see showTicket).
 */
const isPaused = () => document.body.classList.contains('sn-paused');

function pauseTicket() {
  document.body.classList.add('sn-paused');
  const s = session;
  if (s && !s.locked && !s.pausedAt) s.pausedAt = performance.now();
}

function resumeTicket() {
  if (document.querySelector('#dlg-help[open], #dlg-leave[open]')) return;
  document.body.classList.remove('sn-paused');
  const s = session;
  if (!s?.pausedAt) return;
  s.openedAt += performance.now() - s.pausedAt;
  s.pausedAt = 0;
}

function confirmLeaveDaily() {
  $('#dlg-leave').close();
  if (!session) return;
  session.leaving = true;
  go('');
}

function stopRound() {
  if (session) clearInterval(session.bonusClock);
  session = null;
}

// ---------- a ticket ----------

/** The bar above the ticket; `shown`: the ticket on screen (after an answer, still the one answered). */
function renderHud(shown = session.r.index + 1) {
  const r = session.r;
  $('#hud-score').textContent = number(r.score);
  $('#hud-streak').textContent = `Berturut: ${r.streak}`;
  $('#hud-ticket').textContent = `${Math.min(shown, TICKETS)}/${TICKETS}`;
  const m = multiplier(r.streak);
  const combo = $('#hud-combo');
  const text = `×${m}`;
  combo.hidden = m < 2;
  if (m >= 2 && combo.textContent !== text) {
    combo.textContent = text;
    combo.classList.remove('pop');
    void combo.offsetWidth;
    combo.classList.add('pop');
  }
}

/** The bonus bar: the share of the speed bonus still to be had (full, draining to nothing at 2 × fast). */
function setBonus(share) {
  const bar = $('#sn-bonus');
  bar.style.setProperty('--left', share.toFixed(3));
  bar.classList.toggle('low', share <= 0.3);
}

function tickBonus() {
  const s = session;
  if (!s || s.locked) return;
  const t = currentTicket(s.r);
  if (!t) return;
  const fast = fastFor(s.r.level, t);
  const secs = ((s.pausedAt || performance.now()) - s.openedAt) / 1000;
  setBonus(Math.min(1, Math.max(0, (2 * fast - secs) / fast)));
}

const TYPE_LABEL = { subnet: 'Subnet', firewall: 'Firewall', config: 'Konfigurasi', pasang: 'Pasang', diagnos: 'Diagnos' };

/** Who the ticket is from: a unit, a gateway, or the device being configured. */
function ticketFrom(t, r) {
  const unit = UNITS[(r.index * 5 + (r.daily ? 0 : 3)) % UNITS.length];
  if (t.type === 'config') return `Peranti: ${t.device}`;
  return `${{ subnet: 'Daripada', firewall: 'Gerbang', pasang: 'Projek', diagnos: 'Aduan' }[t.type]}: ${unit}`;
}

/** The line lit once a ticket is answered: the ACL line that decided, or the config line at fault. */
const litLine = (t) => (t.type === 'firewall' ? t.hit : t.format === 'fault' ? t.faultLine : null);

/**
 * The ticket's body, as on a console: the address, the access list (with its implicit last line),
 * the config, or the cabling; then the packet or the symptom under it.
 */
function renderCode(t) {
  const code = $('#tk-code');
  code.replaceChildren();
  const lines = t.type === 'subnet' ? t.detail : t.lines;
  code.hidden = !lines.length; // a Mudah wiring ticket has no config
  lines.forEach((line, i) => {
    const l = h('span', 'sn-line', line);
    l.dataset.line = String(i);
    code.append(l);
  });
  if (t.type === 'firewall') {
    const imp = h('span', 'sn-line implicit', '(tersirat) deny ip any any');
    imp.dataset.line = '-1';
    code.append(imp);
  }
  const note = t.type === 'firewall' ? `Paket: ${t.packetLine}` : t.note ?? '';
  const pkt = $('#tk-packet');
  pkt.hidden = !note;
  pkt.textContent = note;
}

async function showTicket() {
  const s = session;
  const r = s.r;
  const t = currentTicket(r);
  if (!t) return finish('all');
  s.locked = true;
  s.waiting = false;
  $('#sn-result').hidden = true;
  setBonus(1);
  renderHud();
  const card = $('#sn-ticket');
  card.classList.remove('in');
  void card.offsetWidth;
  card.classList.add('in');
  card.dataset.type = t.type;
  $('#tk-type').textContent = TYPE_LABEL[t.type];
  $('#tk-from').textContent = ticketFrom(t, r);
  $('#tk-prompt').textContent = t.prompt;
  renderCode(t);
  const box = $('#sn-choices');
  const wire = t.kind === 'wire';
  s.wire = wire ? { t, links: [], cable: 'straight', pending: null, misses: 0, rows: null, note: '' } : null;
  $('#tk-wire').hidden = !wire;
  $('#sn-wire-tools').hidden = !wire;
  box.classList.toggle('sn-wire', wire);
  box.classList.add('locked');
  if (wire) renderWire();
  else showChoices(t, box);
  playSound('ticket');
  await wait(LOCK_MS);
  if (session !== s || r.over) return;
  for (const b of box.querySelectorAll('button')) b.disabled = false;
  box.classList.remove('locked');
  s.locked = false;
  if (wire) renderWire();
  s.openedAt = performance.now();
  if (isPaused()) s.pausedAt = s.openedAt; // Cara Bermain opened during the first look: the clock waits for it
  clearInterval(s.bonusClock);
  s.bonusClock = setInterval(tickBonus, 100);
}

function showChoices(t, box) {
  box.classList.toggle('two', t.choices.length === 2);
  // Addresses and longer answers one to a row, so an IP is never split across lines.
  box.classList.toggle('wide', t.choices.some((c) => c.length > 10));
  // Commands to choose from: each choice a little block of config.
  box.classList.toggle('code', t.choices.some((c) => c.includes('\n')));
  box.replaceChildren(...t.choices.map((label, i) => {
    const b = h('button', `sn-choice${label === 'DENY' ? ' deny' : label === 'PERMIT' ? ' permit' : ''}`);
    b.type = 'button';
    b.disabled = true;
    if (t.choices.length > 2) b.append(h('span', 'sn-key', String(i + 1)));
    b.append(h('span', 'sn-value', label));
    b.addEventListener('click', () => choose(i));
    return b;
  }));
}

/** Choice `i` picked for the open ticket (not a wiring ticket: that one is checked, see wireCheck). */
function choose(i) {
  const s = session;
  if (!s || s.locked || s.waiting || s.r.over) return;
  const t = currentTicket(s.r);
  if (!t || t.kind === 'wire' || !$('#sn-choices').children[i]) return;
  settle(i);
}

/** The open ticket answered with choice `i` (a wiring ticket: 0 done, 1 not, after `misses` failed checks). */
async function settle(i, misses = 0) {
  const s = session;
  const r = s.r;
  const t = currentTicket(r);
  const box = $('#sn-choices');
  const wire = t.kind === 'wire';
  const seconds = (performance.now() - s.openedAt) / 1000;
  clearInterval(s.bonusClock);
  s.locked = true;
  unlockSound();
  const res = answer(r, i, seconds, misses);
  saveDailyProgress();
  box.classList.add('locked');
  if (wire) {
    // Not done: the wiring as it should be, drawn in place of the player's.
    if (!res.right) s.wire.links = t.need.map(([a, bs, cable]) => ({ a, b: bs[0], cable }));
    s.wire.pending = null;
    s.wire.closed = true;
    renderWire();
  } else box.children[t.answer].classList.add('right');
  for (const b of box.querySelectorAll('button')) b.disabled = true;
  // The line that decided, lit on the list.
  if (litLine(t) != null) $(`#tk-code [data-line="${litLine(t)}"]`)?.classList.add('hit');
  renderHud(r.index);
  if (res.right) {
    playSound('right', r.streak);
    appsWargaHaptic('impact', 'light');
    showVerdict(`Betul! +${res.points}${misses ? ` (semakan ke-${misses + 1})` : ''}`, true);
    await wait(RIGHT_MS);
    if (session !== s) return;
    return r.over ? finish('all') : showTicket();
  }
  if (!wire) box.children[i].classList.add('wrong');
  playSound('wrong');
  appsWargaHaptic('notification', 'warning');
  // A block of commands is lit green on its own; name it by number rather than repeat it.
  const said = t.choices[t.answer].includes('\n') ? `pilihan ${t.answer + 1}` : t.choices[t.answer];
  showVerdict(wire ? `Tidak siap selepas ${WIRE_TRIES} semakan. Pendawaian yang betul kini dalam rajah.` : `Salah. Jawapannya: ${said}`, false);
  // Wrong: the reason, read at the player's own pace (the shift's clock runs, the ticket's doesn't).
  s.waiting = true;
  $('#sn-explain').textContent = t.explain;
  $('#btn-next').textContent = r.over ? 'Tamat syif' : 'Tiket seterusnya';
  $('#sn-result').hidden = false;
  $('#btn-next').focus({ preventScroll: true });
  revealExplanation(s);
}

/**
 * After a wrong answer: down to the bottom, so the explanation and Tiket seterusnya are in view
 * however long the ticket. A moment after the tap rather than in it: a smooth scroll started
 * during the tap can be cancelled by the browser's own handling of it (iOS especially).
 */
function revealExplanation(s) {
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => {
    if (session !== s || !s.waiting) return;
    $('#sn-result').scrollIntoView({ block: 'end', behavior: smooth ? 'smooth' : 'auto' });
  }, 80);
}

function showVerdict(text, right) {
  const v = $('#sn-verdict');
  v.textContent = text;
  v.className = `sn-verdict ${right ? 'right' : 'wrong'}`;
  $('#sn-explain').textContent = '';
  $('#sn-result').hidden = right; // a right answer just flashes on the choice and moves on
  if (right) toastVerdict(text);
}

/** A right answer's points, briefly over the ticket. */
function toastVerdict(text) {
  const card = $('#sn-ticket');
  card.querySelector('.sn-pop')?.remove();
  card.append(h('span', 'sn-pop', text));
}

function next() {
  const s = session;
  if (!s?.waiting) return;
  s.waiting = false;
  playSound('tap');
  if (s.r.over) return finish('all');
  showTicket();
}

// ---------- a wiring ticket ----------

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, parent) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.append(e);
  return e;
}
const CABLE_COLOUR = { straight: '#38bdf8', cross: '#f97316', roll: '#e879f9' };
// Where the devices and ports sit on the drawing (viewBox 360 × 400); pasang.js says which are used.
const BOXES = { pca: [14, 40, 70, 40], pcb: [14, 110, 70, 40], lap: [14, 330, 70, 40], sw: [150, 40, 196, 110], sw2: [236, 196, 110, 60], r: [120, 300, 160, 80] };
// Each port: where it sits, and which way a cable leaves it (u, d, l, r): out of its device, as a
// patch cord would, so cables curve away from the boxes and the labels sit on the other side.
const PORTS = {
  'pca:eth': [84, 60, 'r'], 'pcb:eth': [84, 130, 'r'], 'lap:usb': [84, 350, 'r'],
  'sw:fa1': [172, 76, 'u'], 'sw:fa2': [216, 76, 'u'], 'sw:fa3': [260, 76, 'u'], 'sw:fa4': [304, 76, 'u'],
  'sw:gi1': [194, 134, 'd'], 'sw:gi2': [282, 134, 'd'],
  'sw2:gi1': [290, 236, 'u'], 'r:gi0': [150, 344, 'u'], 'r:gi1': [200, 344, 'u'], 'r:con': [250, 344, 'u'],
};
const OUT = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };

/** A cable from port a to port b: leaving each straight out of its device, then curving to meet. */
function cablePath(a, b) {
  const [x1, y1, d1] = PORTS[a], [x2, y2, d2] = PORTS[b];
  const k = Math.min(90, Math.max(28, Math.hypot(x2 - x1, y2 - y1) * 0.45));
  const [ax, ay] = OUT[d1], [bx, by] = OUT[d2];
  return `M${x1} ${y1} C${x1 + ax * k} ${y1 + ay * k} ${x2 + bx * k} ${y2 + by * k} ${x2} ${y2}`;
}

/** The lab drawn on the ticket, and under it the cables to pick from, the check and what it found. */
function renderWire() {
  const s = session;
  const w = s.wire;
  const { t } = w; // after the answer too, when the round has moved on
  const focused = document.activeElement?.dataset?.port;
  const board = svg('svg', { viewBox: '0 0 360 400', class: 'sn-wire-board', role: 'group', 'aria-label': 'Rajah makmal' });
  for (const d of t.devices) {
    const [x, y, bw, bh] = BOXES[d];
    svg('rect', { x, y, width: bw, height: bh, rx: 8, class: 'sn-wire-dev' }, board);
    svg('text', { x: x + bw / 2, y: y + 13, class: 'sn-wire-name' }, board).textContent = WIRE_DEVICES[d].name;
  }
  // Each cable over a dark casing, so it stays crisp where it crosses a box or another cable.
  for (const k of w.links) {
    const d = cablePath(k.a, k.b);
    svg('path', { d, class: 'sn-wire-casing' }, board);
    svg('path', { d, class: `sn-wire-cable ${k.cable}`, stroke: CABLE_COLOUR[k.cable] }, board);
  }
  const linkAt = (id) => w.links.find((k) => k.a === id || k.b === id);
  for (const d of t.devices) for (const p of Object.keys(WIRE_DEVICES[d].ports)) {
    const id = `${d}:${p}`;
    const [x, y, out] = PORTS[id];
    const used = linkAt(id);
    const pending = w.pending === id;
    const g = svg('g', { class: 'sn-wire-port', role: 'button', tabindex: s.locked ? -1 : 0, 'data-port': id,
      'aria-label': `${portName(id)}${used ? `, berkabel ${WIRE_CABLES[used.cable]}` : ''}`, 'aria-pressed': String(w.pending === id) }, board);
    svg('circle', { cx: x, cy: y, r: 20, class: 'sn-wire-hit' }, g);
    // The first end chosen: a ring that pulses until the second is tapped.
    if (pending) svg('rect', { x: x - 15, y: y - 12, width: 30, height: 24, rx: 6, class: 'sn-wire-ring' }, g);
    // An RJ45 socket: the jack (the cable's colour once a plug is in), its opening with the latch
    // notch, and its link light, lit with a cable in.
    // An empty jack's fill comes from the theme (CSS); a plugged one is its cable's colour.
    svg('rect', { x: x - 11, y: y - 8, width: 22, height: 16, rx: 3, class: `sn-wire-jack${used ? '' : pending ? ' pending' : ' empty'}`,
      ...(used ? { fill: CABLE_COLOUR[used.cable] } : {}) }, g);
    svg('path', { d: `M${x - 6} ${y + 5}V${y - 2}H${x - 2.5}V${y - 4.5}H${x + 2.5}V${y - 2}H${x + 6}V${y + 5}Z`, class: used ? 'sn-wire-plug' : 'sn-wire-slot' }, g);
    svg('circle', { cx: x + 8.3, cy: y - 5.2, r: 1.5, class: `sn-wire-led${used ? ' on' : ''}` }, g);
    // The label on the side away from the cable.
    svg('text', { x, y: y + (out === 'd' ? -18 : 18), class: 'sn-wire-label' }, g).textContent = WIRE_DEVICES[d].ports[p];
  } // taps and keys: initWirePorts
  // Above the ticket: what to do, then the cables to pick from (one is chosen before its ports are tapped).
  const focusedCable = document.activeElement?.dataset?.cable;
  const tray = h('div', `sn-wire-tray${s.locked && !w.closed ? ' locked' : ''}`); // dim in the first look, as the choices are
  tray.setAttribute('role', 'group');
  tray.setAttribute('aria-label', 'Jenis kabel');
  for (const [key, name] of Object.entries(WIRE_CABLES)) {
    const b = h('button', 'sn-wire-cable-btn');
    b.type = 'button';
    b.dataset.cable = key;
    b.disabled = s.locked;
    b.setAttribute('aria-pressed', String(w.cable === key));
    const swatch = h('i');
    swatch.style.background = CABLE_COLOUR[key];
    b.append(swatch, name);
    b.addEventListener('click', () => { if (!s.locked) { w.cable = key; playSound('tap'); renderWire(); } });
    tray.append(b);
  }
  const hint = h('p', 'sn-wire-hint', w.note || (w.pending ? `Hujung pertama: ${portName(w.pending)}. Ketik port kedua.`
    : 'Pilih kabel, ketik satu port kemudian port yang lain. Ketik port berkabel untuk menanggalkan kabel.'));
  if (w.note) hint.classList.add('bad');
  // Closed: the cables stay as the drawing's key, without the instructions.
  $('#sn-wire-tools').replaceChildren(...(w.closed ? [tray] : [hint, tray]));
  $('#tk-wire').replaceChildren(board);
  if (focused) $(`#tk-wire [data-port="${focused}"]`)?.focus();
  if (focusedCable) $(`#sn-wire-tools [data-cable="${focusedCable}"]`)?.focus();
  const rows = h('ul', 'sn-wire-rows');
  rows.hidden = !w.rows;
  for (const row of w.rows ?? []) rows.append(h('li', row.ok ? 'ok' : 'bad', `${row.ok ? '✓' : '✗'} ${row.text}`));
  const check = h('button', 'btn btn-primary btn-wide', `Semak (${WIRE_TRIES - w.misses} cubaan lagi)`);
  check.type = 'button';
  check.disabled = s.locked;
  check.addEventListener('click', wireCheck);
  // Closed: the drawing says it all (the right wiring, or the player's own when right).
  $('#sn-choices').replaceChildren(...(w.closed ? [] : [rows, check]));
}

/**
 * The ports are SVG, not buttons, so shared/touch-buttons.js leaves them alone; this does the same
 * for them. A finger's tap counts as it lifts (iOS can hold a tap's click back or drop it), and the
 * browser's own click after it is swallowed: the drawing is redrawn by then, and that click would
 * land on the new port under the finger and undo the tap. A finger that moves (a scroll) is not a
 * tap. A mouse, VoiceOver and the keyboard (Enter, Space) still go through click and keydown.
 */
function initWirePorts() {
  const area = $('#tk-wire');
  const portAt = (e) => e.target.closest?.('[data-port]')?.dataset.port ?? null;
  let press = null; // { id, pointerId, x, y }
  let tappedAt = -Infinity;
  area.addEventListener('pointerdown', (e) => {
    const id = portAt(e);
    press = id && e.pointerType !== 'mouse' ? { id, pointerId: e.pointerId, x: e.clientX, y: e.clientY } : null;
  });
  area.addEventListener('pointermove', (e) => {
    if (press?.pointerId === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12) press = null;
  });
  area.addEventListener('pointercancel', () => { press = null; });
  area.addEventListener('pointerup', (e) => {
    const p = press;
    press = null;
    if (!p || p.pointerId !== e.pointerId || portAt(e) !== p.id) return;
    tappedAt = performance.now();
    wireTap(p.id);
  });
  area.addEventListener('click', (e) => {
    const id = portAt(e);
    if (!id || performance.now() - tappedAt < 800) return;
    wireTap(id);
  });
  area.addEventListener('keydown', (e) => {
    const id = portAt(e);
    if (id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); wireTap(id); }
  });
}

/** A port tapped: the first end of a cable, the second, or (a port with a cable) the cable off. */
function wireTap(id) {
  const s = session;
  if (!s?.wire || s.locked || s.waiting) return;
  const w = s.wire;
  w.note = '';
  w.rows = null; // the last check's findings no longer hold
  const busy = w.links.find((k) => k.a === id || k.b === id);
  if (!w.pending) {
    if (busy) w.links = w.links.filter((k) => k !== busy);
    else w.pending = id;
  } else if (w.pending === id) w.pending = null;
  else if (w.pending.split(':')[0] === id.split(':')[0]) w.note = 'Kedua-dua hujung pada peranti yang sama.';
  else if (busy) w.note = `${portName(id)} sudah berkabel. Ketik untuk tanggalkan dahulu.`;
  else { w.links.push({ a: w.pending, b: id, cable: w.cable }); w.pending = null; }
  playSound('tap');
  appsWargaHaptic('selection');
  renderWire();
}

/** Semak: all right closes the ticket; wrong shows what is off, until the last try closes it as not done. */
function wireCheck() {
  const s = session;
  if (!s?.wire || s.locked || s.waiting) return;
  const t = currentTicket(s.r);
  const w = s.wire;
  const { rows, done } = checkWiring(t, w.links);
  w.rows = rows;
  w.note = '';
  w.pending = null;
  if (done) return settle(0, w.misses);
  w.misses++;
  if (w.misses >= WIRE_TRIES) return settle(1, w.misses);
  playSound('wrong');
  appsWargaHaptic('notification', 'warning');
  renderWire();
}

// ---------- the end of a shift ----------

const REASON = {
  all: 'Semua tiket ditutup.',
  quit: 'Anda keluar sebelum syif tamat.',
  closed: 'Permainan ditutup sebelum tamat. Cubaan hari ini dikira dengan markah setakat itu.',
};

// Whole seconds, rounded up: rounded down, a fast shift's points a second could look higher than
// any real shift's and be turned away by the board (MAX_PER_SECOND).
const secondsSince = (t) => Math.min(86400, Math.max(1, Math.ceil((Date.now() - t) / 1000)));

/** What the result screen and the board need from a shift. */
function resultOf(r, seconds, reason) {
  return { ...summary(r), points: r.score, seconds, level: r.level, type: r.type, daily: r.daily, date: r.daily ? r.date ?? null : null,
    roundId: r.roundId ?? null, reason };
}

/** Keeps a finished shift: stats, today's Cabaran Harian, Arked Warga's progress, the board. */
function record(result) {
  // A Cabaran Harian keeps the id it was opened with on the board (startDaily), so its score fills that row in.
  lastResult = { ...result, roundId: result.roundId ?? uuid(), submit: { status: 'pending' } };
  const t = stats();
  t.played++;
  t.best = Math.max(t.best, result.points);
  t.bestStreak = Math.max(t.bestStreak, result.bestStreak ?? 0);
  storeSet(K.stats, t);
  if (result.daily) {
    const date = todayKL();
    storeSet(K.daily, { date, status: 'done', result });
    recordProgress({ date, status: 'done', won: true, score: result.points });
  }
  submitResult(lastResult);
}

function finish(reason, { navigate = true } = {}) {
  const s = session;
  if (!s) return;
  const r = s.r;
  end(r, reason);
  clearInterval(s.bonusClock);
  if ($('#dlg-leave').open) $('#dlg-leave').close();
  record(resultOf(r, secondsSince(s.startedAt), r.endReason));
  if (navigate) {
    playSound('end');
    appsWargaHaptic('notification', 'success');
  }
  stopRound();
  if (navigate) go('tamat', { replace: true });
}

function renderResult() {
  const r = lastResult;
  show('result');
  $('#res-title').textContent = r.daily ? 'Cabaran Harian' : r.accuracy === 100 && r.total === TICKETS ? 'Syif Sempurna!' : 'Syif Tamat';
  $('#res-detail').textContent = REASON[r.reason] ?? '';
  $('#res-level').textContent = `${LEVELS[r.level].name} · ${TYPES[r.type].name}`;
  $('#res-score').textContent = number(r.points);
  $('#res-accuracy').textContent = `${r.accuracy}%`;
  $('#res-streak').textContent = number(r.bestStreak);
  $('#res-avg').textContent = r.total ? `${r.avgSeconds.toFixed(1)} s` : '–';
  $('#res-types').replaceChildren(...r.byType.map((o) => {
    const row = h('div', 'sn-type-row');
    row.setAttribute('aria-label', `${o.name}: ${o.right} betul daripada ${o.total}`);
    const bar = h('span', 'sn-type-bar');
    const fill = h('i', o.pct >= 80 ? '' : o.pct >= 50 ? 'mid' : 'low');
    fill.style.width = `${o.pct}%`;
    bar.append(fill);
    row.append(h('b', null, o.name), bar, h('span', null, `${o.right}/${o.total}`));
    return row;
  }));
  // The wrong tickets, with why.
  const review = $('#res-review');
  review.hidden = !r.total;
  $('#res-review-title').textContent = r.missed.length ? `Semakan tiket (${r.missed.length} salah)` : 'Semakan tiket: tiada yang salah!';
  $('#res-review-list').replaceChildren(...r.missed.map((m) => {
    const li = h('li');
    li.append(h('b', null, m.prompt));
    const body = m.type === 'subnet' ? m.detail.join(' · ')
      : [...m.lines, m.type === 'firewall' ? `Paket: ${m.packetLine}` : m.note].filter(Boolean).join('\n');
    li.append(h('pre', 'sn-review-code', body));
    const ans = h('p', 'sn-review-ans');
    ans.append('Jawapan anda: ', h('span', 'was', m.choices[m.given] ?? 'tiada'), ' · Betul: ', h('span', 'is', m.choices[m.answer]));
    li.append(ans, h('p', 'sn-review-why', m.explain));
    return li;
  }));
  review.open = r.missed.length > 0 && r.missed.length <= 3;
  $('#res-time').textContent = `${r.right} betul daripada ${r.total} tiket · ${lb.formatDuration(r.seconds)}`;
  $('#res-again').textContent = r.daily ? 'Main Bebas' : 'Main Lagi';
  renderSubmit();
}

function renderSubmit() {
  if (!lastResult || document.body.dataset.screen !== 'result') return;
  const r = lastResult, box = $('#res-submit');
  box.replaceChildren();
  box.className = 'res-submit';
  const st = r.submit?.status ?? 'done';
  box.textContent = st === 'offline' ? 'Papan markah belum dikonfigurasi. Markah disimpan dalam peranti ini sahaja.'
    : st === 'sending' || st === 'pending' ? 'Menghantar markah…'
      : st === 'done' ? 'Markah direkodkan.'
        : st === 'dup' ? 'Markah Cabaran Harian anda sudah direkodkan hari ini.'
          : st === 'saved' ? 'Keputusan Cabaran Harian anda hari ini.'
            : `Gagal menghantar: ${r.submit.message}`;
  if (st === 'done' || st === 'dup') box.classList.add('ok');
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
    // Cabaran Harian goes with the daily mark and its own day, so the database takes only one a
    // player a day; the round's id makes a retry count once.
    await lb.recordRound({ game: GAME_ID, profile, points: r.points, seconds: r.seconds, daily: Boolean(r.daily),
      date: (r.daily && r.date) || todayKL(), roundId: r.roundId });
    r.submit = { status: 'done' };
  } catch (err) {
    r.submit = err.code === '23505' ? { status: 'dup' }
      : { status: 'error', message: err.code === '54000' ? 'Terlalu cepat. Tunggu sebentar.' : err.message };
  } finally {
    r.sending = false;
    if (lastResult === r) renderSubmit();
  }
}

// ---------- leaderboard ----------

function openBoard() { show('board'); board.open(); } // shared/board.js: always opens on Hari Ini

// ---------- wiring ----------

function onKey(e) {
  if (document.body.dataset.screen !== 'game' || !session || document.querySelector('dialog[open]')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (session.waiting && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return next(); }
  const t = currentTicket(session.r);
  if (!t || t.kind === 'wire') return; // ports and buttons, with Tab and Enter
  let i = ['1', '2', '3', '4'].indexOf(e.key);
  if (t.choices.length === 2 && e.key === 'ArrowLeft') i = 0; // DENY
  if (t.choices.length === 2 && e.key === 'ArrowRight') i = 1; // PERMIT
  if (i >= 0 && i < t.choices.length) { e.preventDefault(); choose(i); }
}

function init() {
  initFromArked();
  initTouchButtons();
  initAppsWarga();
  initProfile();
  // Cara Bermain from the game bar pauses the ticket (see pauseTicket).
  const help = () => {
    if ($('#dlg-help').open) return;
    pauseTicket();
    $('#dlg-help').showModal();
  };
  for (const dlg of ['#dlg-help', '#dlg-leave']) $(dlg).addEventListener('close', resumeTicket);
  initWirePorts();
  $('#btn-help').addEventListener('click', help);
  $('#btn-game-help').addEventListener('click', help);
  $('#help-close').addEventListener('click', () => $('#dlg-help').close());
  $('#btn-hub').addEventListener('click', backToArked);
  $('#btn-close-app').addEventListener('click', closeMiniApp);
  $('#btn-version').addEventListener('click', () => { $('#btn-version').disabled = true; toast('Memuat semula…'); hardReload(); });

  for (const b of document.querySelectorAll('.sn-pick [data-level]')) b.addEventListener('click', () => saveSetting('level', b.dataset.level));
  for (const b of document.querySelectorAll('.sn-pick [data-type]')) b.addEventListener('click', () => saveSetting('type', b.dataset.type));
  $('#set-sound').addEventListener('click', () => { saveSetting('sound', !settings().sound); unlockSound(); playSound('tap'); });
  $('#set-theme').addEventListener('click', () => saveSetting('terminal', !settings().terminal));

  $('#btn-daily').addEventListener('click', () => go('harian'));
  $('#btn-free').addEventListener('click', () => go('bebas'));
  $('#btn-board').addEventListener('click', () => go('papan'));
  $('#btn-quit').addEventListener('click', quitRound);
  $('#btn-next').addEventListener('click', next);
  $('#leave-stay').addEventListener('click', () => $('#dlg-leave').close());
  $('#leave-go').addEventListener('click', confirmLeaveDaily);
  $('#res-home').addEventListener('click', () => go(''));
  $('#res-again').addEventListener('click', () => go('bebas', { replace: true }));
  $('#res-board').addEventListener('click', () => go('papan'));
  $('#btn-board-back').addEventListener('click', () => go(''));
  document.addEventListener('keydown', onKey);

  window.addEventListener('hashchange', route);
  settleClosedDaily();
  if (!storeGet(K.seenHelp, false)) {
    storeSet(K.seenHelp, true);
    help();
  }
  route();
  requestAnimationFrame(() => notifyAppReady());
}

init();
