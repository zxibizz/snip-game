// How the 120 levels go for a player: the order of the levels against the curve of difficulty (tools/gen.mjs), measured
// on model players (tools/measure.mjs). The numbers are in test/measures.json; the test measures the cheap ones again for
// every level and all of them for a few, so the file cannot be made up or go stale. The rules that need no measuring (nothing
// lies on anything, the levels are whole) are asked of the levels themselves. Every number of the rules is an export of
// tools/gen.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LEVELS, WAYS, HAND, CHAPTER, NEED } from '../public/levels.js';
import { THRESHOLDS, CURVE, TOLERANCE, target, breather, vices, sameOf, SAME_GAP, SAME_MOST, KINDS_MOST, OPENING, DESIGNED_LEAST, startOf, tricks, crowd, misfit, misway, readDesigned } from '../tools/gen.mjs';
import { measureAll, fingerprint, levels as levelsOf, hash, MEASURES, REMEASURE } from '../tools/measure.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const CHAPTERS = HAND.length;
const FULL = [0, 8, 19, 30, 46, 61, 73, 89, 103, 119];          // the places measured in full again
const CHEAP = ['lazy', 'lazyFull', 'aim', 'aimWin', 'must', 'time', 'wait', 'kinds', 'way'];
const chapterOf = (i) => Math.floor(i / CHAPTER);
const handOf = (i) => HAND[chapterOf(i)].indexOf(LEVELS[i]);   // the number in the chapter of a hand-made level, else -1
// the hand-made levels that bring something in come first in their chapter and are free of "it plays itself"
const intro = (i) => handOf(i) >= 0 && !!(LEVELS[i].hint || handOf(i) === 0);
const none = (bad, what) => assert.ok(!bad.length, `${what}: ${bad.length}\n  ${bad.join('\n  ')}`);
// vices() frees an introduction of "it plays itself" only; this one is known besides (the hand-made level by its hint): the
// lesson of the bubble is long on the way up (3.05 s with nothing happening against 3), and tools/gen.mjs puts it anyway
const KNOWN = { pop: ['wait'] };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const say = (i, m) => `level ${i + 1} (chapter ${chapterOf(i) + 1}, place ${(i % CHAPTER) + 1}, score ${m && m.score})`;

const list = await levelsOf(ROOT);
const file = ROOT + '/' + MEASURES;
const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
const now = fingerprint(ROOT, list);
// the numbers of every level in the order of the game, or a failure that says how to measure again
function measures() {
  assert.ok(saved, `${MEASURES} is missing: run \`${REMEASURE}\` (about 2 minutes, \`nice -n 15\` on a busy machine) and commit the file`);
  assert.equal(saved.fingerprint, now, `${MEASURES} was measured on other levels or another core.js: run \`${REMEASURE}\` (about 2 minutes, \`nice -n 15\` on a busy machine) and commit the file`);
  assert.equal(saved.levels.length, LEVELS.length, `${MEASURES} has ${saved.levels.length} levels: run \`${REMEASURE}\``);
  saved.levels.forEach((m, i) => assert.ok(m.n === i + 1 && m.id === hash(LEVELS[i]), `${MEASURES}: level ${i + 1} is not the one that was measured: run \`${REMEASURE}\``));
  return saved.levels;
}
// a level as tools/gen.mjs sees it when it sets the order (for its rules "the same" and "one trick")
const entry = (i, m) => ({ level: LEVELS[i], m, kinds: handOf(i) >= 0 ? m.kinds : [startOf(LEVELS[i])] });
const places = (c) => Array.from({ length: CHAPTER }, (_, p) => c * CHAPTER + p);
// the new thing of the chapter is needed to win it: in enough of the wins of the model players
const own = (m) => m.own !== null && m.own >= THRESHOLDS.own;
const designed = readDesigned();
const isDesigned = new Set(designed.map((d) => JSON.stringify(d.level)));

test('the game: five chapters of 24 levels, a chapter opens with 40, 85, 130, 175 stars', () => {
  assert.equal(CHAPTER, 24);
  assert.equal(CHAPTERS, 5);
  assert.equal(LEVELS.length, 5 * 24);
  assert.equal(WAYS.length, LEVELS.length);
  assert.deepEqual(NEED, [0, 40, 85, 130, 175]);
});

test('levels: nothing lies on anything at the start', () => {
  none(LEVELS.flatMap((level, i) => { const bad = crowd(level); return bad.length ? [`level ${i + 1}: ${bad.join(', ')}`] : []; }), 'levels with things on top of each other (crowd in tools/gen.mjs)');
});

test('levels: every level is whole — three stars, everything in the field; a built one and its way hold together', () => {
  const bad = [];
  LEVELS.forEach((level, i) => {
    // the way of a hand-made level is solutions.js, test/core.test.js plays it
    const what = [...misfit(level), ...(handOf(i) >= 0 ? [] : misway(level, WAYS[i]))];
    if (what.length) bad.push(`level ${i + 1}: ${what.join(', ')}`);
  });
  none(bad, 'broken levels (misfit, misway in tools/gen.mjs)');
});

