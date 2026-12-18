// The written questions: every kind can be answered, for every surah, at every level, over many
// seeds; the same seed gives the same round.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRound, makeDrill, partsOf, PART_WORDS, TYPES, typesFor, ORDER, surahOf } from '../js/bank.js';
import { LEVELS, ROUND, judgeName } from '../js/rules.js';
import { judgeWord, tokenize, align, words, letters } from '../js/arabic.js';
import { MAKSUD } from '../js/terjemahan.js';
import { mulberry32 } from '../../shared/rng.js';

/** Whether a question is well formed and its own answer would be marked right. */
function check(q) {
  const where = `${q.type} ${q.surah}:${q.ayah}`;
  assert.ok(q.ask, where);
  switch (q.input) {
    case 'choice': {
      assert.ok(q.options.length >= 2, where);
      assert.ok(q.answer >= 0 && q.answer < q.options.length, where);
      const texts = q.options.map((o) => o.text);
      assert.equal(new Set(texts).size, texts.length, `${where}: options repeat`);
      break;
    }
    case 'order': {
      assert.equal(q.tiles.length, q.answer.length, where);
      assert.deepEqual(q.tiles.map((t) => t.text).sort(), q.answer.slice().sort(), `${where}: tiles are the answer's`);
      assert.ok(q.tiles.length >= 2, where);
      // Isi's letter tiles spell the word as written (ة, ى, hamza kept), not its matching form.
      if (q.type === 'isi') {
        const written = words(surahOf(q.surah).ayat[q.ayah - 1][1])[q.show.blank];
        assert.equal(q.answer.join(''), letters(written), `${where}: spelt as written`);
      }
      break;
    }
    case 'match': {
      assert.equal(q.left.length, q.right.length, where);
      assert.deepEqual(q.pairs.slice().sort(), q.right.map((_, i) => i), `${where}: one right for each left`);
      // Each column unique: two alike on one side would make a right-looking pair count wrong.
      assert.equal(new Set(q.left.map((t) => (t.ar ? tokenize(t.text).join(' ') : t.text))).size, q.left.length, `${where}: left repeats`);
      assert.equal(new Set(q.right.map((t) => t.text)).size, q.right.length, `${where}: right repeats`);
      // Surah names: four surahs, so on none of them (their progress isn't touched).
      if (!q.left[0].ar) assert.equal(q.surah, null, `${where}: names over four surahs`);
      break;
    }
    case 'type': {
      assert.ok(q.answers.length, where);
      if (q.judge === 'word') assert.equal(judgeWord(q.answers, q.answers[0]), 'right', where);
      if (q.judge === 'name') assert.equal(judgeName(q.surah, q.answers[0]), 'right', where);
      if (q.judge === 'number') assert.match(q.answers[0], /^\d+$/, where);
      if (q.judge === 'ayah') {
        const exp = tokenize(q.words.join(' '));
        assert.ok(align(exp, tokenize(q.answers[0])).status.every((s) => s === 'ok'), where);
      }
      break;
    }
    default:
      assert.fail(`${where}: input ${q.input}`);
  }
}

test('every kind, at each of its levels, for every surah it can be made for', () => {
  for (const [name, t] of Object.entries(TYPES)) {
    for (const level of t.levels) {
      let made = 0;
      for (const no of ORDER) {
        for (let seed = 1; seed <= 6; seed++) {
          const q = t.make({ rng: mulberry32(seed * 7919 + no), level, maksud: MAKSUD }, no);
          if (!q) continue;
          made++;
          assert.equal(q.type, name);
          check(q);
        }
      }
      assert.ok(made > ORDER.length, `${name} at ${level}: only ${made}`);
    }
  }
});

test('a round has ROUND questions, for one surah or the whole Juz, at every level, over 200 seeds', () => {
  for (const level of LEVELS) {
    for (let seed = 1; seed <= 200; seed++) {
      const scope = seed % 3 === 0 ? [] : [ORDER[seed % ORDER.length]];
      const round = makeRound({ seed, level, scope, maksud: seed % 2 ? MAKSUD : null, online: seed % 4 === 0 });
      assert.equal(round.length, ROUND, `${level} seed ${seed}`);
      for (const q of round) check(q);
      if (scope.length) {
        for (const q of round) if (q.type !== 'urutan' && q.type !== 'padan') assert.equal(q.surah, scope[0]);
        assert.ok(!round.some((q) => q.type === 'teka'), 'no Teka Surah in a one-surah round');
      }
    }
  }
});

test('the same seed gives the same round', () => {
  const a = makeRound({ seed: 42, level: 'sederhana', scope: [], maksud: MAKSUD });
  const b = makeRound({ seed: 42, level: 'sederhana', scope: [], maksud: MAKSUD });
  assert.deepEqual(a, b);
  const c = makeRound({ seed: 43, level: 'sederhana', scope: [], maksud: MAKSUD });
  assert.notDeepEqual(a.map((q) => q.key), c.map((q) => q.key));
});

test('kinds that need the meanings or the network are left out without them', () => {
  assert.ok(!typesFor('sederhana', {}).includes('maksud'));
  assert.ok(typesFor('sederhana', { maksud: MAKSUD }).includes('maksud'));
  // Tafsir is never on Mudah, meanings or not.
  assert.ok(!typesFor('mudah', { maksud: MAKSUD }).includes('maksud'));
  assert.ok(makeRound({ seed: 3, level: 'mudah', scope: [], maksud: MAKSUD }).every((q) => !q.meaning && q.type !== 'maksud'));
  assert.ok(!typesFor('sederhana', {}).includes('dengar'));
  assert.ok(typesFor('sederhana', { online: true }).includes('dengar'));
  const round = makeRound({ seed: 5, level: 'sederhana', scope: [], maksud: null, online: false });
  assert.ok(!round.some((q) => q.type === 'maksud' || q.type === 'dengar'));
});

