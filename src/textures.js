// Everything here is drawn at runtime, so there are no image files to download.
const make = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
};
const rnd = (a, b) => a + Math.random() * (b - a);

/** Irregular triangles in slightly different shades: reads as creases or as chipped stone. */
function facets(x, w, h, step, shade) {
  const cols = Math.ceil(w / step) + 1, rows = Math.ceil(h / step) + 1;
  const pt = Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: cols + 1 }, (_, c) =>
    [c * step + rnd(-0.38, 0.38) * step, r * step + rnd(-0.38, 0.38) * step]));
  const tri = (...ps) => {
    x.beginPath();
    ps.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
    x.closePath();
    x.fillStyle = x.strokeStyle = shade();
    x.fill();
    x.stroke();
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = pt[r][c], b = pt[r][c + 1], d = pt[r + 1][c], e = pt[r + 1][c + 1];
    if (Math.random() < 0.5) { tri(a, b, d); tri(b, e, d); } else { tri(a, b, e); tri(a, e, d); }
  }
}

export function paper(w, h, step = 70, line = 34) {
  return make(w, h, (x) => {
    x.fillStyle = '#fdf8ea';
    x.fillRect(0, 0, w, h);
    x.lineWidth = 2;
    x.strokeStyle = '#8fb8dc';
    for (let y = line; y < h; y += line) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); }
    x.strokeStyle = '#e5705f';
    x.beginPath(); x.moveTo(line * 2, 0); x.lineTo(line * 2, h); x.stroke();
    x.lineWidth = 1;
    facets(x, w, h, step, () => (Math.random() < 0.6 ? `rgba(70,55,35,${rnd(0, 0.17)})` : `rgba(255,255,255,${rnd(0, 0.5)})`));
  });
}

export function rock(size = 512) {
  return make(size, size, (x) => {
    facets(x, size, size, 44, () => { const v = rnd(88, 150) | 0; return `rgb(${v},${v},${v + 4})`; });
    for (let i = 0; i < 2600; i++) {
      x.fillStyle = Math.random() < 0.5 ? 'rgba(30,25,20,.28)' : 'rgba(255,255,255,.22)';
      x.fillRect(rnd(0, size), rnd(0, size), rnd(1, 4), rnd(1, 4));
    }
  });
}

/** Glowing veins on black, laid over the stone. */
export function cracks(size = 512) {
  return make(size, size, (x) => {
    x.fillStyle = '#000';
    x.fillRect(0, 0, size, size);
    for (let i = 0; i < 15; i++) {
      let px = rnd(0, size), py = rnd(0, size), a = rnd(0, 6.28);
      const path = new Path2D();
      path.moveTo(px, py);
      for (let j = 0; j < 9; j++) { a += rnd(-0.9, 0.9); px += Math.cos(a) * 26; py += Math.sin(a) * 26; path.lineTo(px, py); }
      x.strokeStyle = 'rgba(255,255,255,.16)';
      x.lineWidth = 11;
      x.stroke(path);
      x.strokeStyle = '#fff';
      x.lineWidth = rnd(1.5, 3.5);
      x.stroke(path);
    }
  });
}
