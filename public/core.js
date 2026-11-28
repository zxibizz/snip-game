// The rules, with no browser: an apple hangs on vines, the player cuts them, and the apple has to reach the hedgehog,
// picking up the three stars on its way.
//
// The field is W × H units, y grows downwards. The apple is one point mass moved in fixed steps (DT); a vine is a
// limit on its distance from a peg, so the same moves at the same moments always end the same way — the solver
// (tools/solve.mjs) and the tests replay levels on that. The vine's links (`nodes`) are only its picture: they hang
// between the peg and the apple and never pull on it; a game made with { visual: false } has none.
//
// Things in a level:
// - vines: from a peg to the apple, cut with a swipe;
// - buds: a peg with a ring around it that throws a vine to the apple when it comes inside the ring;
// - bubbles: the apple inside one floats up until the bubble is tapped;
// - blowers: a tap makes a puff of wind that pushes the apple along the blower's direction;
// - stars: three, picked up by touching; some stay only for a few seconds;
// - mushrooms: the apple bounces off them; thorns: the apple is lost on them;
// - burrows: two holes, the apple that falls into one flies out of the other as fast as it went in, and the
//   vines on it let go;
// - the weathercock: a tap turns the pull of the earth over — the apple falls up (and a bubble sinks) until the
//   next tap.
// The apple is also lost when it leaves the field.
export const W = 10, H = 17;
export const DT = 1 / 120;
export const APPLE_R = 0.5, STAR_R = 0.45, BUBBLE_R = 0.8;
// how near the hedgehog's mouth the apple is caught: wider than the face, so an apple flying by is snapped up
export const EAT_R = 1.3;
export const G = 20;              // gravity, units/s²
const DRAG = 0.12;                // of the speed per second, in the air
const BUOY = 8, BUBBLE_DRAG = 2.5;   // a bubble: up at BUOY, the speed settles at BUOY / BUBBLE_DRAG
export const PUFF_TIME = 0.3, PUFF_RANGE = 5.5, PUFF_HALF = 1.1;
const PUFF_ACC = 42, PUFF_BUBBLE = 1.5;   // a bubble is light: the wind takes it more
const BOUNCE = 0.92, BOUNCE_MIN = 8.5, PAD = 0.14;   // a mushroom gives back most of the speed, and never less than MIN
const LINK = 0.36;                // a vine's link, units
const FADE = 0.7;                 // seconds a cut vine is still seen
const OUT = 2;                    // how far off the field the apple is lost
export const BURROW_R = 0.62;     // the apple's middle this near a burrow goes through
const FLIP_WAIT = 0.25;           // seconds between two turns of the weathercock
const rad = (deg) => (deg * Math.PI) / 180;

// the nearest point of the segment a–b to p, as its share 0..1 of the way
function along(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  if (l2 === 0) return 0;
  const k = ((px - ax) * dx + (py - ay) * dy) / l2;
  return k < 0 ? 0 : k > 1 ? 1 : k;
}
const cross = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
// the distance between the segments a–b and c–d
export function segDist(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = cross(cx, cy, dx, dy, ax, ay), d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy), d4 = cross(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  let m = Infinity;
  for (const [px, py, qx, qy, rx, ry] of [[ax, ay, cx, cy, dx, dy], [bx, by, cx, cy, dx, dy], [cx, cy, ax, ay, bx, by], [dx, dy, ax, ay, bx, by]]) {
    const k = along(px, py, qx, qy, rx, ry);
    m = Math.min(m, Math.hypot(px - (qx + (rx - qx) * k), py - (qy + (ry - qy) * k)));
  }
  return m;
}