test('levels: the levels of the designers have their share of every chapter', () => {
  for (let c = 0; c < CHAPTERS; c++) {
    const n = places(c).filter((i) => isDesigned.has(JSON.stringify(LEVELS[i]))).length;
    const least = Math.min(DESIGNED_LEAST, designed.filter((d) => d.c === c && !crowd(d.level).length).length);
    assert.ok(n >= least, `chapter ${c + 1}: ${n} levels of tools/designed.json, at least ${least} wanted`);
  }
});

test('measures: test/measures.json is of these very levels and this core.js', () => {
  measures();
});

test('measures: no level has a vice (a number over its threshold), but those the rules free', () => {
  const ms = measures(), bad = [];
  ms.forEach((m, i) => {
    const known = (intro(i) && KNOWN[LEVELS[i].hint]) || [];
    const v = vices(m, { chapter: chapterOf(i), place: i % CHAPTER, intro: intro(i) }).filter((x) => !known.includes(x));
    if (v.length) bad.push(`${say(i, m)}: ${v.join(', ')}`);
  });
  none(bad, 'levels with vices (the thresholds are THRESHOLDS in tools/gen.mjs)');
});

test('measures: every level is as hard (`score`) as its place on the curve, within the tolerance', () => {
  const ms = measures(), bad = [];
  ms.forEach((m, i) => {
    if (intro(i)) return;   // the levels that bring something in stand first, whatever their number
    const want = target(chapterOf(i), i % CHAPTER);
    if (!(Math.abs(m.score - want) <= TOLERANCE + 1e-9)) bad.push(`${say(i, m)}: wanted ${want.toFixed(2)} ± ${TOLERANCE}`);
  });
  none(bad, 'levels off the curve (CURVE, TOLERANCE in tools/gen.mjs)');
});

test('measures: inside a chapter, between the breathers, a level is not easier than the one before it by more than the tolerance', () => {
  const ms = measures(), bad = [];
  for (let c = 0; c < CHAPTERS; c++) {
    let before = null;
    for (let p = 0; p < CHAPTER; p++) {
      const i = c * CHAPTER + p;
      if (intro(i) || breather(c, p)) continue;
      if (before !== null && ms[i].score < ms[before].score - TOLERANCE - 1e-9) bad.push(`${say(i, ms[i])} is easier than level ${before + 1} (score ${ms[before].score})`);
      before = i;
    }
  }
  none(bad, 'levels easier than the one before');
});

test('measures: a breather is easier than the levels on both sides of it', () => {
  const ms = measures(), bad = [];
  let n = 0;
  for (let c = 0; c < CHAPTERS; c++) {
    for (let p = 1; p < CHAPTER - 1; p++) {
      if (!breather(c, p)) continue;
      const i = c * CHAPTER + p;
      n++;
      if (!(ms[i].score < ms[i - 1].score && ms[i].score < ms[i + 1].score)) bad.push(`${say(i, ms[i])} is not easier than both ${ms[i - 1].score} and ${ms[i + 1].score}`);
    }
  }
  assert.ok(n >= CHAPTERS, 'there are breathers');
  none(bad, 'breathers that are not easy');
});

test('measures: a chapter starts easier than the one before ends and harder than it started', () => {
  // the first and the last six levels on the curve: the introductions stand where they must, whatever their number
  const ms = measures(), curve = (c) => places(c).filter((i) => !intro(i)).map((i) => ms[i].score), first = (c) => mean(curve(c).slice(0, 6)), last = (c) => mean(curve(c).slice(-6));
  for (let c = 1; c < CHAPTERS; c++) {
    assert.ok(CURVE[c][0] < CURVE[c - 1][1] && CURVE[c][0] > CURVE[c - 1][0], `the curve of chapter ${c + 1}`);
    assert.ok(first(c) < last(c - 1), `chapter ${c + 1} starts (${first(c).toFixed(2)}) no easier than chapter ${c} ends (${last(c - 1).toFixed(2)})`);
    assert.ok(first(c) > first(c - 1), `chapter ${c + 1} starts (${first(c).toFixed(2)}) no harder than chapter ${c} started (${first(c - 1).toFixed(2)})`);
  }
});

test('measures: the chapter\'s new thing is needed in enough of the levels of chapters 2 to 5', () => {
  const ms = measures();
  for (let c = 1; c < CHAPTERS; c++) {
    const n = places(c).filter((i) => own(ms[i])).length;
    assert.ok(n >= THRESHOLDS.ownLevels, `chapter ${c + 1}: its new thing works in the wins of only ${n} levels, ${THRESHOLDS.ownLevels} wanted`);
  }
});

test('measures: a chapter opens with its new thing', () => {
  const ms = measures();
  for (let c = 1; c < CHAPTERS; c++) {
    const open = places(c).slice(OPENING.from, OPENING.from + OPENING.length), n = open.filter((i) => own(ms[i])).length;
    assert.ok(n >= OPENING.own, `chapter ${c + 1}: its new thing is needed in ${n} of the levels ${open[0] + 1} to ${open.at(-1) + 1}, ${OPENING.own} wanted`);
  }
});

