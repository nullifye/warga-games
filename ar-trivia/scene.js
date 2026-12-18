import { isTrackedPose, worldSpawn } from './world-spawn.js';
import * as THREE from '../shared/vendor/three.module.min.js';
import { stampPads } from './hunt.js';

function group(parent, x = 0, y = 0, z = 0) {
  const object = new THREE.Group();
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

function mesh(parent, geometry, color, x, y, z) {
  const object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: .6 }));
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

const box = (p, color, x, y, z, w, h, d) => mesh(p, new THREE.BoxGeometry(w, h, d), color, x, y, z);
const ball = (p, color, x, y, z, r) => mesh(p, new THREE.SphereGeometry(r, 14, 10), color, x, y, z);
const cylinder = (p, color, x, y, z, a, b, h) => mesh(p, new THREE.CylinderGeometry(a, b, h, 18), color, x, y, z);

function label(parent, text, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#172c27';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#fff7d1';
  ctx.font = 'bold 66px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 50, 232);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  parent.add(tag);
  return tag;
}

function eyes(parent, y, z, span) {
  for (const side of [-1, 1]) {
    ball(parent, 0xfff3d6, side * span, y, z, .024).scale.z = .65;
    ball(parent, 0x1a2831, side * span, y, z + .014, .011);
  }
}

function hitArea(parent, targets, tag, x, y, z, w, h, d) {
  const collider = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
  collider.position.set(x, y, z);
  collider.userData.target = tag;
  parent.add(collider);
  targets.push(collider);
}

function book(root, targets) {
  const body = group(root);
  const hinge = group(body, -.095, .101);
  const left = group(hinge);
  const right = group(hinge);
  for (const [side, cover] of [[-1, left], [1, right]]) {
    box(cover, 0x3a3b9c, side * .103, -.007, 0, .206, .019, .23);
    box(cover, 0xffe8b3, side * .101, .009, 0, .187, .018, .213);
    for (let i = 0; i < 3; i++) {
      box(cover, 0xd4a86f, side * .103, .019, (i - 1) * .039, .1, .002, .004);
    }
  }
  cylinder(hinge, 0xa174f7, 0, 0, 0, .019, .019, .232).rotation.x = Math.PI / 2;
  box(body, 0x5446ad, .02, .063, .009, .239, .048, .219);
  eyes(body, .073, .126, .044);
  const ribbon = box(body, 0xef7946, .072, .052, .128, .022, .014, .066);
  ribbon.rotation.x = -.4;
  hitArea(body, targets, 'body', .011, .08, .008, .29, .19, .27);
  const wing = group(left, -.14, 0, 0);
  hitArea(wing, targets, 'body', 0, 0, 0, .18, .075, .24);
  return frame => {
    body.position.y = frame.y;
    left.rotation.z = -Math.PI * (1 - frame.opening) - .12 * frame.opening + frame.flap;
    right.rotation.z = .18 * frame.opening - frame.flap;
    hinge.position.y = .099 + .014 * (1 - frame.opening);
  };
}

function bot(root, targets) {
  const body = group(root);
  box(body, 0x3b9da3, 0, .13, 0, .25, .146, .145);
  box(body, 0x9de4ce, 0, .239, 0, .186, .107, .122);
  box(body, 0x233c46, 0, .237, .065, .15, .07, .018);
  eyes(body, .238, .08, .04);
  cylinder(body, 0x7294a0, 0, .313, 0, .008, .008, .049);
  ball(body, 0xf7b840, 0, .343, 0, .018);
  const wheels = [-1, 1].map(side => {
    const wheel = group(body, side * .127, .06, 0);
    cylinder(wheel, 0x232d39, 0, 0, 0, .055, .055, .042).rotation.z = Math.PI / 2;
    box(wheel, 0x91c8ca, side * .022, 0, 0, .004, .065, .012);
    return wheel;
  });
  const lamps = [];
  for (const rear of [false, true]) {
    const panel = group(body);
    panel.rotation.y = rear ? Math.PI : 0;
    const one = ball(panel, 0xffd96a, -.066, .134, .09, .026);
    const two = box(panel, 0xa19bff, .066, .134, .092, .046, .046, .024);
    lamps.push([one, two]);
    for (const [index, x] of [[1, -.068], [2, .068]]) {
      const tag = label(panel, String(index), .035, .025);
      tag.position.set(x, .092, .079);
      hitArea(panel, targets, 'light-' + index, x, .136, .104, .13, .12, .045);
    }
  }
  hitArea(body, targets, 'body', 0, .159, .019, .27, .31, .12);
  return frame => {
    for (const wheel of wheels) wheel.rotation.x = -frame.wheel;
    for (const [one, two] of lamps) {
      one.material.emissive.setHex(0x81631b);
      two.material.emissive.setHex(0x6e53e0);
    }
  };
}

