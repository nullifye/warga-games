import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../../shared/rng.js';
import { ipToInt, intToIp, maskOf, wildcardOf, networkOf, sameSubnet } from '../js/subnet.js';
import { CONFIG_LEVELS, commandTicket, faultTicket, showTicket, configTicket, STATUS, routerLines, routerModel } from '../js/config.js';

const ip = ipToInt;
const prefixOf = (m) => 32 - Math.log2(2 ** 32 - ip(m));

// ---------- a small reader for the configs the game writes (the oracle) ----------

/** Interfaces { name, ip, p, shut } and routes { net, p, nh } of a router config. */
function readRouter(lines) {
  const ifs = [], routes = [];
  let cur = null;
  for (const l of lines) {
    let m;
    if ((m = l.match(/^interface GigabitEthernet0\/(\d)$/))) ifs.push(cur = { n: Number(m[1]), shut: false });
    else if ((m = l.match(/^ ip address (\S+) (\S+)$/))) Object.assign(cur, { ip: ip(m[1]), p: prefixOf(m[2]) });
    else if (l === ' shutdown') cur.shut = true;
    else if ((m = l.match(/^ip route (\S+) (\S+) (\S+)$/))) routes.push({ net: ip(m[1]), p: prefixOf(m[2]), nh: ip(m[3]) });
  }
  return { ifs, routes };
}

/** Access ports { port: vlan }, the trunk's allowed list, and the VLANs. */
function readSwitch(lines) {
  const access = {}, vlans = [];
  let cur = null, allowed = [];
  for (const l of lines) {
    let m;
    if ((m = l.match(/^vlan (\d+)$/))) vlans.push(Number(m[1]));
    else if ((m = l.match(/^interface (\S+)$/))) cur = m[1];
    else if ((m = l.match(/^ switchport access vlan (\d+)$/))) access[cur] = Number(m[1]);
    else if ((m = l.match(/^ switchport trunk allowed vlan (\S+)$/))) allowed = m[1].split(',').map(Number);
  }
  return { access, allowed, vlans };
}

const rngFor = (s) => mulberry32([...s].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) >>> 0);
const N = 300;

test('the router config reads back as its model', () => {
  const m = routerModel(mulberry32(1), 'susah');
  const { ifs, routes } = readRouter(routerLines(m));
  assert.equal(ifs.length, 3);
  assert.deepEqual(ifs.map((x) => x.ip), [m.wan, ...m.lans].map((s) => s.gw));
  assert.deepEqual(routes.at(-1), { net: 0, p: 0, nh: m.isp });
  for (const s of m.lans) assert.equal(networkOf(s.gw, s.p), s.net);
});

test('Pilih arahan: the right commands once, among distinct near misses that are valid-looking but wrong', () => {
  for (const [level, L] of Object.entries(CONFIG_LEVELS)) {
    for (const kind of L.command) {
      const rng = rngFor(level + kind);
      for (let i = 0; i < N; i++) {
        const t = commandTicket(kind, level, rng);
        assert.ok(t.choices.length === 4 || t.choices.length === 3, `${kind}: ${t.choices.length}`);
        assert.equal(new Set(t.choices).size, t.choices.length);
        assert.equal(t.choices[t.answer], t.correct);
        const c = t.correct, P = t.params;
        // The right answer, written again here from the ticket's numbers.
        if (kind === 'ifaceIp') assert.ok(c.includes(` ip address ${P.ip} ${intToIp(maskOf(P.p))}\n no shutdown`));
        if (kind === 'defaultRoute') assert.equal(c, `ip route 0.0.0.0 0.0.0.0 ${P.nh}`);
        if (kind === 'staticRoute') {
          assert.equal(c, `ip route ${P.net} ${intToIp(maskOf(P.p))} ${P.nh}`);
          assert.equal(networkOf(ip(P.net), P.p), ip(P.net)); // a network address, not a host
        }
        if (kind === 'accessVlan') assert.ok(c.endsWith(` switchport mode access\n switchport access vlan ${P.vlan}`));
        if (kind === 'trunkAdd') assert.ok(c.endsWith(` switchport trunk allowed vlan add ${P.vlan}`));
        if (kind === 'aclApply') assert.ok(c.endsWith(` ip access-group ${P.acl} in`));
        if (kind === 'ospf') assert.ok(c.endsWith(` network ${P.net} ${intToIp(wildcardOf(P.p))} area 0`) && c.startsWith('router ospf 1\n'));
        assert.ok(!/\d+\.\d+\.\d+\.\d+\/\d/.test(c), 'IOS takes masks, not /prefix');
        for (const s of [t.prompt, t.explain, ...t.choices]) assert.ok(!/undefined|NaN/.test(s), s);
      }
    }
  }
});

