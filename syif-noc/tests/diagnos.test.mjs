import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../../shared/rng.js';
import { ipToInt, maskOf, sameSubnet } from '../js/subnet.js';
import { CAUSES, DIAGNOS_LEVELS, diagnosTicket, diagnosDeck, randomDiagnosTicket } from '../js/diagnos.js';

const ip = ipToInt;
const prefixOf = (m) => 32 - Math.log2(2 ** 32 - ip(m));

/**
 * The cause, worked out again from what the ticket shows: its console lines and the place's real
 * settings (router and prefix, as its note gives them). Independent of how diagnos.js made it.
 */
function diagnose(t) {
  const text = t.lines.join('\n');
  const field = (name) => t.lines.find((l) => l.trim().startsWith(name))?.split(':').slice(1).join(':').trim();
  const answered = /Reply from/.test(text);
  // The switch's or router's own word for it.
  if (/err-disabled|Secure-shutdown/.test(text)) return 'portsec';
  if (/MACFLAP|does not exist\./.test(text)) return 'loop';
  if (/show vlan brief|Access Mode VLAN/.test(text)) return 'vlan';
  if (/DUPADDR|address conflict/.test(text)) return 'conflict';
  if (/Media disconnected|notconnect| CRC$/m.test(text)) return 'cable';
  if (/169\.254\.|contact your DHCP server/.test(text)) return 'dhcp';
  const total = field('Total addresses'), leased = field('Leased addresses');
  if (total && total === leased) return 'dhcp';
  if (/TcpTestSucceeded : False/.test(text) && answered) return 'acl';
  if (/Could not find host|DNS request timed out|ERR_NAME_NOT_RESOLVED/.test(text) && answered) return 'dns';
  const addrs = t.lines.filter((l) => l.includes('IPv4 Address')).map((l) => l.split(':')[1].trim());
  if (addrs.length === 2 && addrs[0] === addrs[1]) return 'conflict';
  // Settings against the place's: a mask or a gateway that isn't its own; both right, the router
  // answering and what's past it not: past the gateway.
  const mask = field('Subnet Mask'), gw = field('Gateway');
  if (mask == null) return null;
  if (prefixOf(mask) !== t.lab.p) return 'mask';
  if (!gw || ip(gw) !== t.lab.gw) return 'gateway';
  if (text.includes(`Reply from ${gw}:`) && /Request timed out/.test(text)) return 'upstream';
  return null;
}

const each = (fn) => {
  for (const [level, L] of Object.entries(DIAGNOS_LEVELS)) {
    for (const [kind, variants] of Object.entries(L.kinds)) for (const variant of variants) fn(level, kind, variant);
  }
};

test('every version of every cause at every level: the clue gives one cause, the answer, among 4 distinct choices', () => {
  each((level, kind, variant) => {
    const rng = mulberry32(level.length * 100 + kind.length * 10 + variant.length);
    for (let i = 0; i < 150; i++) {
      const t = diagnosTicket(kind, level, rng, variant);
      const at = `${level}/${kind}/${variant}`;
      assert.equal(t.choices.length, 4, at);
      assert.equal(new Set(t.choices).size, 4, `${at} repeats a choice: ${t.choices}`);
      assert.ok(t.answer >= 0 && t.answer < 4);
      assert.ok(t.explain.length > 40 && !/undefined|NaN|null/.test(t.explain + t.note + t.lines.join('')), `${at}: ${t.explain}`);
      if (kind === 'trace') continue; // its own test
      assert.equal(diagnose(t), kind, `${at}:\n${t.lines.join('\n')}`);
      assert.equal(t.choices[t.answer], CAUSES[kind]);
    }
  });
});

test('a shift draws every cause before any comes back, never the same twice in a row, and each cause\'s versions in turn', () => {
  for (const [level, L] of Object.entries(DIAGNOS_LEVELS)) {
    for (let seed = 1; seed <= 30; seed++) {
      const next = diagnosDeck(level, mulberry32(seed));
      const kinds = Object.keys(L.kinds);
      const shift = Array.from({ length: 15 }, next);
      for (let i = 1; i < shift.length; i++) assert.notEqual(shift[i].kind, shift[i - 1].kind, `${level} seed ${seed}: ${shift[i].kind} twice`);
      assert.deepEqual([...new Set(shift.slice(0, kinds.length).map((t) => t.kind))].sort(), [...kinds].sort(), `${level}: every cause first`);
      // A cause seen again comes in another version while it has one left.
      const seen = {};
      for (const t of shift) {
        (seen[t.kind] ??= []).push(t.variant);
        const vs = seen[t.kind], n = L.kinds[t.kind].length;
        if (vs.length <= n) assert.equal(new Set(vs).size, vs.length, `${level}: ${t.kind} repeats ${t.variant} before its other versions`);
      }
    }
  }
});

