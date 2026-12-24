import * as THREE from 'three';
import { paper, rock, cracks } from './textures.js';

/** One glow colour per seat, the same on everyone's screen. */
export const ACCENTS = ['#8dfcc8', '#6d8dff', '#ff8fd6', '#ffc46b', '#b18cff', '#6fe6ff', '#ff8672', '#d3f56f', '#eef2ff', '#ff6fa0'];

/** Soft studio boxes in opal colours, for reflections. */
export function opalStudio(renderer) {
  const scene = new THREE.Scene();
  const panel = (color, power, x, y, z, w, h) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  scene.background = new THREE.Color('#0a0d12');
  panel('#ffffff', 7, 0, 5, 2.5, 5, 2);
  panel('#9b7bff', 4, -5, 0.5, 1, 2, 5);
  panel('#6df0ff', 4, 5, 0.5, 1, 2, 5);
  panel('#ff9be0', 2.5, 0, -5, 1, 5, 2);
  panel('#ffffff', 1.4, 0, 1, 6, 2, 1.2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const map = pmrem.fromScene(scene, 0.04).texture;
  pmrem.dispose();
  return map;
}

export const clock = { value: 0 };

/** Shared by both sides of a transformation: the line of light where one becomes the other. */
const SCAN = '#define SCAN_EDGE(s) (vec3(.75,.92,1.) * (exp(-abs(vRest.x - s) * 26.) * 1.8 + exp(-abs(vRest.x - s) * 7.) * .3))\n';

const OPAL_HEAD = SCAN + /* glsl */`
uniform float uTime, uShift, uScan, uCharge; uniform vec3 uGlow; varying vec3 vRest; varying float vCrease;
float hash1(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  #define H(o) hash1(i+o)
  return mix(mix(mix(H(vec3(0,0,0)),H(vec3(1,0,0)),f.x),mix(H(vec3(0,1,0)),H(vec3(1,1,0)),f.x),f.y),
             mix(mix(H(vec3(0,0,1)),H(vec3(1,0,1)),f.x),mix(H(vec3(0,1,1)),H(vec3(1,1,1)),f.x),f.y),f.z); }
vec3 spectrum(float t){ return .62 + .38*cos(6.28318*(t + vec3(.0,.34,.64))); }
`;

/** Milky, colour-shifting opal with fire inside and a glowing rim. */
export function opal(accent, shift = 0) {
  // uScan: everything nearer the heel than this has already turned into something else.
  // uCharge: 0..1 runs a pulse of light from heel to fingertips.
  const live = { uScan: { value: -9 }, uCharge: { value: 0 } };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.24, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 0.75 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, live);
    s.uniforms.uTime = clock;
    s.uniforms.uShift = { value: shift };
    s.uniforms.uGlow = { value: new THREE.Color(accent) };
    s.vertexShader = `attribute float crease; varying float vCrease; varying vec3 vRest;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vCrease = crease;');
    s.fragmentShader = OPAL_HEAD + s.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        if (vRest.x < uScan) discard;
        vec3 oN = normalize(vNormal), oV = normalize(vViewPosition);
        float rim = 1. - clamp(abs(dot(oN, oV)), 0., 1.);
        vec3 q = vRest * 1.5 + vec3(uTime * .06, uTime * .04, uShift * 9.);
        float swirl = vnoise(q * 1.4), flow = vnoise(q + 1.7 * swirl);
        vec3 body = spectrum(flow * .85 + rim * .35 + oN.x * .16 + oN.y * .12 + uShift);
        body = mix(body, uGlow, .38);
        // Fire: small patches that light up at their own angle.
        float vein = vnoise(vRest * vec3(5., 8., 6.) + 3. * swirl);
        float fire = smoothstep(.56, .8, vein) * (.5 + .5 * cos((vein * 3. + oN.x + oN.y * .7 + uTime * .07) * 6.28));
        float shade = 1. - .62 * vCrease;
        diffuseColor.rgb = body * .62 * shade;`)
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        totalEmissiveRadiance += uGlow * pow(rim, 2.4) * .95 + body * body * .1 + spectrum(vein * 2.5 + uShift) * fire * .3;
        totalEmissiveRadiance *= shade;
        float pulse = vRest.x + vnoise(vRest * 6.) * .25 - (uCharge * 3.2 - .6);
        totalEmissiveRadiance += mix(uGlow, vec3(1.), .45) * exp(-pulse * pulse * 26.) * .8 * step(.001, uCharge) + SCAN_EDGE(uScan);`);
  };
  m.userData.live = live;
  m.customProgramCacheKey = () => 'opal';
  return m;
}

const texture = (canvas) => {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
};

/** What a winning hand turns into: real stone, real paper, polished steel. */
export function elements() {
  const scan = { value: 9 };
  const scanned = (m) => {
    m.onBeforeCompile = (s) => {
      s.uniforms.uScan = scan;
      s.vertexShader = `varying vec3 vRest;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
      s.fragmentShader = `${SCAN}varying vec3 vRest; uniform float uScan;\n${s.fragmentShader}`
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (vRest.x > uScan) discard;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += SCAN_EDGE(uScan);');
    };
    return m;
  };
  return {
    scan,
    rock: scanned(new THREE.MeshStandardMaterial({ map: texture(rock()), emissiveMap: texture(cracks()), emissive: '#ffb27a', emissiveIntensity: 1.5, roughness: 0.95, flatShading: true, envMapIntensity: 0.35 })),
    paper: scanned(new THREE.MeshStandardMaterial({ map: texture(paper(512, 512, 60, 30)), roughness: 0.9, flatShading: true, envMapIntensity: 0.6 })),
    scissors: scanned(new THREE.MeshStandardMaterial({ color: '#dfe8f2', metalness: 1, roughness: 0.13, envMapIntensity: 1.5 })),
  };
}

/** Round soft light, tinted per use. */
let halo;
export function glowSprite(color, size, opacity) {
  if (!halo) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [at, a] of [[0, 0.8], [0.2, 0.46], [0.45, 0.16], [0.72, 0.04], [1, 0]]) g.addColorStop(at, `rgba(255,255,255,${a})`);
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
    halo = new THREE.CanvasTexture(c);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  s.scale.setScalar(size);
  return s;
}
