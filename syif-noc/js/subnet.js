// Syif NOC: IPv4 subnetting, the maths and its tickets. Pure functions with an injected
// random-number generator, no DOM, so they are unit-tested (tests/subnet.test.mjs) and the
// Cabaran Harian gives everyone the same tickets.
//
// Addresses are unsigned 32-bit integers. JavaScript's bitwise operators work on signed 32-bit
// numbers, so every result is brought back with `>>> 0`, and a shift by 32 (which JavaScript
// takes as a shift by 0) is never made.

export const ipToInt = (s) => s.split('.').reduce((n, o) => n * 256 + Number(o), 0) >>> 0;
export const intToIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
export const maskOf = (p) => (p <= 0 ? 0 : (0xffffffff << (32 - p)) >>> 0);
export const wildcardOf = (p) => ~maskOf(p) >>> 0;
export const networkOf = (ip, p) => (ip & maskOf(p)) >>> 0;
export const broadcastOf = (ip, p) => (networkOf(ip, p) | wildcardOf(p)) >>> 0;
/** Addresses in a /p (the block size). */
export const blockOf = (p) => 2 ** (32 - p);
/** Hosts a /p can give out: all but the network and broadcast addresses (/31 and /32 aren't asked). */
export const usableHosts = (p) => (p >= 31 ? 0 : 2 ** (32 - p) - 2);
/** The smallest subnet (the longest prefix, up to /30) with room for `hosts` hosts. */
export function prefixFor(hosts) {
  for (let p = 30; p >= 1; p--) if (usableHosts(p) >= hosts) return p;
  return null;
}
export const sameSubnet = (a, b, p) => networkOf(a, p) === networkOf(b, p);
const wrap = (n) => ((n % 2 ** 32) + 2 ** 32) % 2 ** 32;

/**
 * What each level asks. prefixes: the prefix lengths given; fit: the prefixes a "how big a subnet
 * for N hosts" answer can be. Mudah stays in the last octet (/24 to /30); Sederhana crosses into
 * the third (/16 up); Susah goes down to /8 and adds wildcard masks and counting subnets.
 */
export const SUBNET_LEVELS = {
  mudah: { prefixes: [24, 30], fit: [24, 30], kinds: ['network', 'broadcast', 'hosts', 'mask'] },
  sederhana: { prefixes: [16, 30], fit: [22, 30], kinds: ['network', 'broadcast', 'first', 'last', 'hosts', 'same', 'fit'] },
  susah: { prefixes: [8, 30], fit: [16, 30], kinds: ['network', 'broadcast', 'last', 'same', 'fit', 'wildcard', 'count'] },
};

const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
export function shuffled(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Four choices: the answer and three distinct wrong ones, taken first from `wrong` (the usual
 * mistakes, in order) and then from `more()`, shuffled. Returns { choices, answer }.
 */
export function fourChoices(correct, wrong, more, rng) {
  const out = [correct];
  for (const w of wrong) if (out.length < 4 && w != null && !out.includes(w)) out.push(w);
  for (let k = 0; out.length < 4 && k < 200; k++) {
    const w = more();
    if (w != null && !out.includes(w)) out.push(w);
  }
  const choices = shuffled(out, rng);
  return { choices, answer: choices.indexOf(correct) };
}

/**
 * An address in a private range big enough for a /p, so the whole subnet stays private:
 * 10/8 for any prefix, 172.16/12 from /12, 192.168/16 from /16. Where the range has room, the
 * subnet sits at least MARGIN subnets in from either end, so the near misses among the choices
 * (a subnet or three before or after, the /p − 1 around it) and the other host of a "same subnet?"
 * ticket stay private too: an address outside the private ranges would give the answer away.
 * Only a /8 to /10 can't have that (10/8 is the one range it fits).
 */
const MARGIN = 3;
function privateBase(rng, p) {
  const ranges = [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]].filter(([, size]) => p >= size);
  const roomy = ranges.filter(([, size]) => 2 ** (p - size) >= 2 * MARGIN + 2);
  const [start, size] = pick(rng, roomy.length ? roomy : ranges);
  const subnets = 2 ** (p - size);
  const margin = roomy.length ? MARGIN : 0;
  const at = int(rng, margin, subnets - 1 - margin);
  return (ipToInt(start) + at * blockOf(p) + int(rng, 0, blockOf(p) - 1)) >>> 0;
}

