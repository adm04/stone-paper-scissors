import * as THREE from 'three';
import { Painting, MARCH } from './painting.js';
import { rnd } from './view.js';

const PLACE = /* glsl */`const float LAVA = -3.3; const vec2 PEAK = vec2(3., -60.); const float TOP = 10.5;`;
const STILL = PLACE + /* glsl */`
float H(vec2 p, int n){
  vec2 c = p - PEAK; float r = length(c), body = exp(-pow(r / 13.5, 1.05)) * 19.;
  float cone = min(body, 14.6) - smoothstep(3.4, .8, r) * 2.5;
  float ang = atan(c.x, c.y);
  cone += (ridge(vec2(ang * 5.5, r * .09) + 4., n) - .45) * smoothstep(1., 9., r) * min(body, 9.) * .42 + (fbm(p * .55, n) - .5) * smoothstep(0., 4., body) * 1.4;
  vec2 w = p + (vec2(noise(p * .23), noise(p * .23 + 9.)) - .5) * 4.;
  float plain = (fbm(w * .27 + 2.3, n) - .47) * 6.2 + (ridge(w * .8, n) - .4) * .8;
  float bend = 2.6 * sin(p.y * .13 + .6) + 1.1 * sin(p.y * .33);
  plain -= smoothstep(4.2, .6, abs(p.x - bend)) * 3.;
  plain += smoothstep(3., 11., abs(p.x) + p.y * .12) * 2.1;
  float hills = ridge(p * .045 + 5., n) * smoothstep(14., 46., abs(p.x - 3.)) * smoothstep(-16., -50., p.y) * 13.;
  return LAVA + max(plain * smoothstep(-46., -26., p.y), cone - .8) + hills;
}` + MARCH + /* glsl */`
void still(vec3 rd, out vec3 col, out float dist, out vec4 e){
  e = vec4(0.); col = vec3(0.);
  dist = march(rd, 170.);
  float tl = (LAVA - EYE.y) / rd.y;
  if (rd.y < 0. && tl < dist) { dist = tl; vec2 q = (EYE + rd * tl).xz; e = vec4(LAVA - H(q, 6), 0., 0., 1.); return; }
  if (dist >= SKY) return;
  vec3 p = EYE + rd * dist; vec2 q = p.xz;
  vec3 n = slope(q, .004 * dist, 8), broad = slope(q, .5, 4);
  float up = p.y - LAVA; vec2 s = q + p.y * vec2(.8, .6); float crack = ridge(s * 1.6, 7) * smoothstep(.1, .5, fbm(s * 4., 5));
  vec3 rock = mix(vec3(.028, .026, .03), vec3(.085, .07, .066), fbm(s * 1.7, 6)) * (.3 + crack * 1.5);
  float hollow = clamp(.35 + (p.y - (H(q + vec2(.7, 0), 3) + H(q - vec2(.7, 0), 3) + H(q + vec2(0, .7), 3) + H(q - vec2(0, .7), 3)) * .25) * .9, .12, 1.);
  col = rock * vec3(.45, .55, .85) * (max(dot(n, normalize(vec3(-.5, .75, .35))), 0.) * 1.7 + .22) * hollow;
  // Light thrown up by the lava: strongest low down and on faces that lean over it.
  float warm = exp(-up * 1.15) * (1.1 - n.y * .8 + (1. - broad.y));
  float low = smoothstep(.2, -1.2, H(q + broad.xz * 1.4, 3) - LAVA);
  col += rock * vec3(3.6, .72, .11) * warm * (1. + 2.4 * low);
  // Streams running down the cone.
  vec2 c = q - PEAK; float r = length(c), a = atan(c.x, c.y), way = a + (noise(vec2(r * .35, 3.)) - .5) * .9 + (noise(vec2(r * 1.3, 8.)) - .5) * .16;
  float stream = 0.; for (int i = 0; i < 5; i++) { float at = -.95 + float(i) * .47 + .13 * sin(float(i) * 7.); float wide = (.035 + .05 * hash(vec2(float(i), 2.))) * (1. + 2.5 / max(r, 1.)); stream = max(stream, smoothstep(wide, wide * .2, abs(way - at)) * smoothstep(9. + 14. * hash(vec2(float(i), 5.)), 5., r)); }
  stream = max(stream, smoothstep(3.4, 2.4, r)) * step(r, 26.);
  e = vec4(-1., stream, r, 0.);
  col += rock * vec3(5., 1., .2) * exp(-max(r - 2., 0.) * .22) * smoothstep(-46., -52., q.y + r * .1) * .8;
  float fog = 1. - exp(-max(dist - 6., 0.) * .0125);
  col = mix(col, vec3(.052, .02, .022), fog);
}`;
const ALIVE = PLACE + /* glsl */`
vec3 glow(float h){ return vec3(5.2, .95, .1) * h * h + vec3(3.4, 2.1, .5) * pow(h, 6.) + vec3(.5, .02, 0.) * h; }
void alive(vec3 rd, inout vec3 col, inout float dist, vec4 e){
  float breath = .86 + .14 * sin(time * .7) * sin(time * .43 + 1.);
  vec3 air = vec3(0.); float open = clamp((dist - 60.) / 340., 0., 1.); // part sky along the outline of the land
  if (dist > 172.) {
    // Sky, and the plume rolling out of the crater, lit from below.
    vec3 at = EYE + rd * ((EYE.z - PEAK.y) / -rd.z); vec2 v = at.xy - vec2(PEAK.x, TOP - .6);
    air = mix(vec3(.05, .017, .02), vec3(.006, .007, .015), smoothstep(-.02, .3, rd.y));
    air += vec3(.012, .01, .02) * fbm(rd.xy * vec2(5., 12.) + time * .012, 4);
    float rise = max(v.y, 0.); vec2 q = vec2((v.x - rise * .28 - sin(rise * .16 - time * .16) * rise * .05) / (2.1 + rise * .42), rise * .16);
    vec2 f = vec2(q.x * 1.5, rise * .23 - time * .34); f += (vec2(fbm(f * 1.3 + 3., 3), fbm(f * 1.3 + 11., 3)) - .5) * 1.5;
    float puff = fbm(f, 5), body = smoothstep(1.15, .1, abs(q.x) + (.5 - puff) * 1.5) * smoothstep(-.4, .5, v.y);
    float edge = clamp((puff - fbm(f + vec2(.1, .22), 4)) * 3.4 + .4, 0., 1.);
    vec3 smoke = vec3(.035, .03, .036) * (.35 + edge) + vec3(1.5, .3, .06) * exp(-rise * .24) * (.25 + edge) * breath + vec3(.16, .035, .02) * exp(-rise * .07) * edge;
    air = mix(air, smoke, clamp(body * 1.25, 0., .96));
    air += vec3(1.5, .3, .05) * exp(-dot(v * vec2(.24, .3), v * vec2(.24, .3))) * .42 * breath;
    col += air * open;
  } else if (e.w > .5) {
    vec3 p = EYE + rd * dist; float far = dist * .012;
    // Dark plates of crust drifting towards you over bright rock.
    vec2 q = p.xz * .62; q.y -= time * .085; vec2 bend = vec2(fbm(q * .7 + time * .015, 3), fbm(q * .7 + 7.3, 3)) - .5;
    float seams = pow(ridge(q + bend * 1.9, 5), 1.7), fine = ridge(q * 3.1 + bend * 3. - time * .02, 3);
    float shore = smoothstep(.05, .9, e.x), hot = smoothstep(.2, .72, seams * .95 + fine * .16 + bend.x * .5);
    hot = max(hot, smoothstep(.16, .02, e.x) * .85) * mix(.75, 1., shore) * (.92 + .08 * sin(time * 1.3 + p.x + p.z * .5));
    col = mix(vec3(.018, .01, .009) * (.6 + fine), glow(hot), smoothstep(.03, .5, hot)) + vec3(.11, .014, .002);
    col = mix(col, vec3(.6, .11, .025), clamp(far, 0., .7));
  } else {
    float run = noise(vec2(e.z * 1.5 - time * .9, e.y * 3.)) * .5 + noise(vec2(e.z * 4. - time * 2.1, 4.)) * .3;
    col += glow(clamp(e.y * (.55 + run * .7), 0., 1.)) * .8 * smoothstep(.02, .3, e.y);
    col *= mix(1., breath, .35);
  }
}`;

