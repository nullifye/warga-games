import { openCamera, optionalOrientation } from './camera.js';
import { roundTypes } from './campaign.js';
import { createMini, demoDone, flashAt, miniInput, miniPrompt, tickMini } from './minigames.js';
import { backToArked, initFromArked } from '../shared/arked-link.js';
import { closeMiniApp, inAppsWarga, initAppsWarga, notifyAppReady } from '../shared/appswarga.js';
import { gameKey, readShared, syncShared, updateShared } from '../shared/shared-store.js';
import { createHunt, moveHunt } from './hunt.js';
import { mulberry32, shuffle } from '../shared/rng.js';
import { createBoard } from '../shared/board.js';
import { initProfile, loadProfile, withProfile } from '../shared/profile.js';
import { isBanned, showBanned } from '../shared/account.js';
import { dailyLevel, dailyRPC, dailyTicket, readDeviceBest, retryDaily, saveDeviceBest, sendDaily } from './daily.js';
import { advance, answer, available, campaignProgress, completeMini, createLevel, currentRound, land, launch, mainCount, missions, pose, quizQuestion, revealQuiz } from './missions.js';

const byId = id => document.getElementById(id);
const app = byId('app');
const stage = byId('stage');
const encounter = byId('encounter');
const key = gameKey(document.documentElement.dataset.game);
const fromArked = initFromArked();
let active;
let endingXR;
let xrSupported;
const ios = /iPhone|iPod|iPad/.test(navigator.userAgent);

let menuTab = 'campaign';
let dailySubmission;
let previewRequest = 0;
let deviceDaily = false;
const campaignSession = { used: new Set(), recoveries: new Map() };

const board = createBoard({
  root: byId('board'),
  subtitles: { daily: () => 'Rekod terbaik hari ini · waktu Malaysia', alltime: () => 'Jumlah rekod terbaik setiap hari' },
  fetchPlayers: (tab, playerId) => dailyRPC('top', { p_today: tab === 'daily', p_player_id: playerId ?? null }),
});

function readProgress() {
  return campaignProgress(readShared(key));
}

function collectionCount() {
  const main = missions.slice(0, mainCount).filter(({ id }) => caught.has(id)).length;
  return 'Utama ' + main + '/6 · Bonus ' + (caught.size - main) + '/2';
}

function mainComplete() {
  return missions.slice(0, mainCount).every(mission => rounds[mission.id] === mission.rounds.length);
}

let { rounds, caught } = readProgress();
let selected = missions.find(mission => rounds[mission.id] < mission.rounds.length) ?? missions.at(-1);

function mergeProgress() {
  const saved = readProgress();
  caught = new Set([...caught, ...saved.caught]);
  for (const mission of missions) rounds[mission.id] = Math.max(rounds[mission.id], saved.rounds[mission.id]);
  return saved;
}

function storeProgress() {
  updateShared(key, { collection: [...caught], quizRounds: { ...rounds }, lastPlayedAt: Date.now() });
}

function notice(message = '') {
  byId('notice').textContent = message;
  byId('notice').hidden = !message;
}

function showScreen(screen) {
  for (const id of ['home', 'collection', 'encounter', 'finish', 'daily-result', 'board']) byId(id).hidden = screen !== id;
}

function missionMenu() {
  byId('count').textContent = collectionCount();
  const daily = menuTab === 'daily';
  byId('tab-campaign').setAttribute('aria-pressed', String(!daily));
  byId('tab-daily').setAttribute('aria-pressed', String(daily));
  byId('daily-menu').hidden = !daily;
  byId('missions').hidden = daily;
  if (daily) {
    byId('mission-instruction').textContent = deviceDaily ? 'Rekod terbaik disimpan pada peranti ini.' :
      'Rekod ranking disimpan selepas tiga pusingan selesai.';
    return;
  }
  if (!available(selected, rounds)) selected = missions.find(mission =>
    available(mission, rounds) && rounds[mission.id] < mission.rounds.length) ?? missions[0];
  const list = byId('missions');
  list.replaceChildren();
  for (const [index, mission] of missions.entries()) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.className = 'mission';
    button.type = 'button';
    button.disabled = !available(mission, rounds);
    button.setAttribute('aria-pressed', String(selected === mission));
    const symbol = document.createElement('span');
    symbol.className = 'symbol';
    symbol.setAttribute('aria-hidden', 'true');
    symbol.textContent = mission.symbol;
    const title = document.createElement('span');
    const area = document.createElement('small');
    area.textContent = 'Level ' + (index + 1) + ' · ' + mission.area;
    title.append(area, mission.name);
    const status = document.createElement('small');
    const cleared = rounds[mission.id];
    status.textContent = button.disabled ? 'Terkunci' : cleared === mission.rounds.length ? 'Selesai' :
      cleared ? cleared + '/' + mission.rounds.length : '';
    button.append(symbol, title, status);
    button.addEventListener('click', () => {
      selected = mission;
      notice();
      missionMenu();
      list.children[missions.indexOf(mission)].firstElementChild.focus();
    });
    item.append(button);
    list.append(item);
  }
  const length = selected.rounds.length;
  const saved = rounds[selected.id];
  byId('mission-instruction').textContent = saved && saved < length ?
    'Sambung pusingan ' + (saved + 1) + ' daripada ' + length + '.' : length + ' pusingan kuiz dan tangkapan.';
}

