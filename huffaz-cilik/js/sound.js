// Huffaz Cilik's sounds, synthesised like the other games' (no files): soft and calm, as befits a
// Quran class. A light tap, a bell for a right answer, a gentle low note (never a buzzer) for a
// wrong one, a soft tick in the last seconds, and a rising chime at the end. No music.
//
// The teacher's voice, as soft: a murmur of syllables while their words are typed out (as a
// comic's speech bubble "speaks"), and a few words said aloud after an answer ("Syabas, kamu
// betul!", "Cuba lagi, kamu boleh!"), from small files made once with an open Malay voice
// (tools/huffaz-voice.py). Both stay away while the qari recites.
let ctx = null;
let muted = false;
let quiet = false;

export const setMuted = (m) => { muted = m; if (m) hush(); };
/** While the qari recites, the game makes no sound of its own (the teacher stops mid-word). */
export const setQuiet = (q) => { quiet = q; if (q) hush(); };

/** Creates or wakes the audio context; call from a tap or key press (browsers require one). */
export function unlockSound() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
  if (ctx) WORDS.forEach(loadWords); // fetched ahead, so the first answer's words come at once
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
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(gain, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + length);
  osc.connect(g).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + length + 0.02);
}

/** A bell: a sine with a quieter, inharmonic overtone, ringing out. */
function bell(freq, gain, length, delay = 0) {
  tone('sine', [[0, freq]], gain, length, delay);
  tone('sine', [[0, freq * 2.76]], gain * 0.2, length * 0.5, delay);
}

/** tap · right · part · wrong · tick · timeout · go · cheer · end · mic */
export function play(name) {
  if (muted || quiet || !ctx || ctx.state !== 'running') return;
  if (name === 'tap') tone('triangle', [[0, 740], [0.05, 880, 'ramp']], 0.035, 0.07);
  if (name === 'right') [1047, 1319].forEach((f, i) => bell(f, 0.06, 0.45, i * 0.09));
  if (name === 'part') bell(988, 0.05, 0.4);
  if (name === 'wrong') {
    tone('sine', [[0, 330], [0.25, 262, 'ramp']], 0.07, 0.32);
    tone('sine', [[0, 247]], 0.04, 0.3, 0.12);
  }
  if (name === 'tick') tone('sine', [[0, 1200]], 0.025, 0.05);
  if (name === 'timeout') [523, 440].forEach((f, i) => tone('triangle', [[0, f]], 0.05, 0.25, i * 0.16));
  if (name === 'go') [784, 1047].forEach((f, i) => bell(f, 0.06, 0.4, i * 0.1));
  if (name === 'cheer') [784, 988, 1175, 1568].forEach((f, i) => bell(f, 0.055, i === 3 ? 0.7 : 0.3, i * 0.11));
  if (name === 'end') [659, 784, 988].forEach((f, i) => bell(f, 0.05, i === 2 ? 0.6 : 0.3, i * 0.12));
  if (name === 'mic') tone('sine', [[0, 660], [0.08, 990, 'ramp']], 0.05, 0.14);
}

// ---------- the teacher's voice ----------

const VOICE = { ustaz: 175, ustazah: 300 }; // the base pitch of each teacher's murmur, Hz
let lastSyllable = 0;

/**
 * One syllable of the teacher's murmur (dialog.js calls it as their words are typed): a short,
 * soft, rounded note near their voice's pitch, a little higher or lower each time, falling at its
 * end like speech. At most one every 75 ms.
 */
export function voice(who = 'ustaz') {
  if (muted || quiet || !ctx || ctx.state !== 'running') return;
  const at = ctx.currentTime;
  if (at - lastSyllable < 0.075) return;
  lastSyllable = at;
  const base = (VOICE[who] ?? VOICE.ustaz) * (0.9 + Math.random() * 0.24);
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const g = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(base, at);
  osc.frequency.exponentialRampToValueAtTime(base * 0.9, at + 0.07);
  filter.type = 'lowpass';
  filter.frequency.value = base * 5; // a vowel, not a beep
  filter.Q.value = 0.8;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.05, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.085);
  osc.connect(filter).connect(g).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + 0.1);
}

// ---------- the teacher's words aloud ----------

/** audio/guru/<word>.mp3, each named for the first word of the line it goes with (lines.js). */
const WORDS = ['syabas', 'tahniah', 'jawapan', 'cuba', 'kamu', 'sikit'];
/** One voice for both: slower and lower for the ustaz, faster and higher for the ustazah. */
const WORDS_RATE = { ustaz: 0.92, ustazah: 1.18 };
const buffers = new Map(); // word → Promise of its AudioBuffer (null if it can't be had)
let saying = null; // { src, until }
let said = 0; // counts speak() calls: a word still loading plays only if it is still the latest
let voiceOn = true;

/** The Suara Guru switch: off stops the teacher now, and any words still loading. */
export const setVoice = (on) => { voiceOn = on; if (!on) hush(); };

function hush() {
  said += 1;
  saying?.src.stop();
  saying = null;
}

function loadWords(word) {
  if (!buffers.has(word)) {
    buffers.set(word, fetch(new URL(`../audio/guru/${word}.mp3`, import.meta.url))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((data) => ctx.decodeAudioData(data))
      .catch(() => {
        buffers.delete(word); // offline for now: tried again next time
        return null;
      }));
  }
  return buffers.get(word);
}

/** The teacher says the opening words of `line` aloud, when it starts with one of WORDS. */
export async function speak(line, who = 'ustaz') {
  const word = line.match(/^\p{L}+/u)?.[0].toLowerCase();
  if (!WORDS.includes(word) || !voiceOn || muted || quiet || !ctx) return;
  const n = ++said;
  const buf = await loadWords(word);
  // Loaded late: a newer answer's words, the switch or the qari came first.
  if (!buf || n !== said || !voiceOn || muted || quiet || ctx.state !== 'running') return;
  saying?.src.stop();
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = WORDS_RATE[who] ?? 1;
  const g = ctx.createGain();
  g.gain.value = 0.9;
  src.connect(g).connect(ctx.destination);
  src.start();
  saying = { src, until: ctx.currentTime + buf.duration / src.playbackRate.value };
}

/** Whether the teacher is saying words aloud now (the murmur waits). */
export const speaking = () => Boolean(saying && ctx && ctx.currentTime < saying.until);
