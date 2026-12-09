// Cantum's sounds, synthesised like the other games' (no files): a paper rustle to pick a piece
// up, a click when it snaps in, a boing to jump, a chime for the
// card, a jingle at the door.
let ctx = null;
let muted = false;
let noise = null;

export const setMuted = (m) => { muted = m; };

/** Creates or wakes the audio context; call from a tap or key press (browsers require one). */
export function unlockSound() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx?.state === 'suspended') ctx.resume();
}

function tone(wave, notes, gain, length, delay = 0) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = wave;
  for (const [t, f, how] of notes) {
    if (how === 'ramp') osc.frequency.exponentialRampToValueAtTime(f, now + t);
    else osc.frequency.setValueAtTime(f, now + t);
  }
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + length);
  osc.connect(g).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + length + 0.02);
}

function hiss(gain, length, freq, delay = 0) {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const now = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + length);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(now, Math.random() * 0.5);
  src.stop(now + length + 0.02);
}

const tune = (freqs, step, wave = 'triangle', gain = 0.08) =>
  freqs.forEach((f, i) => tone(wave, [[0, f]], gain, i === freqs.length - 1 ? 0.4 : step * 1.4, i * step));

/** lift · snap · turn · jump · land · key · gate · locked · spike · lamp · ghost · win · done · go · rest */
export function play(name) {
  if (muted || !ctx || ctx.state !== 'running') return;
  if (name === 'lift') hiss(0.25, 0.12, 3000);
  if (name === 'snap') {
    tone('square', [[0, 1800], [0.03, 900, 'ramp']], 0.05, 0.05);
    hiss(0.2, 0.05, 1500, 0.01);
  }
  if (name === 'turn') {
    hiss(0.18, 0.1, 2200);
    tone('triangle', [[0, 520], [0.08, 780, 'ramp']], 0.05, 0.1);
  }
  if (name === 'gate') {
    tone('square', [[0, 900], [0.05, 1400, 'ramp']], 0.05, 0.08);
    hiss(0.3, 0.45, 600, 0.08);
  }
  if (name === 'lamp') {
    tone('sine', [[0, 880], [0.3, 220, 'ramp']], 0.08, 0.35);
    tone('triangle', [[0, 1760]], 0.04, 0.2);
  }
  if (name === 'ghost') {
    // Wooo: a wobbly falling whistle.
    tone('sine', [[0, 700], [0.25, 900, 'ramp'], [0.7, 300, 'ramp']], 0.08, 0.75);
    tone('sine', [[0, 705], [0.25, 910, 'ramp'], [0.7, 305, 'ramp']], 0.05, 0.75);
  }
  if (name === 'jump') tone('square', [[0, 300], [0.12, 620, 'ramp']], 0.04, 0.14);
  if (name === 'land') tone('sine', [[0, 140], [0.06, 70, 'ramp']], 0.1, 0.08);
  if (name === 'key') [1047, 1319, 1568].forEach((f, i) => tone('sine', [[0, f]], 0.07, 0.15, i * 0.06));
  if (name === 'locked') {
    tone('square', [[0, 180]], 0.05, 0.08);
    tone('square', [[0, 140]], 0.05, 0.1, 0.08);
  }
  if (name === 'spike') tone('sawtooth', [[0, 500], [0.25, 120, 'ramp']], 0.06, 0.3);
  if (name === 'win') tune([523, 659, 784, 1047], 0.08, 'square', 0.05);
  if (name === 'done') tune([523, 659, 784, 1047, 1319, 1568], 0.1, 'square', 0.05);
  if (name === 'go') tune([440, 660], 0.07);
  if (name === 'rest') {
    tone('triangle', [[0, 520]], 0.08, 0.1);
    tone('triangle', [[0, 390]], 0.08, 0.14, 0.09);
  }
}

// ---------- calm music ----------
// An original, hopeful ballad, composed here (no recording, nothing borrowed): picked
// guitar-like chords and a soft piano, slow (76 beats a minute) in D major, on a plain
// four-chord loop (D, A, Bm, G). It starts with just the picking and builds a layer at a time:
// bass, then the piano's melody, then a warm swell, then quiet again, round and round. The
// melody is made up as it goes from the notes of each chord, a phrase at a time, so it never
// quite repeats.

const BPM = 76;
const BEAT = 60 / BPM;
const EIGHTH = BEAT / 2;
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
// Each chord for one bar: its notes for the picking (low to high), and its bass note.
const CHORDS = [
  { pick: [50, 57, 62, 66, 69], bass: 38, tones: [74, 78, 81] }, // D
  { pick: [45, 52, 57, 61, 64], bass: 33, tones: [73, 76, 81] }, // A
  { pick: [47, 54, 59, 62, 66], bass: 35, tones: [74, 78, 83] }, // Bm
  { pick: [43, 50, 55, 59, 62], bass: 31, tones: [74, 79, 83] }, // G
];
const SCALE = [69, 71, 73, 74, 76, 78, 79, 81, 83, 85, 86]; // D major, around the middle
// The picking pattern over a bar of eighths (indexes into the chord's notes).
const PICK = [0, 2, 3, 4, 1, 3, 2, 3];
// How the song builds: which layers play in each 4-bar section (it cycles).
const SECTIONS = [
  { bass: false, melody: false, swell: false },
  { bass: true, melody: false, swell: false },
  { bass: true, melody: true, swell: false },
  { bass: true, melody: true, swell: true },
  { bass: true, melody: true, swell: true },
  { bass: true, melody: false, swell: false },
];

