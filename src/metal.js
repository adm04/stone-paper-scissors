// Liquid metal on the main buttons: bands of poured chrome that split light at their edges, a glint
// running round the rim, a dent under the pointer and a ripple where you press.
// Adapted from ThreeUI's Liquid Metal Button by Meng To (MIT licence, see THIRD_PARTY_NOTICES.md).

import { shader, rgb } from './shader.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const FRAG = /* glsl */`uniform float uT, uLit, uPress; uniform vec3 uTint;
uniform vec3 uRip[3]; // where, in button heights from the middle, and age
uniform vec3 uPtr;    // where, and how strongly
#define PI 3.14159265
float pill(vec2 p, vec2 b){ vec2 q = abs(p) - b + b.y; return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - b.y; }
float hash(vec2 p){ vec3 v = fract(vec3(p.xyx) * .1031); v += dot(v, v.yzx + 33.33); return fract((v.x + v.y) * v.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y) * 2. - 1.; }
float wig(float x, float seed){ return vn(vec2(x, uT*.15 + seed))*.6 + vn(vec2(x*2.07+4., uT*.105 + seed))*.27 + vn(vec2(x*4.3-7., uT*.08 + seed))*.13; }
float valley(vec2 p){ return wig(p.x * .5, 0.) * .55; }
// One valley repeated up the button: crowded into thin fringes at one end, opening into a wash at the other.
float surface(vec2 p){
  float v = (p.y - valley(p)) * 2.4 * exp(2.2 * wig(p.x * .32 + 9., 2.7));
  return v + .12 * vn(p * vec2(1.28, 2.72) + vec2(uT * .05, -uT * .03)) - .05;
}
float tone(float v){ float u = fract(v); return smoothstep(.1, .38, u) * (1. - smoothstep(.62, .9, u)); }
float ripple(vec2 p){
  float sum = 0.;
  for (int i = 0; i < 3; i++) {
    float age = uRip[i].z; if (age > 3.) continue;
    vec2 d = p - uRip[i].xy;
    float r = age * 1.85 * (1. + .18 * cos(6. * atan(d.y, d.x) + age * 2.1 + float(i) * 2.4));
    sum += exp(-pow(abs(length(d) - r) / .2 + 1e-4, 1.15)) * exp(-age * 1.35);
  }
  return sum;
}
float lobe(float u, float w){ u = fract(u); u = min(u, 1. - u); return exp(-u*u / (w*w)); }
// How far round the outline, 0..1, measured in real length so a glint keeps its speed on the ends.
float round_(vec2 d, float a, float r){
  float P = 4.*a + 2.*PI*r, s;
  if (d.x >= a) { float th = atan(d.y, d.x - a); s = th >= 0. ? r*th : P + r*th; if (th > PI*.5) s = r*PI*.5; }
  else if (d.x <= -a) { float th = atan(d.y, d.x + a); if (th < 0.) th += 2.*PI; s = r*PI*.5 + 2.*a + r*(th - PI*.5); }
  else s = d.y >= 0. ? r*PI*.5 + a - d.x : r*PI*1.5 + 2.*a + d.x + a;
  return s / P;
}
float glint(float s){ return .2 + .62*lobe(s - uT*.07, .075) + .44*lobe(s + uT*.044 + .41, .135) + .3*lobe(s - uT*.024 + .73, .2); }
void main(){
  vec2 d = gl_FragCoord.xy - uSize * .5, half_ = uSize * .5;
  float S = uSize.y, sd = pill(d, half_), inside = 1. - smoothstep(-1.5, 0., sd);
  vec2 p = vec2(d.x, -d.y) / S, q = p, away = p - uPtr.xy;
  float well = exp(-dot(away, away) / .3) * uPtr.z;
  q += normalize(away + 1e-5) * well * .34;
  // Bend the lookup along the surface's own slope, which piles the bands into folds.
  float h = surface(q), e = .02;
  vec2 slope = vec2(surface(q + vec2(e, 0)) - h, surface(q + vec2(0, e)) - h) / e;
  float rip = ripple(p), v = surface(q - slope * .075) + rip * 1.35;
  // Red, green and blue bend by different amounts, blue the most.
  vec3 col = vec3(0.);
  for (int i = 0; i < 5; i++) {
    float j = (float(i) - 2.) * .03;
    col += vec3(tone(v - .12 + j), tone(v + j), tone(v + .17 + j * 1.6)) / 5.;
  }
  col = pow(col, vec3(1.5)) * 1.5;
  float lit = smoothstep(-.3, .15, q.y - valley(q));
  col *= lit * mix(1., lit, .55) * (1. + rip * 1.1 + well * .6);
  col *= mix(uTint, vec3(1.), .35 + .3 * uLit);
  // Darker through the middle, so the label stays readable.
  float veil = 1. - smoothstep(.4, .95, abs(d.y) / half_.y);
  col = col * mix(.95, .3, veil) * (.72 + .4 * uLit) + rip * rip * .3 * mix(1., .4, veil);
  float w = S * .022, a = max(half_.x - half_.y, 0.), s = round_(d, a, half_.y);
  float band = 1. - smoothstep(0., w * 1.6, abs(sd + w * 1.2));
  float rim = (1. + uPress * .85 + rip * 1.6 + well * .8) * mix(1., .5 + d.y / S, .35) * 1.15;
  col += band * rim * vec3(glint(s + .03), glint(s), glint(s - .03));
  o = vec4(min(uTint * .035 + col, vec3(1.)), 1.) * inside;
}`;

const buttons = [];
let metal;

function paint(b, time, dt) {
  const w = b.el.clientWidth, h = b.el.clientHeight;
  if (!w || !h || !b.el.checkVisibility?.({ visibilityProperty: true })) { b.shown = false; return; }
  const k = Math.min(devicePixelRatio || 1, 2), W = Math.round(w * k), H = Math.round(h * k);
  const fresh = b.view.width !== W || b.view.height !== H;
  if (calm && b.shown && !fresh) return;
  if (!b.shown) b.tint = getComputedStyle(b.el).getPropertyValue('--metal').trim() || '#a9b4ff';
  b.shown = true;
  if (fresh) { b.view.width = W; b.view.height = H; }
  const ease = (from, to, speed) => from + (to - from) * (1 - Math.exp(-dt * speed));
  b.lit = ease(b.lit, b.over ? 1 : 0, 7);
  b.press = ease(b.press, b.down ? 1 : 0, b.down ? 30 : 6);
  b.pull = ease(b.pull, b.over ? 1 : 0, 6);
  b.x = ease(b.x, b.toX, 7);
  b.y = ease(b.y, b.toY, 7);
  metal.draw(b.view, W, H, (gl, at) => {
    gl.uniform1f(at.uT, time + b.seed);
    gl.uniform1f(at.uLit, b.lit);
    gl.uniform1f(at.uPress, b.press);
    gl.uniform3fv(at.uTint, rgb(b.tint));
    gl.uniform3fv(at.uRip, b.ripples.flatMap((r) => [r.x, r.y, Math.min(time - r.t, 9)]));
    gl.uniform3f(at.uPtr, b.x, b.y, b.pull);
  });
}

/** Pour metal into these buttons. Without WebGL they keep their plain style. */
export function pourMetal(els) {
  metal = shader(FRAG, ['uT', 'uLit', 'uPress', 'uTint', 'uRip', 'uPtr']);
  if (!metal) return;
  for (const el of els) {
    const view = document.createElement('canvas');
    view.className = 'metal';
    view.setAttribute('aria-hidden', 'true');
    el.prepend(view);
    el.classList.add('poured');
    const b = { el, view, seed: Math.random() * 60, lit: 0, press: 0, pull: 0, x: 0, y: 0, toX: 0, toY: 0, next: 0, ripples: [0, 1, 2].map(() => ({ x: 0, y: 0, t: -9 })) };
    const point = (e) => {
      const r = el.getBoundingClientRect();
      b.toX = (e.clientX - r.left - r.width / 2) / r.height;
      b.toY = (e.clientY - r.top - r.height / 2) / r.height;
    };
    el.addEventListener('pointerenter', (e) => { point(e); b.x = b.toX; b.y = b.toY; b.over = true; });
    el.addEventListener('pointermove', point);
    el.addEventListener('pointerleave', () => { b.over = b.down = false; });
    el.addEventListener('pointerup', () => { b.down = false; });
    el.addEventListener('pointerdown', (e) => {
      if (el.disabled) return;
      point(e);
      b.down = true;
      Object.assign(b.ripples[b.next++ % 3], { x: b.toX, y: b.toY, t: last });
    });
    buttons.push(b);
  }
  // Thirty pictures a second are plenty for something this slow, and spare phone batteries.
  let last = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    const t = now / 1000, dt = t - last;
    if (dt < 0.03 || document.body.classList.contains('loading')) return;
    last = t;
    for (const b of buttons) paint(b, t, Math.min(dt, 0.1));
  };
  requestAnimationFrame(frame);
}
