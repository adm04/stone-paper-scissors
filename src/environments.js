import * as THREE from 'three';
import { ridges, noise } from './noise.js';
import { glowSprite } from './materials.js';

import { DEPTH, halfWidth, rnd, FOV } from './scenes/view.js';
import { garden } from './scenes/garden.js';
import { volcano } from './scenes/volcano.js';
import { ocean } from './scenes/ocean.js';
import { beach } from './scenes/beach.js';

export { FOV, DEPTH };
// Each environment has layout(aspect), which fits it to the screen, and update(time), which moves it.

function dust(count, color, size, box) {
  const g = new THREE.BufferGeometry();
  const p = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    p.set([rnd(-0.5, 0.5) * box[0], rnd(-0.5, 0.5) * box[1], rnd(box[2], box[3])], i * 3);
    seed[i] = Math.random();
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { t: { value: 0 }, c: { value: new THREE.Color(color) }, s: { value: size } },
    vertexShader: `attribute float seed; uniform float t, s; varying float a;
      void main(){ vec3 p = position; p.x += sin(t*.25 + seed*40.)*.35; p.y += sin(t*.18 + seed*70.)*.3;
        a = .25 + .75*pow(.5+.5*sin(t*(.5+seed) + seed*90.), 3.);
        vec4 v = modelViewMatrix * vec4(p,1.); gl_Position = projectionMatrix * v; gl_PointSize = s * .62 * (.4 + seed) * projectionMatrix[1][1]; }`,
    fragmentShader: `uniform vec3 c; varying float a; void main(){ float d = length(gl_PointCoord-.5); gl_FragColor = vec4(c, a*smoothstep(.5,.0,d)*.5); }`,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

/** A wide, soft shaft of light falling from above. */
function shaft(color, strength) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { c: { value: new THREE.Color(color) }, k: { value: strength }, t: { value: 0 } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec2 u; uniform vec3 c; uniform float k, t;
      void main(){ float spread = mix(.5, .13, u.y); float x = (u.x-.5)/spread;
        float beam = exp(-x*x*2.2); float bands = .8 + .2*sin(x*9. + t*.3)*sin(x*4. - t*.2);
        float a = beam*bands*smoothstep(0.,.5,u.y)*smoothstep(1.,.8,u.y);
        gl_FragColor = vec4(c, a*k); }`,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(9, 11), m);
}

// ---------- Cave ----------
function cave() {
  const group = new THREE.Group();
  const bump = (() => {
    const s = 512, c = document.createElement('canvas');
    c.width = c.height = s;
    const x = c.getContext('2d'), d = x.createImageData(s, s);
    for (let i = 0; i < s * s; i++) {
      // Blend with the wrapped copy so the texture tiles.
      const a = (i % s) / s, b = Math.floor(i / s) / s;
      const at = (u, v) => ridges(u * 9, v * 9, 3, 5);
      const v = (at(a, b) * (1 - a) + at(a - 1, b) * a) * (1 - b) + (at(a, b - 1) * (1 - a) + at(a - 1, b - 1) * a) * b;
      d.data.set([v * 255, v * 255, v * 255, 255], i * 4);
    }
    x.putImageData(d, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    return t;
  })();
  const stone = new THREE.MeshStandardMaterial({ color: '#4b524e', roughness: 1, envMapIntensity: 0.02 });
  // Grain is projected from three sides, so it never stretches around the boulders.
  stone.onBeforeCompile = (sh) => {
    sh.uniforms.grain = { value: bump };
    sh.vertexShader = `varying vec3 vP, vG;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vG = normal;');
    sh.fragmentShader = `varying vec3 vP, vG; uniform sampler2D grain;
      float tri(float k){ vec3 w = pow(abs(normalize(vG)), vec3(4.)); w /= w.x + w.y + w.z;
        return texture2D(grain, vP.yz*k).r*w.x + texture2D(grain, vP.zx*k).r*w.y + texture2D(grain, vP.xy*k).r*w.z; }
      ${sh.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rough1 = tri(.1), rough2 = tri(.31);
        float relief = rough1 * .62 + rough2 * .38;
        diffuseColor.rgb *= smoothstep(.42, .8, relief) * 1.15 + .1;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
        float hx = dFdx(relief) * .42, hy = dFdy(relief) * .42;
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
        normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2));`);
  };
  const boulder = (seed, squash, rough, detail = 34) => {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const r = 0.72 + ridges(v.x * 1.1 + seed, v.y * 1.1, v.z * 1.1, 6) * rough + noise(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7) * 0.3;
      v.multiplyScalar(r).multiply(squash);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    // Polyhedra come without shared corners; average them for a smooth surface.
    const n = g.attributes.normal, sum = new Map(), key = (i) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    for (let i = 0; i < p.count; i++) { const k = key(i), s = sum.get(k) ?? new THREE.Vector3(); s.add(v.fromBufferAttribute(n, i)); sum.set(k, s); }
    for (let i = 0; i < p.count; i++) { v.copy(sum.get(key(i))).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
    const m = new THREE.Mesh(g, stone);
    group.add(m);
    return m;
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const left = boulder(3, V(3.1, 6.6, 3), 0.75), right = boulder(11, V(3.1, 6.8, 3), 0.75);
  const backL = boulder(21, V(2.4, 3.6, 2), 0.6, 24), backR = boulder(31, V(2.6, 4.4, 2), 0.6, 24);
  const ledge = boulder(41, V(4.4, 1.7, 2.6), 0.45);
  ledge.position.set(0, -4.6, -3.4);

  const top = new THREE.SpotLight('#d5ffe9', 210, 0, 0.62, 0.9, 1.6);
  top.position.set(0.8, 8.5, -1.5);
  top.target.position.set(0, -4, -4);
  const heart = new THREE.PointLight('#8dfcc8', 13, 0, 1.7);
  heart.position.set(0, 0, -2.2);
  const beam = shaft('#a9ffdb', 0.07);
  beam.position.set(0, 1.6, -6.5);
  const mist = glowSprite('#5fcf9f', 13, 0.2);
  mist.position.set(0, 0.6, -7.5);
  const stars = dust(120, '#d8fff0', 5, [18, 10, -10, -1]);
  group.add(top, top.target, heart, beam, mist, stars);
  return {
    group,
    layout(a) {
      left.position.set(-halfWidth(a, -4.5) - 0.75, 0.4, -4.5);
      right.position.set(halfWidth(a, -4.5) + 0.75, 0.2, -4.5);
      backL.position.set(-Math.min(halfWidth(a, -8) * 0.72, 5.2) - 0.6, -2.2, -8.5);
      backR.position.set(Math.min(halfWidth(a, -8) * 0.72, 5) + 0.7, -1.4, -9);
      ledge.scale.x = Math.min(Math.max(a, 0.6), 1.5);
    },
    update(t) {
      stars.material.uniforms.t.value = beam.material.uniforms.t.value = t;
      heart.intensity = 13 + Math.sin(t * 1.1) * 2;
    },
  };
}

// ---------- Moonlit garden ----------
/** Six plants painted onto one sheet. */
function plantSheet() {
  const W = 256, H = 512, c = document.createElement('canvas');
  c.width = W * 6;
  c.height = H;
  const x = c.getContext('2d');
  x.lineCap = 'round';
  const stem = (x0, y0, x1, y1, w, col) => {
    x.strokeStyle = col;
    x.lineWidth = w;
    x.beginPath();
    x.moveTo(x0, y0);
    x.quadraticCurveTo((x0 + x1) / 2 + rnd(-16, 16), (y0 + y1) / 2, x1, y1);
    x.stroke();
  };
  const dot = (a, b, r, col) => { x.fillStyle = col; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); };
  const petal = (a, b, ang, len, w, col) => {
    x.save();
    x.translate(a, b);
    x.rotate(ang);
    x.fillStyle = col;
    x.beginPath();
    x.ellipse(len / 2, 0, len / 2, w, 0, 0, 7);
    x.fill();
    x.restore();
  };
  const green = () => `hsl(${rnd(85, 135)} ${rnd(22, 42)}% ${rnd(30, 52)}%)`;
  const draw = [
    () => { for (let i = 0; i < 46; i++) { const b = rnd(70, 186); stem(b, H, b + rnd(-70, 70), rnd(190, 440), rnd(2, 5), green()); } },
    () => { // cow parsley
      stem(128, H, 128, 120, 4, green());
      for (let i = 0; i < 15; i++) { const a = -Math.PI / 2 + (i / 14 - 0.5) * 2.5, px = 128 + Math.cos(a) * 92, py = 140 + Math.sin(a) * 84; stem(128, 150, px, py, 1.5, '#8d9c78'); for (let j = 0; j < 18; j++) dot(px + rnd(-15, 15), py + rnd(-11, 11), rnd(1.5, 3.8), `hsl(70 30% ${rnd(76, 97)}%)`); }
    },
    () => { // daisies
      for (const [a, b, s] of [[128, 90, 1], [70, 190, 0.7], [190, 230, 0.62]]) { stem(128, H, a, b, 4, green()); for (let i = 0; i < 18; i++) petal(a, b, (i / 18) * 6.28, 46 * s, 5.5 * s, `hsl(75 40% ${rnd(80, 98)}%)`); dot(a, b, 11 * s, '#e5c35a'); }
      for (let i = 0; i < 12; i++) petal(128 + rnd(-14, 14), rnd(280, 480), rnd(-3.1, 0), 64, 7, green());
    },
    () => { // ember lilies
      for (const [a, b] of [[128, 100], [80, 180], [180, 165]]) { stem(128, H, a, b, 4, green()); for (let i = 0; i < 13; i++) petal(a, b, (i / 13) * 6.28 + rnd(-0.1, 0.1), rnd(36, 58), 4.5, `hsl(${rnd(16, 36)} 78% ${rnd(46, 68)}%)`); }
      for (let i = 0; i < 9; i++) petal(128, rnd(300, 480), rnd(-3.1, 0), 76, 6, green());
    },
    () => { // fern
      for (let f = 0; f < 5; f++) { const a = -Math.PI / 2 + (f - 2) * 0.42; for (let i = 0; i < 30; i++) { const r = 60 + i * 10, px = 128 + Math.cos(a) * r * 0.8, py = H - 20 + Math.sin(a) * r, l = (31 - i) * 1.6; petal(px, py, a + 1.2, l, 3.2, green()); petal(px, py, a - 1.2, l, 3.2, green()); } }
    },
    () => { // seed heads
      for (const [a, b, r] of [[120, 86, 54], [186, 190, 36], [70, 230, 30]]) { stem(128, H, a, b, 3, '#7c8a68'); for (let i = 0; i < 80; i++) { const t = rnd(0, 6.28), q = r * rnd(0.75, 1); x.strokeStyle = 'rgba(235,240,220,.35)'; x.lineWidth = 1; x.beginPath(); x.moveTo(a, b); x.lineTo(a + Math.cos(t) * q, b + Math.sin(t) * q); x.stroke(); dot(a + Math.cos(t) * q, b + Math.sin(t) * q, 1.8, 'rgba(250,250,235,.9)'); } }
    },
  ];
  draw.forEach((fn, i) => { x.save(); x.beginPath(); x.rect(i * W, 0, W, H); x.clip(); x.translate(i * W, 0); fn(); x.restore(); });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function moonGarden() {
  const group = new THREE.Group();
  const count = 760;
  const plane = new THREE.PlaneGeometry(1, 2);
  plane.translate(0, 1, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = plane.index;
  geo.attributes.position = plane.attributes.position;
  geo.attributes.uv = plane.attributes.uv;
  const place = new Float32Array(count * 4), look = new Float32Array(count * 4);
  const items = Array.from({ length: count }, () => {
    const z = -1 - Math.random() ** 0.8 * 9;
    const x = rnd(-1.15, 1.15);
    // Low in the middle, tall towards the edges: a clearing.
    const edge = Math.min(Math.abs(x) * 1.25, 1);
    return { x, z, h: rnd(0.6, 1.05) + edge * edge * rnd(0.3, 1.7), kind: Math.random() < 0.6 ? (Math.random() < 0.65 ? 0 : 4) : [1, 2, 2, 2, 5, 5][(Math.random() * 6) | 0], edge };
  }).sort((a, b) => b.z - a.z); // nearest first, so what they hide is never drawn
  items.forEach((it, i) => {
    place.set([it.x, it.z, it.h, Math.random()], i * 4);
    const pool = Math.exp(-(it.x * it.x * 7 + (it.z + 6) ** 2 * 0.07));
    look.set([it.kind, 0.045 + pool * 1.25, it.edge, Math.random() < 0.5 ? -1 : 1], i * 4);
  });
  geo.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
  geo.setAttribute('look', new THREE.InstancedBufferAttribute(look, 4));
  geo.instanceCount = count;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: plantSheet() }, t: { value: 0 }, a: { value: 1 }, depth: { value: DEPTH } },
    vertexShader: `attribute vec4 place, look; uniform float t, a, depth; varying vec2 u; varying vec2 l;
      void main(){ u = vec2((look.x + (look.w > 0. ? uv.x : 1. - uv.x)) / 6., uv.y); l = vec2(look.y, look.z);
        float z = place.y; float x = place.x * 4. * a * (depth - z) / depth;
        vec3 p = vec3(x + position.x * place.z * 1.05, -4.5 - z * .3 + position.y * place.z, z);
        p.x += sin(t * .7 + place.w * 20. + x) * .05 * uv.y * uv.y * place.z;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform sampler2D map; varying vec2 u; varying vec2 l;
      void main(){ vec4 c = texture2D(map, u); float grey = dot(c.rgb, vec3(.3,.6,.1)); vec3 warm = mix(vec3(.62,.8,1.12), vec3(.5,.62,1.05), l.y); c.rgb = mix(vec3(grey), c.rgb, .55);
        if (c.a < .3) discard;
        float lit = l.x + pow(u.y, 3.) * .1; lit *= smoothstep(.02, .42, u.y); gl_FragColor = vec4(c.rgb * warm * lit, c.a * .96);
        #include <colorspace_fragment>
      }`,
  });
  const plants = new THREE.Mesh(geo, mat);
  plants.frustumCulled = false;

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 14), new THREE.MeshBasicMaterial({ color: '#030604' }));
  ground.position.set(0, -8.4, -10.1);
  const sky = glowSprite('#2b4f9c', 11, 0.4), moon = glowSprite('#9db9ff', 5.5, 0.22), pool = glowSprite('#a9c4ff', 6, 0.26);
  // Moonlight falling in from the upper left.
  const beam = shaft('#86a8ff', 0.16);
  beam.position.set(-1.6, 2.2, -5.5);
  beam.rotation.z = 0.62;
  beam.scale.set(0.8, 1.25, 1);
  sky.position.set(0.4, 1.1, -10.6);
  sky.scale.set(15, 8, 1);
  moon.position.set(0.3, 0.3, -10.5);
  pool.position.set(0, -2, -7);
  pool.scale.set(8, 2.6, 1);
  const flies = dust(110, '#dfe9ff', 6.5, [17, 7, -9, 0]);
  const soft = new THREE.PointLight('#d9ffd0', 14, 0, 1.6);
  soft.position.set(0, -2.5, 1.5);
  group.add(sky, moon, beam, ground, plants, pool, flies, soft);
  return {
    group,
    layout(a) { mat.uniforms.a.value = Math.max(a, 0.62); },
    update(t) {
      beam.material.uniforms.t.value = mat.uniforms.t.value = flies.material.uniforms.t.value = t;
      pool.material.opacity = 0.24 + Math.sin(t * 0.8) * 0.05;
    },
  };
}

