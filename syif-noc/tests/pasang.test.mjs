import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../../shared/rng.js';
import {
  cableFor, mediaFor, switchesFor, poeCount, POE, pasangTicket, PASANG_LEVELS, CABLES, WIRE_DEVICES, WIRE_CABLES, checkWiring,
} from '../js/pasang.js';

test('the textbook cable rules (no Auto-MDIX)', () => {
  assert.equal(cableFor('PC', 'Switch'), 'Straight-through');
  assert.equal(cableFor('Router', 'Switch'), 'Straight-through');
  assert.equal(cableFor('Access point', 'Switch'), 'Straight-through');
  assert.equal(cableFor('Switch', 'Switch'), 'Crossover');
  assert.equal(cableFor('Router', 'Router'), 'Crossover');
  assert.equal(cableFor('PC', 'Router'), 'Crossover');
  assert.equal(cableFor('PC', 'PC'), 'Crossover');
  assert.equal(cableFor('Laptop', 'Router', { console: true }), 'Rollover (konsol)');
  assert.equal(cableFor('Switch', 'Switch', { metres: 300 }), 'Gentian optik');
});

test('media by distance, and the counts', () => {
  assert.equal(mediaFor(90), 'UTP Cat6');
  assert.equal(mediaFor(100), 'UTP Cat6');
  assert.equal(mediaFor(300), 'Gentian multimode');
  assert.equal(mediaFor(5000), 'Gentian single-mode');
  assert.equal(switchesFor(46, 24), 2);
  assert.equal(switchesFor(47, 24), 3); // 24 ports would say 2: the uplinks need a port each
  assert.equal(switchesFor(94, 48), 2);
  assert.equal(poeCount(370, 30), 12); // PoE+ at the switch port (25.5 W at the device would say 14)
  assert.equal(poeCount(370, 15.4), 24);
});

test('a PoE budget is counted at the switch port: 15.4 W for PoE, 30 W for PoE+', () => {
  const at = Object.fromEntries(POE.map((d) => [d.std, d]));
  assert.equal(at['PoE (802.3af)'].watts, 15.4);
  assert.equal(at['PoE+ (802.3at)'].watts, 30);
  for (const d of POE) assert.ok(d.device < d.watts, `${d.name}: the device gets less than the port gives`);
});

test('every kind at every level: one right answer among distinct choices, matching the rule', () => {
  for (const [level, L] of Object.entries(PASANG_LEVELS)) {
    for (const kind of L.kinds.filter((k) => k !== 'wire')) {
      const rng = mulberry32(level.length * 100 + kind.length);
      const answers = new Set();
      for (let i = 0; i < 400; i++) {
        const t = pasangTicket(level, rng, kind);
        assert.equal(t.choices.length, 4);
        assert.equal(new Set(t.choices).size, 4, `${kind}: ${t.choices}`);
        const right = t.choices[t.answer];
        answers.add(right);
        if (kind === 'cable') {
          assert.deepEqual(t.choices, CABLES);
          assert.equal(right, cableFor(...t.pair, t.opts));
        }
        if (kind === 'media') {
          assert.equal(right, mediaFor(t.metres));
          assert.ok(t.metres <= 90 || (t.metres >= 150 && t.metres <= 450) || t.metres >= 2000, `${t.metres} m is too near an edge`);
        }
        if (kind === 'switches') assert.equal(right, String(switchesFor(t.pcs, t.ports)));
        if (kind === 'poe') {
          assert.equal(right, String(poeCount(t.budget, t.watts)));
          assert.ok(Number(right) * t.watts <= t.budget && (Number(right) + 1) * t.watts > t.budget);
        }
        assert.ok(!/undefined|NaN/.test(t.prompt + t.note + t.explain + t.lines.join('')));
      }
      if (kind === 'cable') assert.equal(answers.size, L.cables.length, `${level}: ${[...answers]}`);
      if (kind === 'media') assert.equal(answers.size, 3);
    }
  }
});

