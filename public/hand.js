// The levels. Lengths are units of the field (10 wide, 17 high, y down); angles are degrees (0 right, 90 down).
//
//   apple: [x, y]            where it starts
//   goal: [x, y]             the hedgehog's mouth
//   ropes: [[x, y, len?]]    pegs with a vine to the apple; without a length the vine is tight at the start
//   buds: [[x, y, r]]        pegs that throw a vine when the apple comes within r
//   stars: [[x, y, ttl?]]    three; with a third number the star is there only that many seconds
//   bubbles: [[x, y]]        blowers: [[x, y, angle]]
//   shrooms: [[x, y, angle, half?]]   the cap looks up when the angle is 0; a positive angle tips it to the right
//   thorns: [[x, y, angle, half?]]
//   burrows: [[x1, y1, x2, y2]]       two holes: in at one, out of the other
//   flip: [x, y]                      the weathercock: a tap turns the pull of the earth over
//   hint: 'swipe' | 'pop' | 'puff' | 'flip'   a hand shows the move until the level is done once
//
// A chapter is CHAPTER levels: the hand-made ones below (HAND) bring the chapter's new thing in where it cannot go
// wrong; tools/gen.mjs puts them in order with the ones it builds (levels-gen.js, levels.js), the intro ones first and
// the others by the curve of difficulty, and leaves out those that are unfit. A new chapter goes at the end: the
// saved stars are kept by a level's number. The first five chapters are full; the sixth, where the things of all of them
// work together, brings nothing new and has no hand-made levels: it is as long as there are good levels for it, from
// LAST_LEAST to CHAPTER, or it is not there at all.
// After changing a hand-made level run `node tools/solve.mjs`: it finds the way to three stars again
// (solutions.js); the built levels carry their way with them. The tests fail for a level that has no way or whose
// moments are too tight.
export const CHAPTER = 24;                    // levels in a chapter
export const LAST_LEAST = 8;                  // the last chapter is at least this long
export const NEED = [0, 40, 85, 130, 175, 220];   // stars that open each chapter
export const chapterOf = (i) => Math.floor(i / CHAPTER);
// behind the menu: an apple waiting, the hedgehog looking at it
export const MENU = { apple: [7.9, 13], goal: [2.3, 15.3], ropes: [[7.9, 10.2]], stars: [] };