// The first chapter is out of these two rules: it has few different levels of one or two moves, and tools/gen.mjs
// loosens "the same" there rather than leave a place empty.
test('measures: the same level is not set again soon — chapters 2 to 5, the same start and the same moves', () => {
  const ms = measures(), bad = [];
  for (let c = 1; c < CHAPTERS; c++) {
    const es = places(c).map((i) => ({ i, p: i % CHAPTER, intro: intro(i), key: sameOf(entry(i, ms[i])) }));
    const groups = new Map();
    for (const e of es) groups.set(e.key, [...(groups.get(e.key) || []), e]);
    for (const [key, g] of groups) {
      if (g.filter((e) => !e.intro).length && g.length > SAME_MOST(c)) bad.push(`chapter ${c + 1}: ${g.length} of "${key}" (levels ${g.map((e) => e.i + 1).join(', ')}), at most ${SAME_MOST(c)}`);
      for (const a of g) for (const b of g) if (a.i < b.i && !(a.intro && b.intro) && b.p - a.p < SAME_GAP(c)) bad.push(`chapter ${c + 1}: levels ${a.i + 1} and ${b.i + 1} are both "${key}", within ${SAME_GAP(c)} places`);
    }
  }
  none(bad, 'levels set again too soon (SAME_GAP, SAME_MOST in tools/gen.mjs)');
});

test('measures: the same moves are not asked too many times in a chapter — chapters 2 to 5', () => {
  const ms = measures(), bad = [];
  for (let c = 1; c < CHAPTERS; c++) {
    const n = new Map();
    for (const i of places(c)) n.set(ms[i].kinds, (n.get(ms[i].kinds) || 0) + 1);
    for (const [kinds, k] of n) if (k > KINDS_MOST) bad.push(`chapter ${c + 1}: "${kinds}" ${k} times, at most ${KINDS_MOST}`);
  }
  none(bad, 'the same moves too often (KINDS_MOST in tools/gen.mjs)');
});

test('measures: two levels in a row do not play the same trick', () => {
  const ms = measures(), bad = [];
  for (let c = 0; c < CHAPTERS; c++) {
    const es = places(c).map((i) => tricks(entry(i, ms[i])));
    es.forEach((t, p) => { const two = t.filter((x) => (es[p + 1] || []).includes(x)); if (two.length) bad.push(`levels ${c * CHAPTER + p + 1} and ${c * CHAPTER + p + 2}: ${two.join(', ')}`); });
  }
  none(bad, 'the same trick twice in a row (tricks in tools/gen.mjs)');
});

test('levels: a thing comes first in the level that brings it in', () => {
  // the thing, the level that introduces it (hand-made, first of its chapter or with its hint)
  const intros = {
    bubbles: HAND[0].find((l) => l.hint === 'pop'), blowers: HAND[1].find((l) => l.hint === 'puff'),
    shrooms: HAND[2][0], burrows: HAND[3][0], flip: HAND[4].find((l) => l.hint === 'flip'),
  };
  for (const [thing, level] of Object.entries(intros)) {
    assert.ok(level && level[thing] && level[thing].length !== 0, `the introduction of ${thing}`);
    const first = LEVELS.findIndex((l) => l[thing] && l[thing].length !== 0);
    assert.ok(LEVELS[first] === level, `${thing} first appear in level ${first + 1}, not in the level that brings them in`);
  }
});

test('measures: the cheap numbers of every level are the ones in the file', async () => {
  const ms = measures();
  const got = await measureAll(list, { jobs: 3, cheapOnly: true });
  const bad = [];
  got.forEach((r, i) => {
    for (const k of CHEAP) if (JSON.stringify(r[k] ?? null) !== JSON.stringify(ms[i][k] ?? null)) bad.push(`${say(i, ms[i])}: ${k} is ${JSON.stringify(r[k])} now, ${JSON.stringify(ms[i][k])} in the file`);
  });
  none(bad, `numbers that are not the ones in the file (measure again: \`${REMEASURE}\`)`);
});

test('measures: every number of a few levels is the one in the file', async () => {
  const ms = measures();
  const got = await measureAll(FULL.map((i) => list[i]), { jobs: 3 });
  const bad = [];
  got.forEach((r, k) => {
    const i = FULL[k], now = JSON.parse(JSON.stringify(r)), was = Object.fromEntries(Object.entries(ms[i]).filter(([key]) => !['n', 'chapter', 'source', 'id', 'place', 'hand'].includes(key)));
    for (const key of new Set([...Object.keys(now), ...Object.keys(was)])) {
      if (JSON.stringify(now[key] ?? null) !== JSON.stringify(was[key] ?? null)) bad.push(`${say(i, ms[i])}: ${key} is ${JSON.stringify(now[key])} now, ${JSON.stringify(was[key])} in the file`);
    }
  });
  none(bad, `numbers that are not the ones in the file (measure again: \`${REMEASURE}\`)`);
});
