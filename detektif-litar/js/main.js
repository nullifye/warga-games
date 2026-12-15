// Detektif Litar: screens, Cabaran Harian and Main Bebas, the case (the plan of dark rooms, the
// suspects' cards, the notebook, the safe and the accusation), the four puzzles, results and the
// board. The rules and generators are pure (rules.js, case.js, puzzles.js); this file draws them.
import {
  LEVELS, DAILY, MIN_CASE_S, SAFE_TRIES, ROOMS, newRound, dailySeed, nextRoom, checkRoom, litCount, toggleOut, trySafe,
  scoreParts, accuse, end, summary,
} from './rules.js';
import { JACKETS, KINDS } from './case.js';
import {
  DX, DY, powered, turnTile, evalLogic, cycleGate, EXTS, ruleNow, patch, unpatch, probe, replacePart, solved,
} from './puzzles.js';
import { setMuted, unlockSound, play as playSound } from './sound.js';
import { initAppsWarga, appsWargaHaptic, closeMiniApp, notifyAppReady } from '../../shared/appswarga.js';
import { initTouchButtons } from '../../shared/touch-buttons.js';
import { initFromArked, backToArked } from '../../shared/arked-link.js';
import { initProfile, loadProfile, withProfile } from '../../shared/profile.js';
import { gameKey, readShared, writeShared } from '../../shared/shared-store.js';
import { todayKL, randomSeed } from '../../shared/rng.js';
import { uuid } from '../../shared/uuid.js';
import { iconSvg } from '../../shared/icons.js';
import * as lb from '../../shared/leaderboard.js';
import { createBoard } from '../../shared/board.js';
import { hardReload } from '../../shared/reload.js';

const GAME_ID = 'detektif-litar';
const board = createBoard({ game: GAME_ID }); // Papan Markah (shared/board.js)
const PROGRESS_KEY = gameKey(GAME_ID);
const SCREENS = ['home', 'game', 'result', 'board'];
const K = { stats: 'dl.stats', settings: 'dl.settings', daily: 'dl.daily', seenHelp: 'dl.seenHelp' };
const ROOM_ICON = { tiles: 'laju', logic: 'kamera', phone: 'phone', repair: 'kunci' };
const CORD = ['#ef4444', '#3b82f6', '#22c55e', '#e879f9'];
// Each suspect's drawn look (case.js PEOPLE: look): skin, hair or tudung colour, style.
const LOOKS = [
  ['#8d5524', '#1a1a1a', 'beard'], ['#e0ac69', '#7c3aed', 'tudung'], ['#e0ac69', '#1a1a1a', 'short'], ['#f5d0a9', '#1a1a1a', 'long'],
  ['#c68642', '#d1d5db', 'short'], ['#d9a066', '#0ea5e9', 'tudung'], ['#8d5524', '#1a1a1a', 'short'], ['#c68642', '#db2777', 'tudung'],
  ['#d9a066', '#2b1a0e', 'beard'], ['#e0ac69', '#16a34a', 'tudung'],
];
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const number = (n) => Number(n).toLocaleString('ms-MY');

function storeGet(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function storeSet(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* unavailable */ } }

let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

function settings() {
  const s = { level: 'mudah', sound: true, ...storeGet(K.settings, {}) };
  if (!LEVELS[s.level]) s.level = 'mudah';
  return s;
}
const stats = () => ({ played: 0, best: 0, solved: 0, streak: 0, bestStreak: 0, ...storeGet(K.stats, {}) });
const todaysDaily = () => { const d = storeGet(K.daily, null); return d?.date === todayKL() ? d : null; };

/** session: { r, startedAt, view, dial, pick, sel } — null when no case is open. */
let session = null;
let lastResult = null;

// ---------- a suspect, drawn ----------

