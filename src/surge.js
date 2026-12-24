// Light that travels through the interface:
//   fluid: an iridescent wave rising from where you pressed; the next screen forms behind it
//   power: a burst from the top of a card that settles into its edges
//   scan:  a band sweeping left to right with sparks in its wake
// One small WebGL canvas draws every effect; each running surge copies its picture from there.

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const KIND = { fluid: 0, power: 1, scan: 2 };

const FRAG = /* glsl */`precision highp float;
uniform vec2 size, origin; uniform float p, seed, radius, reach; uniform int kind; uniform vec3 tint;
float hash(vec2 v){ v = fract(v * vec2(123.34, 456.21)); v += dot(v, v + 45.32); return fract(v.x * v.y); }
float noise(vec2 v){ vec2 i = floor(v), f = fract(v); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec3 opal(float t){ vec3 a = vec3(1.,.36,.6), b = vec3(.62,.42,1.), c = vec3(.25,.6,1.), d = vec3(1.,.66,.3);
  t = fract(t) * 4.; return t < 1. ? mix(a,b,t) : t < 2. ? mix(b,c,t-1.) : t < 3. ? mix(c,d,t-2.) : mix(d,a,t-3.); }
float box(vec2 q){ vec2 h = size*.5, d = abs(q-h) - h + radius; return -(length(max(d,0.)) + min(max(d.x,d.y),0.) - radius); }
void main(){
  vec2 q = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  float unit = kind == 0 ? max(size.x, size.y) : min(size.x, size.y);
  float wob = (noise(q / unit * 3.2 + seed + p * 1.5) - .5);
  float behind, thick; vec3 hue;
  if (kind == 2) { thick = size.y * .55 + 6.; behind = p * (size.x + thick * 3.) - thick - q.x + wob * thick * .5; hue = mix(tint, vec3(.75,.88,1.), .35); }
  else {
    vec2 v = q - origin; float a = atan(v.y, v.x);
    thick = unit * (kind == 0 ? .11 : .3);
    behind = p * reach - length(v) + wob * unit * .22;
    hue = kind == 0 ? opal(a * .3183 + noise(q / unit * 2. + seed) * .55 + .1) : mix(tint, opal(a * .3183 + seed), .25);
  }
  float gone = smoothstep(1., .72, p);
  // The front: a crisp leading edge, bright core, long soft tail.
  float lead = smoothstep(-thick * .55, 0., behind), tail = exp(-max(behind, 0.) / thick);
  float front = lead * tail;
  float core = exp(-pow((behind - thick * .22) / (thick * .2), 2.));
  vec3 c = hue * front * 1.15 + mix(hue, vec3(1.), .72) * core * (kind == 0 ? .75 : .5);
  // Faint colour lingering behind it.
  float inside = smoothstep(0., thick, behind);
  c += hue * inside * .13 * (1. - p);
  // Light caught in the rounded edge once the wave has gone by.
  float edge = box(q), swell = .45 + noise(q / unit * 2.6 + seed * 2. + p * 2.);
  if (kind == 0) { // full screen: melt the four sides together so the corners stay round
    vec4 side = exp(-vec4(q.x, q.y, size.x - q.x, size.y - q.y) / 34.);
    edge = -34. * log(side.x + side.y + side.z + side.w) + 8.;
  }
  float caught = exp(-max(edge, 0.) / (kind == 0 ? 26. : 9. + unit * .05) / swell);
  c += mix(hue, opal(atan(q.y - size.y*.5, q.x - size.x*.5) * .15915 + seed + p * .4), kind == 0 ? 1. : .2) * caught * inside * 1.1;
  // Sparks.
  vec2 g = floor(q / 9.); float h = hash(g + floor(seed * 90.));
  vec2 at = (g + .3 + .4 * vec2(hash(g + 3.), hash(g + 7.))) * 9.;
  float near = smoothstep(-thick * 1.4, 0., behind) * exp(-max(behind, 0.) / (thick * 2.6));
  c += vec3(1.,.95,.9) * step(.93, h) * smoothstep(1.7, .3, length(q - at)) * near * 1.1;
  c *= gone * smoothstep(-1., 1., box(q));
  gl_FragColor = vec4(c, 1.);
}`;

let gl, canvas, at = {};
function boot() {
  canvas = document.createElement('canvas');
  gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
  if (!gl) return;
  // If the graphics are reset, end what is running; the next surge starts afresh.
  canvas.addEventListener('webglcontextlost', () => { gl = undefined; for (const s of running) { s.view.remove(); s.done?.(); } running.clear(); });
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, 'attribute vec2 v; void main(){ gl_Position = vec4(v, 0., 1.); }'], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); gl = null; return; }
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(prog, 0, 'v');
  gl.vertexAttribPointer(gl.getAttribLocation(prog, 'v'), 2, gl.FLOAT, false, 0, 0);
  for (const u of ['size', 'origin', 'p', 'seed', 'radius', 'reach', 'kind', 'tint']) at[u] = gl.getUniformLocation(prog, u);
}

