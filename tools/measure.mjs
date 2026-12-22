#!/usr/bin/env node
// Measures how a level goes for a person, on model players, instead of counting moves (`hard` in tools/gen.mjs).
//
//   node tools/measure.mjs                 every level, as a table
//   node tools/measure.mjs 46 47           only these (numbers from 1)
//   node tools/measure.mjs --json out.json an array of objects (number, chapter, hand-made or built, the numbers)
//   JOBS=3 node tools/measure.mjs          processes (worker threads), 3 by default; the numbers do not depend on it
//   node tools/measure.mjs --write         every level, the numbers and the order into test/measures.json (the tests read it)
//
// Everything runs on fixed seeds (taken from the level itself), so the same level gives the same numbers.
// The players:
// - a random tapper (CLICKS games): the first move 0.3–1 s after the start, then pauses with a mean of 0.8 s (not
//   under 0.15), every move chosen at random among those possible now. `luck` is the share of wins, `luckFull` of
//   wins with all stars; `lazy` tells whether cutting every vine at once wins (`lazyFull`: with all stars);
// - a learner (PLAYERS of them): keeps a plan [seconds, move], at first an empty one. Before a try it thinks of
//   VARIANTS changes of the plan (a move shifted with the moves after it, replaced, added, dropped), imagines each
//   with every move 0.125 s (sigma) off, plays the best one for real with a finger 0.05 s (sigma) off, and keeps
//   it if it is not worse than the plan was. `tries`, `triesFull`: tries up to the first win (at most TRIES) and up
//   to all stars (at most TRIES_FULL), the median and the 80th percentile — a player who got there never counts as
//   the limit + 1, `never` / `neverFull` is their share; `minutes`: how long a learner spends on average (the
//   length of the tries plus a second to start over), `minutesFull` up to all stars;
// - what a player has to think of: `moves`, the median number of moves in the learners' wins once the moves that
//   changed nothing are dropped (as in solve.mjs, but by the win); `least`, the fewest moves (pruned) that at least
//   a tenth of the learners win with or with fewer; `own`, the share of those wins in which the chapter's new
//   thing worked (puff, bounce, burrow, flip; none in the garden);
// - the accuracy needed: `aim` / `aimWin`, the share of replays of the level's way that get all stars / the win
//   when every move is 0.1 s (sigma) off and the moves after it come late with it; `room`, `narrowest` of solve.mjs;
// - boredom: `time` of the way in seconds, `wait` its longest stretch with no move and no event;
// - `kinds`: the moves and events of the way in order (without stars);
// - how deep the level is (tools/depth.mjs, only when asked for with `deep`; the table and the file have it): `depth`, the
//   fewest moves of a win with room for a hand (0.2 s a move), found by going through the game; `deepest` is the most it can
//   be (the moves of the way a win needs): more than `depth` when the search came to its limit first, and `depth` is then
//   only the least it can be; `bypass`: the moves of a win with room without the chapter's new thing (as many as BYPASS
//   are looked for), 0: there is none, null: the garden, or the search came to its limit (`bypassAll` is false then);
//   `bypassWay`: that win; `plain`, `plainFull`: the shares of wins and of wins with all stars of a player who touches
//   every thing once at most, and when the apple is at the right place for it;
// - `score` (scoreOf; with `deep` only): how hard the level is for a person, what the order of the levels goes by: `hard`, how
//   little the plain player wins, and the moves past the first, together.
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { Game, act, movesOf, normalize, DT } from '../public/core.js';
import { narrowest } from './solve.mjs';
import { search, steady, plain } from './depth.mjs';

