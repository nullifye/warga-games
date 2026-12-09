// Syif NOC: diagnosis tickets ("Diagnos"). A user reports a fault; the ticket shows what was run on
// their PC (ipconfig, ping, nslookup, Test-NetConnection, tracert) or on the switch or router (show
// commands, its log), with the place's real settings when they matter, and the player names the
// cause. Each ticket is a small campus LAN with one thing wrong, and its clue is in the output.
//
// Variety: every cause comes in several versions (variants), each with its own clue and complaint:
// DHCP is an APIPA address, a failed renew or a full pool; DNS a name that won't resolve by ping, by
// nslookup or in the browser; and so on. A shift draws its diagnosis tickets from a deck (diagnosDeck):
// every cause of the level before any comes back, and each cause's versions in turn, so a shift of
// 15 never shows the same ticket twice in a row and rarely the same cause.
//
// The wrong choices are the usual first guesses that the clue rules out, never one it leaves open:
// a ping lost past the gateway is never offered with "a firewall blocks it" (it might), a DNS failure
// never with a blocked port (port 53 could be), a port shut by port security never with "cable or
// port". Pure functions, no DOM; tests/diagnos.test.mjs works every answer out again from the
// ticket's own lines.
import { ipToInt, intToIp, maskOf, networkOf, broadcastOf, fourChoices, shuffled } from './subnet.js';

const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const ip = intToIp;
const mask = (p) => ip(maskOf(p));

/** The causes, as the choices say them. */
export const CAUSES = {
  dhcp: 'DHCP gagal (tiada alamat)',
  dns: 'DNS gagal (nama tidak dijumpai)',
  cable: 'Kabel atau port terputus',
  gateway: 'Default gateway salah',
  mask: 'Subnet mask salah',
  conflict: 'Alamat IP bertindih',
  upstream: 'Rosak selepas gateway',
  acl: 'Firewall menyekat port',
  vlan: 'Port dalam VLAN salah',
  portsec: 'Port ditutup oleh port security',
  loop: 'Gelung (loop) antara switch',
};

/** For each cause, the wrong choices it may be shown with: likely guesses its clue rules out. */
const LOOKALIKE = {
  dhcp: ['dns', 'cable', 'gateway', 'conflict'], // not vlan: a port in a VLAN with no DHCP looks the same
  dns: ['gateway', 'upstream', 'dhcp', 'cable'], // not acl: a blocked port 53 looks the same
  cable: ['dhcp', 'dns', 'gateway', 'conflict'], // not portsec: a shut port is a port that's down
  gateway: ['upstream', 'dns', 'mask', 'cable'],
  mask: ['gateway', 'conflict', 'dhcp', 'dns'],
  conflict: ['dhcp', 'cable', 'mask', 'gateway'],
  upstream: ['gateway', 'dns', 'cable', 'dhcp'], // not acl: a new access list could stop it too
  acl: ['upstream', 'dns', 'gateway', 'cable'],
  vlan: ['dhcp', 'gateway', 'mask', 'conflict'],
  portsec: ['vlan', 'dhcp', 'conflict', 'dns'], // not cable: the port is down, as that choice says
  loop: ['dhcp', 'dns', 'gateway', 'conflict'],
};

/**
 * What each level asks: its labs' prefixes, and for each cause the versions shown. Mudah: the
 * faults a help desk sees most, with a clue you can't miss. Sederhana: settings to compare with the
 * place's, the switch's view, a blocked port. Susah: smaller subnets, routers' and switches' own
 * output and logs, VLANs, port security, loops and tracert.
 */
export const DIAGNOS_LEVELS = {
  mudah: {
    prefixes: [24],
    kinds: {
      dhcp: ['apipa', 'renew'], dns: ['ping', 'nslookup', 'browser'], cable: ['media', 'status'], gateway: ['none'],
      conflict: ['popup', 'two'], upstream: ['internet', 'dc'],
    },
  },
  sederhana: {
    prefixes: [24, 25, 26],
    kinds: {
      dhcp: ['apipa', 'renew', 'pool'], dns: ['ping', 'nslookup', 'browser'], cable: ['media', 'status', 'crc'], gateway: ['last', 'none'],
      mask: ['wide'], conflict: ['two', 'popup'], upstream: ['dc', 'internet'], acl: ['tnc'],
    },
  },
  susah: {
    prefixes: [25, 26, 27],
    kinds: {
      dhcp: ['pool'], dns: ['nslookup'], cable: ['crc'], gateway: ['next', 'none'], mask: ['wide'], conflict: ['log'],
      upstream: ['dc', 'internet'], acl: ['tnc'], vlan: ['brief', 'switchport'], trace: ['path'], portsec: ['status', 'secure'], loop: ['log', 'stp'],
    },
  },
};

