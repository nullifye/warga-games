// Syif NOC: installation tickets ("Pasang"): which cable, which medium for a distance, how many
// switches for a lab, how many devices a PoE budget powers. Pure functions, no DOM
// (tests/pasang.test.mjs).
//
// Cables follow the textbook rule, stated on the ticket ("anggap tiada Auto-MDIX"): unlike devices
// (a PC, server, printer or access point to a switch; a router to a switch) take straight-through,
// like devices (switch to switch, router to router, PC to PC) and a PC straight to a router's
// Ethernet port take crossover, a console port takes a rollover cable, and a run over 100 m
// takes fibre. Media by distance keep clear of the edges: UTP up to 100 m, multimode fibre for a
// few hundred metres (1000BASE-SX reaches 550 m), single-mode for kilometres.
import { fourChoices, shuffled } from './subnet.js';

const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const num = (n) => n.toLocaleString('en-US');

export const PASANG_LEVELS = {
  mudah: { kinds: ['cable', 'media', 'wire'], cables: ['straight', 'cross'] },
  sederhana: { kinds: ['cable', 'media', 'switches', 'wire'], cables: ['straight', 'cross', 'console'] },
  susah: { kinds: ['cable', 'switches', 'poe', 'wire'], cables: ['straight', 'cross', 'console', 'fibre'] },
};

export const CABLES = ['Straight-through', 'Crossover', 'Rollover (konsol)', 'Gentian optik'];

// Device groups: an end device or a router port is "MDI", a switch port "MDI-X"; different
// sides take straight-through, the same side crossover.
const END = ['PC', 'Pelayan', 'Pencetak rangkaian', 'Access point', 'Telefon IP'];
const SIDE = { PC: 'mdi', Pelayan: 'mdi', 'Pencetak rangkaian': 'mdi', 'Access point': 'mdi', 'Telefon IP': 'mdi', Router: 'mdi', Switch: 'mdix' };

/** The right cable for a pair (no Auto-MDIX), or for a console port, or a long run. */
export function cableFor(a, b, { console = false, metres = 0 } = {}) {
  if (console) return 'Rollover (konsol)';
  if (metres > 100) return 'Gentian optik';
  return SIDE[a] === SIDE[b] ? 'Crossover' : 'Straight-through';
}

function cablePair(rng, want) {
  if (want === 'console') return { a: 'Laptop (port USB/serial)', b: pick(rng, ['Router', 'Switch']), opts: { console: true },
    text: (a, b) => `Konfigurasi awal: sambung laptop ke port konsol ${b}.` };
  if (want === 'fibre') {
    const m = int(rng, 180, 450);
    return { a: 'Switch', b: 'Switch', opts: { metres: m }, metres: m,
      text: () => `Sambung switch di dua bangunan yang ${m} m jauhnya.` };
  }
  const pairs = want === 'straight'
    ? [[pick(rng, END), 'Switch'], ['Router', 'Switch']]
    : [['Switch', 'Switch'], ['Router', 'Router'], ['PC', 'PC'], ['PC', 'Router']];
  const [a, b] = pick(rng, pairs);
  return { a, b, opts: {}, text: (x, y) => `Sambung ${x} ke ${y} (jarak pendek, dalam bilik yang sama).` };
}

function cableTicket(level, rng) {
  const want = pick(rng, PASANG_LEVELS[level].cables);
  const p = cablePair(rng, want);
  const right = cableFor(p.a, p.b, p.opts);
  const why = {
    'Straight-through': `${p.a} dan ${p.b} berada di sisi berbeza (peranti hujung atau router ke switch), jadi straight-through.`,
    Crossover: `${p.a} dan ${p.b} berada di sisi yang sama, jadi tanpa Auto-MDIX ia perlukan crossover.`,
    'Rollover (konsol)': 'Port konsol memerlukan kabel rollover (konsol), bukan kabel Ethernet biasa.',
    'Gentian optik': `UTP hanya hingga 100 m. ${p.metres} m memerlukan gentian optik.`,
  }[right];
  return { kind: 'cable', prompt: 'Kabel apa yang perlu dipasang? (Anggap tiada Auto-MDIX.)', note: p.text(p.a, p.b),
    lines: [`[${p.a}] ───?─── [${p.b}]`], choices: CABLES.slice(), answer: CABLES.indexOf(right), pair: [p.a, p.b], opts: p.opts, explain: why };
}

