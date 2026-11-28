#!/usr/bin/env node
// Builds the levels that follow the hand-made ones in every chapter and writes them to public/levels-gen.js.
//
//   node tools/gen.mjs              every chapter
//   node tools/gen.mjs 4            only chapter 4 (the others keep their levels)
//   node tools/gen.mjs --try 3 20   twenty raw candidates of chapter 3, with their scores (nothing is written)
//
// A level is built from its own playthrough. It starts with an apple on its vines; then, a few times, either a move
// is made (cut, pop, puff, turn the weathercock) or a thing is put exactly where the apple is about to be (a bubble,
// a mushroom, a bud, a burrow, a blower beside its way). The hedgehog is put where the apple comes after the last of
// it, the stars on the way there. So the moves that built the level are a way to all three stars (`way`), and every
// thing in the level is used by it. A candidate is kept only if
// - the apple never leaves the screen on that way, and the way takes a sensible time;
// - every move has room: it may come `window` seconds early or late in all (the moves after it moving with it) and
//   the way still brings everything — a fifth of a second at least, more in the first chapter;
// - no move of the way can be left out, cutting everything at once does not do it, and neither does waiting;
// - things do not sit on top of each other, the hedgehog is whole on the screen and not across the apple's way.
// Thorns are added where they do not touch the way, by choice under the lazy "cut everything" fall.
// Out of many candidates a chapter takes the most different ones (start and order of things), easier first.
// The seeds are fixed: the same code builds the same levels. After a change of the physics (core.js) run it again.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Game, act, segDist, W, H, DT, APPLE_R, EAT_R, BUBBLE_R, BURROW_R } from '../public/core.js';
import { play, slack, centre, narrowest, WINDOW } from './solve.mjs';
import { HAND, CHAPTER } from '../public/hand.js';

const FILE = fileURLToPath(new URL('../public/levels-gen.js', import.meta.url));
// what a chapter may use besides vines: its own new thing first (it has to be in most of its levels)
export const CHAPTERS = [
  { name: 'garden', things: ['bud', 'bubble'], own: [], thorns: 0.5, minSlack: 0.7, window: 0.26, seed: 101 },
  { name: 'evening', things: ['puff', 'bud', 'bubble'], own: ['puff'], thorns: 0.5, timed: 0.3, minSlack: 0.55, seed: 202 },
  { name: 'night', things: ['shroom', 'puff', 'bud', 'bubble'], own: ['shroom'], thorns: 0.6, timed: 0.2, minSlack: 0.5, seed: 303 },
  { name: 'dusk', things: ['burrow', 'shroom', 'puff', 'bud', 'bubble'], own: ['burrow'], thorns: 0.6, timed: 0.2, minSlack: 0.5, seed: 404 },
  { name: 'sky', things: ['flip', 'burrow', 'shroom', 'puff', 'bud', 'bubble'], own: ['flip'], thorns: 0.6, timed: 0.2, minSlack: 0.5, seed: 505 },
];

const R = (v) => Math.round(v * 100) / 100;
const rad = (d) => (d * Math.PI) / 180;
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const FAR = [-60, -60];   // the hedgehog while the level is being built: nowhere

