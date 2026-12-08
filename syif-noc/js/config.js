// Syif NOC: configuration tickets, in Cisco IOS style. Three formats:
//   command — "Pilih arahan": the commands that do a task, among near misses;
//   fault   — "Cari kesilapan": a numbered running-config with a symptom; which line is wrong;
//   show    — "Ramal show": what a show command would say for the config.
// Each config is written from a small model (a router or a switch); a fault is one change to the
// model. Pure functions, no DOM (tests/config.test.mjs checks the answers by parsing the text).
//
// Wrong commands either don't parse on IOS (a /24 where a mask goes, a wildcard where a mask goes,
// a host address with a network mask) or plainly do something else (the wrong VLAN, "out" for
// "in"). Nothing that some IOS versions would quietly accept is marked wrong.
import { ipToInt, intToIp, maskOf, wildcardOf, networkOf, broadcastOf, blockOf, sameSubnet, fourChoices, shuffled } from './subnet.js';

const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const ip = intToIp;
const mask = (p) => ip(maskOf(p));
const range = (net, p) => `${ip(net)} – ${ip(broadcastOf(net, p))}`;

export const CONFIG_LEVELS = {
  mudah: {
    lanPrefixes: [24],
    command: ['ifaceIp', 'defaultRoute', 'accessVlan'],
    fault: ['shutdown', 'accessWrong'],
    show: ['status', 'ifaceAddr', 'vlanOf'],
  },
  sederhana: {
    lanPrefixes: [24, 25, 26],
    command: ['ifaceIp', 'defaultRoute', 'accessVlan', 'staticRoute', 'trunkAdd'],
    fault: ['shutdown', 'wrongIp', 'accessWrong', 'trunkMissing'],
    show: ['status', 'vlanOf', 'route'],
  },
  susah: {
    lanPrefixes: [24, 25, 26, 27, 28],
    command: ['staticRoute', 'trunkAdd', 'aclApply', 'ospf'],
    fault: ['wrongIp', 'badNextHop', 'trunkMissing', 'accessWrong'],
    show: ['route', 'vlanOf', 'status'],
  },
};
export const FORMATS = ['command', 'fault', 'show'];

const SITES = ['FSKM', 'PTAR', 'KOLEJ', 'FKE', 'HEP', 'BENDAHARI', 'SUKAN', 'MAKMAL'];
const VLAN_NAMES = ['STAF', 'PELAJAR', 'MAKMAL', 'PENTADBIRAN', 'TETAMU', 'CCTV', 'VOIP', 'WIFI'];

// ---------- models ----------

/** A branch router: Gi0/0 to the campus core on a /30, Gi0/1 and Gi0/2 to two LANs, a default route. */
export function routerModel(rng, level) {
  const L = CONFIG_LEVELS[level];
  const a = int(rng, 1, 60);
  const lan = (lo, hi) => {
    const p = pick(rng, L.lanPrefixes);
    const net = networkOf(ipToInt(`10.${a}.${int(rng, lo, hi)}.${int(rng, 0, 255)}`), p);
    return { net, p, gw: net + 1 };
  };
  const wanNet = ipToInt(`172.16.${int(rng, 0, 255)}.${4 * int(rng, 0, 63)}`);
  return {
    host: `R-${pick(rng, SITES)}`,
    a,
    wan: { net: wanNet, p: 30, gw: wanNet + 1 },
    isp: wanNet + 2,
    lans: [lan(1, 90), lan(100, 190)],
    shut: [false, false, false], // per Gi0/n
    defaultNh: wanNet + 2,
    statics: [], // { net, p, nh }
  };
}

/** The model's running-config, line by line (no descriptions, to keep it short on a phone). */
export function routerLines(m) {
  const out = [`hostname ${m.host}`, '!'];
  [m.wan, ...m.lans].forEach((s, n) => {
    out.push(`interface GigabitEthernet0/${n}`, ` ip address ${ip(s.gw)} ${mask(s.p)}`, m.shut[n] ? ' shutdown' : ' no shutdown', '!');
  });
  for (const r of m.statics) out.push(`ip route ${ip(r.net)} ${mask(r.p)} ${ip(r.nh)}`);
  out.push(`ip route 0.0.0.0 0.0.0.0 ${ip(m.defaultNh)}`);
  return out;
}