function stamp(root, targets, anchor) {
  const pads = stampPads.map(point => {
    const file = group(anchor, point.x, 0, point.z);
    box(file, 0xd79843, 0, .012, 0, .25, .023, .23);
    box(file, 0xffe5b1, 0, .027, 0, .223, .008, .207);
    const border = point.id === 'pass' ? 0x144d45 : 0x775237;
    for (const side of [-1, 1]) {
      box(file, border, side * .10, .034, 0, .011, .007, .19);
      box(file, border, 0, .034, side * .092, .20, .007, .010);
    }
    const tag = label(file, point.label, .16, .056);
    tag.rotation.x = -Math.PI / 2;
    tag.position.set(0, .039, .062);
    return file;
  });

  const body = group(root, 0, .037);
  box(body, 0x402b3c, 0, .067, 0, .183, .047, .135);
  box(body, 0xe75644, 0, .097, 0, .165, .027, .122);
  cylinder(body, 0xbb3f3d, 0, .149, 0, .04, .061, .099);
  ball(body, 0xf87155, 0, .224, 0, .069).scale.y = .7;
  eyes(body, .098, .071, .038);
  for (const side of [-1, 1]) {
    cylinder(body, 0x543144, side * .056, .035, 0, .01, .012, .057);
    ball(body, 0x543144, side * .056, .012, .026, .022).scale.set(1, .55, 1.4);
  }
  hitArea(body, targets, 'body', 0, .144, 0, .217, .275, .17);
  return frame => {
    pads[3].visible = frame.decoy;
    body.position.y = .038 + frame.y;
    body.rotation.z = frame.lean;
  };
}

function cap(root, targets) {
  const hovering = group(root, 0, .23);
  const hat = group(hovering);
  cylinder(hat, 0x98651d, 0, .005, 0, .117, .088, .079).scale.z = .86;
  const board = box(hat, 0xffbe36, 0, .058, 0, .252, .022, .252);
  board.rotation.y = Math.PI / 4;
  ball(hat, 0xffe7a3, 0, .077, 0, .016);
  const cord = box(hat, 0xffe9a8, .075, .074, 0, .152, .009, .009);
  cord.rotation.y = -.14;
  const tassel = group(hat, .151, .072, .011);
  cylinder(tassel, 0xffe3a1, 0, -.052, 0, .005, .005, .109);
  cylinder(tassel, 0xe98d22, 0, -.124, 0, .007, .021, .048);
  const pause = label(hovering, 'JEDA', .138, .051);
  pause.position.set(0, .15, .012);
  hitArea(hovering, targets, 'body', 0, .045, 0, .37, .17, .37);
  return frame => {
    hovering.position.y = .23 + frame.y;
    hat.rotation.z = frame.resting ? 0 : frame.tassel * .35;
    tassel.rotation.z = frame.tassel;
    pause.visible = frame.pause;
  };
}

function projector(root, targets) {
  const casework = box(root, 0xc4cbd9, 0, .12, 0, .29, .14, .22);
  casework.rotation.z = .035;
  box(root, 0x273447, 0, .095, .115, .26, .08, .022);
  const cylinder = (color, radius, z, depth) => {
    const ring = mesh(root, new THREE.CylinderGeometry(radius, radius, depth, 24), color, -.066, .134, z);
    ring.rotation.x = Math.PI / 2;
    return ring;
  };
  cylinder(0x233a59, .057, .125, .046);
  const lens = cylinder(0x86f8ff, .043, .152, .012);
  const led = ball(root, 0xffbc72, .083, .13, .13, .012);
  const topLed = ball(root, 0x86f8ff, -.066, .199, -.035, .014);
  for (let i = 0; i < 4; i++) box(root, 0x515a72, .038 + i * .023, .192, -.024, .012, .009, .086);
  for (const x of [-.092, .092]) box(root, 0x2d3c51, x, .038, .025, .055, .04, .10);
  hitArea(root, targets, 'body', 0, .12, .015, .30, .18, .29);
  return frame => {
    root.position.y = frame.y;
    lens.material.emissive.setHex(frame.lit ? 0x64d9ff : 0x001018);
    lens.material.color.setHex(frame.lit ? 0xc7ffff : 0x395265);
    led.material.emissive.setHex(frame.lit ? 0xe98b31 : 0x220f05);
    topLed.material.emissive.setHex(frame.lit ? 0x64d9ff : 0x001018);
  };
}