function avatar(p) {
  const [skin, hair, style] = LOOKS[p.look % LOOKS.length];
  const jacket = JACKETS[p.jacket];
  const top = style === 'tudung'
    ? `<path d="M11 24c0-9 6-15 13-15s13 6 13 15v6H11z" fill="${hair}"/>`
    : `<path d="M15 20c0-7 4-11 9-11s9 4 9 11c-2-4-5-5-9-5s-7 1-9 5z" fill="${hair}"/>${style === 'long' ? `<path d="M15 18h3v12h-3zM30 18h3v12h-3z" fill="${hair}"/>` : ''}`;
  const beard = style === 'beard' ? `<path d="M17 22c1 6 4 8 7 8s6-2 7-8c-2 2-4 3-7 3s-5-1-7-3z" fill="${hair}"/>` : '';
  return `<svg class="dl-face" viewBox="0 0 48 48" aria-hidden="true">
    <path d="M7 48c0-10 7-16 17-16s17 6 17 16z" fill="${jacket}" stroke="#94a3b8" stroke-opacity="0.5"/><path d="M21 32h6l-3 6z" fill="#f8fafc"/>
    ${style === 'tudung' ? top : ''}<ellipse cx="24" cy="21" rx="8.5" ry="9.5" fill="${skin}"/>${style === 'tudung' ? '' : top}${beard}
    <circle cx="21" cy="21" r="1.1" fill="#1f2937"/><circle cx="27" cy="21" r="1.1" fill="#1f2937"/></svg>`;
}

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
  // The phone's Back during Cabaran Harian: stay on the case and ask first (one try a day).
  if (session?.r.daily && !session.r.over && !session.leaving) {
    history.pushState({ up: true }, '', '#/harian');
    return askLeaveDaily();
  }
  leaveRound();
  if (name === 'tamat' && lastResult) return renderResult();
  if (name === 'papan') return openBoard();
  if (name) history.replaceState({ ...(history.state ?? {}), up: false }, '', '#/');
  renderHome();
}

// ---------- home ----------

function renderSettings() {
  const s = settings();
  setMuted(!s.sound);
  for (const b of $$('.dl-pick [data-level]')) b.setAttribute('aria-pressed', String(b.dataset.level === s.level));
  $('#level-hint').textContent = LEVELS[s.level].hint;
  $('#set-sound').setAttribute('aria-checked', String(s.sound));
  $('#set-sound-hint').textContent = s.sound ? 'Kesan bunyi' : 'Senyap';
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
    $('#daily-status').textContent = 'Sudah dimainkan hari ini (pada peranti lain). Kes baharu esok!';
    $('#btn-daily').textContent = 'Papan Markah';
  } else if (d?.status === 'done') {
    $('#daily-status').textContent = `${d.result.right ? 'Kes selesai' : 'Kes gagal'}: ${number(d.result.points)} mata. Kes baharu esok!`;
    $('#btn-daily').textContent = 'Keputusan';
  } else {
    $('#daily-status').textContent = 'Kes yang sama untuk semua pemain hari ini. Satu cubaan.';
    $('#btn-daily').textContent = 'Main';
  }
  const t = stats();
  $('#st-best').textContent = number(t.best);
  $('#st-solved').textContent = number(t.solved);
  $('#st-streak').textContent = number(t.bestStreak);
}

/** Tells Arked Warga what was played (arked.game.detektif-litar): when, and today's Cabaran Harian. */
function recordProgress(daily) {
  const prev = readShared(PROGRESS_KEY);
  const keep = prev?.daily?.date === todayKL() ? prev.daily : null;
  writeShared(PROGRESS_KEY, { lastPlayedAt: Date.now(), daily: daily === undefined ? keep : daily });
}

// ---------- starting a case ----------

let opening = false; // today's Cabaran Harian being opened on the board (openDaily)

/**
 * Cabaran Harian: opened on the board first (lb.openDaily), so the day's one try is taken from the
 * first look at the case, not from when its score is sent. Played already: to the board instead.
 */
async function startDaily() {
  const d = todaysDaily();
  if (d?.status === 'done') {
    if (!d.result) return go('papan', { replace: true });
    lastResult = { ...d.result, submit: { status: 'saved' } };
    return go('tamat', { replace: true });
  }
  if (opening) return;
  unlockSound();
  const date = todayKL();
  const roundId = d?.roundId ?? uuid();
  if (!d) storeSet(K.daily, { date, status: 'opening', roundId });
  opening = true;
  const btn = $('#btn-daily');
  btn.disabled = true;
  btn.textContent = 'Membuka…';
  const opened = await lb.openDaily({ game: GAME_ID, profile: loadProfile(), date, roundId });
  opening = false;
  btn.disabled = false;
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
  r.date = date;
  r.roundId = roundId;
  startRound(r);
  // Points come only from an accusation, so a case cut off before one counts as 0 (settleClosedDaily).
  // No result kept while it plays: it would carry the culprit and the safe's code.
  storeSet(K.daily, { date, status: 'playing', roundId });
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
  recordProgress();
  startRound(newRound({ level: settings().level, seed: randomSeed() }));
}

