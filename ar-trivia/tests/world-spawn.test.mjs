import assert from 'node:assert/strict';
import test from 'node:test';
import { isTrackedPose, worldSpawn } from '../world-spawn.js';

const position = { x: 2, y: 1.4, z: -3 };
const facing = { x: 0, y: 0, z: 0, w: 1 };

test('three stable 6DoF poses spawn once without any surface input', () => {
  const sample = worldSpawn();
  assert.equal(sample(0, position, facing), undefined);
  assert.equal(sample(70, position, facing), undefined);
  const anchor = sample(140, position, facing);
  assert.deepEqual(anchor.point.toArray(), [2, 1.24, -4.5]);
  assert.equal(sample(220, { ...position, x: 3 }, { x: 0, y: 1, z: 0, w: 0 }), anchor);
  assert.equal(sample(300), anchor);
  assert.deepEqual(anchor.point.toArray(), [2, 1.24, -4.5]);
});

test('origin follows the initial direction and configured distance in world coordinates', () => {
  const sample = worldSpawn(2);
  const turned = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };
  sample(0, position, turned);
  sample(70, position, turned);
  const { point, yaw } = sample(140, position, turned);
  assert.ok(Math.abs(point.x) < 1e-9);
  assert.ok(Math.abs(point.z - position.z) < 1e-9);
  assert.ok(Math.abs(yaw - Math.PI / 2) < 1e-9);
});

test('invalid, repeated and discontinuous poses cannot activate the spawn early', () => {
  assert.equal(isTrackedPose(null, facing), false);
  assert.equal(isTrackedPose(position, { ...facing, w: 0 }), false);
  assert.equal(isTrackedPose({ ...position, x: NaN }, facing), false);
  const sample = worldSpawn();
  const shifted = { ...position, x: 3 };
  assert.equal(sample(0, position, facing), undefined);
  assert.equal(sample(70, position, facing), undefined);
  assert.equal(sample(70, position, facing), undefined);
  assert.equal(sample(140, shifted, facing), undefined);
  assert.equal(sample(210), undefined);
  assert.equal(sample(280, shifted, facing), undefined);
  assert.equal(sample(350, shifted, facing), undefined);
  assert.ok(sample(420, shifted, facing));
});
