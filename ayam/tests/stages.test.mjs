import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, newGame, hop, step, COLS } from '../js/rules.js';
import { STAGES, STAGE_COUNT, stageOf } from '../js/stages.js';
import { THEMES, STAGE_THEMES, setStageTheme, themeAt, themeMix } from '../js/themes.js';
import { play } from './bot.mjs';

const SEEDS = [1, 7919, 123456, 99, 4242, 31337, 8675309, 2026, 555, 808];

test('ten stages, numbered 1-10, each in a world that exists', () => {
  assert.equal(STAGE_COUNT, 10);
  const ids = new Set([...THEMES, ...STAGE_THEMES].map((t) => t.id));
  STAGES.forEach((st, i) => {
    assert.equal(st.n, i + 1);
    assert.equal(stageOf(i + 1), st);
    assert.ok(ids.has(st.theme), st.theme);
    assert.ok(st.name && st.rows > 10);
    const total = Object.values(st.mix).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - 1) < 1e-9, `mix of stage ${st.n} adds to ${total}`);
  });
  assert.equal(stageOf(0), null);
  assert.equal(stageOf(11), null);
  assert.equal(new Set(STAGES.map((st) => st.theme)).size, 10, 'every stage has its own world');
});

test('stages get harder: longer, closer and faster traffic, never the other way', () => {
  for (let i = 1; i < STAGES.length; i++) {
    const a = STAGES[i - 1], b = STAGES[i];
    assert.ok(b.rows > a.rows, `rows ${b.n}`);
    assert.ok(b.gap < a.gap, `gap ${b.n}`);
    assert.ok(b.speed > a.speed, `speed ${b.n}`);
  }
  assert.ok(STAGES[0].mix.river === 0 && STAGES[0].mix.rail === 0, 'stage 1 is roads and grass only');
});

test('a stage world is deterministic and ends on a bare chequered row', () => {
  for (const st of STAGES) {
    const a = createWorld(321, 'biasa', st), b = createWorld(321, 'biasa', st);
    for (let r = 0; r < st.rows + 3; r++) assert.deepEqual(a.row(r), b.row(r));
    for (const r of [st.rows - 2, st.rows - 1, st.rows]) assert.equal(a.row(r).kind, 'grass', `stage ${st.n} row ${r}`);
    assert.equal(a.row(st.rows).finish, true);
    assert.deepEqual(a.row(st.rows).trees, []);
    assert.deepEqual(a.row(st.rows).coins, []);
    assert.ok(!a.row(st.rows - 1).finish);
  }
});

test('terrain follows the stage mix: no rivers or rails where there are none', () => {
  for (const st of STAGES) {
    const w = createWorld(77, 'biasa', st);
    const count = { road: 0, river: 0, rail: 0, grass: 0 };
    for (let r = 0; r <= st.rows; r++) count[w.row(r).kind]++;
    if (st.mix.river === 0) assert.equal(count.river, 0, `stage ${st.n} rivers`);
    if (st.mix.rail === 0) assert.equal(count.rail, 0, `stage ${st.n} rails`);
    assert.ok(count.road > 0, `stage ${st.n} has a road`);
  }
});

test('lotus stage has leaves on its rivers, log stages have none', () => {
  const kinds = (st) => { const w = createWorld(9, 'biasa', st); let leaves = 0, logs = 0; for (let r = 8; r <= st.rows; r++) { const row = w.row(r); if (row.kind === 'river') row.pads ? leaves++ : logs++; } return { leaves, logs }; };
  assert.equal(kinds(stageOf(3)).leaves, 0);
  assert.ok(kinds(stageOf(3)).logs > 0);
  assert.ok(kinds(stageOf(6)).leaves > 0);
  assert.equal(kinds(stageOf(6)).logs, 0);
});

test('reaching the line ends the stage as a win, and a stage round is its own length', () => {
  const st = stageOf(1);
  const s = newGame(5, 'biasa', st);
  assert.equal(s.stage, 1);
  assert.equal(s.finish, st.rows);
  assert.equal(newGame(5).stage, 0);
  s.row = s.max = st.rows - 1; s.x = 0; s.cooldown = 0;
  assert.equal(s.world.row(st.rows).kind, 'grass');
  hop(s, 'up');
  assert.equal(s.over?.cause, 'tamat');
});

test('a bot crosses the early stages most of the time and stage 1 almost always', () => {
  const done = (n) => SEEDS.filter((seed) => { const s = newGame(seed, 'biasa', stageOf(n)); play(s, 300); return s.over?.cause === 'tamat'; }).length;
  assert.ok(done(1) >= 8, `stage 1: ${done(1)}/10`);
  assert.ok(done(2) >= 7, `stage 2: ${done(2)}/10`);
});

test('every stage can be crossed far by the bot (no impossible road)', () => {
  for (const st of STAGES) {
    const best = Math.max(...SEEDS.map((seed) => { const s = newGame(seed, 'biasa', st); play(s, 300); return s.max; }));
    assert.ok(best >= Math.min(st.rows, 40), `stage ${st.n}: best ${best}`);
  }
});

test('stage themes are fixed while a stage is on, and let go after', () => {
  setStageTheme('lava');
  assert.equal(themeAt(0).id, 'lava');
  assert.equal(themeAt(500).id, 'lava');
  assert.equal(themeMix(79).id, 'lava');
  setStageTheme(null);
  assert.equal(themeAt(0).id, 'siang');
  assert.equal(themeAt(81).id, 'petang');
});

test('stage worlds stay inside the field', () => {
  const st = stageOf(10);
  const w = createWorld(4, 'biasa', st);
  for (let r = 0; r <= st.rows; r++) for (const x of (w.row(r).pads ?? [])) assert.ok(Math.abs(x) <= COLS);
  void step;
});
