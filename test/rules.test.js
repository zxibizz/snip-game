// The rules a level is chosen by (vices, needDepth, the curve, score), each on a level that breaks it. The levels are written
// out here as they were in version 0.4.0, so the test does not change with the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CURVE, FIRST, LEAST_DEPTH, THRESHOLDS, CHAPTERS, vices, needDepth, target, breather, arrangeLast, lastNumbers, SIXTH, TOLERANCE, lookOf, shiftOf, tooAlike, LOOK_LEAST, SHIFT_LEAST, pointless, misstart, easyOf } from '../tools/gen.mjs';
import { measure, scoreOf } from '../tools/measure.mjs';
import { CHAPTER, LAST_LEAST } from '../public/hand.js';

// level 63: a good level of two moves; level 94: three moves, all in plain sight; level 120: the last one of the game, which
// the owner won with three plain moves and without the weathercock
const TWO = { level: {"apple":[2,3],"goal":[8,14.8],"ropes":[[2,1.5]],"shrooms":[[2,12.5,12]],"buds":[[6.5,7,2]],"stars":[[2,8],[4.5,9],[6.5,9]]}, way: [[0.3,'r0'],[4.32,'b0']] };
const PLAIN = { level: {"apple":[2.4,11.8],"goal":[8.3,15],"ropes":[[2.4,14.5]],"bubbles":[[2.4,11.8]],"burrows":[[5.9,6.1,7.2,10.4]],"blowers":[[0.8,8.2,0]],"thorns":[[1.3,4,0,1.9],[8.8,2.3,0,2]],"stars":[[2.4,9.4],[5.5,7.4],[8.3,5.9]]}, way: [[0.31,'r0'],[1.64,'puff0'],[4.14,'pop']] };
const LAST = { level: {"apple":[1.9,9.5],"ropes":[[1.9,12]],"bubbles":[[1.9,9.5]],"blowers":[[0.5,5.8,0]],"flip":[8.7,15],"thorns":[[4.4,8.2,90,1.2]],"goal":[6.1,6.8],"stars":[[1.9,8.1],[4.2,4.6],[6,3.6]]}, way: [[0.24,'r0'],[1.64,'puff0'],[3.07,'flip']] };
const all = (e, own) => measure(e.level, e.way, { own, deep: true });
const two = all(TWO, 'bounce'), plain = all(PLAIN, 'burrow'), last = all(LAST, 'flip');
// a level without a vice of depth anywhere, to change one number of
const good = { ...two, depth: 5, deepest: 5, bypass: 0, bypassAll: true, plain: 0, plainFull: 0, least: 3 };
const at = (m, c, place, intro = false) => vices(m, { chapter: c - 1, place: place - 1, intro });

test('rules: shallow — a level of two moves does not stand where three are asked for', () => {
  assert.equal(two.depth, 2);
  assert.deepEqual(at(two, 3, 10), []);
  assert.deepEqual(at(two, 3, 11), ['shallow']);
  assert.deepEqual(at(two, 3, 12), [], 'a breather asks one move less');
  assert.deepEqual(at(two, 3, 11, true), [], 'an introduction is free');
  // the search ended before it knew the depth; no depth at all
  assert.deepEqual(at({ ...good, depth: 4 }, 3, 11), ['shallow']);
  assert.deepEqual(at({ ...good, depth: undefined, deepest: undefined }, 3, 11), ['shallow']);
});

test('rules: bypass — level 120 of 0.4.0, won without the new thing of its chapter', () => {
  assert.equal(last.bypass, 3);
  assert.ok(at(last, 5, 24).includes('bypass') && at(last, 5, 24).includes('shallow') && at(last, 5, 24).includes('plain'));
  for (let place = 1; place <= CHAPTER; place++) assert.equal(at(last, 5, place).includes('bypass'), !breather(4, place - 1), `place ${place}`);
  assert.ok(!at(last, 5, 24, true).includes('bypass'), 'an introduction is free');
  assert.ok(!at(last, 1, 24).includes('bypass'), 'the garden has no new thing');
  assert.deepEqual(at({ ...good, bypass: null, bypassAll: false }, 3, 11), ['bypass'], 'the search ended before it knew');
});

