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

A chapter starts with a few hand-made levels that show its new thing where it cannot go wrong; the rest are built
by `tools/gen.mjs` and sorted easier first. Levels open one after another inside a chapter; a chapter opens for the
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
- `test/` — `node --test test/*.test.js`: `core.test.js` (the rules; every level has three stars, is inside the
  field, is solved by its way and forgives a finger 0.1 s off; in a built level every move is needed), `kit.test.js`
  comes from game-kit.
- `e2e/play.py` — the game in Chromium (`pwpy e2e/play.py`; `--all` lets the bot play all 120 levels), screenshots
  in `~/tmp/e2e/snip/`.
- `tools/gen.mjs` — builds levels; `tools/solve.mjs` — the solver for the hand-made ones; `tools/icons.py` — draws
  the icons with the game's own hedgehog.

## Levels

A hand-made level is one line in `public/hand.js` (`HAND`, a list per chapter). After adding or changing one:

```sh
node tools/solve.mjs            # finds the way to three stars for every hand-made level, writes public/solutions.js
node tools/solve.mjs 7 28       # only these (numbered through the chapters' hand-made levels)
node tools/solve.mjs --path 7   # the apple's way under the solution, a point every 0.1 s
node tools/gen.mjs              # builds the rest of every chapter anew (a quarter of an hour), or `node tools/gen.mjs 4`
node --test test/*.test.js
```

Both tools measure how much room a finger has. `window` is how many seconds the tightest move of a way may come
early or late in all, the moves after it moving with it (a player times a move by what the apple is doing); `slack`
is the share of replays that still get everything when every move is up to 0.1 s off. The tests ask for a window of
0.2 s in every level (0.26 s in the first chapter). Before 0.2.1 only `slack` was asked for, and levels with a
window of 0.04–0.1 s got through: a way that exists is not yet a way a person can take.

`tools/gen.mjs` builds a level from its own playthrough: an apple on its vines, then a few times either a move or a
thing put exactly where the apple is about to be, the hedgehog where the apple ends up and the stars on the way. So
every built level has a way to three stars and uses everything in it. A candidate is kept only if the apple stays on
the screen, every move has its window, no move can be left out, cutting everything at once or waiting does not
do it, and nothing sits on top of anything; out of some hundreds a chapter takes the most different ones. The seeds
are fixed, so the same code gives the same levels — and **a change of the physics (`core.js`) or of the number of
hand-made levels in a chapter needs `node tools/solve.mjs && node tools/gen.mjs`**. A new chapter is a list in
`HAND`, a line in `CHAPTERS` of `tools/gen.mjs`, a number in `NEED`, a sheet in `THEMES` (`view.js`); chapters are
only added at the end, because the saved stars are kept by a level's number.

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