export const MEDIA = ['UTP Cat6', 'Gentian multimode', 'Gentian single-mode', 'Wi-Fi'];
export function mediaFor(metres) {
  if (metres <= 100) return 'UTP Cat6';
  if (metres <= 550) return 'Gentian multimode';
  return 'Gentian single-mode';
}

function mediaTicket(level, rng) {
  const band = pick(rng, ['utp', 'mm', 'sm']);
  // Single-mode up to 10 km, the reach of the 1000BASE-LX10 the explanation gives.
  const metres = band === 'utp' ? int(rng, 2, 9) * 10 : band === 'mm' ? int(rng, 15, 45) * 10 : int(rng, 2, 10) * 1000;
  const where = band === 'utp' ? 'dari bilik server ke makmal di tingkat yang sama'
    : band === 'mm' ? 'antara dua blok bangunan dalam kampus' : 'dari kampus induk ke kampus cawangan';
  const right = mediaFor(metres);
  const why = {
    'UTP Cat6': `${num(metres)} m masih dalam had 100 m bagi UTP, jadi Cat6 sudah memadai dan paling murah.`,
    'Gentian multimode': `${num(metres)} m melebihi 100 m (had UTP) tetapi dalam ratusan meter: multimode (cth. 1000BASE-SX hingga 550 m).`,
    'Gentian single-mode': `${num(metres)} m ialah jarak kilometer: single-mode (cth. 1000BASE-LX10 hingga 10 km).`,
  }[right];
  return { kind: 'media', prompt: 'Media apa yang paling sesuai untuk pautan berwayar ini?', note: `Pautan ${num(metres)} m, ${where}.`,
    lines: [`[Switch A] ── ${num(metres)} m ── [Switch B]`], choices: MEDIA.slice(), answer: MEDIA.indexOf(right), metres, explain: why };
}

/** Access switches with `ports` ports each, one kept for the uplink, for `pcs` PCs. */
export const switchesFor = (pcs, ports) => Math.ceil(pcs / (ports - 1));

function switchesTicket(level, rng) {
  const ports = pick(rng, [24, 48]);
  const pcs = int(rng, 30, level === 'susah' ? 300 : 120);
  const right = switchesFor(pcs, ports);
  const naive = Math.ceil(pcs / ports);
  const { choices, answer } = fourChoices(String(right), [String(naive), String(right + 1), String(Math.max(1, right - 1)), String(naive + 1)],
    () => String(int(rng, 1, right + 3)), rng);
  return { kind: 'switches', prompt: `Makmal baharu ada ${pcs} PC. Setiap switch ${ports} port, dan setiap switch guna 1 port untuk uplink ke switch teras. Berapa switch akses diperlukan?`,
    note: `${pcs} PC · switch ${ports} port · 1 uplink setiap switch`, lines: [`${pcs} PC ÷ (${ports} − 1) port`], choices, answer, pcs, ports,
    explain: `Setiap switch ada ${ports - 1} port untuk PC (1 untuk uplink). ${pcs} ÷ ${ports - 1} = ${(pcs / (ports - 1)).toFixed(2)}, dibundarkan ke atas: ${right} switch.${naive !== right ? ` (${naive} jika uplink dilupakan.)` : ''}` };
}

/**
 * A switch's PoE budget is spent at its ports: each powered port takes its class's full power at
 * the switch, more than reaches the device (some is lost in the cable). PoE (802.3af, class 3):
 * 15.4 W at the port, 12.95 W at the device; PoE+ (802.3at, class 4): 30 W and 25.5 W; class 2
 * (a basic IP phone): 7 W at the port.
 */
export const POE = [
  { name: 'access point (PoE+)', watts: 30, device: 25.5, std: 'PoE+ (802.3at)' },
  { name: 'kamera IP (PoE)', watts: 15.4, device: 12.95, std: 'PoE (802.3af)' },
  { name: 'telefon IP (PoE kelas 2)', watts: 7, device: 6.49, std: 'PoE kelas 2' },
];
export const poeCount = (budget, watts) => Math.floor(budget / watts);

