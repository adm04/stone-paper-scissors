let ctx;
let muted = localStorage.getItem('muted') === '1';
export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('muted', muted ? '1' : '0');
  return muted;
}
// Browsers only allow audio after a tap.
addEventListener('pointerdown', () => { ctx ??= new AudioContext(); ctx.resume(); });

function tone(from, to, dur, { type = 'triangle', vol = 0.25, at = 0 } = {}) {
  if (muted || ctx?.state !== 'running') return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ctx.destination);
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
  s.connect(f).connect(g).connect(ctx.destination);
  s.start(t);
}
export const sfx = {
  dab: (i) => { tone(120, 45, 0.3, { vol: 0.6 }); tone(392 + i * 131, 392 + i * 131, 0.3, { type: 'sawtooth', vol: 0.09 }); },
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
