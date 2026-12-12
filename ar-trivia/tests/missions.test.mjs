import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHunt, moveHunt, stampPads } from '../hunt.js';
import { advance, answer, available, campaignProgress, createLevel, currentRound, land, launch, missions, pose, revealQuiz } from '../missions.js';

function hitBall(level) {
  assert.equal(launch(level), true);
  assert.equal(launch(level), false);
  assert.equal(answer(level, 0), undefined);
  land(level, true);
  assert.equal(level.phase, 'intake');
  assert.equal(answer(level, 0), undefined);
  revealQuiz(level);
  assert.equal(level.phase, 'quiz');
}

test('all campaign rounds unlock eight levels and grant eight unique mascots', () => {
  const record = {};
  const collection = new Set();
  let captures = 0;
  assert.deepEqual(missions.map(mission => mission.rounds.length), [1, 2, 3, 2, 3, 4, 2, 2]);
  for (const [index, mission] of missions.entries()) {
    assert.ok(available(mission, record));
    const level = createLevel(mission, record);
    for (const question of mission.rounds) {
      assert.equal(currentRound(level), question);
      assert.equal(level.phase, 'hunt');
      assert.equal(answer(level, 0), undefined);
      hitBall(level);
      assert.equal(record[mission.id] ?? 0, level.round);
      if (question.ordered) {
        for (let i = 0; i < question.choices.length - 1; i++) {
          assert.deepEqual(answer(level, i), {});
          assert.equal(level.phase, 'quiz');
        }
      }
      const outcome = answer(level, question.ordered ? question.choices.length - 1 : 0);
      assert.equal(level.phase, 'locked');
      assert.equal(answer(level, 0), undefined);
      assert.equal(launch(level), false);
      captures++;
      record[mission.id] = outcome.captured;
      if (outcome.last) collection.add(mission.id);
      else {
        const restored = createLevel(mission, JSON.parse(JSON.stringify(record)));
        assert.equal(restored.round, level.round + 1);
        assert.equal(restored.phase, 'hunt');
        if (index < 6 && missions[index + 1]) assert.equal(available(missions[index + 1], record), false);
      }
      assert.equal(collection.size, outcome.last ? index + 1 : index);
      advance(level);
    }
    assert.equal(level.phase, 'complete');
  }
  assert.equal(captures, 19);
  assert.deepEqual([...collection], ['book', 'bot', 'stamp', 'projector', 'umbrella', 'cap', 'bus', 'card']);
});

test('a missed throw and a wrong answer both require another hit to reveal the same round', () => {
  const level = createLevel(missions[1], { bot: 1 });
  const question = currentRound(level);
  launch(level);
  land(level, false);
  revealQuiz(level);
  assert.equal(level.phase, 'hunt');
  hitBall(level);
  assert.deepEqual(answer(level, 1), { hint: question.hint });
  assert.equal(level.phase, 'escape');
  assert.equal(launch(level), false);
  assert.equal(answer(level, 0), undefined);
  advance(level);
  assert.equal(level.phase, 'hunt');
  assert.equal(currentRound(level), question);
  hitBall(level);
  assert.deepEqual(answer(level, 0), { captured: 2, last: true });
});

function frames(level, duration) {
  let draw = 0;
  const hunt = createHunt(level.mission.id, () => ((draw++ * 37 + 18) % 97) / 97);
  const config = currentRound(level).capture;
  return Array.from({ length: duration * 60 }, (_, index) => {
    const elapsed = index / 60;
    const motion = moveHunt(hunt, elapsed * 1000, { capture: true, config, round: level.round });
    return pose(level, motion, elapsed);
  });
}

test('all mascots still roam across both world axes, smoothly and within bounds', () => {
  for (const mission of missions) {
    const chase = frames(createLevel(mission, {}), 22);
    assert.ok(chase.some(frame => Math.abs(frame.x) > .6));
    assert.ok(chase.some(frame => Math.abs(frame.z) > .35));
    assert.ok(chase.some(frame => Math.abs(frame.yaw) > .3));
    for (let i = 1; i < chase.length; i++) {
      const before = chase[i - 1], after = chase[i];
      assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < .09, mission.name);
      assert.ok(Math.abs(after.x) < 1.5 && Math.abs(after.z) < 1.15);
    }
  }
});

test('stamp still lands on fixed pads and the final cap still pauses', () => {
  const stamp = frames(createLevel(missions[2], { stamp: 2 }), 14);
  const pass = stampPads.find(pad => pad.id === 'pass');
  const landings = stamp.filter(frame => frame.pad === 'pass' && frame.resting);
  assert.ok(landings.length);
  assert.ok(landings.every(frame => frame.x === pass.x && frame.z === pass.z && frame.decoy));
  const cap = frames(createLevel(missions.find(m => m.id === 'cap'), { cap: 3 }), 12);
  assert.ok(cap.some(frame => frame.pause && frame.resting));
  assert.ok(cap.some(frame => !frame.pause && !frame.resting));
});

test('the four legacy mascots retain their IDs and both bonuses unlock only after six main levels', () => {
  const legacy = campaignProgress({ collection: ['book', 'bot', 'stamp', 'cap'] });
  assert.deepEqual([...legacy.caught], ['book', 'bot', 'stamp', 'cap']);
  assert.equal(legacy.rounds.cap, 4);
  assert.ok(available(missions[3], legacy.rounds));
  assert.ok(!available(missions[4], legacy.rounds));
  assert.ok(missions.slice(6).every(mission => !available(mission, legacy.rounds)));
  legacy.rounds.projector = 2;
  legacy.rounds.umbrella = 3;
  assert.ok(missions.slice(6).every(mission => available(mission, legacy.rounds)));
});
