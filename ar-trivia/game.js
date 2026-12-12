import { backToArked, initFromArked } from '../shared/arked-link.js';
import { closeMiniApp, inAppsWarga, initAppsWarga, notifyAppReady } from '../shared/appswarga.js';
import { gameKey, readShared, syncShared, updateShared } from '../shared/shared-store.js';
import { createHunt, moveHunt } from './hunt.js';
import { mulberry32, shuffle } from '../shared/rng.js';
import { createBoard } from '../shared/board.js';
import { initProfile, loadProfile, withProfile } from '../shared/profile.js';
import { isBanned, showBanned } from '../shared/account.js';
import { dailyLevel, dailyRPC, dailyUnavailable, retryDaily, sendDaily } from './daily.js';
import { advance, answer, available, campaignProgress, createLevel, currentRound, land, launch, mainCount, missions, pose, revealQuiz } from './missions.js';

const byId = id => document.getElementById(id);
const app = byId('app');
const stage = byId('stage');
const encounter = byId('encounter');
const key = gameKey(document.documentElement.dataset.game);
const fromArked = initFromArked();
let active;
let endingXR;
let xrSupported;

let menuTab = 'campaign';
let dailySubmission;
let previewRequest = 0;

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
  byId('open-camera').textContent = daily ? 'Mula Misi Harian' : 'Mula Level';
  if (daily) {
    byId('mission-instruction').textContent = 'Rekod ranking disimpan selepas tiga pusingan selesai.';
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
    const ticket = await dailyRPC('today');
    const mascot = dailyLevel(ticket).mission;
    if (request === previewRequest) summary.textContent = ticket.date + ' · ' + mascot.name;
  } catch (error) {
    if (request === previewRequest) summary.textContent = error.code === 'PGRST202' ? dailyUnavailable :
      'Misi belum dapat dimuatkan. Cuba semula dengan menekan Mula Misi Harian.';
  }
  const profile = loadProfile();
  if (profile?.playerId) retryDaily(profile.playerId);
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

function stopStream(stream) {
  stream?.getTracks().forEach(track => track.stop());
}

function teardown() {
  const game = active;
  if (!game) return endingXR;
  active = null;
  game.orientationListener && removeEventListener('deviceorientation', game.orientationListener);
  stopStream(game.stream);
  if (game.video) {
    game.video.srcObject = null;
    game.video.remove();
  }
  if (!game.xr) {
    game.scene?.stop();
    return endingXR;
  }
  game.xr.removeEventListener('end', game.onEnd);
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

function cameraMessage(error) {
  if (!isSecureContext) return 'Kamera perlukan HTTPS. Anda boleh terus main tanpa kamera.';
  const policy = document.permissionsPolicy ?? document.featurePolicy;
  if (window.top !== window && policy?.allowsFeature('camera') === false) {
    return 'Hos yang membenamkan permainan ini menyekat kamera. Anda boleh terus main tanpa kamera.';
  }
  if (['NotAllowedError', 'SecurityError'].includes(error?.name)) {
    return 'Akses kamera ditolak. Semak izin dalam pelayar atau main tanpa kamera.';
  }
  return 'Kamera tidak tersedia. Anda boleh terus main tanpa kamera.';
}

async function startCamera(game) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera tidak tersedia');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 }, height: { ideal: 720 } },
  });
  if (active !== game) {
    stopStream(stream);
    return;
  }
  game.stream = stream;
  const video = document.createElement('video');
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.setAttribute('autoplay', '');
  video.muted = true;
  video.srcObject = stream;
  game.video = video;
  stage.prepend(video);
  await video.play();
  const cameraTrack = stream.getVideoTracks()[0];
  cameraTrack?.addEventListener('ended', () => {
    if (active === game) menu('Sambungan kamera terputus. Cuba semula atau main tanpa kamera.');
  }, { once: true });
}

function watchOrientation(game) {
  if (game.orientationListener) return;
  game.orientationListener = event => {
    if (active !== game || ![event.alpha, event.beta, event.gamma].every(Number.isFinite)) return;
    game.scene.orient(event);
    if (!game.sensor) {
      game.sensor = true;
      byId('look-tip').textContent = 'Pusing telefon untuk mencari. Kekal di tempat.';
    }
  };
  addEventListener('deviceorientation', game.orientationListener);
}

function requestOrientation(prompt) {
  const sensor = window.DeviceOrientationEvent;
  if (!sensor) return Promise.resolve(false);
  if (typeof sensor.requestPermission !== 'function') return Promise.resolve(true);
  if (!prompt) return Promise.resolve(false);
  // Safari memerlukan panggilan dalam tindakan pengguna, sebelum menunggu kamera atau GL.
  try {
    return sensor.requestPermission().then(result => result === 'granted', () => false);
  } catch {
    return Promise.resolve(false);
  }
}

