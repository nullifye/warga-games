// Detektif Litar's sounds, synthesised (no files): a tap, a hum as a room's power comes on, a
// buzz for a wrong code, a click as the safe opens, and a chord (or a low fall) for the verdict.
let ctx = null;
let muted = false;

export const setMuted = (m) => { muted = m; };

/** Creates or wakes the audio context; call from a tap or key press (browsers require one). */
export function unlockSound() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx?.state === 'suspended') ctx.resume();
}

function tone(wave, freq, gain, length, delay = 0, to = null) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, now + length);
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + length);
  osc.connect(g).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + length + 0.02);
}

/** tap · lit · wrong · open · right · lose */
export function play(name) {
  if (muted || !ctx || ctx.state !== 'running') return;
  if (name === 'tap') tone('triangle', 620, 0.05, 0.04);
  if (name === 'lit') { tone('sawtooth', 60, 0.05, 0.5, 0, 120); [523, 784].forEach((f, i) => tone('sine', f, 0.08, 0.25, 0.15 + i * 0.08)); }
  if (name === 'wrong') { tone('sawtooth', 160, 0.06, 0.25, 0, 110); tone('square', 120, 0.04, 0.2, 0.02); }
  if (name === 'open') { tone('square', 1800, 0.03, 0.03); tone('square', 1400, 0.03, 0.03, 0.08); tone('sine', 660, 0.08, 0.3, 0.16); }
  if (name === 'right') [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, 0.08, i === 3 ? 0.45 : 0.12, i * 0.09));
  if (name === 'lose') [392, 330, 262].forEach((f, i) => tone('triangle', f, 0.08, i === 2 ? 0.45 : 0.16, i * 0.14));
}
