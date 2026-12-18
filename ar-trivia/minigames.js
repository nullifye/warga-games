const files = [
  { labels: ['Borang permohonan', 'Kad pengenalan', 'Resit kafeteria', 'Jadual bas'], needed: [0, 1] },
  { labels: ['Poster kelab', 'Surat kelulusan', 'Kupon parkir', 'Bukti bayaran'], needed: [1, 3] },
];
const tickets = [
  { stops: ['Kolej', 'Perpustakaan', 'Fakulti'], target: 1, travel: 1350, wait: 1150 },
  { stops: ['Kolej', 'Perpustakaan', 'Dewan', 'Fakulti'], target: 2, travel: 1000, wait: 850 },
];
const badges = [
  { cards: ['CS110 ★', 'BA111 ●', 'CS110 ●', 'BA111 ★'], target: 2 },
  { cards: ['CS110 ◆', 'CS111 ◆', 'CS110 ◇', 'CS111 ◇'], target: 1 },
];
const gear = ['Topi', 'Skrol', 'Pingat'];
const pieces = ['Pelantar', 'Rostrum', 'Latar pentas'];
const sequence = [2, 5, 2, 6];
const flashPeriod = 750;

export function createMini(kind, round) {
  const later = round >= 2;
  const variant = round > 0 ? 1 : 0;
  const mini = { kind, step: 0, elapsed: 0 };
  switch (kind) {
    case 'memory': return { ...mini, title: 'Ingatan Bot Makmal', sequence, options: ['1', '2', '3', '4', '5', '6'] };
    case 'files': return { ...mini, title: 'Semak fail 3D', ...files[later ? 1 : 0], selected: new Set(),
      options: ['Buka fail', ...files[later ? 1 : 0].labels, 'Cop LULUS'] };
    case 'focus': return { ...mini, title: 'Fokus projektor', focus: 1, target: 7, options: ['Kurang fokus', 'Tambah fokus', 'Kunci Fokus'] };
    case 'wind': return { ...mini, title: 'Ikut arah angin', later, direction: 1, rotation: 0, options: ['↺ Lawan jam', '↻ Ikut jam'] };
    case 'silhouette': return { ...mini, title: 'Padankan siluet', target: 1, options: gear };
    case 'stage': return { ...mini, title: 'Pasang pentas mini', options: pieces };
    case 'balance': return { ...mini, title: 'Stabilkan topi', tilt: .22, stable: 0, options: ['Imbang kiri', 'Imbang kanan'] };
    case 'bell': return { ...mini, title: 'Loceng hentian', ...tickets[variant], options: ['Bunyikan loceng'] };
    case 'badge': return { ...mini, title: 'Kad Matrik Ninja', ...badges[variant], flipped: new Set(), selected: -1,
      options: ['Kad 1', 'Kad 2', 'Kad 3', 'Kad 4', 'Sahkan kad'] };
  }
}

export function busAt(mini) {
  const span = mini.travel + mini.wait;
  const stop = Math.floor(mini.elapsed / span) % mini.stops.length;
  const segment = mini.elapsed % span;
  return { stop, stopped: segment >= mini.travel, fraction: Math.min(1, segment / mini.travel) };
}

export function flashAt(mini) {
  const offset = mini.elapsed - 400;
  if (offset < 0 || offset % flashPeriod >= 490) return 0;
  return mini.sequence[Math.floor(offset / flashPeriod)] ?? 0;
}

export function demoDone(mini) {
  return mini.elapsed >= 400 + mini.sequence.length * flashPeriod;
}

export function tickMini(mini, elapsed) {
  const dt = Math.min(70, elapsed - mini.elapsed);
  mini.elapsed = elapsed;
  if (mini.kind !== 'balance') return;
  mini.tilt += (mini.tilt * .001 + Math.sin(elapsed / 540) * .00058) * dt;
  mini.stable = Math.abs(mini.tilt) < .24 ? mini.stable + dt : 0;
  if (mini.stable >= 1900) return true;
  if (Math.abs(mini.tilt) > .9 || elapsed > 9500) return false;
}

export function miniInput(mini, input) {
  switch (mini.kind) {
    case 'memory':
      if (!demoDone(mini)) return;
      if (input + 1 !== mini.sequence[mini.step]) return false;
      if (++mini.step === mini.sequence.length) return true;
      return;
    case 'files':
      if (input === 0) { mini.open = true; return; }
      if (!mini.open) return;
      if (input === 5) return mini.selected.size === 2 && mini.needed.every(item => mini.selected.has(item));
      if (mini.selected.has(input - 1)) mini.selected.delete(input - 1);
      else mini.selected.add(input - 1);
      return;
    case 'focus':
      if (input === 2) return mini.focus === mini.target;
      mini.focus = Math.max(0, Math.min(10, mini.focus + (input ? 1 : -1)));
      return;
    case 'wind':
      if ((input ? 1 : -1) !== mini.direction) return false;
      mini.rotation += mini.direction * .8;
      if (++mini.step >= (mini.later ? 5 : 3)) return true;
      if (mini.later && mini.step === 2) mini.direction = -1;
      return;
    case 'silhouette':
      return input === mini.target;
    case 'stage':
      if (input !== mini.step) return false;
      if (++mini.step === pieces.length) return true;
      return;
    case 'balance':
      mini.tilt += input ? .16 : -.16;
      return;
    case 'bell': {
      const { stop, stopped } = busAt(mini);
      return stopped && stop === mini.target;
    }
    case 'badge':
      if (input === 4) return mini.selected === mini.target;
      mini.flipped.add(input);
      mini.selected = input;
  }
}

export function miniPrompt(mini) {
  switch (mini.kind) {
    case 'memory': return demoDone(mini) ? 'Ulang empat kelipan · ' + mini.step + '/4' : 'Lihat nombor yang berkelip. Tunggu demo selesai.';
    case 'files': return mini.open ? 'Senarai semak · ' + mini.needed.map(index => mini.labels[index]).join(' dan ') +
      ' · ' + mini.selected.size + '/2 dipilih' : 'Buka fail untuk melihat senarai semak.';
    case 'focus': return 'Laras tombol sehingga tulisan jelas. Kemudian tekan Kunci Fokus.';
    case 'wind': return 'Riben: ' + (mini.direction === 1 ? '↻ ikut jam' : '↺ lawan jam') +
      ' · ' + mini.step + '/' + (mini.later ? 5 : 3) + ' putaran';
    case 'silhouette': return 'Pilih peralatan yang sepadan dengan siluet.';
    case 'stage': return 'Pasang dari bawah: pelantar → rostrum → latar pentas · ' + mini.step + '/3';
    case 'balance': return 'Betulkan condong ' + (mini.tilt > .14 ? 'kanan' : mini.tilt < -.14 ? 'kiri' : 'di tengah') +
      ' · Kekal di tengah selama hampir 2 saat.';
    case 'bell': {
      const { stop, stopped } = busAt(mini);
      return 'Tiket: ' + mini.stops[mini.target] + ' · ' + (stopped ? 'Bas berhenti di ' : 'Bas menuju ke ') + mini.stops[stop];
    }
    case 'badge': return 'Cari kod dan simbol ' + mini.cards[mini.target] + '. Balikkan kad, pilih dan sahkan.';
  }
}
