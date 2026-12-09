// Cantum: drawing. The mat, the torn pieces of campus map with their tabs and sockets, the
// student, the card and the door, and a few effects. Everything is drawn in code; no images.
import { P, PLAYER, DIRS, joins, pieceAt, edgeOf, knobAt, lamps, updrafts, LAMP, GHOST, ghostsAwake } from './puzzle.js';

const KNOB = 0.85; // tab radius, in tiles
const KNOB_IN = 0.5; // how far the circle's centre sits past the edge

export function createFx() {
  return { texts: [], sparks: [], shake: 0, turns: new Map() };
}

export function say(fx, x, y, text, color = '#fff') {
  fx.texts.push({ x, y, text, color, t: 0 });
}

export function burst(fx, x, y, color, n = 16) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = 2 + Math.random() * 5;
    fx.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, t: 0, life: 0.6 + Math.random() * 0.4, color });
  }
}

/**
 * Where the mat sits on the canvas: tile size and origin, fitted between the HUD at the top and
 * the buttons at the bottom (view.top / view.bottom), with room round the edge for tabs.
 */
export function layout(view, s) {
  const pad = 1.4;
  const wTiles = s.cols * P + pad * 2;
  const hTiles = s.rows * P + pad * 2;
  const availH = Math.max(80, view.h - view.top - view.bottom);
  const ts = Math.max(4, Math.floor(Math.min((view.w - 8) / wTiles, availH / hTiles) * 4) / 4);
  const ox = Math.round((view.w - s.cols * P * ts) / 2);
  const oy = Math.round(view.top + (availH - s.rows * P * ts) / 2);
  return { ts, ox, oy };
}

