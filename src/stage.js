import * as THREE from 'three';
import { DIGITS, buildHand } from './handshape.js';
import { ACCENTS, clock, elements, glowSprite, opal, opalStudio } from './materials.js';
import { SCENES, FOV, DEPTH } from './environments.js';
import { quality } from './quality.js';
import { Painting } from './scenes/painting.js';
import { Clasp } from './clasp.js';
import { noise } from './noise.js';
import { Sheet, Dustbin } from './bin.js';
import { Warp, ARRIVE } from './warp.js';
import { BEATS } from './rules.js';

export { ACCENTS };
const { Group, Matrix4, Quaternion, Vector3 } = THREE;
const RAD = Math.PI / 180;
const Z = new Vector3(0, 0, 1), Y = new Vector3(0, 1, 0), XAXIS = new Vector3(1, 0, 0);
const REACH = 1.72; // from a hand's origin to its fingertips
const ROUGH = 0.36; // size of a scenery's first, quick picture
const HEEL = 0.33; // from the round end of the palm to the origin

// Fingers: [spread, curl at joint 1, 2, 3] in degrees. Thumb: the direction of each of its three parts.
const FIST = [[2, 88, 98, 62], [0, 90, 100, 62], [-1, 90, 100, 62], [-3, 88, 98, 60]];
const TUCK = [[0.8, 0.12, -0.58], [0.5, -0.45, -0.74], [0.05, -0.97, -0.2]];
const POSES = {
  rock: { fingers: FIST, thumb: TUCK },
  paper: { fingers: [[15, 0, 2, 2], [4.5, -2, 2, 2], [-6, -2, 3, 2], [-18, 0, 3, 3]], thumb: [[0.42, 0.9, -0.05], [0.56, 0.82, 0], [0.68, 0.73, 0]] },
  scissors: { fingers: [[17, 0, 2, 2], [-9, 0, 2, 2], FIST[2], FIST[3]], thumb: [[0.72, 0.1, -0.68], [0.45, -0.6, -0.66], [0, -0.98, -0.2]] },
};
const SNIP = { ...POSES.scissors, fingers: [[4, 0, 2, 2], [1, 0, 2, 2], FIST[2], FIST[3]] };
const flat = (p) => [...p.fingers.flat(), ...p.thumb.flat()];

const lerp = (a, b, t) => a + (b - a) * t;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One rigged hand. Points along its slot's +X with the thumb up; mirrored, it faces the other way. */
class Hand {
  constructor(shapes, parent, seat) {
    this.shapes = shapes;
    this.slot = new Group();
    parent.add(this.slot);
    this.root = new Group();
    this.slot.add(this.root);
    this.accent = ACCENTS[seat % ACCENTS.length];
    this.glow = glowSprite(this.accent, 4.6, 0.5);
    this.glow.position.set(0.55, 0, -1);
    this.root.add(this.glow);
    this.body = new Group();
    this.root.add(this.body);
    this.skin = opal(this.accent, seat * 0.137);
    this.mesh = new THREE.SkinnedMesh(shapes.soft, this.skin);
    this.mesh.frustumCulled = false;
    this.mesh.position.x = -HEEL;
    this.mesh.scale.z = -1; // palm to the camera, so folded fingers can be seen
    this.body.add(this.mesh);

    // Bones laid out exactly as the shape was modelled, then bound.
    const palm = new THREE.Bone(), bones = [palm];
    this.digits = DIGITS.map(({ base, dir, len }) => {
      const chain = len.map(() => new THREE.Bone());
      palm.add(chain[0]);
      chain[0].add(chain[1]);
      chain[1].add(chain[2]);
      chain[0].position.copy(base);
      chain[0].quaternion.setFromUnitVectors(XAXIS, dir);
      chain[1].position.x = len[0];
      chain[2].position.x = len[1];
      bones.push(...chain);
      return chain;
    });
    this.mesh.add(palm);
    palm.updateMatrixWorld(true);
    const inverses = bones.map((b) => {
      const m = new Matrix4();
      for (let o = b; o !== this.mesh; o = o.parent) { o.updateMatrix(); m.premultiply(o.matrix); }
      return m.invert();
    });
    this.mesh.bind(new THREE.Skeleton(bones, inverses), new Matrix4());

    this.over = new THREE.SkinnedMesh(shapes.soft, this.skin);
    this.over.frustumCulled = this.over.visible = false;
    this.over.position.copy(this.mesh.position);
    this.over.scale.copy(this.mesh.scale);
    this.over.bind(this.mesh.skeleton, new Matrix4());
    this.body.add(this.over);
    this.charge = 1;
    this.size = this.sizeGoal = 1;
    this.speed = 14;
    this.phase = seat * 1.7;
    this.view = 22; // roll towards the camera, showing a little of the thumb side
    this.target = flat(POSES.rock);
    this.curl = [...this.target];
    this.reset();
    this.x = this.goal.x;
    this.y = this.tilt = this.roll = 0;
    this.place({ mirror: false, angle: 0, base: -2.05, ring: false });
  }

  place({ mirror, angle, base, ring }) {
    this.side = mirror ? -1 : 1;
    this.slot.rotation.z = angle;
    this.base = base;
    this.ring = ring;
  }

  reset() {
    this.goal = { x: -0.5, y: 0, tilt: 0, roll: 0 }; // x is relative to where the hand lands on a throw
    this.follow = 9;
    this.idle = true;
    this.sizeGoal = 1;
    this.mesh.visible = this.glow.visible = true;
    this.skin.userData.live.uScan.value = -9;
    this.become('soft', this.skin);
  }

  /** Wear a new material over the opal one; the depth scan decides how much of it shows. */
  cover(shape, material) {
    this.over.geometry = this.shapes[shape];
    this.over.material = material;
    this.over.visible = true;
  }

  become(shape, material) {
    this.over.visible = false;
    this.mesh.geometry = this.shapes[shape];
    this.mesh.material = material;
  }