export const CLICKS = 300, PLAYERS = 40, VARIANTS = 12, AIMS = 200;
export const BYPASS = 4;    // moves of a win without the chapter's new thing that are looked for
export const TRIES = 25, TRIES_FULL = 40;
const LIMIT = 14;        // seconds a game may take (as in solve.mjs)
const TAIL = 6;          // seconds a plan is waited out after its last move (a way is never longer than 5 s after its last move)
const CLICK_TAIL = 6;    // the same for a tapper with nothing left to tap
const THINK = 0.125, FINGER = 0.05, AIM = 0.1;   // sigmas of the time errors, seconds
const OWN = { puff: 'puff', bounce: 'bounce', burrow: 'burrow', flip: 'flip' };
const KINDS = new Set(['cut', 'puff', 'pop', 'flip', 'grab', 'bubble', 'bounce', 'burrow']);

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
export function hash(level) {
  let h = 2166136261;
  const s = JSON.stringify(level);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const seeded = (base, ...k) => rng((base ^ Math.imul(k.reduce((a, b) => Math.imul(a, 31) + b + 1, 7), 0x9e3779b1)) >>> 0);

// A copy of a game with everything in it (the level itself is shared).
function copy(v, key) {
  if (key === 'level' || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => copy(x));
  if (ArrayBuffer.isView(v)) return v.slice();
  const c = Object.create(Object.getPrototypeOf(v));
  for (const k of Object.keys(v)) c[k] = copy(v[k], k);
  return c;
}
// One step of a game, noting how near the apple came to the stars not yet picked up and to the hedgehog.
function advance(g, st) {
  g.step();
  const a = g.apple, goal = g.level.goal;
  for (let k = 0; k < g.stars.length; k++) {
    if (g.stars[k].got) continue;
    const d = (a.x - g.stars[k].x) ** 2 + (a.y - g.stars[k].y) ** 2;
    if (d < st.near[k]) st.near[k] = d;
  }
  const d = (a.x - goal.x) ** 2 + (a.y - goal.y) ** 2;
  if (d < st.goal) st.goal = d;
}
// Before its first move every play of a level is the same, so the games are started from the saved ones: a level's
// context keeps the game as it is every CHECK steps while nothing is done.
const CHECK = 6;
export function context(level) {
  const g = new Game(level, { visual: false });
  return { level, g, st: { near: g.stars.map(() => Infinity), goal: Infinity }, saved: [{ t: 0, g: copy(g), st: { near: g.stars.map(() => Infinity), goal: Infinity } }] };
}
function start(ctx, first) {
  let last = ctx.saved[ctx.saved.length - 1];
  while (last.t + CHECK * DT <= first - 1e-9 && !ctx.g.over && last.t < LIMIT) {
    for (let i = 0; i < CHECK; i++) advance(ctx.g, ctx.st);
    last = { t: ctx.g.t, g: copy(ctx.g), st: { near: [...ctx.st.near], goal: ctx.st.goal } };
    ctx.saved.push(last);
  }
  let k = ctx.saved.length - 1;
  while (k > 0 && ctx.saved[k].t > first - 1e-9) k--;
  const c = ctx.saved[k];
  return { g: copy(c.g), st: { near: [...c.st.near], goal: c.st.goal } };
}

// Plays a script [[t, move]] (sorted); the same value as `play` in solve.mjs: 1000 for the hedgehog, 100 a star, minus
// how far the apple stayed from what it missed, minus one for a move. Stops when the game is over, or TAIL seconds
// after the last move, and keeps the game for its events.
export function run(ctx, script) {
  const { g, st } = start(ctx, script.length ? script[0][0] : 0), stars = g.stars;
  let i = 0;
  const end = Math.min(LIMIT, (script.length ? script[script.length - 1][0] : 0) + TAIL);
  while (!g.over && g.t < end) {
    while (i < script.length && script[i][0] <= g.t + 1e-9) act(g, script[i++][1]);
    advance(g, st);
  }
  const won = g.state === 'won';
  let miss = won ? 0 : Math.sqrt(st.goal);
  for (let k = 0; k < stars.length; k++) if (!stars[k].got) miss += Math.sqrt(st.near[k]);
  return { g, won, full: won && g.got === stars.length, value: (won ? 1000 : 0) + g.got * 100 - miss * 10 - script.length, miss, time: g.t, stars: g.got };
}
const tidy = (s) => s.map(([t, m]) => [t, m]).sort((a, b) => a[0] - b[0]);

// what can be tried: the same as in solve.mjs (a vine of a bud can be cut too, a blower or the weathercock again)
export function universe(level) {
  const L = normalize(level), u = [];
  L.ropes.forEach((_, i) => u.push('r' + i));
  L.buds.forEach((_, i) => u.push('b' + i));
  if (L.bubbles.length) u.push('pop');
  L.blowers.forEach((_, i) => u.push('puff' + i, 'puff' + i, 'puff' + i));
  if (L.flip) u.push('flip', 'flip');
  return u;
}

// ---------- the random tapper ----------
function tap(level, r) {
  const g = new Game(level, { visual: false });
  let at = 0.3 + r() * 0.7, last = 0;
  while (!g.over && g.t < LIMIT) {
    if (g.t >= at) {
      const m = movesOf(g);
      if (m.length) { act(g, m[Math.floor(r() * m.length)]); last = g.t; }
      at = g.t + Math.max(0.15, -0.8 * Math.log(1 - r()));
    } else if (g.t > last + CLICK_TAIL && !movesOf(g).length) break;
    g.step();
  }
  return { won: g.state === 'won', full: g.state === 'won' && g.got === g.stars.length };
}

// ---------- the learner ----------
// A change of the plan; `end` is how long the last try went (a move is put where something was going on). `fresh`:
// the place in the plan of a move that was added or replaced, or null.
function variant(plan, uni, end, r) {
  const q = plan.map((x) => [...x]), k = Math.floor(r() * q.length), what = q.length ? r() : 0.8;
  const at = () => 0.1 + r() * (end - 0.1), pick = () => uni[Math.floor(r() * uni.length)];
  let fresh = null;
  if (what < 0.55) {
    const d = (r() * 2 - 1) * (r() < 0.75 ? 0.15 : 1), least = (k ? q[k - 1][0] + 0.05 : 0) - q[k][0];
    for (let i = k; i < q.length; i++) q[i][0] += Math.max(d, least);
  } else if (what < 0.7) { fresh = q[k] = [at(), pick()]; }
  else if (what < 0.87 && q.length < 9) { fresh = [at(), pick()]; q.push(fresh); }
  else if (q.length > 1 || what >= 0.87) q.splice(k, 1);
  const plan2 = tidy(q);
  return { plan: plan2, fresh: fresh && plan2.findIndex((x) => x[0] === fresh[0] && x[1] === fresh[1]) };
}
const off = (plan, sigma, r) => tidy(plan.map(([t, m]) => [Math.max(0, t + sigma * normal(r)), m]));
// Whether move k of a plan does something when the plan is played exactly: a vine already cut, a pop without a bubble, a
// puff or a turn too soon after the last one, a move after the end of the game do nothing.
function works(ctx, plan, k) {
  const { g, st } = start(ctx, plan[0][0]);
  let i = 0;
  while (!g.over && i <= k) {
    while (i <= k && plan[i][0] <= g.t + 1e-9) { const did = act(g, plan[i][1]); if (i++ === k) return did; }
    if (i <= k) advance(g, st);
  }
  return false;
}

// the moves of a script that were not needed for the win are dropped
function prune(ctx, script) {
  let s = script;
  for (let i = s.length - 1; i >= 0; i--) {
    const cut = s.filter((_, k) => k !== i);
    if (run(ctx, cut).won) s = cut;
  }
  return s;
}

function learn(ctx, uni, seed, own, ways) {
  const r = seeded(seed, 2);
  let plan = [], first = run(ctx, []), cur = first.value, end = Math.min(8, Math.max(0.2, first.time));
  const out = { win: 0, full: 0, secs: 0, secsTries: 0, secsWin: 0, secsFull: 0, moves: null, own: null, shorts: new Set() }, pruned = new Map();
  for (let n = 1; n <= TRIES_FULL; n++) {
    let best = null;
    for (let v = 0; v < VARIANTS; v++) {
      let cand;
      // a new move that does nothing is no variant: another one is thought of (three times at most)
      for (let again = 0; again < 4; again++) {
        const c = variant(plan, uni, end, r);
        cand = c.plan;
        if (c.fresh === null || works(ctx, cand, c.fresh)) break;
      }
      const value = run(ctx, off(cand, THINK, r)).value;
      if (!best || value > best.value) best = { cand, value };
    }
    const played = off(best.cand, FINGER, r), res = run(ctx, played);
    out.secs += res.time + 1;
    end = Math.min(8, Math.max(0.2, res.time));
    if (n === TRIES) out.secsTries = out.secs;
    if (res.value >= cur) { plan = best.cand; cur = res.value; }
    if (res.won) {
      const ids = played.map((x) => x[1]).join(' ');
      let s = pruned.get(ids);
      if (!s) pruned.set(ids, (s = prune(ctx, played)));
      if (!out.win) {
        out.win = n; out.secsWin = out.secs;
        out.moves = s.length;
        if (own) out.own = run(ctx, s).g.events.some((e) => e.type === own);
      }
      if (s.length < ways) out.shorts.add(s.map((x) => x[1]).join(' '));
    }
    if (res.full) { out.full = n; out.secsFull = out.secs; break; }
  }
  return out;
}

// median and 80th percentile (nearest rank) of a list
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.max(0, Math.ceil(p * s.length) - 1)] : null; };
const geo = (a) => Math.exp(a.reduce((p, x) => p + Math.log(x), 0) / a.length);
const round = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? x : Math.round(x * 10 ** d) / 10 ** d);

