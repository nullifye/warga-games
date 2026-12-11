// Hikayat Warga: pandemics. COVID-19 came in 2020; after it, one may come every 18 to 20 years,
// and now and then that turn passes without one (WABAK.skip). Which turns bring one, and when, is
// the family's world (s.world, handed down to every heir), so a family's generations live through
// the same history, and another family a different one (pandemicAt). Each lasts WABAK.years years. While it lasts, everyone in the family runs a higher
// chance of dying of it, most of all the old (WABAK.risk; less in its second year, with vaccines
// out), and so does the player: more when frail or ill, less for staying careful and for taking
// the vaccine (which may not take, and has side effects: dose), the choices of its two events (WABAK_EVENTS: the outbreak in its first year, the
// vaccine in its second). life.js asks them (yearWabak) and rolls the deaths (yearFamily,
// deathCause).

export const WABAK = {
  first: 2020,
  gaps: [18, 19, 20],
  skip: 0.3, // the share of turns after COVID-19 that pass without a pandemic
  years: 2,
  // The chance of dying of it in a year of a pandemic, by age (up to): COVID-19's toll by age
  // before vaccines, raised so a pandemic is felt in a game (on top of old age and the rest).
  risk: [[17, 0.001], [39, 0.004], [59, 0.015], [69, 0.04], [79, 0.08], [200, 0.15]],
  vaccineYear: 0.5, // its second year, vaccines out: the family's risk halved (the player's goes by their choice)
  frail: 2, // the player in poor health (below 40)
  ill: 1.5, // the player with an illness
  act: { jaga: 0.6, biasa: 1, lalai: 1.6 }, // staying in and masked · carrying on · ignoring the rules
  // The vaccine at once · later · never · taken but it did not take (no protection: the player
  // isn't told, as no one is).
  vaksin: { ya: 0.3, tunggu: 0.7, tidak: 1, gagal: 1 },
  // A dose: protects `works` of those who take it; a sore arm and fever for `mild` of them, a
  // serious reaction (a few days in a ward) for `serious` (rare in life; made a little likelier,
  // so it is seen in a game).
  // `lasting`: the share of serious reactions that leave an illness behind (miokarditis or darah-beku).
  dose: { works: 0.8, mild: 0.5, serious: 0.02, lasting: 0.5 },
};

/** The pandemics: COVID-19, then new ones (made up: the future's), with what kills in each. */
export const WABAK_KINDS = [
  { name: 'COVID-19', cause: 'radang paru-paru teruk' },
  { name: 'Influenza H5N1 baharu', cause: 'radang paru-paru teruk' },
  { name: 'virus Nipah varian baharu', cause: 'radang otak (ensefalitis)' },
  { name: 'SARS-CoV-3', cause: 'kegagalan pernafasan' },
  { name: 'Penyakit X', cause: 'kegagalan pelbagai organ' },
];
export const wabakKind = (n) => WABAK_KINDS[n === 0 ? 0 : 1 + ((n - 1) % (WABAK_KINDS.length - 1))];

