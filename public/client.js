// The page: screens and input; the rules are in core.js, the drawing in view.js. The shell (window, canvas, sound,
// saving, updates, languages, settings) comes from kit/.
//
// A swipe over the field cuts every vine it crosses; a tap pops the bubble around the apple or makes a blower puff.
// A lost apple starts the level again by itself after a moment, and the button in the corner does it at once.
// Levels open one after another inside a chapter; a chapter opens for the stars collected so far (levels.js).
import { IN_HUB } from './lang.js';   // first: it puts the words into the page
import { initNav, toHub } from './hubnav.js';
import { VERSION } from './version.js';
import { t } from './kit/i18n.js';
import { initShell, makeCanvas, loop, view as win } from './kit/shell.js';
import { initAudio } from './kit/audio.js';
import { load, save, loadSettings } from './kit/store.js';
import { initUpdate, home as updateHome } from './kit/update.js';
import { addIcons, icon } from './kit/icons.js';
import { $, on, langSheet, settingsSheet, anySheetOpen, versionLabel } from './kit/ui.js';
import { perfStrip } from './kit/perf.js';
import { Game, act } from './core.js';
import { LEVELS, WAYS, MENU, CHAPTER, NEED, chapterOf } from './levels.js';
import { createView, THEMES } from './view.js';
import { sfx } from './sounds.js';

addIcons();
const SET_KEY = 'snip.settings', SAVE_KEY = 'snip.progress', OLD_KEY = 'snip.save';   // OLD_KEY: versions 0.1.x, read once
const settings = loadSettings(SET_KEY, { vol: 0.6, music: 0.4, haptic: true });
// stars: the best result of each level, −1 until it is done; at: the level the play button opens
// open: chapters opened by an older version's rules, which stay open
const progress = { stars: [], at: 0, open: [], ...(load(SAVE_KEY, 1, null) || moved(load(OLD_KEY, 1, null)) || {}) };
// A save from the versions with three chapters of 8 levels: each level keeps its stars at its new number, and a
// chapter that was open then (12 and 30 stars) stays open. It lives under its own key, which this version never
// writes: a page of the old version still open somewhere cannot write over the new save.
function moved(old) {
  if (!old || !Array.isArray(old.stars)) return null;
  const stars = [], to = (i) => Math.floor(i / 8) * CHAPTER + (i % 8);
  old.stars.forEach((n, i) => { if (typeof n === 'number' && n >= 0 && i < 24) stars[to(i)] = n; });
  for (let i = 0; i < stars.length; i++) if (stars[i] === undefined) stars[i] = -1;
  const sum = stars.reduce((n, v) => n + Math.max(0, v), 0);
  return { stars, at: Math.min(LEVELS.length - 1, to(Math.min(23, old.at | 0))), open: [1, 2].filter((ch) => sum >= [0, 12, 30][ch]) };
}
const saveSettings = () => save(SET_KEY, settings);
const saveProgress = () => save(SAVE_KEY, progress);
initAudio(settings);
const query = new URLSearchParams(location.search);
const bot = query.has('bot');
const RETRY = 1.0, WIN_CARD = 1.5;   // seconds from the end of a level to its restart, or to the card
const SLICE_PX = 12;                 // a touch cuts once it has moved this far
const TAP_PX = 36, TAP_MS = 450;     // a touch shorter than these, that cut nothing, is a tap
const TOUCH_REACH = 0.1, TAP_REACH = 1.1;   // units around a bubble or a blower: at touch-down, and for a tap

