import * as THREE from '../shared/vendor/three.module.min.js';
import { busAt, flashAt } from './minigames.js';

const color = { paper: 0xffdfaa, gold: 0xf1ba56, teal: 0x64d0b0, blue: 0x497f9a, ink: 0x152e3b, violet: 0x845aa6 };
function group(parent, x = 0, y = 0, z = 0) {
  const item = new THREE.Group();
  parent.add(item);
  item.position.set(x, y, z);
  return item;
}
function part(parent, geometry, tint, x, y, z, input) {
  const object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: tint, roughness: .68 }));
  object.position.set(x, y, z);
  if (input !== undefined) object.userData.input = input;
  parent.add(object);
  return object;
}
const box = (p, w, h, d, c, x = 0, y = 0, z = 0, i) => part(p, new THREE.BoxGeometry(w, h, d), c, x, y, z, i);
function disc(p, r, d, c, x = 0, y = 0, z = 0, i) {
  return part(p, new THREE.CylinderGeometry(r, r, d, 32).rotateX(Math.PI / 2), c, x, y, z, i);
}
function text(p, words, w, h, x, y, z, dark = false) {
  const surface = document.createElement('canvas');
  surface.width = 512;
  surface.height = 128;
  const pen = surface.getContext('2d');
  pen.font = 'bold 79px system-ui';
  pen.fillStyle = dark ? '#142f37' : '#fff6d5';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(words, 256, 66, 490);
  const map = new THREE.CanvasTexture(surface);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true }));
  mesh.position.set(x, y, z);
  p.add(mesh);
  return mesh;
}

function themedQuiz(root, theme) {
  const tints = { book: color.violet, bot: color.blue, stamp: 0xb77039, projector: color.ink,
    umbrella: 0xb7447c, cap: color.gold, bus: color.teal, card: color.violet };
  const tint = tints[theme];
  box(root, 5.7, 2.02, .25, tint);
  box(root, 5.44, 1.68, .16, theme === 'book' || theme === 'stamp' ? color.paper : color.ink, 0, .015, .11);
  if (theme === 'book') {
    box(root, .16, 1.93, .31, 0x473270, -2.58, 0, .19);
    box(root, .15, .52, .06, 0xcc5e5e, 2.25, -.77, .22);
    for (let i = 0; i < 3; i++) box(root, 4.85, .025, .065, 0xbd8d56, .05, -.86 - i * .04, .19);
  } else if (theme === 'bot' || theme === 'projector') {
    disc(root, .10, .08, color.teal, 2.55, .83, .21);
    box(root, 1, .12, .20, tint, 0, -1, .03);
  } else if (theme === 'stamp') {
    box(root, 1.02, .23, .12, tint, -1.84, .98, .15);
    disc(root, .18, .04, 0xb65d53, 2.21, -.61, .21);
  } else {
    disc(root, .16, .08, color.gold, 2.51, .8, .2);
  }
  return () => {};
}

function stageParts(root) {
  const base = box(root, 4.9, .35, 1.8, color.violet, 0, -.84);
  const stand = group(root, 0, -.24, .42);
  box(stand, .56, .96, .46, color.gold);
  box(stand, .93, .19, .60, color.paper, 0, .45);
  const backdrop = group(root, 0, .11, -.55);
  box(backdrop, 4.65, 1.65, .24, color.blue);
  for (const side of [-1, 1]) box(backdrop, .34, 1.72, .35, color.violet, side * 2.14);
  text(backdrop, 'KONVOKESYEN UiTM', 3, .47, 0, .45, .125);
  return [base, stand, backdrop];
}

function equipment(root, index, x, y, z, tint, input) {
  const item = group(root, x, y, z);
  item.userData.input = input;
  if (index === 0) {
    box(item, .86, .21, .60, tint, 0, .10).rotation.z = .18;
    disc(item, .30, .39, tint, 0, -.10);
  } else if (index === 1) {
    part(item, new THREE.CylinderGeometry(.15, .15, .86, 18).rotateZ(Math.PI / 2), tint, 0, 0, 0);
    box(item, .15, .36, .15, color.gold);
  } else {
    disc(item, .26, .1, tint, 0, -.13);
    box(item, .29, .46, .12, tint, 0, .12).rotation.z = .2;
  }
}