function startRound(r) {
  unlockSound();
  session = { r, startedAt: Date.now(), view: 'plan', dial: [1, 1, 1], pick: null, sel: null };
  show('game');
  $('#game-mode').textContent = r.daily ? 'Cabaran Harian' : LEVELS[r.level].name;
  renderPlan();
}

/** Leaving: Cabaran Harian counts as played (0 without an accusation); Main Bebas just goes. */
function leaveRound() {
  const s = session;
  if (!s) return;
  if (s.r.daily && !s.r.over) finish('quit', { navigate: false });
  session = null;
}

function quitRound() {
  if (session?.view !== 'plan' && !session?.r.over) return renderPlan();
  if (session?.r.daily && !session.r.over) return askLeaveDaily();
  go('');
}

function askLeaveDaily() {
  if (!$('#dlg-leave').open) $('#dlg-leave').showModal();
}

function confirmLeaveDaily() {
  $('#dlg-leave').close();
  if (!session) return;
  session.leaving = true;
  go('');
}

// ---------- the plan ----------

function renderPlan() {
  const s = session, r = s.r;
  s.view = 'plan';
  $('#dl-panel').hidden = true;
  $('#dl-plan').hidden = false;
  const next = nextRoom(r), lit = litCount(r);
  const preview = lit ? scoreParts(r, true).points : 0;
  $('#dl-plan').innerHTML = `
    <p class="dl-case">Pukul 9:40 malam, bekalan elektrik pejabat terputus. Bila lampu kembali, <b>${r.item}</b> hilang dari Bilik CEO. Tiga orang masih dalam bangunan. Hidupkan semula bilik untuk mencari petunjuk.</p>
    <p class="dl-feed">${iconSvg('laju')} Kuasa mengalir: ${r.rooms.map((m) => m.name).join(' → ')}</p>
    <div class="dl-plan">
      ${r.rooms.map((m, i) => {
        const st = r.lit[i] ? 'lit' : i === next ? 'ready' : 'locked';
        return `<button type="button" class="dl-room ${st}" data-room="${i}" ${r.lit[i] ? 'aria-disabled="true"' : ''}>
          <span class="dl-room-ico">${iconSvg(r.lit[i] ? 'laju' : i === next ? ROOM_ICON[m.kind] : 'lock')}</span>
          <small>Bilik ${i + 1}</small><b>${m.name}</b>
          <small>${r.lit[i] ? 'Bercahaya' : i === next ? KINDS[m.kind].job : 'Gelap'}</small></button>`;
      }).join('')}
      <button type="button" class="dl-room dl-safe ${r.safeOpen ? 'open' : ''}" id="dl-safe" ${lit && !r.safeOpen && r.safeTries ? '' : 'disabled'}>
        <span class="dl-room-ico">${iconSvg(r.safeOpen ? 'key' : 'lock')}</span>
        <b>Peti Besi CEO <span class="dl-opt">pilihan, +30%</span></b>
        <small>${r.safeOpen ? 'Terbuka!' : !lit ? 'Perlukan petunjuk dahulu' : r.safeTries ? `Kod 3 digit · ${r.safeTries} cubaan lagi` : 'Terkunci kekal'}</small></button>
    </div>
    <div class="dl-sus">${r.people.map((p, i) => `<button type="button" class="dl-card ${r.out.includes(i) ? 'out' : ''}" data-sus="${i}" aria-pressed="${r.out.includes(i)}">
      ${avatar(p)}<b>${p.name}</b><small>${p.role}</small>
      <span><i style="background:${JACKETS[p.jacket]}"></i>jaket ${p.jacket}</span><span>${p.shoes}</span><span>suka ${p.drink}</span></button>`).join('')}</div>
    <p class="dl-hint">Ketik suspek untuk pangkah: nota anda sendiri.</p>
    <ol class="dl-notes">${r.rooms.filter((m, i) => r.lit[i]).map((m) => `<li>${m.text}</li>`).join('')}</ol>
    <button type="button" class="btn btn-gold btn-wide" id="btn-accuse" ${lit ? '' : 'disabled'}>${lit ? `Tuduh · ${number(preview)} mata jika betul` : 'Tuduh (hidupkan satu bilik dahulu)'}</button>`;
  for (const b of $$('[data-room]')) b.addEventListener('click', () => openRoom(+b.dataset.room));
  for (const b of $$('[data-sus]')) b.addEventListener('click', () => { toggleOut(r, +b.dataset.sus); playSound('tap'); renderPlan(); });
  $('#dl-safe').addEventListener('click', renderSafe);
  $('#btn-accuse').addEventListener('click', renderAccuse);
}