export const HAND = [
  // the garden: vines, a loose vine, a bud, bubbles, thorns
  [
  { hint: 'swipe', apple: [5, 5.5], goal: [5, 14.5], ropes: [[5, 2.5]], stars: [[5, 8], [5, 10], [5, 12]] },
  { apple: [6.5, 6], goal: [1.8, 14.5], ropes: [[4, 3], [9, 3]], stars: [[4, 6.9], [1.9, 9], [1.8, 11.5]] },
  { apple: [8.5, 4], goal: [8.4, 14.5], ropes: [[5, 3]], stars: [[5, 6.64], [1.9, 4.9], [8.4, 9.5]] },
  { apple: [2.5, 4], goal: [8.3, 14.5], ropes: [[2.5, 2], [5.5, 3, 4.6]], stars: [[2.5, 5.6], [5.5, 7.6], [8.2, 10]] },
  { apple: [2, 4], goal: [6.5, 14.5], ropes: [[2, 2]], buds: [[3.6, 8.2, 2]], stars: [[2, 5.8], [3.6, 10.2], [5.6, 10]] },
  { apple: [2.5, 13], goal: [2.5, 2.6], ropes: [[2.5, 11]], bubbles: [[2.5, 13]], stars: [[2.5, 7.5], [2.5, 6], [2.5, 4.5]] },
  { hint: 'pop', apple: [5, 6], goal: [5, 14.5], ropes: [[5, 4]], bubbles: [[5, 9.5]], stars: [[5, 7.8], [5, 3], [5, 12]] },
  { apple: [4.5, 5.5], goal: [8.3, 14.5], ropes: [[2.5, 2.5], [6.5, 2.5]], thorns: [[4.5, 10, 0, 1.4]], stars: [[6.5, 6.2], [8.4, 9], [8.3, 12]] },
  ],
  // the evening: blowers, stars that do not wait
  [
  { hint: 'puff', apple: [5, 7.5], goal: [5, 14.5], ropes: [[5, 3.5]], blowers: [[2.4, 7.5, 0]], stars: [[6.8, 7.1], [7.9, 6.2], [5, 11]] },
  { apple: [5.75, 6], goal: [5.7, 14.5], ropes: [[3.5, 3], [8, 3]], stars: [[1.4, 6.2, 2.2], [3.5, 6.8], [5.7, 10.5]] },
  { apple: [2, 12.5], goal: [7.5, 14.5], ropes: [[2, 14.5]], bubbles: [[2, 12.5]], blowers: [[0.7, 8, 0]], stars: [[2, 10], [4.5, 6.5], [7.5, 11]] },
  { apple: [2, 3.5], goal: [8, 14.8], ropes: [[2, 1.8]], blowers: [[0.7, 6.5, 0]], buds: [[5.2, 10.3, 2.2]], stars: [[2, 5], [5.2, 12.5], [7.3, 10.8]] },
  { apple: [5, 13], goal: [8, 3.2], ropes: [[5, 15]], bubbles: [[5, 13]], thorns: [[4.3, 5.5, 0, 2.2]], blowers: [[1.5, 9.5, 0]], stars: [[5, 11], [7, 8], [8.2, 5.5]] },
  { apple: [1.5, 3], goal: [8, 14.8], ropes: [[1.5, 1.5]], buds: [[3.4, 7, 2.1], [6.6, 10.4, 2.1]], stars: [[1.5, 5], [3.4, 9.1], [6.6, 12.5]] },
  { apple: [5, 9], goal: [8.3, 14], ropes: [[5, 2]], blowers: [[0.8, 9, 0]], stars: [[6.8, 8.75], [3.4, 8.8], [7.6, 11]] },
  { apple: [8, 13], goal: [2, 14.5], ropes: [[8, 15]], bubbles: [[8, 13]], blowers: [[9.3, 6, 180]], thorns: [[5, 11, 90, 2.5]], stars: [[8, 9], [5, 4.6], [2.4, 9]] },
  ],
  // the night: mushrooms
  [
  { apple: [2.5, 4], goal: [7.4, 7], ropes: [[2.5, 2]], shrooms: [[2.5, 13, 10]], stars: [[2.5, 8], [4.5, 9.5], [5.6, 7.4]] },
  { apple: [2, 3], goal: [4.8, 14.8], ropes: [[2, 1.5]], shrooms: [[2, 10, 8], [7.5, 12, -10]], stars: [[4.6, 5.1], [6.3, 6.6], [5.2, 11.5]] },
  { apple: [8, 4.6], goal: [5.8, 8.8], ropes: [[5, 3]], shrooms: [[2.3, 12.5, 12, 1.5]], stars: [[5, 6.1], [2.3, 5.3], [2.4, 9]] },
  { apple: [6, 3], goal: [2.2, 14.8], ropes: [[6, 1.5]], shrooms: [[6, 10, -12]], bubbles: [[4, 6.5]], thorns: [[3.2, 2.2, 0, 1.3]], stars: [[6, 7], [2.4, 4.6], [2.2, 11]] },
  { apple: [2, 3], goal: [8, 14.8], ropes: [[2, 1.5]], shrooms: [[2, 12.5, 12]], buds: [[6.5, 7, 2]], stars: [[2, 8], [4.5, 9], [6.5, 9]] },
  { apple: [2, 3], goal: [8, 6.5], ropes: [[2, 1.5]], shrooms: [[2.2, 13, 5]], blowers: [[0.8, 7, 0]], stars: [[2, 6], [2.6, 10], [5.5, 6.3]] },
  { apple: [5, 4], goal: [1.8, 8.6], ropes: [[3, 2], [7, 2]], shrooms: [[8.5, 12, -25]], thorns: [[1.8, 5.6, 0, 1.3], [5, 14.5, 0, 1.5]], stars: [[7, 4.8], [8.7, 8], [5, 9.4]] },
  { apple: [5, 12.5], goal: [5, 2.8], ropes: [[5, 14.5]], bubbles: [[5, 12.5]], thorns: [[5, 7, 0, 1.3]], blowers: [[2.2, 9.8, 0], [9, 4.3, 180]], stars: [[5, 10.6], [7.3, 7.5], [7.6, 5.4]] },
  ],
  // the dusk: burrows
  [
    { apple: [3, 5], goal: [7, 14.5], ropes: [[3, 3]], burrows: [[3, 10.5, 7, 4]], stars: [[3, 7.8], [7, 7], [7, 10.5]] },
    { apple: [6.5, 6], goal: [5.9, 14.5], ropes: [[4, 3], [9, 3]], burrows: [[1.75, 6.25, 7.5, 8.5]], stars: [[4, 6.9], [6.5, 10.5], [6.2, 12.2]] },
    { apple: [2.5, 13], goal: [7.5, 3.2], ropes: [[2.5, 14.8]], bubbles: [[2.5, 13]], burrows: [[2.5, 5, 7.5, 10.5]], stars: [[2.5, 9], [7.5, 8], [7.5, 5.8]] },
  ],
  // the sky: the weathercock
  [
    { hint: 'flip', apple: [5, 11], goal: [5, 2.8], ropes: [[5, 9]], flip: [8.5, 11], stars: [[5, 7.6], [5, 6], [5, 4.6]] },
    { apple: [5, 9], goal: [5, 14.5], ropes: [[5, 7]], flip: [8.7, 13], stars: [[5, 4.5], [5, 2.6], [5, 11.5]] },
  ],
  // all together: no levels made by hand (tools/gen.mjs chooses them)
  [],
];
