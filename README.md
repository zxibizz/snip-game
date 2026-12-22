# Snip (snip-game)

Cut the vines, feed the hedgehog: no ads, works offline.

A physics puzzle for the family: an apple hangs on vines, a hedgehog waits for it. A swipe cuts a vine; the apple
swings, falls, floats and bounces, and has to reach the hedgehog — with the three stars of the level, if you can.
Five chapters of 24 levels, each bringing something new, and a sixth where all of it works together:

- the first sheet, green (1–24): vines, a loose vine, a bud that throws a vine when the apple comes near, bubbles (tap to pop),
  thorns;
- sand (25–48): blowers (tap for a puff of wind), stars that stay only a few seconds;
- sky blue (49–72): mushrooms that bounce the apple;
- the evening, dark blue (73–96): burrows — in at one hole, out of the other at the same speed, the vines stay behind;
- the night, plum (97–120): the weathercock — a tap turns the pull of the earth over, the apple falls up and a bubble
  sinks, until the next tap;
- the late evening, deep green (121–144): nothing new, the things of all the chapters together. It has as many levels as
  there are good ones, 8 to 24; now it is full.

The chapters 2 to 5 start with the hand-made levels that show the new thing where it cannot go wrong, the first one with
levels of its own (see The start); most of the rest were
thought up by AI, a few are built by `tools/gen.mjs`, and the whole chapter goes from easy to hard on a curve of
difficulty with a breather now and then (see Levels). Levels open one after another inside a chapter; a chapter opens for the
stars collected so far (40, 85, 130, 175, 220) and stays open once something in it is done. A lost apple starts the level
again by itself, the button in the corner does it at once. The hedgehog watches the apple, leans to it, jumps for
one that flies by and is sad when it misses. There are no words in a level: a hand shows a new move.

The look is calm cut paper: one plain sheet per chapter, light ones first and dark ones from the fourth on, things of one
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
- `test/` — `node --test test/*.test.js` (well under a minute): `core.test.js` (the rules; every level has three stars, is inside
  the field, is solved by its way and forgives a finger 0.1 s off; in a built level every move is needed),
  `levels.test.js` (how the levels go for a player, see Levels; reads `measures.json`), `rules.test.js` (the rules of the order), `kit.test.js` comes from
  game-kit.
