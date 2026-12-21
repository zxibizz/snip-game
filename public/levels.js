// Every level of the game in order. The order of each chapter is written by tools/gen.mjs (levels-gen.js): per place
// either a built level (with its way to the three stars) or `{ hand: k }`, the k-th hand-made level of the chapter
// (hand.js: the format of a level and the chapters are described there; hand-made levels the generator found unfit are
// simply not listed). The ways of the hand-made ones are solutions.js; the tests and ?bot use them.
import { HAND, CHAPTER } from './hand.js';
import { GEN } from './levels-gen.js';
import { SOLUTIONS } from './solutions.js';

export { HAND, CHAPTER, NEED, MENU, chapterOf } from './hand.js';
export const LEVELS = [], WAYS = [];
{
  let first = 0;   // the number of the chapter's first hand-made level among all of them (solutions.js)
  HAND.forEach((hand, c) => {
    for (const entry of (GEN[c] || []).slice(0, CHAPTER)) {
      if ('hand' in entry) { LEVELS.push(hand[entry.hand]); WAYS.push(SOLUTIONS[first + entry.hand] || []); }
      else { const { way, ...level } = entry; LEVELS.push(level); WAYS.push(way); }
    }
    first += hand.length;
  });
}
