import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busAt, createMini, flashAt, miniInput, tickMini } from '../minigames.js';

test('six Bot lamps show four flashes with a repeated number before accepting input', () => {
  const memory = createMini('memory', 1);
  assert.equal(memory.options.length, 6);
  assert.equal(miniInput(memory, 1), undefined);
  assert.equal(memory.step, 0);
  const flashes = [400, 1150, 1900, 2650].map(time => {
    tickMini(memory, time);
    return flashAt(memory);
  });
  assert.deepEqual(flashes, [2, 5, 2, 6]);
  tickMini(memory, 3400);
  assert.deepEqual(flashes.map(number => miniInput(memory, number - 1)), [undefined, undefined, undefined, true]);
});

test('both bus routes only accept the bell while stopped at the ticket destination', () => {
  for (const round of [0, 1]) {
    const bus = createMini('bell', round);
    assert.equal(bus.stops.length, 3 + round);
    assert.equal(miniInput(bus, 0), false);
    tickMini(bus, bus.travel + 10);
    assert.equal(busAt(bus).stopped, true);
    assert.equal(miniInput(bus, 0), false);
    tickMini(bus, (bus.travel + bus.wait) * bus.target + bus.travel + 10);
    assert.equal(miniInput(bus, 0), true);
  }
});

test('both Ninja rounds need a flipped card with matching code and symbol', () => {
  for (const round of [0, 1]) {
    const badge = createMini('badge', round);
    assert.equal(new Set(badge.cards).size, 4);
    assert.equal(miniInput(badge, 4), false);
    miniInput(badge, badge.target);
    assert.ok(badge.flipped.has(badge.target));
    assert.equal(miniInput(badge, 4), true);
  }
});

test('files, focus, wind and all three Konvo challenges accept their distinct actions', () => {
  for (const round of [1, 2]) {
    const file = createMini('files', round);
    miniInput(file, 0);
    for (const item of file.needed) miniInput(file, item + 1);
    assert.equal(miniInput(file, 5), true);
  }
  const focus = createMini('focus', 1);
  assert.equal(miniInput(focus, 2), false);
  while (focus.focus < focus.target) miniInput(focus, 1);
  assert.equal(miniInput(focus, 2), true);
  const wind = createMini('wind', 2);
  for (const direction of [1, 1, 0, 0]) assert.equal(miniInput(wind, direction), undefined);
  assert.equal(miniInput(wind, 0), true);
  assert.equal(miniInput(createMini('silhouette', 0), 1), true);
  const stage = createMini('stage', 1);
  assert.deepEqual([0, 1, 2].map(piece => miniInput(stage, piece)), [undefined, undefined, true]);
  const balance = createMini('balance', 2);
  let result;
  for (let time = 16; time < 4000 && result === undefined; time += 16) {
    if (balance.tilt > .14) miniInput(balance, 0);
    if (balance.tilt < -.14) miniInput(balance, 1);
    result = tickMini(balance, time);
  }
  assert.equal(result, true);
});
