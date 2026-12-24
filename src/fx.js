import { paper } from './textures.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.getElementById('fx');
const el = (cls, parent = root) => parent.appendChild(Object.assign(document.createElement('div'), { className: cls }));
const poly = (ps) => `polygon(${ps.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;

let run = 0;
/** Remove every effect at once, for example when the next round starts early. */
export function clearFx() {
  run++;
  root.replaceChildren();
  document.body.classList.remove('shaken', 'beaten');
}

function shakePage() {
  document.body.classList.remove('shaken');
  void document.body.offsetWidth;
  document.body.classList.add('shaken');
}

// ---------- Scissors: slice the page itself ----------

/** A still copy of everything on screen, clipped to one piece of it. */
function pageCopy(parent, shot) {
  // The clip goes on the inner box, so the outer one can glow along the cut.
  const edge = el('edge', parent);
  const piece = el('piece', edge);
  piece.inert = true;
  for (const node of document.querySelectorAll('body > canvas, body > .shade, body > .score, body > .tags, body > .dock, body > .shout')) {
    if (node.tagName === 'CANVAS') {
      const c = piece.appendChild(document.createElement('canvas'));
      c.width = shot.width;
      c.height = shot.height;
      c.getContext('2d').drawImage(shot, 0, 0);
      continue;
    }
    const copy = piece.appendChild(node.cloneNode(true));
    copy.removeAttribute('aria-live');
    for (const n of [copy, ...copy.querySelectorAll('[id]')]) n.removeAttribute('id');
  }
  return { edge, piece };
}

/** Split a convex polygon by the line through p with direction d. */
function split(points, p, d) {
  const side = ([x, y]) => (x - p[0]) * d[1] - (y - p[1]) * d[0];
  const out = [[], []];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length], sa = side(a), sb = side(b);
    out[sa >= 0 ? 0 : 1].push(a);
    if (sa * sb < 0) {
      const t = sa / (sa - sb), cut = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      out[0].push(cut);
      out[1].push(cut);
    }
  });
  return out.filter((x) => x.length > 2);
}

function blade(p, angle, len) {
  const b = el('blade');
  Object.assign(b.style, { left: `${p[0] - len / 2}px`, top: `${p[1]}px`, width: `${len}px`, rotate: `${angle}rad` });
  b.animate([{ transform: 'scaleX(0)', transformOrigin: '0 50%' }, { transform: 'scaleX(1)', transformOrigin: '0 50%', offset: 0.45 }, { transform: 'scale(1, 0)', transformOrigin: '100% 50%' }],
    { duration: 300, easing: 'ease-out', fill: 'both' });
}

/** Juice, as thrown up by a good slice. */
function splat(parent, color, n = 26) {
  const w = innerWidth, h = innerHeight, m = Math.min(w, h);
  for (let i = 0; i < n; i++) {
    const s = el('drop', parent), size = rnd(0.02, i < 5 ? 0.3 : 0.1) * m, a = rnd(0, 6.28), d = rnd(0, 0.6) * m;
    Object.assign(s.style, { width: `${size}px`, height: `${size * rnd(0.7, 1.1)}px`, left: `${w / 2 + Math.cos(a) * d * 1.3 - size / 2}px`, top: `${h / 2 + Math.sin(a) * d - size / 2}px`, background: `radial-gradient(circle at 35% 30%, #fff, ${color} 35%, color-mix(in srgb, ${color} 25%, #000))`, boxShadow: `0 0 ${size * 0.4}px ${color}` });
    s.animate([{ transform: 'scale(0)' }, { transform: 'scale(1.25)', offset: 0.5 }, { transform: 'scale(1)' }], { duration: rnd(180, 380), fill: 'both', easing: 'ease-out' });
  }
}