function collection() {
  showScreen('collection');
  const list = byId('collection-cards');
  list.replaceChildren();
  for (const mission of missions) {
    const item = document.createElement('li');
    item.className = 'collection-card';
    const area = document.createElement('small');
    area.textContent = mission.area;
    const name = document.createElement('h3');
    const status = document.createElement('p');
    name.textContent = mission.symbol + ' ' + mission.name;
    status.textContent = caught.has(mission.id) ? 'Dalam koleksi' :
      available(mission, rounds) ? 'Belum ditangkap' :
        missions.indexOf(mission) >= mainCount ? 'Selesaikan enam level utama untuk membuka bonus.' :
          'Selesaikan level sebelumnya untuk membuka misi ini.';
    item.append(area, name, status);
    list.append(item);
  }
  byId('collection-title').focus();
}

async function previewDaily() {
  const request = ++previewRequest;
  const summary = byId('daily-summary');
  summary.textContent = 'Memuatkan misi Malaysia…';
  try {
    const ticket = await dailyTicket('today');
    const mascot = dailyLevel(ticket).mission;
    if (request !== previewRequest) return;
    deviceDaily = Boolean(ticket.deviceOnly);
    byId('open-board').hidden = deviceDaily;
    if (menuTab === 'daily') missionMenu();
    const best = deviceDaily ? readDeviceBest(ticket.date) : null;
    summary.textContent = ticket.date + ' · ' + mascot.name +
      (deviceDaily ? ' · Tanpa ranking' : '') +
      (best === null ? '' : ' · Rekod peranti ' + best + '/300');
  } catch (error) {
    if (request === previewRequest) summary.textContent = 'Misi belum dapat dimuatkan. Cuba semula dengan menekan Mula Misi Harian.';
  }
  const profile = loadProfile();
  if (!deviceDaily && profile?.playerId) retryDaily(profile.playerId);
}

function showMenuTab(tab) {
  menuTab = tab;
  menu();
  if (tab === 'daily') previewDaily();
}

function showBoard() {
  showScreen('board');
  board.open();
  byId('board-back').focus();
}

function syncProgress() {
  syncShared([key], () => {
    const saved = mergeProgress();
    if (caught.size > saved.caught.size || missions.some(({ id }) => rounds[id] > saved.rounds[id])) storeProgress();
    if (!byId('home').hidden) missionMenu();
    if (!byId('collection').hidden) collection();
  });
}

function teardown() {
  const game = active;
  if (!game) return endingXR;
  active = null;
  closeChallenge(game);
  clearInterval(game.trackingWatch);
  clearTimeout(game.startupWatch);
  game.stopSlam?.();
  game.camera?.abort();
  if (!game.xr) {
    game.scene?.stop();
    return endingXR;
  }
  game.xr.removeEventListener('end', game.onEnd);
  game.removeSpaceReset?.();
  game.xr.removeEventListener('select', game.onSelect);
  game.scene?.pause();
  const done = game.xr.end().catch(() => {}).finally(() => {
    game.scene?.stop();
    if (endingXR === done) endingXR = undefined;
  });
  endingXR = done;
  return done;
}

function menu(message = '', focus = true) {
  teardown();
  showScreen('home');
  notice(message);
  missionMenu();
  if (focus) byId('open-camera').focus();
}

function arFailure(message) {
  menu(message + ' Pilih Main dengan Kamera atau Main Tanpa Kamera.');
}

function arPolicy(mode) {
  if (!isSecureContext) return 'Akses kamera memerlukan halaman HTTPS.';
  const policy = document.permissionsPolicy ?? document.featurePolicy;
  if (window.top !== window && policy?.allowsFeature('camera') === false) {
    return 'Launcher menyekat kebenaran kamera dalam iframe.';
  }
  if (mode === 'xr' && window.top !== window && policy?.allowsFeature('xr-spatial-tracking') === false) {
    return 'Launcher menyekat xr-spatial-tracking dalam iframe.';
  }
  if ((mode === 'camera' || mode === 'slam') && !navigator.mediaDevices?.getUserMedia) return 'Akses kamera tidak tersedia dalam pelayar ini.';
  if (mode === 'xr' && (endingXR || !navigator.xr || xrSupported === false)) {
    return 'Pelayar atau peranti ini tidak menyokong WebXR immersive-ar dengan ARCore.';
  }
}

function trackingStatus(game, state, now) {
  if (active !== game) return;
  const label = byId('tracking-status');
  if (state === 'ready') game.trackedAt = now;
  const changed = game.tracking !== state;
  game.tracking = state;
  if (state !== 'ready') {
    game.pausedAt ??= now;
    byId('direction-hint').hidden = true;
    if (state === 'lost' && (changed || label.hidden) && performance.now() - game.pausedAt >= 450) {
      label.hidden = false;
      label.textContent = 'Halakan kembali ke kawasan tadi dan gerakkan telefon perlahan untuk sambung.';
    }
    return;
  }
  if (!changed) return;
  label.hidden = true;
  if (game.pausedAt === undefined) return;
  const delay = now - game.pausedAt;
  for (const key of ['motionAt', 'phaseAt', 'miniAt']) {
    if (Number.isFinite(game[key])) game[key] += delay;
  }
  for (const key of ['start', 'last']) {
    if (Number.isFinite(game.hunt[key])) game.hunt[key] += delay;
  }
  if (game.hunt.leg) game.hunt.leg.start += delay;
  game.pausedAt = undefined;
}