function openPanel(view, html) {
  session.view = view;
  $('#dl-plan').hidden = true;
  const p = $('#dl-panel');
  p.hidden = false;
  p.innerHTML = html;
  window.scrollTo(0, 0);
  return p;
}
const back = (label = 'Kembali ke pelan') => `<button type="button" class="btn btn-ghost btn-wide dl-back">${label}</button>`;
function wireBack() { for (const b of $$('.dl-back')) b.addEventListener('click', renderPlan); }

function openRoom(i) {
  const r = session.r;
  if (r.lit[i]) return;
  if (i !== nextRoom(r)) return toast(`Kuasa belum sampai. Hidupkan ${r.rooms[nextRoom(r)].name} dahulu.`);
  const room = r.rooms[i];
  const intro = {
    tiles: 'Ketik jubin untuk pusing. Alirkan kuasa dari sumber ke <b>setiap</b> jubin.',
    logic: `Ketik get untuk tukar (${room.P.names?.join(' → ')}) sehingga lampu kunci betul untuk <b>setiap</b> baris. Ketik baris untuk lihat isyaratnya.`,
    phone: 'Ketik sambungan di kiri, kemudian talian di kanan. Ikut <b>semua</b> nota operator. Ketik bicu berkabel untuk cabut.',
    repair: 'Satu komponen rosak (litar terbuka). Ketik <b>titik uji</b> untuk ukur voltan, kemudian ketik komponen yang rosak untuk <b>ganti</b>. Voltan hilang selepas komponen yang rosak.',
  }[room.kind];
  openPanel('room', `<h2 class="dl-title">${iconSvg(ROOM_ICON[room.kind])} ${room.name}: ${KINDS[room.kind].job.toLowerCase()}</h2>
    <p class="dl-sub">${intro}</p><div class="dl-puzzle" id="dl-puzzle"></div>
    <p class="dl-meta"><span id="dl-count"></span><span>Sasaran: ${room.P.par} tindakan</span></p>
    <div id="dl-foot">${back()}</div>`);
  wireBack();
  ({ tiles: drawTiles, logic: drawLogic, phone: drawPhone, repair: drawRepair })[room.kind](i);
}