const NAMES = ['portal', 'elearn', 'emel', 'ilmu', 'hrms', 'ebook', 'kewangan'];
const PLACES = ['Makmal 2', 'Makmal 5', 'Bilik Pensyarah', 'Pejabat Bendahari', 'Perpustakaan aras 3', 'Pejabat HEP',
  'Bilik Mesyuarat', 'Kolej Kediaman', 'Studio Media', 'Makmal Bahasa'];
const SITES = ['FSKM', 'PTAR', 'FKE', 'HEP', 'KOLEJ', 'SUKAN'];

/** A place's LAN: its subnet, its router (the first host), a PC in it and a server in the data centre. */
function labOf(rng, level, prefixes = DIAGNOS_LEVELS[level].prefixes) {
  const p = pick(rng, prefixes);
  const a = int(rng, 1, 60);
  const net = networkOf(ipToInt(`10.${a}.${int(rng, 1, 250)}.${int(rng, 0, 255)}`), p);
  const size = 2 ** (32 - p);
  return {
    a, net, p, size, gw: net + 1,
    pc: net + int(rng, Math.min(10, size - 3), size - 2),
    server: ipToInt(`10.0.${int(rng, 2, 9)}.${int(rng, 10, 200)}`),
    name: pick(rng, NAMES),
    place: pick(rng, PLACES),
    site: pick(rng, SITES),
  };
}

const ms = (rng) => `${int(rng, 1, 4)}ms`;
const reply = (rng, addr) => `Reply from ${ip(addr)}: time=${ms(rng)}`;
function ipconfig({ addr, p, gw, at = 'C:\\>' }) {
  return [`${at} ipconfig`, `  IPv4 Address. : ${ip(addr)}`, `  Subnet Mask . : ${mask(p)}`, `  Gateway . . . : ${gw == null ? '' : ip(gw)}`];
}
const cidr = (net, p) => `${ip(net)}/${p}`;
/** A row of show interfaces status: port, status, VLAN in columns. */
const statusRow = (port, status, vlan) => `${port.padEnd(8)}${status.padEnd(14)}${vlan}`;
const range = (net, p) => `${ip(net)} – ${ip(broadcastOf(net, p))}`;
const mac = (rng) => [0, 0, 0].map(() => int(rng, 0, 0xffff).toString(16).padStart(4, '0')).join('.');
/** A host in a subnet that isn't `not` (nor the router). */
function otherHost(rng, L, not) {
  for (;;) {
    const h = L.net + int(rng, 2, L.size - 2);
    if (h !== not) return h;
  }
}

/**
 * The versions of each cause. Each returns { symptom, lines, explain } and, when the place's settings
 * are part of the clue, lab: true (the note then gives its subnet and router).
 */
