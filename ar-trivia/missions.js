import { campaignQuestion, roundTypes } from './campaign.js';

// Jawapan tunggal ialah pilihan pertama. Untuk soalan susunan, pilihan disimpan mengikut urutan jawapan.
export const missions = [
  {
    id: 'book', area: 'Perpustakaan', name: 'Buku Ulat', symbol: '📖',
    rounds: [{
      question: 'Apa kepanjangan PTAR?',
      choices: ['Perpustakaan Tun Abdul Razak', 'Pusat Teknologi Abdul Rahman', 'Perpustakaan Tun Abdul Rahman'],
      hint: 'Namanya sempena Perdana Menteri Malaysia yang kedua.',
      capture: { cycle: 4.4, openAt: 1.65, closeAt: 3.45 },
    }],
  },
  {
    id: 'bot', area: 'Fakulti', name: 'Bot Makmal', symbol: '🤖',
    rounds: [{
      question: 'Pensyarah nak kongsi bahan kuliah dalam sistem pembelajaran rasmi UiTM. Platform mana?',
      choices: ['UFUTURE', 'iStudent', 'PERMATA Search'],
      hint: 'Cari platform untuk bahan kuliah dan aktiviti pembelajaran.',
      capture: {},
    }, {
      question: 'Apa nama fungsi carian bahan pada portal UiTM Library?',
      choices: ['PERMATA Search', 'UFUTURE', 'iStudent'],
      hint: 'Nama fungsi carian ini sama dengan nama sistem perpustakaan UiTM.',
      capture: {},
    }],
  },
  {
    id: 'stamp', area: 'Kaunter 4', name: 'Cop Cik Kerani', symbol: '🗃️',
    rounds: [{
      question: 'Portal mana digunakan untuk semak keputusan peperiksaan pelajar UiTM?',
      choices: ['iStudent', 'UFUTURE', 'PERMATA Search'],
      hint: 'Gunakan gerbang maklumat untuk pelajar UiTM.',
      capture: { hop: .78, rest: 1.02, decoy: false },
    }, {
      question: 'Bahagian mana mengurus urusan akademik seperti pendaftaran pelajar dan jadual kuliah?',
      choices: ['Bahagian Hal Ehwal Akademik (HEA)', 'Bahagian Hal Ehwal Pelajar (HEP)', 'Pejabat Bendahari'],
      hint: 'Pilih bahagian yang namanya merujuk kepada urusan akademik.',
      capture: { hop: .74, rest: .72, decoy: true },
    }, {
      question: 'Dalam rekod lama universiti, apa kepanjangan ITM?',
      choices: ['Institut Teknologi MARA', 'Institut Teknikal Malaysia', 'Institut Teknologi Malaysia'],
      hint: 'Nama lama itu mengekalkan nama MARA daripada Maktab MARA.',
      capture: { hop: .67, rest: .4, decoy: true },
    }],
  },
  {
    id: 'projector', area: 'Bilik Kuliah', name: 'Projektor Merajuk', symbol: '📽️',
    rounds: [{
      question: 'Apakah singkatan Universiti Teknologi MARA?',
      choices: ['UiTM', 'UKM', 'UTM'],
      hint: 'Singkatan rasmi menggunakan bentuk campuran huruf besar dan kecil.',
      capture: { lightOn: 1.7, lightOff: .75 },
    }, {
      question: 'Kampus induk UiTM terletak di bandar mana?',
      choices: ['Shah Alam', 'Seremban', 'Bandaraya Melaka'],
      hint: 'Cari bandar yang menjadi ibu negeri Selangor.',
      capture: { lightOn: 1.25, lightOff: 1.05 },
    }],
  },
  {
    id: 'umbrella', area: 'Kolej Kediaman', name: 'Payung Kolej', symbol: '☂️',
    rounds: [{
      question: 'Apakah nama pejabat UiTM yang mengurus kebajikan dan aktiviti pelajar?',
      choices: ['Bahagian Hal Ehwal Pelajar (HEP)', 'Pejabat Bendahari', 'Bahagian Hal Ehwal Akademik (HEA)'],
      hint: 'Cari bahagian yang mengurus kehidupan pelajar di luar kuliah.',
      capture: { openFor: 1.65 },
    }, {
      question: 'Dewan Latehan RIDA bertukar nama kepada apa pada tahun 1965?',
      choices: ['Maktab MARA', 'Institut Teknologi MARA', 'Universiti Teknologi MARA'],
      hint: 'Ini berlaku sebelum institusi menggunakan nama ITM.',
      capture: { openFor: 1.25 },
    }, {
      question: 'Fail digital dan tesis UiTM boleh dicari dalam repositori mana?',
      choices: ['UiTM Institutional Repository', 'iStudent', 'UiTM Graduate Quick Search'],
      hint: 'Pilih perkhidmatan simpanan hasil ilmiah universiti.',
      capture: { openFor: .9 },
    }],
  },
  {
    id: 'cap', area: 'Rare', name: 'Topi Konvo Emas', symbol: '🎓',
    rounds: [{
      question: 'Istiadat Konvokesyen UiTM ke-105 di Shah Alam berlangsung di dewan mana?',
      choices: ['Dewan Agung Tuanku Canselor (DATC)', 'Dewan Latihan RIDA', 'Dewan Seri Budiman'],
      hint: 'Singkatan nama dewan itu ialah DATC.',
      capture: { rest: 0 },
    }, {
      question: 'Tahun berapa nama UiTM diumumkan menggantikan ITM?',
      choices: ['1999', '1996', '1967'],
      hint: 'Pengumuman dibuat selepas pindaan akta pada 1996, dalam dekad yang sama.',
      capture: { rest: 0 },
    }, {
      question: 'Tahun berapa Dewan Latehan RIDA mula beroperasi?',
      choices: ['1956', '1957', '1965'],
      hint: 'Bezakan tarikh mula beroperasi daripada tarikh perasmian rasmi.',
      capture: { rest: .85 },
    }, {
      question: 'Susun nama institusi daripada paling awal ke paling baharu.',
      choices: ['Dewan Latehan RIDA', 'Maktab MARA', 'Institut Teknologi MARA (ITM)', 'Universiti Teknologi MARA (UiTM)'],
      ordered: true,
      hint: 'Ikuti perubahan daripada pusat latihan kepada institusi berstatus universiti.',
      capture: { rest: .47 },
    }],
  },
  {
    id: 'bus', area: 'Bonus · Hentian Kampus', name: 'Bas Henti-Henti', symbol: '🚌',
    rounds: [{
      question: 'Apa nama portal UiTM yang digunakan graduan untuk menyemak surat jemputan konvokesyen?',
      choices: ['MyAlumni UiTM', 'PERMATA Search', 'UFUTURE'],
      hint: 'Pilih perkhidmatan yang ditujukan kepada bekas pelajar.',
      capture: { dwell: 1.25 },
    }, {
      question: 'Dewan Agung Tuanku Canselor di kampus Shah Alam biasa digunakan untuk acara apa?',
      choices: ['Istiadat konvokesyen', 'Pendaftaran kursus dalam talian', 'Peminjaman buku'],
      hint: 'Acara ini melibatkan graduan dan penyampaian skrol.',
      capture: { dwell: .85 },
    }],
  },
  {
    id: 'card', area: 'Bonus · Warga Kampus', name: 'Kad Matrik Ninja', symbol: '🪪',
    rounds: [{
      question: 'Nombor matrik UiTM mengenal pasti siapa?',
      choices: ['Pelajar berdaftar', 'Buku yang dipinjam', 'Bas kampus'],
      hint: 'Nombor ini digunakan dalam urusan akademik dan pendaftaran.',
      capture: { spin: 1.4 },
    }, {
      question: 'Apakah kegunaan utama kad matrik UiTM?',
      choices: ['Bukti identiti pelajar', 'Sijil tamat pengajian', 'Surat tawaran kemasukan'],
      hint: 'Kad ini dibawa semasa menjalankan urusan di kampus.',
      capture: { spin: 1.95 },
    }],
  },

];

