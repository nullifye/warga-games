import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../../shared/rng.js';
import { ipToInt } from '../js/subnet.js';
import { matches, firstMatch, decide, ruleText, explainPacket, firewallTicket, makeRules, FIREWALL_LEVELS } from '../js/firewall.js';

const ip = ipToInt;
const pkt = (proto, src, port) => ({ proto, src: ip(src), dst: ip('10.0.0.10'), port });

test('a line matches on protocol, source and port', () => {
  const ssh = { action: 'permit', proto: 'tcp', src: { net: ip('10.1.0.0'), p: 16 }, port: 22 };
  assert.ok(matches(ssh, pkt('tcp', '10.1.200.3', 22)));
  assert.ok(!matches(ssh, pkt('tcp', '10.2.0.3', 22)), 'source outside');
  assert.ok(!matches(ssh, pkt('tcp', '10.1.0.3', 23)), 'other port');
  assert.ok(!matches(ssh, pkt('udp', '10.1.0.3', 22)), 'other protocol');
});

test('ip matches every protocol, icmp included; a port line never matches icmp', () => {
  const all = { action: 'deny', proto: 'ip', src: null, port: null };
  for (const p of [pkt('tcp', '1.2.3.4', 80), pkt('udp', '1.2.3.4', 53), pkt('icmp', '1.2.3.4', null)]) assert.ok(matches(all, p));
  const dns = { action: 'permit', proto: 'udp', src: null, port: 53 };
  assert.ok(!matches(dns, pkt('icmp', '1.2.3.4', null)));
  const ping = { action: 'permit', proto: 'icmp', src: null, port: null };
  assert.ok(matches(ping, pkt('icmp', '1.2.3.4', null)));
  assert.ok(!matches(ping, pkt('tcp', '1.2.3.4', 80)));
});

test('the first matching line decides; nothing matching is the implicit deny', () => {
  const rules = [
    { action: 'deny', proto: 'tcp', src: { net: ip('10.1.5.0'), p: 24 }, port: 22 },
    { action: 'permit', proto: 'tcp', src: { net: ip('10.1.0.0'), p: 16 }, port: 22 },
  ];
  assert.equal(decide(rules, pkt('tcp', '10.1.5.9', 22)), 'deny');
  assert.equal(firstMatch(rules, pkt('tcp', '10.1.6.9', 22)), 1);
  assert.equal(decide(rules, pkt('tcp', '10.1.6.9', 22)), 'permit');
  assert.equal(firstMatch(rules, pkt('tcp', '10.1.6.9', 80)), -1);
  assert.equal(decide(rules, pkt('tcp', '10.1.6.9', 80)), 'deny');
  assert.match(explainPacket(rules, pkt('tcp', '10.1.6.9', 22)), /Baris 10: tidak padan \(sumber 10\.1\.6\.9 di luar 10\.1\.5\.0 0\.0\.0\.255 \(\/24: 10\.1\.5\.0 – 10\.1\.5\.255\).*Baris 20: padan, jadi PERMIT/);
  assert.match(explainPacket(rules, pkt('tcp', '10.1.6.9', 80)), /deny tersirat/);
});

test('lines are written as IOS takes them: a wildcard mask, never /prefix, at every level', () => {
  const r = { action: 'permit', proto: 'tcp', src: { net: ip('172.16.32.0'), p: 20 }, port: 3389 };
  assert.equal(ruleText(r, 4), '50 permit tcp 172.16.32.0 0.0.15.255 any eq 3389');
  for (const level of Object.keys(FIREWALL_LEVELS)) {
    const rng = mulberry32(5);
    for (let i = 0; i < 200; i++) for (const line of firewallTicket(level, rng).lines) assert.ok(!line.includes('/'), `${level}: ${line}`);
  }
  assert.equal(ruleText({ action: 'deny', proto: 'ip', src: null, port: null }, 1), '20 deny ip any any');
});

test('generated lists: no port on icmp or ip lines, no line twice, the right length', () => {
  for (const level of Object.keys(FIREWALL_LEVELS)) {
    const rng = mulberry32(42);
    for (let i = 0; i < 300; i++) {
      const { rules } = makeRules(level, rng);
      assert.equal(rules.length, FIREWALL_LEVELS[level].lines, level);
      for (const r of rules) {
        if (r.proto === 'icmp' || r.proto === 'ip') assert.equal(r.port, null);
        else assert.ok(Number.isInteger(r.port));
        if (!FIREWALL_LEVELS[level].subnets) assert.equal(r.src, null);
      }
      assert.equal(new Set(rules.map((r) => JSON.stringify(r))).size, rules.length);
      assert.ok(rules.some((r) => r.action === 'permit'), 'a list of denies only');
    }
  }
});

test('every ticket: its answer is what the list decides, and both outcomes come up', () => {
  for (const level of Object.keys(FIREWALL_LEVELS)) {
    const rng = mulberry32(level.length);
    const outcomes = new Set();
    let lineQuestions = 0;
    for (let i = 0; i < 800; i++) {
      const t = firewallTicket(level, rng);
      const hit = firstMatch(t.rules, t.packet);
      assert.equal(new Set(t.choices).size, t.choices.length);
      if (t.kind === 'line') {
        lineQuestions++;
        assert.equal(t.choices.length, 4);
        assert.equal(t.choices[t.answer], hit < 0 ? 'Tiada (deny tersirat)' : `Baris ${(hit + 1) * 10}`);
      } else {
        assert.deepEqual(t.choices, ['DENY', 'PERMIT']);
        assert.equal(t.choices[t.answer].toLowerCase(), decide(t.rules, t.packet));
      }
      outcomes.add(decide(t.rules, t.packet));
      assert.equal(t.lines.length, t.rules.length);
      assert.ok(!t.explain.includes('undefined') && !t.packetLine.includes('undefined'));
    }
    assert.deepEqual([...outcomes].sort(), ['deny', 'permit'], level);
    if (level === 'susah') assert.ok(lineQuestions > 200 && lineQuestions < 600, `${lineQuestions}`);
    else assert.equal(lineQuestions, 0);
  }
});

test('most packets are not decided by the first line (the list has to be read)', () => {
  const rng = mulberry32(9);
  let later = 0;
  for (let i = 0; i < 500; i++) if (firewallTicket('sederhana', rng).hit !== 0) later++;
  assert.ok(later > 300, `${later} of 500`);
});