/** An access switch: two VLANs, a port in each, an uplink trunk carrying both. */
export function switchModel(rng) {
  const [va, vb] = shuffled([10, 20, 30, 40, 50, 60, 99], rng).slice(0, 2).sort((x, y) => x - y);
  const [na, nb] = shuffled(VLAN_NAMES, rng).slice(0, 2);
  const [pa, pb] = shuffled([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], rng).slice(0, 2).sort((x, y) => x - y);
  return {
    host: `SW-${pick(rng, SITES)}`,
    vlans: [{ id: va, name: na }, { id: vb, name: nb }],
    ports: [{ port: pa, vlan: va }, { port: pb, vlan: vb }],
    trunkAllowed: [va, vb],
  };
}

export function switchLines(m) {
  const out = [`hostname ${m.host}`, '!'];
  for (const v of m.vlans) out.push(`vlan ${v.id}`, ` name ${v.name}`);
  out.push('!');
  for (const p of m.ports) out.push(`interface FastEthernet0/${p.port}`, ' switchport mode access', ` switchport access vlan ${p.vlan}`, '!');
  out.push('interface GigabitEthernet0/1', ' switchport mode trunk', ` switchport trunk allowed vlan ${m.trunkAllowed.join(',')}`);
  return out;
}

const vlanLabel = (m, id) => {
  const v = m.vlans.find((x) => x.id === id);
  return v ? `VLAN ${id} (${v.name})` : `VLAN ${id}`;
};

// ---------- Pilih arahan ----------

