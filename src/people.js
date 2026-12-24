import * as THREE from 'three';
import { opal } from './materials.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const UPPER = 0.58, FORE = 0.58;

// Limb directions. "near" is the arm on -X, "far" the one on +X; a dab leans towards +X.
const STAND = { nearU: V(-0.35, -1, 0.05), nearF: V(-0.1, -1, 0.25), farU: V(0.35, -1, 0.05), farF: V(0.1, -1, 0.25), head: [0, 0, 0], lean: 0, dip: 0 };
const WIND = { nearU: V(-0.9, -0.35, 0.3), nearF: V(0.2, 1, 0.5), farU: V(0.9, -0.35, 0.3), farF: V(-0.2, 1, 0.5), head: [0, 0, 0.1], lean: 0.04, dip: -0.14 };
const DAB = { nearU: V(0.3, 0.55, 0.85), nearF: V(0.9, 0.52, 0.12), farU: V(0.86, 0.5, 0), farF: V(0.86, 0.5, 0), head: [0.5, 0.35, -0.42], lean: -0.13, dip: -0.05 };
const POSES = { stand: STAND, wind: WIND, dab: DAB };

/** A soft, round figure in one colour that melts into the dark, wearing opal shades. */
export class Person {
  constructor(parent, accent, shift) {
    this.root = new THREE.Group();
    parent.add(this.root);
    const skin = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5, envMapIntensity: 0.4 });
    skin.onBeforeCompile = (s) => {
      s.uniforms.uGlow = { value: new THREE.Color(accent) };
      s.vertexShader = `varying float vH;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position.y;');
      s.fragmentShader = `uniform vec3 uGlow;\n${s.fragmentShader}`.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat edge = 1. - abs(dot(normalize(vNormal), normalize(vViewPosition)));\ntotalEmissiveRadiance += uGlow * pow(edge, 2.5) * .8;');
    };
    // The body fades out towards the feet.
    const fade = skin.clone();
    fade.transparent = true;
    fade.onBeforeCompile = (s) => {
      skin.onBeforeCompile(s);
      s.fragmentShader = `varying float vH;\n${s.fragmentShader}`.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a *= smoothstep(-1.5, .15, vH);');
    };
    fade.customProgramCacheKey = () => 'fade';
    skin.customProgramCacheKey = () => 'figure';
    this.shades = opal('#ffffff', shift);

    this.torso = new THREE.Group();
    this.root.add(this.torso);
    const add = (geo, mat, under) => { const m = new THREE.Mesh(geo, mat); under.add(m); return m; };
    const body = add(new THREE.CapsuleGeometry(0.55, 1.5, 12, 32), fade, this.torso);
    body.position.y = -0.25;
    body.scale.z = 0.75;
    this.head = new THREE.Group();
    this.head.position.y = 1.2;
    this.torso.add(this.head);
    add(new THREE.SphereGeometry(0.5, 40, 28), skin, this.head).position.y = 0.36;
    const glasses = add(new THREE.CapsuleGeometry(0.13, 0.5, 8, 24), this.shades, this.head);
    glasses.rotation.z = Math.PI / 2;
    glasses.position.set(0, 0.42, 0.43);
    glasses.scale.z = 0.6;

    this.limbs = {};
    for (const [key, len, r] of [['nearU', UPPER, 0.18], ['farU', UPPER, 0.18], ['nearF', FORE, 0.165], ['farF', FORE, 0.165]]) {
      const joint = new THREE.Group();
      this.torso.add(joint);
      add(new THREE.CapsuleGeometry(r, len, 8, 20), skin, joint).position.y = len / 2;
      if (key.endsWith('F')) add(new THREE.SphereGeometry(0.21, 24, 18), skin, joint).position.y = len + 0.12;
      this.limbs[key] = joint;
    }
    this.now = Object.fromEntries(['nearU', 'nearF', 'farU', 'farF'].map((k) => [k, STAND[k].clone()]));
    Object.assign(this.now, { head: [0, 0, 0], lean: 0, dip: 0 });
    this.pose('stand');
    this.y = -7;
    this.vel = this.up = 0;
  }

  /** which: 'stand' | 'wind' | 'dab'; dir: 1 leans right, -1 left */
  pose(which, dir = 1, speed = 10) {
    this.goal = POSES[which];
    this.speed = speed;
    this.flip = dir;
  }

  update(dt) {
    const n = this.now, g = this.goal, k = 1 - Math.exp(-this.speed * dt), flip = this.flip;
    for (const key of Object.keys(this.limbs)) {
      // A dab the other way is the same pose with the arms swapped and mirrored.
      const from = flip > 0 ? key : key.startsWith('near') ? key.replace('near', 'far') : key.replace('far', 'near');
      const to = g[from].clone().normalize();
      to.x *= flip;
      n[key].lerp(to, k);
    }
    g.head.forEach((v, i) => { n.head[i] += ((i ? flip : 1) * v - n.head[i]) * k; });
    n.lean += (g.lean * flip - n.lean) * k;
    n.dip += (g.dip - n.dip) * k;
    // Springy entrance.
    this.vel += ((this.up - this.y) * 130 - this.vel * 13) * dt;
    this.y += this.vel * dt;
    this.root.position.y = this.y;
    this.torso.position.y = n.dip;
    this.torso.rotation.z = n.lean;
    this.head.rotation.set(...n.head);
    for (const [side, x] of [['near', -0.5], ['far', 0.5]]) {
      const u = n[`${side}U`].clone().normalize(), f = n[`${side}F`].clone().normalize();
      const upper = this.limbs[`${side}U`], fore = this.limbs[`${side}F`];
      upper.position.set(x, 0.72, 0);
      fore.position.copy(upper.position).addScaledVector(u, UPPER);
      upper.quaternion.setFromUnitVectors(UP, u);
      fore.quaternion.setFromUnitVectors(UP, f);
    }
  }
}
