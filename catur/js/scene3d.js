// The 3D board (Three.js from shared/vendor), from the Arked Warga 3D chess demo: cream and
// green squares in a dark frame with a brass inlay, turned (lathe) pieces in ivory and obsidian,
// and the selection, legal moves, last move and check marked on the squares. A tap picks a
// square (or the piece on it); a drag turns and tilts the view, a pinch or the wheel zooms, and
// resetView() puts it back. It only draws when something changed. The same interface as the
// Atas view (flat.js).
import * as THREE from '../../shared/vendor/three.module.min.js';

const FILES = 'abcdefgh';
const LOW = (navigator.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4;
const TAP_PX = 8; // a press that moves less than this is a tap
const TILT0 = 0.98, TILT_MIN = 0.35, TILT_MAX = 1.5, ZOOM_MIN = 0.6, ZOOM_MAX = 1.5;

const squareAt = (sq) => new THREE.Vector3(FILES.indexOf(sq[0]) - 3.5, 0, 8 - Number(sq[1]) - 3.5);

function lathe(points, segments) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

/** The pieces' shapes, made once and shared by every piece of a type. */
function pieceGeometries() {
  const seg = LOW ? 20 : 32;
  // The knight: a horse's head in profile (facing +x), rounded at the edges, on a turned base.
  // From the chest, up the throat to the jaw, round the muzzle, up the face to the ear, then
  // down the back of the neck.
  const k = new THREE.Shape();
  k.moveTo(-0.2, 0);
  k.lineTo(0.22, 0);
  k.quadraticCurveTo(0.27, 0.17, 0.13, 0.33); // chest, into the throat
  k.quadraticCurveTo(0.2, 0.39, 0.35, 0.41); // under the jaw
  k.quadraticCurveTo(0.47, 0.42, 0.46, 0.52); // the muzzle
  k.quadraticCurveTo(0.45, 0.57, 0.4, 0.58);
  k.quadraticCurveTo(0.3, 0.63, 0.2, 0.73); // up the face
  k.lineTo(0.14, 0.84);
  k.lineTo(0.11, 0.97); // the ear
  k.lineTo(0.03, 0.87);
  k.quadraticCurveTo(-0.08, 0.85, -0.15, 0.72); // the poll, then the mane down the neck
  k.quadraticCurveTo(-0.31, 0.45, -0.25, 0.2);
  k.quadraticCurveTo(-0.22, 0.08, -0.2, 0);
  const KNIGHT_DEPTH = 0.2;
  const head = new THREE.ExtrudeGeometry(k, { depth: KNIGHT_DEPTH, curveSegments: LOW ? 6 : 10, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.035, bevelSegments: LOW ? 2 : 4 });
  head.translate(-0.07, 0, -KNIGHT_DEPTH / 2); // centred over its base, front to back
  const eyeZ = KNIGHT_DEPTH / 2 + 0.045;
  // The mane: a narrower ridge standing out along the back of the neck.
  const m = new THREE.Shape();
  m.moveTo(0.03, 0.87);
  m.quadraticCurveTo(-0.08, 0.85, -0.15, 0.72);
  m.quadraticCurveTo(-0.31, 0.45, -0.25, 0.2);
  m.lineTo(-0.33, 0.16);
  m.quadraticCurveTo(-0.4, 0.47, -0.21, 0.77);
  m.quadraticCurveTo(-0.11, 0.92, 0.03, 0.87);
  const mane = new THREE.ExtrudeGeometry(m, { depth: 0.09, curveSegments: LOW ? 6 : 10, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: LOW ? 2 : 3 });
  mane.translate(-0.07, 0, -0.045);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const ball = (r) => new THREE.SphereGeometry(r, 20, 14);
  return {
    p: [[lathe([[0, 0], [0.33, 0], [0.33, 0.08], [0.26, 0.14], [0.14, 0.35], [0.12, 0.56], [0.18, 0.6], [0.14, 0.64], [0, 0.64]], seg)], [ball(0.155), 0.77]],
    r: [[lathe([[0, 0], [0.36, 0], [0.36, 0.1], [0.28, 0.18], [0.21, 0.35], [0.19, 0.78], [0.28, 0.88], [0.28, 1.0], [0, 1.0]], seg)],
      ...Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2; return [box(0.1, 0.14, 0.1), 1.07, Math.cos(a) * 0.22, Math.sin(a) * 0.22, -a]; })],
    n: [[lathe([[0, 0], [0.35, 0], [0.35, 0.1], [0.27, 0.18], [0.23, 0.26], [0.28, 0.3], [0.24, 0.34], [0, 0.34]], seg)],
      [head, 0.3], [mane, 0.3], [ball(0.035), 0.3 + 0.66, 0.17, eyeZ], [ball(0.035), 0.3 + 0.66, 0.17, -eyeZ]],
    b: [[lathe([[0, 0], [0.35, 0], [0.35, 0.1], [0.27, 0.18], [0.16, 0.45], [0.13, 0.74], [0.22, 0.8], [0.16, 0.84], [0.2, 1.0], [0.14, 1.15], [0.05, 1.24], [0, 1.24]], seg)], [ball(0.055), 1.29]],
    q: [[lathe([[0, 0], [0.38, 0], [0.38, 0.1], [0.3, 0.2], [0.19, 0.55], [0.16, 0.92], [0.26, 0.98], [0.2, 1.03], [0.28, 1.25], [0.2, 1.3], [0, 1.3]], seg)],
      ...Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return [ball(0.045), 1.31, Math.cos(a) * 0.22, Math.sin(a) * 0.22]; }), [ball(0.075), 1.38]],
    k: [[lathe([[0, 0], [0.4, 0], [0.4, 0.12], [0.32, 0.22], [0.2, 0.58], [0.17, 1.0], [0.28, 1.06], [0.22, 1.12], [0.3, 1.34], [0.18, 1.4], [0, 1.4]], seg)],
      // Topped by a round finial (a collar and a ball), not a cross.
      [lathe([[0, 0], [0.07, 0], [0.05, 0.05], [0.11, 0.08], [0.06, 0.12], [0, 0.12]], seg), 1.4], [ball(0.105), 1.61], [ball(0.035), 1.73]],
  };
}

