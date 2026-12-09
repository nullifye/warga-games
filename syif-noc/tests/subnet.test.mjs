import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../../shared/rng.js';
import {
  ipToInt, intToIp, maskOf, wildcardOf, networkOf, broadcastOf, usableHosts, prefixFor, sameSubnet,
  SUBNET_LEVELS, subnetTicket,
} from '../js/subnet.js';

const ip = ipToInt;

test('addresses go to numbers and back, unsigned, at both ends of the range', () => {
  for (const s of ['0.0.0.0', '10.0.0.1', '192.168.10.77', '255.255.255.255', '128.0.0.0']) assert.equal(intToIp(ip(s)), s);
  assert.equal(ip('255.255.255.255'), 2 ** 32 - 1);
  assert.ok(ip('200.1.1.1') > 0);
});

test('masks and wildcards, including /0 and /32 (no shift by 32)', () => {
  assert.equal(intToIp(maskOf(0)), '0.0.0.0');
  assert.equal(intToIp(maskOf(8)), '255.0.0.0');
  assert.equal(intToIp(maskOf(20)), '255.255.240.0');
  assert.equal(intToIp(maskOf(27)), '255.255.255.224');
  assert.equal(intToIp(maskOf(32)), '255.255.255.255');
  assert.equal(intToIp(wildcardOf(27)), '0.0.0.31');
  assert.equal(intToIp(wildcardOf(0)), '255.255.255.255');
  assert.equal(intToIp(wildcardOf(32)), '0.0.0.0');
});

test('worked examples: network, broadcast and hosts', () => {
  assert.equal(intToIp(networkOf(ip('192.168.10.77'), 27)), '192.168.10.64');
  assert.equal(intToIp(broadcastOf(ip('192.168.10.77'), 27)), '192.168.10.95');
  assert.equal(usableHosts(27), 30);
  assert.equal(intToIp(networkOf(ip('172.16.5.200'), 20)), '172.16.0.0');
  assert.equal(intToIp(broadcastOf(ip('172.16.5.200'), 20)), '172.16.15.255');
  assert.equal(intToIp(networkOf(ip('10.200.33.7'), 9)), '10.128.0.0');
  assert.equal(intToIp(broadcastOf(ip('200.1.1.1'), 1)), '255.255.255.255');
  assert.equal(usableHosts(30), 2);
  assert.equal(usableHosts(24), 254);
});

test('the smallest subnet for a number of hosts, at the edges', () => {
  assert.equal(prefixFor(2), 30);
  assert.equal(prefixFor(3), 29);
  assert.equal(prefixFor(30), 27);
  assert.equal(prefixFor(31), 26);
  assert.equal(prefixFor(254), 24);
  assert.equal(prefixFor(255), 23);
});

test('same subnet or not', () => {
  assert.ok(sameSubnet(ip('10.1.1.5'), ip('10.1.1.62'), 26));
  assert.ok(!sameSubnet(ip('10.1.1.5'), ip('10.1.1.64'), 26));
  assert.ok(sameSubnet(ip('10.1.1.5'), ip('10.1.1.64'), 25));
});

// Checks each kind's answer against the maths again, worked out here from the ticket's own text.
function check(t) {
  const [addr, pre] = (t.detail[0].match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/) ?? []).slice(1);
  const a = addr ? ip(addr) : null, p = Number(pre);
  const right = t.choices[t.answer];
  switch (t.kind) {
    case 'network': return right === intToIp(networkOf(a, p));
    case 'broadcast': return right === intToIp(broadcastOf(a, p));
    case 'first': return right === intToIp(networkOf(a, p) + 1);
    case 'last': return right === intToIp(broadcastOf(a, p) - 1);
    case 'hosts': return right === usableHosts(p).toLocaleString('en-US');
    case 'mask': return right === intToIp(maskOf(Number(t.detail[0].slice(1))));
    case 'wildcard': return right === intToIp(wildcardOf(Number(t.detail[0].match(/^\/(\d+)/)[1])));
    case 'same': {
      const [x, y] = t.detail.map((d) => ip(d.split('/')[0]));
      return (t.answer === 0) === sameSubnet(x, y, Number(t.detail[0].split('/')[1]));
    }
    case 'fit': return right === `/${prefixFor(t.hosts)}`;
    case 'count': {
      const [, from, to] = t.detail[0].match(/\/(\d+) → \/(\d+)$/).map(Number);
      return right === (2 ** (to - from)).toLocaleString('en-US');
    }
    default: return false;
  }
}

