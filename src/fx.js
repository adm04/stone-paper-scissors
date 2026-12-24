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
  document.querySelectorAll('.glass').forEach((n) => n.remove());
  document.body.classList.remove('shaken', 'beaten', 'covered');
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
  const k = Math.min(1, 1100 / Math.max(canvas.width, canvas.height));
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

// ---------- Stone: the screen is glass, and it breaks ----------

/** Cut the page into panes around the point of impact: small and sharp near it, long further out. */
function panes(x, y, w, h) {
  const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) * 1.08;
  const n = 15, rings = [0, 0.035, 0.085, 0.17, 0.3, 0.5, 0.75, 1];
  const turn = Array.from({ length: n }, (_, i) => ((i + rnd(-0.32, 0.32)) / n) * Math.PI * 2);
  const grid = rings.map((r, j) => turn.map((a) => {
    const d = r * reach * (j && j < 7 ? rnd(0.8, 1.2) : 1), b = a + (j ? rnd(-0.07, 0.07) : 0);
    return [x + Math.cos(b) * d, y + Math.sin(b) * d];
  }));
  const out = [];
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) {
    const k = (i + 1) % n, a = grid[j][i], b = grid[j][k], c = grid[j + 1][k], d = grid[j + 1][i];
    if (!j) out.push([a, c, d]);
    else if (Math.random() < 0.55) out.push(...(Math.random() < 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]));
    else out.push([a, b, c, d]);
  }
  return out.map((points) => {
    const c = points.reduce((s, p) => [s[0] + p[0] / points.length, s[1] + p[1] / points.length], [0, 0]);
    const far = Math.hypot(c[0] - x, c[1] - y), tilt = rnd(0, 6.28);
    return {
      points, c, far, tilt,
      edges: points.map(() => ({ light: Math.random() < 0.3 ? rnd(0.75, 1) : rnd(0.08, 0.5), size: rnd(0.4, 1.5), bow: rnd(-0.03, 0.03) * Math.min(far, 200) })),
      // Each pane has settled at its own angle, so it bends the picture and catches the light its own way.
      dx: Math.cos(tilt) * rnd(5, 24), dy: Math.sin(tilt) * rnd(5, 24), shine: Math.random() ** 2 * 0.5,
      hue: Math.random() < 0.3 ? (Math.random() < 0.5 ? '150,235,255' : '255,190,240') : '255,255,255',
      vx: ((c[0] - x) / (far + 60)) * rnd(60, 330), vy: ((c[1] - y) / (far + 60)) * rnd(60, 260) - rnd(0, 160),
      spin: rnd(-3.4, 3.4), flip: rnd(2, 7), wait: rnd(0, 0.2) + (far / reach) * 0.28,
    };
  });
}