function showDirection(game, side) {
  if (active !== game) return;
  const hint = byId('direction-hint');
  const visible = side && game.level.phase === 'hunt';
  hint.hidden = !visible;
  if (!visible || hint.dataset.side === side && hint.dataset.sensor === String(Boolean(game.sensor))) return;
  hint.dataset.side = side;
  hint.dataset.sensor = String(Boolean(game.sensor));
  const [arrow, direction] = {
    left: ['←', 'ke kiri'], right: ['→', 'ke kanan'], up: ['↑', 'ke atas'], down: ['↓', 'ke bawah'],
  }[side];
  hint.textContent = arrow + ' ' + (game.mode === 'xr' || game.sensor ? 'Pusing ' : 'Lihat ') + direction;
}

function setMode(mode) {
  encounter.dataset.mode = mode;
  byId('mode').textContent = {
    xr: 'AR Permukaan', camera: 'Mod Kamera · tindihan 3D', offline: 'Tanpa Kamera',
  }[mode];
  byId('switch-camera').hidden = mode !== 'xr';
  byId('direction-hint').hidden = true;
  byId('direction-hint').removeAttribute('data-side');
  byId('look-tip').textContent = mode === 'xr' ? 'Pusing telefon untuk mencari. Kekal di tempat.' : 'Seret ruang 3D untuk melihat sekeliling.';
}

function instruction(text) {
  const output = byId('instruction');
  if (output.textContent !== text) output.textContent = text;
}

function updateRoundStatus(game) {
  const { mission, round } = game.level;
  const label = game.daily ? 'Misi Harian · ' + game.daily.ticket.date :
    'Level ' + (missions.indexOf(mission) + 1) + '/' + missions.length;
  byId('round-status').textContent = label + ' · Pusingan ' + (round + 1) + '/' + mission.rounds.length;
}

function huntMessage(game) {
  const hint = { projector: 'Baling ketika lampu projektor menyala.', umbrella: 'Baling ketika payung terbuka.',
    card: 'Baling ketika muka kad menghadap anda.', bus: 'Sasarkan bas di hentian sebelum ia memecut.' }[game.mission.id];
  instruction(hint ?? 'Cari dan ketik maskot untuk baling bola.');
  byId('switch-camera').hidden = game.mode !== 'xr';
}

function showQuiz(game) {
  const { level } = game;
  const round = level.round;
  const question = currentRound(level);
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
  sequence.hidden = !question.ordered;
  answers.replaceChildren();
  for (const choice of shuffle(question.choices.map((_, index) => index), game.daily ? mulberry32(game.daily.ticket.seed + round) : Math.random)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.dataset.choice = choice;
    button.textContent = question.choices[choice];
    button.addEventListener('click', () => {
      if (active !== game || level.round !== round) return;
      const result = answer(level, choice);
      if (!result) return;
      if (level.phase === 'quiz') {
        if (question.ordered) showSequence();
        return;
      }
      byId('quiz').hidden = true;
      game.phaseAt = performance.now();
      if (game.daily) game.daily.results[round].answers++;
      if (result.hint) {
        reroute(game);
        instruction('Maskot terlepas! Baling semula untuk soalan yang sama.');
        byId('feedback').textContent = 'Baling semula untuk soalan yang sama. Petunjuk: ' + result.hint;
      } else {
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
        const attempt = game.daily?.results[round];
        const points = attempt ? (attempt.throws === 1 && attempt.answers === 1 ? 100 : 80) : null;
        instruction('Bola terkunci · Tangkapan ' + result.captured + '/' + game.mission.rounds.length +
          (points ? ' · +' + points + ' mata' : ''));
        byId('feedback').textContent = '';
      }
    });
    answers.append(button);
  }
  if (question.ordered) showSequence();
  byId('quiz').scrollTop = 0;
  byId('quiz').hidden = false;
  title.focus({ preventScroll: true });
}

function input(game, event) {
  if (active !== game || !game.ready || game.level.phase !== 'hunt') return;
  const started = game.mode === 'xr' ? game.scene.throwXR(event) : game.scene.throwPointer(event);
  if (!started || !launch(game.level)) return;
  if (game.daily) (game.daily.results[game.level.round] ??= { throws: 0, answers: 0 }).throws++;
  game.phaseAt = performance.now();
  byId('feedback').textContent = '';
  byId('switch-camera').hidden = true;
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
  dailySubmission = {
    p_attempt_id: ticket.attempt_id, p_player_id: profile.playerId, p_rounds: results,
    p_nickname: profile.nickname, p_user_type: profile.userType, p_campus: profile.campus,
  };
  const points = results.reduce((total, row) => total + (row.throws === 1 && row.answers === 1 ? 100 : 80), 0);
  teardown();
  showScreen('daily-result');
  byId('daily-score').textContent = ticket.date + ' · ' + points + '/300 mata';
  byId('daily-title').focus();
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
          showQuiz(game);
        }
        break;
      case 'escape':
      case 'locked': {
        const escaped = level.phase === 'escape';
        if (escaped || game.rejoinFrom) animateHunt(game, now);
        const progress = Math.min(1, elapsed / .84);
        game.scene.resolveBall(progress, escaped);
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
  }, side => showDirection(game, side));
}

function requestAR() {
  return navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test', 'dom-overlay'],
    domOverlay: { root: app },
  });
}