test('every kind at every level: the answer is right, once, among distinct choices', () => {
  const seen = new Set();
  for (const [level, L] of Object.entries(SUBNET_LEVELS)) {
    for (const kind of L.kinds) {
      const rng = mulberry32(level.length * 1000 + kind.length);
      for (let i = 0; i < 400; i++) {
        const t = subnetTicket(kind, level, rng);
        const n = kind === 'same' ? 2 : 4;
        assert.equal(t.choices.length, n, `${level}/${kind}: ${t.choices}`);
        assert.equal(new Set(t.choices).size, n, `${level}/${kind} repeats a choice: ${t.choices}`);
        assert.ok(t.answer >= 0 && t.answer < n);
        assert.ok(check(t), `${level}/${kind} wrong answer: ${t.detail} → ${t.choices[t.answer]}`);
        assert.ok(t.explain.length > 20 && !t.explain.includes('undefined') && !t.explain.includes('NaN'));
        if (kind === 'same') seen.add(`${level}:${t.answer}`);
      }
    }
  }
  for (const level of ['sederhana', 'susah']) for (const a of [0, 1]) assert.ok(seen.has(`${level}:${a}`), `${level} never answers ${a}`);
});

test('prefixes stay within each level', () => {
  for (const [level, L] of Object.entries(SUBNET_LEVELS)) {
    const rng = mulberry32(7);
    for (let i = 0; i < 300; i++) {
      const t = subnetTicket('network', level, rng);
      const p = Number(t.detail[0].split('/')[1]);
      assert.ok(p >= L.prefixes[0] && p <= L.prefixes[1], `${level}: /${p}`);
    }
  }
});

const priv = (a) => sameSubnet(a, ip('10.0.0.0'), 8) || sameSubnet(a, ip('172.16.0.0'), 12) || sameSubnet(a, ip('192.168.0.0'), 16);

test('the wrong choices and the other host are private too, so none gives the answer away (/11 and longer)', () => {
  const ADDRESS = /^\d+\.\d+\.\d+\.\d+$/;
  for (const [level, L] of Object.entries(SUBNET_LEVELS)) {
    for (const kind of L.kinds.filter((k) => ['network', 'broadcast', 'first', 'last', 'same'].includes(k))) {
      const rng = mulberry32(31 + kind.length);
      for (let i = 0; i < 600; i++) {
        const t = subnetTicket(kind, level, rng);
        if (Number(t.detail[0].split('/')[1]) < 11) continue; // a /8 to /10 fills 10/8: its neighbours can't be private
        const shown = [...t.detail.map((d) => d.split('/')[0]), ...t.choices.filter((c) => ADDRESS.test(c))];
        for (const a of shown) assert.ok(priv(ip(a)), `${level}/${kind}: ${t.detail} · ${t.choices} (${a})`);
      }
    }
  }
});

test('every address given is private (RFC 1918), its whole subnet too', () => {
  for (const [level, L] of Object.entries(SUBNET_LEVELS)) {
    const rng = mulberry32(99);
    for (let i = 0; i < 500; i++) {
      const t = subnetTicket('broadcast', level, rng);
      const [addr, p] = t.detail[0].split('/');
      assert.ok(priv(ip(addr)) && priv(networkOf(ip(addr), Number(p))) && priv(broadcastOf(ip(addr), Number(p))), `${level}: ${t.detail[0]}`);
    }
  }
});