/** `canvas` is the 3D picture behind the glass; `sfx` supplies crack(), tick() and shatter(). */
export function breakGlass(canvas, x, y, sfx) {
  if (calm) return;
  const at = run, w = innerWidth, h = innerHeight, k = Math.min(devicePixelRatio || 1, 1.5);
  const glass = panes(x, y, w, h);
  // The bent picture sits under the buttons and scores; the cracks run over everything.
  const layer = (parent, before) => {
    const c = document.createElement('canvas');
    c.className = 'glass';
    c.width = w * k;
    c.height = h * k;
    parent.insertBefore(c, before);
    const g = c.getContext('2d');
    g.scale(k, k);
    return [c, g];
  };
  const [lens, under] = layer(document.body, canvas.nextSibling), [front, over] = layer(root, null);
  const shot = document.createElement('canvas'), q = Math.min(1, 1100 / Math.max(canvas.width, canvas.height));
  shot.width = canvas.width * q;
  shot.height = canvas.height * q;
  const copy = shot.getContext('2d'), sx = w / shot.width, sy = h / shot.height;
  const trace = (g, ps) => { g.beginPath(); ps.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); };
  const picture = (g, s, zoom) => {
    const fill = g.createPattern(shot, 'repeat');
    fill.setTransform(new DOMMatrix([sx * zoom, 0, 0, sy * zoom, s.c[0] * (1 - zoom) + s.dx, s.c[1] * (1 - zoom) + s.dy]));
    g.fillStyle = fill;
    g.fill();
  };
  const sheen = (g, s, power) => {
    const r = 30 + s.far * 0.25, a = Math.cos(s.tilt) * r, b = Math.sin(s.tilt) * r;
    const l = g.createLinearGradient(s.c[0] - a, s.c[1] - b, s.c[0] + a, s.c[1] + b);
    l.addColorStop(0, `rgba(${s.hue},${s.shine * power})`);
    l.addColorStop(0.55, `rgba(${s.hue},${s.shine * power * 0.25})`);
    l.addColorStop(0.56, `rgba(${s.hue},0)`);
    g.fillStyle = l;
    g.fill();
  };
  /** The broken edges: dark on one side for depth, bright on the other. No two are equally clear. */
  const rim = (g, s, width) => {
    g.lineCap = 'round';
    s.points.forEach((p, i) => {
      const n = s.points[(i + 1) % s.points.length], e = s.edges[i];
      const line = (o, style, size) => {
        g.beginPath();
        g.moveTo(p[0] + o, p[1] + o);
        g.quadraticCurveTo((p[0] + n[0]) / 2 + e.bow + o, (p[1] + n[1]) / 2 - e.bow + o, n[0] + o, n[1] + o);
        g.strokeStyle = style;
        g.lineWidth = size * width;
        g.stroke();
      };
      line(1.3, `rgba(0,10,18,${0.6 * e.light})`, e.size * 2.2);
      line(0, `rgba(${s.hue},${0.22 * e.light})`, e.size * 4.5);
      line(-0.4, `rgba(255,255,255,${e.light})`, e.size);
    });
  };
  const crumbs = Array.from({ length: 70 }, () => {
    const a = rnd(0, 6.28), v = rnd(80, 620);
    return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 180, r: rnd(1.2, 5), a, s: rnd(-12, 12) };
  });

  el('flash');
  shakePage();
  sfx.crack();
  const HOLD = 0.92, FALL = 1.35, full = Math.hypot(w, h) * 1.1;
  const begun = performance.now();
  let broken = false, ticks = 0, last = 0;
  const end = () => { lens.remove(); front.remove(); };
  const frame = (now) => {
    if (at !== run) return end();
    const t = Math.max((now - begun) / 1000, 0), dt = Math.min(t - last, 0.05);
    last = t;
    over.clearRect(0, 0, w, h);
    if (t < HOLD) {
      // The cracks race outwards in three jumps, creaking in between.
      const jump = [[0, 0.24], [0.26, 0.55], [0.6, 1.02]].filter(([from]) => t >= from);
      const [from, to] = jump.at(-1), before = jump.length > 1 ? jump.at(-2)[1] : 0;
      if (jump.length > ticks) { ticks = jump.length; if (ticks > 1) sfx.tick(); }
      const grown = full * (before + (to - before) * (1 - (1 - Math.min((t - from) / 0.13, 1)) ** 3));
      copy.drawImage(canvas, 0, 0, shot.width, shot.height);
      under.clearRect(0, 0, w, h);
      for (const s of glass) {
        if (s.far > grown) continue;
        trace(under, s.points);
        picture(under, s, 1.05);
        trace(over, s.points);
        sheen(over, s, 1);
        rim(over, s, s.far < 60 ? 0.8 : 1.15);
      }
      // Crushed white where it was hit.
      const hit = over.createRadialGradient(x, y, 0, x, y, 74);
      hit.addColorStop(0, 'rgba(255,255,255,.75)');
      hit.addColorStop(0.25, 'rgba(225,245,255,.32)');
      hit.addColorStop(1, 'rgba(225,245,255,0)');
      over.fillStyle = hit;
      over.fillRect(x - 74, y - 74, 148, 148);
    } else {
      if (!broken) { broken = true; lens.remove(); sfx.shatter(); }
      const f = t - HOLD;
      for (const s of glass) {
        const a = Math.max(f - s.wait, 0), fall = a * a * 1500;
        const px = s.vx * a, py = s.vy * a + fall;
        if (s.c[1] + py > h + 260) continue;
        const turn = s.spin * a, flat = Math.cos(s.flip * a * 0.8);
        over.save();
        over.translate(s.c[0] + px, s.c[1] + py);
        over.rotate(turn);
        over.scale(Math.sign(flat || 1) * Math.max(Math.abs(flat), 0.06), 1);
        over.translate(-s.c[0], -s.c[1]);
        trace(over, s.points);
        over.globalAlpha = Math.min(1, Math.max(0, 1.25 - a * 0.7)) * (a ? 0.8 : 1);
        picture(over, s, 1.05);
        // It flashes as it turns through the light.
        sheen(over, { ...s, shine: Math.min(s.shine + Math.max(1 - Math.abs(flat - 0.55) * 3.5, 0) * 0.7, 0.9) }, 1);
        rim(over, s, 1.1);
        over.restore();
      }
    }
    over.fillStyle = '#eafaff';
    for (const c of crumbs) {
      c.vy += 1300 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.a += c.s * dt;
      over.globalAlpha = 0.9;
      over.beginPath();
      for (let i = 0; i < 3; i++) over.lineTo(c.x + Math.cos(c.a + i * 2.3) * c.r, c.y + Math.sin(c.a + i * 2.3) * c.r);
      over.fill();
    }
    over.globalAlpha = 1;
    if (t < HOLD + FALL) requestAnimationFrame(frame);
    else end();
  };
  requestAnimationFrame(frame);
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