function commandTicket(kind, level, rng) {
  const r = routerModel(rng, level);
  const block = (...lines) => lines.join('\n');
  let prompt, correct, wrong, explain, params;
  const n = int(rng, 1, 2);
  const s = r.lans[n - 1];
  const ifc = `interface GigabitEthernet0/${n}`;

  if (kind === 'ifaceIp') {
    params = { n, ip: ip(s.gw), p: s.p };
    prompt = `Tetapkan ${ip(s.gw)}/${s.p} pada Gi0/${n} dan hidupkan port itu.`;
    correct = block(ifc, ` ip address ${ip(s.gw)} ${mask(s.p)}`, ' no shutdown');
    wrong = [
      block(ifc, ` ip address ${ip(s.gw)}/${s.p}`, ' no shutdown'),
      block(ifc, ` ip address ${ip(s.gw)} ${mask(s.p)}`),
      block(ifc, ` ip address ${ip(s.gw)} ${mask(s.p === 24 ? 16 : s.p - 1)}`, ' no shutdown'),
      block(ifc, ` ip address ${mask(s.p)} ${ip(s.gw)}`, ' no shutdown'),
    ];
    explain = `IOS menerima mask penuh, bukan /${s.p}: ip address ${ip(s.gw)} ${mask(s.p)}. Port router mati secara lalai, jadi perlu no shutdown.`;
  } else if (kind === 'defaultRoute') {
    params = { nh: ip(r.isp) };
    prompt = `Hantar semua trafik yang tiada laluan lain ke router ISP ${ip(r.isp)}.`;
    correct = `ip route 0.0.0.0 0.0.0.0 ${ip(r.isp)}`;
    wrong = [`ip route 0.0.0.0/0 ${ip(r.isp)}`, `ip route ${ip(r.isp)} 0.0.0.0 0.0.0.0`, `ip route 0.0.0.0 0.0.0.0 ${ip(r.wan.gw)}`];
    explain = `Laluan default: rangkaian 0.0.0.0 dengan mask 0.0.0.0, kemudian next-hop ${ip(r.isp)}. ${ip(r.wan.gw)} ialah alamat router ini sendiri, bukan next-hop.`;
  } else if (kind === 'staticRoute') {
    const p = pick(rng, [16, 20, 22, 23, 24]);
    const dst = networkOf(ipToInt(`10.${(r.a + 61) % 250}.${int(rng, 0, 255)}.0`), p);
    params = { net: ip(dst), p, nh: ip(r.isp) };
    prompt = `Tambah laluan statik ke ${ip(dst)}/${p} melalui ${ip(r.isp)}.`;
    correct = `ip route ${ip(dst)} ${mask(p)} ${ip(r.isp)}`;
    wrong = [
      `ip route ${ip(dst)} ${ip(wildcardOf(p))} ${ip(r.isp)}`,
      `ip route ${ip(dst)}/${p} ${ip(r.isp)}`,
      `ip route ${ip(r.isp)} ${mask(p)} ${ip(dst)}`,
      `ip route ${ip(dst + 5)} ${mask(p)} ${ip(r.isp)}`,
    ];
    explain = `Susunannya: ip route <rangkaian> <mask> <next-hop>. Mask ${mask(p)}, bukan wildcard ${ip(wildcardOf(p))} (itu untuk ACL dan OSPF); alamat mesti alamat rangkaian, ${ip(dst)}.`;
  } else if (kind === 'accessVlan' || kind === 'trunkAdd') {
    const sw = switchModel(rng);
    const [A, B] = sw.vlans;
    const port = sw.ports[1].port;
    if (kind === 'accessVlan') {
      params = { port, vlan: B.id };
      prompt = `Jadikan Fa0/${port} port akses dalam VLAN ${B.id} (${B.name}).`;
      const fa = `interface FastEthernet0/${port}`;
      correct = block(fa, ' switchport mode access', ` switchport access vlan ${B.id}`);
      wrong = [
        block(fa, ' switchport mode trunk', ` switchport trunk allowed vlan ${B.id}`),
        block(fa, ' switchport mode access', ` switchport vlan ${B.id}`),
        block(fa, ' switchport mode access', ` switchport access vlan ${A.id}`),
      ];
      explain = `Port akses: switchport mode access, kemudian switchport access vlan ${B.id}. "switchport vlan" bukan arahan IOS; mod trunk membawa banyak VLAN dan bukan untuk PC.`;
    } else {
      const extra = pick(rng, [70, 80, 88, 100, 110].filter((v) => v !== A.id && v !== B.id));
      params = { vlan: extra };
      prompt = `Trunk Gi0/1 kini membawa VLAN ${A.id},${B.id}. Benarkan VLAN ${extra} juga, tanpa membuang yang sedia ada.`;
      const gi = 'interface GigabitEthernet0/1';
      correct = block(gi, ` switchport trunk allowed vlan add ${extra}`);
      wrong = [
        block(gi, ` switchport trunk allowed vlan ${extra}`),
        block(gi, ` switchport trunk native vlan ${extra}`),
        block(gi, ` switchport trunk allowed vlan remove ${extra}`),
      ];
      explain = `"allowed vlan ${extra}" tanpa "add" menggantikan seluruh senarai: VLAN ${A.id} dan ${B.id} akan terputus. Gunakan "allowed vlan add ${extra}".`;
    }
    return { kind, format: 'command', device: sw.host, prompt, params, correct,
      lines: [`${sw.host}# configure terminal`, `${sw.host}(config)#`], ...fourChoices(correct, wrong, () => null, rng), explain };
  } else if (kind === 'aclApply') {
    const acl = pick(rng, [101, 110, 120, 150]);
    params = { n, acl };
    prompt = `Tapis trafik yang MASUK ke router dari LAN di Gi0/${n} dengan ACL ${acl}.`;
    correct = block(ifc, ` ip access-group ${acl} in`);
    wrong = [block(ifc, ` ip access-group ${acl} out`), block(ifc, ` access-class ${acl} in`), block(ifc, ` ip access-list ${acl} in`)];
    explain = `ACL dipasang pada interface dengan ip access-group, dan "in" ialah trafik yang masuk ke router dari port itu. access-class untuk talian VTY, bukan interface.`;
  } else if (kind === 'ospf') {
    params = { net: ip(s.net), p: s.p };
    prompt = `Aktifkan OSPF (proses 1, area 0) untuk LAN ${ip(s.net)}/${s.p} di Gi0/${n}.`;
    correct = block('router ospf 1', ` network ${ip(s.net)} ${ip(wildcardOf(s.p))} area 0`);
    wrong = [
      block('router ospf 1', ` network ${ip(s.net)}/${s.p} area 0`),
      block('router ospf 1', ` network ${ip(s.net)} ${ip(wildcardOf(s.p))}`),
      block('router ospf', ` network ${ip(s.net)} ${ip(wildcardOf(s.p))} area 0`),
    ];
    explain = `Arahan network dalam OSPF menggunakan wildcard (${ip(wildcardOf(s.p))} untuk /${s.p}) dan mesti menyebut area. "router ospf" perlukan nombor proses.`;
  } else throw new Error(`unknown command kind ${kind}`);
  return { kind, format: 'command', device: r.host, prompt, params, correct,
    lines: [`${r.host}# configure terminal`, `${r.host}(config)#`], ...fourChoices(correct, wrong, () => null, rng), explain };
}

