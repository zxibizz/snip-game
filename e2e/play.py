"""The game in Chromium: pwpy e2e/play.py [game-kit checkout]

- the home screen; play opens level 1 with the hand that shows the swipe;
- a mouse swipe across the vine cuts it: three stars, the hedgehog eats, the card, the result is saved;
- a finger: a swipe cuts, a tap pops the bubble and makes a blower puff; a tap is not a swipe;
- a lost apple starts the level again by itself; the button in the corner does it at once;
- the list of levels: done, next and closed ones, a chapter closed until its stars are there; a save of the first
  versions (three chapters of 8) keeps its stars at the levels' new numbers;
- a burrow and the weathercock work under a finger;
- the bot (?bot) finishes the levels with three stars and no errors: every hand-made one and every fourth of the
  built ones, or all of them with `--all` (a quarter of an hour);
- the field fits phones upright and on their side, a tablet and a desktop.
The shell itself (offline, update, iPhone window, languages) is checked by game-kit's e2e/shell.py.
Screenshots: ~/tmp/e2e/snip/.
"""
import pathlib
import sys

ALL = '--all' in sys.argv
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
KIT = pathlib.Path(ARGS[0] if ARGS else pathlib.Path(__file__).resolve().parents[2] / 'game-kit')
sys.path.insert(0, str(KIT / 'e2e'))
from common import Check, serve, shots, watch_errors  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

GAME = pathlib.Path(__file__).resolve().parents[1]
OUT = shots(GAME)
AT = '''([x, y]) => { const L = __snip.L; return [L.bx + x * L.u, L.by + y * L.u]; }'''   # the screen point of a place in the field
APPLE = '[__snip.game.apple.x, __snip.game.apple.y]'


