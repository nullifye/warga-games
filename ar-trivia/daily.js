import { todayKL } from '../shared/rng.js';
import { dailyConfig } from './daily-config.js';
import { rpc } from '../shared/leaderboard.js';
import { missions } from './missions.js';

const questionPool = missions.flatMap(mission => mission.rounds);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(globalThis.location?.hostname);

export const dailyUnavailable = 'Misi Harian belum diaktifkan pada pelayan Arked Warga.';

export function dailyRPC(name, payload = {}, fetchImpl = globalThis.fetch) {
  if (!local) return rpc('arked_ar_daily_' + name, payload, fetchImpl).catch(error => {
    if (error.code === 'PGRST202') throw Object.assign(new Error(dailyUnavailable), { code: error.code });
    throw error;
  });
  return fetchImpl('/warga-games/ar-trivia/api/' + name, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    signal: AbortSignal.timeout?.(8000),
  }).then(async response => {
    const data = await response.json();
    if (!response.ok) throw new Error(data.message);
    return data;
  });
}

const deviceKey = 'arked.ar-daily.device-best:v1';

export async function dailyTicket(name, payload = {}, fetchImpl = globalThis.fetch, now = new Date()) {
  const date = todayKL(now);
  try {
    return await dailyRPC(name, payload, fetchImpl);
  } catch (error) {
    if (error.code !== 'PGRST202') throw error;
    return { ...dailyConfig(date), deviceOnly: true };
  }
}

export function readDeviceBest(date, storage) {
  try {
    const score = Number((storage ?? globalThis.localStorage).getItem(deviceKey + ':' + date));
    return Number.isInteger(score) && score >= 240 && score <= 300 && score % 20 === 0 ? score : null;
  } catch { return null; }
}

export function saveDeviceBest(date, points, storage) {
  const best = Math.max(readDeviceBest(date, storage) ?? 0, points);
  try {
    (storage ?? globalThis.localStorage).setItem(deviceKey + ':' + date, String(best));
    return best;
  } catch { return null; }
}

export function dailyLevel(ticket) {
  const mascot = missions.find(mission => mission.id === ticket.mascot);
  if (!mascot || ticket.version !== 1 || ticket.questions?.length !== 3 ||
      !ticket.questions.every(index => questionPool[index])) throw new Error('Konfigurasi misi harian tidak sepadan.');
  const rounds = ticket.questions.map((index, round) => ({
    ...questionPool[index],
    capture: { ...mascot.rounds[(round + ticket.pattern) % mascot.rounds.length].capture,
      pace: [1, .9, 1.08, .97][ticket.pattern] },
  }));
  return { mission: { ...mascot, rounds }, round: 0, phase: 'hunt', answered: 0 };
}

const pendingKey = 'arked.ar-daily.pending:v1';
function pendingScores() {
  try { return JSON.parse(localStorage.getItem(pendingKey)) ?? {}; }
  catch { return {}; }
}

function writePending(pending) {
  try { localStorage.setItem(pendingKey, JSON.stringify(pending)); }
  catch { /* Pemain masih boleh mencuba penghantaran semula dari skrin keputusan. */ }
}

export async function sendDaily(score) {
  writePending({ ...pendingScores(), [score.p_attempt_id]: score });
  const result = await dailyRPC('finish', score);
  const pending = pendingScores();
  delete pending[score.p_attempt_id];
  writePending(pending);
  return result;
}

export async function retryDaily(playerId) {
  await Promise.allSettled(Object.values(pendingScores()).filter(score => score.p_player_id === playerId).map(sendDaily));
}
