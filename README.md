# Snip (snip-game)

Cut the vines, feed the hedgehog: no ads, works offline.

A physics puzzle for the family: an apple hangs on vines, a hedgehog waits for it. A swipe cuts a vine; the apple
swings, falls, floats and bounces, and has to reach the hedgehog — with the three stars of the level, if you can.
120 levels in five chapters of 24, each bringing something new:

- the first sheet, green (1–24): vines, a loose vine, a bud that throws a vine when the apple comes near, bubbles (tap to pop),
  thorns;
- sand (25–48): blowers (tap for a puff of wind), stars that stay only a few seconds;
- sky blue (49–72): mushrooms that bounce the apple;
- the evening, dark blue (73–96): burrows — in at one hole, out of the other at the same speed, the vines stay behind;
- the night, plum (97–120): the weathercock — a tap turns the pull of the earth over, the apple falls up and a bubble
  sinks, until the next tap.

A chapter starts with the hand-made levels that show its new thing where it cannot go wrong; the rest are built
by `tools/gen.mjs`, and the whole chapter goes from easy to hard on a curve of difficulty with a breather now and then
(see Levels). Levels open one after another inside a chapter; a chapter opens for the
stars collected so far (40, 85, 130, 175) and stays open once something in it is done. A lost apple starts the level
again by itself, the button in the corner does it at once. The hedgehog watches the apple, leans to it, jumps for
one that flies by and is sad when it misses. There are no words in a level: a hand shows a new move.

The look is calm cut paper: one plain sheet per chapter, light ones first and dark ones for the last two, things of one
to three plain shapes with a thin flat shadow. No outlines, no scenery: whatever is on the sheet takes part in the game.

The genre is the one of "cut the rope" games; the hedgehog, the look, the levels and the code are this game's own.

## Layout