export function completedRounds(mission, record) {
  const count = record?.[mission.id];
  return Number.isInteger(count) ? Math.max(0, Math.min(count, mission.rounds.length)) : 0;
}

export const mainCount = 6;
const originalIds = new Set(['book', 'bot', 'stamp', 'cap']);

export function campaignProgress(stored) {
  const collection = Array.isArray(stored?.collection) ? stored.collection : [];
  const rounds = Object.fromEntries(missions.map(mission => [
    mission.id,
    originalIds.has(mission.id) && collection.includes(mission.id) ?
      mission.rounds.length : completedRounds(mission, stored?.quizRounds),
  ]));
  const caught = new Set(missions.filter(mission =>
    collection.includes(mission.id) || rounds[mission.id] === mission.rounds.length).map(mission => mission.id));
  return { rounds, caught };
}

export function available(mission, record) {
  const index = missions.indexOf(mission);
  return index >= 0 && missions.slice(0, Math.min(index, mainCount)).every(previous =>
    completedRounds(previous, record) === previous.rounds.length);
}

export function createLevel(mission, record, session = { used: new Set(), recoveries: new Map() }) {
  const saved = completedRounds(mission, record);
  const round = saved === mission.rounds.length ? 0 : saved;
  return {
    mission,
    round,
    phase: 'hunt',
    answered: 0,
    campaign: { ...session, recovery: session.recoveries.get(mission.id + ':' + round) ?? null },
  };
}

