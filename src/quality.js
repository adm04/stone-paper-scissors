// How much detail this device gets. It starts from a guess, drops when frames come too slowly, and
// drops further if the page crashed last time.
const LEVELS = [
  { ratio: 2, screen: 2.6e6, scenery: 7e5, samples: 2, every: 2 },
  { ratio: 1.5, screen: 1.6e6, scenery: 4.2e5, samples: 2, every: 2 },
  { ratio: 1.15, screen: 1e6, scenery: 2.6e5, samples: 0, every: 3 },
  { ratio: 0.85, screen: 6e5, scenery: 1.5e5, samples: 0, every: 3 },
];
const last = LEVELS.length - 1;
// Private windows may refuse storage; the game then simply starts from the guess.
const read = (box, key) => { try { return window[box].getItem(key); } catch { return null; } };
const write = (box, key, value) => { try { value === null ? window[box].removeItem(key) : window[box].setItem(key, value); } catch { /* no storage */ } };

const modest = matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4;
let level = Math.max(modest ? 1 : 0, Number(read('localStorage', 'quality')) || 0, Number(read('sessionStorage', 'quality')) || 0);

// The mark is wiped whenever the page is hidden or closed properly, so finding it means the page died.
if (read('sessionStorage', 'running')) { level++; write('localStorage', 'quality', Math.min(level, last)); }
level = Math.min(level, last);
const mark = () => write('sessionStorage', 'running', document.hidden ? null : '1');
mark();
document.addEventListener('visibilitychange', mark);
addEventListener('pagehide', () => write('sessionStorage', 'running', null));
addEventListener('pageshow', mark);

export const quality = {
  get level() { return level; },
  get now() { return LEVELS[level]; },
  /** Returns false when there is nothing left to give up. */
  lower() {
    if (level === last) return false;
    write('sessionStorage', 'quality', ++level);
    return true;
  },
  /** Pixels per CSS pixel for a w x h page. */
  ratio(w, h) { return Math.min(devicePixelRatio || 1, LEVELS[level].ratio, Math.sqrt(LEVELS[level].screen / (w * h))); },
  scenery(w, h) { return Math.min(this.ratio(w, h) * 0.75, 1.1, Math.sqrt(LEVELS[level].scenery / (w * h))); },
};
