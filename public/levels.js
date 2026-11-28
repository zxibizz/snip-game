// Every level of the game in order: in each chapter the hand-made ones (hand.js: the format of a level and the
// chapters are described there), then the ones built by tools/gen.mjs (levels-gen.js); and the way to the three
// stars of each, for the tests and ?bot.
import { HAND, CHAPTER } from './hand.js';
import { GEN } from './levels-gen.js';
import { SOLUTIONS } from './solutions.js';

export { HAND, CHAPTER, NEED, MENU, chapterOf } from './hand.js';
export const LEVELS = [], WAYS = [];
{
  let n = 0;
  HAND.forEach((hand, c) => {
    for (const level of hand) { LEVELS.push(level); WAYS.push(SOLUTIONS[n++] || []); }
    for (const { way, ...level } of (GEN[c] || []).slice(0, CHAPTER - hand.length)) { LEVELS.push(level); WAYS.push(way); }
  });
}