  pose(p, speed = 14) { this.target = flat(typeof p === 'string' ? POSES[p] : p); this.speed = speed; }
  snap(p) { this.pose(p); this.curl = [...this.target]; this.solve(); }

  solve() {
    const c = this.curl, q = new Quaternion();
    for (let f = 0; f < 4; f++) {
      const [spread, a, b, d] = c.slice(f * 4, f * 4 + 4), chain = this.digits[f + 1];
      chain[0].quaternion.setFromAxisAngle(Z, spread * RAD).multiply(q.setFromAxisAngle(Y, a * RAD));
      chain[1].quaternion.setFromAxisAngle(Y, b * RAD);
      chain[2].quaternion.setFromAxisAngle(Y, d * RAD);
    }
    const inv = new Quaternion(), dir = new Vector3();
    this.digits[0].forEach((bone, i) => {
      const world = new Quaternion().setFromUnitVectors(XAXIS, dir.fromArray(c, 16 + i * 3).normalize());
      bone.quaternion.copy(inv).multiply(world);
      inv.copy(world).invert();
    });
  }

  update(dt, time) {
    const k = 1 - Math.exp(-this.speed * dt);
    for (let i = 0; i < this.curl.length; i++) this.curl[i] = lerp(this.curl[i], this.target[i], k);
    this.solve();
    const g = this.goal, m = 1 - Math.exp(-this.follow * dt);
    this.x = lerp(this.x, g.x, m);
    this.y = lerp(this.y, g.y, m);
    this.tilt = lerp(this.tilt, g.tilt, m);
    this.roll = lerp(this.roll, g.roll, m);
    this.size = lerp(this.size, this.sizeGoal, 1 - Math.exp(-9 * dt));
    const breathe = this.idle && !calm ? Math.sin(time * 1.6 + this.phase) : 0;
    // In a circle the neighbours are close, so hands mostly move in and out instead of up and down.
    const [ax, ay, at] = this.ring ? [0.6, 0.15, 0.3] : [1, 1, 1];
    const pull = this.ring ? -Math.max(this.y, 0) * 1.6 : 0;
    this.root.scale.set(this.side * this.size, this.size, this.size);
    this.root.position.set(this.side * (this.base + this.x * ax + pull), this.y * ay + breathe * 0.07, 0);
    this.body.rotation.set((this.view + this.roll + breathe * 3) * RAD, 0, (this.tilt * at + breathe * 2) * RAD);
    // Power up: a pulse runs through the hand and its glow swells.
    this.charge = Math.min(this.charge + dt * 1.15, 1);
    this.skin.userData.live.uCharge.value = this.charge < 1 ? this.charge : 0;
    const swell = Math.sin(Math.min(this.charge * 1.5, 1) * Math.PI);
    this.glow.material.opacity = 0.42 + breathe * 0.06 + swell * 0.5;
    this.glow.scale.setScalar(4.6 + swell * 2.2);
  }

  /**
   * Break the hand into loose meshes, exactly as it is posed right now, and hide it.
   * `pick` gets every vertex and returns a function from a triangle's centre to a piece number.
   */
  shatter(pick, scene) {
    const mesh = this.mesh, geo = mesh.geometry, idx = geo.index.array;
    mesh.updateWorldMatrix(true, true);
    mesh.skeleton.update();
    const rest = geo.attributes.position, at = [];
    for (let i = 0; i < rest.count; i++) at.push(mesh.localToWorld(mesh.getVertexPosition(i, new Vector3())));
    const chooser = pick(at), groups = new Map(), mid = new Vector3();
    for (let i = 0; i < idx.length; i += 3) {
      const t = [idx[i], idx[i + 1], idx[i + 2]];
      if (this.side > 0) t.reverse(); // the palm flip turns faces inside out, mirroring turns them back
      const key = chooser(mid.copy(at[t[0]]).add(at[t[1]]).add(at[t[2]]).divideScalar(3));
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(...t);
    }
    // Made once per hand: a new one each round would build its shader again.
    if (!this.broken) {
      const { userData, onBeforeCompile, customProgramCacheKey } = this.skin;
      this.broken = Object.assign(this.skin.clone(), { userData, onBeforeCompile, customProgramCacheKey, side: THREE.DoubleSide });
    }
    mesh.visible = this.glow.visible = false;
    return [...groups].map(([key, tris]) => {
      const local = new Map(), pos = [], index = [], c = new Vector3();
      for (const i of tris) {
        if (!local.has(i)) { local.set(i, local.size); c.add(at[i]); }
        index.push(local.get(i));
      }
      c.divideScalar(local.size);
      for (const i of local.keys()) pos.push(at[i].x - c.x, at[i].y - c.y, at[i].z - c.z);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(index);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.broken);
      m.position.copy(c);
      scene.add(m);
      return { key, mesh: m, age: 0, vel: new Vector3(), spin: new Vector3(), fall: 9 };
    });
  }

  dispose() {
    this.slot.removeFromParent();
    this.mesh.skeleton.dispose();
    this.skin.dispose();
    this.broken?.dispose();
    this.glow.material.dispose();
  }
}