const starsOf = (i) => progress.stars[i] ?? -1;
const total = () => LEVELS.reduce((n, _, i) => n + Math.max(0, starsOf(i)), 0);
// a chapter opens for the stars collected, and stays open once something in it is done
const chapterOpen = (ch) => query.has('all') || total() >= (NEED[ch] ?? 0) || progress.open.includes(ch) || LEVELS.some((_, i) => chapterOf(i) === ch && starsOf(i) >= 0);
const levelOpen = (i) => chapterOpen(chapterOf(i)) && (query.has('all') || i % CHAPTER === 0 || starsOf(i - 1) >= 0);
// the first open level that is not done yet, or the last one played
function nextLevel() {
  for (let i = 0; i < LEVELS.length; i++) if (starsOf(i) < 0) return levelOpen(i) ? i : Math.min(progress.at, LEVELS.length - 1);
  return Math.min(progress.at, LEVELS.length - 1);
}

// ---------- the game ----------
// home; levels: the list; play; pause; end: the level is over, a restart or the card is coming; win: the card
let mode = 'home', index = 0, game = new Game(MENU), time = 0, endAt = 0, shownStars = -1, botAt = 0, wasNear = false;
let swipe = null;   // the finger on the field: { id, x, y (world), px, py (screen), moved }

// ---------- screen ----------
let c = null;
const view = createView(), L = view.L;
const theme = () => chapterOf(index) % THEMES.length;
function resize() {
  c = makeCanvas(document.body, c);
  view.layout(c, win, theme());
}
// a chapter's colours for the buttons and words in el
function tint(el, T) { for (const [k, v] of [['--sheet', T.page], ['--tone', T.ink], ['--flat', T.flat], ['--tile', T.tile]]) el.style.setProperty(k, v); }
function retheme() {
  view.layout(c, win, theme());
  const T = THEMES[theme()];
  tint(document.documentElement, T);
  document.documentElement.style.setProperty('--bg', T.page);
  document.documentElement.style.setProperty('--title', T.title);
  document.querySelector('meta[name="theme-color"]').content = T.page;
}
initShell({ resize });

const perf = perfStrip();
function setStars(host, n) { [...host.children].forEach((s, i) => s.classList.toggle('on', i < n)); }
function hud() {
  if (game.got !== shownStars) { shownStars = game.got; setStars($('hudStars'), game.got); }
}
function events() {
  for (const e of game.events) {
    view.onEvent(e, time, game);
    if (e.type === 'star') sfx.star(e.n);
    else if (e.type === 'eat') { sfx.eat(); sfx.win(game.got); finish(); }
    else if (e.type === 'out') sfx.lost();
    else if (e.type === 'thorn') { sfx.thorn(); sfx.lost(); }
    else if (sfx[e.type]) sfx[e.type]();
    if (e.type === 'eat' || e.type === 'out' || e.type === 'thorn') { mode = 'end'; endAt = time; swipe = null; view.liftTrace(); }
  }
  game.events.length = 0;
}
// the level is done: its stars go into the save if they beat the old result
function finish() {
  if (game.got > starsOf(index)) progress.stars[index] = game.got;
  for (let i = 0; i < index; i++) if (progress.stars[i] === undefined) progress.stars[i] = -1;
  progress.at = Math.min(LEVELS.length - 1, index + 1);
  saveProgress();
}
// ?bot: the level's solution, move by move
function botMoves() {
  const s = WAYS[index] || [];
  while (botAt < s.length && s[botAt][0] <= game.t + 1e-9) act(game, s[botAt++][1]);
}
const hintOf = () => {
  const h = LEVELS[index].hint;
  if (!h || starsOf(index) >= 0 || mode !== 'play' || game.moves > 0 || swipe) return null;
  return h === 'pop' && !game.apple.bubble ? null : h;
};
loop((dt, now) => {
  const t0 = performance.now();
  time += dt;
  if (mode === 'play' || mode === 'end') {
    game.advance(dt, bot && mode === 'play' ? botMoves : null);
    events();
    hud();
    const g = game.level.goal, near = game.state === 'play' && Math.hypot(game.apple.x - g.x, game.apple.y - g.y) < 2.6;
    if (near && !wasNear) sfx.near();
    wasNear = near;
    if (view.takeMiss()) sfx.miss();
    if (mode === 'end') {
      if (game.state === 'lost' && time - endAt > RETRY) start(index);
      else if (game.state === 'won' && time - endAt > WIN_CARD) showWin();
    }
  }
  view.draw(c, game, { time, dt, hint: hintOf() });
  if (perf) { perf.draw(c.ctx, c.W, c.H, c.dpr, 'v' + VERSION); perf.frame(now, performance.now() - t0); }
});

