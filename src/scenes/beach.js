import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Painting } from './painting.js';
import { halfWidth, rnd } from './view.js';

const SUN = 'const vec3 SUN = vec3(.0598, .0499, -.997);';
const STILL = SUN + /* glsl */`
void still(vec3 rd, out vec3 col, out float dist, out vec4 e){
  e = vec4(0.); dist = SKY; float y = max(rd.y, 0.), near = max(dot(rd, SUN), 0.);
  // Horizon to zenith at dusk.
  col = mix(vec3(1.25, .47, .17), vec3(.7, .2, .2), smoothstep(0., .075, y));
  col = mix(col, vec3(.24, .1, .22), smoothstep(.05, .17, y));
  col = mix(col, vec3(.045, .045, .14), smoothstep(.13, .36, y));
  col *= mix(.4, .85, pow(near, 14.));
  col += vec3(1.7, .72, .2) * pow(near, 70.) * .55 + vec3(3., 1.6, .6) * pow(near, 900.);
  // Two decks of cloud, lit from underneath by the low sun.
  for (int i = 0; i < 2; i++) {
    float up = float(i); vec2 q = rd.xz / (y + .055 + .03 * up) * (.42 + .3 * up) + up * 17.; q.x *= .62;
    vec2 w = q + (vec2(fbm(q * .8, 4), fbm(q * .8 + 5., 4)) - .5) * 1.5;
    float d = fbm(w * 1.5, 7), towards = fbm((w + vec2(.05, -.22)) * 1.5, 5), cover = smoothstep(.49, .72, d) * smoothstep(.004, .05, y);
    float lit = clamp((d - towards) * 4.5 + .42, 0., 1.);
    vec3 c = mix(vec3(.13, .055, .13), mix(vec3(1.5, .5, .24), vec3(.85, .28, .33), smoothstep(.05, .28, y)), lit * (.45 + .7 * pow(near, 7.)));
    col = mix(col, c, cover * (.86 - .3 * up));
  }
  float sun = smoothstep(.99955, .99972, dot(rd, SUN)); col += vec3(9., 5., 2.) * sun * smoothstep(.0, .012, rd.y);
  col += vec3(.8, .85, 1.) * smoothstep(.9965, 1., hash(floor(rd.xy * 420.))) * smoothstep(.2, .36, y) * .5;
  // Headlands on the horizon.
  float x = rd.x / -rd.z; for (int i = 0; i < 2; i++) { float k = float(i);
    float land = smoothstep(.02 + .1 * k, .5 + .2 * k, (k < .5 ? -x : x) - .05) * (.075 - .025 * k) + (fbm(vec2(x * 26. + k * 9., 1.), 6) - .5) * .022 * smoothstep(.04, .2, abs(x));
    float in_ = smoothstep(.0012, -.0012, rd.y - land) * step(.001, land);
    vec3 c = mix(vec3(.1, .035, .06), vec3(.3, .1, .1), .3 * k + .4 * smoothstep(land, 0., rd.y)); col = mix(col, c, in_); if (in_ > .5) dist = 95. + 30. * k; }
}`;
const ALIVE = SUN + /* glsl */`
const float SEA = -2.2;
float swell(vec2 p){ float s = 0., a = .5; vec2 d = vec2(.35, 1.); for (int i = 0; i < 5; i++) { s += a * noise(p * vec2(.55, 1.15) + d * time * .55); p = TURN * p * 1.95 + 5.; d = vec2(-d.y, d.x) * .85; a *= .5; } return s; }
vec3 skyAt(vec3 r){ r.y = abs(r.y) + .004; vec2 n = r.xy / max(-r.z, .2) / T; n.x /= aspect; n.x = 1. - abs(mod(n.x + 1., 4.) - 2.) * 1. ; return pictureAt(vec2(clamp(n.x, -.98, .98), clamp(n.y, .01, .97))); }
void alive(vec3 rd, inout vec3 col, inout float dist, vec4 e){
  if (rd.y >= -.0005) return;
  // The sand slopes gently under the sea.
  float ts = -1.55 / (rd.y - .05 * rd.z); vec3 s = EYE + rd * ts; float tw = SEA / rd.y;
  float wander = noise(vec2(s.x * .22, 2.)) * 2.2 + noise(vec2(s.x * .7 + 4., time * .05)) * .8;
  float beat = time * .52, reach = sin(beat + noise(vec2(s.x * .16, 7.)) * 1.8), edge = -5.8 + wander + reach * 1.15, high = -5.8 + wander + 1.25;
  if (ts > 0. && s.z > edge) {
    dist = ts; vec2 q = s.xz;
    float soft = smoothstep(16., 5., ts), grain = mix(.5, noise(q * 90.) * .5 + noise(q * 41.) * .5, soft), dune = fbm(q * vec2(.8, 1.1), 5), print = fbm(q * 4., 4);
    vec2 k = q * vec2(1.7, 2.1); vec2 g = vec2(fbm(k + vec2(.1, 0), 5) - fbm(k - vec2(.1, 0), 5), fbm(k + vec2(0, .1), 5) - fbm(k - vec2(0, .1), 5));
    float light = clamp(.62 - (g.y * 1.5 + g.x * .9) * soft, .2, 1.3);
    vec3 dry = mix(vec3(.17, .1, .078), vec3(.27, .16, .11), dune) * (.72 + .4 * grain) * (.8 + .3 * print) * light;
    float wet = smoothstep(high + .9, high - .5, s.z + (dune - .5) * .7), film = wet * smoothstep(edge + 2.6, edge, s.z);
    vec3 n = normalize(vec3(g.x * .5, 1., g.y * .5)), r = reflect(rd, n); float f = .06 + .94 * pow(1. - max(dot(-rd, n), 0.), 5.);
    col = mix(dry, dry * vec3(.32, .3, .36), wet); col += skyAt(r) * wet * (f * .9 + .1) * (.45 + .55 * film);
    float lace = smoothstep(.55, .75, ridge(q * 2.6 + vec2(0., reach * .8), 4)) * smoothstep(edge + 1.1, edge + .1, s.z);
    col = mix(col, vec3(.62, .42, .38), lace * .4);
    float rim = smoothstep(.16, .02, s.z - edge - noise(vec2(s.x * 5., time * .4)) * .12); col = mix(col, vec3(.95, .68, .58), rim * .8);
    return;
  }
  dist = min(tw, 120.); vec3 p = EYE + rd * tw; vec2 q = p.xz; float blur = 1. / (1. + tw * .035 + tw * tw * .0006), off = ts > 0. ? edge - s.z : 99.;
  float ee = .02 + tw * .004, h = swell(q), hx = swell(q + vec2(ee, 0)) - h, hz = swell(q + vec2(0, ee)) - h;
  // Rollers coming in, steepening until they break.
  float line = p.z * .62 - time * .5 + noise(vec2(p.x * .13, time * .06)) * 3.2, roll = sin(line), shoal = smoothstep(16., 2., off) * smoothstep(0., 1.6, off);
  vec3 n = normalize(vec3(-hx / ee * .42 * blur, 1., -hz / ee * .42 * blur + cos(line) * .24 * shoal));
  vec3 r = reflect(rd, n); float f = .025 + .975 * pow(1. - max(dot(-rd, n), 0.), 5.);
  vec3 deep = mix(vec3(.012, .035, .06), vec3(.05, .11, .11), smoothstep(9., 0., off));
  deep += vec3(.09, .15, .1) * smoothstep(.2, 1., roll) * shoal * .7;
  col = mix(deep, skyAt(r), clamp(f * 1.05, 0., 1.));
  float glint = pow(max(dot(normalize(r), SUN), 0.), 420.); col += vec3(5., 2.2, .8) * glint * 1.6 + vec3(.9, .3, .1) * pow(max(dot(normalize(r), SUN), 0.), 22.) * .16;
  float torn = fbm(q * vec2(1.6, 3.4) + vec2(0., -time * .3), 5);
  float crest = smoothstep(.72, .98, roll + (torn - .5) * .75) * shoal, wake = smoothstep(.55, .78, ridge(q * 1.15 + torn, 4)) * smoothstep(7.5, .5, off) * (.5 + .5 * smoothstep(1., -1., roll));
  vec3 foam = vec3(.92, .62, .54) * (.45 + .75 * torn);
  col = mix(col, foam, clamp(crest * .95 + wake * .5 + smoothstep(.55, 0., off) * (.35 + torn * .6), 0., .95));
  col = mix(col, vec3(.3, .1, .08) + vec3(.75, .32, .12) * pow(max(dot(normalize(vec3(rd.x, 0., rd.z)), SUN), 0.), 14.), smoothstep(25., 260., tw) * .85);
}`;