// A level as written in levels.js, with the defaults filled in. Angles are in degrees: 0 points right, 90 down.
export function normalize(level) {
  const [ax, ay] = level.apple;
  const seg = ([x, y, deg = 0, half = 0.9]) => {
    const a = rad(deg), cx = Math.cos(a), sy = Math.sin(a);
    return { x, y, a, half, x0: x - cx * half, y0: y - sy * half, x1: x + cx * half, y1: y + sy * half };
  };
  return {
    apple: { x: ax, y: ay },
    goal: { x: level.goal[0], y: level.goal[1] },
    // a vine as long as the way to the apple unless a length is given (longer: it hangs loose at the start)
    ropes: (level.ropes || []).map(([x, y, len]) => ({ x, y, len: len ?? Math.hypot(ax - x, ay - y) })),
    buds: (level.buds || []).map(([x, y, r = 2]) => ({ x, y, r })),
    // a star with a third number is there only for that many seconds from the start
    stars: (level.stars || []).map(([x, y, ttl = 0]) => ({ x, y, ttl })),
    bubbles: (level.bubbles || []).map(([x, y]) => ({ x, y })),
    blowers: (level.blowers || []).map(([x, y, deg = 0]) => ({ x, y, a: rad(deg), dx: Math.cos(rad(deg)), dy: Math.sin(rad(deg)) })),
    shrooms: (level.shrooms || []).map(seg),
    thorns: (level.thorns || []).map(seg),
    // each burrow is a pair of holes: [x1, y1, x2, y2]
    burrows: (level.burrows || []).map(([x1, y1, x2, y2]) => [{ x: x1, y: y1 }, { x: x2, y: y2 }]),
    flip: level.flip ? { x: level.flip[0], y: level.flip[1] } : null,
  };
}

class Rope {
  // id: 'r<n>' for a vine of the level, 'b<n>' for the vine of bud n
  constructor(id, peg, len, apple, visual) {
    this.id = id; this.x = peg.x; this.y = peg.y; this.len = len;
    this.n = Math.max(2, Math.ceil(len / LINK));
    this.nodes = null;
    if (visual) {
      // n links, n + 1 nodes from the peg to the apple; a loose vine starts as a straight line and sags by itself
      const n = this.n, xs = new Float64Array(n + 1), ys = new Float64Array(n + 1);
      for (let i = 0; i <= n; i++) { xs[i] = peg.x + ((apple.x - peg.x) * i) / n; ys[i] = peg.y + ((apple.y - peg.y) * i) / n; }
      this.nodes = { xs, ys, pxs: xs.slice(), pys: ys.slice() };
    }
  }
}

// a hanging piece of vine: Verlet points under gravity, held at the first point, the last one, or both
function swing(c, rest, firstX, firstY, lastX, lastY, down = 1) {
  const { xs, ys, pxs, pys } = c, n = xs.length - 1;
  for (let i = 0; i <= n; i++) {
    const vx = (xs[i] - pxs[i]) * 0.985, vy = (ys[i] - pys[i]) * 0.985;
    pxs[i] = xs[i]; pys[i] = ys[i];
    xs[i] += vx; ys[i] += vy + G * down * DT * DT;
  }
  for (let it = 0; it < 6; it++) {
    if (firstX !== null) { xs[0] = firstX; ys[0] = firstY; }
    if (lastX !== null) { xs[n] = lastX; ys[n] = lastY; }
    for (let i = 0; i < n; i++) {
      const dx = xs[i + 1] - xs[i], dy = ys[i + 1] - ys[i], d = Math.hypot(dx, dy);
      if (d <= rest || d === 0) continue;
      const k = ((d - rest) / d) * 0.5, mx = dx * k, my = dy * k;
      const a = i === 0 && firstX !== null ? 0 : 1, b = i + 1 === n && lastX !== null ? 0 : 1;
      if (a + b === 0) continue;
      const wa = (2 * a) / (a + b), wb = (2 * b) / (a + b);
      xs[i] += mx * wa; ys[i] += my * wa; xs[i + 1] -= mx * wb; ys[i + 1] -= my * wb;
    }
  }
  if (firstX !== null) { xs[0] = firstX; ys[0] = firstY; }
  if (lastX !== null) { xs[n] = lastX; ys[n] = lastY; }
}

export class Game {
  constructor(level, { visual = true } = {}) {
    const L = (this.level = normalize(level));
    this.visual = visual;
    this.t = 0;
    this.state = 'play';   // play; won: the hedgehog has the apple; lost
    this.why = '';         // lost: 'out' or 'thorn'
    this.endAt = 0;
    this.apple = { x: L.apple.x, y: L.apple.y, px: L.apple.x, py: L.apple.y, bubble: false, turn: 0 };
    this.ropes = L.ropes.map((r, i) => new Rope('r' + i, r, r.len, L.apple, visual));
    this.cutRopes = [];    // pieces of cut vines, fading: only with visual
    this.buds = L.buds.map((b) => ({ ...b, used: false }));
    this.stars = L.stars.map((s) => ({ ...s, got: false, gone: false }));
    this.bubbles = L.bubbles.map((b) => ({ ...b, got: false }));
    this.blowers = L.blowers.map((b) => ({ ...b, puff: 0 }));
    this.down = 1;         // which way things fall: 1 down, −1 up (the weathercock)
    this.flipWait = 0;
    this.hole = null;      // the hole the apple has just come out of, until it is clear of it
    this.got = 0;
    this.moves = 0;        // what the player did: cuts, pops and puffs
    this.events = [];
  }

