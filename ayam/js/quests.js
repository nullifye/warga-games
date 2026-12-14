// Ayam Seberang's daily missions: three a day, the same for everyone (made from the date), checked
// off as rounds finish. Pure: the page keeps the state. A mission is either the best of a single
// round ('best': rows, sprint) or a running total over the day ('sum': the rest). Rewards are
// syiling kept on this device; they never touch the board's points.
import { hashString, mulberry32 } from '../../shared/rng.js';

/** kind → how it counts, the goal choices (easy to hard) and the reward for each. */
export const KINDS = {
  rows: { how: 'best', goals: [25, 40, 60], text: (n) => `Sampai baris ${n} dalam satu pusingan` },
  coins: { how: 'sum', goals: [5, 8, 12], text: (n) => `Kutip ${n} syiling` },
  supports: { how: 'sum', goals: [6, 10, 16], text: (n) => `Mendarat di atas ${n} kayu balak atau daun teratai` },
  rails: { how: 'sum', goals: [2, 4, 6], text: (n) => `Lintas ${n} landasan keretapi` },
  sprint: { how: 'best', goals: [5, 8, 12], text: (n) => `Sprint ${n} baris berturut-turut` },
  rounds: { how: 'sum', goals: [3, 5, 8], text: (n) => `Main ${n} pusingan` },
};
export const REWARD = [10, 20, 30]; // syiling, by goal tier

/** The day's three missions, from its date key (YYYY-MM-DD). */
export function makeQuests(dateKey) {
  const rng = mulberry32(hashString(`ayam-quests-${dateKey}`));
  const kinds = Object.keys(KINDS).sort(() => rng() - 0.5).slice(0, 3);
  return { date: dateKey, list: kinds.map((kind, i) => {
    const tier = Math.min(2, Math.floor(rng() * 2) + (i === 2 ? 1 : 0)); // easier first, harder last
    return { kind, goal: KINDS[kind].goals[tier], reward: REWARD[tier], progress: 0, done: false };
  }) };
}

export const questText = (q) => KINDS[q.kind].text(q.goal);

/**
 * Applies a finished round { rows, coins, supports, rails, bestStreak } to the day's missions.
 * Returns { quests, finished (the ones that just completed), reward (syiling for them) }.
 */
export function applyRound(quests, round) {
  const stat = { rows: round.rows, coins: round.coins, supports: round.supports, rails: round.rails, sprint: round.bestStreak, rounds: 1 };
  const finished = [];
  const list = quests.list.map((q) => {
    if (q.done) return q;
    const n = KINDS[q.kind].how === 'best' ? Math.max(q.progress, stat[q.kind]) : q.progress + stat[q.kind];
    const next = { ...q, progress: Math.min(q.goal, n), done: n >= q.goal };
    if (next.done) finished.push(next);
    return next;
  });
  return { quests: { ...quests, list }, finished, reward: finished.reduce((sum, q) => sum + q.reward, 0) };
}
