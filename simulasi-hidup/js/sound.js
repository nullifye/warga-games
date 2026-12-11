// Hikayat Warga's sounds, synthesised like the other games' (no files to download), soft and
// storybook-like: a page turned for each new year, a harp question when life asks something, a
// rising chime for a good thing (the diary's 'baik' lines: SPM, a degree, a job, a wedding, a
// child...), coins for money, a falling minor line for sad news, a soft bell for other news, a
// music box when a life begins, three slow tolls when it ends, and a hopeful rise when a child
// carries the story on; a drum roll while a result is awaited, and a heartbeat when health is
// near its end. Some moments have their own: a pandemic (an uneasy drone and a distant siren) and
// its end (a sigh of relief), a relative's death (one deep toll), a pet's (a small music box
// falling), an illness found (a hollow low note), a wedding (a peal of bells), a baby (a rattle and
// a music box). The diary's tones and cues (life.js addLog) choose which: cueFor, below, is pure.
let ctx = null;
let muted = false;
let noise = null;
let echo = null;

export const setMuted = (m) => { muted = m; };

/** Creates or wakes the audio context; call from a tap or key press (browsers require one). */
export function unlockSound() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    // A short echo for the bells: a room, not a dry beep.
    const d = ctx.createDelay();
    d.delayTime.value = 0.16;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    d.connect(fb).connect(d);
    d.connect(wet).connect(ctx.destination);
    echo = d;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(wave, freq, gain, length, delay = 0, { slide = 0, wet = false } = {}) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now);
  if (slide) osc.frequency.exponentialRampToValueAtTime(freq * slide, now + length);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(gain, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + length);
  osc.connect(g).connect(ctx.destination);
  if (wet) g.connect(echo);
  osc.start(now);
  osc.stop(now + length + 0.02);
}

/** A bell: a sine with a quieter, inharmonic overtone, ringing out into the echo. */
function bell(freq, gain, length, delay = 0) {
  tone('sine', freq, gain, length, delay, { wet: true });
  tone('sine', freq * 2.76, gain * 0.22, length * 0.45, delay, { wet: true });
}

/** A plucked string: bright at the start, quickly mellow. */
function pluck(freq, gain, length, delay = 0) {
  tone('triangle', freq, gain, length, delay, { wet: true });
  tone('sine', freq * 2, gain * 0.3, length * 0.3, delay);
}

/** Filtered noise sweeping from `from` to `to` Hz: paper, mostly. */
function rustle(gain, length, from, to, delay = 0) {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const now = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 0.9;
  f.frequency.setValueAtTime(from, now);
  f.frequency.exponentialRampToValueAtTime(to, now + length);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(gain, now + length * 0.35);
  g.gain.linearRampToValueAtTime(0.0001, now + length);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(now, Math.random() * 0.5);
  src.stop(now + length + 0.02);
}