export function currentRound(level) {
  return level.mission.rounds[level.round];
}

export function launch(level) {
  if (level.phase !== 'hunt') return false;
  level.phase = 'flight';
  return true;
}

export function land(level, hit) {
  if (level.phase !== 'flight') return;
  level.phase = hit ? 'intake' : 'hunt';
}

export function quizQuestion(level) {
  if (!level.campaign) return currentRound(level);
  return level.campaign.recovery?.question ?? campaignQuestion(level.mission, level.round);
}

export function revealQuiz(level) {
  if (level.phase !== 'intake') return;
  const campaign = level.campaign;
  const isMini = campaign && roundTypes[level.mission.id][level.round] !== 'quiz';
  level.phase = isMini && !campaign.recovery?.question ? 'mini' : 'quiz';
  level.answered = 0;
  if (campaign && !isMini) campaign.used.add(currentRound(level).question);
}

function lockRound(level) {
  level.phase = 'locked';
  return { captured: level.round + 1, last: level.round + 1 === level.mission.rounds.length };
}

export function answer(level, choice) {
  if (level.phase !== 'quiz') return;
  const question = quizQuestion(level);
  if (choice !== level.answered) {
    level.phase = 'escape';
    return { hint: question.hint };
  }
  level.answered++;
  if (question.ordered && level.answered < question.choices.length) return {};
  if (level.campaign?.recovery?.question) {
    level.campaign.recovery.question = null;
    level.phase = 'mini';
    return { retryMini: true };
  }
  return lockRound(level);
}

export function completeMini(level, passed, random = Math.random) {
  if (level.phase !== 'mini') return;
  if (passed) return lockRound(level);
  const campaign = level.campaign;
  if (!campaign.recovery) {
    const candidates = missions.flatMap(mission => mission.rounds.map((round, index) => ({ mission, index, round })))
      .filter(({ round, mission, index }) => !campaign.used.has(round.question) && roundTypes[mission.id][index] !== 'quiz');
    const picked = candidates[Math.floor(random() * candidates.length)];
    campaign.used.add(picked.round.question);
    campaign.recovery = { question: campaignQuestion(picked.mission, picked.index) };
    campaign.recoveries.set(level.mission.id + ':' + level.round, campaign.recovery);
  }
  level.phase = 'escape';
  return { retry: true };
}

// Aksi badan mengikuti perjalanan maskot dalam ruang dunia.
export function pose(level, motion, elapsed) {
  const config = currentRound(level).capture;
  const { progress, resting } = motion;
  switch (level.mission.id) {
    case 'book': {
      const cycle = Math.max(0, elapsed) % config.cycle;
      const opening = Math.min(1, Math.max(0, (cycle - config.openAt + .4) / .4),
        Math.max(0, (config.closeAt + .35 - cycle) / .35));
      return { ...motion, y: .15 * Math.sin(progress * Math.PI), opening, flap: Math.sin(elapsed * 10.5) * .11 * opening };
    }
    case 'bot':
      return motion;
    case 'stamp': {
      const y = .23 * Math.sin(progress * Math.PI);
      return { ...motion, y, lean: -.7 * y, decoy: config.decoy };
    }
    case 'projector': {
      const cycle = config.lightOn + config.lightOff;
      return { ...motion, lit: elapsed % cycle < config.lightOn, y: .08 * Math.sin(progress * Math.PI) };
    }
    case 'umbrella': {
      const fraction = (elapsed % (config.openFor + .8)) / config.openFor;
      const opening = Math.max(.12, Math.min(1, fraction * 9, (1.12 - fraction) * 9));
      return { ...motion, opening, y: .09 * Math.sin(elapsed * 4) };
    }
    case 'bus':
      return motion;
    case 'card':
      return { ...motion, spin: elapsed * config.spin, y: .12 * Math.sin(elapsed * 5) };
    case 'cap':
      return { ...motion, y: .08 * Math.sin(progress * Math.PI),
        tassel: resting ? 0 : Math.sin(elapsed * 12) * .48, pause: config.rest > 0 && resting };
  }
}

export function advance(level) {
  if (level.phase === 'escape') {
    level.phase = 'hunt';
    return;
  }
  if (level.phase !== 'locked') return;
  if (level.round + 1 === level.mission.rounds.length) {
    level.phase = 'complete';
    return;
  }
  level.round++;
  if (level.campaign) level.campaign.recovery = level.campaign.recoveries.get(level.mission.id + ':' + level.round) ?? null;
  level.phase = 'hunt';
}