// ---------- input ----------
document.addEventListener('pointerdown', (e) => {
  if (mode !== 'play' || swipe || e.target !== c.cv || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const [x, y] = view.toWorld(e.clientX, e.clientY);
  // a finger right on the bubble or a blower acts at once, without waiting for it to lift
  const hit = game.tap(x, y, TOUCH_REACH) !== null;
  swipe = { id: e.pointerId, x, y, x0: x, y0: y, px: e.clientX, py: e.clientY, moved: 0, at: performance.now(), used: hit };
  view.trace(e.clientX, e.clientY, time);
});
document.addEventListener('pointermove', (e) => {
  if (!swipe || swipe.id !== e.pointerId || mode !== 'play') return;
  // every piece of the finger's way since the last frame, so a quick swipe misses nothing
  for (const p of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
    const [x, y] = view.toWorld(p.clientX, p.clientY);
    swipe.moved += Math.hypot(p.clientX - swipe.px, p.clientY - swipe.py);
    if (swipe.moved > SLICE_PX && game.slice(swipe.x, swipe.y, x, y)) swipe.used = true;
    swipe.x = x; swipe.y = y; swipe.px = p.clientX; swipe.py = p.clientY;
    view.trace(p.clientX, p.clientY, time);
  }
});
// A touch that did nothing yet, was short and did not go far is a tap: it reaches further than the touch-down did,
// from where the finger came down or from where it lifted (a finger chasing a flying bubble slides a little).
function lift(e, tap) {
  if (!swipe || swipe.id !== e.pointerId) return;
  if (tap && mode === 'play' && !swipe.used && swipe.moved <= TAP_PX && performance.now() - swipe.at < TAP_MS) {
    if (game.tap(swipe.x, swipe.y, TAP_REACH) === null) game.tap(swipe.x0, swipe.y0, TAP_REACH);
  }
  swipe = null;
  view.liftTrace();
}
document.addEventListener('pointerup', (e) => lift(e, true));
document.addEventListener('pointercancel', (e) => lift(e, false));
document.addEventListener('keydown', (e) => {
  if (anySheetOpen() || e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') { if (mode === 'play') pause(); else if (mode === 'pause') resume(); else if (mode === 'levels') showHome(); }
  else if (e.code === 'KeyR') { if (mode === 'play' || mode === 'end') start(index); }
  else if (e.code === 'Space' || e.code === 'Enter') {
    if (document.activeElement?.tagName === 'BUTTON') return;   // the button takes it
    if (mode === 'home') start(nextLevel()); else if (mode === 'win') next(); else if (mode === 'pause') resume();
  }
});

// ---------- screens ----------
const screens = ['home', 'levels', 'pause', 'win'];
function show(id) { for (const s of screens) $(s).hidden = s !== id; $('hud').hidden = id === 'home' || id === 'levels'; }
function showHome() {
  mode = 'home'; swipe = null;
  // behind the menu: the next level, waiting
  index = nextLevel(); game = new Game(MENU); view.clear(); retheme();
  show('home');
  $('starsN').textContent = `${total()}/${LEVELS.length * 3}`;
  updateHome();
}
function start(i) {
  index = i; progress.at = i;
  game = new Game(LEVELS[i]);
  mode = 'play'; swipe = null; shownStars = -1; botAt = 0; wasNear = false;
  view.clear(); retheme();
  $('levelN').textContent = String(i + 1);
  hud();
  show(null);
}
function showWin() {
  mode = 'win';
  setStars($('winStars'), 0);
  show('win');
  requestAnimationFrame(() => setStars($('winStars'), game.got));
  const last = index + 1 >= LEVELS.length;
  $('btnNext').hidden = last || !levelOpen(index + 1);
}
function next() { if (index + 1 < LEVELS.length && levelOpen(index + 1)) start(index + 1); else showLevels(); }
function pause() {
  if (mode !== 'play') return;
  mode = 'pause'; swipe = null; view.liftTrace(); show('pause');
}
function resume() { mode = 'play'; show(null); }
const star3 = (n) => `<span class="stars3">${[0, 1, 2].map((k) => `<svg${k < n ? ' class="on"' : ''}><use href="#i-star"/></svg>`).join('')}</span>`;
function showLevels() {
  mode = 'levels'; swipe = null;
  const first = nextLevel(), host = $('chapters');
  host.textContent = '';
  for (let ch = 0; ch * CHAPTER < LEVELS.length; ch++) {
    const open = chapterOpen(ch), box = document.createElement('div');
    box.className = 'chap' + (open ? '' : ' shut');
    tint(box, THEMES[ch % THEMES.length]);
    box.innerHTML = `<span class="chip num need">${icon('lock')}${icon('star').replace('<svg', '<svg class="star"')}<span>${NEED[ch] ?? 0}</span></span><div class="grid"></div>`;
    for (let i = ch * CHAPTER; i < Math.min(LEVELS.length, (ch + 1) * CHAPTER); i++) {
      const b = document.createElement('button'), ok = levelOpen(i);
      b.className = 'lv' + (i === first && ok ? ' next' : '');
      b.disabled = !ok;
      b.dataset.level = String(i + 1);
      b.setAttribute('aria-label', String(i + 1));
      b.innerHTML = ok ? `<span class="num">${i + 1}</span>${star3(Math.max(0, starsOf(i)))}` : icon('lock').replace('<svg', '<svg class="lock"');
      b.addEventListener('click', () => { sfx.tap(); start(i); });
      box.lastChild.append(b);
    }
    host.append(box);
  }
  $('levelsStars').textContent = `${total()}/${LEVELS.length * 3}`;
  show('levels');
  host.querySelector('.lv.next')?.scrollIntoView({ block: 'center' });
}
on('btnPlay', () => start(nextLevel()));
on('btnLevels', showLevels);
on('btnLevelsBack', showHome);
on('btnPause', pause);
on('btnRetry', () => { if (mode === 'play' || mode === 'end') start(index); });
on('btnResume', resume);
on('btnHome', showHome);
on('btnPauseLevels', showLevels);
on('btnNext', next);
on('btnWinLevels', showLevels);
on('btnWinAgain', () => start(index));
const langs = langSheet({ beforeReload: saveProgress });
const sets = settingsSheet(settings, { save: saveSettings, preview: sfx.tap });
on('btnLang', () => langs.open());
$('btnHub').hidden = !IN_HUB;   // a button back to the hub when opened inside it
$('btnHub').addEventListener('click', (e) => { e.preventDefault(); toHub(); });
// the phone's "back": in a level — the pause, in the list — the home screen, on the home screen — out to the hub
initNav({ inside: () => mode !== 'home', back: () => { if (mode === 'play') pause(); else if (mode === 'levels' || mode === 'win') showHome(); } });
on('btnSet', () => sets.open());
on('btnPauseSet', () => sets.open());
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play' && !bot) pause(); });
addEventListener('pagehide', saveProgress);
initUpdate({ button: $('btnUpdate'), idle: () => (mode === 'home' || mode === 'levels') && !anySheetOpen() });
versionLabel($('home'), VERSION);
document.title = t('app.name');
showHome();
window.__snip = { get mode() { return mode; }, get game() { return game; }, get index() { return index; }, progress, L, view, start };   // for the browser checks