/** After each action in room i: counts, and once it is solved, the light and its clue. */
function acted(i) {
  const r = session.r, room = r.rooms[i];
  $('#dl-count').textContent = `Tindakan: ${room.P.taps}`;
  if (!checkRoom(r, i)) return playSound('tap');
  playSound('lit');
  appsWargaHaptic('notification', 'success');
  $('#dl-panel').classList.add('lit');
  $('#dl-foot').innerHTML = `<div class="dl-clue"><b>${room.name} bercahaya!</b><br>${room.text}</div>
    <button type="button" class="btn btn-primary btn-wide dl-back">Simpan dalam buku nota</button>`;
  wireBack();
  setTimeout(() => $('#dl-panel').classList.remove('lit'), 900);
  $('#dl-foot').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
const done = (i) => session.r.lit[i];

function drawTiles(i) {
  const P = session.r.rooms[i].P, n = P.n;
  const grid = document.createElement('div');
  grid.className = 'dl-tiles';
  grid.style.gridTemplateColumns = `repeat(${n}, 1fr)`;
  P.base.forEach((m, k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `dl-tile${k === P.src ? ' src' : ''}`;
    b.setAttribute('aria-label', `Jubin baris ${Math.floor(k / n) + 1}, lajur ${(k % n) + 1}`);
    const arms = [0, 1, 2, 3].filter((d) => m & (1 << d)).map((d) => `<line x1="50" y1="50" x2="${50 + DX[d] * 50}" y2="${50 + DY[d] * 50}"/>`).join('');
    b.innerHTML = `<svg viewBox="0 0 100 100" style="transform:rotate(${P.turns[k] * 90}deg)">${arms}<circle cx="50" cy="50" r="12"/></svg>`;
    b.addEventListener('click', () => {
      if (done(i)) return;
      turnTile(P, k);
      b.firstChild.style.transform = `rotate(${P.turns[k] * 90}deg)`;
      paint();
      acted(i);
    });
    grid.append(b);
  });
  $('#dl-puzzle').append(grid);
  function paint() {
    const on = powered(P);
    [...grid.children].forEach((b, k) => b.classList.toggle('on', on.has(k)));
  }
  paint();
  $('#dl-count').textContent = `Tindakan: ${P.taps}`;
}

function drawLogic(i) {
  const P = session.r.rooms[i].P;
  let sel = 0;
  draw();
  function draw() {
    const inp = P.rows[sel].inp, v = evalLogic(P.gates, inp), w = (b) => `w${b}`;
    const G = [[140, 55], [140, 145], [250, 100]];
    let ok = 0;
    const rows = P.rows.map((row, k) => {
      const now = evalLogic(P.gates, row.inp).out, good = now === row.want;
      ok += good;
      return `<tr class="${k === sel ? 'sel' : ''}" data-row="${k}"><td>${row.inp.join('</td><td>')}</td><td>${row.want ? 'NYALA' : 'PADAM'}</td><td>${now ? 'NYALA' : 'PADAM'}</td><td class="${good ? 'ok' : 'bad'}">${good ? '✓' : '✗'}</td></tr>`;
    }).join('');
    $('#dl-puzzle').innerHTML = `<svg class="dl-logic" viewBox="0 0 360 200" role="img" aria-label="Litar kunci: tiga get">
      <line class="${w(inp[0])}" x1="40" y1="40" x2="116" y2="45"/><line class="${w(inp[1])}" x1="40" y1="100" x2="116" y2="65"/>
      <line class="${w(inp[1])}" x1="40" y1="100" x2="116" y2="135"/><line class="${w(inp[2])}" x1="40" y1="160" x2="116" y2="155"/>
      <line class="${w(v.x)}" x1="164" y1="55" x2="226" y2="90"/><line class="${w(v.y)}" x1="164" y1="145" x2="226" y2="110"/>
      <line class="${w(v.out)}" x1="274" y1="100" x2="315" y2="100"/>
      ${['A', 'B', 'C'].map((l, k) => `<text class="lbl" x="8" y="${40 + k * 60}">${l}=${inp[k]}</text>`).join('')}
      ${G.map(([x, y], k) => `<g class="gate" data-g="${k}" role="button" tabindex="0" aria-label="Get ${k + 1}: ${P.gates[k]}"><rect x="${x - 26}" y="${y - 17}" width="52" height="34" rx="7"/><text x="${x}" y="${y}">${P.gates[k]}</text></g>`).join('')}
      <circle cx="332" cy="100" r="14" class="${v.out ? 'bulb on' : 'bulb'}"/><text class="lbl small" x="316" y="134">kunci</text></svg>
      <table class="dl-table"><tr><th>A</th><th>B</th><th>C</th><th>Mesti</th><th>Sekarang</th><th></th></tr>${rows}</table>
      <p class="dl-meta"><span>Baris betul: ${ok}/${P.rows.length}</span></p>`;
    for (const g of $$('.gate')) {
      const tap = () => { if (done(i)) return; cycleGate(P, +g.dataset.g); draw(); acted(i); };
      g.addEventListener('click', tap);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } });
    }
    for (const tr of $$('[data-row]')) tr.addEventListener('click', () => { sel = +tr.dataset.row; draw(); });
    $('#dl-count').textContent = `Tindakan: ${P.taps}`;
  }
}

function drawPhone(i) {
  const P = session.r.rooms[i].P, n = P.n;
  let pick = null;
  $('#dl-puzzle').innerHTML = `<div class="dl-board" id="dl-board"><svg id="dl-cords"></svg><div class="dl-cols">
      <div class="dl-col">${EXTS.slice(0, n).map((e, k) => `<button type="button" class="dl-jack" data-ext="${k}" style="--c:${CORD[k]}"><span class="hole"></span>${e}</button>`).join('')}</div>
      <div class="dl-col right">${Array.from({ length: n }, (_, l) => `<button type="button" class="dl-jack" data-line="${l}"><span class="hole"></span>Talian ${l + 1}</button>`).join('')}</div>
    </div></div><ul class="dl-rules" id="dl-rules"></ul>`;
  for (const b of $$('[data-ext]')) b.addEventListener('click', () => {
    if (done(i)) return;
    const e = +b.dataset.ext;
    if (P.cords[e] != null) { unpatch(P, e); pick = null; } else pick = pick === e ? null : e;
    draw();
    acted(i);
  });
  for (const b of $$('[data-line]')) b.addEventListener('click', () => {
    if (done(i)) return;
    const l = +b.dataset.line, owner = P.cords.indexOf(l);
    if (pick != null) { patch(P, pick, l); pick = null; } else if (owner >= 0) unpatch(P, owner);
    draw();
    acted(i);
  });
  draw();
  function draw() {
    const box = $('#dl-board').getBoundingClientRect();
    const mid = (el) => { const h = el.querySelector('.hole').getBoundingClientRect(); return [h.x + h.width / 2 - box.x, h.y + h.height / 2 - box.y]; };
    for (const b of $$('[data-ext]')) { const e = +b.dataset.ext; b.classList.toggle('sel', pick === e); b.classList.toggle('used', P.cords[e] != null); }
    for (const b of $$('[data-line]')) { const o = P.cords.indexOf(+b.dataset.line); b.classList.toggle('used', o >= 0); b.style.setProperty('--c', CORD[o] ?? 'transparent'); }
    $('#dl-cords').innerHTML = P.cords.map((l, e) => {
      if (l == null) return '';
      const [x1, y1] = mid($(`[data-ext="${e}"]`)), [x2, y2] = mid($(`[data-line="${l}"]`));
      return `<path d="M${x1} ${y1} C${x1 + 60} ${y1 + 40} ${x2 - 60} ${y2 + 40} ${x2} ${y2}" stroke="${CORD[e]}"/>`;
    }).join('');
    $('#dl-rules').innerHTML = P.rules.map((rule) => {
      const v = ruleNow(rule, P.cords);
      return `<li><span>${rule.text}</span><b class="${v === true ? 'ok' : v === false ? 'bad' : 'dim'}">${v === true ? '✓' : v === false ? '✗' : '…'}</b></li>`;
    }).join('');
    $('#dl-count').textContent = `Tindakan: ${P.taps}`;
  }
}