test('rules: plain — three moves in plain sight', () => {
  assert.ok(plain.depth === 3 && plain.plain > 0.15);
  assert.ok(at(plain, 4, 10).includes('plain'));
  assert.ok(!at(plain, 4, 8).includes('plain'), 'not where two moves are enough');
  assert.ok(!at(plain, 4, 12).includes('plain'), 'not a breather');
  assert.ok(!at(plain, 4, 10, true).includes('plain'), 'an introduction is free');
  assert.deepEqual([0.15, 0.16].map((p) => at({ ...good, plain: p }, 5, 11).length), [0, 1]);
  assert.deepEqual([0.08, 0.09].map((p) => at({ ...good, plain: p }, 5, 15).length), [0, 1]);
});

test('rules: a level of four moves may take longer to learn and to play', () => {
  const slow = { ...good, never: 0.55, neverFull: 0.7, time: 11 };
  assert.deepEqual(at({ ...slow, depth: 4, deepest: 4 }, 4, 20), []);
  assert.deepEqual(at({ ...slow, depth: 3, deepest: 3 }, 4, 10), ['time', 'never', 'neverFull']);
  assert.deepEqual(at({ ...slow, never: 0.56, neverFull: 0.71, time: 11.1 }, 4, 20), ['time', 'never', 'neverFull']);
});

test('rules: a roomy level of the chapters 5 and 6 may make more learners give up, the deeper the more', () => {
  const roomy = { ...good, depth: 4, deepest: 4, room: 0.4, aim: 0.9 }, five = { ...roomy, depth: 5, deepest: 5 };
  const gives = (m, c, share) => at({ ...m, never: share, neverFull: share }, c, 20).filter((v) => v.startsWith('never'));
  const both = ['never', 'neverFull'];
  for (const c of [5, 6]) {
    assert.deepEqual(gives(roomy, c, 0.8), [], `chapter ${c}`);
    assert.deepEqual(gives(roomy, c, 0.81), both, `chapter ${c}`);
    assert.deepEqual(gives(five, c, 0.9), [], `chapter ${c}`);
    assert.deepEqual(gives(five, c, 0.91), both, `chapter ${c}`);
    assert.deepEqual(gives({ ...five, room: null }, c, 0.9), [], 'no move is tight');
  }
  // chapter 4, a tight move, an inexact way, three moves: as before
  assert.deepEqual(gives(five, 4, 0.71), both);
  assert.deepEqual(gives({ ...five, room: 0.39 }, 5, 0.71), both);
  assert.deepEqual(gives({ ...five, aim: 0.89 }, 5, 0.71), both);
  assert.deepEqual(gives({ ...roomy, depth: 3, deepest: 3 }, 5, 0.51).filter((v) => v === 'neverFull'), ['neverFull']);
});

test('rules: the depth of the places grows through a chapter, a breather asks one less but not under two', () => {
  LEAST_DEPTH.forEach((steps, c) => {
    assert.equal(steps[0][0], 1);
    steps.slice(1).forEach(([from, need], i) => assert.ok(from > steps[i][0] && need > steps[i][1], `chapter ${c + 1}`));
    for (let p = 0; p < CHAPTER; p++) {
      const need = steps.filter(([from]) => from <= p + 1).at(-1)[1];
      assert.equal(needDepth(c, p), breather(c, p) ? Math.max(2, need - 1) : need, `chapter ${c + 1}, place ${p + 1}`);
    }
  });
});

test('rules: the curve of `score` — even growth inside a chapter, every chapter ends higher than the one before', () => {
  CHAPTERS.forEach((_, c) => {
    let before = -1;
    for (let p = 0; p < CHAPTER; p++) {
      if (breather(c, p)) { assert.ok(target(c, p) < target(c, p - 1), `the breather ${p + 1} of chapter ${c + 1}`); continue; }
      assert.ok(target(c, p) > before, `chapter ${c + 1}, place ${p + 1}`);
      before = target(c, p);
    }
    if (c) assert.ok(CURVE[c][1] > CURVE[c - 1][1] && CURVE[c][0] > CURVE[c - 1][0] && CURVE[c][0] < CURVE[c - 1][1], `chapter ${c + 1}`);
  });
  assert.equal(target(0, 0), FIRST.from);
});