test('a wrong mask: the PC\'s mask is wider than the place\'s, so the host next door looks local but isn\'t', () => {
  for (const level of ['sederhana', 'susah']) {
    const rng = mulberry32(8);
    for (let i = 0; i < 300; i++) {
      const t = diagnosTicket('mask', level, rng, 'wide');
      const pc = ip(t.lines[1].split(':')[1].trim());
      const wide = prefixOf(t.lines[2].split(':')[1].trim());
      assert.ok(wide < t.lab.p);
      assert.ok(sameSubnet(pc, t.target, wide), 'looks local with the wrong mask');
      assert.ok(!sameSubnet(pc, t.target, t.lab.p), 'but is next door');
      assert.ok(sameSubnet(pc, t.lab.gw, wide) && sameSubnet(pc, t.lab.gw, t.lab.p), 'the gateway works either way');
    }
  }
});

test('a wrong or missing gateway: the PC is in its subnet with the right mask, and its neighbour too', () => {
  for (const [level, variants] of [['mudah', ['none']], ['sederhana', ['last', 'none']], ['susah', ['next', 'none']]]) {
    for (const variant of variants) {
      const rng = mulberry32(9);
      for (let i = 0; i < 200; i++) {
        const t = diagnosTicket('gateway', level, rng, variant);
        const pc = ip(t.lines[1].split(':')[1].trim());
        assert.ok(sameSubnet(pc, t.lab.net, t.lab.p) && pc !== t.lab.gw && pc !== t.lab.net);
        const neighbour = ip(t.lines[4].split(' ')[2]); // C:\> ping <neighbour>
        assert.ok(sameSubnet(neighbour, t.lab.net, t.lab.p) && neighbour !== pc && neighbour !== t.lab.gw, `${level}/${variant}: the neighbour is in the subnet`);
      }
    }
  }
});

test('a tracert: the answer is the first hop that doesn\'t answer, never the last that does', () => {
  const rng = mulberry32(12);
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const t = diagnosTicket('trace', 'susah', rng);
    const answered = t.lines.filter((l) => /^\s*\d+\s+\d+ms/.test(l)).length;
    assert.ok(answered >= 1 && answered <= 3);
    assert.equal(t.answer, answered);
    // The hops that answered are the path's first devices, in order.
    t.lines.slice(1, 1 + answered).forEach((l, k) => assert.ok(l.trim().endsWith(t.choices[k].match(/\(([\d.]+)\)/)[1])));
    seen.add(t.answer);
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3]);
});

test('every version turns up at its level, and the console lines stay narrow enough for a phone', () => {
  for (const [level, L] of Object.entries(DIAGNOS_LEVELS)) {
    const next = diagnosDeck(level, mulberry32(21));
    const seen = new Set();
    for (let i = 0; i < 300; i++) {
      const t = next();
      seen.add(`${t.kind}/${t.variant}`);
      for (const l of t.lines) assert.ok(l.length <= 40, `${level}/${t.kind}/${t.variant}: "${l}" (${l.length})`);
    }
    const all = Object.entries(L.kinds).flatMap(([k, vs]) => vs.map((v) => `${k}/${v}`));
    assert.deepEqual([...seen].sort(), all.sort());
  }
});

test('the same seed gives the same tickets (Cabaran Harian)', () => {
  for (const level of Object.keys(DIAGNOS_LEVELS)) {
    assert.deepEqual(randomDiagnosTicket(level, mulberry32(5)), randomDiagnosTicket(level, mulberry32(5)));
    const a = diagnosDeck(level, mulberry32(6)), b = diagnosDeck(level, mulberry32(6));
    for (let i = 0; i < 15; i++) assert.deepEqual(a(), b());
  }
});

test('masks and prefixes in the checker agree with subnet.js', () => {
  assert.equal(prefixOf('255.255.255.192'), 26);
  assert.equal(ip('255.255.255.0'), maskOf(24));
});