// ---------- the way ----------
// how the way goes: its moves and events in order, the time, the longest stretch with nothing happening
function trace(level, way) {
  const g = new Game(level, { visual: false }), kinds = [], marks = [0];
  let i = 0, seen = 0;
  while (!g.over && g.t < LIMIT) {
    while (i < way.length && way[i][0] <= g.t + 1e-9) act(g, way[i++][1]);
    g.step();
    for (; seen < g.events.length; seen++) {
      const e = g.events[seen];
      marks.push(g.t);
      if (KINDS.has(e.type)) kinds.push(e.type);
    }
  }
  marks.push(g.t);
  let wait = 0;
  for (let k = 1; k < marks.length; k++) wait = Math.max(wait, marks[k] - marks[k - 1]);
  return { won: g.state === 'won', time: g.t, wait, kinds: kinds.join(' ') };
}
// the way played by a hand that is off at every move, the moves after it late with it
function aim(ctx, way, r) {
  let win = 0, full = 0;
  for (let n = 0; n < AIMS; n++) {
    let d = 0, prev = 0;
    const s = way.map(([t, m], k) => {
      d += AIM * normal(r);
      const at = Math.max(k ? prev + 0.05 : 0, t + d);
      d = at - t; prev = at;
      return [at, m];
    });
    const v = run(ctx, s);
    if (v.won) win++;
    if (v.full) full++;
  }
  return [full / AIMS, win / AIMS];
}

