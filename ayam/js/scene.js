// Ayam Seberang in 3D (Three.js from shared/vendor): a blocky campus road seen from above and
// behind-right, like a toy diorama. Rows are built as the chicken nears them and dropped behind;
// everything moving is placed from the rules' clock each frame, so the picture never disagrees
// with the collision. `buildRow` and `makeChicken` need no DOM, so tests can build them.
import * as THREE from '../../shared/vendor/three.module.min.js';
import { COLS, thingX, trainAt, eagleWarning, EAGLE_AT, EAGLE_WARN } from './rules.js';
import { themeAt, themeMix } from './themes.js';

const CHICKEN_SCALE = 1.3; // a little bigger than a cell so it is easy to spot
const LANE_W = 90; // the ground's width: wider than any screen
const COLORS = {
  grassA: 0x86d06a, grassB: 0x78c25d, road: 0x4b4e5a, line: 0xf3f0e0, rail: 0x8d7b68, sleeper: 0x5b4636,
  water: 0x3aa6e8, edge: 0x5ca64a, log: 0x9a6232, logEnd: 0xd8a56a, trunk: 0x7a4b25, leaf: 0x2f9a4a, leaf2: 0x3fb55a,
  coin: 0xffc928, sky: 0xbfe7ff,
};
const CAR = [0xe5484d, 0x3b82f6, 0xf5b83d, 0xffffff, 0x35b36b, 0x9b5de5, 0xff8a3d];

const mats = new Map();
const mat = (color, extra = {}) => {
  const key = color + JSON.stringify(extra);
  if (!mats.has(key)) mats.set(key, new THREE.MeshLambertMaterial({ color, ...extra }));
  return mats.get(key);
};
const geoms = new Map();
const box = (w, h, d) => {
  const key = `${w},${h},${d}`;
  if (!geoms.has(key)) geoms.set(key, new THREE.BoxGeometry(w, h, d));
  return geoms.get(key);
};
function part(w, h, d, color, x = 0, y = 0, z = 0, extra) {
  const m = new THREE.Mesh(box(w, h, d), mat(color, extra));
  m.position.set(x, y, z);
  return m;
}
const hash = (a, b = 0) => {
  let h = Math.imul(a + 0x9e3779b1, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2f);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};

const vcMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const merged = new Map();
/** Boxes [w, h, d, colour, x, y, z] merged into one geometry with colours per vertex: one draw call. */
function mergedMesh(key, parts) {
  if (!merged.has(key)) {
    const pos = [], nor = [], col = [];
    const c = new THREE.Color();
    for (const [w, h, d, color, x, y, z] of parts) {
      const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      g.translate(x, y, z);
      pos.push(...g.attributes.position.array);
      nor.push(...g.attributes.normal.array);
      c.setHex(color);
      for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    merged.set(key, geo);
  }
  return new THREE.Mesh(merged.get(key), vcMat);
}

/** A tree of one of three heights (h rounded), one mesh. */
export function makeTree(h = 1, th = null) {
  const v = h < 0.7 ? 0 : h < 1.05 ? 1 : 2;
  const k = [0.55, 0.9, 1.3][v]; // the lowest, for the trees on the lanes: they must not hide the chicken
  return mergedMesh(`tree${v}${th?.leaf ? th.id : ''}`, [ // a stage's world may have its own foliage (snow, ash…)
    [0.3, 0.7 * k, 0.3, th?.trunk ?? COLORS.trunk, 0, 0.35 * k, 0],
    [0.95, 0.55, 0.95, th?.leaf ?? COLORS.leaf, 0, 0.95 * k, 0],
    [0.6, 0.5, 0.6, th?.leaf2 ?? COLORS.leaf2, 0, 1.4 * k, 0],
  ]);
}

/** A low bush, or a patch of flowers (variant 0-3), one mesh. */
function makeScrub(v, th = null) {
  const id = th?.leaf ? th.id : '';
  const leaf = th?.leaf ?? COLORS.leaf, leaf2 = th?.leaf2 ?? COLORS.leaf2;
  if (v === 0) return mergedMesh(`bush${id}`, [[0.7, 0.35, 0.6, leaf, 0, 0.17, 0], [0.4, 0.3, 0.4, leaf2, 0.1, 0.4, 0.05]]);
  const flower = [0xff6f91, 0xffd23f, 0xffffff][v - 1];
  return mergedMesh(`flower${v}${id}`, [[0.07, 0.14, 0.07, flower, -0.2, 0.07, 0.1], [0.07, 0.18, 0.07, flower, 0.05, 0.09, -0.15], [0.07, 0.12, 0.07, flower, 0.25, 0.06, 0.2], [0.3, 0.04, 0.3, leaf2, 0.05, 0.02, 0.03]]);
}

export function makeVehicle(len, color) {
  const g = new THREE.Group();
  if (len >= 2.5) { // a bus
    g.add(part(len, 0.75, 0.82, color, 0, 0.55, 0));
    g.add(part(len - 0.3, 0.28, 0.86, 0x9fd8f5, 0, 0.78, 0));
    g.add(part(0.06, 0.4, 0.6, 0xfff2b0, len / 2, 0.45, 0, { emissive: 0xffe9a0 }));
  } else if (len < 1) { // a motorbike with a rider
    g.add(part(len, 0.28, 0.2, 0x333333, 0, 0.3, 0));
    g.add(part(0.3, 0.4, 0.3, color, -0.05, 0.62, 0));
    g.add(part(0.24, 0.24, 0.24, 0xffd2a1, -0.05, 0.98, 0));
    g.add(part(0.28, 0.12, 0.28, 0x222222, -0.05, 1.12, 0));
  } else { // a car or van
    g.add(part(len, 0.42, 0.72, color, 0, 0.42, 0));
    g.add(part(len * (len > 1.6 ? 0.8 : 0.5), 0.34, 0.66, 0xd9f0ff, len > 1.6 ? -0.1 : -0.12, 0.78, 0));
    g.add(part(0.06, 0.14, 0.5, 0xfff2b0, len / 2, 0.45, 0, { emissive: 0xffe9a0 }));
  }
  if (len >= 1) for (const sx of [-0.32, 0.32]) for (const sz of [-0.4, 0.4]) g.add(part(0.26, 0.26, 0.12, 0x1d1d22, sx * len / 1.1, 0.16, sz));
  return g;
}

function makeLog(len) {
  const g = new THREE.Group();
  g.add(part(len, 0.3, 0.8, COLORS.log, 0, 0.05, 0));
  g.add(part(0.04, 0.24, 0.66, COLORS.logEnd, len / 2, 0.05, 0));
  g.add(part(0.04, 0.24, 0.66, COLORS.logEnd, -len / 2, 0.05, 0));
  return g;
}

function makeTrain(dir) {
  const g = new THREE.Group();
  const cars = 6;
  for (let i = 0; i < cars; i++) {
    const x = dir * (i * 3.7 + 1.8) * -1;
    const lead = i === 0;
    g.add(part(3.5, 1.0, 0.9, lead ? 0xd63b3b : 0x2f6fd6, x, 0.7, 0));
    g.add(part(3.2, 0.3, 0.94, 0xeaf6ff, x, 0.95, 0));
    g.add(part(3.5, 0.12, 0.92, 0xf5f5f5, x, 1.26, 0));
  }
  return g;
}

function makeCoin() {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 14), mat(COLORS.coin, { emissive: 0x9a6a00 }));
  m.rotation.x = Math.PI / 2;
  const g = new THREE.Group();
  g.add(m);
  g.position.y = 0.55;
  return g;
}

/**
 * The 3D for one row of the world. Returns { group, update(t, taken) } where `update` moves what
 * moves (traffic, logs, the train and its lights) and spins the coins.
 */
