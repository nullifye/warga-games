// Detektif Litar: a case. Three suspects, each with a jacket, shoes and a favourite drink; one of
// them is the culprit. Four dark rooms, one of each puzzle (puzzles.js) in a seeded order; each
// lit room gives one clue that rules out one innocent suspect. Pure (tests/case.test.mjs).
//
// The clues are balanced: each rules out exactly one innocent, each innocent is ruled out by
// exactly two, and the first two rooms rule out the same one, so the case can't be settled before
// the third room (accusing early is a real gamble, not a sure bonus).
//
// The safe (optional) has a three-digit code: each digit is one of the culprit's details (jacket,
// drink, shoes) read through the legend on its sticker, so it takes the three detail clues. (Not a
// count of suspects sharing a detail: the balanced clues make that 2 every time.)
import { shuffle } from '../../shared/rng.js';
import { makeTiles, makeLogic, makePhone, makeRepair } from './puzzles.js';

const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, list) => list[Math.floor(rng() * list.length)];

// [name, role, look]: look picks the drawn avatar's skin and hair (main.js).
export const PEOPLE = [
  ['Encik Ravi', 'juruteknik', 0], ['Kak Mah', 'kerani', 1], ['Faiz', 'pelatih', 2], ['Mei Ling', 'akauntan', 3],
  ['Pak Long', 'pengawal', 4], ['Cik Ani', 'setiausaha', 5], ['Arjun', 'pereka', 6], ['Kak Ros', 'tukang cuci', 7],
  ['Hafiz', 'pemandu', 8], ['Siti', 'pegawai IT', 9],
];
export const JACKETS = { merah: '#ef4444', biru: '#3b82f6', hijau: '#22c55e', hitam: '#1f2937' };
export const SHOES = ['kasut sukan', 'kasut kulit', 'selipar'];
export const DRINKS = ['kopi', 'teh tarik', 'air kotak'];
export const ITEMS = ['laptop CEO', 'cop syarikat', 'cakera keras sandaran', 'beg duit kutipan', 'kunci bilik server', 'fail tender'];

/** The four kinds of room. source: who or what the clue comes from. */
export const KINDS = {
  tiles: { names: ['Lobi', 'Pantri'], job: 'Sambung wayar lampu', source: (name) => (name === 'Lobi' ? 'Log kad akses lobi' : 'Pengawal yang meronda pantri') },
  logic: { names: ['Bilik CCTV'], job: 'Betulkan litar kunci', source: () => 'Rakaman CCTV 9:41' },
  phone: { names: ['Bilik Telefon'], job: 'Sambung papan suis', source: () => 'Panggilan yang dipintas' },
  repair: { names: ['Meja Juruteknik'], job: 'Baiki kamera pintu', source: () => 'Memori kamera pintu yang dibaiki' },
};
const FACT = {
  alibi: (C, gone) => `${gone.name} keluar bangunan pukul 9:12 malam dan tidak masuk semula.`,
  jacket: (C) => `penceroboh Bilik CEO memakai jaket ${C.jacket}.`,
  drink: (C) => `penceroboh sempat minum ${C.drink} di pantri sebelum lampu padam.`,
  shoes: (C) => `penceroboh memakai ${C.shoes}.`,
};
/** The sticker's legend: each detail's value, numbered from 1 in its list's order. */
export const LEGEND = { jacket: Object.keys(JACKETS), drink: DRINKS, shoes: SHOES };
const SAFE_SAY = { jacket: 'jaket penceroboh', drink: 'minuman penceroboh', shoes: 'kasut penceroboh' };

/** Each level's puzzle sizes. */
export const SIZES = {
  mudah: { tiles: 4, gates: ['AND', 'OR'], lines: 3, direct: true, parts: 5 },
  sederhana: { tiles: 5, gates: ['AND', 'OR', 'XOR', 'NAND'], lines: 4, direct: true, parts: 7 },
  susah: { tiles: 6, gates: ['AND', 'OR', 'XOR', 'NAND'], lines: 4, direct: false, parts: 9 },
};

function makePuzzle(kind, level, rng) {
  const S = SIZES[level];
  if (kind === 'tiles') return makeTiles(S.tiles, rng);
  if (kind === 'logic') return makeLogic(S.gates, rng);
  if (kind === 'phone') return makePhone(S.lines, S.direct, rng);
  return makeRepair(S.parts, rng);
}

export function makeCase(level, rng) {
  for (;;) {
    const people = shuffle(PEOPLE, rng).slice(0, 3).map(([name, role, look]) => ({
      name, role, look, jacket: pick(rng, Object.keys(JACKETS)), shoes: pick(rng, SHOES), drink: pick(rng, DRINKS),
    }));
    const culprit = int(rng, 0, 2), C = people[culprit];
    const innocents = [0, 1, 2].filter((i) => i !== culprit);
    const gone = pick(rng, innocents);
    const outBy = {
      alibi: [gone],
      jacket: innocents.filter((i) => people[i].jacket !== C.jacket),
      drink: innocents.filter((i) => people[i].drink !== C.drink),
      shoes: innocents.filter((i) => people[i].shoes !== C.shoes),
    };
    if (Object.values(outBy).some((o) => o.length !== 1)) continue;
    if (innocents.some((i) => Object.values(outBy).filter((o) => o[0] === i).length !== 2)) continue;
    const clues = shuffle(Object.keys(outBy), rng);
    if (outBy[clues[0]][0] !== outBy[clues[1]][0]) continue;
    const rooms = shuffle(Object.keys(KINDS), rng).map((kind, i) => {
      const name = pick(rng, KINDS[kind].names);
      const clue = clues[i];
      return { kind, name, clue, rules: outBy[clue][0], text: `${KINDS[kind].source(name)}: ${FACT[clue](C, people[gone])}`, P: makePuzzle(kind, level, rng) };
    });
    const order = shuffle(['jacket', 'drink', 'shoes'], rng);
    const safe = {
      needs: order,
      code: order.map((k) => LEGEND[k].indexOf(C[k]) + 1),
      rules: order.map((k, i) => `Digit ${i + 1} = ${SAFE_SAY[k]}: ${LEGEND[k].map((v, n) => `${v} ${n + 1}`).join(', ')}`),
    };
    return { level, people, culprit, rooms, item: pick(rng, ITEMS), safe };
  }
}
