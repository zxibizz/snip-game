#!/usr/bin/env node
// Builds the levels that follow the hand-made ones in every chapter and writes them to public/levels-gen.js.
//
//   node tools/gen.mjs              every chapter
//   node tools/gen.mjs 1 --keep     only chapter 1 set again and written, the others stay in levels-gen.js letter for letter
//   node tools/gen.mjs 4            only the pool and the order of chapter 4, to look at (nothing is written)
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
import os from 'node:os';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Game, act, movesOf, segDist, W, H, DT, APPLE_R, STAR_R, EAT_R, BUBBLE_R, BURROW_R } from '../public/core.js';
import { play, slack, centre, narrowest, WINDOW } from './solve.mjs';
import { HAND, CHAPTER, LAST_LEAST } from '../public/hand.js';
import { SOLUTIONS } from '../public/solutions.js';
import { createHash } from 'node:crypto';
import { measure, measureAll, deep, scoreOf, codeHash, run, context, universe } from './measure.mjs';

const FILE = fileURLToPath(new URL('../public/levels-gen.js', import.meta.url));
// ---------- what a level must be (tools/measure.mjs numbers; the tests take these too) ----------
export const THRESHOLDS = {
  // "it plays itself": the share of random tappers that win, the fewest moves a tenth of the learners win with
  luck: (c) => (c === 0 ? 0.45 : 0.25),
  least: (c, place) => (c === 0 ? 0 : c >= 3 && place >= 16 ? 3 : 2),
  // "tedious": accuracy of the way, the room of its tightest move, the time, the wait, the learners who never win
  aim: 0.75, aimWin: 0.8, window: (c) => (c === 0 ? 0.26 : 0.24), time: 8, wait: 3, never: 0.3, neverFull: 0.5,
  // a level of `long.depth` moves and more is a longer way to learn: these limits instead of the three above
  long: { depth: 4, time: 11, never: 0.55, neverFull: 0.7 },
  // The learners tap nearly at random: for a long way their giving up measures the length of the plan, not tedium (which
  // `aim`, the room, the time and the wait hold). From chapter `from` (from 0) on, a level of `long.depth` moves and more that
  // has this room and aim may make more of them give up: `never` and `neverFull` up to `give`, from `deeper` moves on up
  // to `deeperGive`
  roomy: { from: 4, room: 0.4, aim: 0.9, give: 0.8, deeper: 5, deeperGive: 0.9 },
  // "the plan is in plain sight": the share of wins of the plain player, by the depth the place asks for (not a breather)
  plain: (need) => (need >= 4 ? 0.08 : need >= 3 ? 0.15 : 1),
  // the chapter's new thing: `own` at least this in at least ownLevels of the chapter's levels (chapters 2 to 5)
  own: 0.7, ownLevels: 16,
};
// the first places of the first chapter (a child of five) are free of "it plays itself" (luck, lazy, least)
export const EASY = { chapter: 0, places: 8 };
// How deep (`depth`, moves of the shortest win) a level has to be: [from this place on (from 1), the depth] of each chapter.
export const LEAST_DEPTH = [
  [[1, 1], [9, 2]],
  [[1, 2], [19, 3]],
  [[1, 2], [11, 3], [24, 4]],
  [[1, 2], [9, 3], [20, 4]],
  [[1, 2], [5, 3], [15, 4], [24, 5]],   // 24: 4 when there is no level of 5 moves
  [[1, 3], [8, 4]],                     // its last place: LAST_DEPTH, if there is such a level
];
// The sixth chapter, where the things of the others work together: nothing new, no hand-made or built levels, only designed
// ones the chapters 3 to 5 leave over and its own. It is as long as there are levels for it (`size`, LAST_LEAST to CHAPTER;
// the curve is stretched over that) or not there. The functions below take the size of the chapter, CHAPTER if not given.
export const SIXTH = 5, LAST_DEPTH = 5, LAST_FROM = [2, 3, 4];
export const MIX = ['puff', 'bounce', 'burrow', 'flip'];   // the events of the chapters 2 to 5; a level of the sixth has two of them
export const mixOf = (m) => { const k = String(m.kinds).split(' '); return MIX.filter((x) => k.includes(x)).length; };
// the curve of `score` (tools/measure.mjs): [at the first place, at the last place] of each chapter (the first chapter: from
// its place FIRST.places + 1 on; its first FIRST.places places go from FIRST.from to FIRST.to). The levels with `first` in
// tools/designed.json (most of the first fourteen places) are set by hand and are not asked to be on the curve. Every REST_EVERY-th place (6, 12, 18; not the last one, not in the first chapter's
// first places) is a breather REST lower, but not under FLOOR (hardly a level of two moves is easier than that by this
// measure); a level may be TOLERANCE off its place. The lines go through what levels without vices have: 2 moves come at 1.7
// to 3.8, 3 at 3.5 to 4.4, 4 from about 4.5 on, so the place where LEAST_DEPTH steps up is where such levels are.
export const CURVE = [[1.9, 3.0], [2.2, 4.0], [2.5, 4.6], [2.7, 5.0], [3.0, 5.4], [4.0, 5.6]];
export const FIRST = { places: 8, from: 0, to: 1.3 };
export const REST = 1, REST_EVERY = 6, TOLERANCE = 0.4, FLOOR = 1.8;
export const breather = (c, place, size = CHAPTER) => place % REST_EVERY === REST_EVERY - 1 && place < size - 1 && !(c === 0 && place < FIRST.places);
export function target(c, place, size = CHAPTER) {
  if (c === 0 && place < FIRST.places) return FIRST.from + ((FIRST.to - FIRST.from) * place) / (FIRST.places - 1);
  const k = c === 0 ? FIRST.places : 0, base = CURVE[c][0] + ((CURVE[c][1] - CURVE[c][0]) * (place - k)) / (size - 1 - k);
  return breather(c, place, size) ? Math.max(FLOOR, base - REST) : base;
}
// the depth a place asks for; a breather asks one move less, but not less than two
export function needDepth(c, place, size = CHAPTER) {
  const need = LEAST_DEPTH[c].filter(([from]) => from <= place + 1).at(-1)[1];
  return breather(c, place, size) ? Math.max(Math.min(2, need), need - 1) : need;
}
// "the same" is the same start of the level and the same kinds of moves and events; not again within SAME_GAP places, at
// most SAME_MOST times in a chapter
export const SAME_GAP = (c) => (c === 0 ? 3 : 6), SAME_MOST = (c) => (c === 0 ? 5 : 2);
// the same `m.kinds` (the moves and events in order) not more than KINDS_MOST times in one of the chapters 2 to 5
export const KINDS_MOST = 4;
// how a built level starts (as start() makes it): hang, vee, three, swing, loose, bubbled
export function startOf(level) {
  const [ax, ay] = level.apple, ropes = level.ropes || [];
  if ((level.bubbles || []).some(([x, y]) => x === ax && y === ay)) return 'bubbled';
  if (ropes.length >= 3) return 'three';
  if (ropes.length === 2) return ropes[1].length > 2 ? 'loose' : 'vee';
  return ropes[0] && ropes[0][0] === ax ? 'hang' : 'swing';
}
export const sameOf = (e) => `${Array.isArray(e.kinds) ? e.kinds[0] : 'hand'}|${e.m.kinds}`;
// How alike two levels look: the mean distance, in units of the field, between the things of one and the nearest free ones of
// the same kind in the other (a star counts half; a thing the other does not have counts 3), as they are or one of them
// mirrored, whichever is nearer. No two levels of the whole game are nearer than LOOK_LEAST.
export const LOOK_LEAST = 1.35;
const LOOK = Symbol('look');   // the things of a level by kind, kept on it: the order asks for them very many times
function lookThings(level) {
  if (level[LOOK]) return level[LOOK];
  const all = { apple: [level.apple], goal: [level.goal], flip: level.flip ? [level.flip] : [], holes: (level.burrows || []).flatMap((b) => [[b[0], b[1]], [b[2], b[3]]]) };
  for (const k of ['ropes', 'buds', 'bubbles', 'shrooms', 'blowers', 'thorns', 'stars']) all[k] = level[k] || [];
  Object.defineProperty(level, LOOK, { value: all, enumerable: false });
  return all;
}
export function look(a, b, mirror = false) {
  const A = lookThings(a), B = lookThings(b);
  let sum = 0, n = 0;
  for (const k of Object.keys(A)) {
    const w = k === 'stars' ? 0.5 : 1, left = B[k].map(([x, y]) => [mirror ? W - x : x, y]), odd = Math.abs(A[k].length - left.length);
    for (const [x, y] of A[k]) {
      if (!left.length) break;
      let near = 0, least = Infinity;
      left.forEach(([u, v], i) => { const d = Math.hypot(u - x, v - y); if (d < least) { least = d; near = i; } });
      left.splice(near, 1);
      sum += w * least; n += w;
    }
    sum += w * 3 * odd; n += w * odd;
  }
  return sum / n;
}
// (from both sides: which of the things is taken for which depends on the level that is asked first)
export const lookOf = (a, b) => Math.min(look(a, b), look(a, b, true), look(b, a), look(b, a, true));
// The same picture moved over the field is the same level for the eye, and look() does not see it: the best of the shifts that
// put a thing of b on a thing of the same kind of a, SHIFT_COST for every unit of the way; under SHIFT_LEAST the two are twins.
export const SHIFT_LEAST = 1.25, SHIFT_COST = 0.15;
const MIRROR = Symbol('mirror');
const mirrored = (level) => {
  if (!level[MIRROR]) { const A = lookThings(level); Object.defineProperty(level, MIRROR, { value: Object.fromEntries(Object.keys(A).map((k) => [k, A[k].map(([x, y]) => [W - x, y])])), enumerable: false }); }
  return level[MIRROR];
};
// (`most`: only asked whether it is under this: the answer is `most` if not, sooner)
export function shiftOf(a, b, most = Infinity) {
  const A = lookThings(a), kinds = Object.keys(A);
  let best = most;
  for (const B of [lookThings(b), mirrored(b)]) {
    let all = 0;
    for (const k of kinds) all += (k === 'stars' ? 0.5 : 1) * Math.max(A[k].length, B[k].length);
    if (kinds.reduce((n, k) => n + (k === 'stars' ? 0.5 : 1) * 3 * Math.abs(A[k].length - B[k].length), 0) / all >= best) continue;
    for (const at of kinds) for (const p of A[at]) for (const q of B[at]) {
      const dx = p[0] - q[0], dy = p[1] - q[1], cost = SHIFT_COST * Math.hypot(dx, dy);
      let sum = 0;
      for (const k of kinds) {
        const w = k === 'stars' ? 0.5 : 1, left = B[k].slice();
        sum += w * 3 * Math.abs(A[k].length - left.length);
        for (const [x, y] of A[k]) {
          if (!left.length || sum / all + cost >= best) break;
          let near = 0, least = Infinity;
          left.forEach(([u, v], i) => { const d = Math.hypot(u + dx - x, v + dy - y); if (d < least) { least = d; near = i; } });
          left.splice(near, 1);
          sum += w * least;
        }
      }
      best = Math.min(best, sum / all + cost);
    }
  }
  return best;
}
// two levels no player should meet in one game: alike where they are, or one is the other moved
export const tooAlike = (a, b) => lookOf(a, b) < LOOK_LEAST || shiftOf(a, b, SHIFT_LEAST) < SHIFT_LEAST;
// The levels set by hand at the start (`first` in designed.json). Winning is easy, all three stars are another idea on the same level. Such a level keeps in designed.json
// `win`, the plain win, besides `way`; a level with one idea has none, its way is the win. The rules of the first START.places
// places. `win`: moves at most, the room of its every move (s); `way`: the room of every move of
// the way; `easy`: the share of the games of a child (easyOf) that win, by the place from 0.
export const START = { places: 10, moves: 2, win: 0.5, way: 0.35, easy: (place) => (place === 0 ? 0.9 : place < 4 ? 0.6 : 0.35), games: 200, seed: 5 };
// a child: one to three moves, any of those there are, at any moment from 0.3 to 4 s; the seed is fixed. The shares of the
// games that win, and that win with three stars
export function easyOf(level, { games = START.games, seed = START.seed } = {}) {
  const r = rng(seed);
  let won = 0, full = 0;
  for (let k = 0; k < games; k++) {
    const at = Array.from({ length: 1 + Math.floor(r() * 3) }, () => 0.3 + r() * 3.7).sort((a, b) => a - b);
    const g = new Game(level, { visual: false });
    let i = 0;
    while (!g.over && g.t < 11) {
      while (i < at.length && at[i] <= g.t + 1e-9) { const m = movesOf(g); const x = m[Math.floor(r() * m.length)]; if (x) act(g, x); i++; }
      g.step();
    }
    if (g.state === 'won') { won++; if (g.got === 3) full++; }
  }
  return { easy: won / games, easyFull: full / games };
}
// the names of what a level of the first places breaks
export function misstart(level, way, win, place) {
  const bad = [], T = START, easy = easyOf(level).easy;
  if (narrowest(level, way) < T.way) bad.push(`the way is tight: ${narrowest(level, way)} s`);
  if (easy < T.easy(place)) bad.push(`hard to win: ${easy}`);
  if (!win) return bad;
  const v = play(level, win);
  if (!v.won) return ['the plain win does not win'];
  if (win.length > T.moves) bad.push(`the plain win has ${win.length} moves`);
  if (place === 0 ? v.stars !== 3 : v.stars >= 3) bad.push(`the plain win brings ${v.stars} stars`);
  if (narrowest(level, win, 'won') < T.win) bad.push(`the plain win is tight: ${narrowest(level, win, 'won')} s`);
  return bad;
}
// A breather asks no more than 2 of `least`: the third move of the late places is not for a rest.
// the names of the thresholds a level (the numbers of measure.mjs) does not hold; intro: a hand-made level that brings
// something new in (free of "it plays itself"); place: from 0, where it stands in its chapter
// of `size` levels; pinned: set by hand at the start (`first`), where winning is meant to be easy: free of "it plays itself" and
// of the depth, of nothing else
export function vices(m, { chapter: c, place = 0, intro = false, pinned = false, size = CHAPTER }) {
  const T = THRESHOLDS, v = [], free = intro || pinned || (c === EASY.chapter && place < EASY.places);
  if (!m || !m.way) return ['way'];
  if (!free) {
    if (m.luck > T.luck(c)) v.push('luck');
    if (m.lazy) v.push('lazy');
    const least = breather(c, place, size) ? Math.min(2, T.least(c, place)) : T.least(c, place);
    if (least && (m.least === null || m.least < least)) v.push('least');
  }
  if (!intro) {
    // not deep enough, or the search ended before it knew how deep (the depth is then only the least it can be)
    const need = needDepth(c, place, size), rest = breather(c, place, size);
    if (!pinned && (!(m.depth >= need) || m.deepest !== m.depth)) v.push('shallow');
    // it can be won without the chapter's new thing, or the search ended before it knew
    if (c > 0 && c !== SIXTH && !rest && !(m.bypass === 0 && m.bypassAll)) v.push('bypass');
    // the last chapter has no new thing: the things of two chapters at least work on the way, in a breather too
    if (c === SIXTH && mixOf(m) < 2) v.push('mixed');
    if (!rest && !(m.plain <= T.plain(need))) v.push('plain');
  }
  if (m.aim < T.aim) v.push('aim');
  if (m.aimWin < T.aimWin) v.push('aimWin');
  if (m.room !== null && m.room < T.window(c)) v.push('window');   // no room (null, was Infinity): the first move may wait
  const L = m.depth >= T.long.depth ? T.long : T;
  if (m.time > L.time) v.push('time');
  if (m.wait > T.wait) v.push('wait');
  const R = T.roomy, roomy = c >= R.from && m.depth >= T.long.depth && m.aim >= R.aim && (m.room === null || m.room >= R.room);
  const give = roomy ? (m.depth >= R.deeper ? R.deeperGive : R.give) : null;
  if (m.never > (give ?? L.never)) v.push('never');
  if (m.neverFull > (give ?? L.neverFull)) v.push('neverFull');
  return v;
}
// what a chapter may use besides vines: its own new thing first (it has to be in most of its levels)
export const CHAPTERS = [
  { name: 'garden', things: ['bud', 'bubble'], own: [], thorns: 0.5, minSlack: 0.7, window: THRESHOLDS.window(0), seed: 101 },
  { name: 'evening', things: ['puff', 'bud', 'bubble'], own: ['puff'], thorns: 0.5, timed: 0.3, minSlack: 0.55, window: THRESHOLDS.window(1), seed: 202 },
  { name: 'night', things: ['shroom', 'puff', 'bud', 'bubble'], own: ['shroom'], thorns: 0.6, timed: 0.2, minSlack: 0.5, window: THRESHOLDS.window(2), seed: 303 },
  { name: 'dusk', things: ['burrow', 'shroom', 'puff', 'bud', 'bubble'], own: ['burrow'], thorns: 0.6, timed: 0.2, minSlack: 0.5, window: THRESHOLDS.window(3), seed: 404 },
  { name: 'sky', things: ['flip', 'burrow', 'shroom', 'puff', 'bud', 'bubble'], own: ['flip'], thorns: 0.6, timed: 0.2, minSlack: 0.5, window: THRESHOLDS.window(4), seed: 505 },
  { name: 'together', things: ['flip', 'burrow', 'shroom', 'puff', 'bud', 'bubble'], own: [], thorns: 0.6, timed: 0.2, minSlack: 0.5, window: THRESHOLDS.window(5), seed: 606 },
];