export function buildRow(row) {
  const group = new THREE.Group();
  const movers = [];
  const coins = [];
  const alt = row.r % 2;
  const th = themeAt(row.r); // the world this row is in
  const top = row.kind === 'river' ? -0.18 : 0;
  const ground = part(LANE_W, 0.5, 1, 0xffffff, 0, top - 0.25, 0);
  ground.material = mat(row.kind === 'grass' ? (alt ? th.grassA : th.grassB) : row.kind === 'road' ? th.road : row.kind === 'river' ? th.water : COLORS.rail, row.kind === 'river' ? { transparent: true, opacity: 0.92 } : {});
  group.add(ground);
  const verge = alt ? th.grassA : th.grassB;
  if (row.kind === 'grass' || row.kind === 'road' || row.kind === 'rail') { // grass verges beyond the playing columns
    for (const s of [-1, 1]) group.add(part(LANE_W / 2 - COLS - 1.2, 0.54, 1, verge, s * (COLS + 1.2 + (LANE_W / 2 - COLS - 1.2) / 2), -0.25, 0));
  }
  if (row.kind === 'road') {
    for (let x = -COLS - 0.5; x <= COLS + 0.5; x += 2) group.add(part(0.9, 0.02, 0.07, COLORS.line, x, 0.015, 0.45));
  }
  if (row.kind === 'rail') {
    for (const z of [-0.2, 0.2]) group.add(part(LANE_W, 0.06, 0.06, 0xc6c9d0, 0, 0.1, z));
    for (let x = -LANE_W / 2; x < LANE_W / 2; x += 0.6) group.add(part(0.2, 0.05, 0.8, COLORS.sleeper, x, 0.03, 0));
  }
  if (row.finish) { // a stage's chequered line, with a flag either side
    for (let x = -COLS - 1; x <= COLS + 1; x++) for (const z of [-0.25, 0.25]) group.add(part(1, 0.03, 0.5, (x + (z > 0 ? 1 : 0)) % 2 ? 0xffffff : 0x1c1c24, x, 0.02, z));
    for (const sd of [-1, 1]) {
      group.add(part(0.12, 2.6, 0.12, 0xdddddd, sd * (COLS + 1.6), 1.3, 0));
      group.add(part(1.1, 0.6, 0.06, 0xe5484d, sd * (COLS + 1.6) - sd * 0.55, 2.3, 0));
    }
  }
  if (row.kind === 'grass') {
    for (const c of row.trees) { const t = makeTree(0.5, th); t.position.x = c; group.add(t); }
  }
  if (row.kind !== 'river') {
    // trees, bushes and flowers across the verges, outside the playing columns (never in the way)
    for (const s of [-1, 1]) {
      for (let k = 0; k < 12; k++) {
        const roll = hash(row.r, s * 10 + k);
        // The camera looks from the right: keep the right-hand side clear near the lanes, so no tree stands between you and the chicken.
        const x = s * ((s > 0 ? COLS + 5 : COLS + 2.4) + k * 1.4 + hash(row.r, k + 50) * 0.8);
        const z = (hash(row.r, k + 90) - 0.5) * 0.5;
        const item = roll < (s > 0 ? 0.08 : 0.2) ? makeTree(0.8 + hash(row.r, k + 20) * 0.7, th) : roll < 0.3 ? makeScrub(0, th) : roll < 0.42 ? makeScrub(1 + Math.floor(hash(row.r, k + 70) * 3), th) : null;
        if (item) { item.position.set(x, 0, z); group.add(item); }
      }
    }
  }
  if (row.coins) {
    for (const c of row.coins) { const m = makeCoin(); m.position.x = c; m.userData.key = `${row.r},${c}`; coins.push(m); group.add(m); }
  }
  const pads = [];
  if (row.pads) { // lotus leaves: round green pads, some with a pink flower
    for (const c of row.pads) {
      const leaf = new THREE.Group();
      leaf.add(part(0.84, 0.08, 0.84, 0x3fa65a, 0, -0.06, 0));
      leaf.add(part(0.6, 0.05, 0.6, 0x57c176, 0, -0.01, 0));
      if (hash(row.r, c + 40) < 0.3) leaf.add(part(0.18, 0.16, 0.18, 0xff8fb1, 0.18, 0.08, 0.15));
      leaf.position.x = c;
      group.add(leaf);
      pads.push(leaf);
    }
  }
  if (row.things) {
    row.things.forEach((th, i) => {
      const m = row.kind === 'road' ? makeVehicle(th.len, CAR[Math.floor(hash(row.r, i) * CAR.length)]) : makeLog(th.len);
      if (row.kind === 'road') m.scale.x = row.dir; // vehicles face the way they go
      group.add(m);
      movers.push({ m, i });
    });
  }
  let train = null;
  let lights = null;
  if (row.kind === 'rail') {
    train = makeTrain(row.dir);
    train.visible = false;
    group.add(train);
    lights = [];
    for (const s of [-1, 1]) {
      const post = new THREE.Group();
      post.add(part(0.1, 1.4, 0.1, 0x444444, 0, 0.7, 0));
      const lamp = part(0.3, 0.3, 0.2, 0x551111, 0, 1.45, 0);
      lamp.material = new THREE.MeshLambertMaterial({ color: 0x551111, emissive: 0x000000 });
      post.add(lamp);
      post.position.set(s * (COLS + 1), 0, -0.3);
      group.add(post);
      lights.push(lamp);
    }
  }
  const update = (t, taken, now = 0) => {
    for (const { m, i } of movers) {
      m.position.x = thingX(row, i, t);
      if (row.kind === 'river') m.position.y = -0.1 + Math.sin(now * 2.2 + i * 1.7 + row.r) * 0.03;
    }
    if (train) {
      const tr = trainAt(row, t);
      train.visible = tr.phase === 'pass';
      if (tr.phase === 'pass') train.position.x = tr.head;
      const on = tr.phase !== 'idle' && Math.floor(now * 5) % 2 === 0;
      for (const l of lights) l.material.emissive.setHex(on ? 0xff2222 : 0x000000);
    }
    pads.forEach((l, i) => { l.position.y = Math.sin(now * 1.6 + i * 1.3 + row.r) * 0.025 - 0.02; });
    for (const c of coins) {
      c.visible = !taken.has(c.userData.key);
      c.rotation.y = now * 3 + row.r;
    }
  };
  group.position.z = -row.r;
  return { group, update, train: Boolean(train) };
}

