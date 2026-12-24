let ctx, out;
let muted = localStorage.getItem('muted') === '1';
export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('muted', muted ? '1' : '0');
  return muted;
}
// Browsers only allow audio after a tap.
addEventListener('pointerdown', () => {
  if (!ctx) {
    ctx = new AudioContext();
    // Everything goes through a limiter, so a smash and breaking glass together don't distort.
    out = ctx.createDynamicsCompressor();
    Object.entries({ threshold: -14, knee: 8, ratio: 16, attack: 0.001, release: 0.12 }).forEach(([k, v]) => { out[k].value = v; });
    const level = ctx.createGain();
    level.gain.value = 0.6;
    out.connect(level).connect(ctx.destination);
  }
  ctx.resume();
});

function tone(from, to, dur, { type = 'triangle', vol = 0.25, at = 0 } = {}) {
  if (muted || ctx?.state !== 'running') return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur);
}
/** Filtered noise, for anything that scrapes, tears or shatters. */
function noise(from, to, dur, { vol = 0.4, at = 0, type = 'bandpass' } = {}) {
  if (muted || ctx?.state !== 'running') return;
  const t = ctx.currentTime + at, len = Math.ceil(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buf;
  f.type = type;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(out);
  s.start(t);
}
/** A sliver of glass ringing: a few high notes that don't belong together. */
function ping(at, vol, base = 2200 + Math.random() * 3800) {
  for (const [ratio, level, dur] of [[1, 1, 0.34], [1.53, 0.6, 0.22], [2.31, 0.35, 0.13]]) {
    const f = Math.min(base * ratio, 15000);
    tone(f, f * 0.995, dur * (0.6 + Math.random() * 0.8), { type: 'sine', vol: vol * level, at });
  }
}
const some = (n, fn) => { for (let i = 0; i < n; i++) fn(i, Math.random()); };

export const sfx = {
  crack: () => {
    noise(7500, 3000, 0.09, { vol: 1, type: 'highpass' });
    noise(2600, 700, 0.16, { vol: 0.8 });
    some(16, (i, r) => noise(5000 + r * 5000, 3500, 0.012 + r * 0.02, { vol: 0.55 - i * 0.025, at: 0.03 + (i / 16) ** 1.6 * 0.24, type: 'highpass' }));
    some(3, (i, r) => ping(r * 0.06, 0.07));
  },
  tick: () => {
    noise(6500, 3200, 0.05, { vol: 0.6, type: 'highpass' });
    some(8, (i, r) => noise(4500 + r * 6000, 3500, 0.01 + r * 0.015, { vol: 0.35, at: r * 0.17, type: 'highpass' }));
    ping(0.02, 0.05);
  },
  shatter: () => {
    noise(5200, 2400, 0.5, { vol: 0.75, type: 'highpass' });
    noise(3000, 900, 0.3, { vol: 0.5 });
    some(30, (i, r) => ping(0.02 + (i / 30) ** 1.5 * 1.15 + r * 0.05, 0.075 * (1 - i / 38)));
    some(12, (i, r) => noise(6000 + r * 4000, 4000, 0.03, { vol: 0.28, at: 0.35 + r * 0.8, type: 'highpass' }));
  },
  warp: () => { tone(60, 520, 1.1, { type: 'sawtooth', vol: 0.05 }); tone(90, 780, 1.1, { type: 'sine', vol: 0.12 }); noise(200, 5200, 1.1, { vol: 0.5 }); noise(4200, 260, 0.7, { vol: 0.9, at: 1.05 }); },
  toss: () => noise(500, 1800, 0.4, { vol: 1.3 }),
  bin: () => { tone(170, 85, 0.22, { vol: 0.55 }); noise(900, 250, 0.16, { vol: 0.5 }); some(3, (i) => tone([410, 655, 1040][i], [400, 640, 1020][i], 0.28, { type: 'sine', vol: 0.09 })); },
  lid: () => {
    noise(3500, 1200, 0.07, { vol: 0.7 });
    for (const [at, v] of [[0, 1], [0.13, 0.45], [0.22, 0.25], [0.29, 0.14]]) some(4, (i) => { const f = [523, 847, 1391, 2150][i]; tone(f, f * 0.985, 0.5 - i * 0.08, { type: 'sine', vol: 0.15 * v, at }); });
  },
  dab: (i) => { noise(2600, 500, 0.09, { vol: 0.8 }); tone(120, 45, 0.3, { vol: 0.6 }); tone(392 + i * 131, 392 + i * 131, 0.3, { type: 'sawtooth', vol: 0.09 }); },
  transform: () => tone(140, 620, 0.4, { type: 'sawtooth', vol: 0.07 }),
  slash: () => { noise(1500, 7000, 0.16, { vol: 0.6 }); tone(2600, 900, 0.12, { vol: 0.08 }); },
  splat: () => { noise(900, 120, 0.35, { vol: 0.8, type: 'lowpass' }); tone(220, 50, 0.25, { vol: 0.3 }); },
  whoosh: () => noise(300, 2200, 0.45, { vol: 0.45 }),
  crumple: () => { for (let i = 0; i < 11; i++) noise(1800 + Math.random() * 3000, 1200, 0.05 + Math.random() * 0.05, { vol: 0.35, at: i * 0.055 }); },
  smash: () => { tone(130, 28, 0.6, { vol: 0.9 }); noise(3200, 90, 0.7, { vol: 0.9, type: 'lowpass' }); for (let i = 0; i < 6; i++) noise(2500, 900, 0.06, { vol: 0.2, at: 0.25 + Math.random() * 0.5 }); },
  pick: () => tone(420, 640, 0.09),
  pump: (i) => tone(150 + i * 25, 60, 0.16, { vol: 0.5 }),
  shoot: () => { tone(260, 50, 0.35, { vol: 0.5 }); tone(900, 200, 0.12, { type: 'square', vol: 0.06 }); },
  win: () => [523, 659, 784].forEach((f, i) => tone(f, f, 0.2, { at: i * 0.09 })),
  lose: () => [330, 262, 196].forEach((f, i) => tone(f, f * 0.94, 0.24, { at: i * 0.12 })),
  draw: () => [392, 392].forEach((f, i) => tone(f, f, 0.12, { at: i * 0.15 })),
};