const SOUNDS = {
  // Tahun Depan: the calendar page turned and flying off.
  page: () => {
    rustle(0.05, 0.22, 1400, 3600);
    tone('sine', 150, 0.05, 0.08, 0.02, { slide: 0.7 });
  },
  // Life asks a question (an event with choices): two harp notes rising, left open.
  event: () => [587, 784, 880].forEach((f, i) => pluck(f, 0.06, 0.5, 0.12 + i * 0.09)),
  // A choice made, or a plain action done.
  choose: () => pluck(659, 0.05, 0.25),
  ok: () => pluck(784, 0.045, 0.22),
  // An action refused (no money, not old enough, said no).
  no: () => {
    tone('triangle', 247, 0.06, 0.12);
    tone('triangle', 196, 0.06, 0.18, 0.11);
  },
  // A good thing: an achievement. A rising major arpeggio and a bell on top.
  good: () => {
    [523, 659, 784].forEach((f, i) => pluck(f, 0.06, 0.4, 0.1 + i * 0.08));
    bell(1047, 0.06, 1.1, 0.34);
    bell(1568, 0.025, 0.8, 0.4);
  },
  // Money in or out: coins.
  money: () => {
    bell(2093, 0.035, 0.25, 0.08);
    bell(2637, 0.03, 0.3, 0.16);
    rustle(0.015, 0.06, 6000, 7000, 0.08);
  },
  // Sad news: a slow falling minor line.
  sad: () => [440, 349, 294].forEach((f, i) => tone('sine', f, 0.07, i === 2 ? 1.2 : 0.5, 0.12 + i * 0.32, { wet: true })),
  // Other news.
  news: () => bell(880, 0.05, 0.7, 0.1),
  // Tab change: a tiny tick.
  tab: () => tone('sine', 1400, 0.018, 0.035),
  // A life begins: a music box.
  birth: () => [1047, 1319, 1568, 1319, 2093].forEach((f, i) => bell(f, 0.04, i === 4 ? 1.2 : 0.45, i * 0.16)),
  // A life ends: three slow tolls.
  death: () => [0, 1.1, 2.2].forEach((t) => {
    bell(196, 0.11, 2.4, t);
    tone('sine', 98, 0.05, 2, t);
  }),
  // Waiting for a result (an interview, SPM, a draw): a soft drum roll, building.
  drumroll: () => {
    for (let i = 0; i < 18; i++) tone('triangle', 98 + i * 3, 0.018 + i * 0.003, 0.08, i * 0.07);
    rustle(0.02, 1.25, 300, 900);
  },
  // Health near its end: two slow heartbeats, lub-dub.
  heartbeat: () => [0, 0.95].forEach((t) => {
    tone('sine', 62, 0.2, 0.16, t, { slide: 0.8 });
    tone('sine', 55, 0.13, 0.16, t + 0.24, { slide: 0.8 });
  }),
  // A pandemic: a low drone a tritone apart, swelling, and a siren far off, rising and falling.
  pandemic: () => {
    tone('sine', 110, 0.07, 2.4, 0, { wet: true });
    tone('sine', 155.6, 0.045, 2.4, 0.15, { wet: true });
    tone('triangle', 55, 0.05, 2.2);
    tone('sine', 560, 0.022, 0.9, 0.35, { slide: 1.45, wet: true });
    tone('sine', 812, 0.022, 0.9, 1.25, { slide: 0.69, wet: true });
  },
  // A pandemic over: a breath out, then a slow major rise.
  relief: () => {
    rustle(0.03, 0.7, 900, 300);
    [392, 494, 587, 784].forEach((f, i) => pluck(f, 0.05, 0.7, 0.3 + i * 0.18));
  },
  // A relative gone: one deep toll, then a quiet falling line.
  kin: () => {
    bell(165, 0.12, 2.6);
    tone('sine', 82.5, 0.05, 2.2);
    [392, 330, 262].forEach((f, i) => tone('sine', f, 0.05, i === 2 ? 1.4 : 0.55, 1.1 + i * 0.4, { wet: true }));
  },
  // A pet gone: a small music box, falling and slowing.
  pet: () => [1319, 1175, 988, 880, 659].forEach((f, i) => bell(f, 0.035, i === 4 ? 1.3 : 0.4, i * (0.2 + i * 0.04))),
  // An illness found: a hollow low note rubbing against its neighbour, sinking.
  ill: () => {
    tone('triangle', 196, 0.06, 0.6);
    tone('triangle', 207.7, 0.045, 0.6);
    tone('sine', 147, 0.06, 1, 0.45, { slide: 0.85, wet: true });
  },
  // A wedding: a peal of bells, twice down the scale.
  wedding: () => [1568, 1397, 1319, 1175, 1047, 1568, 1397, 1319, 1175, 1047].forEach((f, i) => bell(f, 0.03, i === 9 ? 1.4 : 0.5, i * 0.13 + (i >= 5 ? 0.15 : 0))),
  // A baby: a rattle shaken twice, then a music box rising.
  baby: () => {
    rustle(0.03, 0.09, 5000, 7000);
    rustle(0.03, 0.09, 5000, 7000, 0.16);
    [1047, 1319, 1568, 2093].forEach((f, i) => bell(f, 0.035, i === 3 ? 1.1 : 0.4, 0.35 + i * 0.15));
  },
  // A child carries the story on: a hopeful rise.
  heir: () => {
    [392, 523, 659, 784].forEach((f, i) => pluck(f, 0.055, 0.55, i * 0.14));
    bell(1047, 0.05, 1.3, 0.6);
  },
};

export function play(name) {
  if (muted || !ctx || ctx.state !== 'running') return;
  SOUNDS[name]?.();
}

/** The diary's tones (life.js addLog), strongest first, and the sound each one plays. */
const TONES = [['sedih', 'sad'], ['takdir', 'heir'], ['baik', 'good'], ['wang', 'money'], ['peristiwa', 'news']];
/** The moments with a sound of their own (a line's `cue`, or a question's), strongest first. */
export const CUES = ['kin', 'pet', 'pandemic', 'ill', 'wedding', 'baby', 'relief'];

/**
 * The one sound for what just happened: the diary lines it wrote (`entries`), whether the life
 * just ended (`died`), whether a question now waits (`asks`) and its own sound (`askCue`: a
 * pandemic's). Death first, then the strongest moment with a sound of its own, then the strongest
 * tone, then a question; null if nothing stands out.
 */
export function cueFor(entries, { died = false, asks = false, askCue = null } = {}) {
  if (died) return 'death';
  for (const c of CUES) if (askCue === c || entries.some((e) => e.cue === c)) return c;
  for (const [t, name] of TONES) if (entries.some((e) => e.tone === t)) return name;
  return asks ? 'event' : null;
}

export const SOUND_NAMES = Object.keys(SOUNDS);