function miniScene(root, mini) {
  switch (mini.kind) {
    case 'memory': {
      box(root, 4.9, 1.94, .28, color.ink);
      const lamps = Array.from({ length: 6 }, (_, i) => {
        const x = (i % 3 - 1) * 1.38, y = i < 3 ? .49 : -.49;
        const lamp = disc(root, .39, .20, color.blue, x, y, .26, i);
        text(root, String(i + 1), .45, .35, x, y, .387);
        return lamp;
      });
      return () => {
        const flash = flashAt(mini);
        for (const [i, lamp] of lamps.entries()) {
          lamp.scale.setScalar(flash === i + 1 ? 1.22 : 1);
          lamp.material.emissive.setHex(flash === i + 1 ? color.gold : 0);
        }
      };
    }
    case 'files': {
      box(root, 5.35, 1.91, .23, 0xa97440);
      const lid = group(root, -2.64, 0, .30);
      box(lid, 5.28, 1.86, .12, 0xeeab56, 2.64, 0, 0, 0);
      text(lid, 'FAIL', 2, .62, 2.64, 0, .078, true);
      const attachments = mini.labels.map((words, i) => {
        const x = (i % 2 ? 1 : -1) * 1.14 - .36, y = i < 2 ? .46 : -.41;
        const page = group(root, x, y, .19);
        box(page, 2.03, .68, .08, color.paper, 0, 0, .08, i + 1);
        text(page, words, 1.78, .26, 0, 0, .135, true);
        return page;
      });
      const seal = box(root, .91, .75, .32, 0xa9504d, 2.12, -.31, .23, 5);
      const lulus = text(root, 'LULUS', .8, .30, 2.12, -.31, .41);
      const grip = disc(root, .16, .17, color.gold, 2.12, .20, .40, 5);
      return () => {
        lid.rotation.y += ((mini.open ? -2.5 : 0) - lid.rotation.y) * .28;
        seal.visible = lulus.visible = grip.visible = !!mini.open;
        attachments.forEach((page, i) => {
          page.visible = !!mini.open;
          page.position.z = mini.selected.has(i) ? .49 : .19;
        });
      };
    }
    case 'focus': {
      box(root, 3.82, 1.63, .21, color.blue, -.85);
      box(root, 3.57, 1.4, .08, color.ink, -.85, 0, .15);
      disc(root, .57, .32, color.teal, 1.87, 0, .2, 1);
      const dial = group(root, 1.87, 0, .41);
      box(dial, .072, .44, .08, color.paper, 0, .24);
      return () => { dial.rotation.z = -mini.focus * .47; };
    }
    case 'wind': {
      const canopy = group(root, -.35, .29);
      for (let i = 0; i < 8; i++) part(canopy,
        new THREE.SphereGeometry(1.04, 6, 9, i * Math.PI / 4, Math.PI / 4, 0, 1.28),
        i % 2 ? 0xc24c97 : 0xf0939c, 0, -.18, -.14);
      box(root, .1, 1.35, .11, color.paper, -.35, -.32);
      const ribbon = group(root, .92, .64, .61);
      box(ribbon, .85, .16, .09, color.gold, .30, 0);
      return () => {
        canopy.rotation.y = mini.rotation;
        ribbon.rotation.z = (mini.direction === 1 ? 0 : Math.PI) + .17 * Math.sin(mini.elapsed / 95);
      };
    }
    case 'silhouette': {
      box(root, 4.8, .65, .10, color.blue, 0, .61);
      equipment(root, mini.target, 0, .6, .15, color.ink);
      [color.violet, color.paper, color.gold].forEach((tint, i) => equipment(root, i, (i - 1) * 1.6, -.54, .2, tint, i));
      return () => {};
    }
    case 'stage': {
      const stage = stageParts(root);
      root.rotation.x = .10;
      return () => { stage.forEach((item, i) => { item.visible = mini.step > i; }); };
    }
    case 'balance': {
      box(root, 2.75, .26, .55, color.blue, 0, -.80);
      const hat = group(root, 0, .35, .1);
      equipment(hat, 0, 0, 0, 0, color.gold);
      return () => { hat.rotation.z = -mini.tilt; hat.position.x = mini.tilt * 1.18; };
    }
    case 'bell': {
      box(root, 5.04, .29, .47, color.blue, 0, -.57);
      const xs = mini.stops.map((_, i) => -2.12 + i * (4.24 / (mini.stops.length - 1)));
      mini.stops.forEach((stop, i) => {
        box(root, .07, .82, .12, color.teal, xs[i], .05, -.14);
        text(root, stop, 1.48, .25, xs[i], .55, .20);
      });
      disc(root, .24, .13, color.gold, 0, .94, .26, 0);
      text(root, '♪', .27, .27, 0, .94, .34, true);
      const bus = group(root, 0, -.21, .14);
      box(bus, .87, .42, .35, color.gold);
      box(bus, .74, .13, .12, color.ink, 0, .10, .18);
      for (const x of [-.28, .28]) disc(bus, .108, .09, color.ink, x, -.22, .16);
      return () => {
        const { stop, fraction } = busAt(mini);
        const from = xs[(stop + xs.length - 1) % xs.length];
        bus.position.x = THREE.MathUtils.lerp(from, xs[stop], fraction);
      };
    }
    case 'badge': {
      const cards = mini.cards.map((info, i) => {
        const slot = group(root, (i - 1.5) * 1.43, 0, .14);
        box(slot, 1.28, 1.5, .15, color.violet, 0, 0, 0, i);
        text(slot, String(i + 1), .44, .56, 0, 0, .10);
        const back = group(slot);
        back.rotation.y = Math.PI;
        box(back, 1.17, 1.35, .14, color.paper, 0, 0, .045, i);
        const [code, symbol] = info.split(' ');
        text(back, code, 1.03, .30, 0, .28, .125, true);
        text(back, symbol, .68, .50, 0, -.23, .125, true);
        return slot;
      });
      return () => {
        cards.forEach((card, i) => {
          card.rotation.y += ((mini.flipped.has(i) ? Math.PI : 0) - card.rotation.y) * .24;
          card.position.z = mini.selected === i ? .37 : .14;
        });
      };
    }
    default:
      return () => {};
  }
}