function poeTicket(level, rng) {
  const budget = pick(rng, [370, 390, 740, 480]);
  const dev = pick(rng, POE);
  const right = poeCount(budget, dev.watts);
  // The usual slips: rounding up or to the nearest, and counting the device's watts, not the port's.
  const { choices, answer } = fourChoices(String(right), [String(poeCount(budget, dev.device)), String(right + 1), String(Math.round(budget / dev.watts)), String(right - 1)],
    () => String(int(rng, Math.max(1, right - 5), right + 5)), rng);
  return { kind: 'poe', prompt: `Switch ini ada bajet PoE ${budget} W. Berapa ${dev.name} paling banyak boleh dikuasakan serentak?`,
    note: `Bajet ${budget} W · ${dev.std}: ${num(dev.watts)} W di port switch (${num(dev.device)} W sampai ke peranti)`,
    lines: [`${budget} W ÷ ${num(dev.watts)} W`], choices, answer, budget, watts: dev.watts,
    explain: `Bajet dikira di port switch: ${dev.std} memperuntukkan ${num(dev.watts)} W setiap port (hanya ${num(dev.device)} W sampai ke peranti; selebihnya hilang dalam kabel). ${budget} ÷ ${num(dev.watts)} = ${(budget / dev.watts).toFixed(2)}. Kuasa tidak boleh melebihi bajet, jadi bundarkan ke bawah: ${right}.` };
}

// Wiring tickets ("wire"): a small lab drawn on the ticket. The player picks a cable, taps one port
// then another, and checks (WIRE_TRIES checks at most; each miss costs a quarter of the points).
// Mudah: 2 cables to named ports. Sederhana: 3, the PC into its VLAN's ports (the config says
// which). Susah: 5, the VLANs named apart from the ports, plus switch to switch and the console.
// The drawing's places are fixed (main.js); the ports asked for, the VLANs and who is who are not.
export const WIRE_TRIES = 3;
export const WIRE_DEVICES = {
  pca: { name: 'PC-A', ports: { eth: 'NIC' } },
  pcb: { name: 'PC-B', ports: { eth: 'NIC' } },
  lap: { name: 'Laptop', ports: { usb: 'USB' } },
  sw: { name: 'SW-AKSES', ports: { fa1: 'Fa0/1', fa2: 'Fa0/2', fa3: 'Fa0/3', fa4: 'Fa0/4', gi1: 'Gi0/1', gi2: 'Gi0/2' } },
  sw2: { name: 'SW-MAKMAL', ports: { gi1: 'Gi0/1' } },
  r: { name: 'R-KAMPUS', ports: { gi0: 'Gi0/0', gi1: 'Gi0/1', con: 'Konsol' } },
};
export const WIRE_CABLES = { straight: 'Straight-through', cross: 'Crossover', roll: 'Rollover (konsol)' };
const portLabel = (id) => { const [d, p] = id.split(':'); return WIRE_DEVICES[d].ports[p]; };
export const portName = (id) => `${WIRE_DEVICES[id.split(':')[0]].name} ${portLabel(id)}`;