function drawRepair(i) {
  const P = session.r.rooms[i].P, n = P.parts.length;
  let note = '';
  draw();
  function draw() {
    const fixed = solved(P);
    let html = `<div class="dl-cap">Bateri 5 V</div>`;
    for (let k = 0; k <= n; k++) {
      const v = P.probes[k];
      html += `<div class="dl-pt"><button type="button" data-pt="${k}">titik uji ${k + 1}</button><span class="v ${v == null ? '' : v || fixed ? 'hi' : 'lo'}">${v == null ? '' : fixed ? '5 V' : `${v} V`}</span></div>`;
      if (k < n) {
        const swapped = P.replaced.includes(k);
        html += `<div class="dl-comp ${fixed ? 'live' : ''}"><button type="button" data-part="${k}" class="${swapped && k !== P.broken ? 'good' : ''}">${P.parts[k]}${swapped ? (k === P.broken ? ' (baharu)' : ' (elok)') : ''}</button></div>`;
      }
    }
    html += `<div class="dl-cap">${iconSvg('kamera')} ${fixed ? 'Kamera hidup' : 'Kamera mati'}</div><p class="dl-note" role="status">${note}</p>`;
    $('#dl-puzzle').innerHTML = `<div class="dl-chain">${html}</div>`;
    for (const b of $$('[data-pt]')) b.addEventListener('click', () => { if (done(i)) return; probe(P, +b.dataset.pt); note = ''; draw(); acted(i); });
    for (const b of $$('[data-part]')) b.addEventListener('click', () => {
      const k = +b.dataset.part;
      if (done(i) || P.replaced.includes(k)) return;
      note = replacePart(P, k) ? '' : `${P.parts[k]} diganti, tapi kamera masih mati: yang lama elok.`;
      draw();
      acted(i);
    });
    $('#dl-count').textContent = `Tindakan: ${P.taps}`;
  }
}

// ---------- the safe ----------