// ---------- Crowd ----------
/** Rows of unlit hands in the dark, so the glowing ones stand out. */
function crowd(shapes) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#34343b', roughness: 0.8, envMapIntensity: 0.12 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = `varying float vUp;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = position.x;');
    s.fragmentShader = `varying float vUp;\n${s.fragmentShader}`.replace('#include <opaque_fragment>', 'outgoingLight *= smoothstep(-.1, 1.3, vUp);\n#include <opaque_fragment>');
  };
  const spots = [];
  for (let r = 0; r < 6; r++) for (let c = -7; c <= 7; c++) spots.push({ x: (c + (r % 2 ? 0.5 : 0)) * 2.7, y: 4.3 - r * 1.75, z: -8.6 + r * 0.5, k: (r * 5 + c * 7 + 700) % 3, s: rnd(0, 6) });
  const meshes = shapes.map((g, k) => {
    const mine = spots.filter((s) => s.k === k), m = new THREE.InstancedMesh(g, mat, mine.length);
    m.frustumCulled = false;
    group.add(m);
    return { m, mine };
  });
  const light = new THREE.DirectionalLight('#aeb8ff', 1.1);
  light.position.set(-2, 6, 5);
  const blue = glowSprite('#3358ff', 11, 0.2), low = glowSprite('#4aa7ff', 9, 0.09);
  blue.position.set(0, 0, -6);
  low.position.set(0, -3.6, -4);
  low.scale.set(16, 3.6, 1);
  const motes = dust(60, '#a9c6ff', 4, [16, 9, -7, 0]);
  group.add(light, blue, low, motes);
  const o = new THREE.Object3D();
  return {
    group,
    layout() {},
    update(t) {
      motes.material.uniforms.t.value = t;
      for (const { m, mine } of meshes) {
        mine.forEach((s, i) => {
          o.position.set(s.x + 0.0, s.y - 0.9 + Math.sin(t * 0.9 + s.s) * 0.06, s.z);
          o.rotation.set(0, Math.sin(t * 0.4 + s.s) * 0.12, Math.PI / 2 + Math.sin(t * 0.7 + s.s) * 0.04);
          o.scale.setScalar(0.92);
          o.updateMatrix();
          m.setMatrixAt(i, o.matrix);
        });
        m.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

/** Each background, with the colour of its depth scan. */
export const SCENES = {
  garden: [moonGarden, '#9fc4ff'], meadow: [garden, '#ffd9a0'], volcano: [volcano, '#ff8a4a'], ocean: [ocean, '#7ff0ff'],
  beach: [beach, '#ffb59a'], cave: [cave, '#8dfcc8'], crowd: [crowd, '#7d9bff'],
};