function wireTicket(level, rng) {
  const need = []; // [one end, [the other end, or any of these], cable]
  const task = [];
  const lines = [];
  const sw = (p) => `sw:${p}`;
  if (level === 'mudah') {
    const p = pick(rng, ['fa1', 'fa2', 'fa3', 'fa4']);
    need.push(['pca:eth', [sw(p)], 'straight']);
    task.push(`PC-A ke port ${portLabel(sw(p))} switch.`);
  } else {
    // Two VLANs, one on Fa0/1-2 and one on Fa0/3-4; which is which, and their numbers, vary.
    const lo = int(rng, 1, 4) * 10, hi = lo + int(rng, 1, 4) * 10;
    const [nameLo, nameHi] = shuffled(['PELAJAR', 'STAF'], rng);
    const [onLow, onHigh] = level === 'susah' ? shuffled([lo, hi], rng) : [lo, hi];
    const named = { [lo]: nameLo, [hi]: nameHi };
    const ports = { [named[onLow]]: ['fa1', 'fa2'], [named[onHigh]]: ['fa3', 'fa4'] };
    if (level === 'susah') lines.push(`vlan ${lo}`, ` name ${nameLo}`, `vlan ${hi}`, ` name ${nameHi}`);
    const note = (v) => (level === 'susah' ? '' : `   ! ${named[v]}`);
    lines.push('interface range Fa0/1 - 2', ` switchport access vlan ${onLow}${note(onLow)}`,
      'interface range Fa0/3 - 4', ` switchport access vlan ${onHigh}${note(onHigh)}`);
    const [roleA, roleB] = shuffled(['PELAJAR', 'STAF'], rng);
    need.push(['pca:eth', ports[roleA].map(sw), 'straight']);
    if (level === 'susah') {
      need.push(['pcb:eth', ports[roleB].map(sw), 'straight']);
      task.push(`PC-A (${roleA}) dan PC-B (${roleB}) ke port VLAN masing-masing.`);
    } else task.push(`PC-A (${roleA}) ke port dalam VLAN ${roleA}.`);
  }
  const [up, other] = shuffled(['gi1', 'gi2'], rng);
  const rUp = pick(rng, ['gi0', 'gi1']);
  const uplink = () => { need.push([sw(up), [`r:${rUp}`], 'straight']); task.push(`Uplink ${portLabel(sw(up))} switch ke ${portLabel(`r:${rUp}`)} router.`); };
  const swsw = () => { need.push([sw(other), ['sw2:gi1'], 'cross']); task.push(`${portLabel(sw(other))} switch ke SW-MAKMAL (switch ke switch).`); };
  const konsol = () => { need.push(['lap:usb', ['r:con'], 'roll']); task.push('Laptop ke port konsol router.'); };
  if (level === 'mudah') pick(rng, [uplink, swsw])();
  else if (level === 'sederhana') { uplink(); pick(rng, [swsw, konsol])(); } else { uplink(); swsw(); konsol(); }
  const devices = [...new Set(need.flatMap(([a, bs]) => [a, ...bs].map((id) => id.split(':')[0])))];
  const solution = need.map(([a, bs, c]) => `${portName(a)} ↔ ${portName(bs[0])}${bs.length > 1 ? ` atau ${bs.slice(1).map(portLabel).join(', ')}` : ''} (${WIRE_CABLES[c]})`);
  return { kind: 'wire', prompt: 'Pasang kabel ikut tugasan. (Anggap tiada Auto-MDIX.)', note: task.join('\n'), lines, devices, need,
    fast: 8 * need.length, choices: [solution.join(' · '), 'Tidak siap'], answer: 0,
    // The wiring itself is the answer (drawn on the ticket, listed in the review); this is the rule.
    explain: 'Straight-through: peranti berlainan jenis (PC atau router ke switch). Crossover: sama jenis (switch ke switch). Rollover: port konsol.'
      + (level === 'mudah' ? '' : ' Port PC ikut VLAN dalam config.') };
}

/** Checks the cables `links` ([{ a, b, cable }]) against a wire ticket: a row per cable needed, and any extra. */
export function checkWiring(t, links) {
  const fits = (k, [a, bs]) => (k.a === a && bs.includes(k.b)) || (k.b === a && bs.includes(k.a));
  const rows = t.need.map((n) => {
    const k = links.find((x) => fits(x, n));
    if (k) return k.cable === n[2] ? { ok: true, text: `${portName(k.a)} ↔ ${portName(k.b)}` } : { ok: false, text: `${portName(k.a)} ↔ ${portName(k.b)}: jenis kabel salah.` };
    return { ok: false, text: links.some((x) => x.a === n[0] || x.b === n[0]) ? `${portName(n[0])} disambung ke port yang salah.` : `${portName(n[0])} belum disambung.` };
  });
  for (const k of links) if (!t.need.some((n) => fits(k, n) || k.a === n[0] || k.b === n[0])) rows.push({ ok: false, text: `Kabel lebihan: ${portName(k.a)} ↔ ${portName(k.b)}.` });
  return { rows, done: rows.every((r) => r.ok) };
}

export function pasangTicket(level, rng, kind = pick(rng, PASANG_LEVELS[level].kinds)) {
  if (kind === 'wire') return wireTicket(level, rng);
  if (kind === 'cable') return cableTicket(level, rng);
  if (kind === 'media') return mediaTicket(level, rng);
  if (kind === 'switches') return switchesTicket(level, rng);
  if (kind === 'poe') return poeTicket(level, rng);
  throw new Error(`unknown pasang kind ${kind}`);
}