// How many moves of the way a win cannot do without.
function must(ctx, way) {
  let n = 0;
  for (let k = 0; k < way.length; k++) if (!run(ctx, way.filter((_, i) => i !== k)).won) n++;
  return n;
}

// giveUp: a function of the cheap numbers (luck, luckFull, lazy, lazyFull, aim, aimWin, time, wait, kinds, must), or,
// where a function cannot be passed (measureAll in processes), an object of limits: luckMax, luckFullMax, lazy (true:
// give up when cutting everything wins), aimMin, aimWinMin, timeMax, waitMax, mustMin.
function gaveUp(giveUp, c) {
  if (!giveUp) return false;
  if (typeof giveUp === 'function') return !!giveUp(c);
  const g = giveUp, has = (v) => v !== undefined && v !== null;
  return (has(g.luckMax) && c.luck > g.luckMax) || (has(g.luckFullMax) && c.luckFull > g.luckFullMax) || (g.lazy === true && c.lazy)
    || (has(g.aimMin) && has(c.aim) && c.aim < g.aimMin) || (has(g.aimWinMin) && has(c.aimWin) && c.aimWin < g.aimWinMin)
    || (has(g.timeMax) && has(c.time) && c.time > g.timeMax) || (has(g.waitMax) && has(c.wait) && c.wait > g.waitMax)
    || (has(g.mustMin) && has(c.must) && c.must < g.mustMin);
}