const R = (v) => Math.round(v * 100) / 100;
const rad = (d) => (d * Math.PI) / 180;
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// why candidates die, by step (the counts of one process; gen.mjs --why prints them)
export const WHY = {};
const no = (why) => { WHY[why] = (WHY[why] || 0) + 1; return null; };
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

// ---------- the chapter's own thing ----------
// the event of the thing in m.kinds / in the game, by the name of the thing
const OWN_EVENT = { puff: 'puff', shroom: 'bounce', burrow: 'burrow', flip: 'flip' };
// the level without the chapter's own thing (the moves of the way stay: a move that does nothing is ignored)
function without(L, kind) {
  const o = copy(L);
  if (kind === 'puff') o.blowers = [];
  else if (kind === 'shroom') o.shrooms = [];
  else if (kind === 'burrow') o.burrows = [];
  else if (kind === 'flip') o.flip = null;
  return o;
}
// the own thing is put at the first moment it can be; before that the apple is made ready (a vine cut, a bubble popped)
function ownFirst(own, st, rnd) {
  // the weathercock: mostly after a vine is cut (a hanging apple turned up at once only flies off), or in a bubble after a pop
  if (own === 'flip') return st.roped && rnd() < 0.75 ? 'cut' : st.bubble && rnd() < 0.5 ? 'pop' : own;
  if (own === 'shroom') return !st.roped && !st.bubble && st.falling ? own : st.roped ? 'cut' : st.bubble ? 'pop' : null;
  // a burrow where the apple has moved off its start (else a vine is cut first)
  if (own === 'burrow') return st.bubble ? 'pop' : st.away < 1 && st.roped ? 'cut' : own;
  return own;
}

// ---------- how a level starts ----------
function start(spec, rnd) {
  const L = { apple: null, goal: FAR, ropes: [], buds: [], stars: [], bubbles: [], blowers: [], shrooms: [], thorns: [], burrows: [], flip: null };
  const kinds = spec.starts ? [...spec.starts] : ['hang', 'hang', 'vee', 'vee', 'swing', 'swing', 'loose', 'three'];
  // a mushroom: more from a hanging or resting apple, so that it falls straight down
  if (spec.ownSet && spec.own[0] === 'shroom') kinds.push('hang', 'hang', 'hang', 'hang', 'vee', 'vee', 'vee');
  if (!spec.starts && spec.things.includes('bubble')) kinds.push('bubbled');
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
  if (spec.ownSet && !used.has(spec.own[0])) return ownFirst(spec.own[0], st, rnd);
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
    if (!st.ids.length) return no('add:cut:noid');
    way.push([te, st.ids[Math.floor(rnd() * st.ids.length)]]);
  } else if (kind === 'pop') {
    if (!st.bubble) return no('add:pop:nobubble');
    way.push([te, 'pop']);
  } else if (kind === 'flip') {
    if (!L.flip) {
      // the weathercock stands at a side, away from everything
      for (let i = 0; i < 30 && !L.flip; i++) {
        const x = rnd() < 0.5 ? R(between(0.9, 1.6)) : R(between(8.4, 9.1)), y = R(between(3, 13));
        if (clear(L, x, y, 1.6) && nearest(s.path, x, y) > 1.7) L.flip = [x, y];
      }
      if (!L.flip) return no('add:flip:noplace');
    }
    way.push([te, 'flip']);
  } else if (kind === 'puff') {
    // beside the apple, blowing across its way (or against its fall)
    const dirs = st.roped || st.bubble ? [0, 180] : [0, 180, 0, 180, -90 * st.down];
    const deg = dirs[Math.floor(rnd() * dirs.length)] + Math.round(between(-12, 12)), dx = Math.cos(rad(deg)), dy = Math.sin(rad(deg));
    const far = between(1.4, 2.6), x = R(s.x - dx * far), y = R(s.y - dy * far);
    if (!inField(x, y, 0.7) || !clear(L, x, y, 1.5) || nearest(s.path, x, y) < 1.25) return no('add:puff:place');
    L.blowers.push([x, y, deg]);
    way.push([R(te - 0.04), 'puff' + (L.blowers.length - 1)]);
  } else if (kind === 'bubble') {
    const x = R(s.x), y = R(s.y);
    if (st.bubble || !inField(x, y, 1) || !clear(L, x, y, 1.5)) return no('add:bubble:place');
    L.bubbles.push([x, y]);
    want = 'bubble';
  } else if (kind === 'shroom') {
    if (st.roped || st.bubble || !st.falling) return no('add:shroom:state');
    // under the apple, its cap turned to it, tipped a little to one side
    const tip = rad(between(-(spec.ownSet ? 12 : 24), spec.ownSet ? 12 : 24)), nx = -(ux * Math.cos(tip) - uy * Math.sin(tip)), ny = -(ux * Math.sin(tip) + uy * Math.cos(tip));
    const deg = Math.round((Math.atan2(nx, -ny) * 180) / Math.PI), x = R(s.x + ux * (APPLE_R + 0.2)), y = R(s.y + uy * (APPLE_R + 0.2));
    if (Math.abs(deg) > 50 && Math.abs(deg) < 130) return no('add:shroom:side');   // a cap on its side reads badly
    if (!inField(x, y, 1.1) || !clear(L, x, y, 1.7)) return no('add:shroom:place');
    L.shrooms.push([x, y, deg, spec.ownSet ? 1.6 : 1.2]);   // a wide cap: a bounce is touchy enough
    want = 'bounce';
  } else if (kind === 'bud') {
    // the ring's edge where the apple is: it swings under the bud
    const r = R(between(1.6, 2.3)), a = rad(between(-75, 75)) + (st.down > 0 ? -Math.PI / 2 : Math.PI / 2);
    const x = R(s.x + Math.cos(a) * r * 0.96), y = R(s.y + Math.sin(a) * r * 0.96);
    if (!inField(x, y, 0.9) || !clear(L, x, y, 1.5)) return no('add:bud:place');
    L.buds.push([x, y, r]);
    want = 'grab';
  } else if (kind === 'burrow') {
    const x = R(s.x), y = R(s.y);
    if (!inField(x, y, 1) || !clear(L, x, y, 1.6)) return no('add:burrow:place');
    for (let i = 0; i < 30; i++) {
      const tx = R(between(1.3, 8.7)), ty = R(between(2, 11));
      if (Math.hypot(tx - x, ty - y) < 3.5 || !clear(L, tx, ty, 1.6) || nearest(s.path, tx, ty) < 1.4) continue;
      L.burrows.push([x, y, tx, ty]);
      want = 'burrow';
      break;
    }
    if (!want) return no('add:burrow:noexit');
  } else return null;

  // the way so far must stay as it was, the new thing must do its work, and the apple must go on
  const steps = s.path.length / 2, after = sim(L, way, te + 0.45);
  if (after.g.over) return no('add:' + kind + ':after-over');
  if (!visible(after.path)) { if (process.env.DBG && kind === 'flip') { const q = after.path; let k = 0; for (; k < q.length; k += 2) if (q[k] < SEEN.x0 || q[k] > SEEN.x1 || q[k + 1] < SEEN.y0 || q[k + 1] > SEEN.y1) break; console.error('flip off at step', k / 2, 'of', q.length / 2, 'xy', q[k], q[k + 1], 'te', te, 'apple', s.x, s.y, 'v', s.vx, s.vy, 'roped', st.roped); } return no('add:' + kind + ':after-offscreen'); }
  const moved = kind === 'cut' || kind === 'pop' || kind === 'flip' || kind === 'puff';
  if (!samePrefix(s.path, after.path, Math.max(0, steps - (moved ? 6 : 14)))) return no('add:'+kind+':prefix-changed');
  if (want && !after.events.some((e) => e.type === want && e.t > te - 0.2)) return no('add:'+kind+':no-event');
  if (moved) {
    // the move has to change something: compare with the apple left alone
    const alone = sim(L, way0, te + 0.45);
    if (alone.g.over) return no('add:'+kind+':alone-over');
    if (Math.hypot(alone.x - after.x, alone.y - after.y) < (kind === 'puff' ? 0.5 : 0.25)) return no('add:'+kind+':no-change');
  }
  const at = want ? after.events.find((e) => e.type === want && e.t > te - 0.2).t : te;
  return { L, way, at: Math.max(te, at) };
}

