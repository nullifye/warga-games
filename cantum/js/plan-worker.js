// Cantum: the hint planner (plan.js planMoves) off the page's thread, so the game keeps moving
// while a big level is worked out. Gets { id, snap, maxMs }, answers { id, plan }.
import { planMoves } from './plan.js';

self.addEventListener('message', (e) => {
  const { id, snap, maxMs } = e.data;
  let plan = null;
  try {
    plan = planMoves(snap, { maxMs });
  } catch {
    plan = null;
  }
  self.postMessage({ id, plan });
});
