import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../../shared/rng.js';
import { makeCase, KINDS, SIZES, LEGEND } from '../js/case.js';

// The oracle: which suspects a clue's text rules out, read from the text and the cards alone.
function ruledOut(c, text) {
  const p = c.people;
  const gone = p.findIndex((x) => text.includes(`${x.name} keluar bangunan`));
  if (gone >= 0) return [gone];
  for (const k of ['jacket', 'drink', 'shoes']) {
    const said = p.map((x) => x[k]).find((v) => text.includes(k === 'jacket' ? `jaket ${v}` : ` ${v}`));
    if (said) return [0, 1, 2].filter((i) => p[i][k] !== said);
  }
  throw new Error(`no fact in: ${text}`);
}

test('every case: one culprit, balanced clues read from their own text, no settling before the third room', () => {
  for (const level of Object.keys(SIZES)) {
    const rng = mulberry32(level.length);
    const codes = new Set();
    for (let k = 0; k < 400; k++) {
      const c = makeCase(level, rng);
      assert.equal(c.people.length, 3);
      assert.equal(new Set(c.people.map((x) => x.name)).size, 3);
      assert.deepEqual(c.rooms.map((r) => r.kind).sort(), Object.keys(KINDS).sort());
      const outs = c.rooms.map((r) => ruledOut(c, r.text));
      outs.forEach((o, i) => { assert.equal(o.length, 1, c.rooms[i].text); assert.equal(o[0], c.rooms[i].rules); });
      const flat = outs.flat();
      assert.ok(!flat.includes(c.culprit), 'a clue rules out the culprit');
      for (const i of [0, 1, 2].filter((x) => x !== c.culprit)) assert.equal(flat.filter((x) => x === i).length, 2);
      assert.equal(new Set(flat.slice(0, 2)).size, 1, 'the first two rooms settle it');
      const C = c.people[c.culprit];
      c.safe.needs.forEach((need, d) => {
        assert.equal(c.safe.code[d], LEGEND[need].indexOf(C[need]) + 1);
        assert.ok(c.safe.rules[d].includes(`${C[need]} ${c.safe.code[d]}`), c.safe.rules[d]);
      });
      codes.add(c.safe.code.join(''));
      assert.equal(new Set(c.safe.needs).size, 3);
      assert.ok(!/undefined|NaN/.test(c.rooms.map((r) => r.text).join('') + c.safe.rules.join('')));
    }
    assert.ok(codes.size >= 20, `the safe's code hardly varies: ${[...codes]}`);
  }
});

test('the same seed, the same case (Cabaran Harian)', () => {
  assert.deepEqual(makeCase('sederhana', mulberry32(42)), makeCase('sederhana', mulberry32(42)));
  assert.notDeepEqual(makeCase('sederhana', mulberry32(42)), makeCase('sederhana', mulberry32(43)));
});