/** A host inside a random /p: never its network or broadcast address. */
function hostIn(rng, p) {
  const net = networkOf(privateBase(rng, p), p);
  return { ip: (net + int(rng, 1, blockOf(p) - 2)) >>> 0, net, bc: broadcastOf(net, p) };
}

/** "/27: saiz blok 32 pada oktet ke-4." — the step that makes the rest follow. */
export function blockNote(p) {
  const k = p % 8;
  if (k === 0) return `/${p} jatuh tepat pada sempadan oktet: ${p / 8} oktet pertama ialah bahagian rangkaian.`;
  return `/${p}: saiz blok ${2 ** (8 - k)} pada oktet ke-${Math.floor(p / 8) + 1}.`;
}
const range = (net, bc) => `${intToIp(net)} – ${intToIp(bc)}`;
const num = (n) => n.toLocaleString('en-US');
const ip = intToIp;

/** One subnet ticket of `kind` at `level`: { kind, prompt, detail, choices, answer, explain }. */
export function subnetTicket(kind, level, rng) {
  const L = SUBNET_LEVELS[level];
  const p = int(rng, L.prefixes[0], L.prefixes[1]);
  const h = hostIn(rng, p);
  const step = blockOf(p);
  const nearNet = () => ip(wrap(h.net + step * pick(rng, [-3, -2, -1, 1, 2, 3])));
  const cidr = `${ip(h.ip)}/${p}`;
  const inRange = `${ip(h.ip)} berada dalam julat ${range(h.net, h.bc)}`;

  if (kind === 'network') {
    const { choices, answer } = fourChoices(ip(h.net), [
      ip(wrap(h.net + step)), ip(networkOf(h.ip, Math.min(30, p + 1))), ip(networkOf(h.ip, p - 1)), ip(h.ip), ip(wrap(h.net - step)),
    ], nearNet, rng);
    return { kind, prompt: 'Apakah alamat rangkaian?', detail: [cidr], choices, answer,
      explain: `${blockNote(p)} ${inRange}, jadi alamat rangkaian ialah ${ip(h.net)}.` };
  }
  if (kind === 'broadcast') {
    const { choices, answer } = fourChoices(ip(h.bc), [
      ip(wrap(h.bc + 1)), ip((h.bc - 1) >>> 0), ip(broadcastOf(h.ip, Math.min(30, p + 1))), ip(broadcastOf(h.ip, p - 1)),
    ], () => ip(wrap(h.bc + step * pick(rng, [-2, -1, 1, 2]))), rng);
    return { kind, prompt: 'Apakah alamat broadcast?', detail: [cidr], choices, answer,
      explain: `${blockNote(p)} ${inRange}; broadcast ialah alamat terakhir: ${ip(h.bc)}.` };
  }
  if (kind === 'first') {
    const { choices, answer } = fourChoices(ip(h.net + 1), [
      ip(h.net), ip(h.net + 2), ip(h.bc - 1), ip(networkOf(h.ip, Math.min(30, p + 1)) + 1),
    ], () => ip(wrap(h.net + 1 + step * pick(rng, [-1, 1]))), rng);
    return { kind, prompt: 'Apakah alamat host pertama yang boleh digunakan?', detail: [cidr], choices, answer,
      explain: `${blockNote(p)} ${inRange}. Host pertama = alamat rangkaian + 1 = ${ip(h.net + 1)}.` };
  }
  if (kind === 'last') {
    const { choices, answer } = fourChoices(ip(h.bc - 1), [
      ip(h.bc), ip(h.bc - 2), ip(h.net + 1), ip(broadcastOf(h.ip, Math.min(30, p + 1)) - 1),
    ], () => ip(wrap(h.bc - 1 + step * pick(rng, [-1, 1]))), rng);
    return { kind, prompt: 'Apakah alamat host terakhir yang boleh digunakan?', detail: [cidr], choices, answer,
      explain: `${blockNote(p)} ${inRange}. Host terakhir = broadcast − 1 = ${ip(h.bc - 1)}.` };
  }
  if (kind === 'hosts') {
    const { choices, answer } = fourChoices(num(usableHosts(p)), [
      num(step), num(step - 1), num(usableHosts(Math.min(30, p + 1))), num(usableHosts(p - 1)),
    ], () => num(2 ** int(rng, 2, 32 - L.prefixes[0]) - pick(rng, [0, 2])), rng);
    return { kind, prompt: 'Berapa host boleh digunakan dalam subnet ini?', detail: [cidr], choices, answer,
      explain: `/${p} ada ${32 - p} bit host: 2^${32 - p} = ${num(step)} alamat, tolak 2 (rangkaian dan broadcast) = ${num(usableHosts(p))} host.` };
  }
  if (kind === 'mask') {
    const m = (q) => (q >= 1 && q <= 32 ? ip(maskOf(q)) : null);
    const { choices, answer } = fourChoices(m(p), [m(p + 1), m(p - 1), m(p + 2), m(p - 2)], () => m(int(rng, 16, 30)), rng);
    return { kind, prompt: `Apakah subnet mask bagi /${p}?`, detail: [`/${p}`], choices, answer,
      explain: `/${p} bermaksud ${p} bit 1 dari kiri: ${m(p)}. ${blockNote(p)}` };
  }
  if (kind === 'wildcard') {
    const w = (q) => (q >= 1 && q <= 32 ? ip(wildcardOf(q)) : null);
    const { choices, answer } = fourChoices(w(p), [ip(maskOf(p)), w(p + 1), w(p - 1), w(p + 2)], () => w(int(rng, 8, 30)), rng);
    return { kind, prompt: `Apakah wildcard mask bagi /${p} (untuk ACL)?`, detail: [`/${p} · mask ${ip(maskOf(p))}`], choices, answer,
      explain: `Wildcard ialah songsangan mask: 255.255.255.255 − ${ip(maskOf(p))} = ${w(p)}.` };
  }
  if (kind === 'same') {
    const same = rng() < 0.5;
    // The other host: in the same subnet, or in the one just before or after it (a near miss).
    const otherNet = same ? h.net : wrap(h.net + step * pick(rng, [-1, 1]));
    const other = (otherNet + int(rng, 1, step - 2)) >>> 0;
    const choices = ['Ya, subnet sama', 'Tidak, subnet berbeza'];
    const why = same
      ? `${ip(other)} juga dalam julat itu.`
      : `${ip(other)} dalam ${range(otherNet, broadcastOf(otherNet, p))}.`;
    return { kind, prompt: 'Adakah kedua-dua host ini dalam subnet yang sama?', detail: [`${ip(h.ip)}/${p}`, `${ip(other)}/${p}`],
      choices, answer: same ? 0 : 1, same,
      explain: `${blockNote(p)} ${ip(h.ip)} dalam ${range(h.net, h.bc)}; ${why}` };
  }
  if (kind === 'fit') {
    const q = int(rng, L.fit[0], L.fit[1]);
    const hosts = int(rng, usableHosts(q + 1) + 1, usableHosts(q)); // needs exactly a /q
    const pre = (x) => (x >= 1 && x <= 30 ? `/${x}` : null);
    const { choices, answer } = fourChoices(pre(q), [pre(q + 1), pre(q - 1), pre(q + 2), pre(q - 2)], () => pre(int(rng, 8, 30)), rng);
    return { kind, prompt: `Sebuah unit perlukan ${num(hosts)} host. Apakah subnet paling kecil yang muat?`, detail: [`${num(hosts)} host`],
      choices, answer, hosts,
      explain: `${num(hosts)} host + 2 (rangkaian dan broadcast) = ${num(hosts + 2)} alamat. Blok terkecil yang muat ialah ${num(blockOf(q))} alamat, iaitu /${q} (${num(usableHosts(q))} host). /${q + 1} hanya ${num(usableHosts(q + 1))} host.` };
  }
  if (kind === 'count') {
    const from = int(rng, Math.max(L.prefixes[0], 16), 28);
    const to = int(rng, from + 1, Math.min(30, from + 8));
    const n = 2 ** (to - from);
    const { choices, answer } = fourChoices(num(n), [num(n * 2), num(n / 2), num(to - from), num(Math.max(1, n - 2))],
      () => num(2 ** int(rng, 1, 10)), rng);
    return { kind, prompt: `Berapa subnet /${to} boleh dibentuk daripada satu /${from}?`, detail: [`${ip(networkOf(h.ip, from))}/${from} → /${to}`],
      choices, answer,
      explain: `/${to} − /${from} = ${to - from} bit dipinjam, jadi 2^${to - from} = ${num(n)} subnet.` };
  }
  throw new Error(`unknown subnet kind ${kind}`);
}

/** A subnet ticket of a kind drawn for `level`. */
export function randomSubnetTicket(level, rng) {
  return subnetTicket(pick(rng, SUBNET_LEVELS[level].kinds), level, rng);
}