function showDirection(game, side) {
  if (active !== game) return;
  const hint = byId('direction-hint');
  const visible = side && game.level.phase === 'hunt';
  hint.hidden = !visible;
  if (!visible || hint.dataset.side === side && hint.dataset.sensor === String(game.mode !== 'offline')) return;
  hint.dataset.side = side;
  hint.dataset.sensor = String(game.mode !== 'offline');
  const [arrow, direction] = {
    left: ['←', 'ke kiri'], right: ['→', 'ke kanan'], up: ['↑', 'ke atas'], down: ['↓', 'ke bawah'],
  }[side];
  hint.textContent = arrow + ' ' + (game.mode === 'offline' || game.mode === 'camera' && !game.orientationActive ? 'Lihat ' : 'Pusing ') + direction;
}

function setMode(mode) {
  encounter.dataset.mode = mode;
  byId('mode').textContent = {
    xr: 'AR Ruang · WebXR', slam: 'AR Ruang · Prototaip Buku Ulat', camera: 'Mod Kamera Ringkas', offline: 'Tanpa Kamera',
  }[mode];
  byId('skip-ar').hidden = true;
  byId('tracking-status').hidden = mode === 'offline';
  byId('tracking-status').textContent = mode === 'offline' ? '' : mode === 'camera' ? 'Membuka kamera…' : 'Memuatkan AR…';
  byId('direction-hint').hidden = true;
  byId('direction-hint').removeAttribute('data-side');
  byId('look-tip').textContent = mode === 'offline' || mode === 'camera' ?
    'Seret untuk melihat sekeliling.' : 'Pusing telefon untuk mencari. Kekal di tempat.';
}

function instruction(text) {
  const output = byId('instruction');
  if (output.textContent !== text) output.textContent = text;
}

function updateRoundStatus(game) {
  const { mission, round } = game.level;
  const label = game.daily ? 'Misi Harian · ' + game.daily.ticket.date + (game.daily.ticket.deviceOnly ? ' · Tanpa ranking' : '') :
    'Level ' + (missions.indexOf(mission) + 1) + '/' + missions.length;
  byId('round-status').textContent = label + ' · Pusingan ' + (round + 1) + '/' + mission.rounds.length;
}

function huntMessage(game) {
  const hint = { projector: 'Baling ketika lampu projektor menyala.', umbrella: 'Baling ketika payung terbuka.',
    card: 'Baling ketika muka kad menghadap anda.', bus: 'Sasarkan bas di hentian sebelum ia memecut.' }[game.mission.id];
  instruction(hint ?? 'Cari dan ketik maskot untuk baling bola.');
}

function closeChallenge(game) {
  game.viewToken = null;
  game.challengeView?.dispose();
  game.challengeView = null;
  game.mini = null;
  for (const id of ['quiz', 'mini', 'finale']) byId(id).hidden = true;
}

async function showChallengeView(game, host, config, ready) {
  const token = {};
  game.viewToken = token;
  try {
    const { makeChallengeView } = await import('./challenge-view.js');
    if (active !== game || game.viewToken !== token) return;
    game.challengeView = makeChallengeView(byId(host), config);
  } catch {
    // Teks soalan dan butang kekal tersedia jika konteks grafik kedua tidak boleh dibuka.
  }
  if (active === game && game.viewToken === token) ready?.();
}

function applyChallengeResult(game, result) {
  closeChallenge(game);
  game.phaseAt = performance.now();
  if (result.hint || result.retry) {
    reroute(game);
    instruction('Maskot terlepas!');
    byId('feedback').textContent = result.hint ? 'Baling semula. Petunjuk: ' + result.hint :
      'Buru dan baling semula untuk mencuba lagi.';
    return;
  }
  if (!game.daily) {
    mergeProgress();
    rounds[game.mission.id] = Math.max(rounds[game.mission.id], result.captured);
    if (result.last) caught.add(game.mission.id);
    storeProgress();
  }
  if (!result.last) {
    game.rejoinFrom = game.motion;
    reroute(game);
  }
  const attempt = game.daily?.results[game.level.round];
  const points = attempt ? (attempt.throws === 1 && attempt.answers === 1 ? 100 : 80) : null;
  instruction('Bola terkunci · Tangkapan ' + result.captured + '/' + game.mission.rounds.length +
    (points ? ' · +' + points + ' mata' : ''));
  byId('feedback').textContent = '';
  if (!game.daily && game.mission.id === 'cap' && result.last) {
    byId('finale').hidden = false;
    showChallengeView(game, 'finale-stage', { finale: true });
  }
}