// ---------- the hedgehog, the stars, the thorns ----------
function seat(L, way, cur, rnd, spec = {}) {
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
  if (!spots.length) return null;
  if (spec.ownSet) {
    // the hedgehog where the way does not come without the chapter's own thing
    const bare = without(L, spec.own[0]);
    const mine = spots.filter(([x, y]) => !play({ ...bare, goal: [x, y] }, way).won);
    if (!mine.length) return no('build:seat-without-own');
    return mine[Math.floor(rnd() * mine.length)];
  }
  return spots[Math.floor(rnd() * spots.length)];
}
function stars(L, way, first, rnd, shortest = 90) {
  const s = sim(L, way, 20), n = s.path.length / 2, from = Math.round((first + 0.2) / DT), to = n - Math.round(0.3 / DT);
  if (s.g.state !== 'won' || to - from < shortest) return no('stars:short');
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
  return no('stars:none');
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
// one thorn bar centred at (x, y): kept only if it stays clear of the way, of everything and of the vines; true if put
function tryThorn(L, wayPath, x, y, rnd) {
  const between = (a, b) => a + rnd() * (b - a);
  const deg = [0, 0, 90, 30, -30][Math.floor(rnd() * 5)], half = R(between(0.8, 1.5));
  const cx = Math.cos(rad(deg)) * half, cy = Math.sin(rad(deg)) * half;
  if (!inField(x - cx, y - cy, 0.5) || !inField(x + cx, y + cy, 0.5)) return false;
  if (segToPath(wayPath, x - cx, y - cy, x + cx, y + cy) < APPLE_R + 0.9) return false;
  const pts = [...things(L), ...L.stars, [L.goal[0], L.goal[1] - 0.5], [L.goal[0], L.goal[1] - 0.5], L.apple];
  if (pts.some(([px, py], k) => segDist(px, py, px, py, x - cx, y - cy, x + cx, y + cy) < (k >= pts.length - 3 ? 2.8 : 1.25))) return false;
  if (L.ropes.some(([px, py]) => segDist(px, py, L.apple[0], L.apple[1], x - cx, y - cy, x + cx, y + cy) < 0.6)) return false;
  L.thorns.push([x, y, deg, half]);
  return true;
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
    if (tryThorn(L, s.path, x, y, rnd)) n++;
  }
}

// ---------- a whole level ----------
export function build(spec, rnd, events) {
  const st0 = start(spec, rnd);
  if (!st0) return no('build:start');
  let { L } = st0, way = [], cur = 0.3;
  const kinds = [st0.kind], used = new Set();
  for (let k = 0; k < events; k++) {
    let done = false;
    for (let tries = 0; tries < 14 && !done; tries++) {
      // the own thing of the own set: looked at half a second on, when the last move has done its work
      const pre = spec.ownSet && !used.has(spec.own[0]);
      const off = spec.own && spec.own[0] === 'flip' ? 0.15 : 0.5, now = sim(L, way, pre ? cur + off : cur), st = stateOf(now);
      st.away = Math.hypot(now.x - L.apple[0], now.y - L.apple[1]);
      if (now.g.over) return no('build:over');
      const kind = choose(spec, st, rnd, used);
      if (!kind) return no('build:nokind');
      const te = R(pre ? cur + off + (kind === 'shroom' ? 0.3 + rnd() * 0.5 : kind === 'flip' ? rnd() * 0.2 : gap(kind, st, rnd, way.length === 0 && k === 0)) : cur + gap(kind, st, rnd, way.length === 0 && k === 0));
      const s = sim(L, way, te);
      if (s.g.over || !visible(s.path)) continue;
      const res = add(kind, te, L, way, s, rnd, spec);
      if (!res) continue;
      L = res.L; way = res.way.sort((a, b) => a[0] - b[0]); cur = R(res.at);
      kinds.push(kind); used.add(kind); used.last = kind; if (kind === 'flip') used.flips = (used.flips || 0) + 1;
      done = true;
    }
    if (!done) return no('build:event-failed');
  }
  if (way.length < 1) return no('build:noway');
  const goal = seat(L, way, cur, rnd, spec);
  if (!goal) return no('build:seat');
  L.goal = goal;
  const got = stars(L, way, way[0][0], rnd, spec.shortest || (spec.easy || spec.fast ? 60 : 90));
  if (!got) return no('build:stars');
  L.stars = got.map(([x, y]) => [x, y]);
  if (rnd() < spec.thorns) thorns(L, way, rnd);
  if (spec.ownSet && !kinds.includes(spec.own[0])) return no('build:own-missing');
  // a star that does not wait: the first one, if the way gets to it soon enough to be fair
  if (spec.timed && rnd() < spec.timed) {
    const t = got[0][2] * DT;
    if (t > 1.6) L.stars[0] = [got[0][0], got[0][1], R(Math.ceil((t + 1.3) * 2) / 2)];
  }
  return check(L, way, kinds, spec);
}

// everything a level has to be; returns it with its numbers, or null
export function check(L, way0, kinds, spec) {
  if (!play(L, way0).full) return no('check:notfull');
  const way = centre(L, way0), v = play(L, way);
  if (!v.full || v.time > 11 || v.time < (spec.easy || spec.fast ? 1.2 : 2)) return no('check:time');
  if (spec.moves && way.length !== spec.moves) return no('check:moves');
  if (spec.need && !kinds.includes(spec.need)) return no('check:need');
  const s = sim(L, way, 20);
  if (!visible(s.path)) return no('check:invisible');
  // the apple does not fly over the weathercock or a blower, at any time of the way
  if (L.flip && nearest(s.path, L.flip[0], L.flip[1]) < 1.35) return no('check:flip-near');
  if (L.blowers.some(([x, y]) => nearest(s.path, x, y) < 1.1)) return no('check:blower-near');
  for (let i = 1; i < way.length; i++) if (way[i][0] - way[i - 1][0] < 0.35) return no('check:two-at-once');   // two moves at once
  if (spec.ownSet && play(without(L, spec.own[0]), way).won) return no('check:own-not-needed');   // the way without the thing does not win
  if (play(L, []).won) return no('check:idle-wins');
  if (!spec.easy && play(L, L.ropes.map((_, i) => [0.3, 'r' + i])).won) return no('check:lazy-wins');   // cutting everything at once wins
  // every move is needed to win; in a way of four moves or more one may be for the stars alone
  let spare = 0;
  for (let i = 0; i < way.length; i++) {
    const w = play(L, way.filter((_, k) => k !== i));
    if (w.full) return no('check:move-for-nothing');   // a move for nothing
    if (w.won) spare++;
  }
  if (spare > (way.length >= 4 ? 1 : 0)) return no('check:spare');
  const room = narrowest(L, way);
  if (room < (spec.window || WINDOW)) return no('check:window');
  if (spec.roomMax && room > spec.roomMax) return no('check:roomMax');   // a single move that can wait is no timing
  const k = slack(L, way);
  if (k < spec.minSlack) return no('check:slack');
  const level = {};
  for (const key of ['apple', 'goal', 'ropes', 'buds', 'stars', 'bubbles', 'blowers', 'shrooms', 'thorns', 'burrows']) if (key === 'apple' || key === 'goal' || L[key].length) level[key] = L[key];
  if (L.flip) level.flip = L.flip;
  return { level, way, kinds, slack: k, room, time: v.time, hard: way.length + kinds.length * 0.3 + (room === Infinity ? 0 : Math.max(0, 0.6 - room) * 4) };
}

