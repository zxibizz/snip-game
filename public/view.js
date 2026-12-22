// The picture: where the field is on the screen, and the drawing of a level.
//
// Lengths in the layout are CSS px; the canvas transform carries the density. The look is cut paper: every thing is
// one to three plain shapes with a thin flat shadow under it, on one plain sheet per chapter — day sheets first,
// evening ones for the last chapters. Nothing is drawn on the sheet: whatever is on it takes part in the game.
// The sheet is a cached layer; the apple and the star are sprites.
import { W, H, APPLE_R, STAR_R, BUBBLE_R, BURROW_R, PUFF_TIME, CUT_FADE } from './core.js';

const TAU = Math.PI * 2;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (k) => 1 - (1 - k) * (1 - k);
// what a thing is made of, by day and in the evening
const DAY = {
  night: false, flat: 'rgba(255, 255, 255, .62)', tile: '#fff', shadow: 'rgba(60, 60, 50, .11)', bud: '#d9749f', star: '#f2b632', apple: '#e2574c', leaf: '#5fa35a',
  bubble: 'rgba(255, 255, 255, .42)', rim: '#fff', air: '#86b0bd', thorn: '#6a5a78', stem: '#eedcc0', cap: '#ef8a5a', horn: '#6f9fd8', hornIn: '#4f7cb8', hole: '#40505a',
  sign: '#4a9f92', onSign: '#fff', coat: '#8a6650', face: '#f8e6cc', eye: '#3a2a22', mouth: '#a04a4a', spikes: 11, long: 1.28, soft: 0.14,
};
const EVENING = {
  ...DAY, night: true, flat: 'rgba(255, 255, 255, .1)', tile: 'rgba(255, 255, 255, .14)', shadow: 'rgba(6, 8, 24, .2)', bud: '#f09bbd', star: '#ffd166', apple: '#f26a5b', leaf: '#8ccf8a',
  bubble: 'rgba(170, 215, 255, .16)', rim: '#cfe6fb', air: '#cfe6fb', thorn: '#a08ccc', stem: '#f1e3c6', cap: '#f59a62', horn: '#7fb2ea', hornIn: '#4f7fbd', hole: '#141d31',
  sign: '#6fd0c4', onSign: '#1d3040', coat: '#c9966e', face: '#fbeed8', eye: '#26334d', mouth: '#b25757', spikes: 9, long: 1.3, soft: 0.2, rope: '#f1e3c6', ink: '#f6ead2', title: '#f6ead2',
};
// a chapter's sheet, the ink of its words and buttons, its vines
export const THEMES = [
  { ...DAY, page: '#dfeadd', ink: '#35574a', title: '#3f6b57', rope: '#6b8f63' },
  { ...DAY, page: '#f3e4cf', ink: '#664a36', title: '#a2643f', rope: '#7d8f55' },
  { ...DAY, page: '#d8e5ee', ink: '#34506b', title: '#3f6889', rope: '#5c8c7a' },
  { ...EVENING, page: '#26334d' },
  { ...EVENING, page: '#382b4b', thorn: '#b79ade', eye: '#382b4b' },
  { ...EVENING, page: '#1d3f42', eye: '#1d3f42' },
];
const BURROWS = ['#f2ad52', '#5fc4b8', '#e88bb3'];   // the rim of each pair
const SNAP = 0.16;   // seconds a caught apple takes to the mouth
// The hedgehog tries for an apple that comes close: it leans to it inside REACH, and when the apple gets away
// (GONE farther than it came) it lunges, bites the air (LUNGE s) and is sad about it (SULK s).
const REACH = 3.1, GONE = 0.35, LUNGE = 0.3, SULK = 1.5;

