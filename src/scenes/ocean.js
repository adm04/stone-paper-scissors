import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Painting, MARCH } from './painting.js';
import { halfWidth, rnd, small } from './view.js';

const WATER = /* glsl */`vec3 water(float y){ return mix(vec3(.004, .035, .062), vec3(.022, .2, .26), smoothstep(-.28, .42, y)) + vec3(.12, .42, .4) * pow(smoothstep(.1, .5, y), 2.); }
vec3 sunk(vec3 c, vec3 rd, float d){ return c * exp(-d * vec3(.15, .045, .034)) + water(rd.y) * (1. - exp(-max(d - 3., 0.) * .055)); }`;
const STILL = WATER + /* glsl */`
float reef(vec2 p){ return smoothstep(.5, .72, fbm(p * .19 + 3.1, 4) + smoothstep(1.5, 8., abs(p.x + sin(p.y * .3))) * .3 - .16); }
float H(vec2 p, int n){
  float sand = -3.75 + .28 * sin(p.x * .32 + .7) + .22 * sin(p.y * .37 + p.x * .2) + sin(p.y * 5.5 + fbm(p * .7, 3) * 9.) * .022;
  float k = reef(p); if (k <= 0.) return sand;
  vec2 w = p + (vec2(noise(p * .9), noise(p * .9 + 7.)) - .5) * 1.5;
  float lump = 1. - ridge(w * .75, n), knob = 1. - abs(noise(p * 3.3) * 2. - 1.);
  return sand + k * (.35 + fbm(p * .3, 3) * 1.7 + lump * .75) + k * knob * .16;
}` + MARCH + /* glsl */`
void still(vec3 rd, out vec3 col, out float dist, out vec4 e){
  e = vec4(0.); dist = march(rd, 70.); col = water(rd.y); if (dist >= SKY) return;
  vec3 p = EYE + rd * dist; vec2 q = p.xz; vec3 n = slope(q, .0035 * dist, 8); float k = reef(q);
  float hollow = clamp(.45 + (p.y - (H(q + vec2(.45, 0), 4) + H(q - vec2(.45, 0), 4) + H(q + vec2(0, .45), 4) + H(q - vec2(0, .45), 4)) * .25) * 1.5, .1, 1.1);
  vec3 sand = mix(vec3(.5, .43, .3), vec3(.72, .64, .47), fbm(q * 3., 5)) * (.8 + .3 * noise(q * 45.));
  // Rock crusted with growth: each patch of the reef has its own colour.
  vec2 s = q + p.y * vec2(.9, .55); float patch_ = noise(s * .85 + 5.), polyps = smoothstep(.35, .75, noise(s * 11.)) * .6 + noise(s * 24.) * .5;
  vec3 growth = patch_ < .36 ? vec3(.75, .2, .24) : patch_ < .5 ? vec3(.85, .42, .13) : patch_ < .64 ? vec3(.42, .2, .56) : vec3(.3, .42, .18);
  vec3 rock = mix(vec3(.15, .14, .12), growth, smoothstep(.36, .6, fbm(s * 1.9 + 8., 5)) * smoothstep(.0, .5, n.y)) * (.45 + polyps);
  vec3 base = mix(sand, rock, smoothstep(.02, .3, k));
  col = base * (vec3(.5, .8, .85) * max(dot(n, normalize(vec3(.15, 1., .25))), 0.) * 1.5 + vec3(.12, .2, .24)) * hollow;
  col = sunk(col, rd, dist);
  e = vec4(base * max(n.y, 0.) * hollow, 1.);
}`;
const ALIVE = WATER + /* glsl */`
float net(vec2 p){ float s = 1.; for (int i = 0; i < 3; i++) { vec2 w = p + vec2(sin(p.y * 1.7 + time * .8 + float(i)), cos(p.x * 1.6 - time * .7)) * .32; s = min(s, abs(noise(w * 1.25 + time * .11 * float(i + 1)) - .5) * 2. + .03 * float(i)); p = TURN * p * 1.25 + 3.; } return pow(1. - s, 9.); }
void alive(vec3 rd, inout vec3 col, inout float dist, vec4 e){
  if (e.w > .5) { vec3 p = EYE + rd * dist; vec2 q = p.xz + p.y * .35; col += e.rgb * vec3(1.1, 1.75, 1.6) * net(q * .95) * 1.5 * exp(-dist * vec3(.15, .055, .045)); }
  else col = water(rd.y + (fbm(rd.xy * vec2(6., 14.) + time * .06, 4) - .5) * .06);
  // Sunbeams fanning out from a point above the surface.
  vec2 v = vec2(ndc.x * aspect * T + .16, .95 - ndc.y * T); float a = v.x / v.y;
  float beam = pow(fbm(vec2(a * 9. + time * .05, time * .07), 3), 2.4) * 1.5 + pow(noise(vec2(a * 27. - time * .09, time * .13 + 5.)), 4.) * .4;
  col += vec3(.14, .46, .46) * beam * smoothstep(1.5, .5, v.y) * smoothstep(1.2, .2, abs(a)) * mix(.35, .75, smoothstep(6., 26., dist));
  // The underside of the surface, seen at a slant.
  if (rd.y > .16) { vec2 q = rd.xz / rd.y * 4.; col += vec3(.45, .85, .8) * net(q * .55) * smoothstep(.18, .36, rd.y) * .6; }
}`;