function umbrella(root, targets) {
  const top = group(root, 0, .32);
  for (let i = 0; i < 8; i++) {
    const skin = new THREE.SphereGeometry(.24, 5, 8, i * Math.PI / 4, Math.PI / 4, 0, 1.15);
    const panel = mesh(top, skin, i % 2 ? 0xc54c94 : 0xff94c0, 0, -.10, 0);
    panel.material.side = THREE.DoubleSide;
  }
  ball(top, 0xffe6a6, 0, .147, 0, .022);
  mesh(root, new THREE.CylinderGeometry(.011, .011, .32, 10), 0xb7d1dc, 0, .22, 0);
  mesh(root, new THREE.TorusGeometry(.044, .012, 8, 16, Math.PI * 1.5), 0x602d55, .034, .061, 0);
  hitArea(top, targets, 'body', 0, .068, 0, .43, .19, .43);
  hitArea(root, targets, 'body', 0, .18, 0, .14, .29, .14);
  return frame => {
    root.position.y = .12 + frame.y;
    root.rotation.z = .10 * Math.sin(frame.progress * Math.PI * 4);
    top.scale.set(frame.opening, 1 + .42 * (1 - frame.opening), frame.opening);
  };
}

function bus(root, targets) {
  box(root, 0x2eaa93, 0, .135, 0, .22, .18, .43);
  box(root, 0xe1f4dc, 0, .232, -.017, .21, .065, .39);
  box(root, 0x24495f, 0, .224, .185, .174, .077, .018);
  box(root, 0x545b74, 0, .089, .217, .22, .028, .021);
  for (const side of [-1, 1]) {
    for (const z of [-.135, -.026, .082]) box(root, 0x24495f, side * .112, .221, z, .01, .068, .079);
    ball(root, 0xfff0a0, side * .071, .126, .222, .022);
  }
  const wheels = [-1, 1].flatMap(side => [-.139, .131].map(z => {
    const axle = group(root, side * .106, .047, z);
    mesh(axle, new THREE.CylinderGeometry(.049, .049, .026, 16).rotateZ(Math.PI / 2), 0x242937, 0, 0, 0);
    box(axle, 0xc1c8c0, side * .014, 0, 0, .008, .057, .012);
    return axle;
  }));
  const route = label(root, 'KAMPUS', .132, .033);
  route.position.set(0, .272, .198);
  hitArea(root, targets, 'body', 0, .15, 0, .28, .29, .48);
  return frame => {
    for (const wheel of wheels) wheel.rotation.x = -frame.wheel;
  };
}

function card(root, targets) {
  const badge = group(root, 0, .31);
  box(badge, 0x6554bb, 0, 0, 0, .29, .19, .026);
  box(badge, 0xfdf4da, 0, -.012, .016, .263, .145, .008);
  const title = label(badge, 'UiTM', .11, .035);
  title.position.set(.046, .046, .023);
  ball(badge, 0x8059b2, -.079, .027, .026, .021).scale.z = .35;
  box(badge, 0x8059b2, -.079, -.023, .024, .061, .041, .009);
  for (let i = 0; i < 3; i++) box(badge, 0x566b81, .047, .004 - i * .027, .026, .113 - i * .018, .009, .008);
  box(badge, 0xe5bd61, 0, .067, -.016, .25, .027, .008);
  const clip = mesh(badge, new THREE.TorusGeometry(.025, .008, 8, 18), 0xecc565, 0, .111, 0);
  clip.rotation.x = .22;
  hitArea(badge, targets, 'card-face', 0, 0, 0, .31, .21, .048);
  return frame => {
    badge.position.y = .31 + frame.y;
    badge.rotation.y = frame.spin;
    badge.rotation.z = .23 * Math.sin(frame.spin * .9);
  };
}

const build = { book, bot, stamp, projector, umbrella, cap, bus, card };

