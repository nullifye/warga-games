import { randomUUID } from 'node:crypto';
import { todayKL } from '../../shared/rng.js';

// Penyesuai pelayan pembangunan. Data diasingkan dan hanya hidup dalam proses ini.
const ids = ['book', 'bot', 'stamp', 'projector', 'umbrella', 'cap', 'bus', 'card'];
export function dailyConfig(date) {
  const day = Math.round((Date.parse(date + 'T00:00:00Z') - Date.UTC(2025, 0, 1)) / 86400000);
  return { version: 1, date, mascot: ids[((day % 8) + 8) % 8],
    questions: [0, 1, 2].map(index => (((day * 3 + index * 7) % 19) + 19) % 19),
    seed: ((day % 2147483629) + 2147483629) % 2147483629, pattern: (((day + Math.floor(day / 8)) % 4) + 4) % 4 };
}

function score(rounds) {
  if (!Array.isArray(rounds) || rounds.length !== 3 || rounds.some(row =>
    !['throws', 'answers'].every(key => Number.isInteger(row?.[key]) && row[key] >= 1 && row[key] <= 1000))) {
    throw new Error('Keputusan memerlukan tiga pusingan yang sah.');
  }
  return rounds.reduce((points, row) => points + (row.throws === 1 && row.answers === 1 ? 100 : 80), 0);
}

export function createDailyService({ now = () => new Date(), uuid = randomUUID } = {}) {
  const attempts = new Map();
  const best = new Map();
  const current = () => dailyConfig(todayKL(now()));
  function totals(date) {
    const players = new Map();
    for (const row of best.values()) {
      if (date && row.date !== date) continue;
      const total = players.get(row.player) ?? { total_points: 0, total_seconds: 0, plays: 0 };
      if (!total.date || total.date <= row.date) Object.assign(total, {
        date: row.date, nickname: row.nickname, user_type: row.user_type, campus: row.campus,
      });
      total.total_points += row.points;
      total.total_seconds += row.seconds;
      total.plays++;
      players.set(row.player, total);
    }
    return players;
  }
  return {
    today: current,
    open({ p_player_id: player }) {
      if (!player) throw new Error('Profil Arked Warga diperlukan.');
      const mission = current();
      const attempt_id = uuid();
      attempts.set(attempt_id, { player, date: mission.date, start: now().getTime() });
      return { ...mission, attempt_id };
    },
    finish({ p_attempt_id: id, p_player_id: player, p_rounds, p_nickname, p_user_type, p_campus }) {
      const attempt = attempts.get(id);
      if (!attempt || attempt.player !== player) throw new Error('Cubaan harian tidak dijumpai.');
      const key = attempt.date + '/' + player;
      if (attempt.points === undefined) {
        const points = score(p_rounds);
        if (!p_nickname?.trim() || !p_campus?.trim() || !['pelajar', 'staf', 'alumni', 'awam'].includes(p_user_type))
          throw new Error('Profil Arked Warga tidak sah.');
        const previous = best.get(key);
        if (!previous || previous.points < points) best.set(key, {
          date: attempt.date, player, points, seconds: Math.max(0, Math.floor((now().getTime() - attempt.start) / 1000)),
          nickname: p_nickname.trim().slice(0, 20), user_type: p_user_type, campus: p_campus.trim().slice(0, 60),
        });
        attempt.points = points;
      }
      return { date: attempt.date, points: attempt.points, best: best.get(key).points, total: totals().get(player).total_points };
    },
    top({ p_today, p_player_id }) {
      return [...totals(p_today ? current().date : null)]
        .sort(([aId, a], [bId, b]) => b.total_points - a.total_points || a.total_seconds - b.total_seconds || aId.localeCompare(bId))
        .map(([player, row], index) => ({ ...row, rank: index + 1, is_me: player === p_player_id }))
        .filter(row => row.rank <= 50 || row.is_me);
    },
  };
}

export function localDailyHandler(service = createDailyService()) {
  return async (req, res, method) => {
    if (req.method !== 'POST' || !Object.hasOwn(service, method)) {
      res.writeHead(404).end();
      return;
    }
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    let body = '';
    try {
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 8192) {
          res.writeHead(413, headers).end(JSON.stringify({ message: 'Keputusan terlalu besar.' }));
          return;
        }
      }
      const result = service[method](JSON.parse(body || '{}'));
      res.writeHead(200, headers).end(JSON.stringify(result));
    } catch (error) {
      res.writeHead(400, headers).end(JSON.stringify({ message: error.message }));
    }
  };
}
