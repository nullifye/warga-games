import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeQuests, applyRound, questText, KINDS, REWARD } from '../js/quests.js';
import { THEMES, ZONE, TURN, themeAt, themeMix } from '../js/themes.js';

test('the day\'s missions: three different ones, the same for everyone that day, new tomorrow', () => {
  const a = makeQuests('2026-12-10'), b = makeQuests('2026-12-10'), c = makeQuests('2026-12-11');
  assert.deepEqual(a, b);
  assert.equal(a.list.length, 3);
  assert.equal(new Set(a.list.map((q) => q.kind)).size, 3);
  for (const q of a.list) { assert.ok(KINDS[q.kind].goals.includes(q.goal)); assert.ok(REWARD.includes(q.reward)); assert.equal(q.progress, 0); assert.ok(questText(q).length > 5); }
  assert.notDeepEqual(a.list.map((q) => q.kind + q.goal), c.list.map((q) => q.kind + q.goal));
  // across a month, every kind turns up
  const seen = new Set();
  for (let d = 1; d <= 28; d++) for (const q of makeQuests(`2026-12-${String(d).padStart(2, '0')}`).list) seen.add(q.kind);
  assert.deepEqual([...seen].sort(), Object.keys(KINDS).sort());
});

test('a round moves the missions on: bests take the best round, totals add up, finished ones pay once', () => {
  const day = { date: 'x', list: [
    { kind: 'rows', goal: 25, reward: 10, progress: 0, done: false },
    { kind: 'coins', goal: 8, reward: 20, progress: 0, done: false },
    { kind: 'rounds', goal: 3, reward: 30, progress: 0, done: false },
  ] };
  const round = { rows: 20, coins: 5, supports: 0, rails: 0, bestStreak: 3 };
  let r = applyRound(day, round);
  assert.deepEqual(r.quests.list.map((q) => q.progress), [20, 5, 1]);
  assert.equal(r.reward, 0);
  r = applyRound(r.quests, { ...round, rows: 30, coins: 4 });
  assert.deepEqual(r.quests.list.map((q) => [q.progress, q.done]), [[25, true], [8, true], [2, false]]);
  assert.equal(r.finished.length, 2);
  assert.equal(r.reward, 30);
  r = applyRound(r.quests, round);
  assert.equal(r.reward, 30, 'the third mission finishes now');
  assert.equal(r.finished.length, 1);
  assert.equal(applyRound(r.quests, round).reward, 0, 'nothing pays twice');
});

test('worlds: Siang, Petang, Malam, Hujan every 80 rows, round again; the last rows blend into the next', () => {
  assert.deepEqual([0, 79, 80, 160, 240, 320].map((r) => themeAt(r).id), ['siang', 'siang', 'petang', 'malam', 'hujan', 'siang']);
  assert.equal(themeMix(10), THEMES[0]);
  const mid = themeMix(ZONE - TURN / 2);
  assert.notEqual(mid.sky, THEMES[0].sky);
  assert.notEqual(mid.sky, THEMES[1].sky);
  assert.equal(themeMix(ZONE - 0.001).sky >> 16 <= 0xff, true);
  for (let r = 0; r < 400; r += 7) { const t = themeMix(r); assert.ok(t.hemi > 0 && t.light > 0 && t.sky >= 0 && t.sky <= 0xffffff); }
  assert.equal(themeMix(ZONE * 2 - 1).rain === 0, true, 'no rain until the world after Malam');
  assert.ok(themeMix(ZONE * 3 + 5).rain === 1);
});