// The oracle for a wire ticket: which ports each VLAN name has, read back from its config.
function vlanPorts(lines) {
  const names = {}, ports = {};
  let vlan = null, range = null;
  for (const line of lines) {
    let m;
    if ((m = line.match(/^vlan (\d+)/))) vlan = m[1];
    else if ((m = line.match(/^ name (\w+)/))) names[vlan] = m[1];
    else if ((m = line.match(/^interface range Fa0\/(\d) - (\d)/))) range = [`sw:fa${m[1]}`, `sw:fa${m[2]}`];
    else if ((m = line.match(/^ switchport access vlan (\d+)(?:\s+! (\w+))?/))) {
      if (m[2]) names[m[1]] = m[2];
      ports[m[1]] = range;
    }
  }
  return Object.fromEntries(Object.entries(ports).map(([v, p]) => [names[v], p]));
}
const KIND = { pca: 'PC', pcb: 'PC', sw: 'Switch', sw2: 'Switch', r: 'Router', lap: 'Laptop' };

test('wiring tickets: the cables the rules say, into the right VLAN, and the check agrees', () => {
  for (const [level, count] of [['mudah', 2], ['sederhana', 3], ['susah', 5]]) {
    const rng = mulberry32(count * 7);
    const seen = new Set();
    for (let i = 0; i < 300; i++) {
      const t = pasangTicket(level, rng, 'wire');
      assert.equal(t.need.length, count);
      assert.deepEqual(t.choices.length, 2);
      assert.equal(t.answer, 0);
      const ends = t.need.flatMap(([a, bs]) => [a, ...bs]);
      assert.equal(new Set(ends).size, ends.length, 'no port asked for twice');
      for (const id of ends) {
        const [d, p] = id.split(':');
        assert.ok(WIRE_DEVICES[d]?.ports[p], id);
        assert.ok(t.devices.includes(d));
      }
      for (const [a, bs, cable] of t.need) {
        const [da, db] = [a, bs[0]].map((id) => KIND[id.split(':')[0]]);
        assert.equal(WIRE_CABLES[cable], cableFor(da, db, { console: bs[0] === 'r:con' }), `${a} ${bs}`);
        seen.add(cable);
      }
      if (level !== 'mudah') {
        const byName = vlanPorts(t.lines);
        for (const [pc, who] of [['pca:eth', 'PC-A'], ['pcb:eth', 'PC-B']]) {
          const n = t.need.find(([a]) => a === pc);
          if (!n) continue;
          const role = t.note.match(new RegExp(`${who} \\((\\w+)\\)`))[1];
          assert.deepEqual(n[1], byName[role], `${who} ${role}: ${t.lines.join(' / ')}`);
        }
      }
      // The answer (any allowed port, either way round) passes; a wrong cable, a wrong port, a
      // missing cable or an extra one does not.
      const right = t.need.map(([a, bs, cable], j) => (j % 2 ? { a: bs.at(-1), b: a, cable } : { a, b: bs[0], cable }));
      assert.ok(checkWiring(t, right).done);
      const other = (c) => (c === 'straight' ? 'cross' : 'straight');
      assert.ok(!checkWiring(t, right.map((k, j) => (j === 0 ? { ...k, cable: other(k.cable) } : k))).done);
      assert.ok(!checkWiring(t, right.slice(1)).done);
      const used = right.flatMap((k) => [k.a, k.b]);
      const free = Object.entries(WIRE_DEVICES).flatMap(([d, D]) => Object.keys(D.ports).map((p) => `${d}:${p}`)).filter((id) => !used.includes(id));
      const extra = { a: free[0], b: free.find((id) => id.split(':')[0] !== free[0].split(':')[0]), cable: 'straight' };
      assert.ok(extra.b, 'two free ports on different devices');
      assert.ok(!checkWiring(t, [...right, extra]).done);
      if (level !== 'mudah') {
        const wrongPort = ['sw:fa1', 'sw:fa2', 'sw:fa3', 'sw:fa4'].find((id) => !t.need[0][1].includes(id));
        const rows = checkWiring(t, [{ ...right[0], b: wrongPort }, ...right.slice(1)]).rows;
        assert.match(rows[0].text, /port yang salah/);
      }
      assert.ok(!/undefined|NaN/.test(t.prompt + t.note + t.explain + t.lines.join('') + t.choices.join('')));
    }
    assert.ok(seen.has('cross'), level);
    if (level !== 'mudah') assert.ok(seen.has('roll'), level);
  }
  const a = pasangTicket('susah', mulberry32(9), 'wire'), b = pasangTicket('susah', mulberry32(9), 'wire');
  assert.deepEqual(a, b, 'the same seed, the same ticket (Cabaran Harian)');
});