def main():
    c = Check('snip: play')
    with sync_playwright() as p, serve(GAME) as base:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
        page = ctx.new_page()
        errors = watch_errors(page)
        at = lambda x, y: page.evaluate(AT, [x, y])
        page.goto(base + '/?lang=ru')
        page.wait_for_selector('#home:not([hidden])')
        page.wait_for_timeout(400)
        page.screenshot(path=str(OUT / 'home.png'))
        c.ok(page.inner_text('#starsN').startswith('0/'), 'home: no stars yet')
        page.click('#btnPlay')
        page.wait_for_function('__snip.mode === "play"')
        page.wait_for_timeout(700)
        page.screenshot(path=str(OUT / 'hint.png'))
        c.ok(page.evaluate('__snip.index') == 0 and page.evaluate('__snip.game.ropes.length') == 1, 'play: level 1, the apple on its vine')

        # a click on the vine is not a swipe
        x, y = at(5, 4)
        page.mouse.click(x, y)
        page.wait_for_timeout(100)
        c.ok(page.evaluate('__snip.game.ropes.length') == 1, 'a tap on a vine does not cut it')
        x0, y0 = at(3.5, 4.3)
        x1, y1 = at(6.5, 3.7)
        page.mouse.move(x0, y0)
        page.mouse.down()
        page.mouse.move(x1, y1, steps=6)
        page.wait_for_timeout(60)
        page.screenshot(path=str(OUT / 'cut.png'))
        page.mouse.up()
        c.ok(page.evaluate('__snip.game.ropes.length') == 0, 'a swipe across the vine cuts it')
        page.wait_for_selector('#win:not([hidden])', timeout=8000)
        page.wait_for_timeout(900)
        page.screenshot(path=str(OUT / 'win.png'))
        c.ok(page.evaluate('__snip.game.got') == 3 and page.locator('#winStars svg.on').count() == 3, 'three stars on the card')
        c.ok(page.evaluate('__snip.progress.stars[0]') == 3, 'the result is saved')
        page.click('#btnNext')
        page.wait_for_function('__snip.mode === "play" && __snip.index === 1')
        c.ok(page.inner_text('#levelN') == '2', 'next: level 2')

        # a finger
        cdp = ctx.new_cdp_session(page)
        touch = lambda kind, px=0, py=0: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if kind == 'touchEnd' else [{'x': px, 'y': py}]})

        def swipe(ax, ay, bx, by):
            (sx, sy), (ex, ey) = at(ax, ay), at(bx, by)
            touch('touchStart', sx, sy)
            for i in range(1, 7):
                touch('touchMove', sx + (ex - sx) * i / 6, sy + (ey - sy) * i / 6)
            touch('touchEnd')

        def tap(ax, ay):
            tx, ty = at(ax, ay)
            touch('touchStart', tx, ty)
            touch('touchEnd')

        page.wait_for_timeout(300)
        swipe(7, 3.5, 8.5, 5.5)
        page.wait_for_timeout(100)
        c.ok(page.evaluate('__snip.game.ropes.map((r) => r.id).join()') == 'r0', 'a finger swipe cuts the vine it crosses, not the other')
        # both cut with one swipe, from the start: the apple falls off the field and the level starts again by itself
        page.click('#btnRetry')
        page.wait_for_timeout(450)
        swipe(4.6, 4.4, 8.4, 4.4)
        page.wait_for_function('__snip.game.state === "lost"', timeout=6000)
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / 'lost.png'))
        page.wait_for_function('__snip.mode === "play" && __snip.game.ropes.length === 2', timeout=4000)
        c.ok(page.evaluate('__snip.index') == 1 and page.evaluate('__snip.progress.stars[1]') is None, 'a lost apple starts the level again')
        swipe(7, 3.5, 8.5, 5.5)
        page.wait_for_timeout(150)
        page.click('#btnRetry')
        c.ok(page.evaluate('__snip.game.ropes.length') == 2 and page.evaluate('__snip.game.t') < 0.2, 'the corner button starts it again at once')

        # a bubble and a blower (levels opened for the check)
        page.goto(base + '/?lang=ru&all')
        page.wait_for_selector('#home:not([hidden])')
        page.evaluate('__snip.start(6)')
        page.wait_for_timeout(300)
        swipe(4, 5, 6, 5)
        page.wait_for_function('__snip.game.apple.bubble', timeout=4000)
        page.wait_for_timeout(1200)
        page.screenshot(path=str(OUT / 'bubble.png'))
        # a finger that lands beside the flying bubble and slides a little while it taps
        ax, ay = page.evaluate(APPLE)
        (sx, sy), (ex, ey) = at(ax + 1.4, ay + 0.6), at(ax + 1.1, ay + 0.2)
        touch('touchStart', sx, sy)
        touch('touchMove', (sx + ex) / 2, (sy + ey) / 2)
        touch('touchMove', ex, ey)
        c.ok(page.evaluate('__snip.game.apple.bubble'), 'a finger coming down beside the bubble does not pop it yet')
        touch('touchEnd')
        page.wait_for_timeout(100)
        c.ok(not page.evaluate('__snip.game.apple.bubble'), 'a sloppy tap near the bubble pops it')
        page.evaluate('__snip.start(6)')
        page.wait_for_timeout(300)
        swipe(4, 5, 6, 5)
        page.wait_for_function('__snip.game.apple.bubble', timeout=4000)
        ax, ay = page.evaluate(APPLE)
        tx, ty = at(ax + 0.2, ay + 0.2)
        touch('touchStart', tx, ty)
        c.ok(not page.evaluate('__snip.game.apple.bubble'), 'a finger on the bubble pops it at once, before it lifts')
        touch('touchEnd')
        page.evaluate('__snip.start(24)')
        page.wait_for_timeout(900)
        page.screenshot(path=str(OUT / 'blower.png'))
        tap(1.6, 7.5)
        page.wait_for_timeout(500)
        c.ok(page.evaluate('__snip.game.apple.x') > 5.3 and page.evaluate('__snip.game.ropes.length') == 1, 'a tap on the blower pushes the apple')
        page.click('#btnPause')
        page.wait_for_timeout(250)
        page.screenshot(path=str(OUT / 'pause.png'))
        t0 = page.evaluate('__snip.game.t')
        page.wait_for_timeout(300)
        c.ok(page.evaluate('__snip.mode') == 'pause' and page.evaluate('__snip.game.t') == t0, 'the pause stops the level')
        # the weathercock: a tap turns the fall over and the apple goes up round its peg
        page.evaluate('__snip.start(96)')
        page.wait_for_timeout(900)
        page.screenshot(path=str(OUT / 'weathercock.png'))
        tap(8.5, 11)
        page.wait_for_timeout(900)
        c.ok(page.evaluate('__snip.game.down') == -1 and page.evaluate('__snip.game.apple.y') < 8, 'a tap on the weathercock: the apple falls up')
        # a burrow: in at one hole, out of the other
        page.evaluate('__snip.start(72)')
        page.wait_for_timeout(400)
        swipe(2, 4, 4, 4)
        page.wait_for_function('__snip.mode === "win"', timeout=8000)
        c.ok(page.evaluate('__snip.game.got') == 3, 'through the burrow to the hedgehog, three stars')
        page.screenshot(path=str(OUT / 'burrow.png'))
        ctx.close()

        # the list, with a save of the first versions: level 1 done, old 9 and 10 (the blowers) done too
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
        page = ctx.new_page()
        errors += watch_errors(page)
        page.add_init_script('''if (!localStorage.getItem('snip.save')) localStorage.setItem('snip.save', JSON.stringify({ f: 1, v: { stars: [3, -1, -1, -1, -1, -1, -1, -1, 2, 1], at: 10 } }))''')
        page.goto(base + '/?lang=ru')
        page.wait_for_selector('#home:not([hidden])')
        c.ok(page.evaluate('[__snip.progress.stars[0], __snip.progress.stars[24], __snip.progress.stars[25], __snip.progress.stars[8]]') == [3, 2, 1, -1],
             'an old save: the stars are at the levels\' new numbers')
        c.ok(page.inner_text('#starsN') == '6/360', 'home: 6 of 360 stars')
        page.click('#btnLevels')
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / 'levels.png'), full_page=True)
        lv = lambda n: page.locator(f'.lv[data-level="{n}"]')
        c.ok(lv(1).locator('svg.on').count() == 3 and 'next' in (lv(2).get_attribute('class') or '') and lv(3).is_disabled(), 'the list: level 1 done, 2 next, 3 closed')
        c.ok(not lv(27).is_disabled() and lv(28).is_disabled(), 'a chapter with something done in it stays open: 27 is next there')
        c.ok(lv(49).is_disabled() and page.locator('.chap.shut').count() == 3 and page.locator('.chap').count() == 5, 'the other chapters are closed until their stars are there')
        c.ok(page.evaluate('__snip.progress.open.length') == 0, 'six stars had opened no chapter in the old version either')
        lv(2).click()
        page.wait_for_function('__snip.mode === "play" && __snip.index === 1')
        c.ok(True, 'a level opens from the list')
        page.reload()
        page.wait_for_selector('#home:not([hidden])')
        c.ok(page.evaluate('__snip.progress.stars[24]') == 2 and page.evaluate('localStorage.getItem("snip.progress") !== null'), 'the moved save is kept, under its own key')
        ctx.close()

        # the bot finishes the levels with three stars
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1)
        page = ctx.new_page()
        errors += watch_errors(page)
        page.goto(base + '/?bot&all&lang=ru')
        page.wait_for_selector('#home:not([hidden])')
        n, hand = page.evaluate('import("./levels.js").then((m) => [m.LEVELS.length, m.HAND.map((h) => h.length)])')
        which = [i for i in range(n) if ALL or i % 24 < hand[i // 24] or i % 4 == 3]
        bad = []
        for i in which:
            page.evaluate(f'__snip.start({i})')
            if i % 24 == 23:
                page.wait_for_timeout(1300)
                page.screenshot(path=str(OUT / f'level{i + 1}.png'))
            try:
                page.wait_for_function('__snip.mode === "win"', timeout=22000)
            except Exception:
                bad.append(i + 1)
                continue
            if page.evaluate('__snip.game.got') != 3:
                bad.append(i + 1)
        c.ok(not bad, f'the bot finishes {len(which)} of the {n} levels with three stars (failed: {bad})')
        c.ok(page.evaluate('__snip.progress.stars.reduce((a, b) => a + Math.max(0, b || 0), 0)') == len(which) * 3, f'{len(which) * 3} stars saved')
        page.click('#btnWinLevels')
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / 'levels-done.png'), full_page=True)
        ctx.close()

        # other screens: the field inside the window, under the top row
        for name, w, h in [('small', 320, 568), ('side', 844, 390), ('tablet', 1024, 768), ('tablet-up', 768, 1024), ('desk', 1440, 900)]:
            ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, has_touch=True)
            page = ctx.new_page()
            errors += watch_errors(page)
            page.goto(base + '/?lang=ru&all&bot')
            page.wait_for_selector('#home:not([hidden])')
            page.screenshot(path=str(OUT / f'{name}-home.png'))
            page.evaluate('__snip.start(31)')
            page.wait_for_timeout(1500)
            page.screenshot(path=str(OUT / f'{name}.png'))
            box = page.evaluate('''async () => { const { W, H } = await import('./core.js'); const L = __snip.L, r = document.getElementById('hud').getBoundingClientRect();
              return { l: L.bx, r: L.bx + W * L.u, t: L.by, b: L.by + H * L.u, hud: r.bottom, u: L.u }; }''')
            c.ok(box['l'] >= 0 and box['r'] <= w + 0.5 and box['b'] <= h + 0.5 and box['t'] >= box['hud'] - 1 and box['u'] >= 14,
                 f'{name} {w}×{h}: the field fits ({box["u"]:.1f} px per unit)')
            page.wait_for_function('__snip.mode === "win"', timeout=20000)
            c.ok(page.evaluate('__snip.game.got') == 3, f'{name}: the level plays')
            ctx.close()
        # two swipes one right after the other: the shell's double-tap guard cancels the second touch's end, and
        # Chromium only notes that a synthetic one cannot be cancelled
        errors = [e for e in errors if 'cancel a touchend event' not in e]
        c.ok(not errors, f'no errors in the console: {errors[:3]}')
    c.done()


main()