function showQuiz(game) {
  const { level } = game;
  const round = level.round;
  const question = quizQuestion(level);
  const title = byId('question');
  const answers = byId('answers');
  const sequence = byId('sequence');
  const showSequence = () => {
    sequence.textContent = 'Ketik ikut urutan · ' + level.answered + '/' + question.choices.length;
    for (const button of answers.children) {
      const index = Number(button.dataset.choice);
      button.disabled = index < level.answered;
      button.textContent = button.disabled ? (index + 1) + '. ' + question.choices[index] : question.choices[index];
    }
  };

  updateRoundStatus(game);
  title.textContent = question.question;
  byId('quiz-kind').textContent = level.campaign?.recovery?.question ? 'Kuiz pemulihan' : 'Jawab kuiz';
  const stage = byId('question-stage');
  stage.dataset.daily = String(Boolean(game.daily));
  if (game.daily) delete stage.dataset.paper;
  else stage.dataset.paper = String(['book', 'stamp'].includes(game.mission.id));
  sequence.hidden = !question.ordered;
  answers.replaceChildren();
  for (const choice of shuffle(question.choices.map((_, index) => index), game.daily ? mulberry32(game.daily.ticket.seed + round) : Math.random)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.dataset.choice = choice;
    button.textContent = question.choices[choice];
    button.addEventListener('click', () => {
      if (active !== game || game.pausedAt !== undefined || level.round !== round) return;
      const result = answer(level, choice);
      if (!result) return;
      if (level.phase === 'quiz') {
        if (question.ordered) showSequence();
        return;
      }
      if (game.daily) game.daily.results[round].answers++;
      if (result.retryMini) {
        closeChallenge(game);
        showMini(game);
      } else applyChallengeResult(game, result);
    });
    answers.append(button);
  }
  if (question.ordered) showSequence();
  byId('quiz').scrollTop = 0;
  byId('quiz').hidden = false;
  if (!game.daily) showChallengeView(game, 'question-stage', { theme: game.mission.id });
  title.focus({ preventScroll: true });
}

function refreshMini(game) {
  const mini = game.mini;
  const prompt = miniPrompt(mini);
  if (byId('mini-help').textContent !== prompt) byId('mini-help').textContent = prompt;
  for (const [index, button] of [...byId('mini-actions').children].entries()) {
    button.disabled = game.miniAt === null || (mini.kind === 'memory' && !demoDone(mini)) ||
      (mini.kind === 'files' && (index === 0 ? !!mini.open : !mini.open)) ||
      (mini.kind === 'badge' && index === 4 && mini.selected < 0);
    button.classList.toggle('flashing', mini.kind === 'memory' && flashAt(mini) === index + 1);
    if (mini.kind === 'files' && index > 0 && index < 5) button.setAttribute('aria-pressed', mini.selected.has(index - 1));
    if (mini.kind === 'badge' && index < 4) {
      button.setAttribute('aria-pressed', mini.selected === index);
      if (mini.flipped.has(index)) button.textContent = mini.cards[index];
    }
  }
  if (mini.kind === 'focus') byId('mini-projection').style.filter = 'blur(' + Math.abs(mini.focus - mini.target) * .66 + 'px)';
  game.challengeView?.draw();
}

function ringBell() {
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return;
  try {
    const audio = new Audio();
    const bell = audio.createOscillator();
    const gain = audio.createGain();
    bell.frequency.value = 760;
    gain.gain.setValueAtTime(.14, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .26);
    bell.connect(gain).connect(audio.destination);
    bell.start();
    bell.stop(audio.currentTime + .28);
    bell.addEventListener('ended', () => audio.close().catch(() => {}), { once: true });
  } catch { /* Isyarat hentian tetap boleh dibaca tanpa audio. */ }
}

function showMini(game) {
  const mini = createMini(roundTypes[game.mission.id][game.level.round], game.level.round);
  game.mini = mini;
  game.miniAt = null;
  byId('mini-title').textContent = mini.title;
  byId('mini-projection').hidden = mini.kind !== 'focus';
  const controls = byId('mini-actions');
  controls.dataset.kind = mini.kind;
  controls.replaceChildren();
  const resolve = passed => {
    if (passed !== undefined) applyChallengeResult(game, completeMini(game.level, passed));
  };
  const select = index => {
    if (active !== game || game.pausedAt !== undefined || game.mini !== mini || game.miniAt === null || game.level.phase !== 'mini') return;
    if (mini.kind === 'bell') ringBell();
    resolve(miniInput(mini, index));
    if (game.mini === mini) refreshMini(game);
  };
  for (const [index, option] of mini.options.entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = option;
    button.addEventListener('click', () => select(index));
    controls.append(button);
  }
  byId('mini').scrollTop = 0;
  byId('mini').hidden = false;
  game.resolveMini = resolve;
  refreshMini(game);
  showChallengeView(game, 'mini-stage', { mini, input: select }, () => { game.miniAt = performance.now(); });
  byId('mini-title').focus({ preventScroll: true });
}

function input(game, event) {
  if (active !== game || !game.ready || game.pausedAt !== undefined || game.level.phase !== 'hunt') return;
  const started = game.mode === 'xr' ? game.scene.throwXR(event) : game.scene.throwPointer(event);
  if (!started || !launch(game.level)) return;
  if (game.daily) (game.daily.results[game.level.round] ??= { throws: 0, answers: 0 }).throws++;
  game.phaseAt = performance.now();
  byId('feedback').textContent = '';
  instruction('Bola dibaling…');
}