// ---------- the pool: candidates with their numbers ----------
// The simple set for the first places of the first chapter: vines only, one or two moves.
export const EASY_SPEC = { name: 'easy', things: [], own: [], thorns: 0, minSlack: 0.7, window: THRESHOLDS.window(0), seed: 111, easy: true, starts: ['swing', 'swing', 'swing', 'hang', 'vee', 'loose'] };
// The set of one move for the first places of the first chapter: one vine, the apple already swinging, one cut at the
// right moment, a window of 0.3 to 0.7 s (there are swings enough for two or three tries). `luck` is not limited here.
export const ONE_SPEC = { name: 'one', things: [], own: [], thorns: 0, minSlack: 0.6, window: 0.3, roomMax: 0.7, seed: 131, easy: true, shortest: 36, moves: 1, starts: ['swing'], events: [1, 1] };
// The middle set, for the gap between easy and the built levels: few moves, wide windows, stars on the way.
// chapter 1: one timed move (a swing, a bubble) or two moves with a window of half a second; chapters 2 and 3: two
// moves, one of them the chapter's new thing.
export const MIDS = [
  [{ moves: 1, fast: true, window: 0.35, roomMax: 1.2, starts: ['swing', 'swing', 'swing', 'loose', 'bubbled'], events: [1, 1] },
   { moves: 2, window: 1.0, events: [2, 2] }],
  [{ moves: 2, window: 1.0, need: 'puff', events: [2, 3] }],
  [{ moves: 2, window: 1.0, need: 'shroom', events: [2, 3] }],
];
const OWNS = [null, 'puff', 'bounce', 'burrow', 'flip', null];
const POOL = process.env.POOL || os.homedir() + '/tmp/snip/pool';
const hashOf = (o) => { let h = 2166136261; const t = JSON.stringify(o); for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; };
const emptyL = () => ({ apple: null, goal: FAR, ropes: [], buds: [], stars: [], bubbles: [], blowers: [], shrooms: [], thorns: [], burrows: [], flip: null });
const toL = (level) => ({ ...emptyL(), ...copy(level) });
const mustMin = (way) => (way.length >= 4 ? way.length - 1 : way.length);
// the cheap numbers that end a candidate at once (the weakest of what any place asks)
let LAST = '';
function giveUp(c, way, easy, ownSet = false) {
  const T = THRESHOLDS;
  const why = (r) => (ownSet && !r.kinds.split(' ').includes(OWN_EVENT[CHAPTERS[c].own[0]]) ? 'no-own' : null)
    || (!easy && r.luck > T.luck(c) ? 'luck' : null) || (!easy && r.lazy ? 'lazy' : null) || (r.must === null ? 'must-null' : null)
    || (r.must < mustMin(way) ? 'must' : null) || (r.aim !== null && r.aim < T.aim ? 'aim' : null) || (r.aim !== null && r.aimWin < T.aimWin ? 'aimWin' : null)
    || (r.time > (way.length >= T.long.depth ? T.long : T).time ? 'time' : null) || (r.wait > T.wait ? 'wait' : null);
  return (r) => { LAST = why(r); return !!LAST; };
}
// a thorn on the way of the plan that wins with fewer moves, away from the true way; the level or null
function block(level, way, plan, rnd) {
  const L = toL(level), ctx = context(level);
  // times for the plan's moves: the first search that wins, moments on a grid
  let found = null, budget = 1500;
  const go = (k, t, script) => {
    if (found || budget <= 0) return;
    if (k === plan.length) { budget--; if (run(ctx, script).won) found = script; return; }
    for (let d = k ? 0.4 : 0.3; d <= (k ? 2.8 : 3.4) && !found; d += 0.4) go(k + 1, t + d, [...script, [R(t + d), plan[k]]]);
  };
  go(0, 0, []);
  if (!found) return null;
  const mine = sim(L, way, 20).path, theirs = sim(L, found, 20).path;
  for (let tries = 0; tries < 60; tries++) {
    const i = Math.floor((0.15 + rnd() * 0.8) * (theirs.length / 2));
    if (tryThorn(L, mine, R(theirs[i * 2]), R(theirs[i * 2 + 1]), rnd)) {
      const out = {};
      for (const key of ['apple', 'goal', 'ropes', 'buds', 'stars', 'bubbles', 'blowers', 'shrooms', 'thorns', 'burrows']) if (key === 'apple' || key === 'goal' || L[key].length) out[key] = L[key];
      if (L.flip) out.flip = L.flip;
      return out;
    }
  }
  return null;
}
// a thorn on a way that wins without the chapter's own thing (found by trying: random moves at random times), away
// from the true way; the level or null
function blockOwn(level, way, c, rnd) {
  const L = toL(level), ctx = context(level), ev = OWN_EVENT[CHAPTERS[c].own[0]], uni = [...new Set(universe(level))];
  const bare = (sc) => { const r = run(ctx, sc); return r.won && !r.g.events.some((e) => e.type === ev); };
  let found = null;
  for (let n = 0; n < 2500 && !found; n++) {
    const len = 1 + Math.floor(rnd() * Math.min(4, way.length + 1)), left = [...uni], script = [];
    let t = 0;
    for (let k = 0; k < len && left.length; k++) {
      t += k ? 0.3 + rnd() * 2.2 : 0.3 + rnd() * 3;
      script.push([R(t), left.splice(Math.floor(rnd() * left.length), 1)[0]]);
    }
    if (bare(script)) found = script;
  }
  if (!found) return no('blockOwn:no-bare-win');
  for (let k = found.length - 1; k >= 0; k--) { const less = found.filter((_, i) => i !== k); if (less.length && bare(less)) found = less; }
  const mine = sim(L, way, 20).path, theirs = sim(L, found, 20).path;
  for (let tries = 0; tries < 60; tries++) {
    const i = Math.floor((0.1 + rnd() * 0.85) * (theirs.length / 2));
    if (tryThorn(L, mine, R(theirs[i * 2]), R(theirs[i * 2 + 1]), rnd)) {
      const out = {};
      for (const key of ['apple', 'goal', 'ropes', 'buds', 'stars', 'bubbles', 'blowers', 'shrooms', 'thorns', 'burrows']) if (key === 'apple' || key === 'goal' || L[key].length) out[key] = L[key];
      if (L.flip) out.flip = L.flip;
      return out;
    }
  }
  return no('blockOwn:no-thorn-place');
}
const needLeast = (c) => (c >= 3 ? 3 : c >= 1 ? 2 : 0);
const bypass = (m, c, way) => m.short && m.short[1] >= 0.1 && m.short[0].length < way.length && way.length >= needLeast(c) && needLeast(c) > 0 && (m.least === null || m.least < needLeast(c));
// measures a built level; up to three thorns on shorter ways; null when it fails
function finish(c, spec, lv) {
  let { level, way } = lv;
  const own = OWNS[c], easy = !!spec.easy, ownSet = !!spec.ownSet;
  const meas = () => measure(level, way, { own, giveUp: giveUp(c, way, easy, ownSet) });
  let m = meas();
  if (!m) return no('giveUp:' + LAST);
  let added = 0;
  const rnd = rng(hashOf(level));
  const lowOwn = () => ownSet && m.own !== null && m.own < THRESHOLDS.own;
  while (m && (bypass(m, c, way) || lowOwn())) {
    if (added === 3) return no(lowOwn() ? 'own:three-thorns-not-enough' : 'bypass:three-thorns');
    const nl = lowOwn() ? blockOwn(level, way, c, rnd) : block(level, way, m.short[0], rnd);
    if (!nl) return no('block:none');
    const re = check(toL(nl), way, lv.kinds, spec);
    if (!re) return no('block:recheck');
    level = re.level; way = re.way; added++;
    m = meas();
    if (!m) return no('giveUp:' + LAST + ':after-thorn');
  }
  if (!m) return null;
  Object.assign(m, deep(level, way, { own }));
  m.score = scoreOf(m);
  return { level, way, kinds: lv.kinds, thorns: added, m };
}
const ATTEMPTS = 8000, SELECT_MOST = 60, REKEY = 40;
const STOP = { at: Infinity };   // --why: the time to stop
// one batch of the pool: the same seed gives the same candidates
function makeBatch(c, batch, count, easy, mid, ownSet, one) {
  const variant = mid ? MIDS[c][batch % MIDS[c].length] : null;
  const spec = one ? ONE_SPEC : easy ? EASY_SPEC : mid ? { ...CHAPTERS[c], ...variant, seed: CHAPTERS[c].seed + 31 } : ownSet ? { ...CHAPTERS[c], ownSet: true, need: CHAPTERS[c].own[0], seed: CHAPTERS[c].seed + 57 } : CHAPTERS[c], rnd = rng(spec.seed * 1009 + batch * 7 + 1), out = [];
  for (let n = 0; n < ATTEMPTS && out.length < count && Date.now() < STOP.at; n++) {
    const events = one ? 1 : mid ? variant.events[0] + Math.floor(rnd() * (variant.events[1] - variant.events[0] + 1)) : easy ? (rnd() < 0.6 ? 1 : 2) : 2 + Math.floor(rnd() * 4);
    const lv = build(spec, rnd, events);
    const got = lv && finish(c, spec, lv);
    if (got) out.push(got);
  }
  return out;
}
// the hand-made levels of a chapter
function handLevels(c) {
  let n = 0;
  for (let i = 0; i < c; i++) n += HAND[i].length;
  return HAND[c].map((level, i) => ({ hand: i, level, way: SOLUTIONS[n + i] || [] }));
}
const file = (task) => `${POOL}/${task.one ? 'one' : task.easy ? 'easy' : task.mid ? 'mid' + task.c : task.own ? 'own' + task.c : 'ch' + task.c}/b${task.batch}.json`;
function runTask(t) { return t.numbers ? measure(t.level, t.way, { own: OWNS[t.c], deep: true }) : makeBatch(t.c, t.batch, t.count, t.easy, t.mid, t.own, t.one); }

// ---------- the numbers of the levels ----------
// They are kept apart from the levels, in POOL/numbers/<hash of the code that measures>.jsonl, a line for a level, its way and
// the chapter's thing it was measured for: after a change of that code the old ones are not found and cannot be mixed in.
// `--rekey OLD` takes them over when the change did not change them (it measures some of them again to see that).
const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const numbersOf = (code) => `${POOL}/numbers/${code}.jsonl`;
const keyIn = (e, c) => createHash('sha256').update(JSON.stringify([e.level, e.way, OWNS[c]])).digest('hex').slice(0, 20);
const readNumbers = (path) => new Map(fs.existsSync(path) ? fs.readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => { const { k, m } = JSON.parse(l); return [k, m]; }) : []);
const HERE = codeHash(ROOT);   // once: the file may change under a long run
let kept = null;
const known = () => (kept ||= readNumbers(numbersOf(HERE)));
function keep(e, c, m) {
  const k = keyIn(e, c), path = numbersOf(HERE);
  if (known().has(k)) return;
  known().set(k, m);
  fs.mkdirSync(`${POOL}/numbers`, { recursive: true });
  fs.appendFileSync(path, JSON.stringify({ k, m }) + '\n');
}
const numbers = (e, c) => known().get(keyIn(e, c));
// the tasks for the levels ({ level, way, c }) that have no numbers yet, each once
function missing(list) {
  const seen = new Set(), out = [];
  for (const { level, way, c } of list) { const k = keyIn({ level, way }, c); if (!known().has(k) && !seen.has(k)) { seen.add(k); out.push({ numbers: true, level, way, c }); } }
  return out;
}