test('Cari kesilapan: one fault, on the line the answer names, and it explains the symptom', () => {
  for (const [level, L] of Object.entries(CONFIG_LEVELS)) {
    for (const kind of L.fault) {
      const rng = rngFor(level + kind + 'f');
      for (let i = 0; i < N; i++) {
        const t = faultTicket(kind, level, rng);
        const lines = t.raw;
        assert.equal(t.choices.length, 4);
        assert.equal(new Set(t.choices).size, 4);
        // The chosen line is the fault line, numbered from 1 as shown.
        assert.equal(t.choices[t.answer], `Baris ${t.faultLine + 1}: ${lines[t.faultLine].trim()}`);
        assert.equal(t.lines[t.faultLine].trim(), `${t.faultLine + 1} ${lines[t.faultLine]}`.trim());
        for (const c of t.choices) {
          const n = Number(c.match(/^Baris (\d+):/)[1]);
          assert.equal(c, `Baris ${n}: ${lines[n - 1].trim()}`);
        }
        if (kind === 'shutdown') {
          const { ifs } = readRouter(lines);
          assert.equal(ifs.filter((x) => x.shut).length, 1);
          assert.equal(lines[t.faultLine], ' shutdown');
        } else if (kind === 'wrongIp') {
          const [, host, p, gw] = t.note.match(/^Host (\S+)\/(\d+) dengan gateway (\S+)/);
          const { ifs } = readRouter(lines);
          const lan = ifs.find((x) => x.n === Number(t.note.match(/Gi0\/(\d)/)[1]));
          assert.ok(!sameSubnet(lan.ip, ip(host), Number(p)), 'the router is outside the hosts\' subnet');
          assert.ok(sameSubnet(ip(gw), ip(host), Number(p)), 'the gateway the hosts use is inside it');
          assert.ok(lines[t.faultLine].startsWith(` ip address ${intToIp(lan.ip)} `));
          // The other interfaces are fine: each is its own subnet's first address.
          for (const x of ifs.filter((y) => y !== lan)) assert.equal(x.ip, networkOf(x.ip, x.p) + 1);
        } else if (kind === 'badNextHop') {
          const { ifs, routes } = readRouter(lines);
          const def = routes.find((r) => r.p === 0);
          assert.ok(!ifs.some((x) => sameSubnet(def.nh, x.ip, x.p)), 'the default next hop is on no connected network');
          assert.ok(lines[t.faultLine].startsWith('ip route 0.0.0.0 0.0.0.0 '));
        } else if (kind === 'accessWrong') {
          const { access } = readSwitch(lines);
          const [, port, want] = t.note.match(/di (Fa0\/\d+) sepatutnya dalam VLAN (\d+)/);
          assert.notEqual(access[port.replace('Fa', 'FastEthernet')], Number(want));
          assert.equal(lines[t.faultLine], ` switchport access vlan ${access[port.replace('Fa', 'FastEthernet')]}`);
        } else if (kind === 'trunkMissing') {
          const { allowed } = readSwitch(lines);
          const want = Number(t.note.match(/VLAN (\d+)/)[1]);
          assert.ok(!allowed.includes(want));
          assert.ok(lines[t.faultLine].startsWith(' switchport trunk allowed vlan '));
        }
        assert.ok(!/undefined|NaN/.test(t.note + t.explain));
      }
    }
  }
});

test('Ramal show: the answer is what the config says (status, address, VLAN, longest-prefix route)', () => {
  for (const [level, L] of Object.entries(CONFIG_LEVELS)) {
    for (const kind of L.show) {
      const rng = rngFor(level + kind + 's');
      const seen = new Set();
      for (let i = 0; i < N; i++) {
        const t = showTicket(kind, level, rng);
        assert.equal(new Set(t.choices).size, t.choices.length);
        const right = t.choices[t.answer];
        seen.add(t.answer);
        if (kind === 'status') {
          const { ifs } = readRouter(t.lines);
          assert.equal(right, ifs[t.iface].shut ? STATUS[1] : STATUS[0]);
        } else if (kind === 'ifaceAddr') {
          assert.equal(right, intToIp(readRouter(t.lines).ifs[t.iface].ip));
        } else if (kind === 'vlanOf') {
          const { access } = readSwitch(t.lines);
          const name = t.port.replace('Fa', 'FastEthernet').replace('Gi', 'GigabitEthernet');
          const want = name === 'GigabitEthernet0/1' ? 'Tiada' : `VLAN ${access[name] ?? 1}`;
          assert.ok(right.startsWith(want), `${t.port}: ${right}`);
        } else if (kind === 'route') {
          const { ifs, routes } = readRouter(t.lines);
          const dst = ip(t.dst);
          const all = [...ifs.map((x) => ({ net: networkOf(x.ip, x.p), p: x.p, out: `Gi0/${x.n}` })), ...routes];
          const hits = all.filter((r) => sameSubnet(dst, r.net, r.p));
          const best = Math.max(...hits.map((r) => r.p));
          const winners = hits.filter((r) => r.p === best);
          assert.equal(winners.length, 1, 'one longest match');
          const w = winners[0];
          assert.ok(w.nh != null ? right.startsWith(`via ${intToIp(w.nh)}`) : right.startsWith(w.out), `${t.dst}: ${right}`);
          // Every next hop is on a connected network.
          for (const r of routes) assert.ok(ifs.some((x) => sameSubnet(r.nh, x.ip, x.p)));
        }
        assert.ok(!/undefined|NaN/.test(t.prompt + t.explain));
      }
      if (kind === 'status') assert.equal(seen.size, 2, 'both up and down come up');
      if (kind === 'vlanOf' || kind === 'route') assert.equal(seen.size, 4, `${kind}: ${[...seen]}`);
    }
  }
});

test('configTicket draws every format', () => {
  const rng = mulberry32(3);
  const formats = new Set();
  for (let i = 0; i < 60; i++) formats.add(configTicket('sederhana', rng).format);
  assert.deepEqual([...formats].sort(), ['command', 'fault', 'show']);
});
