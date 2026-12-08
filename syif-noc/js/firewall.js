// Syif NOC: firewall tickets. An access list (ACL) is read from the top; the first line that
// matches a packet decides it (permit or deny), and a packet no line matches is denied (the
// implicit "deny ip any any" at the end). Pure functions, no DOM (tests/firewall.test.mjs).
//
// A rule: { action: 'permit'|'deny', proto: 'tcp'|'udp'|'icmp'|'ip', src: null | { net, p }, port }
// where src null is "any", proto 'ip' matches every packet, and `port` (the destination port, "eq")
// is only ever set on tcp or udp rules. A packet: { proto, src, dst, port } (port null for icmp).
import { ipToInt, intToIp, networkOf, broadcastOf, wildcardOf, sameSubnet, shuffled } from './subnet.js';

export const SERVICES = [
  { name: 'SSH', proto: 'tcp', port: 22 },
  { name: 'Telnet', proto: 'tcp', port: 23 },
  { name: 'SMTP', proto: 'tcp', port: 25 },
  { name: 'DNS', proto: 'udp', port: 53 },
  { name: 'HTTP', proto: 'tcp', port: 80 },
  { name: 'NTP', proto: 'udp', port: 123 },
  { name: 'SNMP', proto: 'udp', port: 161 },
  { name: 'HTTPS', proto: 'tcp', port: 443 },
  { name: 'Syslog', proto: 'udp', port: 514 },
  { name: 'MySQL', proto: 'tcp', port: 3306 },
  { name: 'RDP', proto: 'tcp', port: 3389 },
];

/**
 * Per level: lines in the list; whether lines name a source subnet; whether a specific line is
 * set above a broader one of the other action (so the order matters); wildcard masks as on a
 * Cisco router instead of /prefix; and the share of "which line matches?" questions.
 */
export const FIREWALL_LEVELS = {
  mudah: { lines: 3, subnets: false, overlap: false, wildcard: false, whichLine: 0 },
  sederhana: { lines: 4, subnets: true, overlap: false, wildcard: false, whichLine: 0 },
  susah: { lines: 5, subnets: true, overlap: true, wildcard: true, whichLine: 0.5 },
};

const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, list) => list[Math.floor(rng() * list.length)];

export function matches(rule, pkt) {
  if (rule.proto !== 'ip' && rule.proto !== pkt.proto) return false;
  if (rule.src && !sameSubnet(pkt.src, rule.src.net, rule.src.p)) return false;
  if (rule.port != null && pkt.port !== rule.port) return false;
  return true;
}

/** The index of the first line that matches, or -1 (the implicit deny). */
export const firstMatch = (rules, pkt) => rules.findIndex((r) => matches(r, pkt));
export const decide = (rules, pkt) => {
  const i = firstMatch(rules, pkt);
  return i < 0 ? 'deny' : rules[i].action;
};

const lineNo = (i) => (i + 1) * 10;
const srcText = (src, wildcard) => {
  if (!src) return 'any';
  return wildcard ? `${intToIp(src.net)} ${intToIp(wildcardOf(src.p))}` : `${intToIp(src.net)}/${src.p}`;
};
export function ruleText(rule, i, wildcard = false) {
  return `${lineNo(i)} ${rule.action} ${rule.proto} ${srcText(rule.src, wildcard)} any${rule.port != null ? ` eq ${rule.port}` : ''}`;
}
export function packetText(pkt) {
  const svc = SERVICES.find((s) => s.proto === pkt.proto && s.port === pkt.port);
  if (pkt.proto === 'icmp') return `ICMP (ping) ${intToIp(pkt.src)} → ${intToIp(pkt.dst)}`;
  return `${pkt.proto.toUpperCase()} ${intToIp(pkt.src)} → ${intToIp(pkt.dst)}:${pkt.port}${svc ? ` (${svc.name})` : ''}`;
}

