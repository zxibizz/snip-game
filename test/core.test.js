// The rules (vines, buds, bubbles, blowers, mushrooms, thorns, stars) and the levels: every one can be finished with
// three stars by the solution in solutions.js, with room for a late or early finger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, W, H, DT, G, APPLE_R, replay, movesOf, segDist } from '../public/core.js';
import { LEVELS, MENU, CHAPTER, NEED, chapterOf } from '../public/levels.js';
import { SOLUTIONS } from '../public/solutions.js';
import { play, slack, JITTER } from '../tools/solve.mjs';

const run = (g, seconds) => { for (let i = 0; i < Math.round(seconds / DT); i++) g.step(); return g; };
const types = (g) => g.events.map((e) => e.type);
const base = { apple: [5, 5], goal: [5, 15], ropes: [[5, 3]], stars: [] };

test('a vine holds the apple still; cut, the apple falls as a stone does and the hedgehog gets it', () => {
  const g = run(new Game(base), 1);
  assert.ok(Math.abs(g.apple.x - 5) < 1e-9 && Math.abs(g.apple.y - 5) < 1e-6);
  assert.equal(g.cut('r0'), true);
  assert.equal(g.cut('r0'), false);
  run(g, 0.5);
  assert.ok(Math.abs(g.apple.y - (5 + (G * 0.25) / 2)) < 0.2, `fell to ${g.apple.y}`);
  run(g, 1);
  assert.equal(g.state, 'won');
  assert.deepEqual(types(g), ['cut', 'eat']);
  assert.equal(g.moves, 1);
});

test('a vine keeps its length through a swing, and the swing dies down slowly', () => {
  const g = new Game({ ...base, apple: [8, 3] });
  let far = 0, low = 0;
  for (let i = 0; i < 3 / DT; i++) { g.step(); far = Math.max(far, Math.hypot(g.apple.x - 5, g.apple.y - 3)); low = Math.max(low, g.apple.y); }
  assert.ok(far < 3 + 1e-6, `stretched to ${far}`);
  assert.ok(low > 5.9, `swung down to ${low}`);
  let left = 9;
  for (let i = 0; i < 1.5 / DT; i++) { g.step(); left = Math.min(left, g.apple.x); }
  assert.ok(left < 2.6 && left > 2, `reached ${left} on the other side`);
});

test('the same moves at the same moments end the same way, with or without the picture', () => {
  const script = SOLUTIONS[3];
  const a = replay(LEVELS[3], script), b = replay(LEVELS[3], script, { visual: true });
  assert.deepEqual([a.state, a.got, a.t, a.apple.x, a.apple.y], [b.state, b.got, b.t, b.apple.x, b.apple.y]);
});

test('a swipe cuts the vines it crosses and no others; the links of the picture stay between peg and apple', () => {
  const g = run(new Game({ ...base, apple: [5, 6], ropes: [[3, 3], [7, 3]] }), 0.5);
  assert.equal(g.slice(0.5, 8, 9.5, 8), 0);
  assert.equal(g.slice(3, 5, 5, 3.5), 1);
  assert.deepEqual(g.ropes.map((r) => r.id), ['r1']);
  assert.equal(g.cutRopes.length, 2);
  run(g, 1);
  assert.equal(g.cutRopes.length, 0, 'the cut pieces are gone');
  const r = g.ropes[0], { xs, ys } = r.nodes;
  assert.ok(Math.hypot(xs[0] - 7, ys[0] - 3) < 1e-9 && Math.hypot(xs[r.n] - g.apple.x, ys[r.n] - g.apple.y) < 1e-9);
  for (let i = 0; i <= r.n; i++) assert.ok(Number.isFinite(xs[i] + ys[i]) && Math.hypot(xs[i] - 7, ys[i] - 3) < r.len + 0.3);
  assert.equal(segDist(0, 0, 2, 0, 1, -1, 1, 1), 0);
  assert.ok(Math.abs(segDist(0, 0, 2, 0, 3, 1, 3, 2) - Math.SQRT2) < 1e-9);
});

test('a loose vine catches the falling apple at its length', () => {
  const g = new Game({ ...base, ropes: [[5, 3], [5, 3, 5]] });
  g.cut('r0');
  run(g, 3);
  assert.equal(g.state, 'play');
  assert.ok(Math.abs(g.apple.y - 8) < 0.05, `hangs at ${g.apple.y}`);
});

test('a bud throws its vine once, when the apple comes inside its ring', () => {
  const g = new Game({ ...base, buds: [[6, 9, 2]] });
  run(g, 0.5);
  assert.deepEqual(movesOf(g), ['r0']);
  g.cut('r0');
  run(g, 2.5);
  assert.deepEqual(movesOf(g), ['b0']);
  assert.ok(types(g).includes('grab'));
  assert.ok(Math.hypot(g.apple.x - 6, g.apple.y - 9) <= g.ropes[0].len + 1e-6);
  g.cut('b0');
  run(g, 0.05);
  assert.deepEqual(movesOf(g), [], 'the ring is used up');
});