/** The outline of a piece, with its tabs out and sockets in, at (x, y) in px. */
function piecePath(p, x, y, ts) {
  const edges = p.edges;
  const L = P * ts;
  const path = new Path2D();
  const corners = [[x, y], [x + L, y], [x + L, y + L], [x, y + L]];
  path.moveTo(x, y);
  for (let d = 0; d < 4; d++) {
    const [ax, ay] = corners[d];
    const [bx, by] = corners[(d + 1) % 4];
    const type = edges[d];
    if (type !== 'f') {
      const ux = (bx - ax) / L;
      const uy = (by - ay) / L;
      // Outward normal of this edge (the outline runs clockwise).
      const nx = DIRS[d][0];
      const ny = DIRS[d][1];
      const sign = type === 't' ? 1 : -1;
      const r = KNOB * ts;
      const dc = KNOB_IN * ts;
      const h = Math.sqrt(r * r - dc * dc);
      const mx = ax + ux * knobAt(p, d) * ts;
      const my = ay + uy * knobAt(p, d) * ts;
      const cx = mx + nx * dc * sign;
      const cy = my + ny * dc * sign;
      const sx = mx - ux * h;
      const sy = my - uy * h;
      const ex = mx + ux * h;
      const ey = my + uy * h;
      path.lineTo(sx, sy);
      const a0 = Math.atan2(sy - cy, sx - cx);
      const a1 = Math.atan2(ey - cy, ex - cx);
      const am = Math.atan2(ny * sign, nx * sign);
      // Go round the long way, through the far side of the knob.
      const norm = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const ccwSweep = norm(a1 - a0);
      const passes = norm(am - a0) < ccwSweep;
      const sweep = passes ? ccwSweep : ccwSweep - Math.PI * 2;
      for (let i = 1; i <= 18; i++) {
        const a = a0 + (sweep * i) / 18;
        path.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
    }
    path.lineTo(bx, by);
  }
  path.closePath();
  return path;
}

const PAPER = '#fbf5e6';
const PAPER_LINE = 'rgba(80, 130, 200, 0.16)';
const WALL = '#6b7a99';
const WALL_TOP = '#8a9abb';
const WALL_DARK = '#525f7a';
const GRASS = '#5dbb63';

/** What an opening shows now: joined (air) or not (wall). */
function openNow(s, p, lx, ly) {
  const d = edgeOf(lx, ly);
  const n = pieceAt(s, p.c + DIRS[d][0], p.r + DIRS[d][1]);
  return Boolean(n && n !== p && joins(p.edges[d], n.edges[(d + 2) % 4]));
}

/**
 * A piece's tiles. `still`: leave out the ones that move (the card bobbing, the fans turning),
 * for the cached layer; drawMoving draws those every frame.
 */
function drawTiles(ctx, s, p, x, y, ts, t, placed, still = false) {
  const solidAt = (lx, ly) => {
    if (lx < 0 || ly < 0 || lx >= P || ly >= P) return true;
    const ch = p.map[ly][lx];
    if (ch === '#') return true;
    if (ch === 'o') return !(placed && openNow(s, p, lx, ly));
    return false;
  };
  // Notebook lines on the paper.
  ctx.strokeStyle = PAPER_LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < P; i++) {
    ctx.moveTo(x, y + i * ts + 0.5);
    ctx.lineTo(x + P * ts, y + i * ts + 0.5);
  }
  ctx.stroke();
  for (let ly = 0; ly < P; ly++) {
    for (let lx = 0; lx < P; lx++) {
      const ch = p.map[ly][lx];
      const px = x + lx * ts;
      const py = y + ly * ts;
      if (ch === '#' || (ch === 'o' && solidAt(lx, ly))) {
        ctx.fillStyle = WALL; // a closed way through looks like any wall: no clue where paths are
        ctx.fillRect(px, py, ts + 0.5, ts + 0.5);
        if (!solidAt(lx, ly - 1)) {
          // A lawn on top of any wall with air above.
          ctx.fillStyle = WALL_TOP;
          ctx.fillRect(px, py, ts + 0.5, ts * 0.3);
          ctx.fillStyle = GRASS;
          ctx.fillRect(px, py, ts + 0.5, ts * 0.18);
        } else if ((lx + ly) % 2 === 0) {
          ctx.fillStyle = WALL_DARK;
          ctx.fillRect(px + ts * 0.15, py + ts * 0.45, ts * 0.7, ts * 0.12);
        }
      } else if (ch === '=') {
        ctx.fillStyle = '#b07a3c';
        ctx.fillRect(px, py, ts + 0.5, ts * 0.26);
        ctx.fillStyle = '#d9a35f';
        ctx.fillRect(px, py, ts + 0.5, ts * 0.1);
      } else if (ch === '^') {
        ctx.fillStyle = '#9aa3ad';
        ctx.strokeStyle = '#59616b';
        ctx.lineWidth = Math.max(1, ts * 0.06);
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(px + (i / 3) * ts, py + ts);
          ctx.lineTo(px + ((i + 0.5) / 3) * ts, py + ts * 0.35);
          ctx.lineTo(px + ((i + 1) / 3) * ts, py + ts);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      } else if (ch === 'K' && !s.hasKey) {
        if (!still) drawCard(ctx, px + ts / 2, py + ts * 0.5 + Math.sin(t * 3) * ts * 0.12, ts);
      } else if (ch === 'E') {
        drawDoor(ctx, px, py, ts, s.needsKey && !s.hasKey);
      } else if (ch === 'F') {
        if (!still) drawFan(ctx, px, py, ts, t);
      } else if (ch === 'T') {
        // The switch: a red button on the floor, pressed flat once used.
        ctx.fillStyle = '#5b6170';
        ctx.fillRect(px + ts * 0.12, py + ts * 0.8, ts * 0.76, ts * 0.2);
        ctx.fillStyle = s.gateOpen ? '#7bd88f' : '#e8384f';
        const hgt = s.gateOpen ? ts * 0.08 : ts * 0.22;
        roundRect(ctx, px + ts * 0.24, py + ts * 0.8 - hgt, ts * 0.52, hgt + ts * 0.04, ts * 0.06);
        ctx.fill();
      } else if (ch === 'G') {
        // The gate: bars, slid up out of sight once the switch is pressed.
        if (!s.gateOpen) {
          ctx.fillStyle = '#3d4352';
          ctx.fillRect(px, py, ts + 0.5, ts * 0.14);
          ctx.fillStyle = '#c9a227';
          for (let i = 0; i < 3; i++) ctx.fillRect(px + ts * (0.14 + i * 0.3), py, ts * 0.12, ts + 0.5);
        } else {
          ctx.fillStyle = 'rgba(201, 162, 39, 0.35)';
          ctx.fillRect(px, py, ts + 0.5, ts * 0.12);
        }
      } else if (ch === 'L') {
        // The lamp's hook in the ceiling (the lamp itself is drawn over everything, swinging).
        ctx.fillStyle = '#3d4352';
        ctx.fillRect(px + ts * 0.35, py, ts * 0.3, ts * 0.14);
      }
    }
  }
}