const SCENARIO = {
  dhcp: {
    apipa: (rng, L) => ({ lab: true,
      symptom: `PC baharu di ${L.place} tidak boleh capai apa-apa.`,
      lines: [...ipconfig({ addr: ipToInt(`169.254.${int(rng, 1, 254)}.${int(rng, 1, 254)}`), p: 16, gw: null }), `C:\\> ping ${ip(L.gw)}`, 'Destination host unreachable.'],
      explain: '169.254.x.x ialah alamat APIPA: Windows memberi alamat sendiri apabila tiada jawapan daripada pelayan DHCP, dan tiada gateway. Kabel tersambung (ada alamat, bukan "Media disconnected"), tetapi DHCP tidak sampai.' }),
    renew: (rng, L) => ({
      symptom: `Komputer riba pelawat di ${L.place} tiada rangkaian walaupun kabel dipasang.`,
      lines: ['C:\\> ipconfig /renew', 'An error occurred while renewing', 'interface Ethernet: unable to', 'contact your DHCP server.'],
      explain: '"Unable to contact your DHCP server": PC meminta alamat tetapi tiada pelayan DHCP yang menjawab. Pautan ada (permintaan dihantar), jadi bukan kabel; DNS dan gateway belum terlibat kerana PC belum ada alamat.' }),
    pool: (rng, L) => {
      const total = L.size - 3; // the subnet less its network, broadcast and router addresses
      return {
        symptom: `PC yang baru dihidupkan di ${L.place} tiada alamat; PC yang sudah lama hidup tiada masalah.`,
        lines: [`R-${L.site}# show ip dhcp pool`, 'Pool MAKMAL :', ` Total addresses  : ${total}`, ` Leased addresses : ${total}`],
        explain: `Semua ${total} alamat dalam pool DHCP sudah dipajak (Leased = Total). PC lama masih memegang alamatnya, tetapi PC baharu tidak dapat alamat. Pendekkan tempoh pajakan atau besarkan subnet.` };
    },
  },
  dns: {
    ping: (rng, L) => ({
      symptom: `Laman ${L.name} tidak dapat dibuka dari ${L.place}.`,
      lines: [`C:\\> ping ${ip(L.server)}`, reply(rng, L.server), `C:\\> ping ${L.name}`, `Could not find host ${L.name}.`],
      explain: `Ping ke alamat ${ip(L.server)} dijawab, jadi kabel, alamat, gateway dan laluan semuanya baik. Hanya nama "${L.name}" yang tidak dapat diterjemah kepada alamat: itu kerja DNS.` }),
    nslookup: (rng, L) => ({
      symptom: `Semua laman tidak dapat dibuka di ${L.place}, tetapi pelayan ${L.name} boleh di-ping dengan alamatnya.`,
      lines: [`C:\\> nslookup ${L.name}`, 'DNS request timed out.', `C:\\> ping ${ip(L.server)}`, reply(rng, L.server)],
      explain: `nslookup tidak mendapat jawapan daripada pelayan DNS ("DNS request timed out"), sedangkan ping ke ${ip(L.server)} dijawab. Rangkaian baik; nama tidak dapat diterjemah: DNS.` }),
    browser: (rng, L) => ({
      symptom: `Pelayar di ${L.place} memaparkan ralat bila membuka ${L.name}.`,
      lines: ['Chrome: ERR_NAME_NOT_RESOLVED', `C:\\> ping ${ip(L.server)}`, reply(rng, L.server)],
      explain: `ERR_NAME_NOT_RESOLVED bermaksud pelayar tidak dapat menukar nama "${L.name}" kepada alamat. Ping ke alamatnya ${ip(L.server)} dijawab, jadi laluan baik: masalahnya DNS.` }),
  },
  cable: {
    media: (rng, L) => ({
      symptom: `PC di meja ${int(rng, 2, 30)}, ${L.place}, tiada rangkaian. Ikon rangkaian bertanda pangkah.`,
      lines: ['C:\\> ipconfig', 'Ethernet adapter Ethernet:', '  Media State . : Media disconnected'],
      explain: '"Media disconnected" bermaksud kad rangkaian tidak nampak pautan langsung: kabel tercabut atau rosak, atau port di switch mati. Tiada alamat diminta pun, jadi DHCP dan DNS belum terlibat.' }),
    status: (rng, L) => {
      const port = int(rng, 2, 20);
      return {
        symptom: `PC di port Fa0/${port}, ${L.place}, tiada rangkaian.`,
        lines: ['SW# show interfaces status', statusRow('Port', 'Status', 'Vlan'), statusRow(`Fa0/${port - 1}`, 'connected', 20), statusRow(`Fa0/${port}`, 'notconnect', 20)],
        explain: `Fa0/${port} berstatus "notconnect": switch tidak nampak pautan di port itu. Kabel tercabut atau rosak, atau PC tidak tersambung; jirannya Fa0/${port - 1} baik, jadi switch itu sendiri hidup.` };
    },
    crc: (rng, L) => {
      const port = int(rng, 2, 20);
      const errors = int(rng, 900, 4000);
      return {
        symptom: `PC di port Fa0/${port}, ${L.place}, sangat perlahan dan kerap terputus.`,
        lines: [`SW# show interfaces Fa0/${port}`, `Fa0/${port} is up, line protocol is up`, `  ${errors + int(rng, 5, 40)} input errors, ${errors} CRC`],
        explain: `Port hidup, tetapi beribu ralat CRC: bingkai rosak semasa melalui kabel. Biasanya kabel rosak, terlalu panjang atau penyambungnya longgar. Tukar kabel (atau port).` };
    },
  },
  gateway: {
    last: (rng, L) => wrongGateway(rng, L, (L.net + L.size - 2) >>> 0),
    next: (rng, L) => wrongGateway(rng, L, (L.net + L.size + 1) >>> 0),
    none: (rng, L) => {
      const neighbour = otherHost(rng, L, L.pc);
      return { lab: true,
        symptom: `PC yang baru diberi alamat statik di ${L.place} boleh capai PC lain di situ, tetapi tidak ${L.name}.`,
        lines: [...ipconfig({ addr: L.pc, p: L.p, gw: null }), `C:\\> ping ${ip(neighbour)}`, reply(rng, neighbour), `C:\\> ping ${ip(L.server)}`, 'Destination host unreachable.'],
        explain: `Alamat dan mask betul (PC sekelas dijawab), tetapi tiada default gateway. Tanpanya PC tidak tahu ke mana menghantar paket ke luar ${cidr(L.net, L.p)}. Tetapkan gateway kepada router ${ip(L.gw)}.` };
    },
  },
  mask: {
    // A mask wider than the place's: hosts next door look local, so the PC asks for them on its own
    // wire (ARP) instead of through the router, and gets no answer. Its gateway is still inside, so
    // the data centre and the internet work.
    wide: (rng, L) => {
      const wide = L.p - 2;
      const wideNet = networkOf(L.net, wide);
      const mine = (L.net - wideNet) / L.size;
      const otherNet = wideNet + pick(rng, [0, 1, 2, 3].filter((k) => k !== mine)) * L.size;
      const target = otherNet + int(rng, 2, L.size - 2);
      const what = pick(rng, ['pencetak', 'pelayan fail', 'PC pensyarah']);
      return { lab: true, target,
        symptom: `Laman ${L.name} boleh dibuka dari ${L.place}, tetapi ${what} ${ip(target)} di bilik sebelah tidak dapat dicapai. PC lain di sini boleh.`,
        lines: [...ipconfig({ addr: L.pc, p: wide, gw: L.gw }), `C:\\> ping ${ip(L.server)}`, reply(rng, L.server), `C:\\> ping ${ip(target)}`, 'Destination host unreachable.'],
        explain: `Rangkaian ini /${L.p} (${mask(L.p)}), tetapi PC guna ${mask(wide)} (/${wide}). Dengan mask itu ${ip(target)} kelihatan setempat, jadi PC mencarinya terus (ARP) dan tidak melalui router. ${what[0].toUpperCase()}${what.slice(1)} itu sebenarnya dalam ${cidr(otherNet, L.p)}.` };
    },
  },
  conflict: {
    two: (rng, L) => ({
      symptom: `PC-A dan PC-B di ${L.place} putus sambungan silih berganti.`,
      lines: ['PC-A> ipconfig', `  IPv4 Address. : ${ip(L.pc)}`, `  Subnet Mask . : ${mask(L.p)}`, 'PC-B> ipconfig', `  IPv4 Address. : ${ip(L.pc)}`, `  Subnet Mask . : ${mask(L.p)}`],
      explain: `Kedua-dua PC memakai ${ip(L.pc)}. Switch dan router hanya kenal satu pemilik bagi satu alamat pada satu masa, jadi sambungan berpindah-pindah antara mereka. Biasanya satu PC diberi alamat statik yang juga diberi DHCP.` }),
    popup: (rng, L) => ({
      symptom: `Pencetak baharu dipasang di ${L.place} pagi tadi; sejak itu sebuah PC kerap terputus dan memaparkan amaran.`,
      lines: ['Amaran Windows:', '"Windows has detected an IP', 'address conflict"', `C:\\> ipconfig | find "IPv4"`, `  IPv4 Address. : ${ip(L.pc)}`],
      explain: `Windows sendiri mengesan peranti lain memakai ${ip(L.pc)}: kemungkinan besar pencetak baharu itu diberi alamat statik yang sama. Tukar alamat salah satunya (atau tempah alamat pencetak dalam DHCP).` }),
    log: (rng, L) => ({
      symptom: `Pengguna di ${L.place} melaporkan sambungan terputus-putus.`,
      lines: [`R-${L.site}# show logging | i DUP`, '%IP-4-DUPADDR: Duplicate address', `${ip(L.pc)} on Gi0/1,`, `sourced by ${mac(rng)}`],
      explain: `Router melaporkan DUPADDR: alamat ${ip(L.pc)} dipakai oleh lebih daripada satu peranti (MAC yang dinyatakan ialah salah satunya). Cari peranti itu ikut MAC dan beri alamat lain.` }),
  },
  upstream: {
    dc: (rng, L) => ({ lab: true,
      symptom: `Semua PC di ${L.place} tidak boleh capai pelayan di pusat data. Semalam boleh.`,
      lines: [...ipconfig({ addr: L.pc, p: L.p, gw: L.gw }), `C:\\> ping ${ip(L.gw)}`, reply(rng, L.gw), `C:\\> ping ${ip(L.server)}`, 'Request timed out.'],
      explain: `Tetapan PC betul (mask /${L.p}, gateway ${ip(L.gw)} ialah router di situ) dan router itu menjawab. Paket hilang selepas router: semak laluan atau pautan dari router ke pusat data, bukan PC.` }),
    internet: (rng, L) => ({ lab: true,
      symptom: `Internet tiada di seluruh ${L.place}; sistem dalam kampus seperti ${L.name} masih boleh dibuka.`,
      lines: [...ipconfig({ addr: L.pc, p: L.p, gw: L.gw }), `C:\\> ping ${ip(L.gw)}`, reply(rng, L.gw), 'C:\\> ping 8.8.8.8', 'Request timed out.'],
      explain: `Tetapan PC betul dan router ${ip(L.gw)} menjawab, malah sistem dalam kampus boleh dibuka. Hanya internet di luar kampus yang hilang: masalahnya jauh selepas gateway (pautan ke ISP), bukan pada PC.` }),
  },
  acl: {
    tnc: (rng, L) => {
      const svc = pick(rng, [
        { port: 443, said: `Laman ${L.name} (HTTPS) tidak dapat dibuka` },
        { port: 22, said: `Sambungan SSH ke pelayan ${L.name} gagal` },
        { port: 3389, said: `Remote Desktop ke pelayan ${L.name} gagal` },
        { port: 3306, said: `Aplikasi tidak dapat sambung ke pangkalan data ${L.name} (MySQL)` },
      ]);
      return { port: svc.port,
        symptom: `${svc.said} dari ${L.place}, tetapi boleh dari bangunan lain.`,
        lines: [`PS> ping ${ip(L.server)}`, reply(rng, L.server), `PS> tnc ${ip(L.server)} -Port ${svc.port}`, 'TcpTestSucceeded : False'],
        explain: `Ping dijawab, jadi laluan ke ${ip(L.server)} baik, dan perkhidmatan itu hidup (bangunan lain boleh). Hanya port ${svc.port} dari ${L.place} yang ditolak: ACL atau firewall menyekat port itu untuk rangkaian ini.` };
    },
  },
  vlan: {
    brief: (rng, L) => vlanCase(rng, L, (v) => ['SW# show vlan brief', `${v.staff}   STAF     Fa0/1, Fa0/2, Fa0/3, ...`, `${v.student}   PELAJAR  Fa0/13, Fa0/14, Fa0/${v.port}`]),
    switchport: (rng, L) => vlanCase(rng, L, (v) => [`SW# show int Fa0/${v.port} switchport`, 'Administrative Mode: static access', `Access Mode VLAN: ${v.student} (PELAJAR)`]),
  },
  portsec: {
    status: (rng, L) => {
      const port = int(rng, 2, 20);
      return { port,
        symptom: `Pelajar memasang switch kecil sendiri di meja di ${L.place}; kini port Fa0/${port} langsung tiada rangkaian.`,
        lines: ['SW# show interfaces status', statusRow('Port', 'Status', 'Vlan'), statusRow(`Fa0/${port}`, 'err-disabled', 20), '%PM-4-ERR_DISABLE: psecure-violation', `error detected on Fa0/${port}`],
        explain: `Port security di Fa0/${port} hanya membenarkan satu MAC. Switch kecil itu membawa beberapa MAC sekali, jadi switch menutup port itu (err-disabled). Tanggalkan switch kecil itu, kemudian hidupkan semula port: shutdown, no shutdown.` };
    },
    secure: (rng, L) => {
      const port = int(rng, 2, 20);
      return { port,
        symptom: `PC lama di port Fa0/${port}, ${L.place}, diganti dengan PC baharu; PC baharu itu tiada rangkaian langsung.`,
        lines: [`SW# show port-security int Fa0/${port}`, 'Port Security     : Enabled', 'Port Status       : Secure-shutdown', 'Violation Mode    : Shutdown', 'Maximum MAC       : 1'],
        explain: `Port Fa0/${port} hanya kenal MAC PC lama (maksimum 1). PC baharu membawa MAC lain, jadi port security menutup port itu (Secure-shutdown). Kosongkan MAC yang dipelajari dan hidupkan semula port.` };
    },
  },
  loop: {
    log: (rng, L) => {
      const vlan = pick(rng, [10, 20, 30]);
      return {
        symptom: `Seluruh ${L.place} tiba-tiba sangat perlahan, hampir lumpuh, sejak kabel tambahan dipasang pagi tadi.`,
        lines: ['SW# show logging', '%SW_MATM-4-MACFLAP_NOTIF: Host', `${mac(rng)} in vlan ${vlan} is flapping`, 'between port Gi0/1 and port Gi0/2', 'SW# show processes cpu | i CPU', `CPU utilization: ${int(rng, 95, 99)}%`],
        explain: 'MAC yang sama "flapping" antara Gi0/1 dan Gi0/2, dan CPU switch hampir penuh: bingkai berpusing dalam gelung antara switch (kabel tambahan itu menyambung dua switch dua kali). Tanggalkan kabel itu, dan hidupkan Spanning Tree supaya gelung disekat.' };
    },
    stp: (rng, L) => {
      const vlan = pick(rng, [10, 20, 30]);
      return {
        symptom: `Rangkaian di ${L.place} lumpuh selepas switch kedua disambung dengan dua kabel "untuk sandaran".`,
        lines: [`SW# show spanning-tree vlan ${vlan}`, 'Spanning tree instance(s) for vlan', `${vlan} does not exist.`, 'SW# show int Gi0/2 | i broadcast', `  Received ${int(rng, 4, 9)}${int(rng, 100000, 999999)} broadcasts`],
        explain: `Dua kabel antara dua switch membentuk gelung, dan Spanning Tree dimatikan untuk VLAN ${vlan}, jadi tiada port yang disekat. Broadcast berpusing tanpa henti (berjuta-juta diterima) sehingga rangkaian lumpuh. Hidupkan Spanning Tree, atau tanggalkan kabel kedua.` };
    },
  },
};