/** Why line `i` doesn't take the packet, in a few words. */
function missReason(rule, pkt, wildcard) {
  if (rule.proto !== 'ip' && rule.proto !== pkt.proto) return `protokol ${pkt.proto}, bukan ${rule.proto}`;
  if (rule.src && !sameSubnet(pkt.src, rule.src.net, rule.src.p)) {
    const net = rule.src.net, bc = broadcastOf(net, rule.src.p);
    return `sumber ${intToIp(pkt.src)} di luar ${srcText(rule.src, wildcard)} (${intToIp(net)} – ${intToIp(bc)})`;
  }
  return `port ${pkt.port ?? 'tiada'}, bukan ${rule.port}`;
}

/** The ACL read line by line for this packet, as the router would. */
export function explainPacket(rules, pkt, wildcard = false) {
  const hit = firstMatch(rules, pkt);
  const upTo = hit < 0 ? rules.length : hit;
  const steps = [];
  for (let i = 0; i < upTo; i++) steps.push(`Baris ${lineNo(i)}: tidak padan (${missReason(rules[i], pkt, wildcard)}).`);
  steps.push(hit < 0
    ? 'Tiada baris yang padan, jadi paket disekat oleh deny tersirat di hujung ACL.'
    : `Baris ${lineNo(hit)}: padan, jadi ${rules[hit].action.toUpperCase()}. Baris selepasnya tidak dibaca.`);
  return steps.join(' ');
}

/** A few related source subnets for one list: a /16, a smaller block inside it, and one apart. */
function subnetPool(rng, level) {
  const a = int(rng, 1, 60);
  const b = int(rng, 1, 250);
  const big = { net: ipToInt(`10.${a}.0.0`), p: 16 };
  // Susah: the inner block may be smaller than a /24, so its edge isn't on an octet.
  const innerP = level === 'susah' ? pick(rng, [24, 25, 26, 27]) : 24;
  const inner = { net: networkOf(ipToInt(`10.${a}.${b}.${int(rng, 0, 255)}`), innerP), p: innerP };
  const apart = { net: ipToInt(`172.16.${int(rng, 0, 255)}.0`), p: 24 };
  return [big, inner, apart];
}

const sameRule = (x, y) => x.proto === y.proto && x.port === y.port && (x.src?.net ?? -1) === (y.src?.net ?? -1) && (x.src?.p ?? -1) === (y.src?.p ?? -1);

/** A random line: a service (or, now and then, icmp or a whole-ip line), a source and an action. */
function randomRule(rng, L, pool) {
  const src = L.subnets ? pick(rng, [null, ...pool]) : null;
  const action = rng() < 0.5 ? 'permit' : 'deny';
  const roll = rng();
  if (roll < 0.1) return { action, proto: 'icmp', src, port: null };
  if (roll < 0.18 && src) return { action, proto: 'ip', src, port: null }; // "deny ip <subnet> any"
  const svc = pick(rng, SERVICES);
  return { action, proto: svc.proto, src, port: svc.port };
}

export function makeRules(level, rng) {
  const L = FIREWALL_LEVELS[level];
  const pool = subnetPool(rng, level);
  const rules = [];
  if (L.overlap) {
    // A specific line over a broader one for the same service, the other way round: the order
    // decides, as in a real list ("deny SSH from the lab, permit SSH from the campus").
    const svc = pick(rng, SERVICES);
    const action = rng() < 0.5 ? 'permit' : 'deny';
    const other = action === 'permit' ? 'deny' : 'permit';
    rules.push({ action, proto: svc.proto, src: pool[1], port: svc.port });
    rules.push({ action: other, proto: svc.proto, src: pool[0], port: svc.port });
  }
  for (let k = 0; rules.length < L.lines && k < 100; k++) {
    const r = randomRule(rng, L, pool);
    if (!rules.some((x) => sameRule(x, r))) rules.push(r);
  }
  // A list of denies only would make every answer DENY (the implicit deny says the same): one
  // line at least permits. (The overlapping pair, when there is one, already has a permit.)
  if (!rules.some((r) => r.action === 'permit')) rules[int(rng, 0, rules.length - 1)].action = 'permit';
  // The overlapping pair needn't sit at the top: move it down a line or two, keeping its order.
  if (L.overlap) {
    const pair = rules.splice(0, 2);
    rules.splice(int(rng, 0, rules.length - 1), 0, ...pair);
  }
  return { rules, pool };
}