/** A number in [0, 1) for turn `n` of world `world`, and `salt` (what it decides): the same every time. */
function roll(world, n, salt) {
  let h = Math.imul((world ^ Math.imul(n, 2654435761) ^ Math.imul(salt, 0x85ebca6b)) >>> 0, 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** The gap before turn `n` (1 on) in `world`: 18, 19 or 20 years. */
const gapBefore = (n, world) => WABAK.gaps[Math.floor(roll(world, n, 1) * WABAK.gaps.length)];

/** The year turn `n` comes in `world` (0: COVID-19, 2020), whether it brings a pandemic or not. */
export function wabakStart(n, world = 0) {
  let year = WABAK.first;
  for (let i = 1; i <= n; i++) year += gapBefore(i, world);
  return year;
}

/** Whether turn `n` brings a pandemic in `world`: COVID-19 always; after it, mostly. */
export const wabakComes = (n, world = 0) => n === 0 || roll(world, n, 2) >= WABAK.skip;

/**
 * The pandemic in calendar year `year` of `world`: { n (its turn), name, cause, k (its year: 1 or
 * 2), start }, or null. Its name goes by how many came before it, so none is skipped.
 */
export function pandemicAt(year, world = 0) {
  let seen = 0;
  for (let n = 0; ; n++) {
    const start = wabakStart(n, world);
    if (start > year) return null;
    if (!wabakComes(n, world)) continue;
    if (year < start + WABAK.years) return { n, ...wabakKind(seen), k: year - start + 1, start };
    seen++;
  }
}

const byAge = (age) => WABAK.risk.find(([upTo]) => age <= upTo)[1];

/** The chance someone in the family of `age` dies of pandemic `p` this year. */
export const wabakRisk = (age, p) => byAge(age) * (p.k >= 2 ? WABAK.vaccineYear : 1);

/** The player's chance of dying of pandemic `p` this year: age, health, illness and their choices (s.wabak). */
export function playerWabakRisk(s, p) {
  const w = s.wabak?.n === p.n ? s.wabak : {};
  let r = byAge(s.age) * WABAK.act[w.act ?? 'biasa'];
  if (s.stats.health < 40) r *= WABAK.frail;
  if ((s.conditions ?? []).length) r *= WABAK.ill;
  if (p.k >= 2) r *= WABAK.vaksin[w.vaksin ?? 'tunggu'];
  return Math.min(1, r);
}

/** How a death from pandemic `p` is written. */
export const wabakCause = (p) => `Komplikasi ${p.name}: ${p.cause}.`;

/**
 * A dose of the vaccine (`when`: 'ya' at once, 'tunggu' later): whether it protects (s.wabak.vaksin
 * 'gagal' when it doesn't), and its side effects. Returns what the player feels of it.
 */
function dose(h, when) {
  h.wabak('vaksin', h.chance(WABAK.dose.works) ? when : 'gagal');
  // A serious reaction: days in a ward, and now and then a lasting complication (an illness of
  // its own, data.js DISEASES: treated like any other, and it may take the life in time).
  if (h.chance(WABAK.dose.serious)) {
    h.stat('health', -15);
    h.stat('happy', -5);
    const heart = h.chance(0.5);
    const lasting = h.chance(WABAK.dose.lasting) && h.diagnose(heart ? 'miokarditis' : 'darah-beku', 'komplikasi kesan sampingan vaksin');
    const after = lasting ? ' Doktor kata ia meninggalkan kesan yang perlu dirawat.' : ' Pulih sepenuhnya selepas itu.';
    return (heart
      ? ' Tetapi beberapa hari kemudian dada anda sakit dan berdebar: *kesan sampingan serius*, radang otot jantung (miokarditis). Lima hari di wad.'
      : ' Tetapi seminggu kemudian kepala anda sakit teruk dan kaki membengkak: *kesan sampingan serius*, darah beku. Anda dirawat di wad.') + after;
  }
  if (h.chance(WABAK.dose.mild)) {
    h.stat('health', -2);
    return ' Malam itu anda demam, lenguh badan dan lengan bengkak; dua hari kemudian baru segar semula.';
  }
  return ' Selain lengan lenguh sehari, tiada apa-apa kesan sampingan.';
}

// ---------- its two events ----------
// `wabak`: never drawn at random (life.js pickEvent); asked by yearWabak, once for each pandemic.
// `sound`: what plays when it is asked (sound.js).

/** The pandemic this year in `s`'s life, or (an event shown outside one) the last it knew. */
const now = (s) => pandemicAt(s.born + s.age, s.world) ?? { n: 0, ...wabakKind(0), k: 1 };
const child = (s) => s.age < 13;

export const WABAK_EVENTS = [
  {
    id: 'wabak', wabak: true, sound: 'pandemic', min: 1, max: 120, when: (s) => Boolean(pandemicAt(s.born + s.age, s.world)),
    title: (s) => `Pandemik ${now(s).name}`,
    text: (s) => (now(s).n === 0
      ? 'Virus baharu *COVID-19* merebak ke seluruh dunia. Kerajaan umumkan *Perintah Kawalan Pergerakan (PKP)*: sekolah, pejabat dan kedai ditutup, dan semua orang diminta duduk di rumah. Hospital mula penuh.'
      : `Dunia dilanda pandemik baharu: *${now(s).name}*. Sempadan ditutup, sekolah dan pejabat kembali ke dalam talian, dan hospital mula penuh. Yang tua dan yang sakit paling berisiko.`),
    choices: [
      {
        label: (s) => (child(s) ? 'Duduk di rumah, belajar dalam talian' : 'Duduk di rumah, pakai pelitup muka'),
        do: (h, s) => {
          h.wabak('act', 'jaga');
          h.stat('happy', -5);
          h.stat('health', 1);
          return child(s)
            ? 'Kelas dalam talian setiap pagi, kamera dimatikan bila bosan. Rindu kawan-kawan, tapi selamat.'
            : 'Berbulan-bulan di rumah. Pelitup muka, cuci tangan, beli barang sekali seminggu. Bosan, tapi selamat.';
        },
      },
      {
        label: (s) => (child(s) ? 'Curi-curi keluar main dengan kawan' : 'Teruskan hidup seperti biasa'),
        do: (h) => {
          h.wabak('act', 'lalai');
          h.karma(-3);
          h.stat('happy', 3);
          if (h.chance(0.35)) {
            h.stat('health', -12);
            return 'Anda *dijangkiti*: demam, batuk dan hilang deria bau dua minggu. Seisi rumah terpaksa dikuarantin.';
          }
          return 'Kali ini anda bernasib baik, tapi jiran-jiran mula menjeling.';
        },
      },
      {
        label: (s) => (s.age < 18 ? 'Bantu keluarga di rumah' : 'Jadi sukarelawan barisan hadapan'),
        do: (h, s) => {
          if (s.age < 18) {
            h.wabak('act', 'jaga');
            h.karma(3);
            h.stat('happy', -2);
            return 'Anda tolong masak, kemas rumah dan beli barang dapur secara dalam talian. Keluarga bangga dengan anda.';
          }
          h.wabak('act', 'biasa');
          h.karma(6);
          h.stat('happy', 3);
          h.stat('health', -2);
          return 'Berpakaian pelindung, anda hantar makanan kepada keluarga yang dikuarantin dan bantu di dapur komuniti. Penat, tapi bermakna.';
        },
      },
    ],
  },
  {
    id: 'wabak-vaksin', wabak: true, sound: 'pandemic', min: 1, max: 120, when: (s) => Boolean(pandemicAt(s.born + s.age, s.world)),
    title: (s) => `Vaksin ${now(s).name}`,
    text: (s) => (now(s).n === 0
      ? 'Vaksin COVID-19 tiba di Malaysia. *Program Imunisasi COVID-19 Kebangsaan* bermula dan pusat vaksin dibuka di dewan-dewan besar. Janji temu dihantar melalui aplikasi.'
      : `Vaksin untuk *${now(s).name}* akhirnya siap. Pusat vaksin dibuka di seluruh negara dan janji temu dihantar melalui aplikasi.`),
    choices: [
      {
        label: (s) => (child(s) ? 'Ikut keluarga ambil vaksin' : 'Ambil vaksin secepat mungkin'),
        do: (h) => {
          h.karma(2);
          h.stat('happy', 3); // peace of mind
          return `Sijil digital masuk ke telefon, dan hati lebih tenang.${dose(h, 'ya')}`;
        },
      },
      {
        label: 'Tunggu dan lihat dulu',
        do: (h) => {
          h.stat('happy', 1);
          return `Anda tunggu beberapa bulan, dan akhirnya ambil juga selepas kes mula reda.${dose(h, 'tunggu')}`;
        },
      },
      {
        label: (s) => (child(s) ? 'Takut jarum, menangis di pusat vaksin' : 'Tolak vaksin'),
        do: (h, s) => {
          if (child(s)) {
            h.stat('happy', -2);
            return `Satu dewan dengar tangisan anda. Jururawat pujuk dengan pelekat, dan dos itu diambil bulan berikutnya.${dose(h, 'tunggu')}`;
          }
          h.wabak('vaksin', 'tidak');
          h.stat('happy', 1);
          return 'Anda bergantung pada langkah berjaga-jaga sendiri. Risiko anda kekal tinggi sehingga pandemik berlalu.';
        },
      },
    ],
  },
];
