import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Painting } from './painting.js';
import { DEPTH, halfWidth, rnd, small } from './view.js';

const GROUND = -3.3;
const HAZE = /* glsl */`const vec3 SUN = vec3(-.1, .085, -.991); vec3 haze(vec3 rd){ float s = max(dot(rd, SUN), 0.); return mix(vec3(.035, .06, .07), vec3(.62, .3, .1), pow(s, 26.) * .8 + pow(s, 5.) * .16); }`;
const STILL = HAZE + /* glsl */`
void still(vec3 rd, out vec3 col, out float dist, out vec4 e){
  e = vec4(0.); dist = SKY; float y = rd.y, x = rd.x / -rd.z, near = max(dot(rd, SUN), 0.);
  col = mix(vec3(.62, .25, .09), vec3(.2, .13, .17), smoothstep(.02, .22, y)); col = mix(col, vec3(.05, .09, .19), smoothstep(.12, .37, y));
  col = mix(col * .55, col, pow(near, 8.)) + vec3(2.6, 1.3, .45) * pow(near, 420.) * .9 + vec3(.9, .36, .09) * pow(near, 22.) * .34;
  float wisps = fbm(vec2(x * 3. + fbm(vec2(x, y) * 6., 4), y * 15.), 6); col += vec3(.42, .15, .1) * smoothstep(.5, .8, wisps) * smoothstep(.06, .2, y) * .5;
  // Rows of trees, each nearer one darker, crisper and taller, opening out in the middle.
  for (int i = 0; i < 5; i++) {
    float k = float(i), f = 5. + k * 1.6, away = smoothstep(.0, .5 + .1 * k, abs(x + .06 * sin(k * 2.)));
    float crown = pow(1. - abs(noise(vec2(x * f + k * 13., 2.)) * 2. - 1.), .6);
    float top = .012 + k * .006 + (crown * .085 + .02) * (.4 + .3 * k) * (.35 + 1.15 * away) + away * .04 * k;
    vec2 q = vec2(x, y) * (46. - k * 5.); float leaf = fbm(q + k * 5., 6);
    top += (leaf - .5) * (.05 + .016 * k) + (noise(q * 5.) - .5) * .006;
    float in_ = smoothstep(.0025, -.0025, y - top);
    // Gaps between the leaves let the sky through near the top.
    in_ *= 1. - smoothstep(.62, .7, fbm(q * 1.7 + 20., 5)) * smoothstep(-.09, -.01, y - top) * .9;
    vec3 leafy = mix(vec3(.012, .022, .014), vec3(.055, .075, .025), leaf * leaf) * (1. + 2. * smoothstep(.03, -.0, top - y) * (leaf)) ;
    leafy += vec3(.5, .24, .06) * smoothstep(.025, 0., top - y) * pow(near, 10.) * .55;
    vec3 c = mix(haze(rd) * .9, leafy, .28 + .16 * k); if (in_ > .5) dist = 95. - k * 13.; col = mix(col, c, in_);
  }
  float t = ${GROUND.toFixed(1)} / rd.y;
  if (y < 0. && t < 130.) { vec3 p = EYE + rd * t; float n = fbm(p.xz * 1.6, 6);
    vec3 lawn = mix(vec3(.012, .022, .008), vec3(.05, .07, .018), n) * (1. + 1.4 * smoothstep(5., 0., abs(p.x + 1.)));
    lawn += vec3(.5, .27, .06) * pow(near, 20.) * n * .4; col = mix(lawn, vec3(.02, .03, .013) + haze(rd) * .2, smoothstep(9., 40., t)); dist = t; }
}`;
const ALIVE = HAZE + /* glsl */`
void alive(vec3 rd, inout vec3 col, inout float dist, vec4 e){
  // Low sun raking through the trees, thicker further away.
  vec2 s = vec2(SUN.x, SUN.y) / -SUN.z, v = vec2(ndc.x * aspect * T, ndc.y * T) - s; float a = atan(v.y, v.x), r = length(v);
  float beam = pow(fbm(vec2(a * 5.5, time * .035), 4), 2.2) * 1.6 + pow(noise(vec2(a * 19. + 4., time * .06)), 3.) * .35;
  col += vec3(1., .55, .22) * beam * exp(-r * 4.6) * .34 * smoothstep(7., 20., dist);
  col += vec3(.6, .34, .16) * smoothstep(.45, .8, fbm(vec2(rd.x * 9. - time * .02, rd.y * 34.), 4)) * exp(-pow((rd.y + .035) * 22., 2.)) * smoothstep(8., 22., dist) * .3;
}`;