// ---------- Cari kesilapan ----------

const numbered = (lines) => lines.map((l, i) => `${String(i + 1).padStart(2)} ${l}`);
const lineChoice = (lines, i) => `Baris ${i + 1}: ${lines[i].trim()}`;

/** Four line choices: the faulty one, then lines of the same sort (same first word), then any. */
function faultChoices(lines, bad, rng) {
  const word = (l) => l.trim().split(' ')[0];
  const real = lines.map((l, i) => i).filter((i) => i !== bad && lines[i] !== '!' && !lines[i].startsWith('hostname'));
  const alike = shuffled(real.filter((i) => word(lines[i]) === word(lines[bad])), rng);
  const rest = shuffled(real.filter((i) => word(lines[i]) !== word(lines[bad])), rng);
  const picks = [bad, ...[...alike, ...rest].slice(0, 3)].sort((x, y) => x - y);
  return { choices: picks.map((i) => lineChoice(lines, i)), answer: picks.indexOf(bad) };
}

function faultTicket(kind, level, rng) {
  if (kind === 'accessWrong' || kind === 'trunkMissing') {
    const m = switchModel(rng);
    const [A, B] = m.vlans;
    let note, explain;
    if (kind === 'accessWrong') {
      m.ports[1].vlan = A.id;
      note = `Peranti ${B.name} di Fa0/${m.ports[1].port} sepatutnya dalam VLAN ${B.id} (${B.name}), tetapi ia mendapat alamat rangkaian ${A.name}.`;
    } else {
      m.trunkAllowed = [A.id];
      note = `Peranti dalam VLAN ${B.id} (${B.name}) tidak dapat sampai ke router di hujung trunk Gi0/1. VLAN ${A.id} tiada masalah.`;
    }
    const lines = switchLines(m);
    const bad = kind === 'accessWrong'
      ? lines.indexOf(`interface FastEthernet0/${m.ports[1].port}`) + 2
      : lines.findIndex((l) => l.startsWith(' switchport trunk allowed vlan'));
    explain = kind === 'accessWrong'
      ? `Baris ${bad + 1}: Fa0/${m.ports[1].port} diletak dalam VLAN ${A.id}. Sepatutnya switchport access vlan ${B.id}.`
      : `Baris ${bad + 1}: trunk hanya membenarkan VLAN ${A.id}, jadi bingkai VLAN ${B.id} tidak dibawa. Tambah dengan switchport trunk allowed vlan add ${B.id}.`;
    return { kind, format: 'fault', device: m.host, model: m, prompt: 'Baris mana yang menyebabkan masalah ini?', note,
      lines: numbered(lines), raw: lines, faultLine: bad, ...faultChoices(lines, bad, rng), explain };
  }
  const m = routerModel(rng, level);
  const n = int(rng, 1, 2);
  const s = m.lans[n - 1];
  let note, explain, find;
  if (kind === 'shutdown') {
    m.shut[n] = true;
    note = `Pengguna LAN ${ip(s.net)}/${s.p} di Gi0/${n} tidak dapat ping gateway ${ip(s.gw)}. Kabel dan suis sudah disemak.`;
    find = (lines) => lines.indexOf(`interface GigabitEthernet0/${n}`) + 2;
    explain = (b) => `Baris ${b + 1}: "shutdown" mematikan Gi0/${n} (administratively down). Gantikan dengan no shutdown.`;
  } else if (kind === 'wrongIp') {
    const wrongNet = (s.net + blockOf(s.p)) >>> 0; // the next block: outside the hosts' subnet
    const host = s.net + int(rng, 2, blockOf(s.p) - 2);
    m.lans[n - 1] = { ...s, gw: wrongNet + 1 };
    note = `Host ${ip(host)}/${s.p} dengan gateway ${ip(s.gw)} di Gi0/${n} tidak dapat ping gateway.`;
    find = (lines) => lines.indexOf(`interface GigabitEthernet0/${n}`) + 1;
    explain = (b) => `Baris ${b + 1}: Gi0/${n} diberi ${ip(wrongNet + 1)}, di luar subnet host (${range(s.net, s.p)}). Sepatutnya ip address ${ip(s.gw)} ${mask(s.p)}.`;
  } else if (kind === 'badNextHop') {
    m.defaultNh = (m.wan.net + 4 * int(rng, 1, 3) + 2) >>> 0; // in a neighbouring /30, not this one
    note = `Rangkaian dalaman tidak dapat keluar ke kampus. Router teras ialah ${ip(m.isp)}, di hujung Gi0/0.`;
    find = (lines) => lines.findIndex((l) => l.startsWith('ip route 0.0.0.0'));
    explain = (b) => `Baris ${b + 1}: next-hop ${ip(m.defaultNh)} tiada dalam mana-mana rangkaian tersambung (Gi0/0 ialah ${range(m.wan.net, 30)}). Sepatutnya ${ip(m.isp)}.`;
  } else throw new Error(`unknown fault kind ${kind}`);
  const lines = routerLines(m);
  const bad = find(lines);
  return { kind, format: 'fault', device: m.host, model: m, prompt: 'Baris mana yang menyebabkan masalah ini?', note,
    lines: numbered(lines), raw: lines, faultLine: bad, ...faultChoices(lines, bad, rng), explain: explain(bad) };
}