// ---------- the levels of the designers (tools/designed.json) ----------
// what the tests ask of every level: three stars, the hedgehog whole on the screen, things in the field, stars apart, a
// vine as long as the way to the apple; the names of what a level breaks
export function misfit(level) {
  const g = new Game(level, { visual: false }), L = g.level, bad = [];
  if (L.stars.length !== 3) bad.push('stars');
  if (!(L.goal.x >= 1.7 && L.goal.x <= W - 1.5 && L.goal.y >= 2.5 && L.goal.y <= H - 2)) bad.push('hedgehog');
  for (const p of [L.apple, ...L.stars, ...L.ropes, ...L.buds, ...L.bubbles, ...L.blowers, ...L.shrooms, ...L.thorns, ...L.burrows.flat(), ...(L.flip ? [L.flip] : [])])
    if (!(p.x >= 0.5 && p.x <= W - 0.5 && p.y >= 1 && p.y <= H - 1)) { bad.push('off the field'); break; }
  for (const s of L.stars) for (const q of L.stars) if (!(s === q || Math.hypot(s.x - q.x, s.y - q.y) > 1)) { bad.push('stars on top of each other'); return bad; }
  for (const r of L.ropes) if (!(r.len >= Math.hypot(L.apple.x - r.x, L.apple.y - r.y) - 1e-9)) bad.push('short vine');
  if (!L.ropes.length) bad.push('no vines');
  // things on top of each other (the eye finds it, the test does not): a star on the apple, near the hedgehog, in a bubble
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), at = (t) => [t.x, t.y];
  for (const st of L.stars.map(at)) {
    if (d(st, at(L.apple)) < 0.8) bad.push('a star on the apple');
    if (d(st, at(L.goal)) < 1.3) bad.push('a star by the hedgehog');
    if (L.bubbles.some((b) => d(st, at(b)) < 0.7)) bad.push('a star on a bubble');
    if (L.ropes.some((r) => d(st, at(r)) < 0.7)) bad.push('a star on a peg');
  }
  return [...new Set(bad)];
}
// Nothing lies on anything else at the start: the middles are at least the two seen radii apart (public/view.js draws
// them so), CROWD_TOUCH of touching allowed. A vine's peg is CROWD_PEG from the apple, or the vine is not seen. Meant to
// lie on each other: the bubble around the apple, a star on a vine, whatever is inside the reach of a bud.
export const SEEN_R = {
  star: (0.88 + 0.17) * STAR_R,   // the points and half of the soft edge
  burrow: BURROW_R * 1.3,         // the rim
  bubble: BUBBLE_R,
  blower: 0.6,                    // the horn
  hog: 1.2,                       // the coat: between the valleys and the tips of its spikes, around the middle of the body
  apple: APPLE_R,
  thorn: 0.44,                    // the spikes, to both sides of the twig
  shroom: 0.5,                    // the cap and the stem, along its width
};
export const HOG_UP = 0.42, CROWD_TOUCH = 0.1, CROWD_PEG = 1;
// the names of what lies on what, in words; an empty list: the level is clear
export function crowd(level) {
  const L = new Game(level, { visual: false }).level, bad = [], S = SEEN_R;
  const hog = { x: L.goal.x, y: L.goal.y - HOG_UP };
  const dot = (p, r, name) => ({ x0: p.x, y0: p.y, x1: p.x, y1: p.y, r, name });
  // a long thing: its middle line, `end` shorter at both ends (the round end of the line makes up for it)
  const bar = (s, r, end, name) => { const h = Math.max(0, s.half - end), cx = Math.cos(s.a) * h, sy = Math.sin(s.a) * h; return { x0: s.x - cx, y0: s.y - sy, x1: s.x + cx, y1: s.y + sy, r, name }; };
  const meet = (a, b) => {
    const d = a.x0 === a.x1 && a.y0 === a.y1 ? segDist(a.x0, a.y0, a.x0, a.y0, b.x0, b.y0, b.x1, b.y1) : segDist(a.x0, a.y0, a.x1, a.y1, b.x0, b.y0, b.x1, b.y1);
    if (d < a.r + b.r - CROWD_TOUCH) bad.push(`${a.name} on ${b.name} (${R(d)} of ${R(a.r + b.r)})`);
  };
  const H1 = dot(hog, S.hog, 'the hedgehog'), apple = dot(L.apple, S.apple, 'the apple');
  const stars = L.stars.map((p, i) => dot(p, S.star, 'star ' + (i + 1)));
  const holes = L.burrows.flat().map((p, i) => dot(p, S.burrow, 'burrow ' + (i + 1)));
  const blowers = L.blowers.map((p, i) => dot(p, S.blower, 'blower ' + (i + 1)));
  const bubbles = L.bubbles.filter((b) => Math.hypot(b.x - L.apple.x, b.y - L.apple.y) > 0.01).map((p, i) => dot(p, S.bubble, 'bubble ' + (i + 1)));
  const thorns = L.thorns.map((s, i) => bar(s, S.thorn, 0, 'thorn ' + (i + 1)));
  const shrooms = L.shrooms.map((s, i) => bar(s, S.shroom, S.shroom, 'mushroom ' + (i + 1)));
  // what the eye sees of the apple: the bubble around it, if it starts in one
  const core = bubbles.length < L.bubbles.length ? dot(L.apple, S.bubble, 'the apple') : apple;
  for (const s of stars) for (const o of [...holes, H1, ...blowers, ...bubbles]) meet(s, o);
  for (const b of bubbles) for (const o of [H1, ...holes, ...blowers, core]) meet(b, o);
  // a star on the apple (or its bubble): no touching at all from the apple itself, or it is taken in the first frame
  L.stars.forEach((p, i) => { const d = Math.hypot(p.x - L.apple.x, p.y - L.apple.y), need = Math.max(APPLE_R + STAR_R, core.r + S.star - CROWD_TOUCH); if (d < need) bad.push(`star ${i + 1} on the apple (${R(d)} of ${R(need)})`); });
  for (const h of holes) for (const o of [H1, core]) meet(h, o);
  holes.forEach((h, i) => holes.slice(i + 1).forEach((o) => meet(h, o)));
  for (const b of blowers) for (const o of [H1, core, ...holes]) meet(b, o);
  for (const t of thorns) for (const o of [apple, ...stars, H1, ...blowers, ...holes, ...bubbles]) meet(t, o);
  for (const s of shrooms) for (const o of [H1, ...stars, ...holes, ...bubbles]) meet(s, o);
  L.ropes.forEach((r, i) => { const d = Math.hypot(r.x - L.apple.x, r.y - L.apple.y); if (d < CROWD_PEG - CROWD_TOUCH) bad.push(`the peg of vine ${i + 1} on the apple (${R(d)} of ${CROWD_PEG})`); });
  return bad;
}
// what the test of the built levels asks besides: the apple stays on the screen on its way, every move of the way is needed,
// moves are not on top of each other, the hedgehog is not by the apple; the names of what a level with its way breaks
export function misway(level, way) {
  const bad = [], g = new Game(level, { visual: false });
  let i = 0;
  while (!g.over && g.t < 14) {
    while (i < way.length && way[i][0] <= g.t + 1e-9) act(g, way[i++][1]);
    g.step();
    if (!(g.apple.x > 0.4 && g.apple.x < W - 0.4 && g.apple.y > 0.9 && g.apple.y < H - 0.6)) { bad.push('the apple leaves the screen'); break; }
  }
  if (g.state !== 'won' && !bad.length) bad.push('the way does not win');
  for (let k = 0; k < way.length; k++) {
    if (play(level, way.filter((_, q) => q !== k)).full) { bad.push('a move is not needed'); break; }
    if (k && way[k][0] - way[k - 1][0] < 0.35) { bad.push('moves too close'); break; }
  }
  if (Math.hypot(g.level.goal.x - g.level.apple.x, g.level.goal.y - g.level.apple.y) < 4) bad.push('the hedgehog is by the apple');
  return bad;
}
// Nothing for nothing: the names of the things without which the level is the same. A vine or a bubble: without it (and without
// its own cut or pop) the apple does the same for the first STILL seconds, and the rest of the way still brings three
// stars. A bud, a mushroom, a burrow: the same way brings three stars without it. A blower may be there to mislead.
// A level with a plain win (`win`): a thing is for nothing when neither the way nor the win needs it, that is, when without it the
// win still wins with as many stars.
export const STILL = 2, STILL_OFF = 0.3;
const pointlessSeen = new WeakMap();
export function pointless(level, way, win = null) {
  const text = JSON.stringify([way, win]), was = pointlessSeen.get(level);
  if (was && was.text === text) return was.out;
  const out = [], rest = [], stars = win && play(level, win).stars;
  play(level, [], rest);
  // how far the apple gets from where it would be, before anything is done
  const off = (less) => {
    const path = []; play(less, [], path);
    let most = 0;
    for (let i = 0; i < Math.min(rest.length, path.length, STILL * 10); i++) most = Math.max(most, Math.hypot(rest[i][0] - path[i][0], rest[i][1] - path[i][1]));
    return most;
  };
  for (const [kind, name, move] of [['ropes', 'vine', 'r'], ['bubbles', 'bubble', null], ['buds', 'bud', 'b'], ['shrooms', 'mushroom', null], ['burrows', 'burrow', null]]) {
    const hangs = kind === 'ropes' || kind === 'bubbles';
    (level[kind] || []).forEach((_, j) => {
      // the script does as well without the thing: what to say of it, or null
      const idle = (script, does) => {
        const { level: less, way: left, used } = withoutThing(level, script, kind, j, move), ways = [[left, used]];
        if (kind === 'bubbles') script.forEach((x, q) => { if (x[1] === 'pop') ways.push([script.filter((_, z) => z !== q), true]); });
        for (const [w, own] of ways) {
          if (!w.length || (own && !hangs) || !does(play(less, w)) || (hangs && off(less) > STILL_OFF)) continue;
          return own ? '(its move is for nothing)' : '(never needed)';
        }
        return null;
      };
      const why = idle(way, (v) => v.full);
      if (why && !(win && !idle(win, (v) => v.won && v.stars === stars))) out.push(`${name} ${j + 1} ${why}`);
    });
  }
  pointlessSeen.set(level, { text, out });
  return out;
}
// the level without the j-th thing of a kind, and the way without its moves, the numbers of the others moved up
export function withoutThing(level, way, kind, j, move = { ropes: 'r', buds: 'b' }[kind]) {
  const less = { ...level, [kind]: level[kind].filter((_, q) => q !== j) }, left = [];
  if (!less[kind].length && kind !== 'ropes') delete less[kind];
  let used = false;
  for (const [t, m] of way) {
    const n = move && new RegExp(`^${move}\\d+$`).test(m) ? Number(m.slice(move.length)) : null;
    if (n === j) used = true;
    else left.push([t, n !== null && n > j ? move + (n - 1) : m]);
  }
  return { level: less, way: left, used };
}
// the same level with the hedgehog and the things that stick out moved into the field (the way is to be played again)
export function nudge(level) {
  const L = JSON.parse(JSON.stringify(level)), cl = (v, lo, hi) => R(Math.min(hi, Math.max(lo, v)));
  L.goal = [cl(L.goal[0], 1.7, W - 1.5), cl(L.goal[1], 2.5, H - 2)];
  const at = (a) => { a[0] = cl(a[0], 0.5, W - 0.5); a[1] = cl(a[1], 1, H - 1); };
  for (const k of ['stars', 'ropes', 'buds', 'bubbles', 'blowers', 'shrooms', 'thorns']) for (const a of L[k] || []) at(a);
  for (const b of L.burrows || []) { b[0] = cl(b[0], 0.5, W - 0.5); b[1] = cl(b[1], 1, H - 1); b[2] = cl(b[2], 0.5, W - 0.5); b[3] = cl(b[3], 1, H - 1); }
  if (L.flip) at(L.flip);
  return L;
}
// [{ c, idea, level, way, win?, name?, first? }]: `win` is the plain win of a level with two ideas, `name` what it is called,
// `first` its place (from 1) among the first ones; c is the chapter from 0, idea one short English phrase. The numbers of a level are in the pool
// (the key is the hash of the level and its way); `ownAt`: how much the learners use the new thing of a neighbour chapter,
// where the level may stand as well.
const DESIGNED = fileURLToPath(new URL('./designed.json', import.meta.url));
export const readDesigned = () => JSON.parse(fs.readFileSync(DESIGNED, 'utf8'));
export const writeDesigned = (list) => fs.writeFileSync(DESIGNED, '[\n' + list.map((e) => '  ' + JSON.stringify(e)).join(',\n') + '\n]\n');
export const keyOf = (d) => hashOf([d.level, d.way]).toString(16);
// the chapters a designed level is measured for: its own, and the neighbours that know all its things (the last chapter is
// nobody's neighbour: it takes what they leave over, see lastOf)
const homesOf = (d) => [d.c, d.c - 1, d.c + 1].filter((k) => k === d.c || (d.c !== SIXTH && k >= 0 && k < SIXTH && earliest(d.level) <= k));
// tasks done in `jobs` child processes; the results are kept in files, so what is there is not made again
async function runTasks(tasks, jobs, log) {
  const todo = tasks.filter((t) => t.numbers || !fs.existsSync(file(t)));
  log(`${todo.length} tasks to do in ${POOL}`);
  let next = 0, done = 0;
  const kids = [];   // the worker that gets the last result was never told to stop: it stayed (and the parent with it)
  await new Promise((resolve, reject) => {
    if (!todo.length) return resolve();
    for (let w = 0; w < Math.min(jobs, todo.length); w++) {
      const child = fork(fileURLToPath(import.meta.url), ['--worker']);
      kids.push(child);
      const give = () => { if (next < todo.length) child.send(todo[next++]); else child.kill(); };
      child.on('message', ({ task, res }) => {
        if (task.numbers) keep(task, task.c, res);
        else {
          fs.mkdirSync(file(task).replace(/\/[^/]*$/, ''), { recursive: true });
          fs.writeFileSync(file(task), JSON.stringify(res));
          for (const e of res) keep(e, task.c, e.m);
        }
        if (++done % 5 === 0 || done === todo.length) log(`${done}/${todo.length} tasks`);
        if (done === todo.length) resolve(); else give();
      });
      child.on('error', reject);
      give();
    }
  }).finally(() => { for (const k of kids) k.kill(); });
}
const load = (task) => JSON.parse(fs.readFileSync(file(task), 'utf8'));