// The cheap numbers of one level (no learners): lazy, lazyFull, aim, aimWin, must, time, wait, kinds, way. The tests
// measure these again for every level.
export function cheap(level, way, ctx = context(level), seed = hash(level)) {
  const lazy = run(ctx, normalize(level).ropes.map((_, i) => [0.3, 'r' + i])), res = { lazy: lazy.won, lazyFull: lazy.full };
  if (way && way.length) {
    const t = trace(level, way);
    [res.aim, res.aimWin] = aim(ctx, way, seeded(seed, 3)).map((x) => round(x));
    res.must = t.won ? must(ctx, way) : null;
    res.time = round(t.time, 1); res.wait = round(t.wait, 2); res.kinds = t.kinds; res.way = t.won;
  } else Object.assign(res, { aim: null, aimWin: null, must: null, time: null, wait: null, kinds: '', way: false });
  return res;
}

// How hard a level is for a person, out of its numbers: the learners' `hard`, how far the plan is from plain sight (0 when the
// plain player always wins, 5.6 at most: under 2% it no longer tells levels apart) and every move past the first.
export const SCORE = { hard: 0.5, plain: 0.25, move: 0.5, least: 0.02, win: 0.6, full: 0.4 };
export const scoreOf = (m) => round(SCORE.hard * m.hard - SCORE.plain * Math.log2(Math.max(SCORE.least, SCORE.win * m.plain + SCORE.full * m.plainFull)) + SCORE.move * (m.depth - 1));

// The numbers of how deep a level is.
export function deep(level, way, { own = null, seed = hash(level), ctx = context(level) } = {}) {
  const one = own ? OWN[own] : null, res = {};
  let most = BYPASS + 1;
  if (way && way.length && run(ctx, way).won) {
    const short = prune(ctx, way);
    most = steady(level, short) ? short.length : way.length;
  }
  const d = search(level, most);
  res.depth = d.moves ?? Math.min(most, d.done + 1); res.deepest = d.moves ?? most;
  const b = one ? search(level, BYPASS, { own: one }) : null;
  res.bypassAll = !b || b.moves !== null || b.done === BYPASS;
  res.bypass = b && res.bypassAll ? b.moves ?? 0 : null;
  res.bypassWay = b ? b.way : null;
  const p = plain(level, seeded(seed, 4));
  res.plain = round(p.win, 3); res.plainFull = round(p.full, 3);
  return res;
}

// The numbers of one level; null if `giveUp` said so after the cheap ones (the learners are not counted then).
export function measure(level, way, { own = null, clicks = CLICKS, players = PLAYERS, giveUp = null, deep: far = false } = {}) {
  const seed = hash(level), uni = universe(level), ctx = context(level), res = {};
  const one = own ? OWN[own] : null, has = !!(way && way.length);

  const rt = seeded(seed, 1);
  let luck = 0, luckFull = 0;
  for (let n = 0; n < clicks; n++) { const v = tap(level, rt); if (v.won) luck++; if (v.full) luckFull++; }
  res.luck = round(luck / clicks); res.luckFull = round(luckFull / clicks);
  Object.assign(res, cheap(level, way, ctx, seed));
  if (gaveUp(giveUp, res)) return null;

  const ls = [];
  for (let p = 0; p < players; p++) ls.push(learn(ctx, uni, seed + p * 7919, one, has ? way.length : 0));
  const tries = ls.map((l) => (l.win || TRIES + 1) > TRIES ? TRIES + 1 : l.win);
  const triesFull = ls.map((l) => l.full || TRIES_FULL + 1);
  res.tries = { med: median(tries), p80: pct(tries, 0.8) };
  res.triesFull = { med: median(triesFull), p80: pct(triesFull, 0.8) };
  res.triesG = round(geo(tries)); res.triesFullG = round(geo(triesFull));
  res.hard = round(0.6 * Math.log2(geo(tries)) + 0.4 * Math.log2(geo(triesFull)));
  res.never = round(tries.filter((t) => t > TRIES).length / players);
  res.neverFull = round(triesFull.filter((t) => t > TRIES_FULL).length / players);
  const mv = ls.filter((l) => l.moves !== null).map((l) => l.moves).sort((a, b) => a - b);
  res.moves = median(mv);
  res.least = null;
  for (const m of [...new Set(mv)]) if (mv.filter((x) => x <= m).length >= 0.1 * players) { res.least = m; break; }
  const wins = ls.filter((l) => l.own !== null);
  res.own = one && wins.length ? round(wins.filter((l) => l.own).length / wins.length) : null;
  res.minutes = round(ls.reduce((a, l) => a + (l.win && l.win <= TRIES ? l.secsWin : l.secsTries || l.secs), 0) / players / 60, 3);
  res.minutesFull = round(ls.reduce((a, l) => a + (l.full ? l.secsFull : l.secs), 0) / players / 60, 3);
  // the plan shorter than the way that most of the learners won with (the moves in order, how many of them)
  const count = new Map();
  for (const l of ls) for (const k of l.shorts) count.set(k, (count.get(k) || 0) + 1);
  const top = [...count].sort((a, b) => b[1] - a[1] || a[0].split(' ').length - b[0].split(' ').length || (a[0] < b[0] ? -1 : 1))[0];
  res.short = top ? [top[0] ? top[0].split(' ') : [], round(top[1] / players)] : null;

  res.room = has ? narrowest(level, way) : null;
  if (far) { Object.assign(res, deep(level, way, { own, seed, ctx })); res.score = scoreOf(res); }
  return res;
}

