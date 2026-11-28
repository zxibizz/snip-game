#!/usr/bin/env node
// Finds, for every hand-made level (HAND in levels.js, numbered through the chapters), a way to bring the apple to the hedgehog with all three stars, and writes the ways to
// public/solutions.js (the tests replay them; `?bot` in the browser plays them).
//
//   node tools/solve.mjs            every hand-made level
//   node tools/solve.mjs 3 7        only these (numbers from 1); the others keep their solutions
//   node tools/solve.mjs --path 3   the apple's way in level 3 under its solution, a point every 0.1 s
//
// A solution is a list of [seconds from the start, move]; a move is a vine's id ('r0', 'b1'), 'pop' or 'puff0'.
// The search is random tries improved by small changes, from a fixed seed. Among the ways found it keeps the one
// that forgives the most: `slack` is the share of replays that still get everything when every move is up to
// JITTER seconds early or late — a level whose only way needs a perfect moment is no fun on a phone.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Game, act, normalize, DT } from '../public/core.js';
import { HAND } from '../public/hand.js';

const LEVELS = HAND.flat();   // the hand-made levels: the built ones carry their way (tools/gen.mjs)

export const JITTER = 0.1;
const LIMIT = 14;          // seconds a try may take
const FILE = fileURLToPath(new URL('../public/solutions.js', import.meta.url));

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// plays a script; value: 1000 for the hedgehog, 100 a star, minus how far the apple stayed from what it missed
export function play(level, script, path = null) {
  const g = new Game(level, { visual: false });
  const want = [...g.stars, g.level.goal], near = want.map(() => Infinity);
  let i = 0, last = 0;
  while (!g.over && g.t < LIMIT) {
    while (i < script.length && script[i][0] <= g.t + 1e-9) { if (act(g, script[i][1])) last = g.t; i++; }
    g.step();
    for (let k = 0; k < want.length; k++) { const d = Math.hypot(g.apple.x - want[k].x, g.apple.y - want[k].y); if (d < near[k]) near[k] = d; }
    if (path && Math.round(g.t / DT) % 12 === 0) path.push([g.apple.x, g.apple.y]);
  }
  const won = g.state === 'won';
  let miss = 0;
  for (let k = 0; k < want.length; k++) if (k === want.length - 1 ? !won : !g.stars[k].got) miss += near[k];
  return { won, stars: g.got, full: won && g.got === g.stars.length, value: (won ? 1000 : 0) + g.got * 100 - miss * 10 - script.length, time: g.t, last, moves: g.moves };
}

export function slack(level, script, jitter = JITTER, tries = 40, seed = 7) {
  const r = rng(seed);
  let ok = 0;
  for (let n = 0; n < tries; n++) {
    const s = script.map(([t, m]) => [Math.max(0, t + (r() * 2 - 1) * jitter), m]).sort((a, b) => a[0] - b[0]);
    if (play(level, s).full) ok++;
  }
  return ok / tries;
}

function universe(level) {
  const L = normalize(level), u = [];
  L.ropes.forEach((_, i) => u.push('r' + i));
  L.buds.forEach((_, i) => u.push('b' + i));
  if (L.bubbles.length) u.push('pop');
  L.blowers.forEach((_, i) => u.push('puff' + i, 'puff' + i, 'puff' + i));
  if (L.flip) u.push('flip', 'flip');
  return u;
}
const tidy = (s) => s.map(([t, m]) => [Math.round(t * 100) / 100, m]).sort((a, b) => a[0] - b[0]);
// the moves of a script that did nothing are dropped
function prune(level, script) {
  let s = script, v = play(level, s);
  for (let i = s.length - 1; i >= 0; i--) {
    const cut = s.filter((_, k) => k !== i), w = play(level, cut);
    if (w.full && v.full || w.value >= v.value) { s = cut; v = w; }
  }
  return s;
}

