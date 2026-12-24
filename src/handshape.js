import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from 'three';

// A soft cartoon hand described as a distance field, turned into a mesh when the page loads.
// It points along +X with the thumb towards +Y and the palm facing -Z, and ends in a round heel: no arm.

const RAD = Math.PI / 180;
const X = (deg) => new Vector3(Math.cos(deg * RAD), Math.sin(deg * RAD), 0);

/** Digits as modelled: narrower than the gap between knuckles, plump at the tip and fanned out, so neighbours never fuse. Thumb first. */
export const DIGITS = [
  { base: new Vector3(0.24, 0.32, -0.08), dir: new Vector3(0.5, 0.86, -0.08).normalize(), len: [0.36, 0.3, 0.2], r: [0.185, 0.165] },
  { base: new Vector3(0.82, 0.4, 0), dir: X(19), len: [0.46, 0.28, 0.21], r: [0.126, 0.158] },
  { base: new Vector3(0.88, 0.135, 0.02), dir: X(6), len: [0.5, 0.31, 0.22], r: [0.13, 0.163] },
  { base: new Vector3(0.86, -0.135, 0.01), dir: X(-7), len: [0.47, 0.29, 0.21], r: [0.127, 0.158] },
  { base: new Vector3(0.78, -0.395, -0.01), dir: X(-21), len: [0.38, 0.24, 0.18], r: [0.116, 0.143] },
];

const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
function palm(x, y, z) {
  // A pillow: flat-ish, very round at the corners and narrower at the heel.
  const wide = 0.84 + 0.2 * Math.min(Math.max(x, 0), 1);
  const qx = Math.abs(x - 0.49) - 0.13, qy = Math.abs(y + 0.01) / wide - 0.13;
  const pad = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), z * 1.32) - 0.36 - 0.05 * Math.max(1 - (x - 0.49) ** 2 * 6 - y * y * 6, 0) ** 2;
  const mound = Math.hypot(x - 0.33, y - 0.2, z + 0.12) - 0.25, heel = Math.hypot(x - 0.34, y + 0.2, z + 0.1) - 0.22;
  return smin(smin(pad, mound, 0.18), heel, 0.18);
}
function digit(d, x, y, z) {
  const px = x - d.base.x, py = y - d.base.y, pz = z - d.base.z;
  const total = d.len[0] + d.len[1] + d.len[2];
  const s = Math.min(Math.max(px * d.dir.x + py * d.dir.y + pz * d.dir.z, 0), total);
  return Math.hypot(px - d.dir.x * s, py - d.dir.y * s, pz - d.dir.z * s) - (d.r[0] + (d.r[1] - d.r[0]) * (s / total));
}
function field(x, y, z) {
  const p = palm(x, y, z);
  let f = Infinity;
  DIGITS.forEach((d, i) => { f = smin(f, smin(digit(d, x, y, z), p, i ? 0.07 : 0.2), 0.012); });
  return f;
}
function gradient(x, y, z, e = 0.004) {
  const g = new Vector3(
    field(x + e, y, z) - field(x - e, y, z),
    field(x, y + e, z) - field(x, y - e, z),
    field(x, y, z + e) - field(x, y, z - e));
  return g.normalize();
}

/** Bone 0 is the palm; digit d, joint j is bone 1 + d * 3 + j. Each vertex follows the palm and one digit. */
function weights(x, y, z, n) {
  let best = 0, near = Infinity;
  DIGITS.forEach((d, i) => { const v = digit(d, x, y, z); if (v < near) { near = v; best = i; } });
  const d = DIGITS[best];
  const s = (x - d.base.x) * d.dir.x + (y - d.base.y) * d.dir.y + (z - d.base.z) * d.dir.z;
  const step = (a, b, v) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
  const own = 1 - step(0.02, 0.13, near); // how much this point belongs to the digit at all
  const j1 = step(best ? -0.02 : -0.16, best ? 0.2 : 0.22, s) * own;
  const j2 = step(d.len[0] - 0.11, d.len[0] + 0.11, s), j3 = step(d.len[0] + d.len[1] - 0.09, d.len[0] + d.len[1] + 0.09, s);
  const b = 1 + best * 3;
  // How squarely this point faces the finger next door: shaded, it keeps the fingers apart when they curl.
  const side = n.y * d.dir.x - n.x * d.dir.y, faces = best ? (side > 0 ? best > 1 : best < 4) : true;
  const crease = faces ? step(0.5, 0.98, Math.abs(side)) * own * step(-0.05, 0.12, s) : 0;
  return { crease, index: [0, b, b + 1, b + 2], weight: [1 - j1, j1 * (1 - j2), j1 * j2 * (1 - j3), j1 * j2 * j3] };
}

/**
 * Surface nets over the distance field. Bigger cells give a chunkier hand;
 * `rough(position, normal)` returns how far to push each vertex along its normal.
 */
export function buildHand(cell, rough) {
  const min = [-0.2, -0.85, -0.5], size = [2.45, 2.2, 0.95];
  const n = size.map((v) => Math.ceil(v / cell) + 1);
  const at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const f = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) f[at(i, j, k)] = field(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);

  const id = new Int32Array(f.length).fill(-1);
  const position = [], normal = [], uv = [], skinIndex = [], skinWeight = [], crease = [], index = [];
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, c >> 2]);
  const edges = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit]);

  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const v = corners.map(([a, b, c]) => f[at(i + a, j + b, k + c)]);
    let hits = 0, x = 0, y = 0, z = 0;
    for (const [a, b] of edges) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]), p = corners[a], q = corners[b];
      x += p[0] + (q[0] - p[0]) * t; y += p[1] + (q[1] - p[1]) * t; z += p[2] + (q[2] - p[2]) * t;
      hits++;
    }
    if (!hits) continue;
    x = min[0] + (i + x / hits) * cell; y = min[1] + (j + y / hits) * cell; z = min[2] + (k + z / hits) * cell;
    let g = gradient(x, y, z);
    const off = field(x, y, z);
    x -= g.x * off; y -= g.y * off; z -= g.z * off;
    g = gradient(x, y, z);
    const w = weights(x, y, z, g);
    const push = rough ? rough(x, y, z) : 0;
    id[at(i, j, k)] = position.length / 3;
    position.push(x + g.x * push, y + g.y * push, z + g.z * push);
    normal.push(g.x, g.y, g.z);
    uv.push(x * 0.5, y * 0.5 + z * 0.35);
    skinIndex.push(...w.index);
    skinWeight.push(...w.weight);
    crease.push(w.crease);
  }
  // One quad per grid edge that crosses the surface.
  const quad = (a, b, c, d, flip) => (flip ? index.push(a, c, b, a, d, c) : index.push(a, b, c, a, c, d));
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const here = f[at(i, j, k)] < 0;
    if (here !== f[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !here);
    if (here !== f[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !here);
    if (here !== f[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !here);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new Float32BufferAttribute(skinWeight, 4));
  geo.setAttribute('crease', new Float32BufferAttribute(crease, 1));
  geo.setIndex(index);
  return geo;
}
