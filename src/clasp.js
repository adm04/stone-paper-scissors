import * as THREE from 'three';

// The opening: two hands swing in, slap palms, pull back and lock together, thumbs up.
// Fingers are [spread, curl at joint 1, 2, 3], the thumb three directions, as in stage.js.
const OPEN = { fingers: [[9, 6, 8, 6], [3, 5, 8, 6], [-4, 6, 8, 6], [-11, 8, 10, 8]], thumb: [[0.5, 0.86, -0.05], [0.6, 0.8, 0], [0.68, 0.73, 0]] };
const GRIP = { fingers: [[5, 26, 74, 52], [1, 24, 76, 52], [-3, 26, 76, 52], [-8, 30, 74, 50]], thumb: [[0.55, 0.8, -0.25], [0.6, 0.4, -0.7], [0.4, -0.1, -0.9]] };
const LEAN = 0.72; // radians from level that each hand points upwards
const PALM = 0.5; // how far each hand's origin stays from the middle of the grip
const FAR = 5.5;

/** Two hands, or three when the number of players is odd: the third bumps the grip from below. */
export class Clasp {
  constructor(parent, hands, color) {
    this.root = new THREE.Group();
    parent.add(this.root);
    this.hands = hands;
    hands.forEach((h, i) => {
      this.root.add(h.slot);
      h.place({ mirror: i === 1, angle: 0, base: 0, ring: false });
      Object.assign(h, { x: 0, view: 0, idle: false, goal: { x: 0, y: 0, tilt: 0, roll: 0 } });
      // The left hand shows its back and the right one its palm, so they meet face to face.
      if (i === 0) h.mesh.scale.z = 1;
      h.glow.position.z = -1.6;
      h.snap(i === 2 ? 'rock' : OPEN);
    });
    this.burst = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { t: { value: 1 }, color: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 p; uniform float t; uniform vec3 color;
        void main(){
          float r = length(p), turn = atan(p.y, p.x) * 3.8197, id = floor(turn), odd = fract(sin(id * 78.2) * 437.5);
          float wide = abs(fract(turn) - .5) * r * .2618, from = 1.35 + odd * .35 + t * 1.1, to = from + (.9 + odd * 1.3) * smoothstep(0., .25, t);
          float ray = smoothstep(.035, .015, wide) * smoothstep(from, from + .06, r) * smoothstep(to, to - .06, r);
          gl_FragColor = vec4(mix(color, vec3(1.), .35), ray * (1. - t) * (1. - t) * 1.6);
          #include <colorspace_fragment>
        }`,
    }));
    this.burst.position.z = -1.7;
    this.root.add(this.burst);
    this.gap = FAR;
    this.go(FAR, 70);
    this.speed = this.pump = 0;
  }

  /** Move towards `apart`; negative presses the palms together. */
  go(apart, stiff) { this.apart = apart; this.stiff = stiff; }
  hit(locked) {
    this.burst.material.uniforms.t.value = 0;
    this.pump = locked ? 1 : 0;
    if (locked) this.hands.slice(0, 2).forEach((h) => h.pose(GRIP, 24));
  }

  update(dt, time) {
    for (let n = 0; n < 4; n++) { // small steps keep the spring steady on slow frames
      this.speed += ((this.apart - this.gap) * this.stiff - this.speed * 2 * Math.sqrt(this.stiff) * 0.85) * (dt / 4);
      this.gap += this.speed * (dt / 4);
    }
    const t = this.burst.material.uniforms.t;
    t.value = Math.min(t.value + dt * 1.3, 1);
    this.pump *= Math.exp(-2.6 * dt);
    this.root.position.y = Math.sin(time * 17) * this.pump * 0.16;
    this.hands.forEach((h, i) => {
      h.update(dt, time);
      const gap = Math.max(this.gap, 0);
      if (i === 2) {
        h.slot.rotation.z = Math.PI / 2;
        h.slot.position.set(0, -1.6 - gap, 0.1);
        return;
      }
      const side = i ? 1 : -1, lean = LEAN - Math.min(gap, 1.6) * 0.3;
      h.slot.rotation.z = -side * lean;
      h.slot.position.set(side * (Math.cos(lean) * PALM + gap), -Math.sin(lean) * PALM - gap * 0.35, side * -0.27);
    });
  }

  dispose() {
    this.hands.forEach((h) => h.dispose());
    this.root.removeFromParent();
    this.burst.geometry.dispose();
    this.burst.material.dispose();
  }
}
