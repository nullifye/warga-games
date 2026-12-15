// Dam Haji's board in 3D (Three.js, shared/vendor/): a wooden board in a raised dark frame, turned
// wooden pieces that hop square to square, and the haji as two of the same pieces stacked. The same calls as the flat board in js/papan.js (which stands in where WebGL
// can't run), plus start/stop and the view:
//
//   const board = createScene(stage, { onTap(square), topInset(), bottomInset(), view, onViewChange, controls })
//   board.render(state) · board.mark({ movable, selected, targets, trail, last, cursor })
//   await board.hop(from, to, cap) · await board.settle(move, promoted)
//   board.start() / stop()  draw only while the game screen shows
//   board.toggleView()      3D (tilted, from your side) or Atas (straight down); resetView()
//
// The picture is only redrawn when something changes, and its shadows only when a piece moves; the
// glow on the pieces you may move pulses at 30 frames a second, not 60, and nothing is drawn while
// the page is hidden. The AI thinks in a worker (js/ai-worker.js), so drawing never waits for it.
import * as THREE from '../../shared/vendor/three.module.min.js';

// A weaker phone (little memory or few cores, where the browser says): a smaller shadow map and
// board texture, and at most 1.5× the screen's pixels.
const LOW = (navigator.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4;
const FRAME = 0.8; // the frame's width, in squares
const RIM = 0.14; // how far the frame stands above the squares
const BASE = 0.55; // the board's thickness under the squares
const DISC_R = 0.405;
const DISC_H = 0.15;
const LIFT = 0.24; // how high the chosen piece floats
const ELEVATION = { '3d': 0.86, atas: Math.PI / 2 - 0.002 }; // the camera's angle above the board
const EL_MIN = 0.5, EL_MAX = Math.PI / 2 - 0.002;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}
function texture(c, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Wavy grain lines across a canvas area, seamless left to right (as in Congkak). */
function grain(g, w, h, dark, light, lines) {
  for (let i = 0; i < lines; i++) {
    const y0 = Math.random() * h, amp = h * (0.005 + Math.random() * 0.02), k = 1 + Math.floor(Math.random() * 3), ph = Math.random() * 6.3;
    g.strokeStyle = Math.random() < 0.65 ? dark : light;
    g.globalAlpha = 0.05 + Math.random() * 0.12;
    g.lineWidth = Math.max(0.6, (h / 260) * (0.5 + Math.random() * 2.2));
    for (const dy of [-h, 0, h]) {
      g.beginPath();
      for (let x = 0; x <= w; x += Math.max(2, w / 64)) {
        const y = y0 + dy + Math.sin((x / w) * Math.PI * 2 * k + ph) * amp;
        if (x) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

/** Plain grained wood, repeating: the frame and the board's sides, or a piece. */
function woodTexture(base, dark, light, w = 512, h = 128, lines = 120) {
  const [c, g] = canvas(w, h);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  grain(g, w, h, dark, light, lines);
  return texture(c);
}

/**
 * The board's top: the squares inside the frame, pale and dark, each with its own grain (the
 * dark ones across the pale ones, as if inlaid), and a fine brass-coloured line round them.
 */
function boardTexture(n) {
  const S = LOW ? 1024 : 2048;
  const k = S / (n + 2 * FRAME);
  const [c, g] = canvas(S, S);
  g.fillStyle = '#4b2b18';
  g.fillRect(0, 0, S, S);
  for (let r = 0; r < n; r++) {
    for (let col = 0; col < n; col++) {
      const dark = (r + col) % 2 === 1;
      const x0 = (FRAME + col) * k, y0 = (FRAME + r) * k;
      g.save();
      g.beginPath();
      g.rect(x0, y0, k + 0.5, k + 0.5);
      g.clip();
      g.fillStyle = dark ? '#62341b' : '#d4ac72';
      g.fillRect(x0, y0, k + 1, k + 1);
      g.translate(x0, y0);
      if (dark) { g.translate(k, 0); g.rotate(Math.PI / 2); }
      grain(g, k, k, dark ? '#2e1407' : '#9a6a36', dark ? '#8c5530' : '#efd4a2', 18);
      g.restore();
    }
  }
  // A faint line between squares, and the inlay round them.
  g.strokeStyle = 'rgba(40, 20, 5, 0.25)';
  g.lineWidth = Math.max(1, k * 0.012);
  for (let i = 1; i < n; i++) {
    g.beginPath();
    g.moveTo((FRAME + i) * k, FRAME * k); g.lineTo((FRAME + i) * k, (FRAME + n) * k);
    g.moveTo(FRAME * k, (FRAME + i) * k); g.lineTo((FRAME + n) * k, (FRAME + i) * k);
    g.stroke();
  }
  g.strokeStyle = '#c9984f';
  g.lineWidth = k * 0.05;
  g.strokeRect(FRAME * k - k * 0.07, FRAME * k - k * 0.07, n * k + k * 0.14, n * k + k * 0.14);
  return texture(c, false);
}

/** A soft room for reflections: warm light above, dark below, two round glows (as in Congkak). */
function environment(renderer) {
  const room = new THREE.Scene();
  const [c, g] = canvas(16, 256);
  const sky = g.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, '#fff7ea');
  sky.addColorStop(0.5, '#b49a86');
  sky.addColorStop(1, '#3b2a22');
  g.fillStyle = sky;
  g.fillRect(0, 0, 16, 256);
  room.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ map: texture(c, false), side: THREE.BackSide })));
  const [gc, gg] = canvas(128, 128);
  const glow = gg.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, 'rgba(255, 255, 255, 1)');
  glow.addColorStop(0.45, 'rgba(255, 255, 255, 0.45)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  gg.fillStyle = glow;
  gg.fillRect(0, 0, 128, 128);
  const glowTex = texture(gc, false);
  for (const [x, y, z, size, power] of [[-6, 9, 4, 12, 3.2], [7, 6, -5, 9, 2]]) {
    const light = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({
      map: glowTex, color: new THREE.Color(power, power * 0.94, power * 0.86), transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    light.position.set(x, y, z);
    light.lookAt(0, 0, 0);
    room.add(light);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(room, 0.04).texture;
  pmrem.dispose();
  return env;
}

/**
 * A turned piece: rounded edge, a flat top with a groove and a shallow dish inside it. Kept light
 * (32 sides, 10 points round the edge: about 580 triangles; 30 pieces a side on 12×12), since a
 * piece is small on a phone's screen and the extra sides wouldn't show.
 */
function discGeometry() {
  const H = DISC_H, R = DISC_R;
  const pts = [
    [0, 0], [R - 0.05, 0], [R - 0.012, 0.025], [R, 0.072], [R - 0.014, 0.122],
    [R - 0.06, H], [R - 0.1, H], [R - 0.115, H - 0.016], [R - 0.13, H], [0, H - 0.012],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 32);
}

export function createScene(stage, {
  onTap, topInset = () => 0, bottomInset = () => 0, view: savedView = null, onViewChange = () => {}, controls = stage,
}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // The shadows are drawn again only when a piece moves (see shadowsDirty), not for the pulsing
  // glow or a turn of the camera: that halves the work while the board waits for your move.
  renderer.shadowMap.autoUpdate = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.domElement.className = 'dh-canvas';
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.environment = environment(renderer);
  scene.environmentIntensity = 0.6;
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xfff4e2, 0x5b4030, 0.55));
  const sun = new THREE.DirectionalLight(0xffe7c4, 2);
  sun.position.set(-5, 14, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xcfe0ff, 0.45);
  fill.position.set(6, 5, -7);
  scene.add(fill);
  // No table: the board stands on the page's own background, with its shadow.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.ShadowMaterial({ opacity: 0.26 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -BASE - 0.002;
  floor.receiveShadow = true;
  scene.add(floor);

  // ---------- materials ----------
  const frameTex = woodTexture('#4b2b18', '#26130a', '#74482a');
  const frameMat = new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.48, metalness: 0 });
  const lightWood = woodTexture('#e8cfa0', '#a87b48', '#fbeccc', 256, 64, 44);
  const darkWood = woodTexture('#3b2218', '#160904', '#6e4634', 256, 64, 40);
  const pieceMat = {
    1: new THREE.MeshStandardMaterial({ map: lightWood, roughness: 0.36 }),
    [-1]: new THREE.MeshStandardMaterial({ map: darkWood, roughness: 0.32 }),
  };
  const discGeo = discGeometry();

  // ---------- the board ----------
  let n = 0;
  let boardGroup = null;
  function buildBoard(size) {
    if (boardGroup) {
      scene.remove(boardGroup);
      boardGroup.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.userData.ownMap) o.material[2].map.dispose(); } });
    }
    n = size;
    const T = n + 2 * FRAME;
    boardGroup = new THREE.Group();
    const topMat = new THREE.MeshStandardMaterial({ map: boardTexture(n), roughness: 0.45 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(T, BASE, T), [frameMat, frameMat, topMat, frameMat, frameMat, frameMat]);
    base.userData.ownMap = true;
    base.position.y = -BASE / 2;
    base.receiveShadow = true;
    base.castShadow = true;
    boardGroup.add(base);
    // The raised frame: four bars round the squares.
    const e = n / 2 + FRAME / 2;
    for (const [w, d, x, z] of [[T, FRAME, 0, -e], [T, FRAME, 0, e], [FRAME, n, -e, 0], [FRAME, n, e, 0]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, RIM, d), frameMat);
      bar.position.set(x, RIM / 2, z);
      bar.castShadow = true;
      bar.receiveShadow = true;
      boardGroup.add(bar);
    }
    scene.add(boardGroup);
    const s = T / 2 + 1.5;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 50 });
    sun.shadow.camera.updateProjectionMatrix();
    refit = true;
    shadowsDirty = true;
  }
  const at = (sq, v = new THREE.Vector3()) => v.set((sq % n) - n / 2 + 0.5, 0, Math.floor(sq / n) - n / 2 + 0.5);

  // ---------- pieces ----------
  const piecesGroup = new THREE.Group();
  scene.add(piecesGroup);
  const pieces = new Map(); // square → group

  /** A haji: a second piece of the same wood stacked on the first (in `crown`, so it can drop on). */
  function addCrown(p) {
    const crown = new THREE.Group();
    const disc = new THREE.Mesh(discGeo, p.userData.mat);
    disc.position.y = DISC_H;
    disc.rotation.y = Math.random() * Math.PI * 2;
    disc.castShadow = true;
    disc.receiveShadow = true;
    crown.add(disc);
    p.add(crown);
    p.userData.crown = crown;
    return crown;
  }

  function makePiece(v, sq) {
    const p = new THREE.Group();
    p.userData = { sq, side: Math.sign(v), lift: 0, hopping: false, mat: pieceMat[Math.sign(v)] };
    const disc = new THREE.Mesh(discGeo, p.userData.mat);
    disc.castShadow = true;
    disc.receiveShadow = true;
    // Each piece turned a little differently, so the grain doesn't line up across the board.
    disc.rotation.y = Math.random() * Math.PI * 2;
    p.add(disc);
    if (Math.abs(v) === 2) addCrown(p);
    at(sq, p.position);
    return p;
  }

  /** A captured piece turns see-through until the move ends (its own copy of the material). */
  function setTaken(p) {
    if (p.userData.taken) return;
    p.userData.taken = true;
    const m = p.userData.mat.clone();
    m.transparent = true;
    m.opacity = 0.42;
    m.depthWrite = false;
    p.userData.takenMat = m;
    p.traverse((o) => { if (o.isMesh && o.material === p.userData.mat) { o.material = m; o.castShadow = false; } });
    shadowsDirty = true;
  }

  // ---------- marks ----------
  function pool(make) {
    const list = [];
    return {
      use(i) {
        while (list.length <= i) { const m = make(); scene.add(m); list.push(m); }
        list[i].visible = true;
        return list[i];
      },
      hideFrom(i) { for (let k = i; k < list.length; k++) list[k].visible = false; },
    };
  }
  // The marks glow: not tone-mapped, so they stay bright on the wood.
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffc93c, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
  const selMat = new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 1, depthWrite: false, toneMapped: false });
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
  const lastMat = new THREE.MeshBasicMaterial({ color: 0xffd666, transparent: true, opacity: 0.3, depthWrite: false });
  const trailMat = new THREE.MeshBasicMaterial({ color: 0xffd666, transparent: true, opacity: 0.5, depthWrite: false });
  const cursorMat = new THREE.MeshBasicMaterial({ color: 0x4fc3f7, depthWrite: false });
  const ringGeo = new THREE.TorusGeometry(0.455, 0.045, 8, 48);
  const dotGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.025, 32);
  const tintGeo = new THREE.PlaneGeometry(1, 1);
  // RingGeometry with 4 sides, turned 45°: a square outline (corners at the radius).
  const cursorGeo = new THREE.RingGeometry(0.43 * Math.SQRT2, 0.49 * Math.SQRT2, 4, 1, Math.PI / 4);
  const flat = (geo, mat, y) => () => {
    const m = new THREE.Mesh(geo, mat);
    if (geo !== dotGeo) m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.renderOrder = 1;
    return m;
  };
  const rings = pool(() => { const m = flat(ringGeo, glowMat, 0.02)(); m.rotation.x = Math.PI / 2; return m; });
  const selRing = flat(ringGeo, selMat, 0.022)();
  selRing.rotation.x = Math.PI / 2;
  scene.add(selRing);
  const dots = pool(flat(dotGeo, dotMat, 0.02));
  const lastTints = pool(flat(tintGeo, lastMat, 0.004));
  const trailTints = pool(flat(tintGeo, trailMat, 0.006));
  const cursor = flat(cursorGeo, cursorMat, 0.008)();
  scene.add(cursor);
  let pulsing = false;
  let targetSet = new Set();

  function mark({ movable = [], selected = -1, targets = [], trail = [], last = [], cursor: cur = -1 } = {}) {
    if (!n) return;
    const v = new THREE.Vector3();
    movable.forEach((sq, i) => rings.use(i).position.set(...at(sq, v).setY(0.02).toArray()));
    rings.hideFrom(movable.length);
    selRing.visible = selected >= 0;
    if (selected >= 0) selRing.position.copy(at(selected, v)).setY(0.022);
    targets.forEach((sq, i) => dots.use(i).position.copy(at(sq, v)).setY(0.02));
    dots.hideFrom(targets.length);
    last.forEach((sq, i) => lastTints.use(i).position.copy(at(sq, v)).setY(0.004));
    lastTints.hideFrom(last.length);
    trail.forEach((sq, i) => trailTints.use(i).position.copy(at(sq, v)).setY(0.006));
    trailTints.hideFrom(trail.length);
    cursor.visible = cur >= 0;
    if (cur >= 0) cursor.position.copy(at(cur, v)).setY(0.008);
    for (const [sq, p] of pieces) if (!p.userData.hopping) p.userData.lift = sq === selected ? LIFT : 0;
    targetSet = new Set(targets);
    pulsing = movable.length > 0 || targets.length > 0;
    dirty = true;
  }

  // ---------- tweens and the render loop ----------
  const tweens = new Set();
  let generation = 0, running = false, raf = 0, last = 0, dirty = true, refit = true, pulse = 0, lastPulse = 0;
  let shadowsDirty = true; // a piece has moved since the shadows were last drawn
  /** Calls `fn(t)` for t 0→1 over `seconds`; resolves true when done, false when cut off. */
  function tween(seconds, fn) {
    if (seconds <= 0 || !running) { fn(1); dirty = shadowsDirty = true; return Promise.resolve(true); }
    const gen = generation;
    return new Promise((resolve) => tweens.add({ t: 0, d: seconds, fn, resolve, gen }));
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    for (const tw of [...tweens]) {
      if (tw.gen !== generation) { tweens.delete(tw); tw.resolve(false); continue; }
      tw.t = Math.min(1, tw.t + dt / tw.d);
      tw.fn(tw.t);
      dirty = true;
      shadowsDirty = true;
      if (tw.t >= 1) { tweens.delete(tw); tw.resolve(true); }
    }
    // The chosen piece floats up; the others settle back.
    const k = 1 - Math.exp(-dt * 14);
    for (const p of pieces.values()) {
      if (p.userData.hopping) continue;
      const want = p.userData.lift;
      if (Math.abs(p.position.y - want) > 0.0005) { p.position.y = lerp(p.position.y, want, k); dirty = shadowsDirty = true; }
      else if (p.position.y !== want) { p.position.y = want; dirty = shadowsDirty = true; }
    }
    if (refit) { refit = false; fitCamera(); }
    if (aim(dt)) dirty = true;
    if (pulsing && now - lastPulse > 33) {
      pulse += (now - (lastPulse || now)) / 1000;
      lastPulse = now;
      glowMat.opacity = 0.75 + 0.25 * Math.sin(pulse * 4);
      const s = 0.85 + 0.15 * Math.sin(pulse * 5);
      dotMat.opacity = 0.8 + 0.2 * Math.sin(pulse * 5);
      for (const d of scene.children) if (d.geometry === dotGeo) d.scale.set(s, 1, s);
      dirty = true;
    }
    if (dirty) {
      dirty = false;
      if (shadowsDirty) { shadowsDirty = false; renderer.shadowMap.needsUpdate = true; }
      renderer.render(scene, camera);
    }
  }

  // ---------- the camera ----------
  let mode = savedView?.mode === 'atas' ? 'atas' : '3d';
  let yaw = Number(savedView?.yaw) || 0, pitch = Number(savedView?.pitch) || 0;
  let width = 1, height = 1;
  const dirV = new THREE.Vector3();
  function dir() {
    const el = THREE.MathUtils.clamp(ELEVATION[mode] + pitch, EL_MIN, EL_MAX);
    return dirV.set(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el));
  }
  const probe = new THREE.PerspectiveCamera();
  const pv = new THREE.Vector3();
  const fit = { pos: new THREE.Vector3(0, 20, 12), look: new THREE.Vector3() };
  const camPos = new THREE.Vector3(0, 20, 12), camLook = new THREE.Vector3();
  let snap = true;
  function outline() {
    const e = n / 2 + FRAME, pts = [];
    for (const x of [-e, e]) for (const z of [-e, e]) for (const y of [-BASE, RIM]) pts.push(new THREE.Vector3(x, y, z));
    // Room for a lifted or hopping piece over the far and near rows.
    for (const x of [-n / 2, n / 2]) for (const z of [-n / 2, n / 2]) pts.push(new THREE.Vector3(x, 0.6, z));
    return pts;
  }
  function extent(look, dist, pts) {
    probe.position.copy(look).addScaledVector(dir(), dist);
    probe.lookAt(look);
    probe.updateMatrixWorld();
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of pts) {
      pv.copy(p).project(probe);
      x0 = Math.min(x0, pv.x); x1 = Math.max(x1, pv.x); y0 = Math.min(y0, pv.y); y1 = Math.max(y1, pv.y);
    }
    return { x0, x1, y0, y1 };
  }
  /**
   * The whole board as big as fits between the status line and the tallies, centred there. The
   * view is shifted down by the difference (setViewOffset), so the fitting is done centred.
   */
  function fitCamera() {
    if (!n) return;
    const top = Math.max(0, topInset()), bottom = Math.max(0, bottomInset());
    const shift = (top - bottom) / 2;
    camera.setViewOffset(width, height, 0, -shift, width, height);
    camera.updateProjectionMatrix();
    probe.fov = camera.fov;
    probe.aspect = camera.aspect;
    probe.near = camera.near;
    probe.far = camera.far;
    probe.updateProjectionMatrix();
    const halfX = 1 - 24 / width;
    const halfY = Math.max(0.2, ((height - top - bottom) / height) * 0.97);
    const pts = outline();
    const look = new THREE.Vector3();
    let dist = 30;
    for (let pass = 0; pass < 3; pass++) {
      let lo = 2, hi = 150;
      for (let i = 0; i < 26; i++) {
        const mid = (lo + hi) / 2, e = extent(look, mid, pts);
        if ((e.x1 - e.x0) / 2 < halfX && (e.y1 - e.y0) / 2 < halfY) hi = mid; else lo = mid;
      }
      dist = hi;
      const e = extent(look, dist, pts);
      const vt = Math.tan(THREE.MathUtils.degToRad(probe.fov) / 2);
      const right = new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 1);
      look.addScaledVector(right, ((e.x0 + e.x1) / 2) * vt * probe.aspect * dist).addScaledVector(up, ((e.y0 + e.y1) / 2) * vt * dist);
    }
    fit.look.copy(look);
    fit.pos.copy(look).addScaledVector(dir(), dist);
  }
  /** Eases the camera to the fitted view; returns whether it moved. */
  function aim(dt) {
    const k = snap || reduced() ? 1 : 1 - Math.exp(-dt * 6);
    snap = false;
    const moved = camPos.distanceToSquared(fit.pos) > 1e-6 || camLook.distanceToSquared(fit.look) > 1e-6;
    camPos.lerp(fit.pos, k);
    camLook.lerp(fit.look, k);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    return moved;
  }
  const turned = () => Math.abs(yaw) > 0.01 || Math.abs(pitch) > 0.01;
  function viewChanged() {
    refit = true;
    dirty = true;
    viewBtn.classList.toggle('turned', turned());
    viewLabel.textContent = mode === '3d' ? '3D' : 'Atas';
    viewBtn.setAttribute('aria-label', turned() ? 'Pandangan asal' : mode === '3d' ? 'Paparan dari atas' : 'Paparan 3D');
    onViewChange({ mode, yaw, pitch });
  }
  function turnView(dYaw, dPitch) {
    yaw = (yaw + dYaw) % (Math.PI * 2);
    pitch = THREE.MathUtils.clamp(pitch + dPitch, EL_MIN - ELEVATION[mode], EL_MAX - ELEVATION[mode]);
    viewChanged();
  }
  function resetView() { yaw = 0; pitch = 0; viewChanged(); }
  function toggleView() { mode = mode === '3d' ? 'atas' : '3d'; yaw = 0; pitch = 0; viewChanged(); }

  function resize() {
    const r = stage.getBoundingClientRect();
    width = Math.max(1, r.width);
    height = Math.max(1, r.height);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    fitCamera();
    dirty = true;
  }
  const ro = new ResizeObserver(() => { resize(); if (running) snap = true; });
  ro.observe(stage);

  // ---------- input ----------
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPoint = new THREE.Vector3();
  function tapAt(e) {
    const r = renderer.domElement.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    let square = -1;
    if (ray.ray.intersectPlane(plane, hitPoint)) {
      const c = Math.floor(hitPoint.x + n / 2), row = Math.floor(hitPoint.z + n / 2);
      if (row >= 0 && row < n && c >= 0 && c < n) square = row * n + c;
    }
    // A dotted square wins (in the tilted view a piece in front can cover its edge); then a
    // piece (its top stands above its square); then the square under the finger.
    if (targetSet.has(square)) return onTap(square);
    for (const hit of ray.intersectObjects(piecesGroup.children, true)) {
      let o = hit.object;
      while (o && o.userData.sq == null) o = o.parent;
      if (o && !o.userData.taken) return onTap(o.userData.sq);
    }
    if (square >= 0) onTap(square);
  }
  /** Where square `sq` is on the screen (client px), for the browser tests. */
  function screenOf(sq) {
    const r = renderer.domElement.getBoundingClientRect();
    const p = at(sq).setY(0.02).project(camera);
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }
  // A drag turns the view: sideways round the board, up and down tilts it. A tap picks a square.
  const canvasEl = renderer.domElement;
  let drag = null;
  canvasEl.addEventListener('pointerdown', (e) => {
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    try { canvasEl.setPointerCapture(e.pointerId); } catch { /* already gone */ }
  });
  canvasEl.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 10) return;
    drag.moved = true;
    turnView(-dx * 0.007, dy * 0.005);
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  canvasEl.addEventListener('pointerup', (e) => {
    const d = drag;
    drag = null;
    if (d && d.id === e.pointerId && !d.moved) tapAt(e);
  });
  canvasEl.addEventListener('pointercancel', () => { drag = null; });

  // 3D / Atas; once the view is turned by a swipe, ↺ puts it back first.
  const viewBtn = document.createElement('button');
  viewBtn.type = 'button';
  viewBtn.className = 'icon-btn dh-view';
  viewBtn.innerHTML = '<span></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const viewLabel = viewBtn.querySelector('span');
  viewBtn.addEventListener('click', () => (turned() ? resetView() : toggleView()));
  controls.append(viewBtn);
  viewChanged();

  document.addEventListener('visibilitychange', () => {
    if (!running) return;
    cancelAnimationFrame(raf);
    if (!document.hidden) { last = 0; dirty = true; raf = requestAnimationFrame(frame); }
  });

  // ---------- moves ----------

  /** One step of a move: the piece hops in an arc from `from` to `to`; the piece on `cap` is taken. */
  async function hop(from, to, cap = -1) {
    const p = pieces.get(from);
    if (!p) return;
    pieces.delete(from);
    pieces.set(to, p);
    p.userData.sq = to;
    const a = at(from), b = at(to);
    const dist = Math.abs(b.x - a.x);
    const y0 = p.position.y;
    p.userData.hopping = true;
    p.userData.lift = 0;
    const high = 0.28 + 0.06 * dist;
    await tween(reduced() ? 0 : 0.17 + 0.045 * dist, (t) => {
      const e = easeInOut(t);
      p.position.set(lerp(a.x, b.x, e), lerp(y0, 0, e) + Math.sin(Math.PI * e) * high, lerp(a.z, b.z, e));
    });
    p.position.set(b.x, 0, b.z);
    p.userData.hopping = false;
    const taken = pieces.get(cap);
    if (taken) setTaken(taken);
    dirty = shadowsDirty = true;
  }

  /** The move is over: taken pieces sink and fade out; on a man on the far row a second piece drops. */
  async function settle(move, promoted) {
    const gone = move.caps.map((c) => pieces.get(c)).filter(Boolean);
    for (const c of move.caps) pieces.delete(c);
    for (const g of gone) setTaken(g);
    let crown = null;
    if (promoted) {
      const p = pieces.get(move.path[move.path.length - 1]);
      if (p && !p.userData.crown) { crown = addCrown(p); crown.position.y = 0.7; }
    }
    if (gone.length || crown) {
      await tween(reduced() ? 0 : crown ? 0.45 : 0.32, (t) => {
        for (const g of gone) {
          g.scale.setScalar(1 - 0.45 * t);
          g.position.y = -0.12 * t;
          g.userData.takenMat.opacity = 0.42 * (1 - t);
        }
        // The second piece falls onto the first, with a small bounce at the end.
        if (crown) crown.position.y = t < 0.75 ? 0.7 * (1 - (t / 0.75) ** 2) : Math.sin(((t - 0.75) / 0.25) * Math.PI) * 0.035;
      });
    }
    if (crown) crown.position.y = 0;
    for (const g of gone) { piecesGroup.remove(g); g.userData.takenMat.dispose(); }
    dirty = shadowsDirty = true;
  }

  /** The board as `state` has it, at once (a new game, or one resumed). */
  function render(state) {
    generation++;
    for (const tw of tweens) tw.resolve(false);
    tweens.clear();
    if (state.n !== n) buildBoard(state.n);
    for (const p of pieces.values()) { piecesGroup.remove(p); p.userData.takenMat?.dispose(); }
    pieces.clear();
    state.board.forEach((v, sq) => {
      if (!v) return;
      const p = makePiece(v, sq);
      pieces.set(sq, p);
      piecesGroup.add(p);
    });
    mark({});
    refit = true;
    snap = true;
    dirty = shadowsDirty = true;
  }

  return {
    render,
    mark,
    hop,
    settle,
    /** Starts or stops drawing (only while the game screen shows). */
    start() {
      if (running) return;
      running = true;
      last = 0;
      resize();
      snap = true;
      dirty = shadowsDirty = true;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
      // Anything still moving jumps to its end.
      for (const tw of [...tweens]) { tw.fn(1); tw.resolve(true); }
      tweens.clear();
    },
    /** The space over the scene changed (the status line wrapped, say). */
    refit() { refit = true; dirty = true; },
    toggleView,
    resetView,
    turnView,
    screenOf,
    /** Pieces on the board, and how many of them are see-through (for the browser tests). */
    pieceCount: () => ({ shown: piecesGroup.children.length, mapped: pieces.size, taken: piecesGroup.children.filter((p) => p.userData.taken).length, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  };
}
