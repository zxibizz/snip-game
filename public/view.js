// The picture: where the field is on the screen, and the drawing of a level.
//
// Lengths in the layout are CSS px; the canvas transform carries the density. The garden behind the field is one
// cached layer per chapter and size; the apple and the star are sprites. The background has nothing round and
// glowing in it: everything that looks like that in this game can be picked up.
import { W, H, APPLE_R, STAR_R, BUBBLE_R, BURROW_R, PUFF_TIME, CUT_FADE } from './core.js';

const TAU = Math.PI * 2;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (k) => 1 - (1 - k) * (1 - k);
// a chapter's garden: sky from top to bottom, far and near leaves, the ground
export const THEMES = [
  { sky: ['#c8f0e0', '#8fd6b8'], far: '#7cc7a4', near: '#5bb38b', ground: '#4a9d76', ink: '#1f4a3a', bar: '#8fd6b8' },
  { sky: ['#ffe2b8', '#f7a98f'], far: '#ee9a86', near: '#d97f78', ground: '#b9646a', ink: '#5a2a3a', bar: '#f7b79a' },
  { sky: ['#3b4f8f', '#1c2759'], far: '#2a3a78', near: '#22306a', ground: '#1a2554', ink: '#0d1433', bar: '#2a3a78' },
  { sky: ['#e3d3fa', '#b095e0'], far: '#a183d6', near: '#8a69c4', ground: '#6f50a8', ink: '#35235c', bar: '#b9a2e3' },
  { sky: ['#d6efff', '#93c9f5'], far: '#84bbee', near: '#6ba4de', ground: '#4f88c6', ink: '#1f3f66', bar: '#a3d2f7' },
];
const VINE = '#cdeb6e', VINE_EDGE = '#2f5d2a';
const BURROWS = [['#ffb347', '#a85a00'], ['#5fe0d0', '#0f7a70'], ['#ff8fc7', '#a02868']];   // rim and edge of each pair
const SNAP = 0.16;   // seconds a caught apple takes to the mouth
// The hedgehog tries for an apple that comes close: it leans to it inside REACH, and when the apple gets away
// (GONE farther than it came) it lunges, bites the air (LUNGE s) and is sad about it (SULK s).
const REACH = 3.1, GONE = 0.35, LUNGE = 0.3, SULK = 1.5;