/** Only the tiles that move (the card, the fans), over a piece drawn still in the cached layer. */
function drawMoving(ctx, s, p, x, y, ts, t) {
  for (let ly = 0; ly < P; ly++) {
    for (let lx = 0; lx < P; lx++) {
      const ch = p.map[ly][lx];
      if (ch === 'K' && !s.hasKey) drawCard(ctx, x + lx * ts + ts / 2, y + ly * ts + ts * 0.5 + Math.sin(t * 3) * ts * 0.12, ts);
      else if (ch === 'F') drawFan(ctx, x + lx * ts, y + ly * ts, ts, t);
    }
  }
}

/** The student card: a small blue card with a photo and stripe. */
function drawCard(ctx, cx, cy, ts) {
  const w = ts * 0.9;
  const h = ts * 0.6;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.12);
  ctx.shadowColor = 'rgba(255, 220, 80, 0.9)';
  ctx.shadowBlur = ts * 0.6;
  ctx.fillStyle = '#2a59c9';
  roundRect(ctx, -w / 2, -h / 2, w, h, ts * 0.1);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff';
  ctx.fillRect(-w * 0.38, -h * 0.28, w * 0.28, h * 0.56);
  ctx.fillStyle = '#ffd54a';
  ctx.fillRect(-w * 0.02, -h * 0.18, w * 0.4, h * 0.12);
  ctx.fillRect(-w * 0.02, h * 0.06, w * 0.3, h * 0.1);
  ctx.restore();
}

