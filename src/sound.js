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
export const sfx = {
  pick: () => tone(420, 640, 0.09),
  pump: (i) => tone(150 + i * 25, 60, 0.16, { vol: 0.5 }),
  shoot: () => { tone(260, 50, 0.35, { vol: 0.5 }); tone(900, 200, 0.12, { type: 'square', vol: 0.06 }); },
  win: () => [523, 659, 784].forEach((f, i) => tone(f, f, 0.2, { at: i * 0.09 })),
  lose: () => [330, 262, 196].forEach((f, i) => tone(f, f * 0.94, 0.24, { at: i * 0.12 })),
  draw: () => [392, 392].forEach((f, i) => tone(f, f, 0.12, { at: i * 0.15 })),
};