  get over() { return this.state !== 'play'; }

  // ---------- what the player does ----------
  // cut the vine with this id; link: where (for the picture)
  cut(id, link = -1) {
    const i = this.ropes.findIndex((r) => r.id === id);
    if (i < 0 || this.over) return false;
    const r = this.ropes[i];
    this.ropes.splice(i, 1);
    this.moves++;
    if (r.nodes) {
      const { xs, ys, pxs, pys } = r.nodes, k = link < 0 ? r.n >> 1 : Math.min(r.n - 1, link), rest = r.len / r.n;
      const part = (a, b, hold) => ({ xs: xs.slice(a, b), ys: ys.slice(a, b), pxs: pxs.slice(a, b), pys: pys.slice(a, b), rest, hold, x: r.x, y: r.y, age: 0 });
      this.cutRopes.push(part(0, k + 1, 'peg'), part(k + 1, r.n + 1, 'apple'));
      this.events.push({ type: 'cut', x: (xs[k] + xs[k + 1]) / 2, y: (ys[k] + ys[k + 1]) / 2 });
    } else this.events.push({ type: 'cut', x: (r.x + this.apple.x) / 2, y: (r.y + this.apple.y) / 2 });
    return true;
  }

  // a swipe from (x0, y0) to (x1, y1): every vine it crosses is cut; returns how many
  slice(x0, y0, x1, y1, reach = 0.12) {
    if (this.over) return 0;
    const hits = [];
    for (const r of this.ropes) {
      if (r.nodes) {
        const { xs, ys } = r.nodes;
        for (let i = 0; i < r.n; i++) {
          if (segDist(x0, y0, x1, y1, xs[i], ys[i], xs[i + 1], ys[i + 1]) <= reach) { hits.push([r.id, i]); break; }
        }
      } else if (segDist(x0, y0, x1, y1, r.x, r.y, this.apple.x, this.apple.y) <= reach) hits.push([r.id, -1]);
    }
    for (const [id, link] of hits) this.cut(id, link);
    return hits.length;
  }

  pop() {
    const a = this.apple;
    if (!a.bubble || this.over) return false;
    a.bubble = false;
    this.moves++;
    this.events.push({ type: 'pop', x: a.x, y: a.y });
    return true;
  }

  puff(i) {
    const b = this.blowers[i];
    if (!b || b.puff > 0 || this.over) return false;
    b.puff = PUFF_TIME;
    this.moves++;
    this.events.push({ type: 'puff', x: b.x, y: b.y, i });
    return true;
  }

  flip() {
    if (!this.level.flip || this.flipWait > 0 || this.over) return false;
    this.down = -this.down;
    this.flipWait = FLIP_WAIT;
    this.moves++;
    this.events.push({ type: 'flip', x: this.level.flip.x, y: this.level.flip.y, down: this.down });
    return true;
  }

  // A tap at (x, y): the bubble around the apple, a blower or the weathercock; returns 'pop', 'puff', 'flip' or null. reach: how far from
  // the thing the finger may land — a moving bubble is hard to hit, so the page gives a tap more room than a touch
  // that has only just come down.
  tap(x, y, reach = 1) {
    if (this.over) return null;
    const a = this.apple;
    if (a.bubble && Math.hypot(x - a.x, y - a.y) <= BUBBLE_R + reach && this.pop()) return 'pop';
    // of the weathercock and the blowers in reach, the one nearest to the finger
    let best = -2, near = Infinity;
    const f = this.level.flip, fd = f ? Math.hypot(x - f.x, y - f.y) : Infinity;
    if (fd <= 0.7 + reach && this.flipWait <= 0) { best = -1; near = fd; }
    for (let i = 0; i < this.blowers.length; i++) {
      const b = this.blowers[i], d = Math.hypot(x - b.x, y - b.y);
      if (d <= 0.4 + reach && d < near && b.puff <= 0) { best = i; near = d; }
    }
    if (best === -1) return this.flip() ? 'flip' : null;
    return best >= 0 && this.puff(best) ? 'puff' : null;
  }