let musicWanted = false;
let music = null; // { out, echo, timer, next (time of the next eighth), n (eighths so far), note, phrase }

/** Music on or off (the Muzik switch). It starts once sound is unlocked by a tap. */
export function setMusic(on) {
  musicWanted = on;
  if (on) startMusic();
  else stopMusic();
}

/** Starts the music if it's wanted and the audio is running (call after unlockSound). */
export function startMusic() {
  if (!musicWanted || music || !ctx) return;
  if (ctx.state !== 'running') {
    ctx.resume().then(() => startMusic());
    return;
  }
  const out = ctx.createGain();
  out.gain.setValueAtTime(0.0001, ctx.currentTime);
  out.gain.exponentialRampToValueAtTime(0.9, ctx.currentTime + 3); // fade in
  const warm = ctx.createBiquadFilter();
  warm.type = 'lowpass';
  warm.frequency.value = 3200;
  out.connect(warm).connect(ctx.destination);
  // A little room around the piano.
  const echo = ctx.createDelay(1);
  echo.delayTime.value = BEAT * 0.5;
  const fb = ctx.createGain();
  fb.gain.value = 0.25;
  const wet = ctx.createGain();
  wet.gain.value = 0.28;
  echo.connect(fb).connect(echo);
  echo.connect(wet).connect(out);
  music = { out, echo, nodes: [warm, echo, fb, wet], next: ctx.currentTime + 0.1, n: 0, note: 3, phrase: [] };
  music.timer = setInterval(schedule, 100);
  schedule();
}

/** Fades the music out and stops it. */
export function stopMusic() {
  if (!music) return;
  const m = music;
  music = null;
  clearInterval(m.timer);
  const now = ctx.currentTime;
  m.out.gain.cancelScheduledValues(now);
  m.out.gain.setValueAtTime(m.out.gain.value, now);
  m.out.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
  // Every node of this graph let go (the echo feeds itself, so it would keep the rest alive):
  // a new one is built each time the music starts again.
  setTimeout(() => { for (const n of [m.out, ...m.nodes]) n.disconnect(); }, 1500);
}

/** A plucked string: bright at first, dulling and dying away. */
function pluck(freq, at, gain, dest) {
  const osc = ctx.createOscillator();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.value = freq;
  f.type = 'lowpass';
  f.frequency.setValueAtTime(freq * 6, at);
  f.frequency.exponentialRampToValueAtTime(freq * 1.2, at + 0.5);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 1.6);
  osc.connect(f).connect(g).connect(dest);
  osc.start(at);
  osc.stop(at + 1.7);
}

/** A soft piano-ish note: a quick strike and a long fade, with a quiet octave on top. */
function piano(freq, at, length, gain, dest) {
  for (const [mult, type, share] of [[1, 'triangle', 1], [2, 'sine', 0.25], [1.002, 'sine', 0.4]]) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq * mult;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain * share, at + 0.01);
    g.gain.exponentialRampToValueAtTime(gain * share * 0.35, at + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(g).connect(dest);
    g.connect(music.echo);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}

/** A slow warm swell (strings, roughly) under a whole bar. */
function swell(freqs, at, length, dest) {
  for (const freq of freqs) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.014, at + length * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(g).connect(dest);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}

/** A two-bar phrase for the piano: [eighth, scale index, length in eighths], made up afresh. */
function newPhrase(m, chord) {
  const out = [];
  const near = (target) => SCALE.reduce((b, n, i) => (Math.abs(n - target) < Math.abs(SCALE[b] - target) ? i : b), 0);
  let i = near(chord.tones[Math.floor(Math.random() * chord.tones.length)]);
  let t = Math.random() < 0.5 ? 0 : 1;
  while (t < 14) {
    const len = [1, 2, 2, 3, 4][Math.floor(Math.random() * 5)];
    out.push([t, i, len]);
    t += len + (Math.random() < 0.25 ? 1 : 0);
    i = Math.max(0, Math.min(SCALE.length - 1, i + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]));
  }
  // End the phrase long, on a note of the chord it lands on.
  if (out.length) out[out.length - 1][2] = Math.max(out.at(-1)[2], 4);
  m.note = i;
  return out;
}

/** Schedules the eighths that start in the next half second. */
function schedule() {
  const m = music;
  if (!m) return;
  while (m.next < ctx.currentTime + 0.5) {
    const at = m.next;
    const bar = Math.floor(m.n / 8);
    const inBar = m.n % 8;
    const chord = CHORDS[bar % CHORDS.length];
    const section = SECTIONS[Math.floor(bar / 4) % SECTIONS.length];
    // The picking, every eighth, a little softer off the beat.
    pluck(midi(chord.pick[PICK[inBar]]), at, inBar % 2 ? 0.022 : 0.03, m.out);
    if (inBar === 0) {
      if (section.bass) piano(midi(chord.bass + 12), at, BEAT * 3.5, 0.05, m.out);
      if (section.swell) swell(chord.tones.map((n) => midi(n - 12)), at, BEAT * 4.2, m.out);
      // A new phrase every other bar.
      if (section.melody && bar % 2 === 0) m.phrase = newPhrase(m, chord).map(([t, i, len]) => [m.n + t, i, len]);
    }
    if (section.melody) {
      for (const [t, i, len] of m.phrase) if (t === m.n) piano(midi(SCALE[i]), at, EIGHTH * len + 0.6, 0.055, m.out);
    }
    m.n += 1;
    m.next += EIGHTH;
  }
}