async function start(mode, level, orientationAccess, daily) {
  if (active) return;
  if (!daily) {
    level ??= createLevel(selected, rounds);
    if (!available(level.mission, rounds)) return;
  }
  const game = { mode, level, daily };
  active = game;
  showScreen('encounter');
  byId('reward').hidden = true;
  byId('quiz').hidden = true;
  byId('feedback').textContent = '';
  byId('round-status').textContent = daily ? 'Misi Harian' : '';
  instruction('Menyediakan permainan…');
  setMode(mode);
  let cameraReady;
  try {
    if (mode === 'xr') {
      // Panggil requestSession terus daripada tap, sebelum import Three.js.
      const session = await requestAR();
      if (active !== game) {
        await session.end();
        return;
      }
      game.xr = session;
      game.onEnd = () => {
        session.removeEventListener('select', game.onSelect);
        // Beri renderer peluang melepaskan framebuffer sesi sebelum scene dilupuskan.
        setTimeout(() => {
          if (active !== game) return;
          game.xr = null;
          menu('Sesi AR berakhir. Buka kamera semula atau main tanpa kamera.');
        }, 0);
      };
      game.onSelect = event => input(game, event);
      session.addEventListener('end', game.onEnd, { once: true });
      session.addEventListener('select', game.onSelect);
    } else if (mode === 'camera') {
      cameraReady = startCamera(game);
      // Pasang pengendali jika kamera gagal ketika modul Three.js sedang dimuatkan.
      cameraReady.catch(() => {});
    }
    if (daily) {
      try {
        daily.ticket ??= await daily.request;
        game.level ??= dailyLevel(daily.ticket);
      } catch (error) {
        if (active === game) menu(error.code === 'PGRST202' ? dailyUnavailable : 'Misi Harian tidak dapat dimulakan. ' + error.message);
        return;
      }
    }
    if (active !== game) return;
    game.mission = game.level.mission;
    game.savedAtStart = rounds[game.mission.id];
    game.hunt = createHunt(game.mission.id, daily ? mulberry32(daily.ticket.seed) : Math.random);
    updateRoundStatus(game);
    const { createScene } = await import('./scene.js');
    if (active !== game) return;
    game.scene = createScene(stage, game.mission.id);
    if (game.xr) await game.scene.startXR(game.xr);
    if (cameraReady) await cameraReady;
    if (active !== game) return;
    if (mode === 'camera') (orientationAccess ?? requestOrientation(false)).then(granted => {
      if (granted && active === game) watchOrientation(game);
    });
    run(game);
  } catch (error) {
    if (active !== game) return;
    if (mode === 'xr') {
      await teardown();
      if (!active && !encounter.hidden) start('camera', game.level, undefined, game.daily);
    } else {
      menu(mode === 'camera' ? cameraMessage(error) : 'Scene 3D tidak dapat dimulakan. Semak sokongan WebGL dan cuba lagi.');
    }
  }
}

app.addEventListener('beforexrselect', event => {
  if (event.target.closest?.('button, #quiz, #reward')) event.preventDefault();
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
  if (!game.sensor) game.scene.look(dx, dy);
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
function startFromMenu(offline) {
  if (active) return;
  let profile;
  if (menuTab === 'daily') {
    if (isBanned()) return showBanned();
    profile = loadProfile();
    if (!profile?.playerId) {
      notice('Sediakan profil Arked Warga, kemudian tekan Mula Misi Harian.');
      withProfile(() => {});
      return;
    }
  }
  const mode = offline ? 'offline' : !endingXR && navigator.xr && xrSupported !== false ? 'xr' : 'camera';
  const permission = mode === 'camera' ? requestOrientation(true) : undefined;
  let daily;
  if (profile) {
    const request = dailyRPC('open', { p_player_id: profile.playerId });
    request.catch(() => {});
    daily = { profile, request, results: [] };
  }
  start(mode, undefined, permission, daily);
}
byId('open-camera').addEventListener('click', () => startFromMenu(false));
byId('no-camera').addEventListener('click', () => startFromMenu(true));
byId('tab-campaign').addEventListener('click', () => showMenuTab('campaign'));
byId('tab-daily').addEventListener('click', () => showMenuTab('daily'));
byId('open-board').addEventListener('click', showBoard);
byId('daily-board').addEventListener('click', showBoard);
byId('board-back').addEventListener('click', () => showMenuTab('daily'));
byId('daily-retry').addEventListener('click', () => showMenuTab('daily'));
byId('daily-retry-send').addEventListener('click', uploadDaily);
byId('switch-camera').addEventListener('click', async () => {
  const game = active;
  if (!game || game.mode !== 'xr' || game.level.phase !== 'hunt') return;
  const permission = requestOrientation(true);
  instruction('Menutup sesi AR…');
  await teardown();
  if (!active && !encounter.hidden) start('camera', game.level, permission, game.daily);
});
byId('stop').addEventListener('click', () => menu());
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
navigator.xr?.isSessionSupported?.('immersive-ar').then(supported => { xrSupported = supported; }, () => { xrSupported = false; });
initAppsWarga();
initProfile();
updateExit();
missionMenu();
syncProgress();
notifyAppReady();