// Many levels in processes: list is [{ level, way, own }]; the answers come in the order of the list (null: given up),
// whatever the number of processes. giveUp has to be an object of limits (see gaveUp) unless jobs is 1.
// each(i, answer) is called as they come, in the order of the list.
export async function measureAll(list, { jobs = 3, giveUp = null, each = null, cheapOnly = false, deep = true } = {}) {
  jobs = Math.max(1, Math.min(list.length, jobs, os.cpus().length));
  const results = new Array(list.length);
  let shown = 0;
  const show = () => { while (shown < list.length && shown in results) { if (each) each(shown, results[shown]); shown++; } };
  if (typeof giveUp === 'function' && jobs > 1) throw new TypeError('measureAll: a function cannot go to another process; pass an object of limits or jobs: 1');
  if (jobs === 1) {
    list.forEach((item, i) => { results[i] = cheapOnly ? cheap(item.level, item.way) : measure(item.level, item.way, { own: item.own, giveUp, deep }); show(); });
    return results;
  }
  let next = 0, done = 0;
  const workers = [];
  await new Promise((resolve, reject) => {
    for (let w = 0; w < jobs; w++) {
      const worker = new Worker(fileURLToPath(import.meta.url));
      workers.push(worker);
      const give = () => { if (next < list.length) worker.postMessage({ i: next, item: list[next++], giveUp, cheapOnly, deep }); else worker.terminate(); };
      worker.on('message', ({ i, res }) => { results[i] = res; show(); if (++done === list.length) resolve(); else give(); });
      worker.on('error', reject);
      give();
    }
  });
  for (const w of workers) w.terminate();
  return results;
}

// ---------- the command line ----------
const cell = (v, w) => String(v === null || v === undefined ? '-' : v === Infinity ? 'any' : v).padStart(w);
const pc = (v) => (v === null ? '-' : Math.round(v * 100) + '%');
function line(r) {
  const t = (x) => (x ? `${x.med}/${x.p80}` : '-');
  return [cell(r.n, 3), cell(r.chapter, 2), r.source === 'hand' ? 'h' : 'b', cell(pc(r.luck), 5), cell(pc(r.luckFull), 5), r.lazy ? (r.lazyFull ? ' F' : ' w') : ' -',
    cell(t(r.tries), 7), cell(r.triesG, 5), cell(pc(r.never), 5), cell(t(r.triesFull), 7), cell(r.triesFullG, 5), cell(pc(r.neverFull), 5), cell(r.hard, 5), cell(r.score, 5),
    cell(r.depth === r.deepest ? r.depth : r.depth + '+', 5), cell(r.bypassAll ? r.bypass : '?', 4), cell(pc(r.plain), 5), cell(pc(r.plainFull), 5),
    cell(r.moves, 5), cell(r.least, 5), cell(r.must, 4), cell(r.own === null ? null : pc(r.own), 5),
    cell(pc(r.aim), 5), cell(pc(r.aimWin), 5), cell(r.room, 5), cell(r.time, 5), cell(r.wait, 5), cell(r.minutes, 6), cell(r.minutesFull, 6),
    '  ' + r.kinds + (r.short ? `  | ${r.short[0].join(' ')} ${pc(r.short[1])}` : '')].join(' ');
}
const HEAD = '  # ch s  luck  lkFul lz   tries trG  never  trFull trFG nevFu  hard score depth  byp plain plnFl moves least must   own   aim aimWn  room  time  wait  min  minFl  kinds | shorter plan';