/** Glowing cinders: a slow drift near you, or a fountain out of the crater. */
function cinders(count, fountain) {
  const g = new THREE.BufferGeometry(), a = new Float32Array(count * 3), b = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { a.set([rnd(-1, 1), Math.random(), fountain ? 0 : rnd(-14, 5)], i * 3); b.set([Math.random(), rnd(0.6, 1.4), rnd(-1, 1)], i * 3); }
  g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(b, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } },
    vertexShader: `attribute vec3 seed; uniform float t; varying float k; void main(){ float life; vec3 p;
      ${fountain ? 'life = fract(t * .34 * seed.y + seed.x); float s = life * 3.2; p = vec3(3. + position.x * s * 1.9 + s * .3, 10. + (5.2 + 4. * position.y) * s - 3.1 * s * s, -59.);' : 'life = fract(t * .055 * seed.y + seed.x); p = vec3(position.x * 9. + sin(t * .7 * seed.y + seed.x * 40.) * .7, -4.5 + life * 11., position.z);'}
      k = smoothstep(0., .08, life) * (1. - smoothstep(.55, 1., life)) * (.55 + .45 * sin(t * 9. * seed.y + seed.x * 60.));
      vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = projectionMatrix[1][1] * ${fountain ? '1.7' : '26. / -v.z'} * (.5 + seed.y * .6); }`,
    fragmentShader: 'varying float k; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(mix(vec3(3.2, .7, .08), vec3(4., 2.4, .9), smoothstep(.22, 0., d)), smoothstep(.5, .1, d) * k); }',
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

export function volcano() {
  const group = new THREE.Group(), painting = new Painting(STILL, ALIVE), near = cinders(110), far = cinders(160, true);
  group.add(painting.mesh, near, far);
  return { group, layout: (...size) => painting.layout(...size), update(t) { painting.uniforms.time.value = near.material.uniforms.t.value = far.material.uniforms.t.value = t; } };
}