function renderSafe() {
  const s = session, r = s.r;
  if (r.safeOpen || !r.safeTries || !litCount(r)) return;
  openPanel('safe', `<h2 class="dl-title">${iconSvg('lock')} Peti Besi CEO</h2>
    <p class="dl-sub">Pilihan: buka untuk +30% markah. Kod pada pelekat di pintunya: baca butiran penceroboh daripada petunjuk. Salah ${SAFE_TRIES} kali, ia terkunci kekal.</p>
    <div class="dl-clue">${r.safe.rules.map((t) => `<div>${t}</div>`).join('')}</div>
    <div class="dl-dials">${s.dial.map((d, k) => `<button type="button" class="dl-dial" data-dial="${k}" aria-label="Digit ${k + 1}: ${d}">${d}</button>`).join('')}</div>
    <p class="dl-hint">Ketik digit untuk tukar (1–4).</p>
    <button type="button" class="btn btn-primary btn-wide" id="btn-try">Cuba kod (${r.safeTries} cubaan lagi)</button>
    <p class="dl-note" id="dl-safe-msg" role="status"></p>${back()}`);
  wireBack();
  for (const b of $$('[data-dial]')) b.addEventListener('click', () => {
    const k = +b.dataset.dial;
    s.dial[k] = (s.dial[k] % 4) + 1;
    b.textContent = s.dial[k];
    b.setAttribute('aria-label', `Digit ${k + 1}: ${s.dial[k]}`);
    playSound('tap');
  });
  $('#btn-try').addEventListener('click', () => {
    const got = trySafe(r, s.dial);
    if (got === 'open') {
      playSound('open');
      appsWargaHaptic('notification', 'success');
      openPanel('safe', `<h2 class="dl-title">${iconSvg('key')} Peti terbuka! +30%</h2>
        <div class="dl-clue">Di dalamnya: gambar CCTV yang dicetak. Mukanya kabur, tetapi ia mengesahkan petunjuk anda.</div>${back()}`);
      return wireBack();
    }
    playSound('wrong');
    appsWargaHaptic('notification', 'error');
    $('#btn-try').textContent = `Cuba kod (${r.safeTries} cubaan lagi)`;
    $('#btn-try').disabled = !r.safeTries;
    $('#dl-safe-msg').textContent = r.safeTries ? `Salah. ${r.safeTries} cubaan lagi.` : 'Terkunci kekal.';
  });
}

// ---------- the accusation ----------

function renderAccuse() {
  const s = session, r = s.r;
  if (!litCount(r)) return;
  const dark = ROOMS - litCount(r);
  s.pick = null;
  openPanel('accuse', `<h2 class="dl-title">Tuduh siapa?</h2>
    <p class="dl-sub">Satu tuduhan sahaja. ${dark ? `Masih ${dark} bilik gelap: tuduh sekarang untuk bonus, tetapi petunjuk mungkin belum cukup.` : 'Semua bilik sudah bercahaya.'}</p>
    <div class="dl-sus">${r.people.map((p, i) => `<button type="button" class="dl-card ${r.out.includes(i) ? 'out' : ''}" data-acc="${i}" aria-pressed="false">${avatar(p)}<b>${p.name}</b><small>${p.role}</small></button>`).join('')}</div>
    <button type="button" class="btn btn-gold btn-wide" id="btn-confirm" disabled>Pilih suspek</button>${back('Belum pasti, kembali')}`);
  wireBack();
  for (const b of $$('[data-acc]')) b.addEventListener('click', () => {
    s.pick = +b.dataset.acc;
    for (const c of $$('[data-acc]')) c.setAttribute('aria-pressed', String(c === b));
    $('#btn-confirm').disabled = false;
    $('#btn-confirm').textContent = `Tuduh ${r.people[s.pick].name}`;
    playSound('tap');
  });
  $('#btn-confirm').addEventListener('click', () => {
    if (s.pick == null) return;
    // The board bounds the points a second (rules.MAX_PER_SECOND): no verdict within MIN_CASE_S.
    if (Date.now() - s.startedAt < MIN_CASE_S * 1000) return toast('Sebentar, periksa dahulu.');
    const got = accuse(r, s.pick);
    if (got) finish(got.right ? 'right' : 'wrong');
  });
}

// ---------- the end of a case ----------

const REASON = {
  right: 'Tuduhan anda betul.',
  wrong: 'Tuduhan anda salah.',
  quit: 'Anda keluar sebelum menuduh sesiapa.',
  closed: 'Permainan ditutup sebelum tuduhan. Cubaan hari ini dikira 0.',
};

// Whole seconds, rounded up: rounded down, a fast case's points a second could look higher than
// any real case's and be turned away by the board (MAX_PER_SECOND).
const secondsSince = (t) => Math.min(86400, Math.max(1, Math.ceil((Date.now() - t) / 1000)));

/** What the result screen and the board need from a case. */
function resultOf(r, seconds, reason) {
  const people = r.people.map((p) => p.name);
  return { ...summary(r), people, item: r.item, code: r.safe.code, seconds, level: r.level, daily: r.daily,
    date: r.daily ? r.date ?? null : null, roundId: r.roundId ?? null, reason };
}

/** Keeps a finished case: stats, today's Cabaran Harian, Arked Warga's progress, the board. */
function record(result) {
  lastResult = { ...result, roundId: result.roundId ?? uuid(), submit: { status: 'pending' } };
  const t = stats();
  t.played++;
  t.best = Math.max(t.best, result.points);
  if (result.right) { t.solved++; t.streak++; } else t.streak = 0;
  t.bestStreak = Math.max(t.bestStreak, t.streak);
  storeSet(K.stats, t);
  if (result.daily) {
    const date = result.date ?? todayKL();
    storeSet(K.daily, { date, status: 'done', result });
    recordProgress({ date, status: 'done', won: Boolean(result.right), score: result.points });
  }
  submitResult(lastResult);
}

