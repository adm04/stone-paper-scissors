// The loading picture: a swarm of glowing dots that keeps regrouping into stone, paper and scissors
// inside a dotted ring that fills up. When loading is done the swarm bursts out past you.
// Runs in a worker where possible, so it stays smooth while the 3D scene is being built.
const TAU = Math.PI * 2, clamp = (x) => Math.min(Math.max(x, 0), 1), smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const COLORS = ['#8dfcc8', '#7fd4ff', '#8f9bff', '#c79bff', '#ff9bdc', '#ffd3a6'];
const HOLD = 0.98; // seconds per shape

/** Fingers as thick strokes: [width, x0, y0, x1, y1, ...] on a 100 x 100 sheet. */
const HANDS = {
  rock: [[46, 42, 66, 60, 66], [15, 30, 36, 30, 54], [15, 45, 32, 45, 54], [15, 60, 33, 60, 54], [14, 74, 38, 74, 55], [15, 26, 66, 52, 62]],
  paper: [[36, 44, 72, 58, 72], [12, 36, 56, 28, 22], [12.5, 47, 53, 45, 12], [12, 58, 53, 62, 15], [11, 68, 58, 78, 28], [13, 32, 74, 10, 54]],
  scissors: [[36, 44, 74, 58, 74], [13, 40, 56, 27, 14], [13, 52, 54, 63, 12], [14, 62, 56, 62, 66], [13, 74, 60, 74, 70], [14, 32, 72, 56, 68]],
};
function trace(strokes, n, sheet) {
  const g = sheet.getContext('2d', { willReadFrequently: true });
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, 200, 200);
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.lineCap = g.lineJoin = 'round';
  for (const [w, ...p] of strokes) for (const [op, extra] of [['destination-out', 5], ['source-over', 0]]) { // a gap around each finger
    g.globalCompositeOperation = op;
    g.lineWidth = w + extra;
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.stroke();
  }
  const d = g.getImageData(0, 0, 200, 200).data, inside = [];
  for (let i = 0; i < 40000; i++) if (d[i * 4 + 3] > 128) inside.push(i);
  return Array.from({ length: n }, (_, i) => { const at = inside[Math.floor(((i + Math.random()) / n) * inside.length)]; return [((at % 200) + Math.random()) / 100 - 1, (Math.floor(at / 200) + Math.random()) / 100 - 1]; });
}