export async function cutPage(canvas, color, sfx) {
  if (calm) return;
  const at = run, w = innerWidth, h = innerHeight, len = Math.hypot(w, h) * 1.2;
  const shot = document.createElement('canvas');
  const k = Math.min(1, 1400 / Math.max(canvas.width, canvas.height));
  shot.width = canvas.width * k;
  shot.height = canvas.height * k;
  shot.getContext('2d').drawImage(canvas, 0, 0, shot.width, shot.height);

  // Three slashes, each through a point near the middle.
  const cuts = [-0.42, 0.5, -1.35].map((a) => ({ a, p: [w * rnd(0.44, 0.56), h * rnd(0.4, 0.52)] }));
  let shapes = [[[0, 0], [w, 0], [w, h], [0, h]]];
  for (const { a, p } of cuts) shapes = shapes.flatMap((s) => split(s, p, [Math.cos(a), Math.sin(a)]));

  const scene = el('cutscene');
  scene.style.background = 'transparent';
  scene.classList.add('whole');
  const pieces = shapes.map((s) => {
    const { edge: node, piece } = pageCopy(scene, shot);
    piece.style.clipPath = poly(s);
    const c = s.reduce(([x, y], q) => [x + q[0] / s.length, y + q[1] / s.length], [0, 0]);
    node.style.transformOrigin = `${c[0]}px ${c[1]}px`;
    return { node, dx: c[0] - w / 2, dy: c[1] - h / 2 };
  });
  for (const { a, p } of cuts) {
    sfx.slash();
    blade(p, a, len);
    await wait(130);
    if (at !== run) return;
  }
  // A held breath, then it all comes apart.
  await wait(170);
  if (at !== run) return;
  scene.style.background = '';
  scene.classList.remove('whole');
  const juice = el('juice', scene);
  scene.prepend(juice);
  splat(juice, color);
  sfx.splat();
  const u = Math.max(w, h);
  for (const { node, dx, dy } of pieces) {
    const l = Math.hypot(dx, dy) || 1, ox = (dx / l) * u * 0.13, oy = (dy / l) * u * 0.1, spin = rnd(12, 38) * Math.sign(dx || 1);
    node.animate([
      { transform: 'none', easing: 'cubic-bezier(.1,.8,.3,1)' },
      { transform: `translate(${ox}px, ${oy - u * 0.03}px) rotate(${spin * 0.25}deg)`, offset: 0.42, easing: 'cubic-bezier(.6,0,.9,.5)' },
      { transform: `translate(${ox * 3}px, ${oy + h * 1.5}px) rotate(${spin * 2}deg)` },
    ], { duration: 1150, fill: 'both' });
  }
  await wait(980);
  if (at !== run) return;
  scene.animate([{ clipPath: 'circle(100% at 50% 45%)' }, { clipPath: 'circle(0% at 50% 45%)' }], { duration: 340, easing: 'ease-in', fill: 'both' });
  setTimeout(() => scene.remove(), 360);
}

// ---------- Paper: a sheet swallows the page, then gets crumpled up ----------

let sheetArt;
/** `covered` runs while nothing behind the sheet can be seen. */
export async function wrapPage(fromRight, sfx, covered) {
  if (calm) return covered();
  const at = run, w = innerWidth, h = innerHeight, m = Math.min(w, h);
  sheetArt ??= paper(1200, 900).toDataURL('image/jpeg', 0.85);
  const holder = el('sheet-wrap'), sheet = el('sheet', holder);
  sheet.style.backgroundImage = `url(${sheetArt})`;
  const s = fromRight ? 1 : -1;
  sfx.whoosh();
  holder.animate([
    { transform: `translateX(${s * 115}%) rotate(${s * 14}deg) skewY(${s * 9}deg)` },
    { transform: `translateX(${s * -2}%) rotate(${s * -1.5}deg)`, offset: 0.8 },
    { transform: 'none' },
  ], { duration: 480, easing: 'cubic-bezier(.3,.1,.2,1)', fill: 'both' });
  await wait(500);
  if (at !== run) return;
  covered();
  await wait(160);
  if (at !== run) return;
  sfx.crumple();
  // Same number of corners all the way, so the outline can shrink smoothly from page to ball.
  const n = 28, bw = w * 1.1, bh = h * 1.1;
  const outline = (f) => poly(Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a);
    const edge = Math.min(bw / 2 / Math.abs(c || 1e-6), bh / 2 / Math.abs(q || 1e-6));
    const r = edge + (m * 0.17 - edge) * f;
    const j = f ? rnd(1 - 0.22 * f, 1.06) : 1;
    return [bw / 2 + c * r * j, bh / 2 + q * r * j];
  }));
  sheet.animate([0, 0.3, 0.55, 0.8, 1].map((f, i) => ({ clipPath: outline(f), transform: `rotate(${[0, -7, 11, -16, 22][i] * s}deg) scale(${[1, 1, 1, 1, 0.95][i]})`, backgroundSize: `${[100, 88, 70, 52, 40][i]}%` })),
    { duration: 620, easing: 'ease-in-out', fill: 'both' });
  await wait(700);
  if (at !== run) return;
  holder.animate([
    { transform: 'none' },
    { transform: `translate(${s * 7}vw, -20vh) rotate(${s * 50}deg) scale(1.15)`, offset: 0.35, easing: 'ease-in' },
    { transform: `translate(${s * 75}vw, 85vh) rotate(${s * 420}deg) scale(.7)` },
  ], { duration: 620, fill: 'both', easing: 'ease-out' });
  setTimeout(() => holder.remove(), 640);
}