// ---------- the order of a chapter ----------
// What stands first: the hand-made introductions, then the levels made by designers (AI), then the other hand-made ones,
// then the built ones. A designed level whose window is exactly on the edge of what is allowed goes after all of them.
export const tierOf = (e, c) => {
  if (e.designed) return e.m.room !== null && e.m.room - THRESHOLDS.window(c) < 0.005 ? 3 : e.moved && c !== SIXTH && !(e.m.own !== null && e.m.own >= THRESHOLDS.own) ? 2 : 0;
  return e.hand !== undefined ? 1 : 2;
};
// the trick designers like: a bud by the hedgehog catches the apple (two in a row are not put, if there is a way out)
export const budAtGoal = (e) => !!(e.level.buds && e.level.buds.some(([x, y]) => Math.hypot(x - e.level.goal[0], y - e.level.goal[1]) <= 4.5) && String(e.m.kinds).split(' ').includes('grab'));
// tricks that two levels in a row do not repeat: a bud by the hedgehog, a start from a slack vine
export const tricks = (e) => [budAtGoal(e) ? 'bud' : null, Array.isArray(e.kinds) && e.kinds[0] === 'loose' ? 'loose' : null].filter(Boolean);
const alike = (a, b) => !!(a && b) && tricks(a).some((t) => tricks(b).includes(t));
// the first chapter whose things a level may use (a level does not show what a later chapter brings)
export const earliest = (level) => (level.flip ? 4 : (level.burrows || []).length ? 3 : (level.shrooms || []).length ? 2 : (level.blowers || []).length ? 1 : 0);
export const DESIGNED_LEAST = 16;   // designed levels in a chapter, where there are enough
// chapters 2 to 5 start with their new thing: of the OPENING.length places after the introduction (from place
// OPENING.from, from 0) at least OPENING.own have `own` of the threshold
export const OPENING = { from: 1, length: 5, own: 4 };
// entries: { hand?, designed?, level, way, m, kinds }; returns the 24 in order, each with `place`, `off` (how far from its
// place on the curve) and `intro`; `tries`: the orders of the places that are tried (the best result stays); `first`: the levels
// that keep the first places (the easy start of the first chapter), as far as they are among the entries; `size`: how many
// places; `lastDepth`: the least depth of the last place, if more than the rules ask; `others`: the levels of the chapters
// that are set already (none here may look like one of them, tooAlike)
// the levels of the first places: the ones of designed.json with `first`, the place from 1; the hints of the swipe and of the
// pop are on them, so the hand-made introductions of the first chapter are not set
export const firstLevels = () => { const out = []; for (const d of readDesigned()) if (d.first) out[d.first - 1] = d.level; return out; };
export function arrange(c, entries, tries = Number(process.env.ARRANGE_TRIES) || 300, first = c === 0 ? firstLevels() : [], { size = CHAPTER, lastDepth = 0, others = [] } = {}) {
  const intro = (e) => e.hand !== undefined && (e.level.hint || e.hand === 0);
  const intros = entries.filter((e) => intro(e) && !first[0]).sort((a, b) => a.hand - b.hand);
  // the introductions come first, and what they show is not met before them: the bubbles are not before the bubble's lesson
  const base = new Array(size).fill(null);
  let popAt = null;
  first.forEach((level, p) => {
    const text = JSON.stringify(level), e = entries.find((x) => !intro(x) && x.m && JSON.stringify(x.level) === text);
    if (!e) return;
    base[p] = { ...e, place: p, pinned: true };
    if (level.hint === 'pop') popAt = p;
  });
  const pinned = new Set(base.filter(Boolean).map((e) => JSON.stringify(e.level)));
  const free = entries.filter((e) => !intro(e) && e.m && !pinned.has(JSON.stringify(e.level)) && !pointless(e.level, e.way, e.win).length && !others.some((l) => tooAlike(l, e.level)));
  intros.forEach((e, i) => {
    base[i] = { ...e, place: i, intro: true };
  });
  const rnd = rng(1000 + c);
  let best = null;
  for (let t = 0; t < tries; t++) {
    const res = once(c, free, base, popAt, t ? rnd : null, { size, lastDepth });
    if (!best || less(res.score, best.score)) best = res;
    // all the rules hold: still many orders more, for as many designed levels as there is room for
    if (best.score[0] === 0 && best.score[1] === 0 && best.score[2] === 0 && best.score[3] === 0 && best.score[4] === 0 && t >= 250) break;
  }
  // a place is empty or a rule is loosened: the end of the chapter once more, from a little before the first such place
  if (c !== SIXTH && (best.score[0] || best.score[1])) {
    const bad = best.out.findIndex((e) => !e || e.relaxed);
    for (const from of [bad - 2, bad - 4, bad - 6]) { const again = from > 0 && best.refill(from); if (again) return again; }
  }
  return best.out;
}
// The last chapter: as many places as can be filled by all the rules, none empty. `next`: the best try with one place more
// (what it would take to be longer), null at CHAPTER; `placed`: [] when there are fewer than LAST_LEAST.
export function arrangeLast(entries, others = []) {
  const deepOnes = entries.some((e) => e.m.depth >= LAST_DEPTH);
  let next = null;
  for (let size = CHAPTER; size >= LAST_LEAST; size--) {
    let tried = null;
    for (const lastDepth of deepOnes ? [LAST_DEPTH, 0] : [0]) {
      tried = arrange(SIXTH, entries, undefined, [], { size, lastDepth, others }).map((e) => e && { ...e, chapter: SIXTH, size });
      if (tried.every(Boolean)) return { placed: tried, next };
    }
    next = tried;
  }
  return { placed: [], next };
}
const less = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

// kept: every order of a chapter asks for the same pairs
const pairsSeen = new WeakMap();
function lookAlike(a, b) {
  let m = pairsSeen.get(a);
  if (!m) pairsSeen.set(a, m = new WeakMap());
  if (!m.has(b)) m.set(b, tooAlike(a, b));
  return m.get(b);
}
const REFILL_STEPS = 4000;
// one way of placing: `rnd` (or null) shakes the order of the places and the choice a little
function once(c, free, base, popAt, rnd, { size, lastDepth }) {
  const T = THRESHOLDS, out = base.slice(), used = new Set();
  const isOwn = (e) => c === 0 || c === SIXTH || (e.m.own !== null && e.m.own >= T.own);
  const opening = (p) => c > 0 && c !== SIXTH && p >= OPENING.from && p < OPENING.from + OPENING.length;
  const places = [];
  for (let p = 0; p < size; p++) if (!out[p]) places.push(p);
  const near = (p) => (e) => e.m.score - target(c, p, size);
  // the last chapter keeps what the tests ask of neighbours by itself: a breather is easier than both sides, any other level
  // is not easier than the one before it (but a breather) by more than TOLERANCE
  const smooth = (e, p) => {
    const rest = (q) => breather(c, q, size), step = (a, b) => b.m.score >= a.m.score - TOLERANCE - 1e-9;
    for (const q of [p - 1, p + 1]) if (out[q] && rest(p) !== rest(q) && !(rest(p) ? e.m.score < out[q].m.score : out[q].m.score < e.m.score)) return false;
    if (rest(p)) return true;
    const a = out[rest(p - 1) ? p - 2 : p - 1], b = out[rest(p + 1) ? p + 2 : p + 1];
    return !(a && !step(a, e)) && !(b && !step(e, b));
  };
  // relax: 0 all the rules; 1 not the share of levels with the new thing; 2 not "the same" either; 3 not the place's `least`
  const ok = (e, p, relax = 0) => {
    if (used.has(e)) return false;
    if (Math.abs(near(p)(e)) > TOLERANCE + 1e-9) return false;   // off the curve
    if (c === 0 && e.level.bubbles && e.level.bubbles.length && (popAt === null || p < popAt)) return false;
    const bad = vices(e.m, { chapter: c, place: p, size });
    if (c === SIXTH && (!smooth(e, p) || (p === size - 1 && e.m.depth < lastDepth))) return false;
    if (bad.length && !(relax >= 3 && bad.every((v) => v === 'least'))) return false;
    if (c === 0 && p < EASY.places && e.way.length > 2) return false;
    if (relax < 2) {
      const same = out.filter((o) => o && sameOf(o) === sameOf(e));
      if (same.length >= SAME_MOST(c) || same.some((o) => Math.abs(o.place - p) < SAME_GAP(c))) return false;
      if (c >= 1 && out.filter((o) => o && o.m.kinds === e.m.kinds).length >= KINDS_MOST) return false;
    }
    if (relax < 1 && !isOwn(e) && out.filter((o) => o && !isOwn(o)).length >= CHAPTER - T.ownLevels) return false;
    if (relax < 1 && !isOwn(e) && opening(p) && out.filter((o) => o && opening(o.place) && !isOwn(o)).length >= OPENING.length - OPENING.own) return false;
    if (relax < 2 && [out[p - 1], out[p + 1]].some((o) => alike(o, e))) return false;
    return !out.some((o) => o && lookAlike(o.level, e.level));   // never loosened
  };
  const jit = () => (rnd ? rnd() * 0.12 : 0);
  const key = (p) => (e) => {
    const side = [out[p - 1], out[p + 1]].some((o) => alike(o, e)) ? 1 : 0;
    return [tierOf(e, c), isOwn(e) ? 0 : 1, e.moved ? 1 : 0, side, Math.abs(near(p)(e)) + jit()];
  };
  const byKey = (p) => { const k = key(p), m = new Map(); return (a, b) => { for (const e of [a, b]) if (!m.has(e)) m.set(e, k(e)); const x = m.get(a), y = m.get(b); for (let i = 0; i < 5; i++) if (x[i] !== y[i]) return x[i] - y[i]; return a.m.score - b.m.score; }; };
  // the places with the fewest candidates near them first
  const count = (p) => free.filter((e) => ok(e, p)).length + (rnd ? rnd() * 3 : 0);
  const order = places.map((p) => [p, count(p)]).sort((a, b) => a[1] - b[1] || a[0] - b[0]).map((x) => x[0]);
  const put = (p, e, relax) => { used.add(e); out[p] = { ...e, place: p, off: R(near(p)(e)), ...(relax ? { relaxed: relax } : {}) }; };
  for (const p of order) {
    const list = free.filter((e) => ok(e, p)).sort(byKey(p));
    if (list.length) put(p, list[0], 0);
  }
  // what is left: a rule loosened step by step (written down in `relaxed`, the report counts them)
  // (not in the last chapter: it is shorter instead)
  for (let relax = 1; relax <= 3 && c !== SIXTH; relax++) {
    for (const p of places) {
      if (out[p]) continue;
      const list = free.filter((e) => ok(e, p, relax)).sort(byKey(p));
      if (list.length) put(p, list[0], relax);
    }
  }
  const got = out.filter(Boolean), designed = got.filter((e) => e.designed && tierOf(e, c) === 0).length;
  const pairs = out.filter((e, p) => e && out[p + 1] && alike(e, out[p + 1])).length;
  // steps down of more than TOLERANCE between the breathers, and breathers that are not easier than both sides (what the tests ask)
  const line = got.filter((e) => !e.intro && !e.pinned && !breather(c, e.place, size));
  const rough = line.filter((e, i) => i && e.m.score < line[i - 1].m.score - TOLERANCE - 1e-9).length
    + got.filter((e) => !e.pinned && breather(c, e.place, size) && [out[e.place - 1], out[e.place + 1]].some((o) => o && o.m.score <= e.m.score)).length;
  const score = [size - got.length, got.filter((e) => e.relaxed).length, Math.max(0, Math.min(DESIGNED_LEAST, free.filter((e) => e.designed).length) - designed), pairs, rough, -designed, R(got.reduce((a, e) => a + Math.abs(e.off || 0), 0))];
  // The end of the chapter from place `from` on filled again with no rule loosened, by going back where nothing fits (the
  // choice above never goes back); at most REFILL_STEPS tries, so it ends; null when that is not enough.
  const refill = (from) => {
    const kept = out.slice(), had = new Set(used);
    let left = REFILL_STEPS;
    for (let p = from; p < size; p++) if (!base[p] && out[p]) { for (const e of used) if (e.level === out[p].level) used.delete(e); out[p] = null; }
    const smoothEnd = () => out.every((e, p) => {
      if (!p || !e || e.intro || e.pinned || (out[p - 1] && out[p - 1].pinned)) return true;
      const rest = breather(c, p, size), before = out[p - 1];
      if (rest !== breather(c, p - 1, size)) return rest ? e.m.score < before.m.score : e.m.score > before.m.score && !(out[p - 2] && !out[p - 2].intro && e.m.score < out[p - 2].m.score - TOLERANCE);
      return before.intro || e.m.score >= before.m.score - TOLERANCE;
    });
    const go = (p) => {
      while (p < size && out[p]) p++;
      if (p >= size) return smoothEnd();
      const kinds = new Map();   // not more than two of the same kind in a place: the others would fail for the same reason
      for (const e of free.filter((x) => ok(x, p)).sort(byKey(p))) {
        const k = sameOf(e);
        if ((kinds.get(k) || 0) >= 2 || left-- <= 0) continue;
        kinds.set(k, (kinds.get(k) || 0) + 1);
        put(p, e, 0);
        if (go(p + 1)) return true;
        used.delete(e); out[p] = null;
      }
      return false;
    };
    if (go(from) && !out.some((e) => e.relaxed)) return out.slice();
    out.splice(0, size, ...kept); used.clear(); for (const e of had) used.add(e);
    return null;
  };
  return { out, score, refill };
}