const disc = (ctx, x, y, r, col, ry = r) => { ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, r, ry, 0, 0, TAU); ctx.fill(); };
// The flat shadow of a shape: the shape itself twice, a little lower each time. a: the angle the canvas is turned by,
// so that every shadow falls straight down the screen. line: the width of the shape's soft edge.
function shade(ctx, P, path, unit, a = 0, line = 0) {
  ctx.fillStyle = ctx.strokeStyle = P.shadow; ctx.lineWidth = line;
  for (const d of [0.05, 0.1]) {
    const x = Math.sin(a) * d * unit, y = Math.cos(a) * d * unit;
    ctx.translate(x, y); ctx.fill(path); if (line) ctx.stroke(path); ctx.translate(-x, -y);
  }
}
export function paintStar(ctx, r, P = THEMES[0]) {
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = (i % 2 ? 0.5 : 0.88) * r; ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
  ctx.closePath();
  ctx.fillStyle = ctx.strokeStyle = P.star; ctx.lineWidth = r * 0.34; ctx.fill(); ctx.stroke();
}
export function paintApple(ctx, r, P = THEMES[0]) {
  disc(ctx, 0, 0, r, P.apple);
  ctx.fillStyle = P.leaf;
  ctx.beginPath(); ctx.moveTo(0, -r * 0.8); ctx.quadraticCurveTo(r * 0.1, -r * 1.6, r * 0.95, -r * 1.45); ctx.quadraticCurveTo(r * 0.8, -r * 0.7, 0, -r * 0.8); ctx.fill();
}
// The hedgehog, facing us; (0, 0) is its mouth, s its size. lx, ly: where it looks (−1..1 each way); open: the mouth
// 0..1; mood: 'idle', 'chew', 'sad'; t: seconds, for blinking and chewing.
const coats = new Map();
function coatOf(P) {   // one shape: a fan of soft spikes over a body that is flat at the bottom
  let p = coats.get(P);
  if (p) return p;
  p = new Path2D();
  const n = P.spikes * 2, a0 = Math.PI * 0.97, at = (i) => { const a = a0 + (i / n) * Math.PI * 1.06, q = i % 2 ? P.long : 1.04; return [Math.cos(a) * q * 1.05, MIDDLE + Math.sin(a) * q]; };
  p.moveTo(-0.66, 0.55);
  p.quadraticCurveTo(-1.2, 0.55, ...at(0));
  for (let i = 1; i <= n; i++) p.lineTo(...at(i));
  p.quadraticCurveTo(1.2, 0.55, 0.66, 0.55);
  p.closePath();
  coats.set(P, p);
  return p;
}
const MIDDLE = -0.42;   // the middle of the hedgehog's body above its mouth
export function paintHog(ctx, s, { lx = 0, ly = 0, open = 0, mood = 'idle', t = 0 } = {}, P = THEMES[0]) {
  const bob = mood === 'chew' ? Math.abs(Math.sin(t * 14)) * 0.05 : 0, coat = coatOf(P);
  ctx.save();
  ctx.scale(s, s); ctx.translate(0, bob);
  ctx.lineJoin = ctx.lineCap = 'round';
  shade(ctx, P, coat, 1.2, 0, P.soft);
  ctx.fillStyle = ctx.strokeStyle = P.coat; ctx.lineWidth = P.soft; ctx.fill(coat); ctx.stroke(coat);
  disc(ctx, 0, MIDDLE + 0.2, 0.8, P.face, 0.72);
  const blink = mood === 'idle' && t % 3.4 > 3.25, ey = MIDDLE + 0.02;
  ctx.strokeStyle = P.eye; ctx.lineWidth = 0.075;
  for (const k of [-1, 1]) {
    const ex = k * 0.33;
    if (mood === 'chew' || blink) {
      ctx.beginPath();
      if (mood === 'chew') ctx.arc(ex, ey + 0.05, 0.12, Math.PI * 1.1, Math.PI * 1.9); else { ctx.moveTo(ex - 0.1, ey); ctx.lineTo(ex + 0.1, ey); }
      ctx.stroke();
      continue;
    }
    disc(ctx, ex + lx * 0.07, ey + ly * 0.07, 0.1, P.eye);
    if (mood === 'sad') { ctx.beginPath(); ctx.moveTo(ex - k * 0.12, ey - 0.27); ctx.lineTo(ex + k * 0.14, ey - 0.19); ctx.stroke(); }   // brows up in the middle: sad, not cross
  }
  disc(ctx, lx * 0.05, MIDDLE + 0.27 + ly * 0.03, 0.13, P.eye, 0.1);
  if (mood === 'sad') { ctx.beginPath(); ctx.arc(0, 0.17, 0.16, Math.PI * 1.17, Math.PI * 1.83); ctx.stroke(); }
  else {
    const o = mood === 'chew' ? 0.15 + Math.abs(Math.sin(t * 14)) * 0.3 : open;
    if (o < 0.08) { ctx.beginPath(); ctx.arc(0, 0, 0.17, 0.5, Math.PI - 0.5); ctx.stroke(); }
    else disc(ctx, 0, 0.1, 0.12 + o * 0.14, P.mouth, 0.05 + o * 0.17);
  }
  ctx.restore();
}