// plays the way so far; path[i] is the apple after step i + 1
function sim(level, way, until) {
  const g = new Game(level, { visual: false }), path = [], events = [];
  let i = 0;
  while (!g.over && g.t < until - 1e-9) {
    while (i < way.length && way[i][0] <= g.t + 1e-9) act(g, way[i++][1]);
    g.step();
    path.push(g.apple.x, g.apple.y);
    if (g.events.length) { for (const e of g.events) events.push({ ...e, t: g.t }); g.events.length = 0; }
  }
  const a = g.apple;
  return { g, path, events, x: a.x, y: a.y, vx: (a.x - a.px) / DT, vy: (a.y - a.py) / DT };
}
const SEEN = { x0: 0.45, x1: W - 0.45, y0: 1.0, y1: H - 0.7 };   // the apple stays here: on the screen, under the top row
function visible(path, from = 0) {
  for (let i = from * 2; i < path.length; i += 2) if (path[i] < SEEN.x0 || path[i] > SEEN.x1 || path[i + 1] < SEEN.y0 || path[i + 1] > SEEN.y1) return false;
  return true;
}
// how near the way comes to a point, between two steps
function nearest(path, x, y, from = 0, to = path.length / 2) {
  let m = Infinity;
  for (let i = from; i < to; i++) { const d = Math.hypot(path[i * 2] - x, path[i * 2 + 1] - y); if (d < m) m = d; }
  return m;
}
const samePrefix = (a, b, steps) => { for (let i = 0; i < steps * 2; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return false; return true; };

// the middles of everything standing in the level
function things(L) {
  const out = [];
  for (const [x, y] of L.ropes) out.push([x, y]);
  for (const [x, y] of L.buds) out.push([x, y]);
  for (const [x, y] of L.bubbles) out.push([x, y]);
  for (const [x, y] of L.blowers) out.push([x, y]);
  for (const [x, y] of L.shrooms) out.push([x, y]);
  for (const [x, y] of L.thorns) out.push([x, y]);
  for (const [x1, y1, x2, y2] of L.burrows) out.push([x1, y1], [x2, y2]);
  if (L.flip) out.push(L.flip);
  return out;
}
const inField = (x, y, mx = 0.75, top = 1.35, bottom = 1.4) => x >= mx && x <= W - mx && y >= top && y <= H - bottom;
// nothing nearer than `gap`, and not on top of the apple where it starts
const clear = (L, x, y, gap) => things(L).every(([tx, ty]) => Math.hypot(tx - x, ty - y) >= gap) && Math.hypot(L.apple[0] - x, L.apple[1] - y) >= 1.9;
const copy = (L) => JSON.parse(JSON.stringify(L));

// ---------- how a level starts ----------
function start(spec, rnd) {
  const L = { apple: null, goal: FAR, ropes: [], buds: [], stars: [], bubbles: [], blowers: [], shrooms: [], thorns: [], burrows: [], flip: null };
  const kinds = ['hang', 'hang', 'vee', 'vee', 'swing', 'swing', 'loose', 'three'];
  if (spec.things.includes('bubble')) kinds.push('bubbled');
  const kind = kinds[Math.floor(rnd() * kinds.length)];
  const between = (a, b) => a + rnd() * (b - a);
  for (let tries = 0; tries < 40; tries++) {
    L.ropes = []; L.bubbles = [];
    const ax = R(between(1.8, 8.2)), ay = R(between(3.2, 6.5));
    L.apple = [ax, ay];
    if (kind === 'hang') L.ropes.push([ax, R(ay - between(1.5, 2.6))]);
    else if (kind === 'vee' || kind === 'three') {
      L.ropes.push([R(ax - between(1.4, 3)), R(ay - between(1.5, 3))], [R(ax + between(1.4, 3)), R(ay - between(1.5, 3))]);
      if (kind === 'three') { const px = R(ax + between(-3.5, 3.5)), py = R(ay + between(-1, 2)); L.ropes.push([px, py, R(Math.hypot(px - ax, py - ay) + between(0.8, 2.2))]); }
    } else if (kind === 'swing') {
      // hanging to one side: it swings from the start
      const len = between(2.6, 4), a = rad(between(40, 72)) * (rnd() < 0.5 ? -1 : 1), px = R(ax - Math.sin(a) * len), py = R(ay - Math.cos(a) * len);
      L.ropes.push([px, py]);
    } else if (kind === 'loose') {
      L.ropes.push([ax, R(ay - between(1.4, 2.2))]);
      const px = R(ax + between(2, 3.6) * (rnd() < 0.5 ? -1 : 1)), py = R(ay + between(-1.5, 0.8));
      L.ropes.push([px, py, R(Math.hypot(px - ax, py - ay) + between(1, 2.4))]);
    } else {
      // in a bubble, held from below
      L.apple = [ax, R(between(10.5, 13.5))];
      L.ropes.push([ax, R(L.apple[1] + between(1.4, 2))]);
      L.bubbles.push([...L.apple]);
    }
    if (!L.ropes.every(([x, y]) => inField(x, y, 0.6, 1.3, 1.2))) continue;
    if (L.ropes.some(([x, y], i) => L.ropes.some(([qx, qy], j) => j > i && Math.hypot(x - qx, y - qy) < 1.4))) continue;
    // it has to hold: nothing happens until the first move (but a swing)
    const s = sim(L, [], 3);
    if (s.g.over || !visible(s.path)) continue;
    return { L, kind };
  }
  return null;
}

// ---------- one more thing on the way ----------
// state: how the apple is at this moment
function stateOf(s) {
  const g = s.g, speed = Math.hypot(s.vx, s.vy);
  return { roped: g.ropes.length > 0, bubble: g.apple.bubble, speed, falling: s.vy * g.down > 3.5, ids: g.ropes.map((r) => r.id), down: g.down };
}
function choose(spec, st, rnd, used) {
  const w = [];
  const flips = used.flips || 0;
  const add = (kind, n) => { if (kind === 'flip' && (flips >= 2 || used.last === 'flip')) return; if (kind === 'cut' || kind === 'pop' || spec.things.includes(kind)) for (let i = 0; i < n * (spec.own.includes(kind) && !used.has(kind) ? 3 : 1); i++) w.push(kind); };
  if (st.roped) { add('cut', 6); add('puff', st.speed < 1 ? 2 : 1); add('flip', 2); add('burrow', st.speed > 2 ? 2 : 0); if (!st.bubble) add('bubble', st.speed > 2 ? 1 : 0); }
  else if (st.bubble) { add('pop', 5); add('puff', 3); add('bud', 2); add('burrow', 2); add('flip', 2); }
  else { add('bubble', 3); add('bud', 3); add('puff', 2); add('burrow', 3); add('flip', 2); if (st.falling) add('shroom', 4); }
  return w.length ? w[Math.floor(rnd() * w.length)] : null;
}
// seconds from the last thing to the next one
function gap(kind, st, rnd, first) {
  const between = (a, b) => a + rnd() * (b - a);
  if (first && st.roped && st.speed < 0.2) return 0;                    // nothing moves yet: any moment is the same
  if (st.roped) return kind === 'cut' ? between(0.35, 2.4) : between(0.4, 1.6);
  if (st.bubble) return kind === 'pop' ? between(0.7, 2.2) : between(0.5, 1.4);
  return between(0.22, 0.6);                                            // in the air there is little time
}

// puts the thing in (a copy of the level and of the way), or returns null
function add(kind, te, L0, way0, s, rnd, spec) {
  const L = copy(L0), way = way0.map((m) => [...m]), st = stateOf(s), between = (a, b) => a + rnd() * (b - a);
  const speed = st.speed || 1, ux = s.vx / speed, uy = s.vy / speed;
  let want = null;   // the event that has to follow
  if (kind === 'cut') {
    if (!st.ids.length) return null;
    way.push([te, st.ids[Math.floor(rnd() * st.ids.length)]]);
  } else if (kind === 'pop') {
    if (!st.bubble) return null;
    way.push([te, 'pop']);
  } else if (kind === 'flip') {
    if (!L.flip) {
      // the weathercock stands at a side, away from everything
      for (let i = 0; i < 30 && !L.flip; i++) {
        const x = rnd() < 0.5 ? R(between(0.9, 1.6)) : R(between(8.4, 9.1)), y = R(between(3, 13));
        if (clear(L, x, y, 1.6) && nearest(s.path, x, y) > 1.7) L.flip = [x, y];
      }
      if (!L.flip) return null;
    }
    way.push([te, 'flip']);
  } else if (kind === 'puff') {
    // beside the apple, blowing across its way (or against its fall)
    const dirs = st.roped || st.bubble ? [0, 180] : [0, 180, 0, 180, -90 * st.down];
    const deg = dirs[Math.floor(rnd() * dirs.length)] + Math.round(between(-12, 12)), dx = Math.cos(rad(deg)), dy = Math.sin(rad(deg));
    const far = between(1.4, 2.6), x = R(s.x - dx * far), y = R(s.y - dy * far);
    if (!inField(x, y, 0.7) || !clear(L, x, y, 1.5) || nearest(s.path, x, y) < 1.25) return null;
    L.blowers.push([x, y, deg]);
    way.push([R(te - 0.04), 'puff' + (L.blowers.length - 1)]);
  } else if (kind === 'bubble') {
    const x = R(s.x), y = R(s.y);
    if (st.bubble || !inField(x, y, 1) || !clear(L, x, y, 1.5)) return null;
    L.bubbles.push([x, y]);
    want = 'bubble';
  } else if (kind === 'shroom') {
    if (st.roped || st.bubble || !st.falling) return null;
    // under the apple, its cap turned to it, tipped a little to one side
    const tip = rad(between(-24, 24)), nx = -(ux * Math.cos(tip) - uy * Math.sin(tip)), ny = -(ux * Math.sin(tip) + uy * Math.cos(tip));
    const deg = Math.round((Math.atan2(nx, -ny) * 180) / Math.PI), x = R(s.x + ux * (APPLE_R + 0.2)), y = R(s.y + uy * (APPLE_R + 0.2));
    if (Math.abs(deg) > 50 && Math.abs(deg) < 130) return null;   // a cap on its side reads badly
    if (!inField(x, y, 1.1) || !clear(L, x, y, 1.7)) return null;
    L.shrooms.push([x, y, deg, 1.2]);   // a wide cap: a bounce is touchy enough
    want = 'bounce';
  } else if (kind === 'bud') {
    // the ring's edge where the apple is: it swings under the bud
    const r = R(between(1.6, 2.3)), a = rad(between(-75, 75)) + (st.down > 0 ? -Math.PI / 2 : Math.PI / 2);
    const x = R(s.x + Math.cos(a) * r * 0.96), y = R(s.y + Math.sin(a) * r * 0.96);
    if (!inField(x, y, 0.9) || !clear(L, x, y, 1.5)) return null;
    L.buds.push([x, y, r]);
    want = 'grab';
  } else if (kind === 'burrow') {
    const x = R(s.x), y = R(s.y);
    if (!inField(x, y, 1) || !clear(L, x, y, 1.6)) return null;
    for (let i = 0; i < 30; i++) {
      const tx = R(between(1.3, 8.7)), ty = R(between(2, 11));
      if (Math.hypot(tx - x, ty - y) < 3.5 || !clear(L, tx, ty, 1.6) || nearest(s.path, tx, ty) < 1.4) continue;
      L.burrows.push([x, y, tx, ty]);
      want = 'burrow';
      break;
    }
    if (!want) return null;
  } else return null;

  // the way so far must stay as it was, the new thing must do its work, and the apple must go on
  const steps = s.path.length / 2, after = sim(L, way, te + 0.45);
  if (after.g.over || !visible(after.path)) return null;
  const moved = kind === 'cut' || kind === 'pop' || kind === 'flip' || kind === 'puff';
  if (!samePrefix(s.path, after.path, Math.max(0, steps - (moved ? 6 : 14)))) return null;
  if (want && !after.events.some((e) => e.type === want && e.t > te - 0.2)) return null;
  if (moved) {
    // the move has to change something: compare with the apple left alone
    const alone = sim(L, way0, te + 0.45);
    if (alone.g.over) return null;
    if (Math.hypot(alone.x - after.x, alone.y - after.y) < (kind === 'puff' ? 0.5 : 0.25)) return null;
  }
  const at = want ? after.events.find((e) => e.type === want && e.t > te - 0.2).t : te;
  return { L, way, at: Math.max(te, at) };
}

// ---------- the hedgehog, the stars, the thorns ----------
function seat(L, way, cur, rnd) {
  const s = sim(L, way, cur + 2.2);
  if (!visible(s.path)) { /* the apple may leave later: only the part before the hedgehog matters */ }
  const from = Math.round((cur + 0.5) / DT), to = Math.min(s.path.length / 2, Math.round((cur + 2.1) / DT)), spots = [];
  for (let i = from; i < to; i += 6) {
    const x = R(s.path[i * 2]), y = R(s.path[i * 2 + 1]);
    if (x < 1.75 || x > W - 1.75 || y < 3 || y > H - 2.2) continue;
    if (!visible(s.path.slice(0, i * 2))) break;
    // the hedgehog's body is around and above its mouth
    if (!clear(L, x, y - 0.5, 2.4) || L.buds.some(([bx, by, r]) => Math.abs(Math.hypot(bx - x, by - y) - r) < 0.9)) continue;
    if (Math.hypot(x - L.apple[0], y - L.apple[1]) < 4) continue;
    if (nearest(s.path, x, y, 0, i - Math.round(0.3 / DT)) < EAT_R + 0.45) continue;   // it would have eaten it earlier
    if (L.ropes.some(([px, py]) => segDist(px, py, L.apple[0], L.apple[1], x - 1.3, y - 0.5, x + 1.3, y - 0.5) < 0.5)) continue;   // behind a vine
    spots.push([x, y]);
  }
  return spots.length ? spots[Math.floor(rnd() * spots.length)] : null;
}
function stars(L, way, first, rnd) {
  const s = sim(L, way, 20), n = s.path.length / 2, from = Math.round((first + 0.2) / DT), to = n - Math.round(0.3 / DT);
  if (s.g.state !== 'won' || to - from < 90) return null;
  const ok = (x, y, got) => inField(x, y, 0.7, 1.4, 1.2) && clear(L, x, y, 1.15) && L.bubbles.every(([bx, by]) => Math.hypot(bx - x, by - y) > 1.3)
    && Math.hypot(x - L.goal[0], y - L.goal[1] + 0.5) > 2.2 && Math.hypot(x - L.apple[0], y - L.apple[1]) > 1.4 && got.every(([gx, gy]) => Math.hypot(gx - x, gy - y) > 1.7);
  for (let tries = 0; tries < 40; tries++) {
    const got = [];
    for (let k = 0; k < 3; k++) {
      const a = from + ((to - from) * k) / 3, b = from + ((to - from) * (k + 1)) / 3;
      for (let q = 0; q < 8 && got.length === k; q++) {
        const i = Math.floor(a + rnd() * (b - a)), x = R(s.path[i * 2]), y = R(s.path[i * 2 + 1]);
        // the first time the apple is there is the time it gets the star
        if (ok(x, y, got)) got.push([x, y, i]);
      }
    }
    if (got.length === 3) return got;
  }
  return null;
}
function segToPath(path, x0, y0, x1, y1) {
  let m = Infinity;
  for (let i = 0; i < path.length; i += 2) {
    const dx = x1 - x0, dy = y1 - y0, k = Math.max(0, Math.min(1, ((path[i] - x0) * dx + (path[i + 1] - y0) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(path[i] - x0 - dx * k, path[i + 1] - y0 - dy * k);
    if (d < m) m = d;
  }
  return m;
}
function thorns(L, way, rnd) {
  const s = sim(L, way, 20), between = (a, b) => a + rnd() * (b - a);
  // where the apple goes when everything is cut at once
  const lazy = sim({ ...L, goal: FAR }, L.ropes.map((_, i) => [0.3, 'r' + i]), 2.5).path;
  const count = rnd() < 0.35 ? 2 : 1;
  for (let n = 0, tries = 0; n < count && tries < 60; tries++) {
    let x, y;
    if (tries < 25 && lazy.length > 60) { const i = Math.floor(between(40, lazy.length / 2)); x = R(lazy[i * 2] + between(-0.4, 0.4)); y = R(lazy[i * 2 + 1]); }
    else { x = R(between(1.2, 8.8)); y = R(between(3, 15)); }
    const deg = [0, 0, 90, 30, -30][Math.floor(rnd() * 5)], half = R(between(0.8, 1.5));
    const cx = Math.cos(rad(deg)) * half, cy = Math.sin(rad(deg)) * half;
    if (!inField(x - cx, y - cy, 0.5) || !inField(x + cx, y + cy, 0.5)) continue;
    if (segToPath(s.path, x - cx, y - cy, x + cx, y + cy) < APPLE_R + 0.9) continue;
    const pts = [...things(L), ...L.stars, [L.goal[0], L.goal[1] - 0.5], [L.goal[0], L.goal[1] - 0.5], L.apple];
    if (pts.some(([px, py], k) => segDist(px, py, px, py, x - cx, y - cy, x + cx, y + cy) < (k >= pts.length - 3 ? 2.8 : 1.25))) continue;
    if (L.ropes.some(([px, py]) => segDist(px, py, L.apple[0], L.apple[1], x - cx, y - cy, x + cx, y + cy) < 0.6)) continue;
    L.thorns.push([x, y, deg, half]);
    n++;
  }
}

// ---------- a whole level ----------
export function build(spec, rnd, events) {
  const st0 = start(spec, rnd);
  if (!st0) return null;
  let { L } = st0, way = [], cur = 0.3;
  const kinds = [st0.kind], used = new Set();
  for (let k = 0; k < events; k++) {
    let done = false;
    for (let tries = 0; tries < 14 && !done; tries++) {
      const now = sim(L, way, cur), st = stateOf(now);
      if (now.g.over) return null;
      const kind = choose(spec, st, rnd, used);
      if (!kind) return null;
      const te = R(cur + gap(kind, st, rnd, way.length === 0 && k === 0));
      const s = sim(L, way, te);
      if (s.g.over || !visible(s.path)) continue;
      const res = add(kind, te, L, way, s, rnd, spec);
      if (!res) continue;
      L = res.L; way = res.way.sort((a, b) => a[0] - b[0]); cur = R(res.at);
      kinds.push(kind); used.add(kind); used.last = kind; if (kind === 'flip') used.flips = (used.flips || 0) + 1;
      done = true;
    }
    if (!done) return null;
  }
  if (way.length < 1) return null;
  const goal = seat(L, way, cur, rnd);
  if (!goal) return null;
  L.goal = goal;
  const got = stars(L, way, way[0][0], rnd);
  if (!got) return null;
  L.stars = got.map(([x, y]) => [x, y]);
  if (rnd() < spec.thorns) thorns(L, way, rnd);
  // a star that does not wait: the first one, if the way gets to it soon enough to be fair
  if (spec.timed && rnd() < spec.timed) {
    const t = got[0][2] * DT;
    if (t > 1.6) L.stars[0] = [got[0][0], got[0][1], R(Math.ceil((t + 1.3) * 2) / 2)];
  }
  return check(L, way, kinds, spec);
}

// everything a level has to be; returns it with its numbers, or null
export function check(L, way0, kinds, spec) {
  if (!play(L, way0).full) return null;
  const way = centre(L, way0), v = play(L, way);
  if (!v.full || v.time > 11 || v.time < 2) return null;
  const s = sim(L, way, 20);
  if (!visible(s.path)) return null;
  // the apple does not fly over the weathercock or a blower, at any time of the way
  if (L.flip && nearest(s.path, L.flip[0], L.flip[1]) < 1.35) return null;
  if (L.blowers.some(([x, y]) => nearest(s.path, x, y) < 1.1)) return null;
  for (let i = 1; i < way.length; i++) if (way[i][0] - way[i - 1][0] < 0.35) return null;   // two moves at once
  if (play(L, []).won) return null;
  if (way.length > 1 && play(L, L.ropes.map((_, i) => [0.3, 'r' + i])).full) return null;
  for (let i = 0; i < way.length; i++) if (play(L, way.filter((_, k) => k !== i)).full) return null;   // a move for nothing
  const room = narrowest(L, way);
  if (room < (spec.window || WINDOW)) return null;
  const k = slack(L, way);
  if (k < spec.minSlack) return null;
  const level = {};
  for (const key of ['apple', 'goal', 'ropes', 'buds', 'stars', 'bubbles', 'blowers', 'shrooms', 'thorns', 'burrows']) if (key === 'apple' || key === 'goal' || L[key].length) level[key] = L[key];
  if (L.flip) level.flip = L.flip;
  return { level, way, kinds, slack: k, room, time: v.time, hard: way.length + kinds.length * 0.3 + (room === Infinity ? 0 : Math.max(0, 0.6 - room) * 4) };
}

// a chapter's levels: many candidates, then the most different ones, easier first
export function chapter(c, { log = () => {} } = {}) {
  const spec = CHAPTERS[c], need = CHAPTER - HAND[c].length, rnd = rng(spec.seed), pool = [];
  // candidates enough to choose from, and enough of them with the chapter's own thing
  const mine = (lv) => spec.own.length === 0 || lv.kinds.some((k) => spec.own.includes(k));
  for (let n = 0, own = 0; n < 600000 && (pool.length < need * 10 || own < need * 2); n++) {
    const events = 2 + Math.floor(rnd() * 4);   // 2 to 5 things after the start
    const lv = build(spec, rnd, events);
    if (lv && (pool.length < need * 10 || mine(lv))) { pool.push(lv); if (mine(lv)) own++; }
  }
  log(`chapter ${c + 1}: ${pool.length} candidates`);
  // Most levels of a chapter show its own thing. The same start and order of things comes once, the same things in
  // another order twice; if that leaves the chapter short, the rule is loosened step by step.
  const picked = [], own = (lv) => spec.own.length === 0 || lv.kinds.some((k) => spec.own.includes(k));
  const others = need - Math.ceil(need * 0.75);
  for (const thing of spec.things) {
    // each thing the chapter may use comes at least three times
    for (const lv of pool) {
      if (picked.filter((p) => p.kinds.includes(thing)).length >= 3) break;
      if (!picked.includes(lv) && lv.kinds.includes(thing) && !picked.some((p) => p.kinds.join() === lv.kinds.join()) && (own(lv) || picked.filter((p) => !own(p)).length < others)) picked.push(lv);
    }
  }
  for (const [same, alike] of [[1, 2], [2, 4], [3, 8], [99, 99]]) {
    const seen = new Map(), count = (k) => seen.get(k) || 0;
    for (const lv of picked) { seen.set(lv.kinds.join(), count(lv.kinds.join()) + 1); const o = '~' + [...lv.kinds.slice(1)].sort().join(); seen.set(o, count(o) + 1); }
    for (const lv of pool) {
      if (picked.length >= need) break;
      if (picked.includes(lv) || (!own(lv) && picked.filter((p) => !own(p)).length >= others)) continue;
      const sig = lv.kinds.join(), o = '~' + [...lv.kinds.slice(1)].sort().join();
      if (count(sig) >= same || count(o) >= alike) continue;
      seen.set(sig, count(sig) + 1); seen.set(o, count(o) + 1);
      picked.push(lv);
    }
  }
  picked.sort((a, b) => a.hard - b.hard);
  return picked;
}

function write(all) {
  const one = (lv) => {
    const body = Object.entries(lv.level).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ');
    return `    { ${body}, way: ${JSON.stringify(lv.way).replaceAll('"', "'")} },   // ${lv.kinds.join(' ')}; slack ${Math.round(lv.slack * 100)}%, window ${lv.room === Infinity ? 'any' : lv.room.toFixed(2)}`;
  };
  const text = `// Written by tools/gen.mjs — do not edit by hand: the levels after the hand-made ones, chapter by chapter. Each has\n// its \`way\`: the moves that bring all three stars ([seconds, move]), which are also how the level was built.\nexport const GEN = [\n${all.map((ch, i) => `  [   // chapter ${i + 1}\n${ch.map(one).join('\n')}\n  ],`).join('\n')}\n];\n`;
  fs.writeFileSync(FILE, text.replace(/"/g, ''));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--try') {
    const c = Number(args[1]) - 1, n = Number(args[2]) || 10, spec = CHAPTERS[c], rnd = rng(spec.seed + 7);
    let made = 0, tried = 0;
    const t0 = Date.now();
    while (made < n && tried < 200000) { tried++; const lv = build(spec, rnd, 2 + Math.floor(rnd() * 4)); if (lv) { made++; console.log(lv.kinds.join(' '), '| moves', lv.way.length, '| slack', lv.slack, '| time', lv.time.toFixed(1)); } }
    console.log(`${made} of ${tried} tries, ${Date.now() - t0} ms`);
  } else {
    let old = [], notes = [];
    try {
      old = (await import('../public/levels-gen.js')).GEN;
      // the note after each level (how it was built), chapter by chapter
      notes = fs.readFileSync(FILE, 'utf8').split(/\n {2}\[ {3}\/\/ chapter \d+\n/).slice(1).map((ch) => [...ch.matchAll(/ {3}\/\/ (.*); slack \d+%/g)].map((m) => m[1].split(' ')));
    } catch { /* the first run */ }
    const only = args.map(Number).filter((n) => n > 0);
    const all = CHAPTERS.map((spec, c) => {
      if (only.length && !only.includes(c + 1) && old[c]) return old[c].map((lv, i) => { const { way, ...level } = lv; return { level, way, kinds: notes[c]?.[i] || ['kept'], slack: slack(level, way), room: narrowest(level, way) }; });
      const t0 = Date.now(), got = chapter(c, { log: console.log });
      console.log(`chapter ${c + 1} (${spec.name}): ${got.length} of ${CHAPTER - HAND[c].length} levels, ${Date.now() - t0} ms`);
      for (const lv of got) console.log('  ', lv.kinds.join(' ').padEnd(44), 'moves', lv.way.length, 'window', lv.room, 'slack', lv.slack.toFixed(2), 'time', lv.time.toFixed(1));
      if (got.length < CHAPTER - HAND[c].length) process.exitCode = 1;
      return got;
    });
    write(all);
  }
}
