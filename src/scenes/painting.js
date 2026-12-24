// A landscape painted by shaders. The camera never moves, so the slow part (marching rays through the
// terrain, lighting it) runs once per screen size. Each frame then only adds what moves.
import * as THREE from 'three';
import { FOV, DEPTH } from './view.js';

const NOISE = /* glsl */`
float hash(vec2 p){ vec3 v = fract(vec3(p.xyx) * .1031); v += dot(v, v.yzx + 33.33); return fract((v.x + v.y) * v.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
const mat2 TURN = mat2(.8, .6, -.6, .8);
float fbm(vec2 p, int n){ float s = 0., a = .5, w = 0.; for (int i = 0; i < n; i++) { s += a * noise(p); w += a; p = TURN * p * 2.03 + 7.1; a *= .5; } return s / w; }
float ridge(vec2 p, int n){ float s = 0., a = .5, w = 0.; for (int i = 0; i < n; i++) { float r = 1. - abs(noise(p) * 2. - 1.); s += a * r * r; w += a; p = TURN * p * 2.07 + 3.7; a *= .52; } return s / w; }
`;
const HEAD = /* glsl */`precision highp float; precision highp int;
in vec2 ndc; uniform float aspect; const float T = ${Math.tan((FOV * Math.PI) / 360).toFixed(5)}; const vec3 EYE = vec3(0., 0., ${DEPTH.toFixed(4)}); const float SKY = 400.;
${NOISE}`;
const VERT = 'out vec2 ndc; void main(){ ndc = position.xy; gl_Position = vec4(position.xy, 0., 1.); }';
/** Marches a heightfield `float H(vec2 xz, int detail)`. Returns SKY when nothing is hit. Needs `CEILING`, a height nothing reaches. */
export const MARCH = /* glsl */`
// H is costly to compile as well as to run, so each of these calls it from a single place.
float march(vec3 rd, float far){
  float t = 2.5, a = t, b = 0., d = 1.; int halvings = 0;
  for (int i = 0; i < 180; i++) {
    vec3 p = EYE + rd * t;
    if (rd.y > 0. && p.y > CEILING) return SKY;
    d = p.y - H(p.xz, d < .9 ? 5 : 3);
    if (halvings > 0) { if (d < 0.) b = t; else a = t; if (++halvings > 6) return b; t = (a + b) * .5; }
    else if (d < .004 * t) { b = t; halvings = 1; t = (a + b) * .5; }
    else { a = t; t += max(d * .42, .012 * t); if (t > far) return SKY; }
  }
  return t;
}
/** Slope of the ground in xy, its mean height nearby in z. */
vec3 around(vec2 p, float e, int n){ vec3 s = vec3(0.); vec2 o = vec2(1., 0.); for (int i = 0; i < 4; i++) { s += vec3(o, .25) * H(p + o * e, n); o = vec2(-o.y, o.x); } return s; }
vec3 slope(vec2 p, float e, int n){ vec3 s = around(p, e, n); return normalize(vec3(-s.x, 2. * e, -s.y)); }
`;

const later = () => new Promise((r) => requestAnimationFrame(r));

/**
 * The slow picture is painted in small tiles, each sent only once the graphics chip has finished the last.
 * One long job would freeze the page, and browsers kill the graphics of a page that hogs the chip.
 * `still`: GLSL with `void still(vec3 rd, out vec3 col, out float dist, out vec4 extra)`, drawn once.
 * `alive`: GLSL with `void alive(vec3 rd, inout vec3 col, inout float dist, vec4 extra)`, drawn every frame.
 */