// ---------- Ramal show ----------

export const STATUS = ['up / up', 'administratively down / down', 'down / down', 'up / down'];

/** Longest-prefix match over connected networks and routes: { label, p } of the winner. */
export function lookup(routes, dst) {
  let best = null;
  for (const r of routes) if (sameSubnet(dst, r.net, r.p) && (!best || r.p > best.p)) best = r;
  return best;
}

function showTicket(kind, level, rng) {
  if (kind === 'vlanOf') {
    const m = switchModel(rng);
    const free = pick(rng, [13, 14, 15, 16, 20, 24].filter((p) => !m.ports.some((x) => x.port === p)));
    const which = pick(rng, ['a', 'b', 'trunk', 'free']);
    const port = which === 'a' ? `Fa0/${m.ports[0].port}` : which === 'b' ? `Fa0/${m.ports[1].port}` : which === 'trunk' ? 'Gi0/1' : `Fa0/${free}`;
    const options = [vlanLabel(m, m.vlans[0].id), vlanLabel(m, m.vlans[1].id), 'VLAN 1 (default)', 'Tiada (port trunk)'];
    const answer = { a: 0, b: 1, free: 2, trunk: 3 }[which];
    const why = {
      a: `Fa0/${m.ports[0].port} ialah port akses dalam VLAN ${m.ports[0].vlan}.`,
      b: `Fa0/${m.ports[1].port} ialah port akses dalam VLAN ${m.ports[1].vlan}.`,
      free: `Fa0/${free} tidak dikonfigurasi, jadi ia kekal dalam VLAN 1, VLAN lalai.`,
      trunk: 'Gi0/1 ialah port trunk. Port trunk tidak disenaraikan di bawah mana-mana VLAN dalam show vlan brief.',
    }[which];
    return { kind, format: 'show', device: m.host, model: m, port, prompt: `Dalam show vlan brief, ${port} disenaraikan di bawah VLAN mana?`,
      lines: switchLines(m), choices: options, answer, explain: why };
  }
  const m = routerModel(rng, level);
  if (kind === 'status' || kind === 'ifaceAddr') {
    const n = int(rng, 0, 2);
    if (kind === 'status') {
      if (rng() < 0.5) m.shut[int(rng, 0, 2)] = true;
      const down = m.shut[n];
      return { kind, format: 'show', device: m.host, model: m, iface: n,
        prompt: `Semua kabel disambung dan peranti di hujung lain hidup. Dalam show ip interface brief, apakah Status / Protocol bagi Gi0/${n}?`,
        lines: routerLines(m), choices: STATUS.slice(), answer: down ? 1 : 0,
        explain: down
          ? `Gi0/${n} ada "shutdown", jadi ia administratively down / down, walaupun kabelnya disambung.`
          : `Gi0/${n} ada "no shutdown", kabel disambung dan hujung lain hidup: up / up.` };
    }
    const all = [m.wan, ...m.lans].map((x) => ip(x.gw));
    const { choices, answer } = fourChoices(all[n], [...all.filter((_, i) => i !== n), 'unassigned'], () => null, rng);
    return { kind, format: 'show', device: m.host, model: m, iface: n, prompt: `Dalam show ip interface brief, apakah IP-Address bagi Gi0/${n}?`,
      lines: routerLines(m), choices, answer, explain: `Lihat blok interface GigabitEthernet0/${n}: ip address ${all[n]}.` };
  }
  if (kind === 'route') {
    // Two routes to one place, one inside the other, through two routers on LAN 2, then the default.
    const b = (m.a + 61) % 250;
    const big = { net: ipToInt(`10.${b}.0.0`), p: 16, nh: m.lans[1].net + 2 };
    const small = { net: ipToInt(`10.${b}.${int(rng, 0, 255)}.0`), p: 24, nh: m.lans[1].net + 3 };
    m.statics = [big, small];
    const which = pick(rng, ['small', 'big', 'lan', 'default']);
    let dst;
    if (which === 'small') dst = small.net + int(rng, 1, 254);
    else if (which === 'big') {
      do dst = big.net + int(rng, 1, 65534); while (sameSubnet(dst, small.net, 24));
    } else if (which === 'lan') dst = m.lans[0].net + int(rng, 1, blockOf(m.lans[0].p) - 2);
    else dst = ipToInt(`192.168.${int(rng, 0, 255)}.${int(rng, 1, 254)}`);
    const labels = {
      small: `via ${ip(small.nh)}`, big: `via ${ip(big.nh)}`, default: `via ${ip(m.isp)} (default)`, lan: 'Gi0/1 (tersambung terus)',
    };
    const order = ['small', 'big', 'default', 'lan'];
    const why = {
      small: `${ip(dst)} padan dengan ${ip(big.net)}/16 dan ${ip(small.net)}/24; prefix paling panjang menang, /24: via ${ip(small.nh)}.`,
      big: `${ip(dst)} padan dengan ${ip(big.net)}/16 sahaja (bukan ${ip(small.net)}/24): via ${ip(big.nh)}.`,
      lan: `${ip(dst)} berada dalam LAN Gi0/1 (${range(m.lans[0].net, m.lans[0].p)}), laluan tersambung, jadi dihantar terus keluar Gi0/1.`,
      default: `${ip(dst)} tidak padan dengan mana-mana laluan lain, jadi ia ikut laluan default 0.0.0.0/0 via ${ip(m.isp)}.`,
    };
    return { kind, format: 'show', device: m.host, model: m, dst: ip(dst),
      prompt: `Ke mana router menghantar paket untuk ${ip(dst)}?`, lines: routerLines(m),
      choices: order.map((k) => labels[k]), answer: order.indexOf(which), explain: why[which] };
  }
  throw new Error(`unknown show kind ${kind}`);
}

/** One configuration ticket: a format and a kind drawn for `level`. */
export function configTicket(level, rng, format = pick(rng, FORMATS)) {
  const kind = pick(rng, CONFIG_LEVELS[level][format]);
  if (format === 'command') return commandTicket(kind, level, rng);
  if (format === 'fault') return faultTicket(kind, level, rng);
  return showTicket(kind, level, rng);
}
export { commandTicket, faultTicket, showTicket };