const FOG = /* glsl */`${WATER}
vec4 finish(vec3 c, vec3 w){ vec3 d = w - cameraPosition; float l = length(d); return vec4(sunk(c, d / l, l), 1.); }`;
const mat = (uniforms, vertexShader, fragmentShader) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms, vertexShader, fragmentShader: FOG + fragmentShader });
const seabed = (x, z) => -3.75 + 0.28 * Math.sin(x * 0.32 + 0.7) + 0.22 * Math.sin(z * 0.37 + x * 0.2);

function kelp(time) {
  const N = 22, one = new THREE.PlaneGeometry(1, 1, 2, 26);
  one.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = one.index;
  g.attributes.position = one.attributes.position;
  const at = [], n = small ? 70 : 110;
  for (let i = 0; i < n; i++) { const side = Math.random() < 0.5 ? -1 : 1, clump = Math.floor(rnd(0, 5)); at.push(side, [0.05, 0.45, 0.9, 1.5, 2.3][clump] + rnd(-0.22, 0.22), [-1.2, -4, -7, -10.5, -14][clump] + rnd(-0.6, 0.6), Math.random()); }
  g.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  g.instanceCount = n;
  const m = mat({ t: time, wide: { value: 1 } }, `attribute vec4 at; uniform float t, wide; varying vec3 w; varying vec3 l; void main(){
    float k = position.y, tall = 3.6 + at.w * 4.6, ph = at.w * 40.; float edge = wide * (${DEPTHS} - at.z) / ${DEPTHS}; vec3 root = vec3(at.x * (edge * .98 - at.y * min(wide / 4., 1.2) + .2), -4.6, at.z);
    float s = sin(t * .6 + ph * .1 + root.x * .6 - k * 3.2) * .55 + sin(t * 1.05 + ph - k * 6.) * .22;
    float twist = ph + k * 5. + sin(t * .4 + ph) * .5, girth = .17 * pow(sin(3.1416 * min(k * .93 + .07, 1.)), .5) * (.8 + .35 * sin(k * 46. + ph));
    vec3 p = root + vec3(s * k * 1.25 + cos(twist) * position.x * girth * 2., k * tall, sin(ph) * k * .6 + sin(twist) * position.x * girth * 2.);
    w = p; l = vec3(k, abs(cos(twist)), position.x); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
  `varying vec3 w, l; void main(){ float vein = .75 + .25 * smoothstep(0., .12, abs(l.z)); vec3 c = mix(vec3(.05, .075, .015), vec3(.34, .36, .06), l.x) * vein * (.35 + .75 * l.y) * (.5 + l.x * 1.3); gl_FragColor = finish(c, w); }`);
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

/** Coral that forks again and again. */
function coral(color, seed) {
  const parts = [];
  const grow = (from, dir, long, thick, level) => {
    const to = from.clone().addScaledVector(dir, long), g = new THREE.CylinderGeometry(thick * 0.74, thick, long, 6, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    g.translate(...from.clone().lerp(to, 0.5).toArray());
    parts.push(g);
    if (!level) { const tip = new THREE.SphereGeometry(thick * 0.8, 6, 5); tip.translate(...to.toArray()); parts.push(tip); return; }
    for (let i = 0; i < (level > 2 ? 3 : 2); i++) grow(to, dir.clone().add(new THREE.Vector3(rnd(-0.75, 0.75), rnd(0, 0.45), rnd(-0.6, 0.6))).normalize(), long * rnd(0.68, 0.86), thick * 0.74, level - 1);
  };
  for (let i = 0; i < 4; i++) grow(new THREE.Vector3(rnd(-0.12, 0.12), 0, rnd(-0.12, 0.12)), new THREE.Vector3(rnd(-0.6, 0.6), 1, rnd(-0.5, 0.5)).normalize(), 0.34, 0.075, 4);
  const m = mat({ c: { value: new THREE.Color(color) } }, 'varying vec3 w, n; varying float k; void main(){ vec4 q = modelMatrix * vec4(position, 1.); w = q.xyz; k = position.y; n = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * q; }',
    'uniform vec3 c; varying vec3 w, n; varying float k; void main(){ vec3 a = c * (.25 + .85 * smoothstep(0., 1.4, k)) * (.4 + .9 * max(n.y * .7 + .3, 0.)) + c * .25 * smoothstep(1., 1.7, k); gl_FragColor = finish(a, w); }');
  return new THREE.Mesh(mergeGeometries(parts), m);
}

function fish(time) {
  const body = new THREE.SphereGeometry(1, 20, 12), p = body.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), thin = 1 - 0.55 * Math.max(-x, 0) ** 1.4; p.setXYZ(i, x * 0.5, p.getY(i) * 0.23 * thin, p.getZ(i) * 0.085 * thin); }
  const fin = (pts) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap(([x, y]) => [x, y, 0]), 3)); g.computeVertexNormals(); return g; };
  body.deleteAttribute('uv');
  const shape = mergeGeometries([body.toNonIndexed(), fin([[-0.42, 0, 0], [-0.78, 0.25], [-0.66, 0], [-0.42, 0], [-0.66, 0], [-0.78, -0.25], [0.12, 0.2], [-0.12, 0.4], [-0.28, 0.13], [0.05, -0.2], [-0.12, -0.34], [-0.2, -0.15]])]);
  const g = new THREE.InstancedBufferGeometry(), n = small ? 46 : 74, at = [];
  g.attributes.position = shape.attributes.position;
  g.attributes.normal = shape.attributes.normal;
  for (let i = 0; i < n; i++) { const school = i % 3; at.push(rnd(-1.7, 1.7), [2.3, -0.6, 1][school] + rnd(-0.75, 0.75), [-9, -5, -16][school] + rnd(-1.3, 1.3), school + Math.random() * 0.98); }
  g.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  g.instanceCount = n;
  const m = mat({ t: time, wide: { value: 1 } }, `attribute vec4 at; uniform float t, wide; varying vec3 w, n; varying vec2 b; varying float kind; void main(){
    float s = floor(at.w), r = fract(at.w), dir = s == 1. ? -1. : 1., range = wide * (${DEPTHS} - at.z) / ${DEPTHS} + 5.;
    float x = (mod(t * (.55 + .13 * s) + s * 7., range * 2.) - range + at.x) , size = .55 + r * .3; vec3 p = position * size;
    p.z += sin(p.x * 5. - t * 8. - r * 40.) * .07 * (.5 - p.x); p.x *= dir;
    vec3 c = vec3(x * dir, at.y + sin(t * .5 + x * .4 + r * 6.) * .3, at.z + cos(t * .37 + r * 9.) * .3);
    w = c + p; n = vec3(normal.x * dir, normal.yz); b = position.xy; kind = s; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
  `varying vec3 w, n; varying vec2 b; varying float kind; void main(){ vec3 m = normalize(n); if (m.z < 0.) m = -m;
    float bars = smoothstep(.03, .05, abs(abs(b.x - .02) - .2)); vec3 c = kind < .5 ? mix(vec3(.95), vec3(1., .32, .04), bars) : kind < 1.5 ? mix(vec3(.95, .8, .12), vec3(.1, .22, .75), smoothstep(-.35, -.1, b.x)) : vec3(.55, .66, .72);
    c *= .55 + .5 * smoothstep(.2, -.15, b.y) * .4 + max(m.y, 0.) * .9; if (length(b - vec2(.35, .035)) < .035) c = vec3(.01); gl_FragColor = finish(c * 1.15, w); }`);
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

function bubbles(time) {
  const g = new THREE.BufferGeometry(), n = 90, a = new Float32Array(n * 3), s = new Float32Array(n);
  for (let i = 0; i < n; i++) { const stream = i % 3; a.set(stream ? [[-2.4, 2.7][stream - 1] + rnd(-0.25, 0.25), 0, rnd(-5, -4)] : [rnd(-7, 7), 0, rnd(-9, 4)], i * 3); s[i] = Math.random(); }
  g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(s, 1));
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: time },
    vertexShader: 'attribute float seed; uniform float t; varying float k; void main(){ float f = fract(t * (.05 + seed * .04) + seed * 7.); vec3 p = position + vec3(sin(t * 1.4 + seed * 50. + f * 9.) * .14, -4. + f * 9.5, 0.); k = smoothstep(0., .06, f) * smoothstep(1., .85, f); vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = projectionMatrix[1][1] * (26. + 60. * seed * seed) / -v.z * (.6 + f * .6); }',
    fragmentShader: 'varying float k; void main(){ vec2 p = gl_PointCoord * 2. - 1.; float d = length(p); if (d > 1.) discard; float a = pow(d, 5.) * .55 * smoothstep(1., .9, d) + smoothstep(.3, .1, length(p + vec2(.35, .4))) * .8 + .05; gl_FragColor = vec4(vec3(.6, 1., 1.) * a, a) * k; }',
  }));
  pts.frustumCulled = false;
  return pts;
}

const DEPTHS = '10.99';
export function ocean() {
  const group = new THREE.Group(), painting = new Painting(STILL, ALIVE), time = painting.uniforms.time;
  const weed = kelp(time), school = fish(time);
  const corals = [['#e8506a', 0.62, -2.2, 1.25, -1], ['#f08a3a', 0.35, -4.4, 1.1, 1], ['#a45bd8', 0.8, -3.2, 1.4, 1], ['#f2c14a', 0.55, -7, 1.7, -1], ['#ff7fb0', 0.2, -8.5, 1.3, 1]].map(([c, x, z, s, side]) => { const m = coral(c); m.scale.setScalar(s); m.rotation.y = rnd(0, 6); group.add(m); return { m, x, z, side }; });
  group.add(painting.mesh, weed, school, bubbles(time));
  return {
    group,
    layout(...size) {
      painting.layout(...size);
      weed.material.uniforms.wide.value = school.material.uniforms.wide.value = halfWidth(size[0], 0);
      for (const { m, x, z, side } of corals) { m.position.x = side * halfWidth(size[0], z) * x; m.position.z = z; m.position.y = seabed(m.position.x, z) - 0.1; }
    },
    update(t) { time.value = t; },
  };
}
