// A jump through hyperspace, on the way into a match.
// Adapted from ThreeUI's Warp Field by Meng To (MIT licence, see THIRD_PARTY_NOTICES.md).
import * as THREE from 'three';

export const JUMP = 1.75; // seconds from start to finish
export const ARRIVE = 1.1; // when the game starts to show through

const COUNT = 900, NEAR = 200, FAR = -1800;
const PALETTE = ['#ffffff', '#dbeafe', '#93a5ff', '#b18cff', '#8dfcc8', '#ff8fd6'].map((c) => new THREE.Color(c));
const smooth = (a, b, x) => { x = Math.min(Math.max((x - a) / (b - a), 0), 1); return x * x * (3 - 2 * x); };

function drawing(size, paint) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d'), size);
  return new THREE.CanvasTexture(c);
}
/** Vertical streaks of light, drawn past both ends so the pattern repeats without a seam. */
const tunnelArt = () => drawing(512, (g, size) => {
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 240; i++) {
    const x = Math.random() * size, w = Math.random() * 3 + 0.6, h = Math.random() * 320 + 90, y = Math.random() * size;
    const a = (Math.random() * 0.45 + 0.08).toFixed(3);
    for (const o of [-size, 0, size]) {
      const l = g.createLinearGradient(0, y + o, 0, y + o + h);
      l.addColorStop(0, 'rgba(191,200,254,0)');
      l.addColorStop(0.5, `rgba(214,220,255,${a})`);
      l.addColorStop(1, 'rgba(170,147,253,0)');
      g.fillStyle = l;
      g.fillRect(x, y + o, w, h);
    }
  }
});
const glowArt = () => drawing(256, (g, size) => {
  const l = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  l.addColorStop(0, 'rgba(255,255,255,1)');
  l.addColorStop(0.18, 'rgba(219,226,254,.55)');
  l.addColorStop(0.45, 'rgba(120,110,250,.16)');
  l.addColorStop(1, 'rgba(2,6,23,0)');
  g.fillStyle = l;
  g.fillRect(0, 0, size, size);
});

export class Warp {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.1, 3200);
    const flat = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false };
    const light = { ...flat, blending: THREE.AdditiveBlending };
    const add = (o, order) => { o.renderOrder = order; o.frustumCulled = false; this.scene.add(o); return o; };

    // Darkens whatever is behind the jump.
    this.veil = add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ ...flat, color: '#01020a' })), 0);
    this.veil.position.z = -3000;

    const tube = new THREE.CylinderGeometry(900, 240, 3000, 48, 1, true);
    // Fades to nothing at the far end, so its mouth has no visible edge.
    const wall = tube.attributes.position, fade = new Float32Array(wall.count * 3);
    for (let i = 0; i < wall.count; i++) fade.fill(Math.hypot(wall.getX(i), wall.getZ(i)) > 500 ? 1 : 0, i * 3, i * 3 + 3);
    tube.setAttribute('color', new THREE.BufferAttribute(fade, 3));
    tube.rotateX(Math.PI / 2);
    const art = tunnelArt();
    art.wrapS = art.wrapT = THREE.RepeatWrapping;
    art.repeat.set(4, 2);
    this.tunnel = add(new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ ...light, map: art, vertexColors: true, side: THREE.BackSide })), 1);
    this.tunnel.position.z = -1400;

    this.at = new Float32Array(COUNT * 6);
    this.long = new Float32Array(COUNT);
    const color = new Float32Array(COUNT * 6);
    for (let i = 0; i < COUNT; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 760 + 14, c = PALETTE[(Math.random() * PALETTE.length) | 0];
      this.at[i * 6] = this.at[i * 6 + 3] = Math.cos(a) * r;
      this.at[i * 6 + 1] = this.at[i * 6 + 4] = Math.sin(a) * r;
      this.at[i * 6 + 2] = FAR + Math.random() * (NEAR - FAR);
      this.long[i] = 170 + Math.random() * 420;
      c.toArray(color, i * 6); // bright head, tail fading to black
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.at, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    this.streaks = add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ ...light, vertexColors: true })), 2);

    this.glow = add(new THREE.Sprite(new THREE.SpriteMaterial({ ...light, map: glowArt() })), 3);
    this.glow.position.z = -900;
    this.age = JUMP;
  }

  get on() { return this.age < JUMP; }
  /** Still leaving: the last picture is left to dissolve into the streaks. */
  get leaving() { return this.age < 0.38; }
  start() { this.age = 0; }
  stop() { this.age = JUMP; }

  update(dt, aspect) {
    const t = this.age += dt;
    if (this.camera.aspect !== aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
    this.veil.scale.set(4800 * aspect, 4800, 1); // a little more than the camera sees at that distance
    const rush = smooth(0, 0.6, t), away = 1 - smooth(ARRIVE, JUMP, t), step = dt * (300 + 3400 * rush * (0.35 + 0.65 * away));
    // While leaving, frames pile up on each other, so the veil only takes a little off each time.
    this.veil.material.opacity = this.leaving ? 1 - Math.exp(-dt * 9) : away;
    for (let i = 0, p = this.at; i < COUNT; i++) {
      const k = i * 6 + 2;
      p[k] += step;
      if (p[k] > NEAR + this.long[i]) p[k] = FAR;
      p[k + 3] = p[k] - this.long[i] * (0.15 + rush);
    }
    this.streaks.geometry.attributes.position.needsUpdate = true;
    this.streaks.material.opacity = Math.min(t * 5, 1) * away * (this.leaving ? 0.5 : 1);
    this.tunnel.material.map.offset.y -= step * 0.0016;
    this.tunnel.rotation.z += dt * 0.1;
    this.tunnel.material.opacity = smooth(0.2, 0.7, t) * away * 0.6;
    // The light ahead swells until you come out through it.
    const flare = smooth(0.75, ARRIVE + 0.12, t);
    this.glow.scale.setScalar(500 + 420 * rush + 2600 * flare ** 2);
    this.glow.material.opacity = (0.55 * rush + 0.45 * flare) * (1 - smooth(ARRIVE + 0.05, JUMP - 0.15, t)) * (this.leaving ? 0.3 : 1);
  }
}
