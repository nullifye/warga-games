// Runs the AI (ai.js) off the page's thread: { id, fen, level } in, { id, move } out.
import { chooseMove } from './ai.js';

self.onmessage = (e) => {
  const { id, fen, level } = e.data;
  let move = null;
  try {
    move = chooseMove(fen, level);
  } catch (err) {
    console.error(err);
  }
  self.postMessage({ id, move });
};