- `e2e/play.py` — the game in Chromium (`pwpy e2e/play.py`; `--all` lets the bot play all the levels, `--part 1/3` one
  third of the bot's share, to run the parts side by side), screenshots in `~/tmp/e2e/snip/`.
- `tools/gen.mjs` — builds levels, takes in designed ones and puts every chapter in order; `tools/measure.mjs` — measures how a level goes for
  model players; `tools/solve.mjs` — the solver for the hand-made ones; `tools/icons.py` — draws the icons with the
  game's own hedgehog.

## Levels

A chapter is 24 levels of three kinds (the sixth: 8 to 24, all of them designed):

- **designed** — thought up by AI, each around one idea, and checked by the measurer before it is taken in; kept in
  `tools/designed.json` (chapter, idea, level, way). Most of the game.
- **hand-made** — one line in `public/hand.js` (`HAND`, a list per chapter): they bring the new things in.
- **built** — by `tools/gen.mjs` from its own playthrough; they fill the places the others do not fit.

`tools/gen.mjs` puts every chapter in order and writes it to `public/levels-gen.js` (each place is `{ hand: k }`, the k-th
hand-made level, or a designed or built level with its way). A level that does not fit the curve is simply left out.
`public/levels.js` joins them into `LEVELS` and `WAYS`.

**What every level holds.** The way brings all three stars and every move has room for a finger (a window of `window`
seconds early or late, the moves after it moving with it). Nothing lies on anything else at the start (`crowd()`): stars,
the hedgehog, holes, blowers, bubbles, thorns and mushrooms keep apart, a vine's peg is off the apple; only what is meant
to overlaps (the bubble around the apple, a star on a vine, what is within a bud's reach). In a designed or built level
the apple stays on the screen and no move can be left out; built ones are also not won by cutting everything at once or
by waiting.

**How a level is built.** An apple on its vines, then a few times either a move or a thing put exactly where the apple is
about to be, the hedgehog where the apple ends up and the stars on the way. So every built level has a way to three stars
and uses everything in it.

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

**How deep a level is.** The learners tap nearly at random, so a level can be hard for them and plain for a person who
sees the plan. `tools/depth.mjs` adds what they miss. `depth` is the fewest moves a level can be won with (won, not all
stars): a search through the game, every possible move every 0.1 s, near states taken for one, and only wins that leave
every move 0.2 s of room. The search stops after a number of steps, not seconds; when it stops early `deepest` is more than
`depth`, and `depth` is only the least it can be. `bypass` is the number of moves of such a win without the chapter's new
thing (0: there is none). `plain` / `plainFull` are the shares of wins / of three stars of a player who touches every
thing once at most, when the apple comes to it: high means the plan is in plain sight.

**The score.** `score` is what the order goes by: 0.5 · `hard` + 0.25 · t + 0.5 · (`depth` − 1), where t = −log2 of
0.6 · `plain` + 0.4 · `plainFull` (not under 0.02). `hard` stays in the tables. Three vices come from the depth: `shallow` (fewer
moves than `LEAST_DEPTH` asks for at the place, or the search did not find out), `bypass` (chapters 2 to 5: it can be won
without the new thing), `plain` (where three moves or more are asked for, the plain player wins too often). The
introductions are free of them, the breathers of the last two. Levels of four moves and more have wider limits for `never`,
`neverFull` and `time` (`THRESHOLDS.long`). In the chapters 5 and 6 such a level with room in every move and an exact way
(`room` 0.4 and `aim` 0.9 or more) may lose still more learners: `never` and `neverFull` up to 0.8, with five moves up to 0.9
(`THRESHOLDS.roomy`); their giving up measures there how long the plan is, not how tedious the level is.

**The order.** `score` follows a curve, `CURVE` in `tools/gen.mjs`: a value at the first and the last place of every
chapter, a straight line between (the first chapter's levels set by hand are out of it, see The start). A level may be `TOLERANCE` off its
place. Every `REST_EVERY`-th place is a breather, lower than the line. A chapter starts easier than the one before ends,
but harder than that one began. The hand-made levels with a hint, and the first one of every chapter, come first (they
bring a thing in; nothing of it is seen before). A chapter's new thing works in the wins of at least `ownLevels` of its
levels, most of the ones right after the introduction (`OPENING`). Two levels with the same start and the same moves do
not stand close together (`SAME_GAP`, `SAME_MOST`; the first chapter has too few different ones to hold this
everywhere), the same moves are not asked more than `KINDS_MOST` times in a chapter, and two levels in a row do not play
the same trick (`tricks()`). Designed levels go first into the places (`DESIGNED_LEAST`).

**No two levels look alike.** `lookOf()` is the mean distance between the things of two levels, as they are or one of them
mirrored; in the whole game no pair is nearer than `LOOK_LEAST`. The chapters are set one after another, and a level that looks like one
already placed is left out for another; this rule is never loosened. If a place is left with a loosened rule, the end of the
chapter is filled again by trying the candidates in turn (`refill()`). **Nothing is there for nothing** either: a level is not
taken when it is the same without one of its vines, bubbles, buds, mushrooms or burrows (`pointless()`): the apple hangs as it did and the
rest of the way still brings three stars. Only a blower may be there to mislead. Where a level
has a plain win of its own (`win`, below), a thing has to be needed by one of the two, the way or the win. The same picture
moved over the field is not a new level either: `shiftOf()` puts one level on the other in the best way, and under
`SHIFT_LEAST` they are twins (four pairs of the chapters 2 to 6 are older than the rule: `TWINS` in the test).

**The start.** The first five levels decide whether a player comes back, and the player is a child of five or a grown-up. So
winning is easy there, and all three stars are another idea on the same level: the child gets the apple to the hedgehog, the
grown-up sees a star that this did not bring. Such a level of `tools/designed.json` has `win`, the plain win, besides `way`. The
levels with `first` (the place, from 1) stand where that says, places 1 to 12 and 14; between those with two ideas are some
with one, so that no two in a row are won in the same plain way or play the same trick. They are not on the curve and are
free of the depth, `luck` and `lazy` (`pinned` in `vices()`), of nothing else. The first ten hold `START` (`misstart()`): a win of
two moves at most, each with half a second of room and less than three stars (the first level: all three), 0.35 s for the
moves of the way, and `easyOf()` — the share of 200 games of a child, one to three moves at random from a fixed seed, that win
— of 0.9 at place 1, 0.6 at places 2 to 4, 0.35 up to 10. The hands that show the swipe and the pop are on the levels 1 and 3.

**The sixth chapter** has no new thing, so no `bypass`; its own vice is `mixed`: things of at least two of the chapters 2 to
5 (blower, mushroom, burrow, weathercock) have to work on a level's way, in a breather too. It chooses last, from its own
designed levels (`--add FILE 6`) and those of the chapters 3 to 5 that no other chapter took. It is as long as its places can
be filled with no rule loosened, and the curve is stretched over that length; its last level asks five moves (`LAST_DEPTH`) if
there is such a level, else four. `--dry` says which places a longer chapter would leave empty and why each level left over
is not in. With fewer than `LAST_LEAST` levels there is no sixth chapter, and that is not an error.

**The tests.** The numbers of all the levels, in the order of the game, are in `test/measures.json`, with a fingerprint
of the code that measures (`core.js`, `solve.mjs`, `depth.mjs`, `measure.mjs`) and of every level with its way.
`test/rules.test.js` tries the rules on levels that break them. `test/levels.test.js` checks the vices, the curve, the breathers, the
chapters' starts and the rules of the order against it, and asks of the levels themselves that nothing lies on anything,
that they are whole and that a thing is first seen where it is brought in. Then it measures the cheap numbers of every
level again and all the numbers of ten of them, and fails if the file says something else. When the fingerprint does not
fit — after a change of that code, of a level or of the order — the test fails and names the command:

```sh
node tools/solve.mjs                  # the ways of the hand-made levels (public/solutions.js)
node tools/gen.mjs                    # builds what is missing in the pool, orders the chapters, writes levels-gen.js
node tools/gen.mjs --select           # only orders them again from the pool (under a minute); --dry: writes nothing
node tools/gen.mjs 1 --keep --select  # only chapter 1 set again, the others stay letter for letter
node tools/gen.mjs --add new.json 3   # takes designed levels into chapter 3 (see below)
node tools/gen.mjs --rekey OLD        # takes over the numbers of the pool after a change of the code (see below)
node tools/measure.mjs --write        # test/measures.json, about 3 minutes on 3 processes (JOBS=3 by default)
node tools/measure.mjs 46 47          # only these levels, as a table (nothing is written)
node --test test/*.test.js            # about 15 seconds
```

**New designed levels.** `--add` reads a JSON list of `{ "idea", "level", "way" }` (`way`: `[[seconds, move], …]`), and
takes those that are whole, give three stars on their way, are not crowded and have no vice at some place of the chapter; for each of the others it
says why. Then `node tools/gen.mjs` and `node tools/measure.mjs --write`.

**The pool.** The candidates and their numbers are kept outside the repo (`~/tmp/snip/pool`, or `POOL=…`), and the levels
in the repo were chosen from a pool grown over several runs: from an empty one `gen.mjs` builds for a long time and may
give other levels. The numbers are in `numbers/<hash of the code that measures>.jsonl` there, so after a change of that code
the old ones are not used. If the change should not change them, `--rekey OLD` (the old hash) measures 40 levels again and takes
all the numbers over when those are the same; else run `gen.mjs` without `--select`, it measures everything again (hours).
After a change of the physics (`core.js`) start with an empty pool. An empty place is reported with what it waits for, and
nothing is written then. After a change of the hand-made levels: `solve.mjs`, `gen.mjs`, `measure.mjs --write`.

Both `solve.mjs` and `measure.mjs` measure how much room a finger has: `window` (`room` in `measure.mjs`) as above;
`slack` is the share of replays that still get everything when every move is up to 0.1 s off. The tests ask for a window
of 0.2 s in every level (0.26 s in the first chapter): a way that exists is not yet a way a person can take.

A new chapter would go after a full sixth one: a list in `HAND`, a line in `CHAPTERS` and in `CURVE` of `tools/gen.mjs`, a number in `NEED`, a sheet in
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

Do not wait for Flux: get the k8s access together with the GitHub one before the tag, and when the image is built reconcile by the skill `flux-changes` (section on releasing an app).

## game-kit

`kit.lock.json` records the version of game-kit and the hashes of its files. To move to another version:

```sh
node tools/kit-sync.mjs ../game-kit --ref vX.Y.Z
node --test test/*.test.js && node tools/release.mjs <next version>
```