export function makeChicken() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.add(part(0.52, 0.5, 0.6, 0xffffff, 0, 0.42, 0.02)); // body
  body.add(part(0.4, 0.4, 0.4, 0xffffff, 0, 0.82, -0.2)); // head
  body.add(part(0.1, 0.16, 0.26, 0xe5322d, 0, 1.1, -0.2)); // comb
  body.add(part(0.16, 0.1, 0.14, 0xff9f1c, 0, 0.8, -0.46)); // beak
  body.add(part(0.08, 0.1, 0.06, 0xe5322d, 0, 0.66, -0.42)); // wattle
  for (const s of [-1, 1]) {
    body.add(part(0.05, 0.08, 0.05, 0x111111, s * 0.14, 0.88, -0.41)); // eyes
    body.add(part(0.1, 0.3, 0.38, 0xf1ece0, s * 0.31, 0.44, 0.06)); // wings
  }
  body.add(part(0.3, 0.26, 0.1, 0xf1ece0, 0, 0.55, 0.36)); // tail
  for (const s of [-1, 1]) body.add(part(0.07, 0.2, 0.07, 0xff9f1c, s * 0.12, 0.1, 0.02)); // legs
  g.add(body);
  g.userData.body = body;
  return g;
}

function makeEagle() {
  const g = new THREE.Group();
  const dark = 0x3a2a22;
  g.add(part(0.7, 0.5, 1.4, dark, 0, 0, 0));
  g.add(part(0.5, 0.5, 0.5, 0xf5f0e6, 0, 0.1, -0.85));
  g.add(part(0.16, 0.14, 0.3, 0xffb020, 0, 0.0, -1.2));
  const wings = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Group();
    w.add(part(2.2, 0.12, 0.9, dark, s * 1.1, 0, 0));
    w.position.x = s * 0.3;
    g.add(w);
    wings.push(w);
  }
  g.userData.wings = wings;
  g.scale.setScalar(0.9);
  return g;
}

