"""Draws the game's icons with the game's own hedgehog and apple (view.js): pwpy tools/icons.py [game-kit checkout]

The hedgehog looks up at the apple on its vine, on the garden's green, full bleed (the icons are maskable: the
picture keeps inside the middle 80 %, which every launcher shape keeps). Writes public/icons/*.png.
"""
import base64
import pathlib
import sys

KIT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parents[2] / 'game-kit')
sys.path.insert(0, str(KIT / 'e2e'))
from common import serve  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

GAME = pathlib.Path(__file__).resolve().parents[1]
JS = '''async ([size, inner]) => {
  const { paintHog, paintApple } = await import('./view.js');
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, '#bdeeda'); bg.addColorStop(1, '#63c09b');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size);
  const u = (size * inner) / 2, mid = size / 2;
  // the vine and the apple, up and to the right
  const ax = mid + 0.42 * u, ay = mid - 0.5 * u;
  ctx.lineCap = 'round';
  for (const [w, col] of [[0.13, '#2f5d2a'], [0.065, '#cdeb6e']]) { ctx.strokeStyle = col; ctx.lineWidth = w * u; ctx.beginPath(); ctx.moveTo(ax + 0.1 * u, -0.1 * u); ctx.lineTo(ax, ay); ctx.stroke(); }
  ctx.save(); ctx.translate(ax, ay); paintApple(ctx, 0.3 * u); ctx.restore();
  // the hedgehog, mouth open
  ctx.save(); ctx.translate(mid - 0.12 * u, mid + 0.6 * u);
  paintHog(ctx, 0.56 * u, { lx: 0.7, ly: -0.8, open: 0.8, t: 0 });
  ctx.restore();
  return cv.toDataURL('image/png');
}'''

with sync_playwright() as p, serve(GAME) as base:
    page = p.chromium.launch().new_page()
    page.goto(base + '/manifest.webmanifest')   # a page of the origin at its root, for the modules
    for name, size, inner in [('icon-512.png', 512, 0.7), ('icon-192.png', 192, 0.7), ('apple-touch-icon.png', 180, 0.8), ('favicon-64.png', 64, 0.96)]:
        url = page.evaluate(JS, [size, inner])
        (GAME / 'public/icons' / name).write_bytes(base64.b64decode(url.split(',', 1)[1]))
        print(name)