test('the very short surahs still make a full round', () => {
  for (const no of [103, 108, 110]) {
    assert.ok(surahOf(no).ayat.length <= 3);
    for (const level of LEVELS) assert.equal(makeRound({ seed: no, level, scope: [no], maksud: MAKSUD }).length, ROUND);
  }
});

test('Isi at Sederhana spells a word with ta marbutah as written (101:7 عيشة)', () => {
  let found = null;
  for (let seed = 1; seed < 4000 && !found; seed++) {
    const q = TYPES.isi.make({ rng: mulberry32(seed), level: 'sederhana', maksud: null }, 101);
    if (q?.ayah === 7 && q.answer.join('') === 'عيشة') found = q;
  }
  assert.ok(found, 'a seed asks عيشة');
  assert.ok(found.tiles.some((t) => t.text === 'ة'), 'a ة tile, not ه');
});

test('Suai Padan by meanings: all of one surah names it; a mix names none', () => {
  let one = 0;
  let mixed = 0;
  for (let seed = 1; seed <= 300; seed++) {
    for (const no of [109, 103, 108]) { // 103 and 108 have too few ayat for four: mixed
      const q = TYPES.padan.make({ rng: mulberry32(seed), level: 'sederhana', maksud: MAKSUD }, no);
      if (!q.left[0].ar) continue;
      check(q);
      if (q.surah === no) one++;
      else { assert.equal(q.surah, null); mixed++; }
    }
  }
  assert.ok(one > 0 && mixed > 0, `both kinds seen (${one}, ${mixed})`);
});

test("Isi Tempat Kosong on Mudah takes its wrong options from across the juz, not only the first surahs", () => {
  const from = new Set();
  const wordSurah = new Map();
  for (const n of ORDER) surahOf(n).ayat.forEach(([u]) => { for (const w of words(u)) if (!wordSurah.has(w)) wordSurah.set(w, n); });
  for (let seed = 1; seed <= 300; seed++) {
    const q = TYPES.isi.make({ rng: mulberry32(seed), level: 'mudah', maksud: null }, 114);
    if (!q) continue;
    q.options.forEach((o, i) => { if (i !== q.answer) from.add(wordSurah.get(o.text)); });
  }
  // Under the old pool (the first 400 words), An-Nas's options came from a handful of surahs only.
  assert.ok(from.size >= 20, `options from ${from.size} surahs`);
});

test('a long ayah is taken in even parts of at most 8 words', () => {
  for (let n = 1; n <= 40; n++) {
    const parts = partsOf(n);
    assert.equal(parts[0][0], 0);
    assert.equal(parts.at(-1)[1], n);
    parts.forEach(([b, e], i) => {
      assert.ok(e > b && e - b <= PART_WORDS, `${n}: ${b}-${e}`);
      if (i) assert.equal(b, parts[i - 1][1]);
    });
  }
  assert.deepEqual(partsOf(15), [[0, 8], [8, 15]]);
});

test('a drill goes through the whole surah, ayah by ayah, in order', () => {
  for (const no of [78, 103, 112, 114]) for (const level of ['mudah', 'sederhana', 'mahir']) {
    const n = surahOf(no).ayat.length;
    const tulis = makeDrill({ seed: 1, level, no, kind: 'tulis' });
    // Every ayah, its parts together typing all its words, none longer than PART_WORDS.
    assert.deepEqual([...new Set(tulis.map((q) => q.ayah))], Array.from({ length: n }, (_, i) => i + 1), `tulis ${no}`);
    for (let a = 1; a <= n; a++) {
      const typed = tulis.filter((q) => q.ayah === a).flatMap((q) => q.words);
      assert.equal(typed.join(' '), words(surahOf(no).ayat[a - 1][1]).join(' '), `${no}:${a}`);
    }
    assert.ok(tulis.every((q) => q.words.length <= PART_WORDS));
    for (const kind of ['isi', 'susun']) {
      const qs = makeDrill({ seed: 1, level, no, kind });
      assert.ok(qs.length >= Math.min(2, n), `${kind} ${no} ${level}`);
      const ayat = qs.map((q) => q.ayah);
      assert.deepEqual(ayat, [...ayat].sort((a, b) => a - b));
      assert.ok(qs.every((q) => q.surah === no && q.type === kind));
    }
  }
});

test('Sambung Surah picks each next ayah, from the first to the last', () => {
  for (const no of [78, 103, 112, 114]) for (const level of ['mudah', 'sederhana', 'mahir']) {
    const qs = makeDrill({ seed: 2, level, no, kind: 'sambung' });
    const n = surahOf(no).ayat.length;
    assert.deepEqual(qs.map((q) => q.show.ayah[1]), Array.from({ length: n - 1 }, (_, i) => i + 1), `${no}`);
    for (const q of qs) {
      assert.equal(q.input, 'choice');
      assert.equal(q.options.length, 4);
      assert.deepEqual(q.reveal.ayah, [no, q.show.ayah[1] + 1]);
      assert.ok(q.show.from >= 1 && q.show.from <= q.show.ayah[1]);
    }
  }
});