/** A floor fan: a grille and blades that spin. */
function drawFan(ctx, px, py, ts, t) {
  const cx = px + ts / 2;
  const cy = py + ts * 0.62;
  ctx.fillStyle = '#4a5162';
  ctx.fillRect(px + ts * 0.1, py + ts * 0.9, ts * 0.8, ts * 0.1);
  ctx.strokeStyle = '#4a5162';
  ctx.lineWidth = Math.max(1, ts * 0.08);
  ctx.beginPath();
  ctx.arc(cx, cy, ts * 0.34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#9fd3f0';
  for (let i = 0; i < 3; i++) {
    const a = t * 18 + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * ts * 0.15, cy + Math.sin(a) * ts * 0.15, ts * 0.15, ts * 0.07, a, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A swinging lamp: the cord from its hook, and a shade with a warm bulb. */
function drawLamp(ctx, L, l) {
  const { ts, ox, oy } = L;
  const ax = ox + l.ax * ts;
  const ay = oy + l.ay * ts;
  const bx = ox + l.x * ts;
  const by = oy + l.y * ts;
  ctx.strokeStyle = '#2f3440';
  ctx.lineWidth = Math.max(1, ts * 0.07);
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(-l.a);
  const g = ctx.createRadialGradient(0, ts * 0.2, 0, 0, ts * 0.2, ts * 1.4);
  g.addColorStop(0, 'rgba(255, 226, 122, 0.45)');
  g.addColorStop(1, 'rgba(255, 226, 122, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, ts * 0.2, ts * 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e8794a';
  ctx.beginPath();
  ctx.moveTo(-ts * 0.16, -ts * 0.2);
  ctx.lineTo(ts * 0.16, -ts * 0.2);
  ctx.lineTo(ts * LAMP.r, ts * 0.12);
  ctx.lineTo(-ts * LAMP.r, ts * 0.12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff3b0';
  ctx.beginPath();
  ctx.arc(0, ts * 0.16, ts * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** The ghost: a white sheet with a wavy hem and dark eyes, bobbing; faint while it dozes. */
function drawGhost(ctx, L, g, t, awake) {
  const { ts, ox, oy } = L;
  const r = GHOST.r * ts;
  const x = ox + g.x * ts;
  const y = oy + g.y * ts + Math.sin(t * 3 + g.x) * ts * 0.12;
  ctx.save();
  ctx.globalAlpha = awake ? 0.92 : 0.4;
  ctx.translate(x, y);
  ctx.scale(g.face < 0 ? -1 : 1, 1);
  ctx.shadowColor = 'rgba(180, 210, 255, 0.9)';
  ctx.shadowBlur = ts * 0.8;
  ctx.fillStyle = '#f4f7ff';
  ctx.beginPath();
  ctx.arc(0, -r * 0.2, r, Math.PI, 0);
  ctx.lineTo(r, r * 0.9);
  for (let i = 0; i < 4; i++) {
    const x0 = r - ((i + 0.5) * 2 * r) / 4;
    ctx.quadraticCurveTo(x0, r * (0.5 + 0.3 * Math.sin(t * 8 + i)), r - ((i + 1) * 2 * r) / 4, r * 0.9);
  }
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#1b1f2e';
  ctx.beginPath();
  ctx.ellipse(r * 0.05, -r * 0.25, r * 0.13, awake ? r * 0.2 : r * 0.04, 0, 0, Math.PI * 2);
  ctx.ellipse(r * 0.45, -r * 0.25, r * 0.13, awake ? r * 0.2 : r * 0.04, 0, 0, Math.PI * 2);
  ctx.fill();
  if (awake) {
    ctx.beginPath();
    ctx.ellipse(r * 0.25, r * 0.2, r * 0.12, r * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** The lecture-hall door: two tiles tall, a sign above, a padlock while it needs the card. */
function drawDoor(ctx, px, py, ts, locked) {
  const w = ts * 1.0;
  const h = ts * 1.75;
  const x = px;
  const y = py + ts - h;
  ctx.fillStyle = '#7a4a26';
  roundRect(ctx, x - ts * 0.05, y - ts * 0.05, w + ts * 0.1, h + ts * 0.05, ts * 0.12);
  ctx.fill();
  ctx.fillStyle = '#b8743c';
  ctx.fillRect(x + ts * 0.08, y + ts * 0.08, w * 0.4, h - ts * 0.08);
  ctx.fillRect(x + w * 0.52, y + ts * 0.08, w * 0.4, h - ts * 0.08);
  ctx.fillStyle = '#ffd54a';
  ctx.fillRect(x + w * 0.42, y + h * 0.55, ts * 0.06, ts * 0.12);
  ctx.fillRect(x + w * 0.54, y + h * 0.55, ts * 0.06, ts * 0.12);
  // Sign: DK (Dewan Kuliah).
  ctx.fillStyle = '#1f7a4d';
  roundRect(ctx, x - ts * 0.1, y - ts * 0.55, w + ts * 0.2, ts * 0.45, ts * 0.08);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `800 ${Math.round(ts * 0.34)}px Lexend, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DK', x + w / 2, y - ts * 0.32);
  if (locked) {
    const cx = x + w / 2;
    const cy = y + h * 0.42;
    ctx.strokeStyle = '#3a3a3a';
    ctx.lineWidth = ts * 0.08;
    ctx.beginPath();
    ctx.arc(cx, cy - ts * 0.08, ts * 0.16, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#ffcc33';
    roundRect(ctx, cx - ts * 0.24, cy - ts * 0.08, ts * 0.48, ts * 0.36, ts * 0.06);
    ctx.fill();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The student: backpack, shirt, a cap of hair, legs that walk. Feet at (x, y + h) in tiles. */
function drawStudent(ctx, pl, L, t, holding) {
  const { ts, ox, oy } = L;
  const w = PLAYER.w * ts;
  const h = PLAYER.h * ts;
  const x = ox + pl.x * ts;
  const y = oy + pl.y * ts;
  ctx.save();
  ctx.translate(x + w / 2, y);
  ctx.scale(pl.face < 0 ? -1 : 1, 1);
  const step = pl.walk ? Math.sin(pl.walk * 16) : 0;
  const bob = pl.walk ? Math.abs(step) * ts * 0.04 : 0;
  // Legs.
  ctx.strokeStyle = '#2b2f3a';
  ctx.lineWidth = w * 0.22;
  ctx.lineCap = 'round';
  const hip = h * 0.68;
  const air = !pl.onGround;
  ctx.beginPath();
  ctx.moveTo(-w * 0.14, hip);
  ctx.lineTo(-w * 0.14 + (air ? -w * 0.15 : step * w * 0.22), h - w * 0.1);
  ctx.moveTo(w * 0.14, hip);
  ctx.lineTo(w * 0.14 + (air ? w * 0.2 : -step * w * 0.22), h - w * 0.1 - (air ? h * 0.08 : 0));
  ctx.stroke();
  ctx.translate(0, -bob);
  // Backpack.
  ctx.fillStyle = '#f08a24';
  roundRect(ctx, -w * 0.55, h * 0.3, w * 0.36, h * 0.36, w * 0.1);
  ctx.fill();
  // Shirt.
  ctx.fillStyle = '#2a59c9';
  roundRect(ctx, -w * 0.32, h * 0.32, w * 0.64, h * 0.4, w * 0.16);
  ctx.fill();
  // Head.
  ctx.fillStyle = '#f2c194';
  ctx.beginPath();
  ctx.arc(0, h * 0.2, w * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2b2118';
  ctx.beginPath();
  ctx.arc(0, h * 0.16, w * 0.36, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fill();
  ctx.fillStyle = '#1b1b1b';
  ctx.beginPath();
  ctx.arc(w * 0.15, h * 0.21, w * 0.055, 0, Math.PI * 2);
  ctx.fill();
  if (holding) drawCard(ctx, w * 0.38, h * 0.5, ts * 0.55);
  ctx.restore();
}

const TURN_S = 0.18; // a turned piece's last quarter, spun in
/** Reduced motion asked for: no screen shake, no spin (the piece just shows turned). */
const calm = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
let cache = null; // the mat and the still pieces: { s, key, canvas }

/** The cutting mat, with its grid, and a dashed square for each slot. */
function drawMat(ctx, s, { ts, ox, oy }) {
  const mw = s.cols * P * ts;
  const mh = s.rows * P * ts;
  const m = ts * 1.2;
  ctx.fillStyle = '#2f7a5f';
  roundRect(ctx, ox - m, oy - m, mw + m * 2, mh + m * 2, ts * 0.8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = -1; i <= s.cols * P + 1; i++) {
    ctx.moveTo(ox + i * ts + 0.5, oy - m);
    ctx.lineTo(ox + i * ts + 0.5, oy + mh + m);
  }
  for (let i = -1; i <= s.rows * P + 1; i++) {
    ctx.moveTo(ox - m, oy + i * ts + 0.5);
    ctx.lineTo(ox + mw + m, oy + i * ts + 0.5);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.setLineDash([ts * 0.5, ts * 0.35]);
  ctx.lineWidth = Math.max(1, ts * 0.08);
  for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
    ctx.strokeRect(ox + c * P * ts + ts * 0.25, oy + r * P * ts + ts * 0.25, P * ts - ts * 0.5, P * ts - ts * 0.5);
  }
  ctx.setLineDash([]);
}

/** A piece at (x, y) px: paper and shadow, its tiles, its outline and any pin. */
function drawPiece(ctx, s, p, x, y, ts, t, lifted, still = false) {
  const path = piecePath(p, x, y, ts);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = lifted ? ts * 1.4 : ts * 0.35;
  ctx.shadowOffsetY = lifted ? ts * 0.7 : ts * 0.15;
  ctx.fillStyle = PAPER;
  ctx.fill(path);
  ctx.restore();
  ctx.save();
  ctx.clip(path);
  drawTiles(ctx, s, p, x, y, ts, t, !lifted, still);
  ctx.restore();
  ctx.lineWidth = Math.max(1, ts * 0.07);
  ctx.strokeStyle = 'rgba(60, 45, 20, 0.45)';
  ctx.stroke(path);
  if (p.pin) {
    // A drawing pin in the top-left corner.
    const px = x + ts * 1.1;
    const py = y + ts * 1.1;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.arc(px + ts * 0.12, py + ts * 0.15, ts * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8384f';
    ctx.beginPath();
    ctx.arc(px, py, ts * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.arc(px - ts * 0.13, py - ts * 0.13, ts * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }
}

const GOLD = '255, 213, 74';

/** A bouncing arrow pointing down at (x, y) px. */
function drawPointer(ctx, x, y, ts, t) {
  const b = calm() ? 0 : Math.abs(Math.sin(t * 4)) * ts * 0.5;
  const w = ts * 0.75;
  ctx.save();
  ctx.translate(x, y - b);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-w, -w);
  ctx.lineTo(-w * 0.4, -w);
  ctx.lineTo(-w * 0.4, -w * 2);
  ctx.lineTo(w * 0.4, -w * 2);
  ctx.lineTo(w * 0.4, -w);
  ctx.lineTo(w, -w);
  ctx.closePath();
  ctx.fillStyle = `rgb(${GOLD})`;
  ctx.strokeStyle = 'rgba(60, 40, 0, 0.85)';
  ctx.lineWidth = Math.max(1.5, ts * 0.12);
  ctx.lineJoin = 'round';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/**
 * What a hint or Tunjuk jalan points out (plan.js explain): the piece to move, glowing; where it
 * goes, a dashed square and an arrow; a turn, a curved arrow; where to walk or what to collect,
 * a bouncing arrow.
 */
function drawGuide(ctx, g, { ts, ox, oy }, t) {
  const pulse = calm() ? 1 : 0.6 + 0.4 * Math.sin(t * 5);
  const L = P * ts;
  const p = g.piece?.c != null ? g.piece : null;
  if (g.slot) {
    const [c, r] = g.slot;
    const x = ox + c * L;
    const y = oy + r * L;
    ctx.save();
    ctx.fillStyle = `rgba(${GOLD}, ${0.14 * pulse})`;
    ctx.fillRect(x, y, L, L);
    ctx.setLineDash([ts * 0.7, ts * 0.45]);
    ctx.lineWidth = Math.max(2, ts * 0.22);
    ctx.strokeStyle = `rgba(${GOLD}, ${0.6 + 0.4 * pulse})`;
    ctx.strokeRect(x + ts * 0.2, y + ts * 0.2, L - ts * 0.4, L - ts * 0.4);
    ctx.restore();
    if (p) {
      // An arrow from the piece's middle to the slot's.
      const ax = ox + (p.c + 0.5) * L;
      const ay = oy + (p.r + 0.5) * L;
      const bx = x + L / 2;
      const by = y + L / 2;
      const d = Math.hypot(bx - ax, by - ay);
      const ux = (bx - ax) / d;
      const uy = (by - ay) / d;
      const head = ts * 1.1;
      ctx.save();
      ctx.strokeStyle = `rgba(${GOLD}, 0.95)`;
      ctx.fillStyle = `rgba(${GOLD}, 0.95)`;
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = ts * 0.4;
      ctx.lineWidth = Math.max(2, ts * 0.3);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ax + ux * ts, ay + uy * ts);
      ctx.lineTo(bx - ux * head * 1.2, by - uy * head * 1.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(bx - ux * ts * 0.2, by - uy * ts * 0.2);
      ctx.lineTo(bx - ux * head * 1.4 - uy * head * 0.7, by - uy * head * 1.4 + ux * head * 0.7);
      ctx.lineTo(bx - ux * head * 1.4 + uy * head * 0.7, by - uy * head * 1.4 - ux * head * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  if (p) {
    const x = ox + p.c * L;
    const y = oy + p.r * L;
    ctx.save();
    ctx.shadowColor = `rgba(${GOLD}, 0.9)`;
    ctx.shadowBlur = ts * 0.9 * pulse;
    ctx.lineWidth = Math.max(2, ts * 0.28);
    ctx.strokeStyle = `rgba(${GOLD}, ${0.55 + 0.45 * pulse})`;
    ctx.stroke(piecePath(p, x, y, ts));
    ctx.restore();
    if (g.turn) {
      // A quarter-turn arrow, clockwise, over the middle of the piece.
      const cx = x + L / 2;
      const cy = y + L / 2;
      const r = ts * 1.6;
      const a0 = -Math.PI * 0.9;
      const a1 = a0 + Math.PI * 1.25 + (calm() ? 0 : 0.2 * Math.sin(t * 4));
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.arc(cx, cy, r + ts * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgb(${GOLD})`;
      ctx.fillStyle = `rgb(${GOLD})`;
      ctx.lineWidth = Math.max(2, ts * 0.35);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a1);
      ctx.stroke();
      const hx = cx + Math.cos(a1) * r;
      const hy = cy + Math.sin(a1) * r;
      const tx = -Math.sin(a1);
      const ty = Math.cos(a1);
      const hs = ts * 0.75;
      ctx.beginPath();
      ctx.moveTo(hx + tx * hs, hy + ty * hs);
      ctx.lineTo(hx - Math.cos(a1) * hs, hy - Math.sin(a1) * hs);
      ctx.lineTo(hx + Math.cos(a1) * hs, hy + Math.sin(a1) * hs);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  if (g.cell) {
    // Where to stand (a cell, feet in it): above the head; a tile to touch: just above it.
    const [cx, cy] = g.cell;
    const above = g.kind === 'free' ? 1.25 : 0.05;
    drawPointer(ctx, ox + (cx + 0.5) * ts, oy + (cy - above) * ts, ts, t);
  }
}

/**
 * The whole scene. drag: { piece, px, py (its top-left in px), slot: [c, r] | null, ok }.
 * guide: what a hint or Tunjuk jalan points out (drawGuide), or null.
 */
export function drawScene(ctx, view, s, fx, t, dt, drag, guide = null) {
  const L = layout(view, s);
  const { ts, ox, oy } = L;
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);
  if (fx.shake > 0) {
    fx.shake = Math.max(0, fx.shake - dt * 3);
    if (!calm()) ctx.translate((Math.random() - 0.5) * fx.shake * 8, (Math.random() - 0.5) * fx.shake * 8);
  }

  // A piece just turned spins its last quarter in, around its middle (not with reduced motion).
  if (calm()) fx.turns.clear();
  for (const [p, at] of fx.turns) if (t - at >= TURN_S) fx.turns.delete(p);
  const spinning = (p) => fx.turns.has(p);
  const lifted = drag?.lifted ? drag.piece : null;
  const live = (p) => p === lifted || spinning(p);

  // The mat and every piece lying still on it, drawn once into a layer and reused until
  // something there changes (a piece moves or turns, the card is taken, the switch pressed):
  // the paper, walls and shadows are most of the drawing, and redrawing them every frame is
  // too much for a small phone.
  const key = [view.w, view.h, view.dpr, ts, ox, oy, s.hasKey, s.gateOpen,
    s.pieces.map((p) => (live(p) ? '-' : `${p.c},${p.r},${p.rot}`)).join(';')].join('|');
  if (!cache || cache.s !== s || cache.key !== key) {
    cache = { s, key, canvas: cache?.canvas ?? document.createElement('canvas') };
    const c = cache.canvas;
    c.width = Math.round(view.w * view.dpr);
    c.height = Math.round(view.h * view.dpr);
    const lc = c.getContext('2d');
    lc.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    lc.clearRect(0, 0, view.w, view.h);
    drawMat(lc, s, L);
    for (const p of s.pieces) if (!live(p) && p.c != null) drawPiece(lc, s, p, ox + p.c * P * ts, oy + p.r * P * ts, ts, t, false, true);
  }
  ctx.drawImage(cache.canvas, 0, 0, view.w, view.h);

  // Where a dragged piece would land: the same faint square whether it fits or not.
  if (drag?.slot && !pieceAt(s, drag.slot[0], drag.slot[1])) {
    const [c, r] = drag.slot;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(ox + c * P * ts, oy + r * P * ts, P * ts, P * ts);
  }

  for (const p of s.pieces) {
    if (p === lifted || p.c == null) continue;
    const x = ox + p.c * P * ts;
    const y = oy + p.r * P * ts;
    if (spinning(p)) {
      const k = (t - fx.turns.get(p)) / TURN_S;
      const half = (P * ts) / 2;
      ctx.save();
      ctx.translate(x + half, y + half);
      ctx.rotate((-Math.PI / 2) * (1 - k) * (1 - k));
      ctx.translate(-x - half, -y - half);
      drawPiece(ctx, s, p, x, y, ts, t, false);
      ctx.restore();
    } else drawMoving(ctx, s, p, x, y, ts, t);
  }
  // The fans' air: faint streaks rising.
  ctx.strokeStyle = 'rgba(120, 190, 235, 0.45)';
  ctx.lineWidth = Math.max(1, ts * 0.06);
  for (const cell of updrafts(s)) {
    const [cx, cy] = cell.split(',').map(Number);
    const f = (t * 2.2 + cx * 0.37 + cy * 0.21) % 1;
    const x0 = ox + (cx + 0.3 + 0.4 * ((cy * 7) % 3) / 3) * ts;
    const y0 = oy + (cy + 1 - f) * ts;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0, y0 - ts * 0.35);
    ctx.stroke();
  }
  drawStudent(ctx, s.player, L, t, s.hasKey);
  for (const l of lamps(s)) drawLamp(ctx, L, l);
  const awake = ghostsAwake(s);
  for (const g of s.ghosts) if (!g.hidden) drawGhost(ctx, L, g, t, awake);
  if (guide) drawGuide(ctx, guide, L, t);
  if (lifted) drawPiece(ctx, s, lifted, drag.px, drag.py, ts, t, true);

  // Sparks and words.
  for (const sp of fx.sparks) {
    sp.t += dt;
    sp.vy += 14 * dt;
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    ctx.globalAlpha = Math.max(0, 1 - sp.t / sp.life);
    ctx.fillStyle = sp.color;
    ctx.fillRect(ox + sp.x * ts - ts * 0.12, oy + sp.y * ts - ts * 0.12, ts * 0.24, ts * 0.24);
  }
  ctx.globalAlpha = 1;
  fx.sparks = fx.sparks.filter((sp) => sp.t < sp.life);
  ctx.font = `800 ${Math.max(13, Math.round(ts * 0.85))}px Lexend, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const tx of fx.texts) {
    tx.t += dt;
    const a = Math.max(0, 1 - tx.t / 1.6);
    const px = Math.min(view.w - 60, Math.max(60, ox + tx.x * ts));
    const py = oy + (tx.y - tx.t * 1.2) * ts;
    ctx.globalAlpha = a;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText(tx.text, px, py);
    ctx.fillStyle = tx.color;
    ctx.fillText(tx.text, px, py);
  }
  ctx.globalAlpha = 1;
  fx.texts = fx.texts.filter((tx) => tx.t < 1.6);
  ctx.restore();
  return L;
}