export function solve(level, { seed = 1, restarts = Number(process.env.RESTARTS) || 400, climbs = 250 } = {}) {
  const r = rng(seed), u = universe(level), found = [];
  if (!u.length) return null;
  const pick = () => u[Math.floor(r() * u.length)];
  let best = null;
  for (let n = 0; n < restarts && found.length < 12; n++) {
    let s = tidy(Array.from({ length: 1 + Math.floor(r() * Math.min(7, u.length + 2)) }, () => [r() * 8, pick()]));
    let v = play(level, s);
    for (let c = 0; c < climbs && !v.full; c++) {
      const q = s.map((x) => [...x]), k = Math.floor(r() * q.length), what = r();
      if (what < 0.55 && q.length) q[k][0] = Math.max(0, q[k][0] + (r() * 2 - 1) * (r() < 0.5 ? 0.15 : 1));
      else if (what < 0.7 && q.length) q[k][1] = pick();
      else if (what < 0.87 && q.length < 9) q.push([r() * 8, pick()]);
      else if (q.length > 1) q.splice(k, 1);
      const t = tidy(q), w = play(level, t);
      if (w.value >= v.value) { s = t; v = w; }
    }
    if (!best || v.value > best.v.value) best = { s, v };
    if (v.full) found.push(prune(level, s));
  }
  if (!found.length) return { script: best.s, ...best.v, slack: 0 };
  // the most forgiving of the ways found, then its moments moved to the middle of their windows
  let top = null;
  const rate = (s, k) => k - play(level, s).time * 0.02 - s.length * 0.01;   // forgiving first, then quick and short
  for (const s of found) { const k = slack(level, s); if (!top || rate(s, k) > rate(top.s, top.k)) top = { s, k }; }
  for (let c = 0; c < 120 && top.k < 1; c++) {
    const q = top.s.map((x) => [...x]), k = Math.floor(r() * q.length);
    q[k][0] = Math.max(0, q[k][0] + (r() * 2 - 1) * 0.12);
    const t = tidy(q);
    if (!play(level, t).full) continue;
    const kk = slack(level, t);
    if (kk > top.k) top = { s: t, k: kk };
  }
  // no waiting before the first move when nothing moves until then
  const wait = top.s[0][0] - 0.3;
  if (wait > 0) {
    const t = tidy(top.s.map(([at, m]) => [at - wait, m]));
    if (play(level, t).full) { const k = slack(level, t); if (k >= top.k - 0.05) top = { s: t, k }; }
  }
  return { script: top.s, ...play(level, top.s), slack: top.k };
}

function write(all) {
  const lines = all.map((s) => '  ' + JSON.stringify(s).replaceAll('"', "'") + ',');
  fs.writeFileSync(FILE, `// Written by tools/solve.mjs: for each level of levels.js, a way to get all three stars — [seconds, move] from the\n// level's start. The tests replay them; ?bot plays them.\nexport const SOLUTIONS = [\n${lines.join('\n')}\n];\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let old = [];
  try { old = (await import('../public/solutions.js')).SOLUTIONS; } catch { /* the first run */ }
  if (args[0] === '--path') {
    const n = Number(args[1]) - 1, path = [];
    const script = args[2] ? JSON.parse(args[2]) : old[n];
    const v = play(LEVELS[n], script, path);
    console.log(JSON.stringify(script), v);
    console.log(path.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('  '));
  } else {
    const only = args.map(Number).filter((n) => n > 0);
    const all = LEVELS.map((_, i) => old[i] || []);
    let bad = 0;
    for (let i = 0; i < LEVELS.length; i++) {
      if (only.length && !only.includes(i + 1)) continue;
      const t0 = Date.now(), res = solve(LEVELS[i]);
      all[i] = res.script;
      if (!res.full) bad++;
      console.log(`${String(i + 1).padStart(2)}  ${res.full ? 'ok ' : 'NO '} stars ${res.stars}  moves ${res.script.length}  slack ${(res.slack * 100).toFixed(0).padStart(3)}%  ${res.time.toFixed(1)} s  ${JSON.stringify(res.script)}  (${Date.now() - t0} ms)`);
    }
    write(all);
    if (bad) { console.log(`${bad} level(s) without a full solution`); process.exitCode = 1; }
  }
}
