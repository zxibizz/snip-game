// The rules (vines, buds, bubbles, blowers, mushrooms, thorns, stars) and the levels: every one can be finished with
// three stars by the solution in solutions.js, with room for a late or early finger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, W, H, DT, G, act, replay, movesOf, segDist } from '../public/core.js';
import { LEVELS, WAYS, HAND, MENU, CHAPTER, NEED, chapterOf } from '../public/levels.js';
import { LAST_LEAST } from '../public/hand.js';
import { GEN } from '../public/levels-gen.js';
import { SOLUTIONS } from '../public/solutions.js';
import { play, slack, narrowest, window, JITTER, WINDOW } from '../tools/solve.mjs';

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
  const script = WAYS[3];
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
  // a weathercock beside a blower: the tap goes to the nearer one
  const near = new Game({ ...base, blowers: [[2, 8, 0]], flip: [3.6, 8] });
  assert.equal(near.tap(2.6, 8, 1.1), 'puff');
  assert.equal(near.tap(3.2, 8, 1.1), 'flip');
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

test('a burrow sends the apple out of its other hole at the same speed, and the vines stay behind', () => {
  const g = new Game({ ...base, goal: [2, 15], burrows: [[5, 9, 8, 3]] });
  g.cut('r0');
  run(g, 0.6);
  const vy = (g.apple.y - g.apple.py) / DT;
  run(g, 0.1);
  assert.ok(types(g).includes('burrow'));
  assert.ok(Math.abs(g.apple.x - 8) < 0.01 && g.apple.y > 3 && g.apple.y < 5.5, `out at ${g.apple.x}, ${g.apple.y}`);
  assert.ok((g.apple.y - g.apple.py) / DT > vy, 'it keeps falling as fast');
  run(g, 0.3);
  assert.equal(types(g).filter((t) => t === 'burrow').length, 1, 'it does not go back in on its way out');
  const h = new Game({ ...base, apple: [8, 3], goal: [2, 15.9], burrows: [[5, 6, 3, 9]] });
  run(h, 0.75);
  assert.ok(types(h).includes('burrow') && h.ropes.length === 0 && h.apple.x < 4, 'a swinging apple leaves its vine at the hole');
  // a piece of a vine cut just before the hole does not go through with the apple
  const v = new Game({ ...base, goal: [2, 15.9], burrows: [[5, 6.2, 8, 12]] });
  v.cut('r0');
  run(v, 0.3);
  assert.ok(types(v).includes('burrow') && v.cutRopes.length === 2);
  for (const c of v.cutRopes) for (const y of c.ys) assert.ok(y < 8, `a piece of the cut vine is at ${y}`);
});

test('the weathercock turns the fall over: the apple falls up, a bubble sinks; it rests a moment between turns', () => {
  const level = { ...base, goal: [9, 15], flip: [8.5, 8], bubbles: [[5, 11]] };
  const g = new Game(level);
  assert.equal(g.tap(8.5, 8.3), 'flip');
  assert.equal(g.flip(), false, 'it is still turning');
  run(g, 1.5);
  assert.ok(Math.abs(g.apple.y - 1) < 0.1 && g.apple.x === 5, `it hangs above its peg, at ${g.apple.y}`);
  assert.deepEqual(movesOf(g), ['r0', 'flip']);
  g.cut('r0');
  run(g, 0.2);
  assert.ok(g.apple.y < 0.8, 'cut, it falls up');
  const b = new Game(level);
  b.cut('r0');
  run(b, 1.6);
  assert.equal(b.apple.bubble, true);
  b.flip();
  const y = b.apple.y;
  run(b, 1);
  assert.ok(b.apple.y > y + 1, 'the bubble sinks');
  assert.equal(new Game(base).flip(), false, 'no weathercock, no turn');
});

test('levels: three stars each, everything inside the field, the hedgehog whole on the screen', () => {
  const five = 5 * CHAPTER, last = LEVELS.length - five;
  assert.ok(last === 0 || (last >= LAST_LEAST && last <= CHAPTER), `the chapters 1 to 5 are full, the sixth has ${LAST_LEAST} to ${CHAPTER} levels or is not there: ${LEVELS.length} levels`);
  assert.equal(WAYS.length, LEVELS.length);
  LEVELS.forEach((level, i) => {
    const g = new Game(level, { visual: false }), L = g.level, n = `level ${i + 1}`;
    assert.equal(L.stars.length, 3, n);
    assert.ok(L.goal.x >= 1.7 && L.goal.x <= W - 1.5 && L.goal.y >= 2.5 && L.goal.y <= H - 2, `${n}: the hedgehog`);
    for (const p of [L.apple, ...L.stars, ...L.ropes, ...L.buds, ...L.bubbles, ...L.blowers, ...L.shrooms, ...L.thorns, ...L.burrows.flat(), ...(L.flip ? [L.flip] : [])]) {
      assert.ok(p.x >= 0.5 && p.x <= W - 0.5 && p.y >= 1 && p.y <= H - 1, `${n}: ${JSON.stringify(p)} is off the field`);
    }
    for (const s of L.stars) for (const q of L.stars) assert.ok(s === q || Math.hypot(s.x - q.x, s.y - q.y) > 1, `${n}: stars on top of each other`);
    for (const r of L.ropes) assert.ok(r.len >= Math.hypot(L.apple.x - r.x, L.apple.y - r.y) - 1e-9, `${n}: a vine shorter than the way to the apple`);
    assert.ok(L.ropes.length > 0, n);
  });
  new Game(MENU);
});