const easeOut = (t) => 1 - (1 - t) ** 3;

/** Mounts the 3D view in `stage`. Call `frame(state, dt)` each animation frame. */
export function createScene(stage, { onResize } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'ay-canvas';
  canvas.setAttribute('aria-label', 'Ayam menyeberang jalan dalam 3D');
  stage.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(COLORS.sky);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9fb28c, 1.35));
  const sun = new THREE.DirectionalLight(0xfff4dd, 1.5);
  sun.position.set(-6, 12, 5);
  scene.add(sun);
  const camera = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 80);

  // A grass floor under everything that follows the camera, so no sky shows past the rows' ends.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ color: COLORS.grassB }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.6;
  scene.add(floor);

  const chicken = makeChicken();
  chicken.scale.setScalar(CHICKEN_SCALE);
  scene.add(chicken);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.34, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  scene.add(shadow);
  // The eagle's shadow grows over the chicken as the warning runs down.
  const omen = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
  omen.rotation.x = -Math.PI / 2;
  omen.visible = false;
  scene.add(omen);
  const eagle = makeEagle();
  eagle.visible = false;
  scene.add(eagle);
  const bits = []; // feathers and splashes: { m, vx, vy, vz, life }
  const bitGeo = box(0.12, 0.12, 0.12);

  const rows = new Map();
  let state = null;
  let now = 0;
  let vis = { x: 0, z: 0, y: 0 };
  let hopT = 1;
  let hopFrom = { x: 0, z: 0 };
  let facing = 0;
  let dying = null; // { cause, t }
  let charge = 0; // 0–1: a held press squashes the chicken ready for a charged hop
  let cam = { x: 0, z: 0 };
  let H = 13;
  let portrait = false;

  function resize() {
    const w = stage.clientWidth || 1;
    const h = stage.clientHeight || 1;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    // A phone held upright: the lanes run across the screen (a gentle turn) and the whole lane, all
    // nine columns and a margin, fits the width. Wider screens: close in like a toy on a table, turned
    // further so the road runs away diagonally.
    portrait = aspect < 0.9;
    H = Math.max(9.5, (portrait ? 7.5 : 10) / aspect);
    camera.left = (-H * aspect) / 2;
    camera.right = (H * aspect) / 2;
    camera.top = H / 2;
    camera.bottom = -H / 2;
    camera.updateProjectionMatrix();
    onResize?.();
  }
  resize();
  const ro = new ResizeObserver(() => { resize(); if (state) draw(); });
  ro.observe(stage);

  function clearRows() {
    for (const { group } of rows.values()) scene.remove(group);
    rows.clear();
  }

  function burst(x, y, z, color, n, power = 3) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(bitGeo, mat(color));
      m.position.set(x, y, z);
      scene.add(m);
      bits.push({ m, vx: (Math.random() - 0.5) * power, vy: 2 + Math.random() * power, vz: (Math.random() - 0.5) * power, life: 0.9 });
    }
  }

  function reset(s) {
    state = s;
    clearRows();
    for (const b of bits) scene.remove(b.m);
    bits.length = 0;
    dying = null;
    charge = 0;
    chicken.visible = true;
    chicken.rotation.set(0, 0, 0);
    chicken.scale.setScalar(CHICKEN_SCALE);
    eagle.visible = false;
    omen.visible = false;
    vis = { x: s.x, z: -s.row, y: 0 };
    hopT = 1;
    facing = 0;
    cam = { x: 0, z: -s.row };
  }

  let hopLen = 0.11;
  let hopLift = 0.45;
  function onHop(dir, far = false) {
    hopFrom = { x: vis.x, z: vis.z };
    hopT = 0;
    hopLen = far ? 0.2 : 0.11;
    hopLift = far ? 1.1 : 0.45;
    charge = 0;
    facing = dir === 'left' ? Math.PI / 2 : dir === 'right' ? -Math.PI / 2 : dir === 'down' ? Math.PI : 0;
  }

  function die(cause) {
    dying = { cause, t: 0 };
    if (cause === 'kereta' || cause === 'bas' || cause === 'keretapi') burst(vis.x, 0.6, vis.z, 0xffffff, 14, 5);
    if (cause === 'sungai' || cause === 'tepi') burst(vis.x, 0.2, vis.z, COLORS.water, 18, 4);
    if (cause === 'helang') { eagle.visible = true; eagle.position.set(vis.x, 9, vis.z - 6); }
  }

  // The sky and the light follow the world the chicken is in; rain falls round the camera.
  const skyColor = new THREE.Color();
  const rainGeo = new THREE.BufferGeometry();
  const RAIN = 220;
  const rainPos = new Float32Array(RAIN * 6);
  const rainSeed = Array.from({ length: RAIN }, (_, i) => [hash(i, 1) * 26 - 13, hash(i, 2) * 14, hash(i, 3) * 20 - 10]);
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xcfe3f5, transparent: true, opacity: 0.55 }));
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);
  const hemi = scene.children.find((c) => c.isHemisphereLight);
  function look(row) {
    const th = themeMix(row);
    renderer.setClearColor(skyColor.setHex(th.sky));
    hemi.color.setHex(0xffffff);
    hemi.groundColor.setHex(th.ground);
    hemi.intensity = th.hemi;
    sun.color.setHex(th.sun);
    sun.intensity = th.light;
    floor.material.color.setHex(th.grassB);
    rain.visible = th.rain > 0.02;
    if (rain.visible) {
      rain.material.opacity = 0.55 * th.rain;
      for (let i = 0; i < RAIN; i++) {
        const [x, y0, z] = rainSeed[i];
        const y = 12 - ((y0 + now * 14) % 14);
        const o = i * 6;
        rainPos[o] = cam.x + x; rainPos[o + 1] = y; rainPos[o + 2] = cam.z + z;
        rainPos[o + 3] = cam.x + x - 0.12; rainPos[o + 4] = y - 0.7; rainPos[o + 5] = cam.z + z;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
  }

  function syncRows() {
    const centre = Math.round(-cam.z);
    const ahead = Math.ceil(H * 1.25) + 3;
    const lo = centre - 12; // rows behind the start too (plain grass), so the view is never cut
    const hi = centre + ahead;
    for (const [r, v] of rows) {
      if (r < lo || r > hi) { scene.remove(v.group); rows.delete(r); }
    }
    for (let r = lo; r <= hi; r++) {
      if (!rows.has(r)) {
        const v = buildRow(state.world.row(r));
        rows.set(r, v);
        scene.add(v.group);
      }
    }
  }

  function draw() {
    floor.position.x = cam.x;
    floor.position.z = cam.z;
    // The chicken sits low on the screen: more of the road ahead than behind.
    const follow = portrait ? 1 : 0.4; // upright: the chicken stays centred across, so the sides of the field are never in view
    const ahead = portrait ? H * 0.2 : 3; // how far ahead of the chicken the view is centred
    const tx = cam.x * follow - (portrait ? 0 : 0.5);
    const tz = cam.z - ahead;
    const yaw = portrait ? 2.2 : 6; // sideways offset of the camera: how much the lanes slant
    camera.position.set(tx + yaw, 11, tz + 8.7);
    camera.lookAt(tx, 0, tz);
    renderer.render(scene, camera);
  }

  function frame(s, dt) {
    state = s;
    now += dt;
    const targetX = s.x;
    const targetZ = -s.row;
    // The chicken: a short arc between cells; on a log it simply rides.
    if (hopT < 1) {
      hopT = Math.min(1, hopT + dt / hopLen);
      const k = easeOut(hopT);
      vis.x = hopFrom.x + (targetX - hopFrom.x) * k;
      vis.z = hopFrom.z + (targetZ - hopFrom.z) * k;
      vis.y = Math.sin(hopT * Math.PI) * hopLift;
    } else {
      vis.x = targetX;
      vis.z = targetZ;
      vis.y = 0;
    }
    const body = chicken.userData.body;
    chicken.position.set(vis.x, vis.y, vis.z);
    chicken.rotation.y += (facing - chicken.rotation.y) * Math.min(1, dt * 30);
    // squash on landing, breathe when idle
    const sq = hopT < 1 ? 1 + Math.sin(hopT * Math.PI) * 0.12 : 1 + Math.sin(now * 5) * 0.015;
    if (!dying) {
      const q = sq * (1 - charge * 0.35);
      body.scale.set(1 / Math.sqrt(q), q, 1 / Math.sqrt(q));
    }
    shadow.position.set(vis.x, 0.03, vis.z);
    shadow.scale.setScalar((1 - vis.y * 0.8) * CHICKEN_SCALE);
    shadow.visible = !dying || (dying.cause !== 'sungai' && dying.cause !== 'tepi');

    // Warning: the eagle's shadow closes in.
    const warn = eagleWarning(s);
    omen.visible = warn > 0 && !dying;
    if (omen.visible) {
      const k = 1 - warn / (EAGLE_AT - EAGLE_WARN);
      omen.position.set(vis.x, 0.05, vis.z);
      omen.scale.setScalar(0.4 + Math.max(0, k) * 1.4 + Math.sin(now * 12) * 0.05);
    }

    // Death animations.
    if (dying) {
      dying.t += dt;
      const t = dying.t;
      if (dying.cause === 'kereta' || dying.cause === 'bas' || dying.cause === 'keretapi') {
        body.scale.set(1.5, Math.max(0.12, 1 - t * 8), 1.2);
        chicken.position.y = 0;
      } else if (dying.cause === 'sungai' || dying.cause === 'tepi') {
        chicken.position.y = -Math.min(1.2, t * 2.5) - 0.1;
        chicken.rotation.z = Math.min(1, t * 3) * 0.6;
      } else if (dying.cause === 'helang') {
        const k = Math.min(1, t / 0.7);
        eagle.position.set(vis.x, 9 - easeOut(k) * 8.3 + Math.max(0, t - 0.8) * 14, vis.z - 6 * (1 - easeOut(k)) + Math.max(0, t - 0.8) * -8);
        if (t > 0.7) chicken.position.set(eagle.position.x, eagle.position.y - 0.5, eagle.position.z + 0.3);
      }
    }
    if (eagle.visible) for (const [i, w] of eagle.userData.wings.entries()) w.rotation.z = Math.sin(now * 14) * 0.5 * (i ? -1 : 1);

    // Particles.
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i];
      b.life -= dt;
      b.vy -= 9 * dt;
      b.m.position.x += b.vx * dt;
      b.m.position.y = Math.max(0, b.m.position.y + b.vy * dt);
      b.m.position.z += b.vz * dt;
      if (b.life <= 0) { scene.remove(b.m); bits.splice(i, 1); }
    }

    // The camera follows, a little behind the chicken's furthest step, easing.
    const tz = -Math.max(s.row, s.max - 1) + 0;
    cam.z += (tz - cam.z) * Math.min(1, dt * 5);
    cam.x += (vis.x - cam.x) * Math.min(1, dt * 4);
    look(Math.max(s.row, s.max));
    syncRows();
    for (const v of rows.values()) v.update(s.t, s.taken, now);
    draw();
  }

  return {
    reset, frame, onHop, die, resize,
    /** 0–1: how far a held press has charged. */
    setCharge(k) { charge = k; },
    /** Repaints the current picture (after a resize while paused). */
    redraw: () => state && draw(),
    dispose() { ro.disconnect(); clearRows(); renderer.dispose(); canvas.remove(); },
    get canvas() { return canvas; },
  };
}
