// Congkak online: the room (shared/room.js) and the board in each player's own view.
// Pure functions, unit-tested (tests/online.test.mjs).
//
// In a room, seat 0 plays the rules' PLAYER side (holes 0–6, store 14) and seat 1 the AI side
// (holes 7–13, store 15): the room's moves and state are in these terms. Each phone shows its own
// row nearest, as against the AI: for seat 1 the board is mirrored (hole i ↔ (i + 7) % 14, the
// two stores swapped). Sowing goes the same way round for both sides, so the mirrored board
// plays exactly as the real one, and the scene needs no change.
import { PLAYER, AI, newGame, play, legalMoves } from './rules.js';

/** How fast both phones sow online (the AI game's fast sowing): the same for both, not a setting. */
export const ONLINE_SPEED = 2;

/** A hole (or store) on the other side's board. */
export const mirror = (i) => (i < 14 ? (i + 7) % 14 : i === 14 ? 15 : 14);

/** The room's move or hole as `seat` sees it, and back (the same for seat 0; mirrored for seat 1). */
export const toView = (i, seat) => (seat === 1 ? mirror(i) : i);
export const fromView = toView;

/** The room's board as `seat` sees it: its own row is PLAYER's. Spectators see seat 0's view. */
export function boardToView(st, seat) {
  if (seat !== 1) return { holes: st.holes.slice(), stores: st.stores.slice(), turn: st.turn, over: st.over };
  return {
    holes: st.holes.map((_, j) => st.holes[mirror(j)]),
    stores: [st.stores[1], st.stores[0]],
    turn: st.turn === 1 ? PLAYER : AI,
    over: st.over,
  };
}
export const boardFromView = boardToView; // mirroring twice gives the board back

/** The seat that a view side (PLAYER, AI) is, for the phone of `seat`. */
export const sideSeat = (side, seat) => (seat === 1 ? 1 - side : side);
export const seatSide = sideSeat;

/** The board as the room keeps it (state text): short, and easy to compare. */
export const encode = (st) => JSON.stringify({ h: st.holes, s: st.stores, t: st.turn, o: st.over ? 1 : 0 });

/**
 * Plays the room's moves from the start, seat `starter` first. ok is false when a move isn't
 * a legal one for the side to move (the room was tampered with, or a game with other rules).
 */
export function replay(moves, starter) {
  const st = newGame(starter === 1 ? AI : PLAYER);
  for (const m of moves) {
    const i = Number(m);
    if (!Number.isInteger(i) || String(i) !== String(m) || st.over || !legalMoves(st).includes(i)) return { state: st, ok: false };
    play(st, i);
  }
  return { state: st, ok: true };
}

/** The room checks out: its moves replay, and the board and the turn it gives agree with them. */
export function checkRoom(rs) {
  if (!rs?.start?.done && rs?.start) return { state: newGame(), ok: true, starter: null };
  const starter = rs?.start?.result?.seat ?? 0;
  const r = replay(rs?.moves ?? [], starter);
  let ok = r.ok;
  if (ok && rs.state) ok = rs.state === encode(r.state);
  if (ok && rs.status === 'playing' && !r.state.over) ok = rs.turn === r.state.turn;
  return { state: r.state, ok, starter };
}

/** The room's result for a board at its end: the seat with more marbles in its store, or a draw. */
export function boardResult(st) {
  if (!st.over) return null;
  const [a, b] = st.stores;
  return { winner: a === b ? null : a > b ? 0 : 1, reason: 'rumah' };
}

/**
 * About how long a move's events take to play out on screen (ms) at `speed` (1 normal, 2 fast),
 * a little over rather than under: the next player's time starts after it (the room allows at
 * most 60 s).
 */
export function playTime(events, speed = 1) {
  let ms = 900; // the hand coming in and going away
  let group = null;
  for (const e of events) {
    if (e.type === 'pickup') ms += 900;
    else if (e.type === 'drop') ms += 450;
    else if (e.type === 'capture') {
      if (group !== e.from) ms += 1500;
      group = e.from;
      ms += 40;
      continue;
    } else if (e.type === 'sweep') ms += 60;
    group = null;
  }
  if (events.some((e) => e.type === 'sweep')) ms += 600;
  return Math.min(60000, Math.round(ms / speed) + 500); // +0.5 s: the state's trip to the other phone
}

/** A move in the view (hole i, by the side to move): its events, and what the room is sent. */
export function viewMove(view, i, seat) {
  const before = boardFromView(view, seat);
  const events = play(view, i, true);
  const after = boardFromView(view, seat);
  return {
    events,
    send: {
      move: String(fromView(i, seat)),
      position: encode(after),
      nextTurn: after.turn,
      result: boardResult(after),
      graceMs: playTime(events, ONLINE_SPEED),
    },
    mover: before.turn,
  };
}