test('rules: `score` is hard, the plan out of sight and the moves past the first together', () => {
  assert.equal(scoreOf({ hard: 0, plain: 1, plainFull: 1, depth: 1 }), 0);
  assert.equal(scoreOf({ hard: 3, plain: 0.25, plainFull: 0.25, depth: 3 }), 3);         // 1.5 + 0.5 + 1
  assert.equal(scoreOf({ hard: 3, plain: 0.5, plainFull: 0, depth: 1 }), 1.93);          // the shares count 0.6 and 0.4
  assert.equal(scoreOf({ hard: 0, plain: 0, plainFull: 0, depth: 1 }), 1.41);            // not under 2%
  assert.equal(last.score, scoreOf(last));
  assert.ok(THRESHOLDS.long.depth === 4);
});

test('rules: mixed — in the sixth chapter the things of two chapters at least work on the way, in a breather too', () => {
  const m = { ...lastNumbers(good), depth: 5, deepest: 5 }, six = (kinds, place) => at({ ...m, kinds }, 6, place);
  for (const place of [1, 6, 24]) {
    assert.deepEqual(six('cut puff flip', place), [], `place ${place}`);
    assert.deepEqual(six('cut puff pop puff', place), ['mixed'], `place ${place}: one thing twice`);
    assert.deepEqual(six('cut grab bubble pop bounce', place), ['mixed'], `place ${place}: the garden does not count`);
  }
  assert.ok(!at({ ...good, kinds: 'cut flip' }, 5, 10).includes('mixed'), 'only the sixth chapter');
  assert.ok(!at({ ...good, kinds: 'cut puff flip', bypass: null, bypassAll: false }, 6, 10).includes('bypass'), 'nothing new to go around');
});

test('rules: the curve of the sixth chapter is stretched over its length', () => {
  for (let size = LAST_LEAST; size <= CHAPTER; size++) {
    assert.equal(target(SIXTH, 0, size), CURVE[SIXTH][0]);
    assert.ok(Math.abs(target(SIXTH, size - 1, size) - CURVE[SIXTH][1]) < 1e-9 && !breather(SIXTH, size - 1, size), `${size} levels`);
  }
});

test('rules: the sixth chapter is as long as there are levels for it, or is not there', () => {
  const y = (k) => 1 + 4.5 * (k % 4);   // no two of them look alike (LOOK_LEAST)
  const things = ['puff', 'bounce', 'burrow', 'flip'], entries = (n) => Array.from({ length: n }, (_, i) => {
    const k = i % 12, a = things[k % 4], b = things[(k % 4 + 1 + (k >> 2)) % 4], score = Math.round(300 + (270 * i) / (n - 1)) / 100;
    return { designed: true, moved: true, home: 4, c: SIXTH, key: String(i), idea: '', kinds: ['hang'], way: [[0, 'r0']],
      level: { apple: [5, y(i)], goal: [5, y(i >> 2)], ropes: [[5, y(i >> 4)]], stars: [], n: i }, m: { ...lastNumbers(good), score, kinds: `cut ${a} ${b}${i % 3 ? ' cut' : ''}${i % 5 ? ' pop' : ''}` } };
  });
  assert.deepEqual(arrangeLast(entries(5)).placed, []);
  const { placed } = arrangeLast(entries(40));
  assert.ok(placed.length >= LAST_LEAST && placed.length <= CHAPTER && placed.every(Boolean), `${placed.length} places`);
  assert.equal(new Set(placed.map((e) => e.key)).size, placed.length, 'no level twice');
  placed.forEach((e, p) => {
    assert.deepEqual(vices(e.m, { chapter: SIXTH, place: p, size: placed.length }), []);
    assert.ok(Math.abs(e.m.score - target(SIXTH, p, placed.length)) <= TOLERANCE + 1e-9 && !e.relaxed);
  });
});