test('levels: nothing is won by waiting, and the apple rests until the first move', () => {
  LEVELS.forEach((level, i) => {
    const g = replay(level, [], { limit: 14 });
    assert.notEqual(g.state, 'won', `level ${i + 1} wins by itself`);
  });
});

test('levels: the way of each brings all three stars, and a finger 0.1 s early or late often still does', () => {
  LEVELS.forEach((level, i) => {
    const s = WAYS[i], v = play(level, s);
    assert.ok(v.full, `level ${i + 1}: ${JSON.stringify(s)} gives ${v.stars} stars, won ${v.won}`);
    assert.ok(v.time < 12, `level ${i + 1} takes ${v.time} s`);
    assert.ok(s.length >= 1 && s.length <= 5, `level ${i + 1} needs ${s.length} moves`);
    const k = slack(level, s);
    // the first chapter forgives more, its hand-made levels most of all
    const least = chapterOf(i) === 0 && HAND[0].includes(level) ? 0.75 : chapterOf(i) === 0 ? 0.7 : 0.4;
    assert.ok(k >= least, `level ${i + 1}: only ${k * 100}% of the tries within ${JITTER} s make it`);
  });
});

test('levels: every move of the way has room for a finger — a fifth of a second, more in the first chapter', () => {
  LEVELS.forEach((level, i) => {
    const room = narrowest(level, WAYS[i]), least = chapterOf(i) === 0 ? 0.26 : WINDOW;
    assert.ok(room >= least, `level ${i + 1}: a move of ${JSON.stringify(WAYS[i])} has only ${room} s`);
  });
  // what the measure means: the cut of the second hand-made level at the end of the swing may be this early or late
  const [lo, hi] = window(HAND[0][1], SOLUTIONS[1], 1);
  assert.ok(lo < -0.1 && hi > 0.1 && !play(HAND[0][1], SOLUTIONS[1].map(([t, m], k) => [k === 1 ? t + hi + 0.1 : t, m])).full);
});

test('built levels: the apple stays on the screen on its way, every move of the way is needed, moves are not on top of each other', () => {
  let built = 0;
  LEVELS.forEach((level, i) => {
    if (HAND[chapterOf(i)].includes(level)) return;   // a hand-made one: its way is in solutions.js
    const n = i + 1, way = WAYS[i];
    built++;
    const g = new Game(level, { visual: false });
    let k = 0;
    while (!g.over && g.t < 14) {
      while (k < way.length && way[k][0] <= g.t + 1e-9) act(g, way[k++][1]);
      g.step();
      assert.ok(g.apple.x > 0.4 && g.apple.x < W - 0.4 && g.apple.y > 0.9 && g.apple.y < H - 0.6, `level ${n}: the apple leaves the screen at ${g.t.toFixed(2)} s`);
    }
    assert.equal(g.state, 'won', `level ${n}`);
    for (let q = 0; q < way.length; q++) {
      assert.ok(!play(level, way.filter((_, r) => r !== q)).full, `level ${n}: move ${q + 1} is not needed`);
      if (q) assert.ok(way[q][0] - way[q - 1][0] >= 0.35, `level ${n}: moves ${q} and ${q + 1} are too close`);
    }
    const goal = g.level.goal;
    assert.ok(Math.hypot(goal.x - g.level.apple.x, goal.y - g.level.apple.y) >= 4, `level ${n}: the hedgehog sits by the apple`);
  });
  assert.ok(built > 0);
  // the list of the generator: the chapters 1 to 5 are full, the sixth may be shorter or missing, a hand-made level stands in it at most once
  GEN.forEach((chapter, c) => {
    assert.ok(chapter.length >= (c < 5 ? CHAPTER : LAST_LEAST), `chapter ${c + 1} has too few levels`);
    const hands = chapter.slice(0, CHAPTER).filter((e) => 'hand' in e).map((e) => e.hand);
    assert.equal(new Set(hands).size, hands.length, `chapter ${c + 1}: a hand-made level twice`);
    assert.ok(hands.every((k) => HAND[c][k]), `chapter ${c + 1}: a hand-made level that is not there`);
  });
});

test('chapters: each opens with two thirds of the stars before it at most', () => {
  for (let ch = 0; ch * CHAPTER < LEVELS.length; ch++) {
    assert.ok((NEED[ch] ?? 0) <= ch * CHAPTER * 2, `chapter ${ch + 1}`);
    assert.equal(chapterOf(ch * CHAPTER), ch);
  }
  assert.equal(NEED[0], 0);
  assert.equal(NEED.length, HAND.length);
});