function reroute(game) {
  // Sambung dari tempat tangkapan dan pilih arah baharu selepas maskot muncul semula.
  game.hunt.home = { x: game.motion.x, z: game.motion.z, id: game.motion.pad };
  game.hunt.leg = null;
}

function animateHunt(game, now) {
  const { level } = game;
  game.motion = moveHunt(game.hunt, now, { capture: true, config: currentRound(level).capture, round: level.round });
  game.scene.animate(pose(level, game.motion, (now - game.motionAt) / 1000));
}

async function uploadDaily() {
  const score = dailySubmission;
  byId('daily-retry-send').hidden = true;
  byId('daily-save').textContent = 'Menghantar keputusan…';
  try {
    const result = await sendDaily(score);
    if (score !== dailySubmission) return;
    byId('daily-save').textContent = 'Rekod ' + result.date + ': ' + result.best + '/300 · Keseluruhan: ' + result.total;
  } catch {
    if (score !== dailySubmission) return;
    byId('daily-save').textContent = 'Keputusan belum diterima pelayan.';
    byId('daily-retry-send').hidden = false;
  }
}

function dailyReward(game) {
  const { profile, results, ticket } = game.daily;
  const points = results.reduce((total, row) => total + (row.throws === 1 && row.answers === 1 ? 100 : 80), 0);
  teardown();
  showScreen('daily-result');
  byId('daily-score').textContent = ticket.date + ' · ' + points + '/300 mata';
  byId('daily-title').focus();
  byId('daily-board').hidden = Boolean(ticket.deviceOnly);
  if (ticket.deviceOnly) {
    dailySubmission = null;
    byId('daily-retry-send').hidden = true;
    const best = saveDeviceBest(ticket.date, points);
    byId('daily-save').textContent = best === null
      ? 'Tanpa ranking · Pelayar tidak dapat menyimpan rekod peranti.'
      : 'Tanpa ranking · Rekod terbaik pada peranti ini: ' + best + '/300';
    return;
  }
  dailySubmission = {
    p_attempt_id: ticket.attempt_id, p_player_id: profile.playerId, p_rounds: results,
    p_nickname: profile.nickname, p_user_type: profile.userType, p_campus: profile.campus,
  };
  uploadDaily();
}

function nextMission(mission) {
  return missions.slice(missions.indexOf(mission) + 1).find(next =>
    available(next, rounds) && rounds[next.id] < next.rounds.length);
}

function reward(game) {
  if (game.daily) return dailyReward(game);
  if ((missions.indexOf(game.mission) < mainCount && mainComplete() &&
      game.savedAtStart < game.mission.rounds.length) || caught.size === missions.length) {
    selected = nextMission(game.mission) ?? game.mission;
    teardown();
    showScreen('finish');
    byId('finish-title').textContent = caught.size === missions.length ? 'Koleksi Warga lengkap!' : 'Kempen utama selesai!';
    byId('finish-count').textContent = collectionCount();
    byId('finish-title').focus();
    return;
  }
  byId('reward-symbol').textContent = game.mission.symbol;
  byId('reward-title').textContent = game.mission.name + ' ditangkap!';
  byId('reward-text').textContent = collectionCount();
  byId('next-level').hidden = !nextMission(game.mission);
  byId('reward').hidden = false;
  byId('reward-title').focus({ preventScroll: true });
}

function run(game) {
  game.scene.loop(now => {
    if (active !== game) return;
    const { level } = game;
    if (!game.ready) {
      game.ready = true;
      game.motionAt = now;
      huntMessage(game);
    }
    const elapsed = Math.max(0, (now - game.phaseAt) / 1000);
    switch (level.phase) {
      case 'hunt':
        animateHunt(game, now);
        break;
      case 'flight': {
        animateHunt(game, now);
        const outcome = game.scene.fly(elapsed);
        if (!outcome) break;
        land(level, outcome === 'hit');
        game.phaseAt = now;
        if (outcome === 'hit') {
          instruction('Kena! Bola sedang menyedut maskot…');
        } else {
          huntMessage(game);
          byId('feedback').textContent = 'Bola tersasar. Cuba baling lagi.';
        }
        break;
      }
      case 'intake':
        game.scene.intake(Math.min(1, elapsed / 1.25));
        if (elapsed >= 1.25) {
          revealQuiz(level);
          if (level.phase === 'mini') showMini(game);
          else showQuiz(game);
        }
        break;
      case 'mini':
        if (game.miniAt !== null) {
          game.resolveMini(tickMini(game.mini, Math.max(0, now - game.miniAt)));
          if (game.mini) refreshMini(game);
        }
        break;
      case 'escape':
      case 'locked': {
        const escaped = level.phase === 'escape';
        if (escaped || game.rejoinFrom) animateHunt(game, now);
        const progress = Math.min(1, elapsed / .84);
        game.scene.resolveBall(progress, escaped);
        if (!byId('finale').hidden) {
          game.challengeView?.draw(elapsed * 1000);
          if (elapsed < 1.95) break;
          closeChallenge(game);
        }
        if (progress < 1 || (game.rejoinFrom && elapsed < 1.5 &&
          Math.hypot(game.motion.x - game.rejoinFrom.x, game.motion.z - game.rejoinFrom.z) < .22)) break;
        game.rejoinFrom = null;
        advance(level);
        if (level.phase === 'complete') reward(game);
        else {
          game.scene.resetBall();
          updateRoundStatus(game);
          huntMessage(game);
        }
        break;
      }
    }
  }, side => showDirection(game, side), (state, now) => trackingStatus(game, state, now),
    stage => arStage(game, stage));
}