const running = new Set();
let ticking = false;
function tick(now) {
  for (const s of running) {
    if (!gl) break;
    const t = Math.min((now - s.start) / s.ms, 1);
    if (t < 0) continue;
    // Quick off the mark, then drifting to a stop.
    const p = 1 - (1 - t) ** (s.kind === 'scan' ? 1.5 : 2.1);
    const w = s.view.width, h = s.view.height;
    if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(canvas.width, w); canvas.height = Math.max(canvas.height, h); }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(at.size, w, h);
    gl.uniform2f(at.origin, s.origin[0] * s.k, s.origin[1] * s.k);
    gl.uniform1f(at.p, p);
    gl.uniform1f(at.seed, s.seed);
    gl.uniform1f(at.radius, s.radius * s.k);
    gl.uniform1f(at.reach, s.reach * s.k);
    gl.uniform1i(at.kind, KIND[s.kind]);
    gl.uniform3fv(at.tint, s.tint);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    s.view.getContext('2d').drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
    s.step?.(p * s.reach);
    if (t === 1) { running.delete(s); s.view.remove(); s.done?.(); }
  }
  ticking = running.size > 0;
  if (ticking) requestAnimationFrame(tick);
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
function launch(rect, o) {
  if (gl === undefined) boot();
  if (!gl || rect.width < 2) return false;
  const view = document.createElement('canvas');
  // Soft light needs few pixels, so large surges are drawn small.
  const k = rect.width * rect.height > 90000 ? 0.5 : 1;
  view.width = Math.round(rect.width * k);
  view.height = Math.round(rect.height * k);
  Object.assign(view.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, borderRadius: `${o.radius}px` });
  document.getElementById('surge').append(view);
  running.add({ view, k, seed: Math.random() * 9, start: performance.now() + (o.delay ?? 0), ...o });
  if (!ticking) { ticking = true; requestAnimationFrame(tick); }
  return true;
}

/** Send a surge through one element: kind is 'power' or 'scan'. */
export function surge(el, kind, color = '#7fb2ff', { ms = kind === 'power' ? 1500 : 1150, delay = 0 } = {}) {
  if (calm || !el) return;
  const rect = el.getBoundingClientRect();
  const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 14, rect.height / 2, rect.width / 2);
  if (!launch(rect, { kind, ms, delay, radius, tint: rgb(color), origin: [rect.width / 2, rect.height * 0.25], reach: Math.hypot(rect.width, rect.height) * 1.25 })) return;
  // What the light passes over goes soft and splits into colours for a moment.
  el.animate([
    { filter: 'blur(0)', textShadow: '0 0 #0000, 0 0 #0000' },
    { filter: 'blur(3.5px)', textShadow: '-3px 0 #ff4d6dcc, 3px 0 #4db8ffcc', offset: 0.28 },
    { filter: 'blur(0)', textShadow: '0 0 #0000, 0 0 #0000' },
  ], { duration: ms * 0.62, delay });
}

let press = null;
addEventListener('pointerdown', (e) => { press = { x: e.clientX, y: e.clientY, at: performance.now() }; }, true);

/** A picture of the controls now on screen, to animate away once they're gone. */
function ghostOf(from) {
  document.querySelectorAll('.ghost').forEach((n) => n.remove());
  const ghost = document.createElement('div');
  ghost.className = 'ghost';
  ghost.inert = true;
  for (const n of document.querySelectorAll(from === 'game' ? '#score, #dock' : `#${from}`)) {
    const copy = n.cloneNode(true);
    const art = n.querySelectorAll('canvas');
    copy.querySelectorAll('canvas').forEach((c, i) => { if (art[i].width) c.getContext('2d').drawImage(art[i], 0, 0); });
    if (n.id === 'home') copy.classList.add('home');
    for (const e of [copy, ...copy.querySelectorAll('[id], [name]')]) { e.removeAttribute('id'); e.removeAttribute('name'); }
    ghost.append(copy);
  }
  return ghost;
}

/** Fly forward through the controls. `swap` puts the new screen in place. */
export function leap(swap) {
  const ghost = ghostOf(document.body.dataset.screen);
  ghost.classList.add('leap');
  document.body.append(ghost);
  setTimeout(() => ghost.remove(), 480);
  swap();
}

/** Change the whole screen with a wave from the last tap. `swap` puts the new screen in place. */
export function wave(swap) {
  const recent = press && performance.now() - press.at < 900;
  const x = recent ? press.x : innerWidth / 2, y = recent ? press.y : innerHeight * 0.85;
  const from = document.body.dataset.screen;
  if (calm || document.hidden) return swap();
  // The old controls stay behind as a picture, eaten away as the wave grows.
  const ghost = ghostOf(from);
  const lens = document.createElement('div');
  lens.className = 'lens';
  const { style, classList } = document.body;
  style.setProperty('--wx', `${x}px`);
  style.setProperty('--wy', `${y}px`);
  style.setProperty('--wr', '0px');
  const clean = () => { ghost.remove(); lens.remove(); if (!document.querySelector('.ghost')) classList.remove('waving'); };
  const ok = launch({ left: 0, top: 0, width: innerWidth, height: innerHeight }, {
    kind: 'fluid', ms: 1500, radius: 0, tint: [1, 1, 1], origin: [x, y],
    reach: Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) * 1.3,
    step: (r) => { if (ghost.isConnected) style.setProperty('--wr', `${r}px`); }, done: clean,
  });
  if (ok) {
    document.body.append(ghost, lens);
    classList.add('waving');
  }
  swap();
}