// a level with two ideas: one cut wins with two stars, three stars take the bubble's pop
const CUP = { level: {"apple":[1.3,6.4],"goal":[5.7,6],"ropes":[[1.3,4.1]],"buds":[[4.4,9.6,3.4]],"bubbles":[[1.7,12],[5.2,12.5]],"stars":[[1.3,8.5],[2.9,12.6],[6.9,7.3]]}, way: [[1.42,'r0'],[2.19,'pop']], win: [[0.56,'r0']] };

test('rules: twins — a level moved over the field, or moved and mirrored, is the same level', () => {
  const T = TWO.level, to = (l, f) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, typeof v[0] === 'number' ? f(v) : v.map(f)]));
  const moved = to(T, ([x, y, ...z]) => [x + 1.5, y - 1.5, ...z]), turned = to(moved, ([x, y, ...z]) => [10 - x, y, ...z]);
  for (const l of [moved, turned]) {
    assert.ok(lookOf(T, l) >= LOOK_LEAST, 'the eye of lookOf does not see it');
    assert.ok(shiftOf(T, l) < SHIFT_LEAST && shiftOf(l, T) < SHIFT_LEAST && tooAlike(T, l));
  }
  assert.ok(!tooAlike(T, LAST.level) && shiftOf(T, LAST.level, SHIFT_LEAST) === SHIFT_LEAST);
});

test('rules: nothing for nothing — a thing may be there for the way or for the plain win', () => {
  assert.deepEqual(pointless(CUP.level, CUP.way), ['bubble 1 (never needed)']);
  assert.deepEqual(pointless(CUP.level, CUP.way, CUP.win), []);
  const more = { ...CUP.level, buds: [...CUP.level.buds, [9, 15.5, 1.5]] };
  assert.deepEqual(pointless(more, CUP.way, CUP.win), ['bud 2 (never needed)']);
});

test('rules: the first levels — the plain win is short, roomy and not all of the stars, a child wins often enough', () => {
  const { level, way, win } = CUP;
  assert.deepEqual(misstart(level, way, win, 7), []);
  assert.deepEqual(misstart(level, way, win, 0), [`hard to win: ${easyOf(level).easy}`, 'the plain win brings 2 stars']);
  assert.deepEqual(misstart(level, way, way, 7), ['the plain win brings 3 stars']);
  assert.deepEqual(misstart(level, way, [...win, [5, 'pop'], [6, 'b0']], 7), ['the plain win has 3 moves']);
  assert.deepEqual(misstart(level, way, null, 7), [], 'a level with one idea');
  assert.ok(misstart(LAST.level, LAST.way, null, 1).some((x) => x.startsWith('hard to win')));
  const wall = { apple: [2.4, 6.4], goal: [7.3, 13.6], ropes: [[4.6, 4.6]], thorns: [[5.2, 11.8, 90, 1.8]], stars: [[4.7, 7.4], [6.9, 7.7], [7.2, 11]] }, over = [[1.15, 'r0']];
  const bad = misstart(wall, over, over, 7);
  for (const x of ['the plain win is tight', 'the way is tight', 'hard to win']) assert.ok(bad.some((b) => b.startsWith(x)), `${x}: ${bad.join('; ')}`);
  assert.deepEqual(easyOf(level), easyOf(level), 'the seed is fixed');
});

test('rules: a level set by hand at the start is free of the depth, of luck and lazy, of nothing else', () => {
  const m = { ...good, depth: 1, deepest: 1, luck: 1, lazy: true, least: 1 }, pin = (x) => vices(x, { chapter: 0, place: 11, pinned: true });
  assert.deepEqual(at(m, 1, 12), ['luck', 'lazy', 'shallow']);
  assert.deepEqual(pin(m), []);
  assert.deepEqual(pin({ ...m, aim: 0.5, wait: 4, neverFull: 0.6 }), ['aim', 'wait', 'neverFull']);
});