test('a bubble lifts the apple until it is popped; out of the field the apple is lost', () => {
  const level = { apple: [5, 5], goal: [9, 15], ropes: [[5, 3]], bubbles: [[5, 8]], stars: [] };
  const g = new Game(level);
  g.cut('r0');
  run(g, 1.5);   // caught on the way down, it sinks a little first
  assert.equal(g.apple.bubble, true);
  const y = g.apple.y;
  run(g, 1);
  assert.ok(g.apple.y < y - 1, 'it floats up');
  assert.equal(g.tap(g.apple.x + 1.5, g.apple.y, 0.35), null, 'a touch-down beside the bubble is not a pop');
  assert.equal(g.tap(g.apple.x + 1.5, g.apple.y, 1.1), 'pop', 'a tap near it is');
  assert.equal(g.apple.bubble, false);
  run(g, 3);
  assert.deepEqual([g.state, g.why], ['lost', 'out']);
  const up = new Game(level);
  up.cut('r0');
  run(up, 8);
  assert.deepEqual([up.state, up.why], ['lost', 'out'], 'a bubble nobody pops flies away');
});

test('a blower pushes the apple along its direction, only in front of it, and rests between puffs', () => {
  const level = { ...base, blowers: [[2, 5, 0], [5, 9, 180]] };
  const g = new Game(level);
  assert.equal(g.tap(2.3, 5.4), 'puff');
  assert.equal(g.tap(2.3, 5.4), null, 'it is still puffing');
  run(g, 0.4);
  assert.ok(g.apple.x > 5.5, `pushed to ${g.apple.x}`);
  assert.equal(g.tap(2, 5), 'puff');
  const h = new Game(level);
  h.puff(1);
  run(h, 0.4);
  assert.ok(Math.abs(h.apple.x - 5) < 1e-6, 'the one below and beside does not reach it');
});

test('a mushroom throws the apple back up; a tilted one throws it to the side it leans to', () => {
  const g = new Game({ ...base, goal: [9, 3], shrooms: [[5, 12, 0]] });
  g.cut('r0');
  let top = 99, hit = false;
  for (let i = 0; i < 3 / DT; i++) { g.step(); hit = hit || types(g).includes('bounce'); if (hit) top = Math.min(top, g.apple.y); }
  assert.ok(hit && top < 7.5 && top > 5, `bounced back to ${top}`);
  const t = new Game({ ...base, goal: [9, 3], shrooms: [[5, 12, 12]] });
  t.cut('r0');
  run(t, 1.6);
  assert.ok(t.apple.x > 6.5, `thrown to ${t.apple.x}`);
});

test('thorns lose the apple; a star with a time limit is gone after it', () => {
  const g = new Game({ ...base, thorns: [[5, 10, 0, 1]], stars: [[5, 7, 0.3], [5, 8.5]] });
  run(g, 0.5);
  g.cut('r0');
  run(g, 2);
  assert.deepEqual([g.state, g.why, g.got], ['lost', 'thorn', 1]);
  assert.deepEqual(types(g), ['fade', 'cut', 'star', 'thorn']);
  assert.equal(g.cut('r0'), false);
});

test('levels: three stars each, everything inside the field, the hedgehog whole on the screen', () => {
  assert.ok(LEVELS.length >= 24 && LEVELS.length % CHAPTER === 0);
  LEVELS.forEach((level, i) => {
    const g = new Game(level, { visual: false }), L = g.level, n = `level ${i + 1}`;
    assert.equal(L.stars.length, 3, n);
    assert.ok(L.goal.x >= 1.7 && L.goal.x <= W - 1.5 && L.goal.y >= 2.5 && L.goal.y <= H - 2, `${n}: the hedgehog`);
    for (const p of [L.apple, ...L.stars, ...L.ropes, ...L.buds, ...L.bubbles, ...L.blowers, ...L.shrooms, ...L.thorns]) {
      assert.ok(p.x >= 0.5 && p.x <= W - 0.5 && p.y >= 1 && p.y <= H - 1.5, `${n}: ${JSON.stringify(p)} is off the field`);
    }
    for (const s of L.stars) for (const q of L.stars) assert.ok(s === q || Math.hypot(s.x - q.x, s.y - q.y) > 1, `${n}: stars on top of each other`);
    for (const r of L.ropes) assert.ok(r.len >= Math.hypot(L.apple.x - r.x, L.apple.y - r.y) - 1e-9, `${n}: a vine shorter than the way to the apple`);
    assert.ok(L.ropes.length > 0, n);
  });
  new Game(MENU);
});

test('levels: nothing is won by waiting, and the apple rests until the first move', () => {
  LEVELS.forEach((level, i) => {
    const g = replay(level, [], { limit: 12 });
    assert.notEqual(g.state, 'won', `level ${i + 1} wins by itself`);
  });
});

test('levels: the solution of each brings all three stars, and a finger 0.1 s early or late often still does', () => {
  assert.equal(SOLUTIONS.length, LEVELS.length);
  LEVELS.forEach((level, i) => {
    const s = SOLUTIONS[i], v = play(level, s);
    assert.ok(v.full, `level ${i + 1}: ${JSON.stringify(s)} gives ${v.stars} stars, won ${v.won}`);
    assert.ok(v.time < 12, `level ${i + 1} takes ${v.time} s`);
    assert.ok(s.length <= 5, `level ${i + 1} needs ${s.length} moves`);
    const k = slack(level, s);
    // the first levels of the game forgive more
    assert.ok(k >= (i < CHAPTER ? 0.75 : 0.4), `level ${i + 1}: only ${k * 100}% of the tries within ${JITTER} s make it`);
  });
});

test('chapters: each opens with two thirds of the stars before it at most', () => {
  for (let ch = 0; ch * CHAPTER < LEVELS.length; ch++) {
    assert.ok((NEED[ch] ?? 0) <= ch * CHAPTER * 2, `chapter ${ch + 1}`);
    assert.equal(chapterOf(ch * CHAPTER), ch);
  }
  assert.equal(NEED[0], 0);
});