/** The frame's letters and numbers: a–h along the near and far edges, 1–8 down the sides. */
function frameLabels() {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const k = S / 9; // the canvas covers the board and half the frame each side (9 units)
  g.fillStyle = 'rgba(212, 175, 55, 0.85)';
  g.font = `600 ${Math.round(k * 0.3)}px Lexend, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 8; i++) {
    const x = (i + 0.5 + 0.5) * k;
    g.fillText(FILES[i], x, S - k * 0.24);
    g.save(); g.translate(x, k * 0.24); g.rotate(Math.PI); g.fillText(FILES[i], 0, 0); g.restore();
    const y = (i + 0.5 + 0.5) * k;
    g.fillText(String(8 - i), k * 0.24, y);
    g.save(); g.translate(S - k * 0.24, y); g.rotate(Math.PI); g.fillText(String(8 - i), 0, 0); g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function createScene3d(stage, { onSquare = () => {}, onTurned = () => {} } = {}) {
  // Transparent: the game screen's own background shows round the board, the same above, behind and below it.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.domElement.className = 'ct-canvas';
  stage.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);

  scene.add(new THREE.HemisphereLight(0xfff4e0, 0x5a4636, 1.9) /* ground: the room's brown */);
  const key = new THREE.DirectionalLight(0xfff1d6, 2.6);
  key.position.set(-8, 13, 3); // from the side, so the ivory pieces shade rather than wash out
  key.castShadow = true;
  key.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
  Object.assign(key.shadow.camera, { near: 2, far: 35, left: -7, right: 7, top: 7, bottom: -7 });
  key.shadow.bias = -0.0004;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffe7c4, 1.4); // a rim light from behind, outlining the black pieces
  rim.position.set(-9, 6, -8);
  scene.add(rim);

  const mat = {
    light: new THREE.MeshStandardMaterial({ color: 0xf3d6ad, roughness: 0.5, metalness: 0.02 }), // tan and caramel, as the icon
    dark: new THREE.MeshStandardMaterial({ color: 0xc98a5c, roughness: 0.5, metalness: 0.02 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x6b3f26, roughness: 0.45, metalness: 0.08 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.28, metalness: 0.85 }),
    w: new THREE.MeshStandardMaterial({ color: 0xeee4d3, roughness: 0.34, metalness: 0.03 }), // ivory, a shade down so its shapes show
    b: new THREE.MeshStandardMaterial({ color: 0x2e2520, roughness: 0.32, metalness: 0.12 }), // ebony, not black: it catches the light
    selected: new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.55, depthWrite: false }),
    last: new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.36, depthWrite: false }),
    check: new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.65, depthWrite: false }),
    dot: new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.85, depthWrite: false }),
    ring: new THREE.MeshBasicMaterial({ color: 0xf87171, transparent: true, opacity: 0.9, depthWrite: false }),
  };

  // ---------- the board ----------
  // An invisible floor that only takes the board's shadow.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.35 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.53;
  floor.receiveShadow = true;
  scene.add(floor);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.42, 9.0), mat.frame);
  frame.position.y = -0.32;
  frame.receiveShadow = frame.castShadow = true;
  scene.add(frame);
  const labels = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: frameLabels(), transparent: true, depthWrite: false }));
  labels.rotation.x = -Math.PI / 2;
  labels.position.y = -0.105;
  scene.add(labels);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(8.16, 0.06, 8.16), mat.brass);
  trim.position.y = -0.09;
  scene.add(trim);
  const squares = [];
  const sqGeo = new THREE.BoxGeometry(1, 0.1, 1);
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = FILES[f] + (r + 1);
      const m = new THREE.Mesh(sqGeo, (r + f) % 2 ? mat.light : mat.dark);
      m.position.copy(squareAt(sq)).setY(-0.05);
      m.receiveShadow = true;
      m.userData.square = sq;
      scene.add(m);
      squares.push(m);
    }
  }

  // ---------- the pieces ----------
  const geos = pieceGeometries();
  const piecesGroup = new THREE.Group();
  scene.add(piecesGroup);
  const meshes = {}; // square -> group
  function makePiece(type, colour) {
    const g = new THREE.Group();
    for (const [geo, y = 0, x = 0, z = 0, ry = 0] of geos[type]) {
      const m = new THREE.Mesh(geo, mat[colour]);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    // A knight is turned mostly sideways (a little towards the other side), so its head shows in
    // profile from either player's seat rather than as the back of its neck.
    if (type === 'n') g.rotation.y = colour === 'w' ? 0.15 : Math.PI + 0.15;
    g.userData = { type, colour };
    return g;
  }
  const anims = new Map(); // group -> { from, to, arc, t, length }

  function setPosition(chess, move = null) {
    const want = {};
    for (const row of chess.board()) for (const x of row) if (x) want[x.square] = x;
    const animate = move && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (move && meshes[move.from]) {
      const slides = [[move.from, move.to, move.piece === 'n' ? 1.1 : 0.15]];
      if (move.flags?.includes('k')) slides.push([`h${move.to[1]}`, `f${move.to[1]}`, 0.3]);
      if (move.flags?.includes('q')) slides.push([`a${move.to[1]}`, `d${move.to[1]}`, 0.3]);
      if (move.flags?.includes('e')) { const sq = move.to[0] + move.from[1]; drop(sq); }
      for (const [from, to, arc] of slides) {
        const g = meshes[from];
        if (!g) continue;
        drop(to);
        delete meshes[from];
        meshes[to] = g;
        if (animate) anims.set(g, { from: g.position.clone(), to: squareAt(to), arc, t: 0, length: 0.34 });
        else g.position.copy(squareAt(to));
      }
    }
    // Then whatever still differs (a promotion, a reload, a take-back) is made again.
    for (const [sq, g] of Object.entries(meshes)) {
      const w = want[sq];
      if (w && w.type === g.userData.type && w.color === g.userData.colour) continue;
      const anim = anims.get(g);
      drop(sq);
      if (w) {
        const n = makePiece(w.type, w.color);
        n.position.copy(g.position);
        piecesGroup.add(n);
        meshes[sq] = n;
        if (anim) anims.set(n, anim);
      }
    }
    for (const [sq, w] of Object.entries(want)) {
      if (meshes[sq]) continue;
      const g = makePiece(w.type, w.color);
      g.position.copy(squareAt(sq));
      piecesGroup.add(g);
      meshes[sq] = g;
    }
    dirty = true;
  }
  function drop(sq) {
    const g = meshes[sq];
    if (!g) return;
    piecesGroup.remove(g);
    anims.delete(g);
    delete meshes[sq];
  }

  // ---------- marks ----------
  const marks = new THREE.Group();
  scene.add(marks);
  const plane = new THREE.PlaneGeometry(0.96, 0.96);
  const dotGeo = new THREE.CircleGeometry(0.14, 24);
  const ringGeo = new THREE.RingGeometry(0.34, 0.44, 32);
  function mark(sq, geo, material, y) {
    const m = new THREE.Mesh(geo, material);
    m.rotation.x = -Math.PI / 2;
    m.position.copy(squareAt(sq)).setY(y);
    m.renderOrder = 1;
    marks.add(m);
  }
  function setMarks({ selected = null, targets = [], last = null, check = null } = {}) {
    marks.clear();
    if (last) { mark(last.from, plane, mat.last, 0.004); mark(last.to, plane, mat.last, 0.004); }
    if (check) mark(check, plane, mat.check, 0.006);
    if (selected) mark(selected, plane, mat.selected, 0.008);
    for (const t of targets) mark(t.to, t.capture ? ringGeo : dotGeo, t.capture ? mat.ring : mat.dot, 0.01);
    dirty = true;
  }

  // ---------- camera ----------
  let width = 1, height = 1, dirty = true, running = false, raf = 0, last = 0;
  let baseYaw = 0, yaw = 0, wantYaw = 0, tilt = TILT0, offYaw = 0, offTilt = 0, zoom = 1, turned = false;
  function retarget() {
    wantYaw = baseYaw + offYaw;
    while (wantYaw - yaw > Math.PI) yaw += Math.PI * 2;
    while (yaw - wantYaw > Math.PI) yaw -= Math.PI * 2;
    const now = Math.abs(offYaw) > 0.01 || Math.abs(offTilt) > 0.01 || Math.abs(zoom - 1) > 0.01;
    if (now !== turned) { turned = now; onTurned(turned); }
  }
  /** How far back the camera stands so the whole board (and its frame) fits the stage. */
  function fitDistance() {
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const half = 5.0; // the frame's half-width, plus a little room
    const t = THREE.MathUtils.clamp(TILT0 + offTilt, TILT_MIN, TILT_MAX);
    const across = half / Math.tan(hFov / 2) + half * 0.4;
    const along = (half * (0.55 + 0.45 * Math.sin(t))) / Math.tan(vFov / 2) + half * 0.5;
    return Math.max(across, along);
  }
  function place(k) {
    yaw += (wantYaw - yaw) * k;
    const t = THREE.MathUtils.clamp(TILT0 + offTilt, TILT_MIN, TILT_MAX);
    tilt += (t - tilt) * k;
    const d = fitDistance() * zoom;
    camera.position.set(Math.sin(yaw) * Math.cos(tilt) * d, Math.sin(tilt) * d, Math.cos(yaw) * Math.cos(tilt) * d);
    camera.lookAt(0, -0.2, 0);
    return Math.abs(wantYaw - yaw) > 1e-3 || Math.abs(t - tilt) > 1e-3;
  }
  function resize() {
    const r = stage.getBoundingClientRect();
    width = Math.max(1, r.width);
    height = Math.max(1, r.height);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  resize();
  place(1);

  function setOrientation(colour, instant = false) {
    baseYaw = colour === 'b' ? Math.PI : 0;
    retarget();
    if (instant) place(1);
    dirty = true;
  }
  function resetView() {
    offYaw = 0; offTilt = 0; zoom = 1;
    retarget();
    dirty = true;
  }

  // ---------- input ----------
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
  function pick(e) {
    const r = renderer.domElement.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    // A piece first (its top stands over the square behind it), then the square.
    const hit = ray.intersectObjects(piecesGroup.children, true)[0];
    if (hit) {
      let g = hit.object;
      while (g.parent !== piecesGroup) g = g.parent;
      const sq = Object.keys(meshes).find((s) => meshes[s] === g);
      if (sq) return sq;
    }
    return ray.intersectObjects(squares, false)[0]?.object.userData.square ?? null;
  }
  const el = renderer.domElement;
  const fingers = new Map();
  let press = null, pinch = 0;
  el.addEventListener('pointerdown', (e) => {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { el.setPointerCapture(e.pointerId); } catch { /* gone */ }
    if (fingers.size === 1) press = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    else { press = null; pinch = spread(); }
  });
  const spread = () => { const [a, b] = [...fingers.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  el.addEventListener('pointermove', (e) => {
    const prev = fingers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size >= 2) {
      const s = spread();
      if (pinch && s) zoomBy(pinch / s);
      pinch = s;
      return;
    }
    if (!press || press.id !== e.pointerId) return;
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < TAP_PX) return;
    press.moved = true;
    offYaw -= (dx / width) * Math.PI * 1.2;
    offTilt = THREE.MathUtils.clamp(TILT0 + offTilt + (dy / height) * 1.6, TILT_MIN, TILT_MAX) - TILT0;
    retarget();
    yaw = wantYaw;
    place(1);
    dirty = true;
  });
  const up = (e) => {
    fingers.delete(e.pointerId);
    if (press?.id === e.pointerId && !press.moved && e.type === 'pointerup') {
      const sq = pick(e);
      if (sq) onSquare(sq);
    }
    if (press?.id === e.pointerId) press = null;
    if (fingers.size < 2) pinch = 0;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(e.deltaY > 0 ? 1.08 : 1 / 1.08); }, { passive: false });
  function zoomBy(k) {
    zoom = THREE.MathUtils.clamp(zoom * k, ZOOM_MIN, ZOOM_MAX);
    retarget();
    place(1);
    dirty = true;
  }

  // ---------- drawing ----------
  function frameLoop(now) {
    raf = requestAnimationFrame(frameLoop);
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    for (const [g, a] of anims) {
      a.t += dt;
      const k = Math.min(1, a.t / a.length);
      const ease = 1 - (1 - k) ** 3;
      g.position.lerpVectors(a.from, a.to, ease);
      g.position.y = Math.sin(k * Math.PI) * a.arc;
      if (k >= 1) { g.position.copy(a.to); anims.delete(g); }
      dirty = true;
    }
    if (place(Math.min(1, dt * 9))) dirty = true;
    if (!dirty) return;
    dirty = false;
    renderer.render(scene, camera);
  }

  return {
    kind: '3d',
    setPosition, setMarks, setOrientation, resetView,
    get turned() { return turned; },
    start() { if (running) return; running = true; last = 0; dirty = true; raf = requestAnimationFrame(frameLoop); },
    stop() { running = false; cancelAnimationFrame(raf); },
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
