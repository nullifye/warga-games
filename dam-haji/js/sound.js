// Dam Haji's sounds, synthesised like congkak/js/sound.js (no files to download): wooden pieces
// set down on a wooden board, a sharper knock for a capture, a chime for a new haji, and short
// cues for turns and the result.
let ctx = null;
let muted = false;

export const setMuted = (m) => { muted = m; };

/** Creates or wakes the audio context; call from a tap (browsers require one). */
export function unlockSound() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx?.state === 'suspended') ctx.resume();
}

function tone(wave, freq, gain, length, delay = 0, endFreq = freq) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + length);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(gain, now + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, now + length);
  osc.connect(g).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + length + 0.02);
}

/** A short burst of filtered noise: wood on wood. */
function knock(freq, gain, length, delay = 0) {
  const now = ctx.currentTime + delay;
  const frames = Math.ceil(ctx.sampleRate * length);
  const buf = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 3;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = 3;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(band).connect(g).connect(ctx.destination);
  src.start(now);
}

/**
 * select: a piece picked up · move: set down · capture: a piece jumped · haji: crowned ·
 * deny: not allowed · turn: the player's turn · win / lose / draw: the game ends.
 */
export function play(name) {
  if (muted || !ctx || ctx.state !== 'running') return;
  if (name === 'select') knock(1900, 0.35, 0.04);
  if (name === 'move') { knock(900, 0.9, 0.07); tone('sine', 190, 0.05, 0.08, 0, 140); }
  if (name === 'capture') { knock(1300, 1.1, 0.06); knock(700, 0.8, 0.09, 0.05); }
  if (name === 'haji') [784, 988, 1319].forEach((f, i) => tone('triangle', f, 0.08, 0.22, i * 0.08));
  if (name === 'deny') tone('square', 180, 0.04, 0.12, 0, 150);
  if (name === 'turn') tone('sine', 880, 0.04, 0.1, 0, 990);
  if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => tone('square', f, 0.06, i === 3 ? 0.45 : 0.14, i * 0.11));
  if (name === 'lose') [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, 0.12, 0.2, i * 0.13));
  if (name === 'draw') [523, 523].forEach((f, i) => tone('triangle', f, 0.1, 0.16, i * 0.18));
}