// ---------- writing ----------
// the text of the chapters that are in levels-gen.js now
const CHAPTER_TEXT = /^  \[   \/\/ chapter (\d+)\n[^]*?\n  \],$/gm;
const writtenNow = () => new Map([...fs.readFileSync(FILE, 'utf8').matchAll(CHAPTER_TEXT)].map((m) => [Number(m[1]) - 1, m[0]]));
// `kept`: the chapters (from 0) that keep the text they have, by number
function write(all, kept = new Map()) {
  const one = (e) => {
    const note = `${e.designed ? 'designed: ' + e.idea + '; ' : ''}${e.m.kinds || ''}; score ${e.m.score}, depth ${e.m.depth}, hard ${e.m.hard}, window ${e.m.room}${e.hand === undefined ? '' : ', hand-made ' + (e.hand + 1)}`;
    if (e.hand !== undefined) return `    { hand: ${e.hand} },   // ${note}`;
    const body = Object.entries(e.level).map(([k, v]) => `${k}: ${JSON.stringify(v).replaceAll('"', "'")}`).join(', ');
    return `    { ${body}, way: ${JSON.stringify(e.way).replaceAll('"', "'")} },   // ${note}`;
  };
  const text = `// Written by tools/gen.mjs — do not edit by hand: the order of every chapter's levels, easier first by the curve of\n// \`score\` (tools/gen.mjs). Each is either \`{ hand: k }\`, the k-th hand-made level of the chapter (hand.js), or a level\n// with its \`way\`: the moves that bring all three stars ([seconds, move]). The levels of the designers (tools/designed.json)\n// come first, the generator builds the rest.\nexport const GEN = [\nCHAPTERS\n];\n`.replace(/"/g, '');
  const body = all.map((ch, i) => kept.get(i) ?? `  [   // chapter ${i + 1}\n${ch.map(one).join('\n')}\n  ],`.replace(/"/g, '')).join('\n');
  fs.writeFileSync(FILE, text.replace('CHAPTERS', () => body));
}

// ---------- the report ----------
const SUMMARY = process.env.SUMMARY || os.homedir() + '/tmp/snip/v040c-summary.txt';
const source = (e) => (e.designed ? 'AI' + (e.moved ? ` (ch${e.home + 1})` : '') : e.hand !== undefined ? 'hand' : 'built');
const fmt = (e) => `${String(e.place + 1).padStart(2)} ${source(e).padEnd(9)} score ${String(e.m.score).padStart(4)} hard ${String(e.m.hard).padStart(4)} depth ${e.m.depth} plain ${e.m.plain} want ${target(e.chapter, e.place, e.size).toFixed(2)} off ${e.off === undefined ? '  - ' : String(e.off).padStart(5)} moves ${e.way.length} window ${e.m.room} luck ${e.m.luck} least ${e.m.least} own ${e.m.own}${e.relaxed ? ' RELAXED' + e.relaxed : ''}  ${e.m.kinds}`;
function summary(all) {
  const lines = [], total = { AI: 0, hand: 0, built: 0 };
  all.forEach((ch, c) => {
    lines.push(`chapter ${c + 1}`, '  place source   score want   off  own   vices  moves');
    for (const e of ch) {
      const v = vices(e.m, { chapter: c, place: e.place, intro: !!e.intro, pinned: !!e.pinned, size: e.size });
      lines.push(`  ${String(e.place + 1).padStart(2)}   ${source(e).padEnd(9)} ${String(e.m.score).padStart(4)} ${target(c, e.place, e.size).toFixed(2)} ${e.off === undefined ? '   - ' : String(e.off).padStart(5)} ${String(e.m.own).padStart(4)}  ${v.length ? v.join(',') : '0'}   ${e.m.kinds}${e.intro ? '  (intro)' : e.pinned ? '  (first)' : ''}${e.relaxed ? '  RELAXED' + e.relaxed : ''}`);
    }
    const n = (f) => ch.filter(f).length, ai = n((e) => e.designed), moved = n((e) => e.moved), bad = ch.reduce((a, e) => a + (e.intro ? 0 : vices(e.m, { chapter: c, place: e.place, pinned: !!e.pinned, size: e.size }).length), 0), intros = n((e) => e.intro);
    const maxOff = Math.max(...ch.map((e) => Math.abs(e.off || 0))), own = n((e) => c === 0 || c === SIXTH || (e.m.own !== null && e.m.own >= THRESHOLDS.own));
    const kinds = {}; for (const e of ch) kinds[e.m.kinds] = (kinds[e.m.kinds] || 0) + 1;
    const pairs = ch.filter((e, p) => ch[p + 1] && alike(e, ch[p + 1])).length;
    lines.push(`  total ${ch.length}: AI ${ai} (from a neighbour chapter ${moved}), hand ${n((e) => e.hand !== undefined)}, built ${n((e) => !e.designed && e.hand === undefined)}; vices ${bad} (the ${intros} introductions are free of some)${''}; farthest from the curve ${maxOff}; own>=${THRESHOLDS.own} in ${own}; most of one kinds ${Math.max(...Object.values(kinds))}; pairs of the same trick (a bud by the hedgehog, a slack vine) in a row ${pairs}; relaxed ${n((e) => e.relaxed)}`, '');
    total.AI += ai; total.hand += n((e) => e.hand !== undefined); total.built += n((e) => !e.designed && e.hand === undefined);
  });
  lines.push(`all: AI ${total.AI}, hand ${total.hand}, built ${total.built}`);
  fs.mkdirSync(SUMMARY.replace(/\/[^/]*$/, ''), { recursive: true });
  fs.writeFileSync(SUMMARY, lines.join('\n') + '\n');
  return lines.filter((l) => l.startsWith('  total') || l.startsWith('all:'));
}

// ---------- the command line ----------
// node tools/gen.mjs [chapters] [--batches N] [--count K] [--jobs J] [--select]   (--select: only choose from the pool; --dry: write nothing)
// node tools/gen.mjs --rekey OLD   takes over the numbers measured by the code before, if they are the same
// node tools/gen.mjs --add levels.json CHAPTER   adds the fit levels of a designer's file (the chapter from 1) to designed.json
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--worker') {
  process.on('message', (t) => process.send({ task: t, res: runTask(t), why: WHY }));
} else if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--add') {
  await addDesigned(process.argv[3], Number(process.argv[4]) - 1, Number(process.argv[5]) || 3);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (name, d) => { const i = args.indexOf(name); if (i < 0) return d; const v = Number(args[i + 1]); args.splice(i, 2); return v; };
  const ownBatches = opt('--own', 0), whyC = args.includes('--why') ? (() => { const i = args.indexOf('--why'); const r = [Number(args[i + 1]), Number(args[i + 2]), args[i + 3]]; args.splice(i, args[i + 3] ? 4 : 3); return r; })() : null;
  const oneBatches = opt('--one', 0), batches = opt('--batches', 40), count = opt('--count', 3), jobs = opt('--jobs', 3), easyBatches = opt('--easy', 12), midBatches = opt('--mid', 0);
  if (whyC) {
    // node tools/gen.mjs --why CHAPTER SECONDS [own]: where the candidates of a chapter die, by step
    const [wc, secs, ownSet] = whyC;
    STOP.at = Date.now() + secs * 1000;
    let got = 0;
    for (let b = 900; Date.now() < STOP.at; b++) got += makeBatch(wc - 1, b, 1000, false, false, ownSet === 'own', ownSet === 'one').length;
    const rows = Object.entries(WHY).sort((a, b) => b[1] - a[1]);
    console.log(`chapter ${wc}${ownSet ? ' own set' : ''}: ${got} kept in ${secs} s`);
    for (const [k, v] of rows) console.log(String(v).padStart(8), k);
    process.exit(0);
  }
  if (args.includes('--rekey')) { await rekey(args[args.indexOf('--rekey') + 1], jobs); process.exit(process.exitCode || 0); }
  const selectOnly = args.includes('--select'), dry = args.includes('--dry'), keep = args.includes('--keep');
  const only = args.filter((a) => /^\d+$/.test(a)).map(Number);
  const chapters = only.length ? only.map((n) => n - 1) : CHAPTERS.map((_, c) => c);
  const building = chapters.filter((c) => c !== SIXTH);   // no level is built for the last chapter
  const t0 = Date.now(), log = (x) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${x}`);
  const designed = readDesigned().map((d) => ({ ...d, designed: true, key: keyOf(d), kinds: [startOf(d.level)] }));
  if (!selectOnly) {
    const tasks = [];
    for (const c of building) {
      for (let b = 0; b < batches; b++) tasks.push({ c, batch: b, count });
      if (c >= 1) for (let b = 0; b < ownBatches; b++) tasks.push({ c, batch: b, count, own: true });
    }
    for (const c of building) if (c < MIDS.length) for (let b = 0; b < midBatches; b++) tasks.push({ c, batch: b, count, mid: true });
    if (chapters.includes(0)) for (let b = 0; b < oneBatches; b++) tasks.push({ c: 0, batch: b, count, one: true });
    if (chapters.includes(0)) for (let b = 0; b < easyBatches; b++) tasks.push({ c: 0, batch: b, count, easy: true });
    await runTasks(tasks, jobs, log);
  }
  // the levels built for a chapter that are in the pool
  const built = CHAPTERS.map((_, c) => {
    const out = [], take = (t) => { for (let b = 0; fs.existsSync(file({ c, batch: b, ...t })); b++) out.push(...load({ c, batch: b, ...t })); };
    take({});
    if (c >= 1) take({ own: true });
    if (c < MIDS.length) take({ mid: true });
    if (c === 0) { take({ one: true }); take({ easy: true }); }
    return out.filter((e) => !crowd(e.level).length);
  });
  const need = missing([
    ...CHAPTERS.flatMap((_, c) => handLevels(c).map((e) => ({ ...e, c }))),
    ...designed.flatMap((d) => homesOf(d).map((c) => ({ ...d, c }))),
    ...built.flatMap((list, c) => list.map((e) => ({ ...e, c }))),
  ]);
  if (selectOnly && need.length > SELECT_MOST) {
    log(`${need.length} levels have no numbers in ${numbersOf(HERE)}: --select does not measure more than ${SELECT_MOST}. Take over the numbers of the code before (--rekey OLD) or run without --select`);
    process.exit(1);
  }
  if (need.length) await runTasks(need, jobs, log);
  const own = designed.map((d) => ({ ...d, m: numbers(d, d.c) }));
  const all = [], results = [], taken = new Map();   // designed entry -> the chapter that took it
  const pool = (c) => [...handLevels(c), ...built[c]].map((e) => { const m = numbers(e, c); return { ...e, m, kinds: e.hand !== undefined ? m.kinds : e.kinds }; });
  // a designed level of a neighbour chapter, as it would stand in chapter c (its own thing measured for c)
  const there = (e, c) => ({ ...e, c, moved: true, home: e.c, m: numbers(e, c) });
  for (const e of own) if (crowd(e.level).length) log(`designed level of chapter ${e.c + 1} left out: ${crowd(e.level).join(', ')} (${e.idea})`);
  const homes = CHAPTERS.map((_, c) => own.filter((e) => e.c === c && !crowd(e.level).length));
  HAND.forEach((ch, c) => ch.forEach((level, i) => { if (crowd(level).length) log(`hand-made ${i + 1} of chapter ${c + 1}: ${crowd(level).join(', ')}`); }));
  // what a chapter may not look like: the levels of the chapters set before it, the introductions of all the others
  const lessons = HAND.map((ch) => ch.filter((l, i) => l.hint || i === 0));
  const others = (c) => [...lessons.filter((_, k) => k !== c).flat(), ...results.flatMap((ch, k) => (k === c ? [] : ch.filter(Boolean).map((e) => e.level)))];
  // --keep: the chapters that are not named stay as they are in levels-gen.js, and what they have is taken
  const keptText = keep && only.length ? writtenNow() : new Map();
  for (const c of chapters) keptText.delete(c);
  if (keptText.size) {
    const { GEN } = await import('../public/levels-gen.js'), byLevel = new Map(own.map((e) => [JSON.stringify(e.level), e]));
    for (const c of keptText.keys()) {
      results[c] = GEN[c].map(({ hand, way, ...level }) => (hand !== undefined ? { hand, level: HAND[c][hand] } : { ...byLevel.get(JSON.stringify(level)), level, way }));
      for (const e of results[c]) if (e.designed) taken.set(e.key, c);
    }
  }
  const placeIn = (c, extra) => {
    const entries = [...pool(c), ...homes[c], ...extra];
    const placed = arrange(c, entries, undefined, undefined, { others: others(c) }).map((e) => e && { ...e, chapter: c });
    return placed;
  };
  // first the chapters with their own designed levels; then what is left over of them goes to the neighbours
  const five = CHAPTERS.map((_, k) => k).filter((k) => k !== SIXTH && !keptText.has(k));
  for (const c of five) { results[c] = placeIn(c, []); for (const e of results[c]) if (e && e.designed) taken.set(e.key, c); }
  for (const c of five.slice().sort((a, b) => homes[a].length - homes[b].length)) {
    if (results[c].filter((e) => e && e.designed).length >= CHAPTER - 1 && results[c].every(Boolean)) continue;
    const extra = [c - 1, c + 1].filter((k) => k >= 0 && k < SIXTH).flatMap((k) => homes[k]
      .filter((e) => homesOf(e).includes(c) && (!taken.has(e.key) || taken.get(e.key) === c)).map((e) => there(e, c)))
      .filter((e) => e.home === 0 || (e.m.own !== null && e.m.own >= THRESHOLDS.own));
    // the ones the neighbour does not use itself, and only those
    const free = extra.filter((e) => !taken.has(e.key));
    if (process.env.DEBUG_GEN) log(`chapter ${c + 1}: ${free.length} designed levels of the neighbours offered`);
    const placed = placeIn(c, free);
    results[c] = placed;
    for (const e of placed) if (e && e.designed && e.moved) taken.set(e.key, c);
  }
  // then the last chapter: its own designed levels and what the chapters 3 to 5 did not take
  const placedKeys = new Set(five.flatMap((c) => results[c]).filter((e) => e && e.designed).map((e) => e.key));
  const rest = [...homes[SIXTH], ...LAST_FROM.flatMap((k) => homes[k]).filter((e) => !placedKeys.has(e.key)).map(lastOf)];
  const { placed: lastPlaced, next: longer } = keptText.has(SIXTH) ? { placed: results[SIXTH], next: null } : arrangeLast(rest, others(SIXTH));
  results[SIXTH] = lastPlaced;
  if (process.env.DEBUG_GEN) {
    const usedKeys = new Set(results.flat().filter((e) => e && e.designed).map((e) => e.key));
    for (const e of own.filter((x) => !usedKeys.has(x.key))) console.log(`  unused ch${e.c + 1} score ${e.m.score} depth ${e.m.depth} own ${e.m.own} room ${e.m.room} luck ${e.m.luck} least ${e.m.least} ${[9, 20].map((p) => vices(e.m, { chapter: e.c, place: p }).join(',') || '0').join(' | ')}  ${e.m.kinds}`);
  }
  CHAPTERS.forEach((_, c) => {
    if (only.length && !chapters.includes(c)) return;
    if (c === SIXTH) { sayLast(lastPlaced, longer, rest, log); if (lastPlaced.length) all.push(lastPlaced); return; }
    const placed = results[c], holes = placed.filter((e) => !e).length;
    log(`chapter ${c + 1}: ${pool(c).length + homes[c].length} in the pool, ${holes} places empty`);
    for (const e of placed) if (e) console.log('  ', fmt(e));
    if (holes) process.exitCode = 1;
    for (const l of lack(c, placed, [...pool(c), ...homes[c]])) console.log('  ', l);
    all.push(placed.filter(Boolean));
  });
  for (const l of summary(all)) console.log(l);
  if (!process.exitCode && keptText.size && !dry) write(results, keptText);
  else if (!process.exitCode && all.length >= SIXTH && !only.length && !dry) write(all);
  else log(`nothing is written to public/levels-gen.js: ${dry ? '--dry' : process.exitCode ? 'there are empty places' : 'only a run of all the chapters, or one with --keep, writes it (the levels built and measured stay in the pool)'}`);
  log('done');
}

// what the empty places of a chapter wait for: the depth and the score, and what is wrong with the levels that are there
function lack(c, placed, entries) {
  const lines = [], size = placed.length;
  placed.forEach((there, p) => {
    if (there && !(there.relaxed >= 2)) return;
    const near = entries.filter((e) => e.m && Math.abs(e.m.score - target(c, p, size)) <= TOLERANCE), deepOnes = near.filter((e) => e.m.depth >= needDepth(c, p, size));
    const why = {};
    for (const e of deepOnes) for (const v of vices(e.m, { chapter: c, place: p, size })) why[v] = (why[v] || 0) + 1;
    const fit = deepOnes.filter((e) => !vices(e.m, { chapter: c, place: p, size }).length).length;
    lines.push(`${there ? 'STOPGAP (too alike, or `least`)' : 'EMPTY'} place ${p + 1}${breather(c, p, size) ? ' (breather)' : ''}: depth ${needDepth(c, p, size)} or more, score ${(target(c, p, size) - TOLERANCE).toFixed(2)} to ${(target(c, p, size) + TOLERANCE).toFixed(2)}; at this score ${near.length} levels, deep enough ${deepOnes.length}, without vices ${fit} (taken or too alike); vices: ${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ') || '-'}`);
  });
  return lines;
}

