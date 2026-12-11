// What the teacher says in the speech bubble, a few ways for each moment so it doesn't sound like a
// machine. Pure data and one helper (unit-tested in tests/lines.test.mjs).
//
// In a line, {saya} is how the teacher speaks of themselves ("Ustaz" or "Ustazah"), {nama} the
// player's nickname, {surah} a surah's name and {n} a number.

/** The two teachers: who they are, and how each speaks of themselves. */
export const GURU = {
  ustaz: { name: 'Ustaz Anas', saya: 'Ustaz' },
  ustazah: { name: 'Ustazah Aisyah', saya: 'Ustazah' },
};

export const LINES = {
  salam: [
    'Assalamualaikum, {nama}! Jom kita ulang kaji Juz \'Amma hari ini.',
    'Assalamualaikum! Surah mana kita nak ulang hari ini, {nama}?',
    'Assalamualaikum, {nama}. Sedikit setiap hari, lama-lama jadi hafiz!',
  ],
  salamBaru: [
    'Assalamualaikum! {saya} akan uji hafazan Juz \'Amma. Mula dengan surah pendek dahulu ya.',
    'Assalamualaikum, selamat datang! Jom hafal Juz \'Amma bersama {saya}.',
  ],
  mulaSurah: [
    'Bismillah. Hari ini kita ulang Surah {surah}.',
    'Bismillah. Sedia? Kita uji Surah {surah}.',
  ],
  mulaJuz: [
    'Bismillah. Soalan dari serata Juz \'Amma. Sedia?',
    'Bismillah. Kita uji beberapa surah sekali gus.',
  ],
  mulaHarian: [
    'Cabaran Harian! Sepuluh soalan, satu cubaan sahaja. Bismillah.',
    'Soalan hari ini sama untuk semua orang. Bismillah, kita mulakan.',
  ],
  // After an answer the teacher also says the line's opening aloud: a line that starts as one of
  // the voiced phrases (audio/guru: "Syabas, kamu betul!", "Tahniah, kamu betul!", "Jawapan kamu
  // betul!", "Cuba lagi, kamu boleh!", "Kamu boleh, cuba lagi!", "Sikit lagi, cuba lagi!") gets
  // it, by its first word.
  betul: ['Syabas, kamu betul! MasyaAllah.', 'Tahniah, kamu betul!', 'Jawapan kamu betul! Bagus sekali.'],
  kombo: ['Syabas! {n} betul berturut-turut.', 'Tahniah! {n} kali betul, teruskan.'],
  separa: ['Sikit lagi! Sebahagiannya betul.', 'Kamu boleh! Hampir betul.'],
  salah: ['Cuba lagi, kamu boleh! Lihat jawapan yang betul ya.', 'Kamu boleh, cuba lagi! Kita ulang sama-sama.', 'Sikit lagi, cuba lagi! Ingat jawapan ini, insya-Allah.'],
  cubaLagi: ['Cuba lagi, kamu boleh!', 'Sikit lagi, cuba lagi!'],
  cepat: ['Cepat sikit…', 'Hampir habis!'], // short: a small bubble over the class's corner
  masaTamat: ['Masa tamat. Ini jawapannya.', 'Alamak, masa dah habis. Tengok jawapannya ya.'],
  sambung: [
    'Selamat kembali, {nama}! Kita sambung dengan soalan {n}.',
    'Jom sambung, {nama}. Soalan {n} pula, bismillah.',
  ],
  langkau: ['Tak apa, ini jawapannya. Langkau tolak {n} markah ya.', 'Baik, kita lihat jawapannya dahulu. Langkau tolak {n} markah.'],
  tamat: {
    mumtaz: ['MasyaAllah, Mumtaz! Semoga Allah memberkati hafazanmu.', 'Mumtaz! {saya} bangga dengan {nama}.'],
    'jayyid-jiddan': ['Jayyid Jiddan! Sangat baik, teruskan usaha.', 'Sangat baik! Sikit lagi sampai Mumtaz.'],
    jayyid: ['Jayyid, baik! Ulang sikit lagi, pasti lebih lancar.', 'Baik! Ulang ayat yang tersilap, ya.'],
    maqbul: ['Maqbul, lulus. Jom ulang kaji lagi esok.', 'Lulus! Lagi kerap ulang, lagi kuat ingatan.'],
    ulang: ['Tak apa, setiap huffaz pun bermula begini. Jom ulang sama-sama.', 'Jangan putus asa. Baca dan dengar dahulu, kemudian cuba lagi.'],
  },
  lisanMula: [
    'Bila sedia, tekan butang mikrofon dan mulakan bacaan. {saya} dengar.',
    'Baca dengan tenang ya. Tekan mikrofon bila sedia.',
  ],
  lisanSambung: [
    'Dengar ayat ini, kemudian sambung tiga ayat seterusnya.',
    '{saya} baca dahulu, kemudian {nama} sambung ya.',
  ],
  lisanDengar: ['{saya} sedang dengar…', 'Teruskan, bacaan sedang disemak.'],
  lisanBantu: ['Ayat seterusnya bermula dengan…', 'Ingat? Perkataan seterusnya…'],
  sendiri: [
    'Baca dahulu dari ingatan. Kemudian buka ayat dan tanda perkataan yang tersilap.',
    'Semak sendiri: baca, kemudian tanda mana yang tertinggal.',
  ],
  penutup: ['Semoga Allah mudahkan kita menghafal al-Quran. Amin.', 'Jumpa lagi esok, insya-Allah. Istiqamah ya!'],
};

/** A line for the moment: one of its ways, at random (or by `rng`), with the {…} filled in. */
export function say(list, vars = {}, rng = Math.random) {
  const options = Array.isArray(list) ? list : [String(list ?? '')];
  const line = options[Math.floor(rng() * options.length)] ?? '';
  return line.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}
