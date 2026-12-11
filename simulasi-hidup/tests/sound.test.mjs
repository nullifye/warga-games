// Hikayat Warga's sounds: which one plays for what just happened (cueFor is pure; the synthesis
// itself needs a browser and is not run here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cueFor, play, SOUND_NAMES, CUES } from '../js/sound.js';
import { EVENTS } from '../js/events.js';

const e = (tone) => ({ age: 20, text: 'x', tone });

test('a death is heard before anything else written that year', () => {
  assert.equal(cueFor([e('baik'), e('wang')], { died: true }), 'death');
});

test('the strongest tone of the year wins: sad, then good, then money, then news', () => {
  assert.equal(cueFor([e('wang'), e('baik'), e('sedih')]), 'sad');
  assert.equal(cueFor([e('wang'), e('baik')]), 'good');
  assert.equal(cueFor([e('peristiwa'), e('wang')]), 'money');
  assert.equal(cueFor([e('peristiwa'), e('')]), 'news');
});

test('a question waiting is heard when nothing else stands out; a quiet year is silent', () => {
  assert.equal(cueFor([e('')], { asks: true }), 'event');
  assert.equal(cueFor([e('baik')], { asks: true }), 'good');
  assert.equal(cueFor([e('')]), null);
  assert.equal(cueFor([]), null);
});

test('every diary tone the page styles has a sound, and every cue exists', () => {
  const css = readFileSync(new URL('../css/hidup.css', import.meta.url), 'utf8');
  const tones = [...css.matchAll(/\.sh-entry\.t-([a-z]+)/g)].map((m) => m[1]);
  assert.ok(tones.length >= 4);
  for (const t of tones) {
    const cue = cueFor([e(t)]);
    assert.ok(cue, t);
    assert.ok(SOUND_NAMES.includes(cue), cue);
  }
  for (const name of ['page', 'event', 'choose', 'ok', 'no', 'tab', 'birth', 'death', 'heir', 'drumroll', 'heartbeat']) assert.ok(SOUND_NAMES.includes(name), name);
});

test('playing before the first tap (no audio yet) does nothing and does not throw', () => {
  for (const name of SOUND_NAMES) play(name);
  play(null);
});

const c = (tone, cue) => ({ age: 20, text: 'x', tone, cue });

test('a moment with a sound of its own is heard over the plain tones, and a death over it', () => {
  assert.equal(cueFor([c('sedih', 'kin'), e('baik')]), 'kin');
  assert.equal(cueFor([c('sedih', 'pet'), e('sedih')]), 'pet');
  assert.equal(cueFor([c('sedih', 'ill')]), 'ill');
  assert.equal(cueFor([c('baik', 'wedding'), e('wang')]), 'wedding');
  assert.equal(cueFor([c('baik', 'baby')]), 'baby');
  assert.equal(cueFor([c('peristiwa', 'relief'), e('baik')]), 'relief');
  assert.equal(cueFor([c('sedih', 'kin'), c('sedih', 'pet')]), 'kin'); // a relative before a pet
  assert.equal(cueFor([c('sedih', 'kin')], { died: true }), 'death');
});

test('a pandemic is heard when its question is asked, over other news but not a relative lost', () => {
  assert.equal(cueFor([e('baik')], { asks: true, askCue: 'pandemic' }), 'pandemic');
  assert.equal(cueFor([c('sedih', 'kin')], { asks: true, askCue: 'pandemic' }), 'kin');
  for (const ev of EVENTS.filter((x) => x.wabak)) assert.equal(ev.sound, 'pandemic', ev.id);
});

test('every moment with its own sound has one, and every event sound exists', () => {
  for (const cue of CUES) assert.ok(SOUND_NAMES.includes(cue), cue);
  for (const ev of EVENTS.filter((x) => x.sound)) assert.ok(SOUND_NAMES.includes(ev.sound), ev.id);
});
