import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../js/rules.js';
import { buildRow, makeChicken } from '../js/scene.js';
import { STAGES } from '../js/stages.js';
import { setStageTheme } from '../js/themes.js';

// The 3D needs no screen to be built: every kind of row, with traffic, logs and the train moving.
test('every row the world makes can be built and updated, and the chicken has a body', () => {
  const world = createWorld(2026);
  const kinds = new Set();
  for (let r = 0; r < 300; r++) {
    const row = world.row(r);
    kinds.add(row.kind);
    const v = buildRow(row);
    assert.equal(v.group.position.z, -r);
    for (const t of [0, 1.7, 40]) v.update(t, new Set(), t);
    v.update(3, new Set(row.coins?.map((c) => `${r},${c}`) ?? []), 3); // taken coins vanish
  }
  assert.equal(kinds.size, 4);
  assert.ok(makeChicken().userData.body);
});

test('every stage builds in its own world, with a chequered line at its end', () => {
  for (const st of STAGES) {
    setStageTheme(st.theme);
    const world = createWorld(7, 'biasa', st);
    for (let r = 0; r <= st.rows + 2; r++) {
      const v = buildRow(world.row(r));
      for (const t of [0, 2.2]) v.update(t, new Set(), t);
      if (r === st.rows) assert.ok(v.group.children.length > 20, `stage ${st.n}: the line`);
    }
  }
  setStageTheme(null);
});
