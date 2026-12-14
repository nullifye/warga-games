// Ayam Seberang's sounds, synthesised like the other games (no files to download): a cluck for
// each hop, a coin ring, a horn when a car is close, a train bell, and a splat, splash or screech
// when the round ends.
let ctx = null;
let muted = false;
let lastHop = 0;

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
  g.gain.exponentialRampToValueAtTime(gain, now + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, now + length);
  osc.connect(g).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + length + 0.02);
}

function noise(gain, length, from, to, delay = 0) {
  const now = ctx.currentTime + delay;
  const n = Math.floor(ctx.sampleRate * length);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(from, now);
  f.frequency.exponentialRampToValueAtTime(to, now + length);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + length);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(now);
}

/**
 * hop · coin · row (a milestone every 25 rows) · splat (a vehicle) · splash (the river) ·
 * eagle (a screech) · bell (a train is coming) · horn · win.
 */
export function play(name, n = 0) {
  if (muted || !ctx || ctx.state !== 'running') return;
  if (name === 'hop') {
    const now = performance.now();
    if (now - lastHop < 50) return;
    lastHop = now;
    tone('square', 520 + Math.random() * 80, 0.035, 0.07, 0, 760);
  }
  if (name === 'coin') [988, 1319].forEach((f, i) => tone('triangle', f, 0.08, i ? 0.22 : 0.08, i * 0.07));
  if (name === 'row') [523, 659, 784].forEach((f, i) => tone('triangle', f, 0.07, 0.12, i * 0.06));
  if (name === 'splat') { noise(0.25, 0.25, 1800, 200); tone('sawtooth', 220, 0.08, 0.25, 0, 70); }
  if (name === 'splash') { noise(0.3, 0.45, 3500, 300); tone('sine', 380, 0.06, 0.2, 0.02, 140); }
  if (name === 'eagle') { tone('sawtooth', 1500, 0.07, 0.55, 0, 700); tone('square', 1100, 0.04, 0.5, 0.05, 500); }
  if (name === 'bell') for (let i = 0; i < 2; i++) tone('sine', 1480, 0.06, 0.12, i * 0.2);
  if (name === 'horn') { tone('square', 330, 0.05, 0.25); tone('square', 415, 0.05, 0.25); }
  if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => tone('square', f, 0.06, i === 3 ? 0.45 : 0.14, i * 0.11));
  void n;
}
