// A landscape painted by shaders. The camera never moves, so the slow part (marching rays through the
// terrain, lighting it) runs once per screen size. Each frame then only adds what moves.
import * as THREE from 'three';
import { FOV, DEPTH } from './view.js';

export const NOISE = /* glsl */`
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
/** Marches a heightfield `float H(vec2 xz, int detail)`. Returns SKY when nothing is hit. */
export const MARCH = /* glsl */`
float march(vec3 rd, float far){ float t = 2.5, last = t; for (int i = 0; i < 170; i++) { vec3 p = EYE + rd * t; float d = p.y - H(p.xz, 5);
    if (d < .004 * t) { float a = last, b = t; for (int k = 0; k < 6; k++) { float m = (a + b) * .5; vec3 q = EYE + rd * m; if (q.y < H(q.xz, 5)) b = m; else a = m; } return b; }
    last = t; t += max(d * .42, .012 * t); if (t > far) return SKY; } return t; }
vec3 slope(vec2 p, float e, int n){ return normalize(vec3(H(p - vec2(e, 0), n) - H(p + vec2(e, 0), n), 2. * e, H(p - vec2(0, e), n) - H(p + vec2(0, e), n))); }
`;

/**
 * `still`: GLSL with `void still(vec3 rd, out vec3 col, out float dist, out vec4 extra)`, drawn once.
 * `alive`: GLSL with `void alive(vec3 rd, inout vec3 col, inout float dist, vec4 extra)`, drawn every frame.
 */
export class Painting {
  constructor(still, alive) {
    this.target = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: THREE.HalfFloatType, depthBuffer: false });
    this.uniforms = { aspect: { value: 1 }, time: { value: 0 }, picture: { value: this.target.textures[0] }, extra: { value: this.target.textures[1] } };
    const flat = { glslVersion: THREE.GLSL3, vertexShader: VERT, uniforms: this.uniforms, depthTest: false };
    const quad = new THREE.PlaneGeometry(2, 2);
    this.once = new THREE.Scene();
    const base = new THREE.Mesh(quad, new THREE.ShaderMaterial({ ...flat, uniforms: { aspect: this.uniforms.aspect }, fragmentShader: `${HEAD}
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

  layout(aspect, renderer, w, h) {
    this.uniforms.aspect.value = aspect;
    if (this.target.width === w && this.target.height === h) return;
    this.target.setSize(w, h);
    const old = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.once, new THREE.Camera());
    renderer.setRenderTarget(old);
  }
}