/** One palm, standing at the origin and leaning towards +x. */
function palmShape(tall, lean) {
  const parts = [], V = (x, y, z) => new THREE.Vector3(x, y, z);
  const spine = new THREE.CatmullRomCurve3([V(0, 0, 0), V(lean * 0.12, tall * 0.33, 0), V(lean * 0.42, tall * 0.7, 0), V(lean, tall, 0)]);
  const trunk = new THREE.TubeGeometry(spine, 48, 0.13, 9), p = trunk.attributes.position, n = trunk.attributes.normal;
  for (let i = 0; i < p.count; i++) { // rings left by old fronds, thicker at the foot
    const k = Math.floor(i / 10) / 48, w = (0.35 * (1 - k) ** 3 - 0.35 * k + (Math.floor(k * 48) % 2) * 0.1) * 0.13;
    p.setXYZ(i, p.getX(i) + n.getX(i) * w, p.getY(i) + n.getY(i) * w, p.getZ(i) + n.getZ(i) * w);
  }
  trunk.deleteAttribute('uv');
  trunk.setAttribute('sway', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => (p.getY(i) / tall) ** 2 * 0.25), 1));
  parts.push(trunk.toNonIndexed());
  const pos = [], sway = [], head = V(lean, tall, 0);
  const tri = (a, b, c, k) => { pos.push(...a.toArray(), ...b.toArray(), ...c.toArray()); sway.push(...k); };
  for (let f = 0; f < 17; f++) {
    const turn = (f / 17) * Math.PI * 2 + rnd(-0.15, 0.15), high = rnd(-0.35, 0.95), long = rnd(1.9, 2.6), out = V(Math.cos(turn), 0, Math.sin(turn) * 0.8), side = V(-out.z, 0, out.x);
    const at = (k) => head.clone().addScaledVector(out, long * k * (1 - 0.18 * k)).add(V(0, high * k * 1.3 - k * k * (1.25 + high * 0.75), 0));
    for (let i = 1; i < 42; i++) {
      const k = i / 42, a = at(k), b = at(k + 0.022), l = 0.66 * Math.sin(Math.PI * Math.min(k * 0.92 + 0.1, 1)) ** 0.7 * rnd(0.82, 1.08), go = b.clone().sub(a).normalize();
      for (const s of [-1, 1]) {
        const tip = a.clone().addScaledVector(side, s * l * 0.8).addScaledVector(go, l * 0.5).add(V(0, -l * rnd(0.35, 0.6), 0));
        tri(a, b, tip, [0.25 + k * 0.6, 0.25 + k * 0.6, 0.45 + k * 0.75]);
      }
      tri(a.clone().addScaledVector(side, 0.018), a.clone().addScaledVector(side, -0.018), b, [0.25 + k * 0.6, 0.25 + k * 0.6, 0.25 + k * 0.6]);
    }
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
  leaves.computeVertexNormals();
  parts.push(leaves);
  return mergeGeometries(parts);
}

