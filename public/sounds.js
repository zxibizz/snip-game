// The game's sounds, made of the kit's notes and knocks (kit/audio.js).
import { note, burst, knock, semi, vary, haptic } from './kit/audio.js';

export const sfx = {
  tap() { note(660, { type: 'triangle', vol: 0.12, dur: 0.1, lp: 2400 }); },
  // scissors: a short hiss and a click
  cut() {
    burst({ type: 'highpass', f0: 3200, q: 0.8, vol: 0.14, dur: 0.06 });
    note(1500 * vary(0.06), { type: 'triangle', vol: 0.09, dur: 0.05, to: 700 });
    haptic(8);
  },
  // the n-th star of a level sings higher
  star(n) {
    const f = semi(659, [0, 4, 7][Math.min(2, n - 1)]);
    note(f, { type: 'triangle', vol: 0.16, dur: 0.2, lp: 3200 });
    note(f * 2, { type: 'sine', vol: 0.07, dur: 0.32, delay: 0.05 });
    haptic(10);
  },
  fade() { note(520, { type: 'sine', vol: 0.06, dur: 0.18, to: 300 }); },
  bubble() { note(300, { type: 'sine', vol: 0.12, dur: 0.16, to: 620 }); },
  pop() { burst({ type: 'bandpass', f0: 1800, q: 1.5, vol: 0.2, dur: 0.05 }); note(900, { type: 'sine', vol: 0.08, dur: 0.06, to: 300 }); haptic(8); },
  puff() { burst({ type: 'bandpass', f0: 700, f1: 1600, q: 0.6, vol: 0.16, a: 0.03, dur: 0.28 }); },
  grab() { note(392, { type: 'triangle', vol: 0.12, dur: 0.12, to: 587, lp: 2400 }); },
  // through a burrow: down one hole, out of the other
  burrow() { note(520, { type: 'sine', vol: 0.12, dur: 0.12, to: 180 }); note(260, { type: 'sine', vol: 0.12, dur: 0.16, to: 700, delay: 0.1 }); },
  flip() { note(392, { type: 'triangle', vol: 0.13, dur: 0.1, lp: 2400 }); note(587, { type: 'triangle', vol: 0.13, dur: 0.14, delay: 0.08, lp: 2400 }); haptic(10); },
  bounce() { note(180, { type: 'sine', vol: 0.2, dur: 0.2, to: 420 }); knock(0.5, { f: 220 }); },
  near() { note(880, { type: 'sine', vol: 0.05, dur: 0.1, to: 1100 }); },
  // the hedgehog bit the air: teeth, then a small sad sigh
  miss() {
    knock(0.45, { f: 520, delay: 0.14 });
    note(440, { type: 'sine', vol: 0.09, a: 0.02, dur: 0.32, to: 300, delay: 0.42 });
  },
  eat() {
    for (let i = 0; i < 3; i++) burst({ type: 'bandpass', f0: 900 - i * 120, q: 2, vol: 0.16, dur: 0.07, delay: i * 0.16 });
    haptic([12, 60, 12]);
  },
  // the level is done: a short rise, longer with more stars
  win(stars) {
    for (const [i, n] of [0, 4, 7, 12].slice(0, stars + 1).entries()) note(semi(523, n), { type: 'triangle', vol: 0.14, dur: 0.24, delay: 0.5 + i * 0.1, lp: 2800 });
  },
  lost() {
    for (const [i, n] of [3, 0].entries()) note(semi(294, n), { type: 'triangle', vol: 0.13, a: 0.01, dur: 0.26, delay: i * 0.16, lp: 1500 });
    haptic(30);
  },
  thorn() { burst({ type: 'bandpass', f0: 500, q: 0.8, vol: 0.22, dur: 0.12 }); },
};