function starPath(ctx, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.5 : r;
    ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q);
  }
  ctx.closePath();
}
export function paintStar(ctx, r) {
  ctx.lineJoin = 'round';
  starPath(ctx, r);
  ctx.fillStyle = '#ffd23f'; ctx.fill();
  ctx.lineWidth = r * 0.16; ctx.strokeStyle = '#c98a00'; ctx.stroke();
  ctx.save(); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,.45)';
  ctx.beginPath(); ctx.ellipse(-r * 0.2, -r * 0.45, r * 0.7, r * 0.4, -0.5, 0, TAU); ctx.fill();
  ctx.restore();
}
export function paintApple(ctx, r) {
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.05);
  g.addColorStop(0, '#ff8a7a'); g.addColorStop(0.55, '#e8383b'); g.addColorStop(1, '#b01f2e');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  ctx.lineWidth = r * 0.1; ctx.strokeStyle = '#8a1626'; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  ctx.beginPath(); ctx.ellipse(-r * 0.38, -r * 0.42, r * 0.2, r * 0.3, 0.7, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = r * 0.14; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -r * 0.85); ctx.quadraticCurveTo(r * 0.05, -r * 1.2, r * 0.22, -r * 1.3); ctx.stroke();
  ctx.fillStyle = '#6fc04a'; ctx.strokeStyle = '#3c7a2a'; ctx.lineWidth = r * 0.07;
  ctx.beginPath(); ctx.moveTo(r * 0.12, -r * 1.05); ctx.quadraticCurveTo(r * 0.75, -r * 1.55, r * 0.95, -r * 0.95); ctx.quadraticCurveTo(r * 0.45, -r * 0.8, r * 0.12, -r * 1.05);
  ctx.fill(); ctx.stroke();
}
// The hedgehog, facing us; (0, 0) is its mouth. look: where it looks (−1..1 each way); open: the mouth 0..1;
// mood: 'idle', 'chew', 'sad'; t: seconds, for blinking and chewing.
export function paintHog(ctx, s, { lx = 0, ly = 0, open = 0, mood = 'idle', t = 0 } = {}) {
  const cy = -s * 0.42;   // the middle of the body above the mouth
  const bob = mood === 'chew' ? Math.abs(Math.sin(t * 14)) * s * 0.05 : 0;
  ctx.save();
  ctx.translate(0, bob);
  ctx.lineJoin = 'round';
  // the spines
  ctx.fillStyle = '#6a4a36'; ctx.strokeStyle = '#3d2a1e'; ctx.lineWidth = s * 0.07;
  ctx.beginPath();
  const n = 13;
  for (let i = 0; i <= n * 2; i++) {
    const a = Math.PI * 0.94 + (i / (n * 2)) * Math.PI * 1.12, q = i % 2 ? s * 1.42 : s * 1.1;
    ctx.lineTo(Math.cos(a) * q * 1.08, cy + Math.sin(a) * q);
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#8a644a';
  ctx.beginPath(); ctx.ellipse(0, cy, s * 1.12, s * 1.02, 0, 0, TAU); ctx.fill();
  // ears
  for (const k of [-1, 1]) {
    ctx.fillStyle = '#c99774'; ctx.beginPath(); ctx.ellipse(k * s * 0.78, cy - s * 0.62, s * 0.24, s * 0.22, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f2b8a0'; ctx.beginPath(); ctx.ellipse(k * s * 0.78, cy - s * 0.6, s * 0.12, s * 0.11, 0, 0, TAU); ctx.fill();
  }
  // the face
  ctx.fillStyle = '#f7dfbd';
  ctx.beginPath(); ctx.ellipse(0, cy + s * 0.12, s * 0.9, s * 0.84, 0, 0, TAU); ctx.fill(); ctx.stroke();
  // feet
  ctx.fillStyle = '#c99774';
  for (const k of [-1, 1]) { ctx.beginPath(); ctx.ellipse(k * s * 0.45, cy + s * 0.98, s * 0.26, s * 0.13, 0, 0, TAU); ctx.fill(); ctx.stroke(); }
  // cheeks
  ctx.fillStyle = 'rgba(255, 130, 130, .42)';
  for (const k of [-1, 1]) { ctx.beginPath(); ctx.ellipse(k * s * 0.58, cy + s * 0.22, s * 0.17, s * 0.11, 0, 0, TAU); ctx.fill(); }
  // eyes
  const blink = mood === 'idle' && t % 3.4 > 3.25, ey = cy - s * 0.12;
  for (const k of [-1, 1]) {
    const ex = k * s * 0.36;
    if (mood === 'chew' || blink) {
      ctx.strokeStyle = '#3d2a1e'; ctx.lineWidth = s * 0.08; ctx.lineCap = 'round';
      ctx.beginPath();
      if (mood === 'chew') ctx.arc(ex, ey + s * 0.06, s * 0.15, Math.PI * 1.1, Math.PI * 1.9); else { ctx.moveTo(ex - s * 0.14, ey); ctx.lineTo(ex + s * 0.14, ey); }
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#3d2a1e'; ctx.lineWidth = s * 0.05;
    ctx.beginPath(); ctx.ellipse(ex, ey, s * 0.21, s * 0.25, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#2a1c14';
    ctx.beginPath(); ctx.arc(ex + lx * s * 0.08, ey + ly * s * 0.1, s * 0.115, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(ex + lx * s * 0.08 - s * 0.04, ey + ly * s * 0.1 - s * 0.05, s * 0.04, 0, TAU); ctx.fill();
    if (mood === 'sad') {
      ctx.strokeStyle = '#3d2a1e'; ctx.lineWidth = s * 0.07; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ex - k * s * 0.2, ey - s * 0.42); ctx.lineTo(ex + k * s * 0.2, ey - s * 0.3); ctx.stroke();   // brows up in the middle: sad, not cross
    }
  }
  // the nose and the mouth
  ctx.fillStyle = '#2a1c14';
  ctx.beginPath(); ctx.ellipse(0, cy + s * 0.14, s * 0.13, s * 0.1, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#3d2a1e'; ctx.lineWidth = s * 0.07; ctx.lineCap = 'round';
  if (mood === 'sad') { ctx.beginPath(); ctx.arc(0, s * 0.16, s * 0.2, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
  else {
    const o = mood === 'chew' ? 0.15 + Math.abs(Math.sin(t * 14)) * 0.3 : open;
    if (o < 0.08) { ctx.beginPath(); ctx.arc(0, -s * 0.1, s * 0.2, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }
    else {
      ctx.fillStyle = '#7a2434';
      ctx.beginPath(); ctx.ellipse(0, s * 0.02, s * (0.2 + o * 0.16), s * (0.06 + o * 0.3), 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f08a96';
      ctx.beginPath(); ctx.ellipse(0, s * (0.06 + o * 0.2), s * (0.1 + o * 0.1), s * o * 0.12, 0, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

export function createView() {
  // u: px per unit of the field; (bx, by): the field's top-left on the screen
  const L = { w: 0, h: 0, u: 30, bx: 0, by: 0 };
  let layer = null, key = '', apple = null, star = null, T = THEMES[0];
  let parts = [], rings = [], trail = [], squash = [], flipAt = -9, hogAt = 0, lastGot = -9, eaten = null;
  // near: the closest the apple came on this pass (0: it is not near); miss: the try that failed
  let near = 0, miss = null, missed = false;

  function sprite(paint, R, dpr, pad = 1.5) {
    const px = Math.max(4, Math.ceil(R * dpr)), half = Math.ceil(px * pad) + 1, cv = document.createElement('canvas');
    cv.width = cv.height = half * 2;
    const ctx = cv.getContext('2d');
    ctx.translate(half, half);
    paint(ctx, px);
    return { cv, half: half / dpr };
  }
  const stamp = (ctx, s, x, y, k = 1) => ctx.drawImage(s.cv, x - s.half * k, y - s.half * k, s.half * 2 * k, s.half * 2 * k);

  function layout(c, win, theme = 0) {
    const pad = 6, top = win.top + 64 * win.ui, bottom = win.h - win.insets.b - pad;
    const left = win.insets.l + pad, right = win.w - win.insets.r - pad;
    L.w = win.w; L.h = win.h;
    T = THEMES[theme % THEMES.length];
    L.u = Math.min((right - left) / W, (bottom - top) / H, 72);
    L.bx = left + (right - left - W * L.u) / 2;
    L.by = top + (bottom - top - H * L.u) / 2;
    const k = [L.u.toFixed(3), c.dpr, c.W, c.H, L.bx.toFixed(1), L.by.toFixed(1), theme].join();
    if (k !== key) {
      key = k;
      apple = sprite(paintApple, APPLE_R * L.u, c.dpr, 1.6);
      star = sprite(paintStar, STAR_R * L.u, c.dpr, 1.2);
      layer = document.createElement('canvas'); layer.width = c.W; layer.height = c.H;
      paintLayer(layer.getContext('2d'), c.dpr);
    }
    return L;
  }

  // the garden: sky, two rows of leafy bushes from the sides, the ground
  function paintLayer(ctx, dpr) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, L.h);
    g.addColorStop(0, T.sky[0]); g.addColorStop(1, T.sky[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, L.w, L.h);
    const m = Math.max(L.w, L.h * 0.6);
    const bush = (col, list) => {
      ctx.fillStyle = col;
      for (const [fx, fy, rx, ry, rot] of list) { ctx.beginPath(); ctx.ellipse(fx * L.w, fy * L.h, rx * m, ry * m, rot, 0, TAU); ctx.fill(); }
    };
    ctx.globalAlpha = 0.55;
    bush(T.far, [[-0.05, 0.3, 0.3, 0.16, 0.9], [1.05, 0.22, 0.28, 0.15, -0.8], [-0.08, 0.62, 0.26, 0.14, 1.2], [1.08, 0.58, 0.3, 0.15, -1.1], [0.5, 1.02, 0.7, 0.2, 0]]);
    ctx.globalAlpha = 0.7;
    bush(T.near, [[-0.1, 0.46, 0.22, 0.11, 0.6], [1.1, 0.4, 0.22, 0.1, -0.5], [-0.06, 0.86, 0.3, 0.13, 0.5], [1.06, 0.84, 0.3, 0.13, -0.5]]);
    ctx.globalAlpha = 1;
    // the ground with tufts of grass
    const gy = Math.min(L.h, L.by + (H + 0.1) * L.u);
    ctx.fillStyle = T.ground;
    ctx.beginPath(); ctx.moveTo(0, L.h); ctx.lineTo(0, gy);
    const step = Math.max(14, L.u * 0.55);
    for (let x = 0; x <= L.w + step; x += step) ctx.quadraticCurveTo(x + step * 0.5, gy - step * (0.55 + 0.3 * Math.sin(x * 0.37)), x + step, gy);
    ctx.lineTo(L.w, L.h); ctx.closePath(); ctx.fill();
  }

  const X = (x) => L.bx + x * L.u, Y = (y) => L.by + y * L.u;
  const toWorld = (px, py) => [(px - L.bx) / L.u, (py - L.by) / L.u];

  function clear() { parts = []; rings = []; trail = []; squash = []; flipAt = -9; lastGot = -9; eaten = null; near = 0; miss = null; missed = false; }
  function burst(x, y, n, colors, speed, life, size, grav = 9) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = speed * (0.4 + Math.random() * 0.6);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: grav, life: life * (0.6 + Math.random() * 0.4), age: 0, size: size * (0.6 + Math.random() * 0.6), col: colors[i % colors.length], rot: Math.random() * TAU });
    }
  }
  function onEvent(e, time, game) {
    if (e.type === 'cut') burst(e.x, e.y, 5, ['#cdeb6e', '#8fc94a', '#fff'], 3, 0.45, 0.13);
    else if (e.type === 'star') { burst(e.x, e.y, 10, ['#ffd23f', '#fff3b0', '#ffb300'], 5, 0.6, 0.16, 4); rings.push({ x: e.x, y: e.y, at: time, col: '#ffe58a', r: 1.3 }); lastGot = time; }
    else if (e.type === 'fade') burst(e.x, e.y, 6, ['rgba(255,255,255,.7)'], 2, 0.4, 0.1, 0);
    else if (e.type === 'pop') { burst(e.x, e.y, 12, ['#dff6ff', '#fff', '#a8e4ff'], 6, 0.4, 0.1, 6); rings.push({ x: e.x, y: e.y, at: time, col: '#fff', r: 1.5 }); }
    else if (e.type === 'bubble') rings.push({ x: e.x, y: e.y, at: time, col: '#dff6ff', r: 1.2 });
    else if (e.type === 'grab') rings.push({ x: e.x, y: e.y, at: time, col: '#ffb3d1', r: game.buds[e.i].r });
    else if (e.type === 'bounce') squash[e.i] = time;
    else if (e.type === 'burrow') { rings.push({ x: e.x, y: e.y, at: time, col: '#fff', r: 1.1 }, { x: e.tx, y: e.ty, at: time, col: '#fff', r: 1.4 }); burst(e.tx, e.ty, 8, ['#fff', '#ffe9a8'], 4, 0.4, 0.1, 0); }
    else if (e.type === 'flip') { flipAt = time; rings.push({ x: e.x, y: e.y, at: time, col: '#fff', r: 1.3 }); }
    else if (e.type === 'puff') {
      const b = game.blowers[e.i];
      for (let i = 0; i < 9; i++) {
        const side = (Math.random() * 2 - 1) * 0.5, v = 9 + Math.random() * 7;
        parts.push({ x: b.x + b.dx * 0.6 - b.dy * side, y: b.y + b.dy * 0.6 + b.dx * side, vx: b.dx * v, vy: b.dy * v, g: 0, life: 0.3 + Math.random() * 0.2, age: 0, size: 0.5, col: 'rgba(255,255,255,.8)', streak: true });
      }
    } else if (e.type === 'eat') { hogAt = time; eaten = { x: e.x, y: e.y }; burst(game.level.goal.x, game.level.goal.y, 9, ['#e8383b', '#fff3d0', '#6fc04a'], 4, 0.5, 0.12); }
    else if (e.type === 'thorn') burst(e.x, e.y, 16, ['#e8383b', '#b01f2e', '#fff3d0', '#ff8a7a'], 7, 0.7, 0.2);
  }
  // the finger's trace while it cuts
  function trace(px, py, time) { trail.push({ x: px, y: py, at: time }); if (trail.length > 24) trail.shift(); }
  function liftTrace() { if (trail.length) trail[trail.length - 1].end = true; }

  function vine(ctx, xs, ys, n, u, alpha) {
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [w, col] of [[0.2, VINE_EDGE], [0.1, VINE]]) {
      ctx.strokeStyle = col; ctx.lineWidth = w * u;
      ctx.beginPath(); ctx.moveTo(X(xs[0]), Y(ys[0]));
      for (let i = 1; i < n; i++) ctx.quadraticCurveTo(X(xs[i]), Y(ys[i]), X((xs[i] + xs[i + 1]) / 2), Y((ys[i] + ys[i + 1]) / 2));
      ctx.lineTo(X(xs[n]), Y(ys[n]));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function peg(ctx, x, y, u, bud) {
    ctx.fillStyle = bud ? '#ff7fb0' : '#b9824f'; ctx.strokeStyle = bud ? '#a8336a' : '#5e3b1e'; ctx.lineWidth = 0.07 * u;
    ctx.beginPath(); ctx.arc(X(x), Y(y), 0.24 * u, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath(); ctx.arc(X(x) - 0.07 * u, Y(y) - 0.08 * u, 0.08 * u, 0, TAU); ctx.fill();
  }

  // opts: time; dt; theme; hint: 'swipe' | 'pop' | 'puff' | null; calm: no apple, no vines (behind the menu)
  function draw(c, game, { time = 0, dt = 0, hint = null } = {}) {
    const { ctx, dpr } = c, u = L.u, a = game.apple, G = game.level;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(layer, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = 'round';

    // the rings of the buds
    for (const b of game.buds) {
      if (b.used) continue;
      ctx.strokeStyle = 'rgba(255, 127, 176, .85)'; ctx.lineWidth = 0.07 * u; ctx.setLineDash([0.28 * u, 0.24 * u]); ctx.lineDashOffset = -time * 0.5 * u;
      ctx.beginPath(); ctx.arc(X(b.x), Y(b.y), b.r * u, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
    // burrows: a dark hole in a rim of its pair's colour, a slow swirl in it
    G.burrows.forEach((pair, i) => {
      const [rim, edge] = BURROWS[i % BURROWS.length], r = BURROW_R * 1.15 * u;
      for (const h of pair) {
        const x = X(h.x), y = Y(h.y);
        ctx.fillStyle = rim; ctx.strokeStyle = edge; ctx.lineWidth = 0.07 * u;
        ctx.beginPath(); ctx.arc(x, y, r * 1.22, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#241a2e';
        ctx.beginPath(); ctx.arc(x, y, r * 0.9, 0, TAU); ctx.fill();
        ctx.strokeStyle = rim; ctx.globalAlpha = 0.55; ctx.lineWidth = 0.06 * u; ctx.lineCap = 'round';
        for (let k = 0; k < 3; k++) { const a0 = time * 1.6 + (k * TAU) / 3; ctx.beginPath(); ctx.arc(x, y, r * (0.3 + k * 0.2), a0, a0 + 1.9); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
    });
    // the weathercock: a round sign with an arrow showing which way things fall now
    if (G.flip) {
      const x = X(G.flip.x), y = Y(G.flip.y), k = clamp01((time - flipAt) / 0.3), turn = (game.down > 0 ? 0 : Math.PI) + (1 - ease(k)) * Math.PI;
      ctx.fillStyle = '#fff6d8'; ctx.strokeStyle = '#8a5a12'; ctx.lineWidth = 0.08 * u;
      ctx.beginPath(); ctx.arc(x, y, 0.72 * u, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.translate(x, y); ctx.rotate(turn);
      ctx.fillStyle = game.down > 0 ? '#3f8fe0' : '#f0703a'; ctx.strokeStyle = '#27364a'; ctx.lineWidth = 0.06 * u;
      ctx.beginPath(); ctx.moveTo(0, 0.5 * u); ctx.lineTo(-0.4 * u, 0.02 * u); ctx.lineTo(-0.15 * u, 0.02 * u); ctx.lineTo(-0.15 * u, -0.48 * u); ctx.lineTo(0.15 * u, -0.48 * u); ctx.lineTo(0.15 * u, 0.02 * u); ctx.lineTo(0.4 * u, 0.02 * u);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // thorns: a bramble with spikes on both sides
    for (const s of G.thorns) {
      ctx.save(); ctx.translate(X(s.x), Y(s.y)); ctx.rotate(s.a);
      const h = s.half * u, n = Math.max(2, Math.round((s.half * 2) / 0.42));
      ctx.fillStyle = '#5b3a52'; ctx.strokeStyle = '#2e1b2c'; ctx.lineWidth = 0.05 * u;
      ctx.beginPath();
      for (let i = 0; i < n; i++) { const x0 = -h + (i / n) * 2 * h, x1 = -h + ((i + 1) / n) * 2 * h; ctx.lineTo(x0, -0.1 * u); ctx.lineTo((x0 + x1) / 2, -0.4 * u); ctx.lineTo(x1, -0.1 * u); }
      for (let i = n - 1; i >= 0; i--) { const x0 = -h + (i / n) * 2 * h, x1 = -h + ((i + 1) / n) * 2 * h; ctx.lineTo(x1, 0.1 * u); ctx.lineTo((x0 + x1) / 2, 0.4 * u); ctx.lineTo(x0, 0.1 * u); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // mushrooms: the cap is on the side the angle's left hand points to (up for a level one)
    G.shrooms.forEach((s, i) => {
      const k = clamp01((time - (squash[i] ?? -9)) / 0.3), sq = k < 1 ? Math.sin(k * Math.PI) * 0.35 : 0;
      ctx.save(); ctx.translate(X(s.x), Y(s.y)); ctx.rotate(s.a);
      const h = s.half * u;
      ctx.fillStyle = '#f4ead8'; ctx.strokeStyle = '#8a6a4a'; ctx.lineWidth = 0.06 * u;
      ctx.beginPath(); ctx.roundRect(-h * 0.3, 0, h * 0.6, 0.55 * u, 0.12 * u); ctx.fill(); ctx.stroke();
      ctx.scale(1 + sq * 0.25, 1 - sq);
      ctx.fillStyle = '#ff6f4a'; ctx.strokeStyle = '#a8331e';
      ctx.beginPath(); ctx.moveTo(-h, 0.12 * u); ctx.bezierCurveTo(-h, -0.75 * u, h, -0.75 * u, h, 0.12 * u); ctx.quadraticCurveTo(0, 0.28 * u, -h, 0.12 * u); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffe9d6';
      for (const [fx, fy, r] of [[-0.5, -0.12, 0.13], [0.05, -0.34, 0.16], [0.55, -0.1, 0.11]]) { ctx.beginPath(); ctx.ellipse(fx * h, fy * u, r * u, r * 0.75 * u, 0, 0, TAU); ctx.fill(); }
      ctx.restore();
    });
    // blowers: a bellflower that puffs along its direction
    for (const b of game.blowers) {
      const k = b.puff > 0 ? Math.sin((1 - b.puff / PUFF_TIME) * Math.PI) : 0;
      ctx.save(); ctx.translate(X(b.x), Y(b.y)); ctx.rotate(b.a); ctx.scale(1 + k * 0.18, 1 - k * 0.12);
      ctx.strokeStyle = '#2e5a8a'; ctx.lineWidth = 0.07 * u;
      ctx.fillStyle = '#3f8a4a'; ctx.beginPath(); ctx.arc(-0.5 * u, 0, 0.2 * u, 0, TAU); ctx.fill();
      ctx.fillStyle = '#6fb6ff';
      ctx.beginPath(); ctx.moveTo(-0.5 * u, -0.16 * u); ctx.quadraticCurveTo(0.1 * u, -0.25 * u, 0.5 * u, -0.62 * u); ctx.quadraticCurveTo(0.72 * u, 0, 0.5 * u, 0.62 * u); ctx.quadraticCurveTo(0.1 * u, 0.25 * u, -0.5 * u, 0.16 * u); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#2e6ab0'; ctx.beginPath(); ctx.ellipse(0.5 * u, 0, 0.13 * u, 0.5 * u, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    // stars
    for (const s of game.stars) {
      if (s.got || s.gone) continue;
      const k = 1 + Math.sin(time * 3 + s.x) * 0.06;
      if (s.ttl) {
        const left = clamp01(1 - game.t / s.ttl);
        ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 0.1 * u;
        ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), 0.72 * u, 0, TAU); ctx.stroke();
        ctx.strokeStyle = left < 0.3 ? '#ff6a5a' : '#fff'; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), 0.72 * u, -Math.PI / 2, -Math.PI / 2 + left * TAU); ctx.stroke();
      }
      stamp(ctx, star, X(s.x), Y(s.y), k);
    }
    // bubbles waiting for the apple
    for (const b of game.bubbles) if (!b.got) bubble(ctx, X(b.x), Y(b.y + Math.sin(time * 2 + b.x) * 0.05), BUBBLE_R * u);

    // vines: the cut pieces fade, then the whole ones and their pegs
    for (const p of game.cutRopes) vine(ctx, p.xs, p.ys, p.xs.length - 1, u, clamp01(1 - p.age / CUT_FADE));
    for (const r of game.ropes) if (r.nodes) vine(ctx, r.nodes.xs, r.nodes.ys, r.n, u, 1);
    for (const r of G.ropes) peg(ctx, r.x, r.y, u, false);
    for (const b of game.buds) peg(ctx, b.x, b.y, u, true);

    // the hedgehog
    const gx = G.goal.x, gy = G.goal.y, dx = a.x - gx, dy = a.y - gy, d = Math.hypot(dx, dy) || 1;
    const snap = game.state === 'won' && time - hogAt < SNAP;
    // the try for an apple flying by
    const since = miss ? time - miss.at : 9;
    if (game.state === 'play') {
      if (d < REACH && since > LUNGE) {
        if (!near || d < near) near = d;
        else if (d > near + GONE && since > SULK) { miss = { at: time, x: dx / d, y: dy / d }; missed = true; near = 0; }
      } else if (d >= REACH) near = 0;
    } else near = 0;
    const lunge = miss && time - miss.at < LUNGE ? Math.sin(((time - miss.at) / LUNGE) * Math.PI) : 0;
    const sulk = game.state === 'play' && miss && !lunge && time - miss.at < SULK;
    const mood = game.state === 'won' ? (snap ? 'idle' : time - hogAt < 1.4 ? 'chew' : 'idle') : game.state === 'lost' || sulk ? 'sad' : 'idle';
    // leaning to the apple while it is near, the jump of the try, the droop after it
    const lean = game.state === 'play' && !sulk && !lunge ? clamp01((REACH - d) / 1.6) * 0.16 : 0;
    const ox = lunge ? miss.x * lunge * 0.55 : (dx / d) * lean, oy = lunge ? miss.y * lunge * 0.55 : sulk ? 0.07 * Math.min(1, (time - miss.at - LUNGE) / 0.2) : (dy / d) * lean;
    const mouth = snap ? 1 : lunge ? (time - miss.at < LUNGE * 0.55 ? 1 : 0) : game.state === 'play' && !sulk ? clamp01((4.4 - d) / 2.4) : 0;
    // its tuft of grass, wherever it sits
    ctx.fillStyle = T.ink; ctx.globalAlpha = 0.25;
    ctx.beginPath(); ctx.ellipse(X(gx), Y(gy + 0.86), 1.5 * u, 0.3 * u, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = T.ground; ctx.strokeStyle = T.ink; ctx.lineWidth = 0.06 * u;
    ctx.beginPath(); ctx.moveTo(X(gx - 1.45), Y(gy + 0.8));
    for (let i = 0; i < 8; i++) { const x0 = gx - 1.45 + i * 0.3625; ctx.quadraticCurveTo(X(x0 + 0.18), Y(gy + 0.28 - 0.14 * Math.sin(i * 2.4) - 0.16 * Math.sin(((i + 0.5) / 8) * Math.PI)), X(x0 + 0.3625), Y(gy + 0.8)); }
    ctx.quadraticCurveTo(X(gx), Y(gy + 1.2), X(gx - 1.45), Y(gy + 0.8));
    ctx.fill(); ctx.stroke();
    ctx.save(); ctx.translate(X(gx + ox), Y(gy + oy));
    ctx.rotate((lunge ? miss.x * lunge * 0.22 : (dx / d) * lean * 0.5) + (sulk ? Math.sin(time * 2.2) * 0.03 : 0));
    if (lunge) ctx.scale(1 + lunge * 0.06, 1 + lunge * 0.06);
    paintHog(ctx, 0.95 * u, { lx: sulk ? 0 : dx / d, ly: sulk ? 0.9 : dy / d, open: mouth, mood, t: time });
    ctx.restore();

    // the apple
    if (game.state !== 'won' && !(game.state === 'lost' && game.why === 'thorn')) {
      ctx.save(); ctx.translate(X(a.x), Y(a.y)); ctx.rotate(a.turn);
      stamp(ctx, apple, 0, 0);
      ctx.restore();
      if (a.bubble) bubble(ctx, X(a.x), Y(a.y), BUBBLE_R * u);
    }

    if (miss && !miss.sighed && time - miss.at > LUNGE + 0.25 && game.state === 'play') {
      miss.sighed = true;
      for (let i = 0; i < 3; i++) parts.push({ x: gx + 0.25 + i * 0.12, y: gy + 0.1, vx: 0.9 + i * 0.3, vy: -0.5 - i * 0.2, g: 0, life: 0.7, age: 0, size: 0.16 - i * 0.03, col: 'rgba(255,255,255,.75)', rot: 0 });
    }
    // a caught apple flies the last bit into the mouth, getting smaller
    if (game.state === 'won' && eaten && time - hogAt < SNAP) {
      const k = (time - hogAt) / SNAP, q = k * k;
      ctx.save(); ctx.translate(X(eaten.x + (gx - eaten.x) * q), Y(eaten.y + (gy - eaten.y) * q)); ctx.rotate(a.turn + k * 3);
      stamp(ctx, apple, 0, 0, 1 - 0.75 * q);
      ctx.restore();
    }

    // rings and bits
    for (const r of rings) {
      const k = (time - r.at) / 0.45;
      if (k >= 1) continue;
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = r.col; ctx.lineWidth = 0.1 * u * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(X(r.x), Y(r.y), (0.4 + ease(k) * r.r) * u, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (rings.length && time - rings[0].at > 0.5) rings = rings.filter((r) => time - r.at < 0.5);
    let live = 0;
    for (const p of parts) {
      p.age += dt;
      if (p.age >= p.life) continue;
      live++;
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      const k = 1 - p.age / p.life;
      ctx.globalAlpha = k;
      if (p.streak) {
        ctx.strokeStyle = p.col; ctx.lineWidth = 0.07 * u; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(X(p.x), Y(p.y)); ctx.lineTo(X(p.x - p.vx * 0.04), Y(p.y - p.vy * 0.04)); ctx.stroke();
      } else {
        ctx.fillStyle = p.col;
        ctx.save(); ctx.translate(X(p.x), Y(p.y)); ctx.rotate(p.rot + p.age * 6);
        ctx.fillRect(-p.size * u * 0.5, -p.size * u * 0.5, p.size * u, p.size * u * 0.7);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    if (live === 0 && parts.length) parts = [];

    // the finger's trace
    while (trail.length && time - trail[0].at > 0.22) trail.shift();
    if (trail.length > 1) {
      ctx.lineCap = 'round';
      for (let i = 1; i < trail.length; i++) {
        if (trail[i - 1].end) continue;
        const k = clamp01(1 - (time - trail[i].at) / 0.22);
        ctx.strokeStyle = `rgba(255,255,255,${0.85 * k})`; ctx.lineWidth = (2 + 5 * k);
        ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
      }
    }

    if (hint) drawHint(ctx, game, hint, time, u);
  }

  function bubble(ctx, x, y, r) {
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,.1)'); g.addColorStop(0.8, 'rgba(190,235,255,.28)'); g.addColorStop(1, 'rgba(255,255,255,.75)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1.5, r * 0.07);
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, r * 0.12);
    ctx.beginPath(); ctx.arc(x, y, r * 0.7, Math.PI * 1.1, Math.PI * 1.42); ctx.stroke();
  }

  // a hand that shows what to do, with no words: a swipe across the first vine, or a tap
  function hand(ctx, x, y, u, down) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.35);
    const s = u * (down ? 0.9 : 1);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#27364a'; ctx.lineWidth = 0.07 * u;
    ctx.beginPath(); ctx.roundRect(-0.17 * s, 0, 0.34 * s, 0.85 * s, 0.17 * s); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(-0.36 * s, 0.6 * s, 0.84 * s, 0.75 * s, 0.26 * s); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  function drawHint(ctx, game, hint, time, u) {
    const k = (time % 1.8) / 1.8;
    if (hint === 'swipe' && game.ropes.length) {
      const r = game.ropes[0], a = game.apple, mx = (r.x + a.x) / 2, my = (r.y + a.y) / 2;
      const nx = -(a.y - r.y), ny = a.x - r.x, n = Math.hypot(nx, ny) || 1, q = clamp01((k - 0.15) / 0.5), e = q * q * (3 - 2 * q);
      const x = X(mx + (nx / n) * (e * 3 - 1.5)), y = Y(my + (ny / n) * (e * 3 - 1.5));
      ctx.globalAlpha = k < 0.1 ? k * 10 : k > 0.8 ? (1 - k) * 5 : 1;
      ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 0.12 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(X(mx - (nx / n) * 1.5), Y(my - (ny / n) * 1.5)); ctx.lineTo(x, y); ctx.stroke();
      hand(ctx, x, y, u, true);
      ctx.globalAlpha = 1;
    } else if (hint === 'pop' || hint === 'puff' || hint === 'flip') {
      const p = hint === 'pop' ? game.apple : hint === 'flip' ? game.level.flip : game.blowers[0];
      if (!p) return;
      const down = k > 0.45 && k < 0.7;
      if (down) { ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 0.09 * u; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (0.5 + (k - 0.45) * 3) * u, 0, TAU); ctx.stroke(); }
      hand(ctx, X(p.x + 0.25), Y(p.y + 0.2 + (down ? 0 : 0.35)), u, down);
    }
  }

  return { L, layout, draw, clear, onEvent, trace, liftTrace, toWorld, starGot: () => lastGot, takeMiss: () => { const m = missed; missed = false; return m; } };
}