/** A host somewhere in a subnet (never its network or broadcast address). */
const hostIn = (rng, s) => (s.net + int(rng, 1, 2 ** (32 - s.p) - 2)) >>> 0;

/** Candidate packets: services and sources taken from the list, with near misses. */
function randomPacket(rng, rules, pool) {
  const used = rules.filter((r) => r.port != null).map((r) => SERVICES.find((s) => s.port === r.port && s.proto === r.proto));
  const roll = rng();
  const svc = roll < 0.08 ? { proto: 'icmp', port: null } : roll < 0.75 && used.length ? pick(rng, used) : pick(rng, SERVICES);
  // A source in one of the list's subnets, just outside one, or from elsewhere.
  const s = pick(rng, pool);
  const where = rng();
  let src;
  if (where < 0.55) src = hostIn(rng, s);
  else if (where < 0.8) src = hostIn(rng, { net: (broadcastOf(s.net, s.p) + 1) >>> 0, p: s.p }); // the block just after
  else src = ipToInt(`192.168.${int(rng, 0, 255)}.${int(rng, 1, 254)}`);
  const dst = ipToInt(`10.0.${int(rng, 0, 9)}.${int(rng, 2, 250)}`);
  return { proto: svc.proto, src, dst, port: svc.port };
}

/** How many lines above the deciding one nearly took the packet (all but one test passed). */
function nearMisses(rules, pkt) {
  const hit = firstMatch(rules, pkt);
  const upTo = hit < 0 ? rules.length : hit;
  let n = 0;
  for (let i = 0; i < upTo; i++) {
    const r = rules[i];
    const tests = [r.proto === 'ip' || r.proto === pkt.proto, !r.src || sameSubnet(pkt.src, r.src.net, r.src.p), r.port == null || r.port === pkt.port];
    if (tests.filter(Boolean).length === 2) n++;
  }
  return n + (hit > 0 ? 0.5 : 0);
}

/**
 * One firewall ticket at `level`: the list, a packet, and either "permit or deny?" or (Susah, half
 * the time) "which line decides?". The packet is chosen to land on the drawn outcome with as many
 * near misses above it as can be found, so reading the list in order matters.
 */
export function firewallTicket(level, rng) {
  const L = FIREWALL_LEVELS[level];
  const { rules, pool } = makeRules(level, rng);
  const want = rng() < 0.5 ? 'permit' : 'deny';
  const cands = Array.from({ length: 40 }, () => randomPacket(rng, rules, pool));
  const fit = cands.filter((c) => decide(rules, c) === want);
  const from = fit.length ? fit : cands;
  let best = from[0], bestScore = -1;
  for (const c of from) {
    const s = nearMisses(rules, c);
    if (s > bestScore) { best = c; bestScore = s; }
  }
  const pkt = best;
  const hit = firstMatch(rules, pkt);
  const lines = rules.map((r, i) => ruleText(r, i, L.wildcard));
  const explain = explainPacket(rules, pkt, L.wildcard);
  const base = { kind: 'acl', rules, packet: pkt, lines, packetLine: packetText(pkt), explain, decision: decide(rules, pkt), hit };

  if (L.whichLine && rng() < L.whichLine) {
    // Four lines to choose from, in list order: the deciding one (or "none: implicit deny") and others.
    const all = [...rules.map((_, i) => i), -1];
    const others = shuffled(all.filter((i) => i !== hit), rng).slice(0, 3);
    const options = [hit, ...others].sort((x, y) => (x < 0 ? 99 : x) - (y < 0 ? 99 : y));
    return { ...base, kind: 'line', prompt: 'Baris ACL mana yang menentukan paket ini?',
      choices: options.map((i) => (i < 0 ? 'Tiada (deny tersirat)' : `Baris ${lineNo(i)}`)), answer: options.indexOf(hit) };
  }
  return { ...base, prompt: 'Paket ini dibenarkan atau disekat?', choices: ['DENY', 'PERMIT'], answer: base.decision === 'permit' ? 1 : 0 };
}
