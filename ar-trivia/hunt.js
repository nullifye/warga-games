// Koordinat dalam ruang setempat anchor. Kamera tidak menentukan destinasi.
const nearby = [
  { x: -.24, z: -.10 }, { x: .24, z: -.17 }, { x: .21, z: .16 },
  { x: -.13, z: .21 }, { x: .03, z: -.28 },
];
const roaming = [
  { x: -1.23, z: -.38 }, { x: 1.28, z: -.52 }, { x: -.94, z: .41 },
  { x: 1.12, z: .44 }, { x: .34, z: -.99 }, { x: -.34, z: .47 },
  { x: .63, z: -.82 }, { x: -.75, z: -.65 },
];
export const stampPads = [
  { id: 'start', label: 'MULA', x: 0, z: 0 },
  { id: 'pass', label: 'LULUS', x: .26, z: -.26 },
  { id: 'file', label: 'FAIL', x: -.88, z: -.55 },
  { id: 'check', label: 'SEMAK', x: 1.12, z: -.46 },
  { id: 'hold', label: 'TUNGGU', x: -.72, z: .38 },
];

const diagonals = [
  { x: -.9, z: -.73 }, { x: .9, z: .3 }, { x: -1.12, z: .34 }, { x: 1.14, z: -.73 },
];
const stops = [
  { x: -.9, z: -.38 }, { x: .08, z: -.65 }, { x: 1.05, z: -.18 }, { x: .3, z: .45 }, { x: -.66, z: .38 },
];

const profiles = {
  book: { reach: .78, speed: .48, rest: .85, start: .55 },
  bot: { reach: 1, speed: .76, rest: .55, start: .42 },
  stamp: { reach: 1, speed: .9, rest: .54, start: .32 },
  cap: { reach: 1, speed: 1.12, rest: .37, start: .25 },
  projector: { reach: 1, speed: .92, rest: .62, start: .55 },
  umbrella: { reach: .86, speed: 1.03, rest: .28, start: .48 },
  bus: { reach: 1, speed: .95, rest: 1.1, start: .65 },
  card: { reach: .78, speed: 1.05, rest: .24, start: .54 },
};

export function createHunt(id, random = Math.random) {
  const home = id === 'stamp' ? stampPads[0] : { x: 0, z: 0 };
  return { id, random, home, x: 0, z: 0, yaw: 0, wheel: 0, misses: 0 };
}

function nextLeg(hunt, profile, capture, config, round, now) {
  const { id, home, random } = hunt;
  let points;
  if (id === 'stamp') {
    points = capture ? stampPads.filter(pad => config.decoy || pad.id !== 'check') : stampPads.slice(0, 2);
    if (capture && hunt.misses >= 2 && home.id !== 'pass') points = [stampPads[1]];
  } else if (id === 'projector') {
    points = diagonals;
  } else if (id === 'bus') {
    points = [stops[(hunt.stopIndex ?? 0)]];
    hunt.stopIndex = ((hunt.stopIndex ?? 0) + 1) % stops.length;
  } else {
    points = capture ? roaming.map(point => ({ x: point.x * profile.reach, z: point.z * profile.reach })) : nearby;
  }
  const choices = points.filter(point => Math.hypot(point.x - home.x, point.z - home.z) > .19);
  const alternatives = hunt.previous ? choices.filter(point =>
    Math.hypot(point.x - hunt.previous.x, point.z - hunt.previous.z) > .19) : choices;
  const destinations = alternatives.length ? alternatives : choices.length ? choices : points;
  const to = destinations[Math.floor(random() * destinations.length)];
  const distance = Math.hypot(to.x - home.x, to.z - home.z);
  const speed = profile.speed * (capture ? 1 + round * .16 : .78) * (config.pace ?? 1);
  let duration = Math.max(.72, distance / speed);
  let rest = profile.rest / (1 + round * .18);
  if (id === 'stamp') {
    duration = Math.max(config.hop, distance / 1.15);
    rest = to.id === 'pass' ? config.rest : rest;
    hunt.misses = to.id === 'pass' ? 0 : hunt.misses + Number(capture);
  } else if (id === 'bus') {
    rest = config.dwell;
  } else if (id === 'cap' && config.rest) {
    rest = config.rest;
  }
  return { from: home, to, start: now, duration, rest, yaw: Math.atan2(to.x - home.x, to.z - home.z),
    swerve: ['cap', 'umbrella', 'card'].includes(id) && capture ?
      (random() < .5 ? -1 : 1) * (id === 'umbrella' ? .17 : .08) : 0 };
}

export function moveHunt(hunt, now, { capture, config, round }) {
  const profile = profiles[hunt.id];
  hunt.start ??= now;
  let leg = hunt.leg;
  if (leg && now >= leg.start + (leg.duration + leg.rest) * 1000) {
    hunt.previous = leg.from;
    hunt.home = leg.to;
    hunt.leg = leg = null;
  }
  if (!leg && now >= hunt.start + profile.start * 1000) {
    hunt.leg = leg = nextLeg(hunt, profile, capture, config, round, now);
  }
  const dt = Math.min(.08, (now - (hunt.last ?? now)) / 1000);
  hunt.last = now;
  if (!leg) return { x: hunt.x, z: hunt.z, yaw: hunt.yaw, wheel: hunt.wheel, progress: 1, resting: true, pad: hunt.home.id };

  const progress = Math.min(1, (now - leg.start) / (leg.duration * 1000));
  const ease = progress * progress * (3 - 2 * progress);
  const along = hunt.id === 'bus' ? progress ** 2.4 : ease;
  const zigzag = hunt.id === 'umbrella' ? 1 - 4 * Math.abs((along * 2 % 1) - .5) : Math.sin(along * 4 * Math.PI);
  const side = leg.swerve * (hunt.id === 'umbrella' ? zigzag * Math.sin(Math.PI * progress) : zigzag);
  const x = progress === 1 ? leg.to.x : leg.from.x + (leg.to.x - leg.from.x) * along + side * Math.cos(leg.yaw);
  const z = progress === 1 ? leg.to.z : leg.from.z + (leg.to.z - leg.from.z) * along - side * Math.sin(leg.yaw);
  const distance = Math.hypot(x - hunt.x, z - hunt.z);
  if (distance > .00001) {
    const heading = Math.atan2(x - hunt.x, z - hunt.z);
    const turn = heading - hunt.yaw;
    hunt.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 10));
  }
  hunt.wheel += distance / .055;
  hunt.x = x;
  hunt.z = z;
  return { x, z, yaw: hunt.yaw, wheel: hunt.wheel, progress, resting: progress === 1, pad: leg.to.id };
}