  // ---------- time ----------
  // each: called before every step (the bot makes its moves there, at the exact moments)
  advance(dt, each = null) {
    this.acc = (this.acc || 0) + Math.min(dt, 0.1);
    while (this.acc >= DT) { if (each) each(); this.step(); this.acc -= DT; }
  }

  step() {
    this.t += DT;
    const a = this.apple, L = this.level;
    if (this.state !== 'won') {
      // the apple: gravity or the bubble's lift, wind, then the vines hold it
      if (this.flipWait > 0) this.flipWait -= DT;
      let ax = 0, ay = (a.bubble ? -BUOY : G) * this.down;
      for (const b of this.blowers) {
        if (b.puff <= 0) continue;
        b.puff -= DT;
        const rx = a.x - b.x, ry = a.y - b.y, far = rx * b.dx + ry * b.dy, side = Math.abs(rx * b.dy - ry * b.dx);
        if (far > -0.3 && far < PUFF_RANGE && side < PUFF_HALF + far * 0.1) {
          const k = PUFF_ACC * (1 - Math.max(0, far) / PUFF_RANGE) * (a.bubble ? PUFF_BUBBLE : 1);
          ax += b.dx * k; ay += b.dy * k;
        }
      }
      const keep = 1 - (a.bubble ? BUBBLE_DRAG : DRAG) * DT;
      let vx = (a.x - a.px) * keep, vy = (a.y - a.py) * keep;
      a.px = a.x; a.py = a.y;
      a.x += vx + ax * DT * DT; a.y += vy + ay * DT * DT;
      for (let it = 0; it < 4; it++) {
        for (const r of this.ropes) {
          const dx = a.x - r.x, dy = a.y - r.y, d = Math.hypot(dx, dy);
          if (d > r.len) { a.x = r.x + (dx / d) * r.len; a.y = r.y + (dy / d) * r.len; }
        }
      }
      if (this.state === 'play') {
        for (const s of L.shrooms) {
          const k = along(a.x, a.y, s.x0, s.y0, s.x1, s.y1), qx = s.x0 + (s.x1 - s.x0) * k, qy = s.y0 + (s.y1 - s.y0) * k;
          let nx = a.x - qx, ny = a.y - qy;
          const d = Math.hypot(nx, ny), min = APPLE_R + PAD;
          if (d >= min || d === 0) continue;
          nx /= d; ny /= d;
          vx = (a.x - a.px) / DT; vy = (a.y - a.py) / DT;
          const vn = vx * nx + vy * ny;
          a.x = qx + nx * min; a.y = qy + ny * min;
          if (vn < 0) {
            const out = Math.max(-vn * BOUNCE, BOUNCE_MIN);
            vx += (out - vn) * nx; vy += (out - vn) * ny;
            this.events.push({ type: 'bounce', x: qx, y: qy, i: L.shrooms.indexOf(s) });
          }
          a.px = a.x - vx * DT; a.py = a.y - vy * DT;
        }
        this.touch();
      }
      a.turn += (a.x - a.px) * 0.9;
    }
    if (this.visual) this.sway();
  }

  // what the apple meets where it is now
  touch() {
    const a = this.apple, L = this.level;
    for (const s of this.stars) {
      if (s.ttl && !s.got && !s.gone && this.t >= s.ttl) { s.gone = true; this.events.push({ type: 'fade', x: s.x, y: s.y }); }
      if (!s.got && !s.gone && Math.hypot(a.x - s.x, a.y - s.y) < APPLE_R + STAR_R) { s.got = true; this.got++; this.events.push({ type: 'star', x: s.x, y: s.y, n: this.got }); }
    }
    for (const b of this.bubbles) {
      if (!b.got && !a.bubble && Math.hypot(a.x - b.x, a.y - b.y) < APPLE_R + BUBBLE_R * 0.6) { b.got = true; a.bubble = true; this.events.push({ type: 'bubble', x: b.x, y: b.y }); }
    }
    for (let i = 0; i < this.buds.length; i++) {
      const b = this.buds[i], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (b.used || d > b.r) continue;
      b.used = true;
      this.ropes.push(new Rope('b' + i, b, Math.max(d, 0.8), a, this.visual));
      this.events.push({ type: 'grab', x: b.x, y: b.y, i });
    }
    if (this.hole && Math.hypot(a.x - this.hole.x, a.y - this.hole.y) > BURROW_R + 0.15) this.hole = null;
    for (const pair of L.burrows) {
      for (let k = 0; k < 2 && !this.hole; k++) {
        const from = pair[k], to = pair[1 - k];
        if (Math.hypot(a.x - from.x, a.y - from.y) >= BURROW_R) continue;
        // out of the other hole at the same speed; the vines stay behind
        const mx = to.x - from.x, my = to.y - from.y;
        this.letGo();
        for (const c of this.cutRopes) if (c.hold === 'apple') c.hold = 'free';   // a cut piece still on the apple falls where it is
        a.x += mx; a.y += my; a.px += mx; a.py += my;
        this.hole = to;
        this.events.push({ type: 'burrow', x: from.x, y: from.y, tx: to.x, ty: to.y });
      }
    }
    for (const s of L.thorns) {
      const k = along(a.x, a.y, s.x0, s.y0, s.x1, s.y1);
      if (Math.hypot(a.x - (s.x0 + (s.x1 - s.x0) * k), a.y - (s.y0 + (s.y1 - s.y0) * k)) < APPLE_R + 0.12) return this.end('lost', 'thorn');
    }
    if (Math.hypot(a.x - L.goal.x, a.y - L.goal.y) < EAT_R) return this.end('won', '');
    if (a.x < -OUT || a.x > W + OUT || a.y < -OUT || a.y > H + OUT) return this.end('lost', 'out');
  }