function wrongGateway(rng, L, wrong) {
  const neighbour = otherHost(rng, L, L.pc);
  const outside = wrong >= L.net + L.size;
  return { lab: true,
    symptom: `PC di ${L.place} boleh capai PC lain di situ, tetapi tidak boleh buka ${L.name}.`,
    lines: [...ipconfig({ addr: L.pc, p: L.p, gw: wrong }), `C:\\> ping ${ip(neighbour)}`, reply(rng, neighbour), `C:\\> ping ${ip(L.server)}`, 'Request timed out.'],
    explain: `Mask PC (/${L.p}) sama dengan rangkaian ini, dan PC sekelas dijawab, tetapi gateway PC ${ip(wrong)} bukan router ${ip(L.gw)}${outside ? ` (malah di luar ${range(L.net, L.p)})` : ''}. Paket ke luar dihantar ke tempat yang salah.` };
}

function vlanCase(rng, L, linesOf) {
  const staff = pick(rng, [10, 20, 40]);
  const v = { staff, student: staff + 10, port: int(rng, 2, 11) };
  const got = ipToInt(`10.${L.a}.${v.student}.${int(rng, 20, 200)}`);
  return { port: v.port,
    symptom: `PC staf di port Fa0/${v.port}, ${L.place}, dapat alamat ${ip(got)} (rangkaian pelajar); sistem staf tidak dapat dibuka.`,
    lines: linesOf(v),
    explain: `Fa0/${v.port} berada dalam VLAN ${v.student} (PELAJAR), jadi PC itu disambung ke rangkaian pelajar dan DHCP pelajar memberinya ${ip(got)}. Pindahkan port itu ke VLAN ${staff}: switchport access vlan ${staff}.` };
}

