import { Quaternion, Vector3 } from '../shared/vendor/three.module.min.js';

export const spawnDistance = 1.5;

export function isTrackedPose(position, rotation) {
  return Boolean(position && rotation &&
    [position.x, position.y, position.z, rotation.x, rotation.y, rotation.z, rotation.w].every(Number.isFinite) &&
    Math.abs(Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w) - 1) < .02);
}

// Tunggu beberapa pose 6DoF berturut-turut. Kedudukan akhir diambil sekali daripada pose terakhir.
export function worldSpawn(distance = spawnDistance) {
  const previousPosition = new Vector3();
  const previousRotation = new Quaternion();
  let last = -Infinity;
  let since;
  let count = 0;
  let anchor;

  return (now, position, rotation) => {
    if (anchor) return anchor;
    if (!isTrackedPose(position, rotation)) {
      last = -Infinity;
      count = 0;
      return;
    }
    if (now <= last) return;
    const alignment = previousRotation.x * rotation.x + previousRotation.y * rotation.y +
      previousRotation.z * rotation.z + previousRotation.w * rotation.w;
    if (now - last > 150 || previousPosition.distanceTo(position) > .24 ||
        Math.abs(alignment) < .97) {
      count = 0;
      since = now;
    }
    last = now;
    previousPosition.copy(position);
    previousRotation.copy(rotation);
    if (++count < 3 || now - since < 140) return;
    const forward = new Vector3(0, 0, -1).applyQuaternion(rotation);
    const point = new Vector3().copy(position).addScaledVector(forward, distance);
    point.y -= .16;
    anchor = { point, yaw: Math.atan2(-forward.x, -forward.z) };
    return anchor;
  };
}