// ---------- Stone: crack the screen ----------

export function crackPage(x, y) {
  if (calm) return;
  const w = innerWidth, h = innerHeight, reach = Math.hypot(w, h) * 0.75;
  const rays = Array.from({ length: 13 }, (_, i) => {
    const a0 = (i / 13) * Math.PI * 2 + rnd(-0.18, 0.18), pts = [[x, y]];
    for (let j = 1; j <= 7; j++) {
      const r = reach * (j / 7) ** 1.5, a = a0 + rnd(-0.1, 0.1);
      pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    }
    return pts;
  });
  const line = (ps) => `M${ps.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}`;
  let web = '';
  for (const k of [2, 3, 4]) rays.forEach((ray, i) => { if (Math.random() < 0.75) web += line([ray[k], rays[(i + 1) % rays.length][k]]); });
  const box = el('cracks');
  box.innerHTML = `<svg width="${w}" height="${h}"><g><path class="dark" pathLength="1" d="${rays.map(line).join('')}"/><path class="light" pathLength="1" d="${rays.map(line).join('')}"/><path class="thin" d="${web}"/></g></svg>`;
  el('flash');
  shakePage();
  box.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 1900, fill: 'both' });
  setTimeout(() => box.remove(), 1950);
}

// ---------- Afterwards ----------

export function celebrate(amount = 90) {
  if (calm) return;
  const colors = ['#b18cff', '#8dfcc8', '#fff3b8', '#ff8fd6', '#6fe6ff', '#ffffff'];
  const w = innerWidth, h = innerHeight;
  for (let i = 0; i < amount; i++) {
    const c = el('confetti'), left = i % 2, x = left ? -10 : w + 10, dir = left ? 1 : -1;
    Object.assign(c.style, { left: `${x}px`, top: `${h * 0.75}px`, background: colors[i % colors.length], width: `${rnd(5, 11)}px`, height: `${rnd(5, 16)}px` });
    const dx = dir * rnd(0.05, 0.75) * w, up = rnd(0.35, 0.85) * h, t = rnd(-900, 900);
    c.animate([
      { transform: 'none', easing: 'cubic-bezier(.1,.7,.4,1)' },
      { transform: `translate(${dx * 0.8}px, ${-up}px) rotate(${t}deg) rotateX(${t}deg)`, offset: 0.35, easing: 'cubic-bezier(.5,0,.8,.6)' },
      { transform: `translate(${dx}px, ${h * 0.4}px) rotate(${t * 2}deg) rotateX(${t * 3}deg)` },
    ], { duration: rnd(1500, 2600), delay: rnd(0, 160), fill: 'both' }).onfinish = () => c.remove();
  }
}

/** Drain the colour out of the loser's screen. */
export function mourn() { document.body.classList.add('beaten'); }
