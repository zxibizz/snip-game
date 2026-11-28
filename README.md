# Snip (snip-game)

Cut the vines, feed the hedgehog: no ads, works offline.

A physics puzzle for the family: an apple hangs on vines, a hedgehog waits for it. A swipe cuts a vine; the apple
swings, falls, floats and bounces, and has to reach the hedgehog — with the three stars of the level, if you can.
24 levels in three chapters, each bringing something new:

- the garden (1–8): vines, a loose vine, a bud that throws a vine when the apple comes near, bubbles (tap to pop),
  thorns;
- the evening (9–16): blowers (tap for a puff of wind), stars that stay only a few seconds;
- the night (17–24): mushrooms that bounce the apple, and everything together.

Levels open one after another inside a chapter; a chapter opens for the stars collected so far (12 and 30). A lost
apple starts the level again by itself, the button in the corner does it at once. The first level of a new thing
shows a hand making the move; there are no words in a level.

The genre is the one of "cut the rope" games; the hedgehog, the garden, the levels and the code are this game's own.

## Layout

- `public/` — the game, served as it is (no build step):
  - `core.js` — the rules, with no browser: the apple as one point moved in fixed steps, vines as limits on its
    distance from a peg (so a replay of the same moves always ends the same way), buds, bubbles, blowers,
    mushrooms, thorns, stars; the links of a vine are only its picture;
  - `levels.js` — the levels and the chapters (the format is described at its top);
  - `solutions.js` — a way to three stars for every level, written by `tools/solve.mjs`;
  - `view.js` — the layout and the drawing (the garden of each chapter, the hedgehog, the apple, the hints);
    `sounds.js` — sounds; `client.js` — screens and input;
  - `hubnav.js` — the phone's "back" inside the games hub; `lang.js` and `lang/<code>.js` — the game's words in 13
    languages; `version.js`, `sw.js` — the version and the offline cache (`tools/release.mjs` writes both);
  - `kit/` — the shell from [game-kit](https://github.com/zxibizz/game-kit): screen and canvas, sound, saving,
    updates, languages, settings. **Not edited here**: change it in game-kit and run `tools/kit-sync.mjs`.
- `server/` — Node 22 without dependencies: static files and `/healthz`.
- `test/` — `node --test test/*.test.js`: `core.test.js` (the rules; every level has three stars, is inside the
  field, is solved by its solution and forgives a finger 0.1 s off), `kit.test.js` comes from game-kit.
- `e2e/play.py` — the game in Chromium (`pwpy e2e/play.py`), screenshots in `~/tmp/e2e/snip/`.
- `tools/solve.mjs` — the solver; `tools/icons.py` — draws the icons with the game's own hedgehog.

## Levels

A level is one line in `public/levels.js`. After adding or changing one:

```sh
node tools/solve.mjs            # finds the way to three stars for every level, writes public/solutions.js
node tools/solve.mjs 7 12       # only these levels
node tools/solve.mjs --path 7   # the apple's way under the solution, a point every 0.1 s
node --test test/*.test.js
```

The solver prints `slack` for each level: the share of replays that still get everything when every move is up to
0.1 s early or late. The tests ask for 75 % in the first chapter and 40 % after it. A change of the physics
(`core.js`) needs all levels solved again. In the browser `?all` opens every level, `?bot` plays the solutions.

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