function finish(reason, { navigate = true } = {}) {
  const s = session;
  if (!s) return;
  end(s.r, reason);
  if ($('#dlg-leave').open) $('#dlg-leave').close();
  record(resultOf(s.r, secondsSince(s.startedAt), s.r.endReason));
  if (navigate) {
    playSound(reason === 'right' ? 'right' : 'lose');
    appsWargaHaptic('notification', reason === 'right' ? 'success' : 'error');
  }
  session = null;
  if (navigate) go('tamat', { replace: true });
}

function renderResult() {
  const r = lastResult;
  show('result');
  const culprit = r.people[r.culprit];
  $('#res-title').textContent = r.right ? 'Kes Selesai!' : r.daily && r.reason !== 'wrong' && r.reason !== 'right' ? 'Cabaran Harian' : 'Kes Gagal';
  $('#res-detail').textContent = `${REASON[r.reason] ?? ''} ${r.right ? `${culprit} yang mengambil ${r.item}.`
    : r.accused != null ? `${r.people[r.accused]} tidak bersalah. Penceroboh sebenar: ${culprit}.` : `Penceroboh: ${culprit}.`}`;
  $('#res-level').textContent = r.daily ? `Cabaran Harian · ${LEVELS[r.level].name}` : LEVELS[r.level].name;
  $('#res-score').textContent = number(r.points);
  const p = r.parts;
  $('#res-parts').innerHTML = r.right ? [
    ['Asas', p.base], ['Bilik gelap', p.dark], ['Peti besi', p.safe], ['Tindakan lebihan', -p.penalty],
  ].filter(([, v], k) => k === 0 || v).map(([k, v]) => `<div><dt>${k}</dt><dd>${v > 0 && k !== 'Asas' ? '+' : ''}${number(v)}</dd></div>`).join('') : '';
  $('#res-rooms').innerHTML = r.rooms.map((m) => `<li class="${m.lit ? '' : 'dark'}"><b>${m.name}${m.lit ? '' : ' (gelap)'}</b> ${m.text} <em>Bukan ${r.people[m.rules]}.</em></li>`).join('');
  $('#res-code').textContent = `Kod peti besi: ${r.code.join(' ')}${r.safeOpen ? ' (dibuka)' : ''}`;
  $('#res-time').textContent = `${r.lit}/${ROOMS} bilik bercahaya · ${lb.formatDuration(r.seconds)}`;
  $('#res-again').textContent = r.daily ? 'Main Bebas' : 'Kes Baharu';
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
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-link';
    retry.textContent = 'Cuba semula';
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

function openBoard() { show('board'); board.open(); }

// ---------- wiring ----------

function init() {
  initFromArked();
  initTouchButtons();
  initAppsWarga();
  initProfile();
  const help = () => { if (!$('#dlg-help').open) $('#dlg-help').showModal(); };
  $('#btn-help').addEventListener('click', help);
  $('#btn-game-help').addEventListener('click', help);
  $('#help-close').addEventListener('click', () => $('#dlg-help').close());
  $('#btn-hub').addEventListener('click', backToArked);
  $('#btn-close-app').addEventListener('click', closeMiniApp);
  $('#btn-version').addEventListener('click', () => { $('#btn-version').disabled = true; toast('Memuat semula…'); hardReload(); });
  for (const b of $$('.dl-pick [data-level]')) b.addEventListener('click', () => saveSetting('level', b.dataset.level));
  $('#set-sound').addEventListener('click', () => { saveSetting('sound', !settings().sound); unlockSound(); playSound('tap'); });
  $('#btn-daily').addEventListener('click', () => go('harian'));
  $('#btn-free').addEventListener('click', () => go('bebas'));
  $('#btn-board').addEventListener('click', () => go('papan'));
  $('#btn-quit').addEventListener('click', quitRound);
  $('#leave-stay').addEventListener('click', () => $('#dlg-leave').close());
  $('#leave-go').addEventListener('click', confirmLeaveDaily);
  $('#res-home').addEventListener('click', () => go(''));
  $('#res-again').addEventListener('click', () => go('bebas', { replace: true }));
  $('#res-board').addEventListener('click', () => go('papan'));
  $('#btn-board-back').addEventListener('click', () => go(''));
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