/** A posed copy of a hand as a plain mesh, for the crowd scenery. */
function freeze(hand, pose) {
  hand.snap(pose);
  const geo = hand.mesh.geometry, m = hand.mesh, out = new THREE.BufferGeometry();
  m.updateWorldMatrix(true, true);
  const inv = m.matrixWorld.clone().invert(), base = m.skeleton.bones.map((b, i) => new Matrix4().multiplyMatrices(inv, b.matrixWorld).multiply(m.skeleton.boneInverses[i]));
  const p = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, pos = [], v = new Vector3(), s = new Vector3();
  for (let i = 0; i < p.count; i++) {
    s.set(0, 0, 0);
    for (let j = 0; j < 4; j++) s.addScaledVector(v.fromBufferAttribute(p, i).applyMatrix4(base[si.getComponent(i, j)]), sw.getComponent(i, j));
    pos.push(s.x, s.y, s.z);
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(geo.index);
  out.computeVertexNormals();
  return out;
}

/**
 * @param onLayout called with { ring, cx, cy, r, labels: { id: {x, y} } } in CSS pixels
 * @param onStep called with 0..1 as the work gets done
 * @param heroSpot returns { x, y, size } in CSS pixels: where the menu wants the big hand
 */
export async function createStage(canvas, onLayout, heroSpot, sceneName, onStep = () => {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.level < 2, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (import.meta.env.VITE_DEBUG) window.__renderer = renderer; // for test scripts; left out of real builds
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor('#000000', 0);
  const scene = new THREE.Scene();
  scene.environment = opalStudio(renderer);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 120);
  const key = new THREE.DirectionalLight('#ffffff', 1.5);
  key.position.set(-1.5, 4, 5);
  scene.add(key);

  const bumpy = (amp, f) => (x, y, z) => (noise(x * f + 9, y * f, z * f) - 0.5) * amp;
  const step = (x) => { onStep(x); return new Promise((r) => setTimeout(r)); };
  await step(0.3);
  const shapes = { soft: buildHand(0.029) };
  await step(0.5);
  shapes.rock = buildHand(0.115, bumpy(0.13, 5));
  shapes.paper = buildHand(0.07, bumpy(0.05, 7));
  shapes.crowd = buildHand(0.075);
  await step(0.62);
  const element = elements();

  const stage = new Group();
  scene.add(stage);
  const hero = new Hand(shapes, scene, 0);
  // Seat id -> hand. `order` starts with this player and goes round the table.
  const hands = new Map([0, 1].map((id) => [id, new Hand(shapes, stage, id)]));
  let order = [0, 1], mode = 'hero';

  const dim = new Hand({ soft: shapes.crowd }, scene, 0);
  const crowdShapes = ['rock', 'paper', 'scissors'].map((p) => freeze(dim, p));
  dim.dispose();
  let env = null, envName = null;
  // Scenery is drawn into a texture at reduced size, every other frame. That keeps
  // phones cool, and the slight softness puts the focus on the hands.
  const world = new THREE.Scene(), worldCam = new THREE.PerspectiveCamera(FOV, 1, 0.5, 450);
  worldCam.position.z = DEPTH;
  world.environment = scene.environment;
  const painted = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality.now.samples, depthTexture: new THREE.DepthTexture(4, 4) });
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { map: { value: painted.texture }, depth: { value: painted.depthTexture }, scan: { value: 1 }, hide: { value: 0 }, near: { value: worldCam.near }, far: { value: worldCam.far }, dim: { value: 0 }, tint: { value: new THREE.Color('#9fc4ff') }, px: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 u; uniform sampler2D map, depth; uniform float dim, scan, hide, near, far; uniform vec3 tint; uniform vec2 px;
      float dist(vec2 p){ return near * far / (far - texture2D(depth, p).r * (far - near)); }
      void main(){
        vec3 c = texture2D(map, u).rgb;
        if (scan < 1.) {
          // Light washes through the scene by distance, so it bends around every rock and stem. Distances are
          // compared on a log scale: the front then crosses the picture at an even pace, near or far.
          vec2 e = 1.2 / px; float l = dist(u - vec2(e.x, 0.)), r = dist(u + vec2(e.x, 0.)), a = dist(u - vec2(0., e.y)), b = dist(u + vec2(0., e.y));
          float d = log(min((dist(u) * 2. + l + r + a + b) / 6., 100.)), front = mix(1.1, 5.9, scan), gap = d - front, behind = max(-gap, 0.);
          float shape = clamp((abs(log(r / l)) + abs(log(b / a))) * 2.2, 0., 1.);
          float lit = smoothstep(.1, -.06, gap), tail = lit * exp(-behind * 2.6), line = exp(-gap * gap * 260.) * .8 + exp(-gap * gap * 26.) * .34;
          float rings = d * 13., near_ = abs(fract(rings) - .5) / max(fwidth(rings), .001), contour = smoothstep(1.4, .3, near_) * smoothstep(.9, .3, fwidth(rings));
          vec2 cell = fract(u * px / 8.) - .5; float dots = smoothstep(.3, .1, length(cell));
          float air = smoothstep(4.65, 4.4, d);
          float ends = smoothstep(0., .06, scan) * smoothstep(1., .86, scan);
          c *= mix(1., mix(.0, 1., smoothstep(.22, -.5, gap)), hide);
          c += tint * (line * mix(.18, 1., air) + tail * (contour * .5 + dots * .16 + shape * .7 + .06) * mix(.06, 1., air)) * ends;
        }
        gl_FragColor = vec4(c * dim, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  backdrop.renderOrder = -10;
  backdrop.position.z = -60;
  camera.add(backdrop);
  scene.add(camera);
  let stale = 0, scanning = 1, scanTime = 2.6, gloom = 0, gloomGoal = 0.17; // the home screen keeps the scenery in the dark
  const seen = backdrop.material.uniforms;
  /** Sweep a sheet of light from the camera into the distance. `reveal` keeps what it hasn't reached dark. */
  function depthScan(reveal, seconds = 2.6) {
    if (calm) return;
    scanning = 0;
    scanTime = seconds;
    seen.hide.value = reveal ? 1 : 0;
  }
  const discard = (e) => {
    e.painting?.dispose();
    e.group.removeFromParent();
    e.group.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat()) { if (!m) continue; m.map?.dispose(); for (const u of Object.values(m.uniforms ?? {})) if (u.value?.isTexture) u.value.dispose(); m.dispose(); }
    });
  };
  /** Size of the scenery picture. */
  const sizeOf = () => { const w = innerWidth, h = innerHeight, k = quality.scenery(w, h); return [w / h, Math.max(Math.round(w * k), 4), Math.max(Math.round(h * k), 4)]; };
  let wanted = 0;
  const kept = new Map(), KEEP = 3; // scenes in memory, the latest last, so going back to one is instant
  /** Make a scene, or find it again, and give its shaders to the graphics chip. Shows nothing yet. */
  function prepare(name) {
    let s = kept.get(name);
    kept.delete(name);
    if (!s) {
      s = SCENES[name][0](crowdShapes);
      s.layout(sizeOf()[0]);
      // On a bench of its own: the lights of the scene on show would change what gets compiled.
      const bench = new THREE.Scene();
      bench.environment = world.environment;
      renderer.setRenderTarget(painted);
      s.compiled = Promise.all([renderer.compileAsync(s.group, worldCam, bench), s.painting && renderer.compileAsync(s.painting.once, worldCam)]);
      renderer.setRenderTarget(null);
    }
    kept.set(name, s);
    for (const [k, old] of kept) {
      if (kept.size <= KEEP) break;
      if (old === env || old === s || k === envName) continue;
      kept.delete(k);
      discard(old);
    }
    return s;
  }
  /** Prepare a background out of sight, then swap it in. */
  async function showScene(name) {
    if (!SCENES[name]) name = 'garden';
    const turn = ++wanted, next = prepare(name);
    envName = name;
    await next.compiled;
    // A rough picture is enough to begin with: layout() then has it painted in full, behind the sweep of light.
    while (turn === wanted && next.painting && !next.painting.target) {
      const [aspect, w, h] = sizeOf();
      if (await next.painting.paint(renderer, aspect, Math.ceil(w * ROUGH), Math.ceil(h * ROUGH))) break;
      await new Promise((r) => setTimeout(r, 100)); // the graphics were reset halfway
    }
    if (turn !== wanted) return;
    const first = !env;
    env?.group.removeFromParent();
    env = next;
    world.add(env.group);
    seen.tint.value.set(SCENES[name][1]);
    depthScan(true, first ? 2.6 : 1.6);
    layout();
  }

  let shake = 0, camX = 0, camY = 0, camZ = 14, zoom = 1, zoomGoal = 1;
  let view = { w: 7, h: 4 }; // world units visible in the free part of the screen
  let sized = '';
  const warp = new Warp();
  let props = [], shards = [], clasps = [];

  /** Point the camera so the big hand lands where the menu wants it. */
  function aim() {
    const w = innerWidth, h = innerHeight, spot = heroSpot(), perPx = 2.75 / spot.size;
    camX = (w / 2 - spot.x) * perPx;
    camY = (spot.y - h / 2) * perPx;
    camZ = (perPx * h) / 2 / Math.tan((FOV * RAD) / 2);
    return perPx;
  }

  function layout() {
    const w = innerWidth, h = innerHeight, ratio = quality.ratio(w, h);
    // Resizing wipes the picture, so only do it when the size really changed.
    if (sized !== `${w} ${h} ${ratio}`) {
      sized = `${w} ${h} ${ratio}`;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
    }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const n = order.length, ring = n > 2, tall = w < h;
    const labels = {};
    let perPx, r = 0, cy = h / 2;
    stage.visible = mode === 'game';
    hero.slot.visible = mode === 'hero';
    if (mode === 'hero') {
      perPx = aim();
      hero.place({ mirror: false, angle: Math.PI / 2, base: -0.62, ring: false });
      hero.goal.x = 0;
    } else {
      // Room the scoreboard and the move picker take from the picture.
      const top = ring ? 52 : 84, bottom = (h < 560 ? 132 : w < 600 ? 184 : 232) + (w < 640 ? 42 : 0); // on narrow screens the quick messages get their own row
      const free = Math.max(h - top - bottom, 120);
      cy = top + free / 2;
      camX = 0;
      if (ring) {
        stage.rotation.z = 0;
        r = Math.max(0.8, 0.145 * n); // keeps neighbouring fingers apart
        const edge = REACH + 1;
        perPx = (2 * (r + edge)) / Math.min(w, free);
        const rx = Math.min((w * perPx) / 2 - edge, r * 1.7), ry = Math.min((free * perPx) / 2 - edge, r * 1.7);
        order.forEach((id, i) => {
          const a = -Math.PI / 2 - (i * 2 * Math.PI) / n;
          const x = Math.cos(a) * rx, y = Math.sin(a) * ry, d = Math.hypot(x, y);
          hands.get(id).place({ mirror: false, angle: Math.atan2(-y, -x), base: -(d + REACH), ring });
          const out = (d + REACH + 0.72) / d;
          labels[id] = { x: w / 2 + (x * out) / perPx, y: cy - (y * out) / perPx };
        });
      } else {
        stage.rotation.z = tall ? Math.PI / 2 : 0;
        const [needW, needH] = tall ? [2.7, 5.9] : [6.4, 2.7];
        perPx = Math.max(needW / w, needH / free);
        order.forEach((id, i) => hands.get(id).place({ mirror: i === 1, angle: 0, base: -2.05, ring }));
      }
      camY = (-(bottom - top) / 2) * perPx;
      view = { w: perPx * w, h: perPx * free };
    }
    camZ = (perPx * h) / 2 / Math.tan((FOV * RAD) / 2);
    if (env) {
      worldCam.aspect = w / h;
      worldCam.updateProjectionMatrix();
      const [aspect, sw, sh] = sizeOf();
      if (painted.samples !== quality.now.samples) { painted.samples = quality.now.samples; painted.dispose(); }
      painted.setSize(sw, sh);
      seen.px.value.set(painted.width, painted.height);
      env.layout(aspect);
      env.painting?.paint(renderer, aspect, sw, sh, 250);
      const tallness = 2 * 60 * Math.tan((FOV * RAD) / 2) * 1.03;
      backdrop.scale.set(tallness * (w / h), tallness, 1);
      stale = 0;
    }
    onLayout?.({ ring: ring && mode === 'game', cy, r: r / perPx, labels });
  }

  /** Portraits of the three throws, used as button art so they match the 3D hands. */
  function portraits() {
    const size = 256, out = {};
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    stage.visible = false;
    hero.glow.visible = backdrop.visible = false;
    hero.place({ mirror: false, angle: Math.PI / 2, base: 0, ring: false });
    for (const move of ['rock', 'paper', 'scissors']) {
      hero.snap(move);
      hero.root.position.set(0, 0, 0);
      hero.root.scale.setScalar(1);
      hero.body.rotation.set(16 * RAD, 0, 0);
      camera.position.set(move === 'paper' ? -0.2 : 0.02, move === 'rock' ? 0.22 : 0.68, move === 'rock' ? 2.6 : 3.5);
      camera.rotation.set(0, 0, 0);
      renderer.render(scene, camera);
      const c = document.createElement('canvas');
      c.width = c.height = size;
      c.getContext('2d').drawImage(canvas, 0, 0, size, size);
      out[move] = c.toDataURL();
    }
    hero.glow.visible = backdrop.visible = true;
    hero.snap('rock');
    return out;
  }
  const images = portraits();
  await step(0.74);
  await showScene(sceneName);
  await step(0.86);

  // Compile the elements now, so transforming never stutters.
  for (const [move, mat] of Object.entries(element)) {
    if (move === 'scan') continue;
    hero.become(move === 'scissors' ? 'soft' : move, mat);
    renderer.compile(scene, camera);
  }
  hero.become('soft', hero.skin);
  renderer.compile(warp.scene, warp.camera);
  await step(0.95);
  let settling;
  addEventListener('resize', () => { clearTimeout(settling); settling = setTimeout(layout, 120); });
  // The graphics driver can reset at any time. Everything it held is gone, so make it again, a little lighter.
  canvas.addEventListener('webglcontextrestored', () => {
    quality.lower();
    scene.environment = world.environment = opalStudio(renderer);
    for (const s of kept.values()) s.painting?.forget();
    sized = '';
    layout();
  });

  // The big hand can be played with: it leans towards the mouse, spins when dragged and answers a tap.
  const toy = { look: [0, 0], lean: [0, 0], turn: [0, 0], speed: [0, 0], held: false };
  const nextPose = (speed) => { heroAt = time; hero.pose(['paper', 'scissors', 'rock'][heroStep++ % 3], speed); };
  let heroAt = 0, heroStep = 0, slow = 0, late = 0, frames = 0, last = performance.now(), time = 0;
  renderer.setAnimationLoop((now) => {
    // Fast screens ask for 120 or more pictures a second; about 60 are enough.
    if (now - last < 12) return;
    const real = (now - last) / 1000;
    const dt = Math.min(Math.max(real, 0), 0.05);
    last = now;
    time += dt;
    clock.value = time;
    // Give up some detail on devices that can't keep up. The first seconds don't count.
    if (real < 0.5 && time > 3 && !Painting.busy) { frames++; slow += real; }
    if (frames >= 60 || slow > 2.5) {
      // Twice in a row, so a single hiccup costs nothing.
      late = slow / frames > 0.028 ? late + 1 : 0;
      if (late > 1) { late = 0; if (quality.lower()) layout(); }
      frames = slow = 0;
    }
    if (mode === 'hero') {
      if (time - heroAt > 2.1) nextPose(9);
      hero.update(dt, time);
      for (const i of [0, 1]) {
        toy.lean[i] = lerp(toy.lean[i], toy.look[i], 1 - Math.exp(-9 * dt));
        // Let go, it keeps spinning, then settles facing the front again.
        if (!toy.held) {
          const rest = Math.round(toy.turn[i] / (2 * Math.PI)) * 2 * Math.PI;
          toy.speed[i] += ((rest - toy.turn[i]) * 26 - toy.speed[i] * 3.6) * dt;
          toy.turn[i] += toy.speed[i] * dt;
        }
      }
      hero.slot.rotation.x = toy.lean[1] * 0.55 + toy.turn[1];
      hero.slot.rotation.y = (calm ? 0 : Math.sin(time * 0.5) * 0.35) + toy.lean[0] * 0.75 + toy.turn[0];
    } else for (const hand of hands.values()) hand.update(dt, time);
    for (const c of clasps) c.update(dt, time);
    shards = shards.filter((s) => {
      s.age += dt;
      s.vel.y -= s.fall * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      s.mesh.rotation.z += s.spin.z * dt;
      if (s.age < 3) return true;
      drop(s);
      return false;
    });
    zoom = lerp(zoom, zoomGoal, 1 - Math.exp(-7 * dt));
    shake *= Math.exp(-6 * dt);
    camera.position.set(camX + Math.sin(time * 71) * shake, camY / zoom + Math.cos(time * 63) * shake, camZ / zoom);
    if (env && stale % (mode === 'hero' && gloomGoal < 1 ? 3 : quality.now.every) === 0 && !(calm && stale > 9)) {
      env.update(time);
      renderer.setRenderTarget(painted);
      renderer.render(world, worldCam);
      renderer.setRenderTarget(null);
    }
    stale++;
    if (scanning < 1) scanning = Math.min(scanning + dt / scanTime, 1);
    // Eases in and out, so the light neither starts nor stops with a jerk.
    seen.scan.value = scanning * 0.35 + scanning * scanning * (3 - 2 * scanning) * 0.65;
    gloom += (gloomGoal - gloom) * (1 - Math.exp(-dt * 5));
    seen.dim.value = gloom;
    // The backdrop hangs in front of the camera: let it drift a little with zoom and shake.
    backdrop.position.set(Math.sin(time * 71) * shake * -2, Math.cos(time * 63) * shake * -2, -60 / (1 + (zoom - 1) * 0.35));
    if (warp.on) warp.update(dt, innerWidth / innerHeight);
    if (!warp.on || !warp.leaving) renderer.render(scene, camera);
    if (warp.on) {
      renderer.autoClear = false;
      renderer.render(warp.scene, warp.camera);
      renderer.autoClear = true;
    }
  });

  const drop = (s) => { s.mesh.removeFromParent(); s.mesh.geometry.dispose(); };
  const clearShards = () => { shards.forEach(drop); shards = []; props.forEach((p) => p.dispose()); props = []; };
  function endDab() {
    if (!clasps.length) return;
    clasps.forEach((c) => c.dispose());
    clasps = [];
    for (const h of hands.values()) h.slot.visible = true;
  }
  /** Smash a hand to bits, flung away from its base. */
  function smash(hand, count) {
    const from = hand.root.getWorldPosition(new Vector3());
    const pieces = hand.shatter((at) => {
      const seeds = Array.from({ length: count }, () => at[(Math.random() * at.length) | 0]);
      return (c) => seeds.reduce((best, s, i) => (s.distanceToSquared(c) < seeds[best].distanceToSquared(c) ? i : best), 0);
    }, scene);
    for (const p of pieces) {
      p.vel = p.mesh.position.clone().sub(from).normalize().multiplyScalar(1.5 + Math.random() * 3);
      p.vel.add(new Vector3((Math.random() - 0.5) * 4, 2 + Math.random() * 3.5, Math.random() * 5));
      p.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(16);
    }
    shards.push(...pieces);
  }
  /** Slice a hand cleanly in two. */
  function slice(hand) {
    const pieces = hand.shatter((at) => {
      const mid = at.reduce((s, v) => s.add(v), new Vector3()).divideScalar(at.length), n = new Vector3(0.75, 0.65, 0);
      return (c) => (c.clone().sub(mid).dot(n) > 0 ? 1 : -1);
    }, scene);
    for (const p of pieces) {
      p.vel.set(p.key * 0.9, 1.3 + p.key * 0.7, 0.6);
      p.spin.set(0.6, 0, p.key * -1.5);
      p.fall = 4;
    }
    shards.push(...pieces);
  }

  /** Paper's finish: cover the screen, wrap every stone, crush it and throw it in the bin. */
  async function binIt(winners, losers, fx, alive) {
    if (calm) { losers.forEach((h) => { h.mesh.visible = h.glow.visible = false; }); return; }
    const tween = async (ms, step) => {
      const from = performance.now();
      for (let t = 0; t < 1;) {
        t = Math.min((performance.now() - from) / ms, 1);
        step(t);
        await wait(16);
        if (!alive()) return false;
      }
      return true;
    };
    const ease = (t) => t * t * (3 - 2 * t), box = new THREE.Box3();
    const tall = innerWidth < innerHeight, side = winners[0].root.getWorldPosition(new Vector3()).x > 0.2 ? 1 : -1;
    const low = tall ? -1 : 0, mid = new Vector3(0, 0, camZ * 0.3);
    // Big enough to fill the view from close to the camera.
    const seenH = 2 * (camZ - mid.z) * Math.tan((FOV * RAD) / 2), W = seenH * camera.aspect * 0.72, H = seenH * 0.74;
    const jobs = losers.map((hand, i) => {
      hand.mesh.updateWorldMatrix(true, true);
      hand.mesh.skeleton.update();
      hand.mesh.computeBoundingBox();
      box.copy(hand.mesh.boundingBox).applyMatrix4(hand.mesh.matrixWorld);
      const at = box.getCenter(new Vector3()), size = box.getSize(new Vector3());
      const sheet = new Sheet(scene);
      props.push(sheet);
      return { hand, sheet, at, r: Math.min(Math.max(size.x, size.y) * 0.6, 1.25), z: i * 0.04, spin: new Vector3(Math.random() - 0.5, Math.random() - 0.5, -side).normalize() };
    });

    // 1. The sheet sweeps in and swallows the screen.
    fx.sound('whoosh');
    if (!(await tween(520, (t) => {
      const k = 1 - (1 - t) ** 3;
      for (const j of jobs) {
        j.sheet.mesh.position.set(side * (1 - k) * W * 2.6, camY + low * (1 - k) * H * 0.7, mid.z + j.z);
        j.sheet.mesh.rotation.set(0, side * (1 - k) * -0.7, side * (1 - k) * 0.5);
        j.sheet.shape({ w: W, h: H, bend: 0.12 + (1 - k) * 0.9, time: t });
      }
      if (t > 0.6) fx.cover(true);
    }))) return;
    if (!(await tween(140, (t) => jobs.forEach((j) => j.sheet.shape({ w: W, h: H, bend: 0.12, time: 1 + t * 0.2 }))))) return;

    // 2. It shrinks onto the stone and folds round it, middle first.
    fx.sound('crumple');
    if (!(await tween(680, (t) => {
      const k = ease(t);
      for (const j of jobs) {
        j.sheet.mesh.position.set(lerp(0, j.at.x, k), lerp(camY, j.at.y, k), lerp(mid.z + j.z, j.at.z, k));
        const s = Math.min(k * 1.15, 1);
        j.sheet.shape({ w: lerp(W, j.r * 1.9, s), h: lerp(H, j.r * 1.9, s), bend: 0.12 + Math.sin(t * Math.PI) * 0.35, wrap: Math.max(t * 1.45 - 0.45, 0), r: j.r * 1.12, crush: t * 0.4, time: t });
      }
      if (t > 0.5) fx.cover(false);
    }))) return;

    // 3. Squeeze, squeeze: the stone is gone inside a paper ball. The bin comes up meanwhile.
    losers.forEach((h) => { h.mesh.visible = h.glow.visible = false; });
    fx.sound('crumple');
    const s = Math.min(view.h * (tall ? 0.15 : 0.2), view.w * 0.17), floor = tall ? -s * 1.1 : -view.h * 0.47;
    const bin = new Dustbin(scene, winners[0].accent);
    props.push(bin);
    bin.root.scale.setScalar(s);
    const ball = Math.min(s * 0.56, jobs[0].r * 0.72);
    if (!(await tween(620, (t) => {
      for (const j of jobs) {
        const pinch = Math.sin(t * Math.PI * 2) ** 2 * 0.12;
        j.sheet.mesh.scale.set(1 + pinch, 1 - pinch, 1);
        j.sheet.shape({ w: 1, h: 1, wrap: 1.2, r: lerp(j.r * 1.12, ball, ease(t)), crush: 0.4 + t * 0.6 });
        j.sheet.mesh.rotation.z = Math.sin(t * 9) * 0.25;
      }
      const rise = 1 - (1 - t) ** 3 * (1 - t * 1.6);
      bin.root.position.set(0, lerp(floor - view.h * 0.9 - 2 * s, floor, rise), 0.4);
      bin.open(ease(Math.min(Math.max(t * 2 - 1, 0), 1)));
    }))) return;

    // 4. Up, over and in, one after the other.
    fx.sound('toss');
    const gap = Math.min(130, 700 / jobs.length), flight = 620, total = flight + gap * (jobs.length - 1);
    const starts = jobs.map((j) => j.sheet.mesh.position.clone()), spinQ = new Quaternion();
    const landed = new Set();
    bin.root.updateMatrixWorld(true);
    const mouth = bin.inside(2.3), bottom = bin.inside(0.55);
    let bump = 0;
    if (!(await tween(total, (t) => {
      jobs.forEach((j, i) => {
        const f = Math.min(Math.max((t * total - i * gap) / flight, 0), 1), m = j.sheet.mesh;
        if (!f) return;
        if (f < 0.78) {
          const k = f / 0.78, high = Math.min(Math.max(starts[i].y, mouth.y) + s * 1.5, camY + view.h * 0.4 - ball);
          m.position.lerpVectors(starts[i], mouth, k);
          // A throw: up to `high`, then down through the mouth of the bin.
          m.position.y = (1 - k) ** 2 * starts[i].y + 2 * k * (1 - k) * (high * 2 - (starts[i].y + mouth.y) / 2) + k * k * mouth.y;
        } else m.position.lerpVectors(mouth, bottom, ((f - 0.78) / 0.22) ** 1.4);
        m.quaternion.copy(spinQ.setFromAxisAngle(j.spin, f * 9));
        if (f > 0.94 && !landed.has(i)) { landed.add(i); fx.sound('bin'); bump = 1; }
      });
      bump *= 0.86;
      bin.can.rotation.z = Math.sin(t * 40) * 0.07 * bump;
      bin.can.scale.set(1 + 0.05 * bump, 1 - 0.07 * bump, 1 + 0.05 * bump);
    }))) return;

    // 5. The lid slams shut and the can rattles.
    if (!(await tween(170, (t) => bin.open(1 - t * t)))) return;
    jobs.forEach((j) => { j.sheet.mesh.visible = false; });
    fx.sound('lid');
    shake = 0.12;
    tween(700, (t) => {
      const k = (1 - t) ** 2;
      bin.can.rotation.z = Math.sin(t * 34) * 0.1 * k;
      bin.open(Math.abs(Math.sin(t * 20)) * 0.07 * k);
      bin.can.position.y = Math.abs(Math.sin(t * 15)) * 0.14 * k;
    });
    await wait(260);
  }

  const all = (fn) => { for (const [id, h] of hands) fn(h, id); };
  return {
    images,
    get scene() { return envName; },
    setScene: showScene,
    /** Someone is about to choose this scene: get a head start. */
    expect(name) { if (SCENES[name] && name !== envName) prepare(name); },
    scan: () => depthScan(false),
    /** 'hero' shows one big hand for the menus, 'game' the players' hands. */
    aim() { if (mode === 'hero') aim(); },
    setMode(m, dark = false) { gloomGoal = dark ? 0.2 : 1; mode = m; layout(); },
    /** The opening: scan the whole landscape in full light. Resolves when the menu may appear. */
    async reveal() {
      if (calm) return;
      const after = gloomGoal;
      gloom = gloomGoal = 1;
      hero.slot.visible = false;
      depthScan(true, 3);
      await wait(2150);
      if (mode === 'hero') { gloomGoal = after; hero.slot.visible = true; }
    },
    layout,
    /** ids in seat order. This player's hand always comes first: left, or at the bottom. */
    setPlayers(ids, mine) {
      const i = Math.max(ids.indexOf(mine), 0);
      const next = [...ids.slice(i), ...ids.slice(0, i)];
      if (next.join() === order.join()) return;
      for (const [id, h] of hands) if (!next.includes(id)) { h.dispose(); hands.delete(id); }
      for (const id of next) if (!hands.has(id)) hands.set(id, new Hand(shapes, stage, id));
      order = next;
      layout();
    },
    /** Jump through hyperspace. Resolves when the game comes into view. */
    warp() {
      if (calm) return Promise.resolve();
      warp.start();
      return wait(ARRIVE * 1000);
    },
    idle() { warp.stop(); endDab(); clearShards(); zoomGoal = 1; all((h) => { h.reset(); h.pose('rock'); }); },
    preview(move) {
      const me = hands.get(order[0]);
      me.pose(move);
      me.goal.x = -0.35;
      me.charge = 0;
    },
    /** Three pumps, then every hand opens on the same beat. `moves` is id -> move; `beat(i)` fires on each. */
    async throwHands(moves, beat, alive) {
      const set = (fn) => all((h, id) => { if (moves[id]) fn(h, id); });
      all((h, id) => {
        h.pose('rock', 20);
        h.idle = false;
        h.follow = 16;
        h.goal = { x: moves[id] ? -0.25 : -1.3, y: 0, tilt: 0, roll: 0 };
      });
      await wait(260);
      for (let i = 0; i < 3; i++) {
        if (!alive()) return;
        set((h) => { h.goal.y = 0.35; h.goal.tilt = 26; });
        await wait(230);
        if (!alive()) return;
        set((h) => { h.goal.y = -0.12; h.goal.tilt = -5; h.follow = 26; });
        beat(i);
        shake = calm ? 0 : 0.05;
        await wait(230);
      }
      if (!alive()) return;
      set((h) => { h.goal.y = 0.4; h.goal.tilt = 30; });
      await wait(260);
      if (!alive()) return;
      set((h, id) => {
        h.goal = { x: 0, y: 0, tilt: 0, roll: 0 };
        h.pose(moves[id], 32);
      });
      shake = calm ? 0 : 0.14;
      beat(3);
      await wait(520);
    },
    /** Lean the big hand towards a point; -1..1 each way, 0 0 is straight ahead. */
    look(x, y) { toy.look = [x, y]; },
    hold(on) { toy.held = on; if (on) toy.speed = [0, 0]; },
    /** Turn it by this many radians, over `dt` seconds. */
    spin(x, y, dt) {
      [x, y].forEach((by, i) => {
        toy.turn[i] += by;
        toy.speed[i] = Math.min(Math.max(lerp(toy.speed[i], by / dt, 0.5), -16), 16);
      });
    },
    poke() {
      nextPose(20);
      hero.charge = 0;
      hero.size = 0.8;
    },
    /** Everyone finds a partner: a slap, then a grip. `beat(i)` fires on each. */
    async dab(ids, beat, alive) {
      endDab();
      const pairs = [];
      for (let i = 0; i < ids.length; i += 2) pairs.push(ids.slice(i, i + 2));
      if (ids.length > 2 && ids.length % 2) pairs.at(-2).push(...pairs.pop());
      const n = pairs.length, cols = view.w > view.h * 1.3 ? Math.min(n, 3) : n > 2 ? 2 : 1, rows = Math.ceil(n / cols);
      const size = Math.min(view.w / (cols * 3.3), view.h / (rows * 3.3), 1.3);
      clasps = pairs.map((pair, i) => {
        const row = Math.floor(i / cols), inRow = Math.min(cols, n - row * cols), cell = new Group();
        const c = new Clasp(cell, pair.map((id) => new Hand(shapes, cell, id)), ACCENTS[pair[0] % ACCENTS.length]);
        cell.scale.setScalar(size);
        cell.position.set(((i % cols) - (inRow - 1) / 2) * 3.3 * size, ((rows - 1) / 2 - row) * 3.3 * size, 0);
        scene.add(cell);
        return c;
      });
      for (const h of hands.values()) h.slot.visible = false;
      const go = async (ms, apart, stiff) => {
        await wait(ms);
        if (alive()) clasps.forEach((c) => c.go(apart, stiff));
        return alive();
      };
      const hit = async (i) => {
        await wait(130);
        if (!alive()) return;
        clasps.forEach((c) => c.hit(i));
        beat(i);
        shake = calm ? 0 : 0.12 + i * 0.08;
        if (i && n === 1) zoomGoal = 1.3;
      };
      if (!(await go(0, 1.7, 70))) return;
      if (!(await go(620, -0.3, 420))) return;
      await hit(0);
      if (!(await go(160, 1.5, 110))) return;
      if (!(await go(520, -0.3, 480))) return;
      await hit(1);
    },
    /**
     * Play out the round's best move. `gains` is id -> players beaten; `fx` supplies the
     * full-page effects: transform(), cut(), cover(on), crack() and sound(name).
     */
    async finish(moves, gains, fx, alive) {
      const ids = Object.keys(gains).map(Number).filter((id) => hands.has(id));
      const star = ids.reduce((a, b) => (gains[b] > gains[a] ? b : a), ids[0]);
      if (!gains[star]) {
        ids.forEach((id) => { hands.get(id).goal.x = 0.2; });
        await wait(140);
        if (alive()) ids.forEach((id) => { hands.get(id).goal.x = -0.35; });
        return;
      }
      const move = moves[star], ring = order.length > 2;
      const winners = ids.filter((id) => moves[id] === move).map((id) => hands.get(id));
      const losers = ids.filter((id) => moves[id] === BEATS[move]).map((id) => hands.get(id));
      const goal = (hs, g, follow) => hs.forEach((h) => { Object.assign(h.goal, g); if (follow) h.follow = follow; });

      // The winning hand turns into the real thing, in close-up.
      zoomGoal = ring ? 1.1 : 1.22;
      winners.forEach((h) => {
        h.cover(move === 'scissors' ? 'soft' : move, element[move]);
        h.charge = 0.25;
        h.sizeGoal = ring ? 1.18 : 1.3;
        h.idle = false;
      });
      // Paper needs something to wrap, so the losing fist turns to stone as well.
      if (move === 'paper') losers.forEach((h) => h.cover('rock', element.rock));
      const changing = move === 'paper' ? [...winners, ...losers] : winners;
      fx.transform();
      // Depth scan: a line of light passes from heel to fingertips, leaving stone, paper or steel behind it.
      const from = performance.now(), length = calm ? 1 : 520;
      for (let t = 0; t < 1;) {
        t = Math.min((performance.now() - from) / length, 1);
        element.scan.value = -0.4 + t * 2.9;
        changing.forEach((h) => { h.skin.userData.live.uScan.value = element.scan.value; });
        await wait(16);
        if (!alive()) return;
      }
      element.scan.value = 9;
      winners.forEach((h) => h.become(move === 'scissors' ? 'soft' : move, element[move]));

      if (move === 'rock') {
        goal(winners, { x: -0.3, y: ring ? 0.5 : 0.95, tilt: 42 }, 9);
        await wait(430);
        if (!alive()) return;
        goal(winners, { x: ring ? 0.7 : 1.15, y: 0, tilt: -10 }, 34);
        await wait(80);
        if (!alive()) return;
        shake = calm ? 0 : 0.4;
        losers.forEach((h) => smash(h, ring ? 14 : 30));
        fx.crack();
        await wait(calm ? 300 : 1150); // the glass holds, then falls
      } else if (move === 'scissors') {
        goal(winners, { x: 0.4 }, 14);
        for (let i = 0; i < 2; i++) {
          winners.forEach((h) => h.pose(SNIP, 45));
          await wait(105);
          if (!alive()) return;
          winners.forEach((h) => h.pose('scissors', 45));
          await wait(105);
          if (!alive()) return;
        }
        await fx.cut();
        if (!alive()) return;
        losers.forEach(slice);
        await wait(250);
      } else {
        losers.forEach((h) => { h.become('rock', element.rock); h.idle = false; });
        goal(winners, { x: -0.55, y: 0.15, tilt: 8 }, 10);
        await binIt(winners, losers, fx, alive);
      }
      if (alive()) zoomGoal = 1;
    },
  };
}