function arStage(game, stage) {
  if (active !== game || Object.hasOwn(game.arTimes, stage)) return;
  const elapsed = Math.round(performance.now() - game.arStarted);
  game.arTimes[stage] = elapsed;
  if (new URLSearchParams(location.search).get('ar-test') === '1') {
    console.info('[Jejak Warga AR]', game.mode, stage, elapsed + ' ms');
  }
  const label = byId('tracking-status');
  if (game.mode === 'camera') {
    if (stage === 'cameraFirstFrame') label.textContent = 'Menyediakan maskot…';
    if (stage === 'mascotVisible') label.hidden = true;
    return;
  }
  if (stage === 'engineReady' && !Object.hasOwn(game.arTimes, 'cameraActive')) {
    label.textContent = 'Membuka kamera…';
    instruction('Benarkan akses kamera jika diminta.');
  }
  if (stage === 'cameraActive') {
    label.textContent = 'Menstabilkan penjejakan ruang…';
    byId('skip-ar').hidden = false;
    instruction('Gerakkan telefon perlahan untuk mula.');
  }
  if (stage === 'anchorPlaced') {
    byId('skip-ar').hidden = true;
    clearTimeout(game.startupWatch);
    game.trackingWatch = setInterval(() => {
      if (active === game && performance.now() - game.trackedAt > 30000) {
        arFailure('Penjejakan ruang belum pulih.');
      }
    }, 1000);
    return;
  }
  if (stage !== 'engineReady' && stage !== 'cameraActive') return;
  clearTimeout(game.startupWatch);
  game.startupWatch = setTimeout(() => {
    if (active !== game) return;
    if (!game.scene && ('sessionOpened' in game.arTimes || 'cameraActive' in game.arTimes)) {
      arFailure('Model 3D belum sedia. Semak sambungan dan cuba lagi.');
      return;
    }
    if (stage === 'cameraActive' && game.mode === 'slam') {
      const times = game.arTimes;
      if (!('slamOrientation' in times)) {
        arFailure('Safari belum menghantar bacaan orientasi. Semak izin Gerakan & Orientasi dan buka dalam Safari.');
      } else if (!('poseAvailable' in times) && (!('slamFrame' in times) || 'slamNormal' in times)) {
        arFailure('Kamera Safari aktif, tetapi enjin belum menghantar kedudukan AR yang lengkap.');
      } else {
        arFailure('Penjejakan iPhone belum stabil. Cuba permukaan bercorak dalam cahaya terang dan alih telefon sedikit ke sisi.');
      }
      return;
    }
    arFailure({
      engineReady: 'Kamera belum aktif. Semak izin kamera.',
      cameraActive: 'Kamera aktif tetapi penjejakan ruang belum sedia.',
    }[stage]);
  }, stage === 'engineReady' ? 25000 : stage === 'cameraActive' && game.mode === 'slam' ? 20000 : 12000);
}

function requestAR() {
  return navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['local', 'dom-overlay'],
    domOverlay: { root: app },
  });
}