/** @param tell called with 'burst' as the swarm breaks up and 'end' once it has gone */
export function createLoaderArt(canvas, { w, h, k }, makeSheet, tell) {
  const g = canvas.getContext('2d'), sheet = makeSheet(200, 200), N = Math.min(w, h) < 500 ? 620 : 900;
  const shapes = Object.values(HANDS).map((s) => trace(s, N, sheet));
  const glow = COLORS.map((c) => {
    const s = makeSheet(32, 32), x = s.getContext('2d'), l = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    l.addColorStop(0, '#fff'); l.addColorStop(0.2, '#fff'); l.addColorStop(0.36, c); l.addColorStop(0.6, `${c}40`); l.addColorStop(1, `${c}00`);
    x.fillStyle = l;
    x.fillRect(0, 0, 32, 32);
    return s;
  });
  const dots = Array.from({ length: N }, () => ({ lag: Math.random() * 0.28, spin: (Math.random() - 0.5) * 2, size: 0.6 + Math.random() ** 3 * 1.3, a: Math.random() * TAU, v: 0.5 + Math.random() * 1.5 }));
  let began = 0, shown = 0, goal = 0.06, last = 0, done = false, left = 0;
  const resize = (o) => { ({ w, h, k } = o); canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); };
  resize({ w, h, k });
  return {
    resize,
    progress(x) { goal = Math.max(goal, x); },
    finish() { done = true; goal = 1; },
    frame(now) {
      now /= 1000;
      began ||= now;
      const t = now - began, dt = Math.min(now - (last || now), 0.05);
      last = now;
      // Never quite stops, even if a step takes long.
      goal = Math.max(goal, Math.min(goal + dt * 0.02, 0.93));
      shown += (goal - shown) * (1 - Math.exp(-dt * (done ? 9 : 3)));
      if (done && !left && shown > 0.985 && t > HOLD * 1.7) { left = now; tell('burst'); }
      const out = left ? now - left : 0, S = Math.min(w * 0.3, h * 0.2, 170), cx = w / 2, cy = h * 0.47;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, w, h);
      if (out > 0.95) { tell('end'); return false; }
      const gather = smooth(out / 0.22), blast = Math.max(out - 0.2, 0), gone = 1 - smooth((out - 0.3) / 0.6);
      g.globalCompositeOperation = 'lighter';
      // The ring: three rows of dots, lit as far as loading has got, with a bright head.
      const R = S * 1.62 * (1 - gather * 0.12) * (1 + blast * blast * 9 + blast * 2.2), rows = 3, per = 60, come = smooth(t / 0.6);
      for (let r = 0; r < rows; r++) for (let i = 0; i < per; i++) {
        const turn = (i + (r % 2) * 0.5) / per, lit = clamp((shown - turn) * per * 0.5), head = Math.exp(-(((turn - shown) * 26) ** 2)) * (left ? 0 : 1);
        const a = (turn - 0.25) * TAU + Math.sin(t * 0.6) * 0.04 * (r - 1), wave = Math.sin(turn * TAU * 5 - t * 3 + r) * 0.012;
        const q = R * (1 + (r - 1) * 0.085 + wave) * (0.8 + 0.2 * come), s = (0.9 + lit * 1.4 + head * 3.4) * (S / 100) * 2.5;
        g.globalAlpha = come * gone * (0.13 + 0.62 * lit + 0.5 * head);
        g.drawImage(glow[Math.floor(turn * COLORS.length + t * 0.35) % COLORS.length], cx + Math.cos(a) * q - s, cy + Math.sin(a) * q - s, s * 2, s * 2);
      }
      const beat = t / HOLD, n = Math.floor(beat), f = beat - n, A = shapes[(n + 2) % 3], B = shapes[n % 3];
      const pump = 1 + 0.06 * Math.exp(-((f - 0.46) ** 2) * 160) * (left ? 0 : 1), sway = Math.sin(t * 1.6) * 0.05;
      dots.forEach((d, i) => {
        const m = smooth((f - d.lag) / 0.36), mid = Math.sin(m * Math.PI), first = n === 0 ? 1 - m : 0;
        let x = A[i][0] + (B[i][0] - A[i][0]) * m, y = A[i][1] + (B[i][1] - A[i][1]) * m;
        if (first) { x = B[i][0] + Math.cos(d.a) * 2.2 * first * d.v; y = B[i][1] + Math.sin(d.a) * 2.2 * first * d.v; } // they fly in from outside
        const turn = d.spin * mid * 1.1 + sway, c = Math.cos(turn), s = Math.sin(turn), swell = (1 + mid * 0.28 * d.spin) * pump * (1 - gather * 0.72);
        let px = (x * c - y * s) * swell + Math.sin(t * 2 + d.a) * 0.008, py = (x * s + y * c) * swell + Math.cos(t * 1.7 + d.a) * 0.008, size = d.size;
        if (blast) { const far = 1 + (blast * d.v * 5.5) ** 1.7; px = px * far + Math.cos(d.a) * blast * d.v * 4; py = py * far + Math.sin(d.a) * blast * d.v * 4; size *= 1 + blast * 5 * d.v; }
        const hue = (((Math.atan2(y, x) / TAU + 0.5 + y * 0.25 + t * 0.12) % 1) + 1) % 1;
        const r = size * (S / 100) * 2.35;
        g.globalAlpha = (1 - 0.35 * mid) * gone * smooth((t - d.lag) / 0.35) * 0.85;
        g.drawImage(glow[Math.floor(hue * COLORS.length) % COLORS.length], cx + px * S * 1.08 - r, cy + py * S * 1.08 - r, r * 2, r * 2);
      });
      if (out) { // a flash where they part
        const q = S * (0.6 + blast * 9), l = g.createRadialGradient(cx, cy, 0, cx, cy, q);
        l.addColorStop(0, `rgba(230,240,255,${0.55 * gather * gone})`); l.addColorStop(0.4, `rgba(140,160,255,${0.18 * gather * gone})`); l.addColorStop(1, 'rgba(120,140,255,0)');
        g.globalAlpha = 1;
        g.fillStyle = l;
        g.fillRect(0, 0, w, h);
      }
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      return true;
    },
  };
}