// the chapter's own thing, by the chapter's number
const OWNS = [null, 'puff', 'bounce', 'burrow', 'flip'];

// Every level of the game as it is now: the order is the one of public/levels.js, a hand-made level is found by
// being the very object of HAND (`hand`: its number in the chapter, null for a built one).
export async function levels(dir) {
  const { LEVELS, WAYS, HAND, CHAPTER } = await import(pathToFileURL(dir + '/public/levels.js'));
  return LEVELS.map((level, i) => {
    const chapter = Math.floor(i / CHAPTER), k = HAND[chapter].indexOf(level);
    return { level, way: WAYS[i], n: i + 1, chapter: chapter + 1, place: i % CHAPTER, source: k >= 0 ? 'hand' : 'built', hand: k >= 0 ? k : null, own: OWNS[chapter] };
  });
}

// What the numbers come out of: the physics and the measuring itself. Numbers kept anywhere are kept under this.
export const CODE = ['public/core.js', 'tools/solve.mjs', 'tools/depth.mjs', 'tools/measure.mjs'];
export function codeHash(dir) {
  const h = createHash('sha256');
  for (const f of CODE) h.update(f).update(fs.readFileSync(dir + '/' + f));
  return h.digest('hex').slice(0, 12);
}
// What the numbers in test/measures.json were measured on: that code, every level and its way, in order.
export function fingerprint(dir, list) {
  const h = createHash('sha256').update(codeHash(dir));
  h.update(JSON.stringify(list.map((l) => l.level))).update(JSON.stringify(list.map((l) => l.way)));
  return h.digest('hex').slice(0, 16);
}
export const MEASURES = 'test/measures.json';
export const REMEASURE = 'node tools/measure.mjs --write';

if (isMainThread) {
  if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2), at = args.indexOf('--json'), json = at >= 0 ? args[at + 1] : null;
    if (at >= 0) args.splice(at, 2);
    const write = args.includes('--write');
    const only = args.map(Number).filter((n) => n > 0);
    if (write && only.length) throw new Error('--write measures every level, not some');
    const dir = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
    const everything = await levels(dir);
    const all = everything.filter((l) => !only.length || only.includes(l.n));
    const jobs = Number(process.env.JOBS) || 3;
    const t0 = Date.now();
    console.log(HEAD);
    const results = [];
    await measureAll(all, { jobs, each: (i, res) => { results[i] = { n: all[i].n, chapter: all[i].chapter, source: all[i].source, ...res }; console.log(line(results[i])); } });
    console.log(`${all.length} levels, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${Math.min(all.length, jobs)} processes`);
    if (json) fs.writeFileSync(json, JSON.stringify(results, null, 1) + '\n');
    if (write) {
      const rows = results.map((r, i) => ({ ...r, id: hash(all[i].level), place: all[i].place, hand: all[i].hand }));
      const text = `{\n "about": "Written by ${REMEASURE}: the numbers of tools/measure.mjs for every level in the order of public/levels.js. The tests read it and measure the cheap ones again.",\n "fingerprint": "${fingerprint(dir, all)}",\n "levels": [\n${rows.map((r) => '  ' + JSON.stringify(r)).join(',\n')}\n ]\n}\n`;
      fs.writeFileSync(dir + '/' + MEASURES, text);
      console.log(`written ${MEASURES}`);
    }
  }
} else {
  parentPort.on('message', ({ i, item, giveUp, cheapOnly, deep: far }) => parentPort.postMessage({ i, res: cheapOnly ? cheap(item.level, item.way) : measure(item.level, item.way, { own: item.own, giveUp, deep: far }) }));
}