/** A tracert that stops: the first hop with no answer is the device to check first. */
function traceTicket(level, rng) {
  const L = labOf(rng, level);
  const names = pick(rng, [
    ['Router makmal', 'Switch teras', 'Firewall pusat data'],
    ['Router aras', 'Router teras', 'Router pusat data'],
    ['Router bangunan', 'Switch teras', 'Pengimbang beban'],
  ]);
  const path = [
    { name: names[0], addr: L.gw },
    { name: names[1], addr: ipToInt(`10.0.0.${int(rng, 1, 6)}`) },
    { name: names[2], addr: ipToInt(`10.0.1.${int(rng, 1, 6)}`) },
    { name: `Pelayan ${L.name}`, addr: L.server },
  ];
  const ok = int(rng, 1, 3); // hops that answer
  const lines = [`C:\\> tracert ${ip(L.server)}`];
  for (let i = 0; i < path.length; i++) {
    if (i < ok) lines.push(` ${i + 1}  ${ms(rng).padStart(5)}  ${ip(path[i].addr)}`);
    else if (i <= ok + 1) lines.push(` ${i + 1}      *  Request timed out.`);
  }
  const last = path[ok - 1], first = path[ok];
  return {
    kind: 'trace', cause: 'trace', variant: 'path', prompt: 'tracert terhenti. Peranti mana perlu disemak dahulu?',
    lab: { net: L.net, p: L.p, gw: L.gw },
    note: `Laman ${L.name} tidak dapat dibuka dari ${L.place}.\nLaluan: ${path.map((d) => d.name).join(' → ')}.`,
    lines, choices: path.map((d) => `${d.name} (${ip(d.addr)})`), answer: ok, path: path.map((d) => d.addr),
    explain: `Hop ${ok} (${last.name}, ${ip(last.addr)}) masih menjawab; hop ${ok + 1} tidak. Paket sampai ke ${last.name} tetapi tidak melepasi pautan seterusnya, jadi semak ${first.name} (${ip(first.addr)}) dan pautan ke sana dahulu. ${last.name} sendiri baik: ia menjawab.`,
  };
}

