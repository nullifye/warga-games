// Dam Haji's AI, off the main thread: the page posts { id, state, level } and gets back
// { id, move }, so the screen stays responsive while Susah or Pakar thinks (up to about a second).
// js/main.js falls back to calling chooseMove itself where module workers can't run.
import { chooseMove } from './rules.js';

self.addEventListener('message', (e) => {
  const { id, state, level } = e.data;
  self.postMessage({ id, move: chooseMove(state, level) });
});