async function start(mode, level, daily) {
  if (active) return;
  if (!daily) {
    const replay = rounds[selected.id] === selected.rounds.length;
    level ??= createLevel(selected, rounds, replay ? undefined : campaignSession);
    if (!available(level.mission, rounds)) return;
  }
  const game = { mode, level, daily };
  active = game;
  showScreen('encounter');
  byId('reward').hidden = true;
  byId('quiz').hidden = true;
  byId('feedback').textContent = '';
  byId('round-status').textContent = daily ? 'Misi Harian' : '';
  instruction(mode === 'offline' ? 'Menyediakan permainan…' :
    mode === 'camera' ? 'Benarkan akses kamera jika diminta.' : 'Memuatkan AR…');
  setMode(mode);
  if (mode !== 'offline') {
    game.arTimes = {};
    game.arStarted = performance.now();
    game.startupWatch = setTimeout(() => {
      if (active !== game) return;
      if (mode === 'camera') {
        arFailure('cameraFirstFrame' in game.arTimes ? 'Maskot belum sedia.' : 'Video kamera belum memaparkan bingkai.');
      } else arFailure('Enjin AR belum sedia. Semak sambungan dan izin peranti.');
    }, 25000);
  }
  try {
    let videoReady;
    if (mode === 'camera') {
      game.camera = new AbortController();
      const { signal } = game.camera;
      byId('skip-ar').hidden = false;
      optionalOrientation(signal, (event, angle) => {
        if (active !== game || !game.ready) return;
        game.scene.orient(event, angle);
        if (game.orientationActive) return;
        game.orientationActive = true;
        delete byId('direction-hint').dataset.side;
        byId('look-tip').textContent = 'Pusing telefon atau seret untuk melihat sekeliling.';
      });
      videoReady = openCamera(stage, signal, name => arStage(game, name), () => {
        if (active === game) arFailure('Suapan kamera terputus.');
      });
      videoReady.catch(error => {
        if (active !== game) return;
        const denied = ['NotAllowedError', 'SecurityError'].includes(error.name);
        arFailure(denied ? 'Akses kamera ditolak. Semak izin kamera pelayar.' : 'Kamera atau video tidak dapat dimulakan.');
      });
    }
    if (mode === 'slam' && typeof window.DeviceOrientationEvent?.requestPermission === 'function') {
      // Safari needs this call in the user's tap, before imports or camera startup.
      const permission = await window.DeviceOrientationEvent.requestPermission();
      if (active !== game) return;
      if (permission !== 'granted') {
        arFailure('Izin sensor gerakan untuk SLAM ditolak.');
        return;
      }
    }
    const sceneModule = import('./scene.js').then(module => {
      if (mode !== 'offline') arStage(game, 'sceneModuleReady');
      return module;
    });
    // A permission prompt or daily ticket may still be pending when the import settles.
    sceneModule.catch(() => {});
    const startCameraSLAM = () => import('./slam.js').then(({ startSlam }) => {
      if (active !== game) return;
      game.stopSlam = startSlam(stage, frame => {
        if (game.scene) game.scene.setSlamFrame(frame);
        else game.pendingSlamFrame = frame;
      }, error => {
        if (active === game) arFailure(error.message);
      }, name => arStage(game, name));
    }).catch(() => {
      if (active === game) arFailure('Enjin SLAM tidak dapat dimuatkan.');
    });
    if (mode === 'slam' && !daily) startCameraSLAM();

    let xrSession;
    if (mode === 'xr') {
      // requestSession mesti bermula dalam tap. Model boleh dibina sementara izin diminta.
      arStage(game, 'engineReady');
      xrSession = requestAR().then(async session => {
        if (active !== game) {
          await session.end();
          return;
        }
        game.xr = session;
        arStage(game, 'sessionOpened');
        game.onEnd = () => {
          session.removeEventListener('select', game.onSelect);
          // Lepaskan framebuffer XR sebelum melupuskan scene.
          setTimeout(() => {
            if (active !== game) return;
            game.xr = null;
            game.removeSpaceReset?.();
            arFailure('Sesi AR berakhir.');
          }, 0);
        };
        game.onSelect = event => input(game, event);
        session.addEventListener('end', game.onEnd, { once: true });
        session.addEventListener('select', game.onSelect);
        return session;
      });
      xrSession.catch(error => {
        if (active === game) {
          const denied = ['NotAllowedError', 'SecurityError'].includes(error.name);
          arFailure(denied ? 'Akses kamera atau penjejakan ruang ditolak.' : 'Sesi WebXR tidak dapat dimulakan.');
        }
      });
    }
    if (daily) {
      try {
        daily.ticket ??= await daily.request;
        game.level ??= dailyLevel(daily.ticket);
      } catch (error) {
        if (active === game) menu('Misi Harian tidak dapat dimulakan. ' + error.message);
        return;
      }
    }
    if (active !== game) return;
    game.mission = game.level.mission;
    game.savedAtStart = rounds[game.mission.id];
    game.hunt = createHunt(game.mission.id, daily ? mulberry32(daily.ticket.seed) : Math.random);
    updateRoundStatus(game);
    if (mode === 'slam' && game.mission.id !== 'book') {
      arFailure('Prototaip iPhone tersedia untuk Buku Ulat. Pilih Buku Ulat atau main misi ini tanpa kamera.');
      return;
    }
    if (mode === 'slam' && daily) startCameraSLAM();
    const { createScene } = await sceneModule;
    if (active !== game) return;
    if (mode !== 'offline') arStage(game, 'modelBuildStart');
    game.scene = createScene(stage, game.mission.id, mode);
    if (mode !== 'offline') arStage(game, 'modelReady');
    if (game.pendingSlamFrame) {
      game.scene.setSlamFrame(game.pendingSlamFrame);
      delete game.pendingSlamFrame;
    }
    if (xrSession) {
      const session = await xrSession;
      if (active !== game) return;
      const space = await game.scene.startXR(session);
      if (active !== game) return;
      const reset = () => arFailure('Titik rujukan AR berubah.');
      space.addEventListener('reset', reset, { once: true });
      game.removeSpaceReset = () => space.removeEventListener('reset', reset);
    }
    if (videoReady) {
      await videoReady;
      if (active !== game) return;
      clearTimeout(game.startupWatch);
      byId('skip-ar').hidden = true;
    }
    run(game);
  } catch (error) {
    if (active !== game) return;
    if (mode === 'offline') {
      menu('Scene 3D tidak dapat dimulakan. Semak sokongan WebGL dan cuba lagi.');
    } else if (!game.scene) {
      arFailure('Model 3D tidak dapat dimuatkan. Semak sambungan atau sokongan WebGL.');
    } else {
      const denied = ['NotAllowedError', 'SecurityError'].includes(error.name);
      arFailure(denied ? 'Akses kamera atau penjejakan ruang ditolak.' :
        mode === 'xr' ? 'Sesi WebXR dengan penjejakan ruang tidak tersedia.' : 'Sesi SLAM tidak dapat dimulakan.');
    }
  }
}