function buildCampus(world) {
  const campus = group(world);
  world.background = new THREE.Color(0xbcb4d0);
  world.fog = new THREE.Fog(0xbcb4d0, 5, 19);

  box(campus, 0x78946c, 0, -.23, 0, 36, .22, 36);
  box(campus, 0xdcc9a6, 0, -.13, 0, 2.6, .05, 24);
  box(campus, 0xdcc9a6, 0, -.10, -3.45, 22, .04, 1.85);
  for (const x of [-1.34, 1.34]) {
    box(campus, 0xe8d69d, x, -.105, 0, .08, .055, 24);
  }

  // Bangunan dan perabot di luar laluan maskot dan bola.
  for (const [x, z, angle] of [[0, -7, 0], [-8, .25, Math.PI / 2], [8, .3, -Math.PI / 2], [0, 8.5, Math.PI]]) {
    const hall = group(campus, x, -.11, z);
    hall.rotation.y = angle;
    box(hall, 0x776689, 0, 1.25, 0, 5.5, 2.5, 2.4);
    box(hall, 0xa08aad, 0, 2.56, 0, 5.72, .19, 2.6);
    box(hall, 0x564863, 0, .91, 1.21, .92, 1.82, .12);
    box(hall, 0xdcc484, 0, 1.86, 1.33, 1.37, .12, .39);
    for (const windowX of [-2.04, -1.14, 1.14, 2.04]) {
      box(hall, 0xcab58a, windowX, 1.48, 1.22, .55, .61, .08);
    }
  }
  for (const [x, z] of [[-2.4, -2.35], [2.6, -2.15], [-3.5, .9], [3.7, 1.3], [-3.2, -5.2], [3.65, -5.9], [-2.5, 4], [3.1, 4.5]]) {
    const tree = group(campus, x, -.11, z);
    cylinder(tree, 0x79665f, 0, .54, 0, .07, .11, 1.08);
    mesh(tree, new THREE.IcosahedronGeometry(.57, 0), 0x527660, 0, 1.25, 0).scale.y = 1.22;
    mesh(tree, new THREE.IcosahedronGeometry(.42, 0), 0x71916a, .28, 1.07, .05);
  }
  for (const [x, z, angle] of [[-1.89, -1.75, Math.PI / 2], [2.05, .2, -Math.PI / 2], [-1.95, 2.45, Math.PI / 2]]) {
    const bench = group(campus, x, -.11, z);
    bench.rotation.y = angle;
    box(bench, 0xb59465, 0, .24, 0, .92, .07, .27);
    box(bench, 0xb59465, 0, .4, -.13, .92, .14, .055);
    for (const legX of [-.35, .35]) box(bench, 0x69566d, legX, .12, 0, .075, .24, .26);
  }
}

