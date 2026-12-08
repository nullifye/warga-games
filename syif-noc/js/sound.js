// Syif NOC's sounds, synthesised (no files): a console blip for a new ticket, a rising chime for a
// right answer (higher with the streak), a low buzz for a wrong one, a tap, and a short run at
// the end of the shift.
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

/** ticket · right (`n` = streak) · wrong · tap · end */
export function play(name, n = 0) {
  if (muted || !ctx || ctx.state !== 'running') return;
  if (name === 'ticket') { tone('square', 1320, 0.03, 0.04); tone('square', 1760, 0.03, 0.05, 0.05); }
  if (name === 'tap') tone('triangle', 660, 0.05, 0.04);
  if (name === 'right') {
    const f = 523 * 2 ** (Math.min(n, 8) / 12);
    tone('sine', f, 0.1, 0.12);
    tone('sine', f * 1.5, 0.08, 0.18, 0.07);
  }
  if (name === 'wrong') { tone('sawtooth', 160, 0.06, 0.25, 0, 110); tone('square', 120, 0.04, 0.2, 0.02); }
  if (name === 'end') [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, 0.08, i === 3 ? 0.4 : 0.12, i * 0.09));
}