// a twig with thorns, h: half its length
function twig(h) {
  const p = new Path2D(), n = Math.max(2, Math.round((h * 2) / 0.36)), w = (2 * h) / n;
  p.roundRect(-h, -0.09, 2 * h, 0.18, 0.09);
  for (let i = 0; i < n; i++) {   // both kinds go round the same way as the stem, or they would cut holes in it
    const x = -h + (i + 0.5) * w;
    p.moveTo(x - 0.17, 0);
    if (i % 2) { p.lineTo(x + 0.17, 0); p.lineTo(x, 0.44); } else { p.lineTo(x, -0.44); p.lineTo(x + 0.17, 0); }
    p.closePath();
  }
  return p;
}
let horn = null;
function hornPath() {
  if (horn) return horn;
  horn = new Path2D();
  horn.moveTo(-0.5, -0.17); horn.quadraticCurveTo(0.1, -0.2, 0.5, -0.6); horn.quadraticCurveTo(0.66, 0, 0.5, 0.6); horn.quadraticCurveTo(0.1, 0.2, -0.5, 0.17); horn.quadraticCurveTo(-0.66, 0, -0.5, -0.17);
  return horn;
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
      apple = sprite((g, r) => paintApple(g, r, T), APPLE_R * L.u, c.dpr, 1.7);
      star = sprite((g, r) => paintStar(g, r, T), STAR_R * L.u, c.dpr, 1.2);
      layer = document.createElement('canvas'); layer.width = c.W; layer.height = c.H;
      paintLayer(layer.getContext('2d'), c.dpr);
    }
    return L;
  }

  // the sheet: one colour and the paper's grain, which is only just there
  function paintLayer(ctx, dpr) {
    const n = 160, tile = document.createElement('canvas'); tile.width = tile.height = n;
    const g = tile.getContext('2d'), img = g.createImageData(n, n);
    let seed = 7;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = seed & 64 ? 255 : 0; img.data[i + 3] = (seed >> 8) % 9;
    }
    g.putImageData(img, 0, 0);
    ctx.fillStyle = T.page; ctx.fillRect(0, 0, L.w * dpr, L.h * dpr);
    ctx.fillStyle = ctx.createPattern(tile, 'repeat'); ctx.fillRect(0, 0, L.w * dpr, L.h * dpr);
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
    if (e.type === 'cut') burst(e.x, e.y, 5, [T.rope], 3, 0.45, 0.13);
    else if (e.type === 'star') { burst(e.x, e.y, 10, [T.star], 5, 0.6, 0.16, 4); rings.push({ x: e.x, y: e.y, at: time, col: T.star, r: 1.3 }); lastGot = time; }
    else if (e.type === 'fade') burst(e.x, e.y, 6, [T.air], 2, 0.4, 0.1, 0);
    else if (e.type === 'pop') { burst(e.x, e.y, 12, [T.air], 6, 0.4, 0.1, 6); rings.push({ x: e.x, y: e.y, at: time, col: T.air, r: 1.5 }); }
    else if (e.type === 'bubble') rings.push({ x: e.x, y: e.y, at: time, col: T.air, r: 1.2 });
    else if (e.type === 'grab') rings.push({ x: e.x, y: e.y, at: time, col: T.bud, r: game.buds[e.i].r });
    else if (e.type === 'bounce') squash[e.i] = time;
    else if (e.type === 'burrow') { rings.push({ x: e.x, y: e.y, at: time, col: T.ink, r: 1.1 }, { x: e.tx, y: e.ty, at: time, col: T.ink, r: 1.4 }); burst(e.tx, e.ty, 8, [T.star], 4, 0.4, 0.1, 0); }
    else if (e.type === 'flip') { flipAt = time; rings.push({ x: e.x, y: e.y, at: time, col: T.sign, r: 1.3 }); }
    else if (e.type === 'puff') {
      const b = game.blowers[e.i];
      for (let i = 0; i < 9; i++) {
        const side = (Math.random() * 2 - 1) * 0.5, v = 9 + Math.random() * 7;
        parts.push({ x: b.x + b.dx * 0.6 - b.dy * side, y: b.y + b.dy * 0.6 + b.dx * side, vx: b.dx * v, vy: b.dy * v, g: 0, life: 0.3 + Math.random() * 0.2, age: 0, size: 0.5, col: T.air, streak: true });
      }
    } else if (e.type === 'eat') { hogAt = time; eaten = { x: e.x, y: e.y }; burst(game.level.goal.x, game.level.goal.y, 9, [T.apple, T.apple, T.leaf], 4, 0.5, 0.12); }
    else if (e.type === 'thorn') burst(e.x, e.y, 16, [T.apple, T.apple, T.apple, T.leaf], 7, 0.7, 0.2);
  }
  // the finger's trace while it cuts
  function trace(px, py, time) { trail.push({ x: px, y: py, at: time }); if (trail.length > 24) trail.shift(); }
  function liftTrace() { if (trail.length) trail[trail.length - 1].end = true; }

  function vine(ctx, xs, ys, n, u, alpha) {
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = T.rope; ctx.lineWidth = Math.max(2.5, 0.11 * u);
    ctx.beginPath(); ctx.moveTo(X(xs[0]), Y(ys[0]));
    for (let i = 1; i < n; i++) ctx.quadraticCurveTo(X(xs[i]), Y(ys[i]), X((xs[i] + xs[i + 1]) / 2), Y((ys[i] + ys[i + 1]) / 2));
    ctx.lineTo(X(xs[n]), Y(ys[n]));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  const round = (ctx, x, y, r, col, u) => { disc(ctx, x, y + 0.04 * u, r, T.shadow); disc(ctx, x, y + 0.08 * u, r, T.shadow); disc(ctx, x, y, r, col); };
  const peg = (ctx, x, y, u, bud) => round(ctx, X(x), Y(y), 0.2 * u, bud ? T.bud : T.rope, u);

  // opts: time; dt; theme; hint: 'swipe' | 'pop' | 'puff' | null; calm: no apple, no vines (behind the menu)
  function draw(c, game, { time = 0, dt = 0, hint = null } = {}) {
    const { ctx, dpr } = c, u = L.u, a = game.apple, G = game.level;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(layer, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = 'round';

    // how far the buds reach
    for (const b of game.buds) if (!b.used) { ctx.globalAlpha = (T.night ? 0.15 : 0.17) + Math.sin(time * 2.4) * 0.025; disc(ctx, X(b.x), Y(b.y), b.r * u, T.bud); ctx.globalAlpha = 1; }
    // burrows: a dark hole in a rim of its pair's colour, a slow swirl in it
    G.burrows.forEach((pair, i) => {
      const rim = BURROWS[i % BURROWS.length], r = BURROW_R * 1.3 * u;
      for (const h of pair) {
        const x = X(h.x), y = Y(h.y);
        disc(ctx, x, y, r, rim); disc(ctx, x, y, r * 0.74, T.hole);
        ctx.strokeStyle = rim; ctx.globalAlpha = 0.5; ctx.lineWidth = 0.06 * u; ctx.lineCap = 'round';
        for (let k = 0; k < 2; k++) { const a0 = time * 1.6 + k * Math.PI; ctx.beginPath(); ctx.arc(x, y, r * 0.4, a0, a0 + 1.9); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
    });
    // the weathercock: a round sign with an arrow showing which way things fall now
    if (G.flip) {
      const x = X(G.flip.x), y = Y(G.flip.y), k = clamp01((time - flipAt) / 0.3), turn = (game.down > 0 ? 0 : Math.PI) + (1 - ease(k)) * Math.PI;
      round(ctx, x, y, 0.72 * u, T.sign, u);
      ctx.save(); ctx.translate(x, y); ctx.rotate(turn); ctx.scale(u, u);
      ctx.strokeStyle = T.onSign; ctx.lineWidth = 0.15; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, -0.34); ctx.lineTo(0, 0.34); ctx.moveTo(-0.28, 0.07); ctx.lineTo(0, 0.35); ctx.lineTo(0.28, 0.07); ctx.stroke();
      ctx.restore();
    }
    // thorns: a twig with sharp spikes to both sides in turn
    for (const s of G.thorns) {
      ctx.save(); ctx.translate(X(s.x), Y(s.y)); ctx.rotate(s.a); ctx.scale(u, u);
      const p = s.path ||= twig(s.half);
      shade(ctx, T, p, 0.8, s.a);
      ctx.fillStyle = T.thorn; ctx.fill(p);
      ctx.restore();
    }
    // mushrooms: the cap is on the side the angle's left hand points to (up for a level one)
    G.shrooms.forEach((s, i) => {
      const k = clamp01((time - (squash[i] ?? -9)) / 0.3), sq = k < 1 ? Math.sin(k * Math.PI) * 0.35 : 0;
      ctx.save(); ctx.translate(X(s.x), Y(s.y)); ctx.rotate(s.a); ctx.scale(u, u);
      const h = s.half, stem = new Path2D(), cap = new Path2D();
      stem.roundRect(-h * 0.26, 0, h * 0.52, 0.55, 0.16);
      shade(ctx, T, stem, 0.8, s.a); ctx.fillStyle = T.stem; ctx.fill(stem);
      ctx.scale(1 + sq * 0.25, 1 - sq);
      cap.moveTo(-h, 0.06); cap.bezierCurveTo(-h, -0.72, h, -0.72, h, 0.06); cap.quadraticCurveTo(h, 0.18, h - 0.14, 0.18); cap.lineTo(-h + 0.14, 0.18); cap.quadraticCurveTo(-h, 0.18, -h, 0.06);
      shade(ctx, T, cap, 0.8, s.a); ctx.fillStyle = T.cap; ctx.fill(cap);
      ctx.restore();
    });
    // blowers: a horn that puffs along its direction
    for (const b of game.blowers) {
      const k = b.puff > 0 ? Math.sin((1 - b.puff / PUFF_TIME) * Math.PI) : 0;
      ctx.save(); ctx.translate(X(b.x), Y(b.y)); ctx.rotate(b.a); ctx.scale(u * (1 + k * 0.18), u * (1 - k * 0.12));
      shade(ctx, T, hornPath(), 0.8, b.a);
      ctx.fillStyle = T.horn; ctx.fill(hornPath());
      disc(ctx, 0.5, 0, 0.1, T.hornIn, 0.5);
      ctx.restore();
    }
    // stars
    for (const s of game.stars) {
      if (s.got || s.gone) continue;
      const k = 1 + Math.sin(time * 3 + s.x) * 0.06;
      if (s.ttl) {
        const left = clamp01(1 - game.t / s.ttl);
        ctx.globalAlpha = 0.2; ctx.strokeStyle = T.ink; ctx.lineWidth = 0.09 * u;
        ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), 0.72 * u, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
        ctx.strokeStyle = left < 0.3 ? T.apple : T.ink; ctx.lineCap = 'round';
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
    ctx.save(); ctx.translate(X(gx + ox), Y(gy + oy));
    ctx.rotate((lunge ? miss.x * lunge * 0.22 : (dx / d) * lean * 0.5) + (sulk ? Math.sin(time * 2.2) * 0.03 : 0));
    if (lunge) ctx.scale(1 + lunge * 0.06, 1 + lunge * 0.06);
    paintHog(ctx, u, { lx: sulk ? 0 : dx / d, ly: sulk ? 0.9 : dy / d, open: mouth, mood, t: time }, T);
    ctx.restore();

    // the apple
    if (game.state !== 'won' && !(game.state === 'lost' && game.why === 'thorn')) {
      for (const d of [0.05, 0.1]) disc(ctx, X(a.x), Y(a.y + d), APPLE_R * u, T.shadow);
      ctx.save(); ctx.translate(X(a.x), Y(a.y)); ctx.rotate(a.turn);
      stamp(ctx, apple, 0, 0);
      ctx.restore();
      if (a.bubble) bubble(ctx, X(a.x), Y(a.y), BUBBLE_R * u);
    }

    if (miss && !miss.sighed && time - miss.at > LUNGE + 0.25 && game.state === 'play') {
      miss.sighed = true;
      for (let i = 0; i < 3; i++) parts.push({ x: gx + 0.25 + i * 0.12, y: gy + 0.1, vx: 0.9 + i * 0.3, vy: -0.5 - i * 0.2, g: 0, life: 0.7, age: 0, size: 0.16 - i * 0.03, col: T.air, rot: 0 });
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
        ctx.globalAlpha = 0.6 * k; ctx.strokeStyle = T.ink; ctx.lineWidth = (2 + 5 * k);
        ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    if (hint) drawHint(ctx, game, hint, time, u);
  }

  function bubble(ctx, x, y, r) {
    disc(ctx, x, y, r, T.bubble);
    ctx.strokeStyle = T.rim; ctx.lineWidth = Math.max(1.5, r * 0.07);
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
  }

  // a hand that shows what to do, with no words: a swipe across the first vine, or a tap
  function hand(ctx, x, y, u, down) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.35);
    const s = u * (down ? 0.9 : 1);
    ctx.fillStyle = T.ink;
    ctx.beginPath(); ctx.roundRect(-0.17 * s, 0, 0.34 * s, 0.85 * s, 0.17 * s); ctx.fill();
    ctx.beginPath(); ctx.roundRect(-0.36 * s, 0.6 * s, 0.84 * s, 0.75 * s, 0.26 * s); ctx.fill();
    ctx.restore();
  }
  function drawHint(ctx, game, hint, time, u) {
    const k = (time % 1.8) / 1.8;
    if (hint === 'swipe' && game.ropes.length) {
      const r = game.ropes[0], a = game.apple, mx = (r.x + a.x) / 2, my = (r.y + a.y) / 2;
      const nx = -(a.y - r.y), ny = a.x - r.x, n = Math.hypot(nx, ny) || 1, q = clamp01((k - 0.15) / 0.5), e = q * q * (3 - 2 * q);
      const x = X(mx + (nx / n) * (e * 3 - 1.5)), y = Y(my + (ny / n) * (e * 3 - 1.5));
      const seen = k < 0.1 ? k * 10 : k > 0.8 ? (1 - k) * 5 : 1;
      ctx.globalAlpha = seen * 0.35; ctx.strokeStyle = T.ink; ctx.lineWidth = 0.12 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(X(mx - (nx / n) * 1.5), Y(my - (ny / n) * 1.5)); ctx.lineTo(x, y); ctx.stroke();
      ctx.globalAlpha = seen;
      hand(ctx, x, y, u, true);
      ctx.globalAlpha = 1;
    } else if (hint === 'pop' || hint === 'puff' || hint === 'flip') {
      const p = hint === 'pop' ? game.apple : hint === 'flip' ? game.level.flip : game.blowers[0];
      if (!p) return;
      const down = k > 0.45 && k < 0.7;
      if (down) { ctx.strokeStyle = T.ink; ctx.lineWidth = 0.09 * u; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (0.5 + (k - 0.45) * 3) * u, 0, TAU); ctx.stroke(); }
      hand(ctx, X(p.x + 0.25), Y(p.y + 0.2 + (down ? 0 : 0.35)), u, down);
    }
  }

  return { L, layout, draw, clear, onEvent, trace, liftTrace, toWorld, starGot: () => lastGot, takeMiss: () => { const m = missed; missed = false; return m; } };
}