/** Everything that grows shares one light: low sun from behind, shining through leaves and petals. */
const plant = (uniforms, move) => new THREE.ShaderMaterial({
  side: THREE.DoubleSide, uniforms,
  vertexShader: `attribute vec4 at; attribute vec3 tint; uniform float t, wide; varying vec3 w, n, c; varying float k;
    ${move}
    float gust(vec2 p){ return sin(t * 1.1 + p.x * .7 + p.y * .4) * .6 + sin(t * 2.3 + p.x * 1.9) * .25 + sin(t * 3.7 + p.y * 3.) * .12; }
    void main(){ grow(w, n, c, k); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
  fragmentShader: `${HAZE} varying vec3 w, n, c; varying float k; void main(){ vec3 v = w - cameraPosition; float d = length(v); vec3 rd = v / d, m = normalize(n); if (dot(m, rd) > 0.) m = -m;
    float through = pow(max(dot(-m, SUN), 0.), 1.2), face = max(dot(m, normalize(vec3(-.35, .8, .5))), 0.), toSun = pow(max(dot(rd, normalize(SUN + vec3(0., -.2, 0.))), 0.), 6.);
    vec3 l = vec3(.15, .2, .27) * (.3 + face) + vec3(1.7, .85, .3) * through * (.35 + toSun) + vec3(.5, .3, .13) * pow(1. - abs(dot(m, rd)), 3.) * toSun;
    gl_FragColor = vec4(mix(c * l * mix(.12, 1., smoothstep(0., .75, k)), haze(rd) * .7, smoothstep(9., 48., d) * .6), 1.); }`,
});
const instanced = (g, at) => {
  const out = new THREE.InstancedBufferGeometry();
  out.index = g.index;
  for (const k of Object.keys(g.attributes)) if (k !== 'uv') out.attributes[k] = g.attributes[k];
  out.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  out.instanceCount = at.length / 4;
  return out;
};
const ROOT = `vec3 root(){ return vec3(at.x * wide * (${DEPTH.toFixed(3)} - at.y) / ${DEPTH.toFixed(3)}, ${GROUND.toFixed(1)}, at.y); }`;

function grass(uniforms) {
  const pos = [], idx = [], S = 4;
  for (let i = 0; i <= S; i++) { const k = i / S; pos.push(-(1 - k ** 1.6), k, 0, 1 - k ** 1.6, k, 0); if (i < S) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const at = [], n = small ? 9000 : 19000;
  for (let i = 0; i < n; i++) { const x = rnd(-1.12, 1.12), z = 4.6 - Math.random() ** 1.25 * 24; at.push(x, z, rnd(0.45, 1) * (0.42 + Math.min(Math.abs(x), 1) ** 1.6 * 0.75), Math.random()); }
  const m = new THREE.Mesh(instanced(g, at), plant(uniforms, `${ROOT} float gust(vec2 p);
    void grow(out vec3 w, out vec3 n, out vec3 c, out float k){ k = position.y; vec3 r = root(); float a = at.w * 6.283, lean = .25 + fract(at.w * 17.) * .55, h = at.z; vec2 d = vec2(cos(a), sin(a));
      float b = k * k * h; vec2 o = d * b * lean + vec2(.16, .04) * gust(r.xz) * b; w = r + vec3(o.x - d.y * position.x * .019, k * h * (1. - lean * k * .3), o.y + d.x * position.x * .019);
      n = normalize(vec3(d.x, .35, d.y)); float s = fract(at.w * 43.); c = mix(vec3(.09, .17, .035), vec3(.24, .3, .06), s) * (.7 + k * .6); if (s > .93) c = vec3(.38, .31, .12); }`));
  m.frustumCulled = false;
  return m;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** One petal along +x from the origin: cupped, with a soft point. */
function petal(long, wide, cup, lift, color, heart) {
  const g = new THREE.PlaneGeometry(1, 1, 5, 2), p = g.attributes.position, tint = [], a = new THREE.Color(color), b = new THREE.Color(heart ?? color);
  for (let i = 0; i < p.count; i++) {
    const k = p.getX(i) + 0.5, s = p.getY(i) * 2, w = wide * Math.sin(Math.PI * Math.min(0.12 + k * 0.86, 1)) ** 0.65;
    p.setXYZ(i, long * k, Math.sin(k * Math.PI * 0.6) * lift - k * k * lift * 0.35 + s * s * cup, s * w * 0.5);
    tint.push(...b.clone().lerp(a, Math.min(k * 1.9, 1)).multiplyScalar(0.88 + 0.12 * Math.cos(s * 9)).toArray());
  }
  g.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
  return g;
}
const painted = (g, color) => { const c = new THREE.Color(color); g.setAttribute('tint', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => c.toArray()).flat(), 3)); return g; };
/** Stem, leaves and a head, one unit tall. */
function flower(head, leaves = 3) {
  const bend = new THREE.CatmullRomCurve3([V(0, 0, 0), V(0.03, 0.4, 0.02), V(-0.02, 0.8, 0), V(0, 1, 0.02)]);
  const parts = [painted(new THREE.TubeGeometry(bend, 6, 0.011, 5), '#4d6b25')];
  for (let i = 0; i < leaves; i++) { const l = petal(0.34, 0.075, 0.02, 0.16, '#5d8a2c', '#3c5c1c'); l.rotateZ(0.5); l.rotateY(i * 2.3); l.translate(0, 0.1 + i * 0.16, 0); parts.push(l); }
  for (const h of head()) { h.translate(0, 1, 0.02); parts.push(h); }
  return mergeGeometries(parts.map((p) => { const q = p.index ? p.toNonIndexed() : p; q.deleteAttribute('uv'); return q; }));
}
const ringOf = (n, make, tilt = 0.5) => Array.from({ length: n }, (_, i) => { const p = make(i); p.rotateY((i / n) * Math.PI * 2); p.rotateX(tilt); return p; });
const KINDS = [
  () => flower(() => { const eye = painted(new THREE.SphereGeometry(0.042, 10, 6), '#f0ae22'); eye.scale(1, 0.6, 1); eye.rotateX(0.7); return [...ringOf(17, () => petal(0.17, 0.05, 0.004, rnd(0.01, 0.035), '#fffaf0', '#f4ead0'), 0.7), eye]; }),
  () => flower(() => [0, 1, 2].flatMap((r) => ringOf(6 + r, (i) => { const p = petal(0.15 - r * 0.025, 0.12, 0.03, 0.05, r ? '#f07a90' : '#ffa6b4', '#c22a4e'); p.rotateZ(0.35 + r * 0.42); p.rotateY(r * 0.5); return p; }, 0.35))),
  () => flower(() => Array.from({ length: 46 }, (_, i) => { const k = i / 46, p = petal(0.055, 0.042, 0.008, 0.02, i % 3 ? '#8a6cf0' : '#b79bff', '#4c34a8'); p.rotateZ(0.5); p.rotateY(i * 2.4); p.translate(Math.cos(i * 2.4) * -0.014, 0.12 - k * 0.42, 0); return p; }), 2),
  () => flower(() => { const eye = painted(new THREE.SphereGeometry(0.03, 8, 6), '#1c130f'); eye.rotateX(0.5); return [...[0, 1].flatMap((r) => ringOf(4, () => { const p = petal(0.17, 0.2, 0.035, 0.07, '#ff5a2a', '#9c1408'); p.rotateZ(0.22 + r * 0.2); p.rotateY(r * 0.78); return p; }, 0.5)), eye]; }),
];

/** A leafy bough or hedge: thousands of leaves around a set of soft blobs. */
function leaves(uniforms, blobs, n) {
  const at = [];
  for (let i = 0; i < n; i++) { const [side, x, y, z, r] = blobs[i % blobs.length], d = V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(r * rnd(0.55, 1) ** 0.5); at.push(side * 100 + x + d.x, y + d.y * 0.75, z + d.z * 0.7, Math.random()); }
  return new THREE.Mesh(instanced(painted(petal(0.24, 0.13, 0.02, 0.05, '#fff'), '#ffffff'), at), plant(uniforms, `uniform float edge; float gust(vec2 p);
    void grow(out vec3 w, out vec3 n, out vec3 c, out float k){ float a = at.w * 6.283, b = fract(at.w * 31.) * 6.283, side = sign(at.x); vec3 o = vec3(at.x - side * 100., at.yz);
      o.x = side * (wide * (${DEPTH.toFixed(3)} - o.z) / ${DEPTH.toFixed(3)} + o.x * edge);
      mat2 A = mat2(cos(a), sin(a), -sin(a), cos(a)), B = mat2(cos(b), sin(b), -sin(b), cos(b)); vec3 p = position, q = normal; p.xz = A * p.xz; q.xz = A * q.xz; p.xy = B * p.xy; q.xy = B * q.xy;
      w = o + p * (.8 + fract(at.w * 77.) * .5) + vec3(.07, .03, 0.) * gust(o.xy + at.w * 3.); n = q; k = .5 + fract(at.w * 11.) * .5; c = mix(vec3(.05, .1, .025), vec3(.2, .27, .05), fract(at.w * 53.)); }`));
}

function motes(time) {
  const n = 90, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), s = new Float32Array(n);
  for (let i = 0; i < n; i++) { p.set([rnd(-7, 7), rnd(-3.2, 3), rnd(-9, 5)], i * 3); s[i] = Math.random(); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(s, 1));
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: time },
    vertexShader: 'attribute float seed; uniform float t; varying float k; void main(){ vec3 p = position + vec3(sin(t * .3 + seed * 40.), sin(t * .23 + seed * 70.) * .6, cos(t * .27 + seed * 20.) * .6); k = .2 + .8 * pow(.5 + .5 * sin(t * (.6 + seed) + seed * 90.), 3.); vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = projectionMatrix[1][1] * (16. + 26. * seed) / -v.z; }',
    fragmentShader: 'varying float k; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(1.6, 1.05, .45, k * (smoothstep(.5, 0., d) * .35 + smoothstep(.14, .04, d))); }',
  }));
  pts.frustumCulled = false;
  return pts;
}

export function garden() {
  const group = new THREE.Group(), painting = new Painting(STILL, ALIVE), t = painting.uniforms.time, uniforms = { t, wide: { value: 4 }, edge: { value: 1 } };
  group.add(painting.mesh, grass(uniforms), motes(t));
  // Beds of flowers rise towards both edges and leave a clearing between them.
  KINDS.forEach((make, kind) => {
    const at = [], n = (small ? [70, 50, 70, 44] : [130, 90, 130, 80])[kind];
    for (let i = 0; i < n; i++) {
      const drift = [0, 2.1, 4, 5.2][kind], z = 3.4 - Math.random() ** 1.2 * 15, x = (Math.random() < 0.5 ? -1 : 1) * (0.16 + 0.95 * Math.random() ** 0.7 + 0.08 * Math.sin(z * 1.3 + drift));
      at.push(x, z, (0.55 + Math.min(Math.abs(x), 1) * 1.1) * rnd(0.75, 1.15), Math.random());
    }
    const m = new THREE.Mesh(instanced(make(), at), plant(uniforms, `${ROOT} float gust(vec2 p);
      void grow(out vec3 w, out vec3 n, out vec3 c, out float k){ k = position.y; vec3 r = root(); float a = (fract(at.w * 7.) - .5) * 2.4, h = at.z, fat = min(h, 1.15) * 1.25; mat2 A = mat2(cos(a), sin(a), -sin(a), cos(a)); vec3 p = position; vec3 q = normal;
        // Heads keep their size; only the stem is stretched.
        p.y = min(p.y, .72) * h + max(p.y - .72, 0.) * fat; p.xz *= fat; p.xz = A * p.xz; q.xz = A * q.xz; float b = k * k * h; w = r + p + vec3(.14, 0., .05) * gust(r.xz) * b; n = q; c = tint * (.85 + .3 * fract(at.w * 91.)); }`));
    m.frustumCulled = false;
    group.add(m);
  });
  const frame = leaves(uniforms, [[-1, 0, 3.6, 0, 1.1], [-1, 0.9, 3, -1, 1], [-1, -0.9, 4.2, -0.5, 0.9], [1, 0, 3.8, -0.5, 1.1], [1, 0.8, 2.9, -1.4, 1.1], [1, -1, 4.4, -1, 0.9], [-1, 0.7, -2, -4, 1.5], [1, 0.8, -1.8, -4.5, 1.6]], small ? 2600 : 4200);
  frame.frustumCulled = false;
  group.add(frame);
  return {
    group,
    layout(...size) { painting.layout(...size); uniforms.wide.value = Math.max(halfWidth(size[0], 0), 1.9); uniforms.edge.value = Math.min(0.55 + size[0] * 0.4, 1.2); },
    update(time) { t.value = time; },
  };
}
