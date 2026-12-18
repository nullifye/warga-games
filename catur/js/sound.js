// Catur's sounds, synthesised (no files to download): a piece set down on wood, a capture, check,
// castling, the clock running low, an opponent joining, and the result.
let ctx = null;
let muted = false;
let noise = null;

export const setMuted = (m) => { muted = m; };

/** Creates or wakes the audio context; call from a tap (browsers require one). */
export function unlockSound() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx?.state === 'suspended') ctx.resume();
}

function tone(type, from, to, gain, length, delay = 0) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, now);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, now + length * 0.9);
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + length);
  osc.connect(g).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + length + 0.02);
}

function burst(freq, q, gain, length, delay = 0) {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const now = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + length);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(now);
  src.stop(now + length + 0.02);
}

/** move · capture · castle · check · tick (low time) · join (an opponent arrives) · win · lose · draw */
export function play(name) {
  if (muted || !ctx || ctx.state !== 'running') return;
  if (name === 'move') { // a felted piece set down on wood
    burst(1400, 1.6, 0.32, 0.05);
    tone('sine', 220, 140, 0.22, 0.07);
  }
  if (name === 'capture') {
    burst(2400, 2, 0.4, 0.04);
    tone('triangle', 900, 500, 0.12, 0.05);
    burst(1200, 1.4, 0.3, 0.06, 0.05);
    tone('sine', 200, 120, 0.2, 0.08, 0.05);
  }
  if (name === 'castle') {
    burst(1400, 1.6, 0.28, 0.05);
    burst(1300, 1.6, 0.28, 0.05, 0.11);
  }
  if (name === 'check') [880, 1175].forEach((f, i) => tone('triangle', f, f, 0.16, 0.14, i * 0.08));
  if (name === 'tick') tone('square', 1800, 1800, 0.05, 0.03);
  if (name === 'join') [523.25, 783.99].forEach((f, i) => tone('triangle', f, f, 0.18, 0.18, i * 0.1));
  if (name === 'win') [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone('triangle', f, f, 0.26, 0.35, i * 0.11));
  if (name === 'draw') [523.25, 523.25].forEach((f, i) => tone('triangle', f, f, 0.18, 0.25, i * 0.18));
  if (name === 'lose') [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f, 0.14, 0.2, i * 0.13));
}