app.addEventListener('beforexrselect', event => {
  if (event.target.closest?.('button, .challenge, #reward')) event.preventDefault();
});
stage.addEventListener('pointerdown', event => {
  event.stopPropagation();
  const game = active;
  if (!game?.ready || game.mode === 'xr' || !event.isPrimary || event.button !== 0) return;
  game.gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  stage.setPointerCapture(event.pointerId);
});
stage.addEventListener('pointermove', event => {
  const game = active;
  const gesture = game?.gesture;
  if (gesture?.id !== event.pointerId) return;
  const dx = event.clientX - gesture.x;
  const dy = event.clientY - gesture.y;
  if (!gesture.moved && Math.hypot(dx, dy) < 10) return;
  gesture.moved = true;
  gesture.x = event.clientX;
  gesture.y = event.clientY;
  if (game.mode === 'offline' || game.mode === 'camera') game.scene.look(dx, dy);
});
stage.addEventListener('pointerup', event => {
  const game = active;
  const gesture = game?.gesture;
  if (gesture?.id !== event.pointerId) return;
  game.gesture = null;
  if (!gesture.moved && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 10) input(game, event);
});
for (const type of ['pointercancel', 'lostpointercapture']) {
  stage.addEventListener(type, event => {
    if (active?.gesture?.id === event.pointerId) active.gesture = null;
  });
}
function startFromMenu(mode) {
  if (active) return;
  let profile;
  if (menuTab === 'daily') {
    if (isBanned()) return showBanned();
    profile = loadProfile();
    if (!deviceDaily && !profile?.playerId) {
      notice('Sediakan profil Arked Warga, kemudian tekan Mula Misi Harian.');
      withProfile(() => {});
      return;
    }
  }
  const blocked = mode === 'offline' ? null : arPolicy(mode);
  if (blocked) return arFailure(blocked);
  if (mode === 'slam' && menuTab === 'campaign' && selected.id !== 'book') {
    return arFailure('Prototaip iPhone tersedia untuk Buku Ulat. Pilih Buku Ulat atau main misi ini tanpa kamera.');
  }
  let daily;
  if (menuTab === 'daily') {
    const request = dailyTicket(profile ? 'open' : 'today', profile ? { p_player_id: profile.playerId } : {})
      .then(ticket => {
        if (!profile && !ticket.deviceOnly) throw new Error('Sediakan profil Arked Warga untuk ranking.');
        return ticket;
      });
    request.catch(() => {});
    daily = { profile, request, results: [] };
  }
  start(mode, undefined, daily);
}
byId('open-camera').addEventListener('click', () => startFromMenu('camera'));
byId('open-spatial').addEventListener('click', () => startFromMenu(ios ? 'slam' : 'xr'));
byId('no-camera').addEventListener('click', () => startFromMenu('offline'));
byId('tab-campaign').addEventListener('click', () => showMenuTab('campaign'));
byId('tab-daily').addEventListener('click', () => showMenuTab('daily'));
byId('open-board').addEventListener('click', showBoard);
byId('daily-board').addEventListener('click', showBoard);
byId('board-back').addEventListener('click', () => showMenuTab('daily'));
byId('daily-retry').addEventListener('click', () => showMenuTab('daily'));
byId('daily-retry-send').addEventListener('click', uploadDaily);
byId('stop').addEventListener('click', () => menu());
byId('skip-ar').addEventListener('click', async () => {
  const game = active;
  if (!game || game.mode === 'offline' || game.ready) return;
  byId('skip-ar').hidden = true;
  const ending = teardown();
  await ending;
  if (!active && !encounter.hidden) start('offline', game.level, game.daily);
});
byId('open-collection').addEventListener('click', collection);
byId('collection-back').addEventListener('click', () => menu());
byId('reward-collection').addEventListener('click', () => {
  teardown();
  collection();
});
byId('next-level').addEventListener('click', () => {
  const next = nextMission(active?.mission);
  if (next) selected = next;
  menu();
});
byId('finish-collection').addEventListener('click', collection);
byId('finish-menu').addEventListener('click', () => menu());
byId('exit').addEventListener('click', () => {
  teardown();
  if (fromArked) backToArked();
  else closeMiniApp();
});

function updateExit() {
  byId('exit').hidden = !fromArked && !inAppsWarga();
  byId('exit').textContent = fromArked ? '‹ Arked Warga' : 'Tutup';
}

function suspend() {
  if (active || !encounter.hidden) menu('', false);
}

window.addEventListener('pagehide', suspend);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (active?.ready && active.mode !== 'xr') suspend();
  } else syncProgress();
});
window.addEventListener('storage', event => {
  if (event.key !== key) return;
  mergeProgress();
  if (!byId('home').hidden) missionMenu();
});
window.addEventListener('appswargaReady', updateExit, { once: true });
if (!ios) navigator.xr?.isSessionSupported?.('immersive-ar').then(supported => { xrSupported = supported; }, () => { xrSupported = false; });
initAppsWarga();
initProfile();
updateExit();
missionMenu();
syncProgress();
notifyAppReady();