export function createScene(stage, mission, mode = 'offline') {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  stage.append(renderer.domElement);

  const world = new THREE.Scene();
  if (mode === 'offline') buildCampus(world);
  const camera = new THREE.PerspectiveCamera(43, 1, .015, 30);
  world.add(new THREE.HemisphereLight(0xfff5da, 0x657f99, 2.5));
  const light = new THREE.DirectionalLight(0xfff0cc, 2.3);
  light.position.set(1, 2, 1);
  world.add(light);

  // Titik AR ditetapkan sekali. Model dan semua collider bergerak dalam koordinat anaknya.
  const placement = group(world);
  const traveller = group(placement);
  const playArea = group(traveller);
  const mascot = group(playArea);
  const targets = [];
  const animateModel = build[mission](mascot, targets, placement);
  placement.visible = false;
  const radius = .063;
  const ball = group(world);
  ball.visible = false;
  const lid = group(ball);
  mesh(lid, new THREE.SphereGeometry(radius, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0x68deae, 0, 0, 0);
  mesh(ball, new THREE.SphereGeometry(radius, 22, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0x19485a, 0, 0, 0);
  mesh(lid, new THREE.TorusGeometry(radius * .98, .006, 8, 28).rotateX(Math.PI / 2), 0xffcd71, 0, 0, 0);
  const core = mesh(ball, new THREE.OctahedronGeometry(.023), 0xffdd90, 0, .015, radius * .91);
  core.material.emissive.setHex(0x8f6420);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(.105, .009, 8, 32),
    new THREE.MeshBasicMaterial({ color: 0xffe696, transparent: true }));
  ball.add(halo);
  halo.visible = false;
  let shot;
  let mascotFrame;
  const faceNormal = new THREE.Vector3();
  const facingEye = new THREE.Vector3();
  const travel = new THREE.Vector3();
  const contact = new THREE.Vector3();
  const next = new THREE.Vector3();
  const sweep = new THREE.Ray();

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const orientation = new THREE.Quaternion();
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const bounds = new THREE.Box3();
  const partBounds = new THREE.Box3();
  const location = new THREE.Vector3();
  const baseRotation = new THREE.Quaternion();
  const sensorRotation = mode === 'camera' ? new THREE.Quaternion() : null;
  const sensorOrigin = mode === 'camera' ? new THREE.Quaternion() : null;
  const sensorDelta = mode === 'camera' ? new THREE.Quaternion() : null;
  const sensorEuler = mode === 'camera' ? new THREE.Euler(0, 0, 0, 'YXZ') : null;
  const portraitCamera = mode === 'camera' ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2) : null;
  const screenAxis = new THREE.Vector3(0, 0, 1);
  const screenRotation = new THREE.Quaternion();
  let sensorAngle;
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  let yaw = 0;
  let pitch = 0;
  let cameraReady = false;
  const sampleSpawn = worldSpawn();
  let placed = false;
  let slamFrame;
  let slamUpdated = -Infinity;
  let slamTick = -Infinity;
  const debug = mode === 'xr' || mode === 'slam' ? new URLSearchParams(window.location.search) : null;
  const freezeMascot = debug?.get('ar-freeze') === '1';
  if (debug?.get('ar-test') === '1') {
    const marker = new THREE.Mesh(new THREE.BoxGeometry(.10, .10, .10), new THREE.MeshStandardMaterial({ color: 0xffac23 }));
    marker.position.set(0, .05, 0);
    placement.add(marker);
  }
  let stopped = false;

  const resize = () => {
    if (renderer.xr.isPresenting) return;
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    camera.aspect = width / height;
    if (!cameraReady) {
      camera.position.set(0, .65, 1.85);
      camera.lookAt(0, .14, 0);
      baseRotation.copy(camera.quaternion);
      cameraReady = true;
    }
    if (mode !== 'slam') camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };

  addEventListener('resize', resize);
  resize();

  function updateView() {
    euler.set(pitch, yaw, 0);
    camera.quaternion.setFromEuler(euler).multiply(baseRotation);
    if (sensorDelta) camera.quaternion.multiply(sensorDelta);
    camera.updateMatrixWorld();
  }

  function viewCamera() {
    return renderer.xr.isPresenting ? renderer.xr.getCamera().cameras[0] : camera;
  }

  function direction() {
    const eye = viewCamera();
    if (!eye) return '';
    projection.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection);
    bounds.makeEmpty();
    for (const collider of targets) {
      if (!collider.geometry.boundingBox) collider.geometry.computeBoundingBox();
      bounds.union(partBounds.copy(collider.geometry.boundingBox).applyMatrix4(collider.matrixWorld));
    }
    if (frustum.intersectsBox(bounds)) return '';
    bounds.getCenter(location).applyMatrix4(eye.matrixWorldInverse);
    const horizontal = Math.atan2(location.x, -location.z);
    const vertical = Math.atan2(location.y, Math.hypot(location.x, location.z));
    if (Math.abs(horizontal) >= Math.abs(vertical)) return horizontal < 0 ? 'left' : 'right';
    return vertical < 0 ? 'down' : 'up';
  }

  function onScreen(point, eye) {
    location.copy(point).project(eye);
    return Math.abs(location.x) <= 1.002 && Math.abs(location.y) <= 1.002 && Math.abs(location.z) <= 1;
  }

  function cardFacing(eye) {
    faceNormal.set(0, 0, 1).transformDirection(targets[0].matrixWorld);
    facingEye.setFromMatrixPosition(eye.matrixWorld).sub(location.setFromMatrixPosition(targets[0].matrixWorld)).normalize();
    return faceNormal.dot(facingEye) >= .52;
  }

  function beginBall() {
    const eye = viewCamera();
    if (!eye) return false;
    world.updateMatrixWorld(true);
    const hit = raycaster.intersectObjects(targets, false)[0];
    if (!hit || !onScreen(hit.point, eye)) return false;
    const end = hit.object.getWorldPosition(new THREE.Vector3());
    const start = new THREE.Vector3(0, -1.08, -1).unproject(eye);
    const eyePosition = new THREE.Vector3().setFromMatrixPosition(eye.matrixWorld);
    start.sub(eyePosition).normalize().multiplyScalar(.46).add(eyePosition);
    shot = { start, end, duration: THREE.MathUtils.clamp(.27 + start.distanceTo(end) * .085, .32, .48),
      frontAtLaunch: mission !== 'card' || cardFacing(eye) };
    ball.position.copy(start);
    ball.rotation.set(0, 0, 0);
    lid.rotation.z = 0;
    ball.scale.setScalar(1);
    ball.visible = true;
    halo.visible = false;
    core.material.emissive.setHex(0x8f6420);
    return true;
  }

  function fly(elapsed) {
    const progress = Math.min(1, elapsed / shot.duration);
    next.lerpVectors(shot.start, shot.end, progress);
    next.y += .34 * Math.sin(progress * Math.PI);
    travel.subVectors(next, ball.position);
    const length = travel.length();
    sweep.set(ball.position, travel.normalize());
    const eye = viewCamera();
    world.updateMatrixWorld(true);
    const open = mission !== 'umbrella' || mascotFrame.opening >= .84;
    const lit = mission !== 'projector' || mascotFrame.lit;
    const front = shot.frontAtLaunch && (mission !== 'card' || (eye && cardFacing(eye)));
    for (const collider of open && lit && front ? targets : []) {
      if (!collider.geometry.boundingBox) collider.geometry.computeBoundingBox();
      partBounds.copy(collider.geometry.boundingBox).applyMatrix4(collider.matrixWorld).expandByScalar(radius * .8);
      const impact = partBounds.containsPoint(ball.position) ? contact.copy(ball.position) : sweep.intersectBox(partBounds, contact);
      if (eye && impact && ball.position.distanceTo(impact) <= length && onScreen(impact, eye)) {
        ball.position.copy(impact);
        shot.impact = impact.clone();
        return 'hit';
      }
    }
    ball.position.copy(next);
    ball.rotation.x = progress * 7.5;
    if (progress === 1) {
      ball.visible = false;
      return 'miss';
    }
  }

  function track(now, frame, onStage) {
    if (mode === 'offline' || mode === 'camera') return 'ready';

    const sampleTime = mode === 'slam' ? slamUpdated : now;
    const unavailable = () => {
      if (!placed) sampleSpawn(sampleTime);
      return placed ? 'lost' : 'searching';
    };
    let position;
    let rotation;
    if (mode === 'xr') {
      onStage('cameraActive');
      const ref = renderer.xr.getReferenceSpace();
      const viewer = ref && frame.getViewerPose(ref);
      if (!viewer?.views.length || viewer.emulatedPosition !== false ||
          frame.session?.visibilityState === 'hidden') return unavailable();
      ({ position, orientation: rotation } = viewer.transform);
    } else {
      const reality = slamFrame;
      if (now - slamUpdated > 250 || reality?.trackingStatus !== 'NORMAL' ||
          reality.trackingReason === 'INITIALIZING' || reality.intrinsics?.length !== 16) return unavailable();
      ({ position, rotation } = reality);
      if (!isTrackedPose(position, rotation)) return unavailable();
      camera.position.copy(position);
      camera.quaternion.copy(rotation);
      camera.projectionMatrix.fromArray(reality.intrinsics);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      camera.updateMatrixWorld();
    }

    if (!isTrackedPose(position, rotation)) return unavailable();
    if (placed) return 'ready';
    onStage('poseAvailable');
    const anchor = sampleSpawn(sampleTime, position, rotation);
    if (!anchor) return 'searching';

    placement.position.copy(anchor.point);
    placement.rotation.y = anchor.yaw;
    placed = true;
    onStage('trackingReady');
    onStage('anchorPlaced');
    return 'ready';
  }

  function pause() {
    renderer.setAnimationLoop(null);
  }

  return {
    async startXR(session) {
      await renderer.xr.setSession(session);
      return renderer.xr.getReferenceSpace();
    },
    setSlamFrame(frame) {
      slamFrame = frame;
      slamUpdated = performance.now();
    },
    loop(callback, onView, onTracking, onStage) {
      renderer.setAnimationLoop((now, frame) => {
        // Only XR session frames can report pose or tracking loss to the WebXR path.
        if (mode === 'xr' && !frame) return;
        const tracking = track(now, frame, onStage);
        placement.visible = tracking === 'ready';
        if (mode === 'xr' || mode === 'slam') onTracking(tracking,
          mode === 'slam' && tracking === 'lost' ? Math.min(now, slamUpdated) : now);
        if (tracking === 'ready' && !stopped && (mode !== 'slam' || slamTick !== slamUpdated)) {
          if (mode === 'slam') slamTick = slamUpdated;
          callback(now);
        }
        if (stopped) return;
        if (tracking !== 'ready') {
          const visible = ball.visible;
          ball.visible = false;
          renderer.render(world, camera);
          ball.visible = visible;
          return;
        }
        renderer.render(world, camera);
        const side = direction();
        if (mode !== 'offline' && !side) onStage('mascotVisible');
        onView(side);
      });
    },
    animate(frame) {
      if (freezeMascot && mascotFrame) return;
      mascotFrame = frame;
      traveller.position.set(frame.x, 0, frame.z);
      traveller.rotation.y = frame.yaw;
      animateModel(frame);
    },
    look(dx, dy) {
      yaw -= dx * .006;
      pitch = THREE.MathUtils.clamp(pitch - dy * .006, -.95, .95);
      updateView();
    },
    orient({ alpha, beta, gamma }, screenAngle) {
      const radians = THREE.MathUtils.degToRad;
      sensorEuler.set(radians(beta), radians(alpha), radians(-gamma));
      sensorRotation.setFromEuler(sensorEuler).multiply(portraitCamera);
      screenRotation.setFromAxisAngle(screenAxis, radians(-screenAngle));
      sensorRotation.multiply(screenRotation);
      if (sensorAngle !== screenAngle) {
        sensorAngle = screenAngle;
        sensorOrigin.copy(sensorRotation).multiply(screenRotation.copy(sensorDelta).invert()).invert();
      }
      sensorDelta.copy(sensorOrigin).multiply(sensorRotation);
      updateView();
    },
    fly,
    intake(progress) {
      const pull = Math.min(1, progress / .32);
      mascot.scale.setScalar(1 - pull);
      mascot.position.y = pull * .14;
      halo.visible = progress < .46;
      halo.scale.setScalar(1.65 - pull);
      halo.material.opacity = 1 - pull * .6;
      const drop = THREE.MathUtils.smoothstep(progress, .3, .65);
      ball.position.y = THREE.MathUtils.lerp(shot.impact.y, placement.position.y + radius, drop);
      ball.rotation.z = progress > .65 ? Math.sin(progress * 76) * (1 - progress) : .2 * pull;
    },
    resolveBall(progress, escaped) {
      if (escaped) {
        lid.rotation.z = -1.55 * Math.min(1, progress * 4);
        mascot.scale.setScalar(Math.min(1, progress * 3));
        mascot.position.y = Math.sin(progress * Math.PI) * .38;
        halo.visible = progress < .42;
        halo.scale.setScalar(.7 + progress * 2);
        halo.material.opacity = 1 - progress;
      } else {
        ball.rotation.z = 0;
        core.material.emissive.setHex(0x61ef97);
        halo.visible = true;
        halo.scale.setScalar(.65 + progress * 1.5);
        halo.material.opacity = 1 - progress;
      }
    },
    resetBall() {
      shot = undefined;
      ball.visible = false;
      mascot.position.y = 0;
      mascot.scale.setScalar(1);
    },
    throwPointer(event) {
      const bounds = renderer.domElement.getBoundingClientRect();
      pointer.set(2 * (event.clientX - bounds.left) / bounds.width - 1, 1 - 2 * (event.clientY - bounds.top) / bounds.height);
      raycaster.setFromCamera(pointer, camera);
      return beginBall();
    },
    throwXR(event) {
      const hit = event.frame.getPose(event.inputSource.targetRaySpace, renderer.xr.getReferenceSpace());
      if (!hit) return;
      const { position, orientation: rotation } = hit.transform;
      raycaster.ray.origin.set(position.x, position.y, position.z);
      orientation.set(rotation.x, rotation.y, rotation.z, rotation.w);
      raycaster.ray.direction.set(0, 0, -1).applyQuaternion(orientation);
      return beginBall();
    },
    pause,
    stop() {
      stopped = true;
      pause();
      removeEventListener('resize', resize);
      world.traverse(object => {
        object.geometry?.dispose();
        object.material?.map?.dispose();
        object.material?.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