- `public/` — the game, served as it is (no build step):
  - `core.js` — the rules, with no browser: the apple as one point moved in fixed steps, vines as limits on its
    distance from a peg (so a replay of the same moves always ends the same way), buds, bubbles, blowers,
    mushrooms, thorns, burrows, the weathercock, stars; the links of a vine are only its picture;
  - `hand.js` — the chapters and their hand-made levels (the format is described at its top); `levels-gen.js` —
    the built levels with their ways, written by `tools/gen.mjs`; `levels.js` — all of them in order;
  - `solutions.js` — a way to three stars for every hand-made level, written by `tools/solve.mjs`;
  - `view.js` — the layout and the drawing (the sheet and colours of each chapter, the hedgehog, the apple, the hints);
    `sounds.js` — sounds; `client.js` — screens and input;
  - `hubnav.js` — the phone's "back" inside the games hub; `lang.js` and `lang/<code>.js` — the game's words in 13
    languages; `version.js`, `sw.js` — the version and the offline cache (`tools/release.mjs` writes both);
  - `kit/` — the shell from [game-kit](https://github.com/zxibizz/game-kit): screen and canvas, sound, saving,
    updates, languages, settings. **Not edited here**: change it in game-kit and run `tools/kit-sync.mjs`.
- `server/` — Node 22 without dependencies: static files and `/healthz`.
- `test/` — `node --test test/*.test.js` (XX minutes): `core.test.js` (the rules; every level has three stars, is inside
  the field, is solved by its way and forgives a finger 0.1 s off; in a built level every move is needed),
  `levels.test.js` (how the levels go for a player, see Levels; reads `measures.json`), `kit.test.js` comes from
  game-kit.
- `e2e/play.py` — the game in Chromium (`pwpy e2e/play.py`; `--all` lets the bot play all 120 levels), screenshots
  in `~/tmp/e2e/snip/`.
- `tools/gen.mjs` — builds levels and puts every chapter in order; `tools/measure.mjs` — measures how a level goes for
  model players; `tools/solve.mjs` — the solver for the hand-made ones; `tools/icons.py` — draws the icons with the
  game's own hedgehog.

## Levels

A chapter is 24 levels. Some are hand-made (one line in `public/hand.js`, `HAND`, a list per chapter), the others are
built by `tools/gen.mjs`; the generator also puts the whole chapter in order and writes it to `public/levels-gen.js`
(each place is either `{ hand: k }`, the k-th hand-made level, or a built level with its way). A hand-made level that
does not fit the curve is simply left out. `public/levels.js` joins them into `LEVELS` and `WAYS`.

**How a level is built.** From its own playthrough: an apple on its vines, then a few times either a move or a thing put
exactly where the apple is about to be, the hedgehog where the apple ends up and the stars on the way. So every built
level has a way to three stars and uses everything in it. A candidate is kept only if the apple stays on the screen, every
move has room for a finger (a window of `window` seconds early or late, the moves after it moving with it: 0.2 s at
least, a little more in the first chapter), no move can be left out, and cutting everything at once or waiting does not
win. Seeds are fixed: the same code gives the same levels. **A change of the physics (`core.js`) or of the hand-made
levels needs `node tools/solve.mjs`, then `node tools/gen.mjs`, then `node tools/measure.mjs --write`.**

**How a level is measured.** `tools/measure.mjs` plays every level with model players instead of counting moves. A
random tapper shows whether a level plays itself (`luck`: the share of its games that win; `lazy`: cutting every vine at
once wins). Forty learners start with no plan, think up a dozen changes to it before every try and play the best one,
with a finger 0.05 s off; they try again until they win and until they win with all three stars. `hard` is how many
tries that takes them (a geometric mean over the learners, in powers of two: 0 is a win at the first try, 1 is two
tries, 3 is eight; the tries up to the first win count 0.6, up to all three stars 0.4). Other numbers: `never`, the
share of learners that give up; `least`, the fewest moves a tenth of them win with; `own`, the share of wins in which
the chapter's new thing worked; `aim` / `aimWin`, how often the level's way still gets the stars / the win when each move is
0.1 s off; `time` and `wait`, how long the way takes and its longest stretch with nothing happening. A level has a "vice"
(`vices()` in `tools/gen.mjs`) when a number is past its threshold: it plays itself, it needs a hair's breadth aim, it
takes too long, it makes learners give up. The thresholds are `THRESHOLDS` at the top of `tools/gen.mjs`.

**The order.** `hard` follows a curve, `CURVE` in `tools/gen.mjs`: a value at the first and the last place of every
chapter, a straight line between (the first chapter's first places are easier still, one move each). A level may be
`TOLERANCE` off its place. Every sixth place is a breather, a little lower than the line. A chapter starts easier than
the one before ends, but harder than that one began. The hand-made levels with a hint, and the first one of every
chapter, come first (they bring a thing in; nothing of it is seen before); a chapter's new thing must work in the wins
of at least `ownLevels` of its levels; two levels with the same start and the same moves do not stand close together
(`SAME_GAP`, `SAME_MOST`).

**The tests.** The numbers of all 120 levels, in the order of the game, are in `test/measures.json`, with a fingerprint
of `core.js` and of every level with its way. `test/levels.test.js` checks the vices, the curve, the breathers, the
chapters' starts, the new things, the same-levels rule and the places of the introductions against it; then it measures
the cheap numbers of every level again and all the numbers of ten of them, and fails if the file says something else.
When the fingerprint does not fit — after a change of `core.js`, of a level or of the order — the test fails and names
the command:

```sh
node tools/solve.mjs                  # the ways of the hand-made levels (public/solutions.js)
node tools/gen.mjs                    # builds and orders the chapters (XX minutes), or `node tools/gen.mjs 4`
node tools/measure.mjs --write        # test/measures.json, XX minutes on 3 processes (JOBS=3 by default)
node tools/measure.mjs 46 47          # only these levels, as a table (nothing is written)
node --test test/*.test.js            # XX minutes
```

Both `solve.mjs` and `measure.mjs` measure how much room a finger has: `window` (`room` in `measure.mjs`) as above;
`slack` is the share of replays that still get everything when every move is up to 0.1 s off. The tests ask for a window
of 0.2 s in every level (0.26 s in the first chapter): a way that exists is not yet a way a person can take.

A new chapter is a list in `HAND`, a line in `CHAPTERS` and in `CURVE` of `tools/gen.mjs`, a number in `NEED`, a sheet in
`THEMES` (`view.js`); chapters are only added at the end, because the saved stars are kept by a level's number.

In the browser `?all` opens every level, `?bot` plays the ways.

## Develop

```sh
npm start                      # http://localhost:8080
node --test test/*.test.js
node tools/release.mjs --assets   # after adding or removing a file in public/
```

## Release

Every change in `public/` needs a new version, or devices stay on the old one:

```sh
node tools/release.mjs X.Y.Z   # version.js, sw.js, package.json and the offline file list
git commit -am "release: X.Y.Z" && git tag vX.Y.Z && git push origin main vX.Y.Z
```

The tag builds `ghcr.io/zxibizz/snip-game:X.Y.Z` (GitHub Actions, after the tests).

## game-kit

`kit.lock.json` records the version of game-kit and the hashes of its files. To move to another version:

```sh
node tools/kit-sync.mjs ../game-kit --ref vX.Y.Z
node --test test/*.test.js && node tools/release.mjs <next version>
```
