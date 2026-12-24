// Shows the loading picture (loaderart.js) until the 3D scene is ready.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createLoader() {
  const el = document.getElementById('loader'), canvas = el.querySelector('canvas');
  let call = () => {}, burst;
  const parted = new Promise((r) => { burst = r; });
  const heard = (m) => { if (m === 'burst') { el.classList.add('gone'); burst(); } else el.remove(); };
  const size = () => ({ w: innerWidth, h: innerHeight, k: Math.min(devicePixelRatio || 1, 1.5) });
  const resize = () => call('resize', size());
  if (!calm) {
    addEventListener('resize', resize);
    if (window.Worker && canvas.transferControlToOffscreen) {
      const worker = new Worker(new URL('./loader.worker.js', import.meta.url), { type: 'module' }), off = canvas.transferControlToOffscreen();
      worker.onmessage = ({ data }) => { heard(data); if (data === 'end') worker.terminate(); };
      worker.onerror = () => { heard('burst'); heard('end'); };
      worker.postMessage(['start', size(), off], [off]);
      call = (what, a) => worker.postMessage([what, a]);
    } else {
      import('./loaderart.js').then(({ createLoaderArt }) => {
        const art = createLoaderArt(canvas, size(), (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }), heard);
        const waiting = done;
        call = (what, a) => art[what](a);
        if (waiting) art.finish();
        const tick = (now) => { if (art.frame(now)) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      });
    }
  }
  let done = false;
  return {
    progress: (x) => call('progress', x),
    /** Resolves as the picture breaks up and what is behind it can be seen. */
    finish() {
      if (!done) {
        done = true;
        removeEventListener('resize', resize);
        if (calm) { el.remove(); burst(); } else call('finish');
        setTimeout(() => { burst(); el.remove(); }, 6000); // whatever happens, never leave it in the way
      }
      return parted;
    },
  };
}
