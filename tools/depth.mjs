// How deep a level is, for tools/measure.mjs: the fewest moves it can be won with, whether it can be won without the new
// thing of its chapter, and how it goes for a player who sees the plan.
//
// The search (`depth`, `bypass`) goes through the game by the number of moves made: from every state the apple is let go on
// with no more moves, and at every SLOT every move that is possible (movesOf) starts a new state. Near states (the same vines,
// bubble, wind and pull; the apple in the same cell of place and speed) are taken for one, a puff the apple never feels is
// not tried. A win counts when a hand can do it: every move has ROOM seconds of room, the moves after it moving with it.
// The search stops after a number of steps of the game, not of seconds, so the numbers do not depend on the machine.
import { Game, act, movesOf, DT, W, H, PUFF_RANGE, PUFF_HALF, PUFF_TIME } from '../public/core.js';

export const SLOT = 12;             // steps between two moments a move is tried at (0.1 s)
export const ROOM = 0.2;            // seconds of room of every move of a win that counts
export const STEPS = 5e6;           // steps of the game one search may take
export const PLAINS = 1000;         // games of the player who sees the plan
const LIMIT = 14, REST = 5;         // seconds a game may take; slots in the same cell after which nothing goes on
const CELL = 0.15, SPEED = 0.5;        // a cell: units, units/s
const FAILS = 600;                  // wins without room looked at closely, for one number of moves

function clone(g) {
  const c = Object.assign(Object.create(Game.prototype), g);
  c.apple = { ...g.apple }; c.ropes = g.ropes.slice(); c.cutRopes = []; c.events = [];
  c.buds = g.buds.map((b) => ({ ...b })); c.bubbles = g.bubbles.map((b) => ({ ...b })); c.blowers = g.blowers.map((b) => ({ ...b }));
  return c;
}
// the stars change nothing in how the apple goes: the search plays without them
function fresh(level) { const g = new Game(level, { visual: false }); g.stars = []; return g; }

// the name of a state after a move ('' for none)
function name(g, move) {
  const a = g.apple, q = (v, s) => Math.round(v / s);
  let s = `${q(a.x, CELL)},${q(a.y, CELL)},${q((a.x - a.px) / DT, SPEED)},${q((a.y - a.py) / DT, SPEED)}|`;
  s += g.ropes.filter((r) => r.id !== move).map((r) => r.id + (r.id[0] === 'b' ? q(r.len, CELL) : '')).sort().join();
  s += a.bubble && move !== 'pop' ? '|o' : '|';
  s += (move === 'flip' ? -g.down : g.down) + '|';
  for (let i = 0; i < g.blowers.length; i++) s += move === 'puff' + i ? 9 : Math.ceil(Math.max(0, g.blowers[i].puff) / 0.1);
  s += '|';
  for (const b of g.buds) s += b.used ? 1 : 0;
  for (const b of g.bubbles) s += b.got ? 1 : 0;
  return s;
}
const inWind = (b, x, y) => { const rx = x - b.x, ry = y - b.y, far = rx * b.dx + ry * b.dy; return far > -0.3 && far < PUFF_RANGE && Math.abs(rx * b.dy - ry * b.dx) < PUFF_HALF + far * 0.1; };

// Whether a win has room: every move in turn is put in the middle of its room (the later ones move with it) and has to have
// ROOM of it; then the whole is played once more with every move ROOM / 2 early and late. Returns the way or null.
export function steady(level, script, own = null, count = { n: 0 }) {
  const won = (s) => {
    const g = fresh(level);
    let i = 0;
    while (!g.over && g.t < LIMIT) { while (i < s.length && s[i][0] <= g.t + 1e-9) act(g, s[i++][1]); g.step(); count.n++; }
    return g.state === 'won' && !(own && g.events.some((e) => e.type === own));
  };
  const shift = (s, k, d) => s.map(([t, m], i) => [i >= k ? t + d : t, m]);
  let s = script;
  for (let k = s.length - 1; k >= 0; k--) {
    const least = (k ? s[k - 1][0] + 0.05 : 0) - s[k][0];
    let lo = 0, hi = 0;
    while (hi < ROOM && won(shift(s, k, hi + 0.025))) hi += 0.025;
    while (hi - lo < 2 * ROOM && lo - 0.025 >= least - 1e-9 && won(shift(s, k, lo - 0.025))) lo -= 0.025;
    if (hi - lo < ROOM - 1e-9) return null;
    s = shift(s, k, (lo + hi) / 2);
  }
  for (let k = 0; k < s.length; k++) for (const d of [-ROOM / 2, ROOM / 2]) {
    if (d < 0 && s[k][0] + d < (k ? s[k - 1][0] : 0)) continue;
    if (!won(shift(s, k, d))) return null;
  }
  return s.map(([t, m]) => [Math.round(t * 100) / 100, m]);
}