// a designed level of the chapters 3 to 5 as it would stand in the last one: the numbers without a new thing are the same but
// for the ones about it, so it is not measured again
export function lastNumbers(m) { return { ...m, own: null, bypass: null, bypassAll: true, bypassWay: null }; }
function lastOf(e) { return { ...e, c: SIXTH, moved: true, home: e.c, m: lastNumbers(e.m) }; }
// the report of the last chapter: its levels, what the places of a longer one wait for, and why each level left over is not in
function sayLast(placed, longer, rest, log) {
  log(`chapter ${SIXTH + 1}: ${rest.length} designed levels for it (its own and left over by chapters 3 to 5), ${placed.length ? placed.length + ' places filled' : `fewer than ${LAST_LEAST} places can be filled: there is no such chapter`}`);
  for (const e of placed) console.log('  ', fmt(e));
  if (longer) {
    console.log(`   with ${longer.length} places ${longer.filter((e) => !e).length} would be empty:`);
    for (const l of lack(SIXTH, longer, rest)) console.log('    ', l);
  }
  const size = placed.length || LAST_LEAST, used = new Set(placed.map((e) => e.key));
  for (const e of rest.filter((x) => !used.has(x.key))) {
    const at = Array.from({ length: size }, (_, p) => ({ p, off: Math.abs(e.m.score - target(SIXTH, p, size)), v: vices(e.m, { chapter: SIXTH, place: p, size }) }));
    const clean = at.filter((x) => !x.v.length), on = clean.filter((x) => x.off <= TOLERANCE + 1e-9);
    const why = on.length ? `fits places ${on.map((x) => x.p + 1).join(' ')}${placed.length ? ': taken, or too alike there' : ` of ${LAST_LEAST}, but there is no chapter`}` : clean.length ? 'off the curve where it has no vices' : at.reduce((a, b) => (b.v.length < a.v.length ? b : a)).v.join(', ');
    console.log(`   left over ch${(e.home ?? SIXTH) + 1} score ${e.m.score} depth ${e.m.depth}: ${why}  | ${e.m.kinds}`);
  }
}

// ---------- the numbers of the code before ----------
// node tools/gen.mjs --rekey OLD   (OLD: the name of a file of POOL/numbers without .jsonl). Measures REKEY of the levels again
// with the code as it is; takes all the numbers over if every one is the same, none if not.
async function rekey(old, jobs) {
  const from = numbersOf(old);
  if (!old || !fs.existsSync(from)) { console.error(`no ${from}`); process.exitCode = 2; return; }
  const was = readNumbers(from), list = [];
  const where = [...CHAPTERS.flatMap((_, c) => handLevels(c).map((e) => ({ ...e, c }))), ...readDesigned().flatMap((d) => homesOf(d).map((c) => ({ ...d, c })))];
  for (const dir of fs.readdirSync(POOL)) if (/^(ch|own|mid)\d$|^(one|easy)$/.test(dir)) for (const f of fs.readdirSync(`${POOL}/${dir}`)) for (const e of JSON.parse(fs.readFileSync(`${POOL}/${dir}/${f}`, 'utf8'))) where.push({ ...e, c: Number((dir.match(/\d/) || [0])[0]) });
  for (const e of where) if (was.has(keyIn(e, e.c))) list.push(e);
  if (!list.length) { console.error('none of the levels of the pool has numbers there'); process.exitCode = 2; return; }
  const step = Math.max(1, list.length / REKEY), some = Array.from({ length: Math.min(REKEY, list.length) }, (_, i) => list[Math.floor(i * step)]);
  const sorted = (o) => JSON.stringify(Object.entries(JSON.parse(JSON.stringify(o))).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const got = await measureAll(some.map((e) => ({ level: e.level, way: e.way, own: OWNS[e.c] })), { jobs });
  const bad = some.filter((e, i) => sorted(got[i]) !== sorted(was.get(keyIn(e, e.c)))).length;
  if (bad) { console.error(`${bad} of ${some.length} levels measured again have other numbers now: nothing is taken over`); process.exitCode = 1; return; }
  let n = 0;
  for (const e of list) { const k = keyIn(e, e.c); if (!known().has(k)) { keep(e, e.c, was.get(k)); n++; } }
  console.log(`${some.length} levels measured again, the same numbers; ${n} taken over into ${numbersOf(HERE)}`);
}

// ---------- adding the levels of a designer ----------
// the fit ones go to tools/designed.json (the numbers to the pool): one that is there already, one without three stars on its
// way, one with a hint, and one with a vice at every place of the chapter do not
async function addDesigned(from, c, jobs) {
  if (!from || !(c >= 0 && c < CHAPTERS.length)) { console.error('usage: node tools/gen.mjs --add levels.json CHAPTER (1 to 6)'); process.exit(2); }
  const list = readDesigned(), seen = new Set(list.map((d) => JSON.stringify(d.level)));
  const fresh = [], why = [];
  for (const [i, e] of JSON.parse(fs.readFileSync(from, 'utf8')).entries()) {
    let level = { ...e.level }; delete level.hint;
    if (!e.way || !e.way.length) { why.push(`#${i}: no way`); continue; }
    if (misfit(level).length) {
      const moved = nudge(level);
      if (misfit(moved).length) { why.push(`#${i}: ${misfit(level).join(', ')}`); continue; }
      level = moved; console.log(`  #${i}: moved into the field`);
    }
    if (!play(level, e.way).full) { why.push(`#${i}: the way does not bring three stars`); continue; }
    const mw = misway(level, e.way);
    if (mw.length) { why.push(`#${i}: ${mw.join(', ')}`); continue; }
    if (crowd(level).length) { why.push(`#${i}: ${crowd(level).join(', ')}`); continue; }
    const text = JSON.stringify(level);
    if (seen.has(text)) { why.push(`#${i}: already there`); continue; }
    seen.add(text);
    fresh.push({ i, c, idea: e.idea, level, way: e.way });
  }
  for (const d of fresh) d.key = keyOf(d);
  await runTasks(missing(fresh.flatMap((d) => homesOf(d).map((k) => ({ ...d, c: k })))), jobs, (x) => console.log(x));
  let added = 0;
  for (const d of fresh) {
    // fit: free of vices at some place of the chapter; else the vices of the place where they are the fewest
    const m = numbers(d, c), at = Array.from({ length: CHAPTER }, (_, p) => vices(m, { chapter: c, place: p }));
    const free = at.flatMap((v, p) => (v.length ? [] : [p])), least = at.reduce((a, b) => (b.length < a.length ? b : a));
    const says = `depth ${m.depth}${m.deepest > m.depth ? '+' : ''}, score ${m.score}, plain ${m.plain}, bypass ${m.bypassAll ? m.bypass : '?'}`;
    if (!free.length) { why.push(`#${d.i}: ${least.join(',')} (${says})`); continue; }
    const on = free.filter((p) => Math.abs(m.score - target(c, p)) <= TOLERANCE);
    console.log(`  #${d.i}: ${says}; ${on.length ? 'fits places ' + on.map((p) => p + 1).join(' ') : 'no vices, but off the curve at every place it may take'}`);
    // not Latin: written by kinds, the original is shown to be translated
    let idea = String(d.idea || '').replace(/\s+/g, ' ').trim();
    if (!idea || /[^\x20-\x7e]/.test(idea)) { const was = idea; idea = `${m.kinds.replaceAll(' ', ', ')} (${startOf(d.level)} start)`; console.log(`  #${d.i}: idea to translate by hand: ${was}`); }
    list.push({ c, idea, level: d.level, way: d.way });
    added++;
  }
  if (added) writeDesigned(list);
  console.log(`added ${added} of ${fresh.length + why.filter((w) => /already|no way|three stars/.test(w)).length} to chapter ${c + 1}; designed.json has ${list.length}`);
  for (const w of why) console.log('  not added', w);
}