export function beach() {
  const group = new THREE.Group(), painting = new Painting(STILL, ALIVE);
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { t: { value: 0 } },
    vertexShader: `attribute float sway; uniform float t; varying vec3 n, w; void main(){ vec3 p = position; float s = sin(t * .9 + p.y * .5 + p.x) * .6 + sin(t * 2.3 + p.z * 3. + p.x * 2.) * .25;
      p += vec3(.16, -.05, .08) * s * sway; n = normalize(mat3(modelMatrix) * normal); vec4 q = modelMatrix * vec4(p, 1.); w = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }`,
    fragmentShader: `varying vec3 n, w; void main(){ vec3 v = normalize(cameraPosition - w), m = normalize(n); if (dot(m, v) < 0.) m = -m; vec3 sun = normalize(vec3(.06, .12, -1.));
      float through = max(dot(-m, sun), 0.), edge = pow(1. - max(dot(m, v), 0.), 3.);
      gl_FragColor = vec4(vec3(.012, .011, .018) + vec3(.045, .03, .012) * through + vec3(.5, .17, .06) * edge * .32, 1.); }`,
  });
  const palms = [[palmShape(6.6, 1.5), -1, 0.1, -1.2], [palmShape(5.4, 1.2), -1, 1.15, -3], [palmShape(6.1, 1.8), 1, 0.35, -2.4]].map(([g, side, inset, z]) => { const m = new THREE.Mesh(g, mat); group.add(m); m.scale.x = -side; return { m, side, inset, z }; });
  group.add(painting.mesh);
  return {
    group,
    layout(...size) {
      painting.layout(...size);
      const narrow = Math.min(size[0], 1);
      for (const { m, side, inset, z } of palms) { m.position.set(side * (halfWidth(size[0], z) + 0.35 - inset * size[0]), -3, z); m.scale.set(-side * (0.55 + 0.45 * narrow), 1, 1); }
    },
    update(t) { painting.uniforms.time.value = mat.uniforms.t.value = t; },
  };
}