export class Painting {
  /** How many pictures are being painted now. */
  static busy = 0;
  constructor(still, alive) {
    this.target = null;
    this.job = 0;
    this.uniforms = { aspect: { value: 1 }, time: { value: 0 }, picture: { value: null }, extra: { value: null } };
    this.aim = { value: 1 }; // aspect of the picture being painted
    const flat = { glslVersion: THREE.GLSL3, vertexShader: VERT, uniforms: this.uniforms, depthTest: false };
    const quad = new THREE.PlaneGeometry(2, 2);
    this.once = new THREE.Scene();
    const base = new THREE.Mesh(quad, new THREE.ShaderMaterial({ ...flat, uniforms: { aspect: this.aim }, fragmentShader: `${HEAD}
      layout(location = 0) out vec4 a; layout(location = 1) out vec4 b;
      ${still}
      void main(){ vec3 col = vec3(0.); float dist = SKY; vec4 e = vec4(0.); still(normalize(vec3(ndc.x * aspect * T, ndc.y * T, -1.)), col, dist, e); a = vec4(min(col, vec3(60.)), dist); b = e; }` }));
    base.frustumCulled = false;
    this.once.add(base);
    // Writes real depth, so plants and fish sort with the landscape and the depth scan follows it.
    this.mesh = new THREE.Mesh(quad, new THREE.ShaderMaterial({ ...flat, depthTest: true, depthFunc: THREE.AlwaysDepth, fragmentShader: `${HEAD}
      uniform float time; uniform sampler2D picture, extra; uniform mat4 projectionMatrix; out vec4 o;
      vec3 pictureAt(vec2 n){ return texture(picture, clamp(n * .5 + .5, .002, .998)).rgb; }
      ${alive}
      void main(){ vec3 rd = normalize(vec3(ndc.x * aspect * T, ndc.y * T, -1.)); vec4 s = texture(picture, ndc * .5 + .5); vec3 col = s.rgb; float dist = s.a;
        alive(rd, col, dist, texture(extra, ndc * .5 + .5)); o = vec4(max(col, 0.), 1.);
        float z = max(-rd.z * dist, .6); gl_FragDepth = clamp((projectionMatrix[2][2] * -z + projectionMatrix[3][2]) / z * .5 + .5, 0., .99999); }` }));
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
  }

  /** Paint for this size. Until it is done the old picture stays. Resolves true when finished, false if overtaken. */
  async paint(renderer, aspect, w, h, settle = 0) {
    if (this.target?.width === w && this.target.height === h) { this.job++; return true; }
    const job = ++this.job;
    if (settle) await new Promise((r) => setTimeout(r, settle)); // the size may still be changing
    if (job !== this.job) return false;
    const next = new THREE.WebGLRenderTarget(w, h, { count: 2, type: THREE.HalfFloatType, depthBuffer: false });
    next.scissorTest = true;
    const gl = renderer.getContext(), camera = new THREE.Camera();
    Painting.busy++;
    try {
      let y = 0, x = 0, high = 0, area = 6000;
      while (y < h) {
        // A tile covers as much as this device manages in a frame or so: part of a row, or many rows at once.
        if (!x) high = Math.min(Math.max(Math.round(area / w), 64), h - y);
        const wide = Math.min(Math.max(Math.round(area / high), 16), w - x);
        next.scissor.set(x, y, wide, high);
        this.aim.value = aspect;
        const old = renderer.getRenderTarget(), sent = performance.now();
        renderer.setRenderTarget(next);
        renderer.render(this.once, camera);
        renderer.setRenderTarget(old);
        const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        let done = false;
        while (!done) {
          await later();
          if (job !== this.job || gl.isContextLost()) { next.dispose(); return false; }
          done = !fence || gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED;
        }
        if (fence) gl.deleteSync(fence);
        const took = performance.now() - sent;
        area = Math.min(Math.max(area * (took < 24 ? 2.5 : took > 50 ? 0.5 : 1), 1500), 3e5);
        x += wide;
        if (x >= w) { x = 0; y += high; }
      }
    } finally { Painting.busy--; }
    this.target?.dispose();
    this.target = next;
    this.uniforms.picture.value = next.textures[0];
    this.uniforms.extra.value = next.textures[1];
    this.uniforms.aspect.value = aspect;
    return true;
  }

  /** The graphics were reset and took the picture with them. */
  forget() { this.job++; this.target = null; }
  dispose() { this.job++; this.target?.dispose(); this.target = null; }
}