/** One diagnosis ticket of cause `kind` at `level`, in version `variant` (one of the level's, drawn if not given). */
export function diagnosTicket(kind, level, rng, variant = pick(rng, DIAGNOS_LEVELS[level].kinds[kind])) {
  if (kind === 'trace') return traceTicket(level, rng);
  // A mask too wide needs a place smaller than a /24, so there are labs next door inside it.
  const L = labOf(rng, level, kind === 'mask' ? DIAGNOS_LEVELS[level].prefixes.filter((p) => p >= 25) : kind === 'vlan' ? [24] : undefined);
  const s = SCENARIO[kind][variant](rng, L);
  // Three of its look-alikes, which three drawn from the seed (shuffled, the same in every browser).
  const wrong = shuffled(LOOKALIKE[kind], rng).slice(0, 3).map((k) => CAUSES[k]);
  const { choices, answer } = fourChoices(CAUSES[kind], wrong, () => null, rng);
  return {
    kind, cause: kind, variant, prompt: 'Apakah punca masalah ini?',
    note: s.lab ? `${s.symptom}\nRangkaian ${L.place}: ${cidr(L.net, L.p)}, router ${ip(L.gw)}.` : s.symptom,
    lab: { net: L.net, p: L.p, gw: L.gw },
    lines: s.lines, choices, answer, explain: s.explain,
    ...(s.target != null ? { target: s.target } : {}),
    ...(s.port != null ? { port: s.port } : {}),
  };
}

/**
 * A shift's diagnosis tickets, one per call: every cause of the level once, shuffled, before any
 * comes back (and never the same cause twice in a row), each cause's versions in turn the same way.
 */
export function diagnosDeck(level, rng) {
  const { kinds } = DIAGNOS_LEVELS[level];
  let deck = [];
  let last = null;
  const versions = {};
  return () => {
    if (!deck.length) {
      deck = shuffled(Object.keys(kinds), rng);
      if (deck[0] === last && deck.length > 1) deck.push(deck.shift());
    }
    const kind = deck.shift();
    last = kind;
    if (!versions[kind]?.length) versions[kind] = shuffled(kinds[kind], rng);
    return diagnosTicket(kind, level, rng, versions[kind].shift());
  };
}

/** One diagnosis ticket, any cause and version of the level. */
export function randomDiagnosTicket(level, rng) {
  return diagnosDeck(level, rng)();
}