export function makeChallengeView(host, { theme, mini, finale, input }) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-3, 3, 1.18, -1.18, .1, 30);
  camera.position.z = 8;
  scene.add(new THREE.HemisphereLight(0xfff4d9, 0x7898b5, 2.55));
  const light = new THREE.DirectionalLight(0xffead1, 2.45);
  light.position.set(-3, 5, 7);
  scene.add(light);
  const root = group(scene);
  let animate;
  if (finale) {
    const parts = stageParts(root);
    root.rotation.x = .12;
    animate = elapsed => parts.forEach((item, i) => item.scale.setScalar(
      THREE.MathUtils.clamp((elapsed - i * 260) / 380, 0, 1)));
  } else animate = mini ? miniScene(root, mini) : themedQuiz(root, theme);

  const ray = new THREE.Raycaster();
  let grip;
  let dragged = false;
  function pick(event) {
    if (!input || dragged) return;
    event.stopPropagation();
    const rect = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera({ x: 2 * (event.clientX - rect.left) / rect.width - 1, y: 1 - 2 * (event.clientY - rect.top) / rect.height }, camera);
    for (const hit of ray.intersectObject(root, true)) {
      let target;
      let visible = true;
      for (let item = hit.object; item !== root; item = item.parent) {
        if (!item.visible) visible = false;
        target ??= item.userData.input;
      }
      if (visible && target !== undefined) {
        input(target);
        return;
      }
    }
  }
  const canvas = renderer.domElement;
  canvas.addEventListener('click', pick);
  if (mini?.kind === 'focus') {
    canvas.addEventListener('pointerdown', event => {
      dragged = false;
      if (event.offsetX < canvas.clientWidth * .62) return;
      grip = event.clientX;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (grip === undefined || Math.abs(event.clientX - grip) < 9) return;
      dragged = true;
      input(event.clientX > grip ? 1 : 0);
      grip = event.clientX;
    });
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { grip = undefined; });
  }
  let elapsed = 0;
  function draw(now = elapsed) {
    elapsed = now;
    animate(now);
    renderer.render(scene, camera);
  }
  const resize = new ResizeObserver(() => {
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    draw();
  });
  resize.observe(host);
  return {
    draw,
    dispose() {
      resize.disconnect();
      scene.traverse(object => {
        object.geometry?.dispose();
        object.material?.map?.dispose();
        object.material?.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
