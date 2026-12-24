import { createLoaderArt } from './loaderart.js';

let art;
onmessage = ({ data: [what, a, canvas] }) => {
  if (what !== 'start') return art[what](a);
  art = createLoaderArt(canvas, a, (w, h) => new OffscreenCanvas(w, h), (m) => postMessage(m));
  const next = self.requestAnimationFrame ? (f) => requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
  const tick = (now) => { if (art.frame(now)) next(tick); };
  next(tick);
};