// The fewest moves of a win with room, up to `most`. own: the event a win must do without (and its moves are not tried).
// Returns { moves, way } of the win, or { moves: null, done }: done is how many moves were gone through to the end.
export function search(level, most, { own = null, steps = STEPS } = {}) {
  const count = { n: 0 }, seen = new Set();
  let layer = [{ g: fresh(level), script: [] }];
  for (let k = 0; k <= most; k++) {
    const next = [], failed = new Map();
    let fails = 0;
    for (const { g, script } of layer) {
      if (count.n > steps) return { moves: null, way: null, done: k - 1, steps: count.n };
      const slots = [], path = [];
      let same = 0, last = '';
      while (!g.over && g.t < LIMIT) {
        for (let i = 0; i < SLOT && !g.over; i++) { g.step(); path.push(g.apple.x, g.apple.y); }
        count.n += SLOT;
        if (g.over || (own && g.events.some((e) => e.type === own))) break;
        const at = name(g, '');
        same = at === last ? same + 1 : 0; last = at;
        if (same >= REST) break;                         // nothing goes on
        if (same === 0) {
          if (k && seen.has(at)) break;                  // another game went on from here with no more moves
          seen.add(at);
        }
        if (k < most) slots.push({ at: path.length, g: clone(g) });
      }
      if (g.state === 'won' && !(own && g.events.some((e) => e.type === own))) {
        const ids = script.map((x) => x[1]).join(' '), times = failed.get(ids) || 0;
        if (fails < FAILS && times < 200) {
          const way = steady(level, script, own, count);
          if (way) return { moves: k, way, done: k, steps: count.n };
          fails++; failed.set(ids, times + 1);
        }
      }
      for (const s of slots) {
        for (const m of movesOf(s.g)) {
          if (own === 'flip' && m === 'flip') continue;
          if (m.startsWith('puff')) {
            if (own === 'puff') continue;
            const b = s.g.blowers[Number(m.slice(4))];
            let felt = false;
            for (let p = s.at, e = Math.min(path.length, s.at + 2 * Math.ceil(PUFF_TIME / DT)); p < e && !felt; p += 6) felt = inWind(b, path[p], path[p + 1]);
            if (!felt) continue;
          }
          const id = name(s.g, m);
          if (seen.has('+' + id)) continue;
          seen.add('+' + id);
          const c = clone(s.g);
          act(c, m); c.events.length = 0;
          next.push({ g: c, script: [...script, [s.g.t, m]] });
        }
      }
    }
    layer = next;
    if (!layer.length) return { moves: null, way: null, done: most, steps: count.n };
  }
  return { moves: null, way: null, done: most, steps: count.n };
}

// ---------- the player who sees the plan ----------
// Touches every thing once at most, and when it makes sense: a blower when the apple comes right opposite it, HAND seconds
// (sigma) early or late (an apple that hangs in its wind: at any time); the weathercock mostly while the apple is near it, or
// the hedgehog or a star not picked up yet lies straight where the apple would go after the turn; a bubble is popped mostly
// when one lies straight where the apple would fall; a vine at any time. RATES are how many times a second each is touched then (and at other times). Not before 0.3 s, not within GAP of the last move. One thing in four (LEAVE) is left alone, until nothing
// goes on for IDLE seconds. `r` is the random numbers. Returns { win, full }: the shares of the games won, and won with all
// stars.
const LEAVE = 0.25, NEAR = 2, OVER = 0.8, GAP = 0.25, IDLE = 1, TAIL = 4, THINK = 6;   // THINK: steps between two looks
const HAND = 0.12, RATES = { vine: [1.2, 1.2], pop: [1.5, 0.4], flip: [1.5, 0.3], puff: [1.2] };
const normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
function plainGame(level, r) {
  const g = new Game(level, { visual: false }), a = g.apple, L = g.level, f = L.flip;
  const things = [...L.ropes.map((_, i) => 'r' + i), ...L.buds.map((_, i) => 'b' + i), ...L.blowers.map((_, i) => 'puff' + i), 'pop', 'flip'];
  const left = new Set(things.filter(() => r() < LEAVE)), used = new Set();
  const late = L.blowers.map(() => HAND * normal(r)), met = L.blowers.map(() => null);   // how late the hand is; when the apple was opposite
  // whether the blower is pressed now: the apple goes past it, or hangs in its wind
  const blow = (i) => {
    const b = g.blowers[i], side = (a.x - b.x) * b.dy - (a.y - b.y) * b.dx, v = ((a.x - a.px) * b.dy - (a.y - a.py) * b.dx) / DT;
    if (!inWind(b, a.x, a.y)) { met[i] = null; return false; }
    if (Math.abs(v) < 0.5) return r() < RATES.puff[0] * THINK * DT;
    if (met[i] === null && side * v >= 0) met[i] = g.t;
    return met[i] !== null ? g.t >= met[i] + late[i] : -side / v <= -late[i];
  };
  let last = 0, still = 0;
  for (let n = 0; !g.over && g.t < LIMIT; n++) {
    if (n % THINK === 0) {
      const slow = Math.hypot(a.x - a.px, a.y - a.py) / DT < 0.5;
      still = slow ? still + THINK * DT : 0;
      if (g.t >= 0.3 && g.t >= last + GAP) {
        const can = movesOf(g).filter((m) => !used.has(m)), idle = still > IDLE;
        if (!can.length && g.t > last + TAIL) break;
        let move = null;
        // whether something wanted lies straight that way (1 down, -1 up)
        const lies = (way) => [L.goal, ...g.stars].some((s) => !s.got && !s.gone && Math.abs(a.x - s.x) < OVER && (s.y - a.y) * way > 0);
        for (const m of can) {
          if (left.has(m) && !idle) continue;
          const kind = m[0] === 'r' || m[0] === 'b' ? 'vine' : m[1] === 'u' ? 'puff' : m;
          if (kind === 'puff') { if (blow(Number(m.slice(4)))) { move = m; break; } continue; }
          const sense = kind === 'pop' ? lies(g.down) : kind === 'flip' && (lies(a.bubble ? g.down : -g.down) || Math.hypot(a.x - f.x, a.y - f.y) < NEAR);
          if (r() < RATES[kind][sense ? 0 : 1] * THINK * DT) { move = m; break; }
        }
        if (move && act(g, move)) { used.add(move); last = g.t; still = 0; }
      }
    }
    g.step();
  }
  return g;
}
export function plain(level, r, games = PLAINS) {
  let win = 0, full = 0;
  for (let n = 0; n < games; n++) { const g = plainGame(level, r); if (g.state === 'won') { win++; if (g.got === g.stars.length) full++; } }
  return { win: win / games, full: full / games };
}