  end(state, why) {
    this.state = state; this.why = why; this.endAt = this.t;
    this.events.push({ type: state === 'won' ? 'eat' : why, x: this.apple.x, y: this.apple.y });
    if (state === 'won') this.letGo();   // the vines still on an eaten apple
  }

  // every vine lets go of the apple and hangs from its peg
  letGo() {
    for (const r of this.ropes) if (r.nodes) this.cutRopes.push({ ...r.nodes, rest: r.len / r.n, hold: 'peg', x: r.x, y: r.y, age: 0 });
    this.ropes = [];
  }

  // the picture of the vines: links hanging between the peg and the apple, and the cut pieces
  sway() {
    const a = this.apple;
    for (const r of this.ropes) {
      swing(r.nodes, r.len / r.n, r.x, r.y, a.x, a.y, this.down);
      // a vine pulled tight is a straight line: the links are drawn to it as the slack runs out
      const k = (Math.hypot(a.x - r.x, a.y - r.y) / r.len - 0.8) / 0.18;
      if (k <= 0) continue;
      const f = k > 1 ? 1 : k * k, { xs, ys, pxs, pys } = r.nodes;
      for (let i = 1; i < r.n; i++) {
        const mx = (r.x + ((a.x - r.x) * i) / r.n - xs[i]) * f, my = (r.y + ((a.y - r.y) * i) / r.n - ys[i]) * f;
        xs[i] += mx; ys[i] += my; pxs[i] += mx; pys[i] += my;
      }
    }
    for (const c of this.cutRopes) {
      c.age += DT;
      if (c.hold === 'peg') swing(c, c.rest, c.x, c.y, null, null, this.down);
      else if (c.hold === 'free' || this.state === 'won') swing(c, c.rest, null, null, null, null, this.down);   // nothing holds it: the piece falls
      else swing(c, c.rest, null, null, a.x, a.y, this.down);
    }
    if (this.cutRopes.length && this.cutRopes[0].age > FADE) this.cutRopes = this.cutRopes.filter((c) => c.age <= FADE);
  }
}
export const CUT_FADE = FADE;

// What can be done now, for the solver and the bot: ids of the vines, 'pop', 'puff<n>', 'flip'.
export function movesOf(g) {
  if (g.over) return [];
  const m = g.ropes.map((r) => r.id);
  if (g.apple.bubble) m.push('pop');
  g.blowers.forEach((b, i) => { if (b.puff <= 0) m.push('puff' + i); });
  if (g.level.flip && g.flipWait <= 0) m.push('flip');
  return m;
}
export function act(g, move) {
  if (move === 'pop') return g.pop();
  if (move === 'flip') return g.flip();
  if (move.startsWith('puff')) return g.puff(Number(move.slice(4)));
  return g.cut(move);
}
// Plays a list of [time, move] from the start; returns the game at its end (or after `limit` seconds).
export function replay(level, script, { limit = 30, visual = false } = {}) {
  const g = new Game(level, { visual });
  let i = 0;
  while (!g.over && g.t < limit) {
    while (i < script.length && script[i][0] <= g.t + 1e-9) act(g, script[i++][1]);
    g.step();
  }
  return g;
}
