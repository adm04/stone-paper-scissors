// The light inside the home cards: currents of colour that well up from the bottom edge, climb the
// sides and curl round the dark hollow in the middle.
import { shader, rgb } from './shader.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FRAG = /* glsl */`uniform float uT, uNear, uTilt; uniform vec3 uDeep, uMid, uHot;
float hash(vec2 p){ vec3 v = fract(vec3(p.xyx) * .1031); v += dot(v, v.yzx + 33.33); return fract((v.x + v.y) * v.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ return noise(p) * .55 + noise(p * 2.1 + 4.) * .3 + noise(p * 4.3 + 9.) * .15; }
void main(){
  vec2 u = gl_FragCoord.xy / uSize; float wide = uSize.x / uSize.y, t = uT * .42;
  vec2 p = vec2(u.x * wide, u.y);
  // Noise pushed around by noise: that is what makes it curl like ink in water.
  vec2 a = vec2(fbm(p * 1.7 + vec2(t * .5, -t)), fbm(p * 1.7 + vec2(5.2 - t * .4, 1.3 - t * .8))) - .5;
  vec2 b = vec2(fbm(p * 1.9 + a * 2.6 + vec2(1.7, 9.2 - t * 1.1)), fbm(p * 1.9 + a * 2.6 + vec2(8.3 + t * .6, 2.8))) - .5;
  float y = u.y + b.x * .34 + a.y * .14 + (u.x - .5) * uTilt;
  vec3 c = mix(uHot, uMid, smoothstep(-.02, .24, y)); c = mix(c, uDeep, smoothstep(.2, .5, y)); c = mix(c, uDeep * .5, smoothstep(.5, 1.05, y));
  // Brighter threads riding the current.
  float thread = pow(1. - abs(fbm(p * 2.3 + b * 3.2 + vec2(0., -t * 1.6)) * 2. - 1.), 7.);
  c += mix(uMid, uHot, smoothstep(.7, .05, y)) * thread * (.2 + .6 * smoothstep(.75, .0, u.y));
  c += uHot * pow(max(0., 1. - length((u - vec2(.5 + .3 * sin(t * 1.3), -.06)) * vec2(1.3, 2.6))), 2.) * .7;
  // The hollow: a soft black room with a domed floor, its walls breathing with the flow.
  vec2 q = (u - vec2(.5 + uTilt * .1, .66)) * vec2(wide, 1.), h = vec2(.5 * wide - .1, .255);
  q.y += .05 * cos(q.x / h.x * 1.6) - .02; vec2 d = abs(q) - h + .16; float s = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - .16;
  c *= smoothstep(-.035, .15, s + b.y * .13 + a.x * .05);
  c *= 1. - .3 * smoothstep(.34, .12, u.y) * smoothstep(.75, .3, u.x); // calmer behind the words
  c += (hash(gl_FragCoord.xy + fract(uT) * 61.) - .5) / 90.; // hides banding
  o = vec4(clamp(c, 0., 1.), 1.) * uNear;
}`;

/** Fill the cards with moving light. Without WebGL they keep their still gradient. */
export function pourLight(cards) {
  const light = shader(FRAG, ['uT', 'uNear', 'uTilt', 'uDeep', 'uMid', 'uHot']);
  if (!light) return;
  const all = [...cards].map((el, i) => {
    const view = document.createElement('canvas'), css = getComputedStyle(el);
    view.className = 'flow';
    view.setAttribute('aria-hidden', 'true');
    el.prepend(view);
    el.classList.add('poured');
    return { el, view, seed: i * 13.7, tint: ['--deep', '--mid', '--hot'].map((k) => rgb(css.getPropertyValue(k).trim())), was: -1, tilt: 0 };
  });
  let last = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    if (now - last < 30 || document.body.dataset.screen !== 'home' || document.body.classList.contains('loading')) return;
    last = now;
    for (const c of all) {
      const near = parseFloat(c.el.style.getPropertyValue('--near')) || 0;
      if (near < 0.01 && c.was < 0.01) continue;
      // Soft light needs few pixels.
      const w = Math.round(c.el.offsetWidth * 0.6), h = Math.round(c.el.offsetHeight * 0.6);
      if (w < 8 || h < 8) continue;
      if (calm && c.was === near && c.view.width === w) continue;
      if (c.view.width !== w || c.view.height !== h) { c.view.width = w; c.view.height = h; }
      c.tilt += ((parseFloat(c.el.style.getPropertyValue('--slosh')) || 0) * 0.018 - c.tilt) * 0.2;
      c.was = near;
      light.draw(c.view, w, h, (gl, at) => {
        gl.uniform1f(at.uT, (calm ? 0 : now / 1000) + c.seed);
        gl.uniform1f(at.uNear, near);
        gl.uniform1f(at.uTilt, c.tilt);
        ['uDeep', 'uMid', 'uHot'].forEach((k, i) => gl.uniform3fv(at[k], c.tint[i]));
      });
    }
  };
  requestAnimationFrame(frame);
}
