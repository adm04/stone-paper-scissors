// Props for paper's finishing move: a sheet that covers the screen, wraps itself around a stone
// and is crushed into a ball, and the dustbin the ball ends up in.
import * as THREE from 'three';
import { paper } from './textures.js';
import { glowSprite } from './materials.js';
import { noise } from './noise.js';

const { Vector3 } = THREE;
const clamp = (x) => Math.min(Math.max(x, 0), 1);
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;

let art;
export class Sheet {
  constructor(parent) {
    if (!art) {
      art = new THREE.CanvasTexture(paper(1024, 768, 90, 38));
      art.colorSpace = THREE.SRGBColorSpace;
      art.anisotropy = 4;
    }
    const n = 46;
    this.geo = new THREE.PlaneGeometry(2, 2, n, n);
    // Jitter the grid, so the folds don't line up in rows.
    const p = this.geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      if (Math.abs(x) < 0.99 && Math.abs(y) < 0.99) p.setXY(i, x + (Math.random() - 0.5) * 0.7 * (2 / n), y + (Math.random() - 0.5) * 0.7 * (2 / n));
    }
    this.rest = p.array.slice();
    this.mat = new THREE.MeshStandardMaterial({ map: art, side: THREE.DoubleSide, roughness: 0.92, flatShading: true, envMapIntensity: 0.55 });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.seed = Math.random() * 50;
    parent.add(this.mesh);
  }

  /**
   * `w`, `h`: half size of the flat sheet. `bend`: how much it billows. `wrap` 0..1 folds it, middle
   * first, round a ball of radius `r`. `crush` 0..1 is how crumpled that ball is.
   */
  shape({ w, h, bend = 0, wrap = 0, r = 1, crush = 0, time = 0 }) {
    const p = this.geo.attributes.position, a = this.rest, s = this.seed;
    for (let i = 0; i < p.count; i++) {
      const u = a[i * 3], v = a[i * 3 + 1], far = Math.hypot(u, v) / Math.SQRT2;
      let x = u * w, y = v * h, z = bend * (Math.sin(u * 3 + time * 9 + s) * 0.5 + Math.cos(v * 2.4 - time * 7) * 0.35) + (noise(u * 3.5 + s, v * 3, 2) - 0.5) * h * 0.2;
      const k = smooth(wrap * 1.9 - far * 0.9);
      if (k > 0) {
        const phi = Math.atan2(v, u), theta = Math.min(far * 1.5, 1) * Math.PI;
        const sx = Math.sin(theta) * Math.cos(phi), sy = Math.sin(theta) * Math.sin(phi), sz = Math.cos(theta);
        // Big dents and sharp little ones. Folds further out lie on top of those below.
        const dent = (noise(sx * 2.1 + s, sy * 2.1, sz * 2.1) - 0.5) * 0.55 + (noise(sx * 6 + s, sy * 6 + far * 9, sz * 6) - 0.5) * 0.42;
        const R = r * (1 + dent * mix(0.35, 1, crush) + far * 0.05);
        x = mix(x, sx * R, k);
        y = mix(y, sy * R, k);
        z = mix(z, sz * R, k);
      }
      p.setXYZ(i, x, y, z);
    }
    p.needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

/** A small steel dustbin with a hinged lid. Its origin is the middle of its base; it is 2 units tall. */
export class Dustbin {
  constructor(parent, accent) {
    this.root = new THREE.Group();
    this.can = new THREE.Group(); // wobbles inside root
    this.root.add(this.can);
    this.mats = [
      new THREE.MeshStandardMaterial({ color: '#c3cddd', metalness: 0.45, roughness: 0.42, envMapIntensity: 1 }),
      new THREE.MeshStandardMaterial({ color: '#10141c', roughness: 1, side: THREE.BackSide, envMapIntensity: 0.1 }),
      new THREE.MeshBasicMaterial({ color: accent }),
    ];
    const [steel, dark, light] = this.mats;
    const add = (geo, mat, to = this.can) => { const m = new THREE.Mesh(geo, mat); to.add(m); return m; };
    // Ribbed side: the radius swells and dips around the can.
    const side = new THREE.CylinderGeometry(0.86, 0.66, 1.86, 96, 1, true);
    const p = side.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.028 * Math.cos(a * 16);
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    side.computeVertexNormals();
    add(side, steel).position.y = 0.95;
    add(new THREE.CylinderGeometry(0.83, 0.63, 1.84, 48, 1, true), dark).position.y = 0.95;
    add(new THREE.CylinderGeometry(0.66, 0.66, 0.05, 48), steel).position.y = 0.03;
    for (const [y, r, t] of [[1.88, 0.87, 0.055], [0.62, 0.755, 0.03], [1.3, 0.825, 0.03]]) {
      const ring = add(new THREE.TorusGeometry(r, t, 10, 64), y > 1.8 ? steel : light);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      if (y < 1.8) ring.scale.z = 0.6;
    }
    this.lid = new THREE.Group(); // hinged at the back
    this.lid.position.set(0, 1.92, -0.86);
    this.can.add(this.lid);
    const dome = add(new THREE.SphereGeometry(2.1, 48, 10, 0, Math.PI * 2, 0, 0.442), steel, this.lid);
    dome.position.set(0, -1.88, 0.86);
    dome.material.side = THREE.DoubleSide;
    const edge = add(new THREE.TorusGeometry(0.9, 0.05, 10, 64), steel, this.lid);
    edge.rotation.x = Math.PI / 2;
    edge.position.set(0, 0.02, 0.86);
    const knob = add(new THREE.TorusGeometry(0.16, 0.045, 10, 24, Math.PI), steel, this.lid);
    knob.position.set(0, 0.22, 0.86);
    this.halo = glowSprite(accent, 5.5, 0.4);
    this.halo.position.set(0, 1, -1.4);
    this.root.add(this.halo);
    this.root.rotation.x = 0.36; // tipped forward, so you can see into it
    parent.add(this.root);
    this.open(0);
  }

  open(k) { this.lid.rotation.x = -1.95 * k; }
  /** World position of a point inside the can, `y` up from its base. */
  inside(y) { return this.can.localToWorld(new Vector3(0, y, 0)); }
  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.mats.forEach((m) => m.dispose());
    this.halo.material.dispose();
  }
}
