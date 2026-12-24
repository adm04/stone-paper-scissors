// The home screen: a ring of dots around the 3D hand, a looping carousel of glowing cards, and
// the list that belongs to the card in front. Tapping that card opens it: the ring lifts away,
// the card widens and its list becomes the whole page.
//
// `at` is the position in the carousel, `open` goes 0..1 as a card opens and `born` is the time
// since the screen appeared. Everything on screen is computed from those three.

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $$ = (sel) => [...document.querySelectorAll(sel)];
const clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b);
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const out = (x) => 1 - (1 - clamp(x)) ** 3;
const mix = (a, b, t) => a + (b - a) * t;

// Each card owns an arc of the ring: its share of the circle and its colour.
const ARCS = [
  { share: 0.3, color: '#5b6bff' },
  { share: 0.2, color: '#ff4fd8' },
  { share: 0.17, color: '#ff7a3c' },
  { share: 0.15, color: '#4fe0e6' },
  { share: 0.18, color: '#ffc93c' },
];
const N = ARCS.length, ROWS = 5, PER_ROW = 34, START = -0.03; // turns; 0 is twelve o'clock
const wrap = (d) => ((((d + N / 2) % N) + N) % N) - N / 2; // shortest way round the loop

const dots = [];
for (let r = 0; r < ROWS; r++) {
  for (let i = 0; i < PER_ROW; i++) {
    const turn = (i + (r % 2) * 0.5 + r * 0.09) / PER_ROW;
    let along = (((turn - START) % 1) + 1) % 1, arc = 0;
    while (arc < N - 1 && along > ARCS[arc].share) along -= ARCS[arc++].share;
    dots.push({
      row: r, a: (turn - 0.25) * Math.PI * 2, arc, along: along / ARCS[arc].share,
      // A slight weave, so the rows read as a pattern rather than as circles.
      off: Math.sin(turn * Math.PI * 2 * 11 + r * 1.9) * 0.18, lit: 0,
    });
  }
}

/** A soft dot with a white heart, drawn once per colour. */
function sprite(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.17, '#fff');
  g.addColorStop(0.27, color);
  g.addColorStop(0.5, `${color}55`);
  g.addColorStop(1, `${color}00`);
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return c;
}

/**
 * @param aim called with where the 3D hand belongs whenever it moves
 * @param hand plays with it: look, hold, spin and poke, as in stage.js
 */
export function createHome({ aim, hand }) {
  const home = document.querySelector('#home');
  const canvas = home.querySelector('.ring'), ctx = canvas.getContext('2d');
  const deck = home.querySelector('.deck'), panel = home.querySelector('.panel'), head = home.querySelector('.head');
  const cards = $$('#home .mode'), marks = $$('#home .marks i'), back = home.querySelector('.back');
  const glows = ARCS.map((a) => sprite(a.color));

  let at = 0, speed = 0, goal = 0; // the carousel, on a spring
  let open = 0, openSpeed = 0, openGoal = 0;
  let born = calm ? 9 : 0, active = 0, came = 1, since = 9, shown = -1;
  let box = {}, spot = { x: 0, y: 0, size: 100 }, drag = null, grab = null, dragged = false, frame = 0, last = 0;

  const index = () => ((Math.round(goal) % N) + N) % N;

  function measure() {
    const w = innerWidth, h = innerHeight - (innerHeight >= 600 ? 24 : 0); // room for the credit line; short screens have a free spot for it
    const top = h < 480 ? 50 : 60, gap = clamp(h * 0.028, 8, 30), wide = Math.min(w - 32, 440);
    // What is left for the ring and the cards once the whole list has its place below them.
    const phone = w < 600, LIST = phone ? 180 : 218, room = h - top - gap - 30 - LIST - 16;
    // A screen that is wide but not tall puts the list beside the cards instead.
    const side = room < 270 && w >= 600, fits = side || room >= 215;
    const share = side ? h - top - gap - 34 : fits ? room : h * 0.62;
    const D = clamp(share * 0.47, 84, 330), S = clamp(Math.min(side ? w * 0.27 : w * (phone ? 0.42 : 0.6), (share - D) / 1.1), 100, 290);
    const cx = side ? w * 0.27 : w / 2;
    // Whatever is still left over is shared out above and below.
    const spare = fits && !side ? Math.max(room - D - S * 1.1, 0) * 0.4 : 0;
    box = { w, h, D, S, top, wide, cx, side, fits, cy: top + spare + D / 2, cardY: top + spare + D + gap, openH: phone ? clamp(h * 0.17, 100, 136) : clamp(h * 0.25, 110, 215) };
    home.toggleAttribute('data-fits', fits);
    home.style.setProperty('--k', clamp(S / 196, 0.68, 1).toFixed(3)); // text shrinks with the cards
    if (side) openGoal = open = 0;
    panel.inert = !openGoal && !fits;
    const k = Math.min(devicePixelRatio || 1, 2), size = Math.round(D * 1.16);
    canvas.width = canvas.height = size * k;
    canvas.style.width = canvas.style.height = `${size}px`;
    box.k = k;
    box.size = size;
  }

  function drawRing() {
    const { D, k, size } = box, mid = size / 2, outer = D / 2;
    // The ring blooms: one thin circle first, then row after row pushes outwards.
    const bloom = out(born / 1.1), lift = smooth(open * 1.5);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const inner = outer * 0.69, step = (outer - inner) / (ROWS - 1);
    const fade = smooth(born / 0.45) * (1 - lift);
    if (fade <= 0) return;
    const bright = [];
    ctx.fillStyle = '#fff';
    for (const d of dots) {
      const come = smooth((born - d.row * 0.11) / 0.4);
      if (!come) continue;
      const radius = mix(inner * 0.72, inner + (d.row + d.off) * step, bloom);
      const x = mid + Math.cos(d.a) * radius, y = mid + Math.sin(d.a) * radius;
      if (d.lit > 0.02 && d.arc === active) { bright.push([d, x, y, come]); continue; }
      ctx.globalAlpha = fade * come * (0.72 + d.lit * 0.28);
      ctx.beginPath();
      ctx.arc(x, y, (outer / 150) * (1.25 + d.lit * 1.1), 0, 7);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const [d, x, y, come] of bright) {
      const s = (outer / 150) * (6 + 8.5 * d.lit);
      ctx.globalAlpha = fade * come * d.lit;
      ctx.drawImage(glows[active], x - s, y - s, s * 2, s * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function place() {
    const { w, h, D, S, top, wide, cx, side, fits, cy, cardY, openH, size } = box;
    const e = clamp(open, 0, 1.06), cardsIn = smooth((born - 0.75) / 0.5), listIn = smooth((born - 1.15) / 0.5);
    const lift = -e * (D + top * 0.4);
    canvas.style.transform = `translate(${cx - size / 2}px, ${cy - size / 2 + lift}px)`;
    spot = { x: cx, y: cy + lift * 1.5, size: D * 0.62 * mix(0.45, 1, out((born - 0.25) / 0.9)) };
    aim(spot);

    const y = mix(cardY, top + 2, e), high = mix(S * 1.1, openH, e);
    const step = S * 1.02 + 14;
    // Beside the list, the next cards only show if they don't run into it.
    const alone = side && cx + step + S * 0.45 > w * 0.74 - Math.min(w * 0.42, 420) / 2;
    cards.forEach((card, i) => {
      const d = wrap(i - at), near = clamp(1 - Math.abs(d)), front = i === active;
      const width = front ? mix(S, wide, e) : S;
      const x = d * step + (front ? 0 : Math.sign(d) * e * S);
      Object.assign(card.style, {
        width: `${width}px`, height: `${high}px`,
        transform: `translate(${cx - width / 2 + x}px, ${y}px) perspective(800px) rotateY(${clamp(d, -1, 1) * -16}deg) scale(${mix(0.86, 1, smooth(near))})`,
        opacity: cardsIn * clamp((alone ? 1.15 : 1.75) - Math.abs(d) * (alone ? 1.15 : 1)) * (front ? 1 : 1 - clamp(e * 2)),
        visibility: Math.abs(d) > 1.7 ? 'hidden' : 'visible', zIndex: front ? 2 : 1,
      });
      card.style.setProperty('--near', smooth(near * 1.15).toFixed(3));
      // Light sloshes against the swipe.
      card.style.setProperty('--slosh', `${clamp(speed * 2.2, -16, 16).toFixed(1)}px`);
    });
    marks.forEach((m, i) => {
      const n = clamp(1 - Math.abs(wrap(i - at)));
      m.style.width = `${4 + 12 * n}px`;
      m.style.opacity = 0.35 + 0.65 * n;
    });
    marks[0].parentNode.style.cssText = `transform: translate(${cx - w / 2}px, ${y + high + 13}px); opacity: ${cardsIn * (1 - clamp(e * 2.5))}`;
    const listY = side ? Math.max((h - 214) / 2, 50) : y + high + mix(30, 12, e);
    const swap = shown === active ? 1 : 0;
    Object.assign(panel.style, {
      width: `${side ? Math.min(w * 0.42, 420) : wide}px`, left: side ? '74%' : '50%', top: `${listY}px`, maxHeight: `${Math.max(h - listY - (fits ? 12 : mix(0, 14, e)), 0)}px`,
      opacity: listIn * swap,
    });
    panel.style.setProperty('--fade', fits ? '9000px' : `${mix(Math.min(h - listY, 96), 900, smooth(e))}px`);
    head.style.setProperty('--open', smooth(e * 1.6 - 0.4));
  }

  function settle(front) {
    const i = index();
    if (i !== active) {
      came = wrap(i - active) > 0 ? 1 : -1;
      active = i;
      since = 0;
    }
    if (shown === active || !(front || since > 0.13)) return;
    shown = active;
    for (const row of panel.querySelectorAll('[data-for]')) row.hidden = !row.dataset.for.split(' ').includes(cards[active].dataset.card);
    panel.dataset.tint = cards[active].dataset.card;
    panel.scrollTop = 0;
    cards.forEach((c, k) => { c.setAttribute('aria-current', k === active); c.tabIndex = k === active ? 0 : -1; });
  }

  function tick(now) {
    frame = 0;
    if (document.body.dataset.screen !== 'home') return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    born += dt;
    since += dt;
    if (calm) { at = goal; open = openGoal; speed = openSpeed = 0; } else {
      // Small steps keep the springs steady on slow frames.
      for (let n = 0; n < 4; n++) {
        const t = dt / 4;
        if (!drag?.side) { speed += ((goal - at) * 190 - speed * 23) * t; at += speed * t; }
        openSpeed += ((openGoal - open) * 210 - openSpeed * 25) * t;
        open += openSpeed * t;
      }
    }
    settle();
    let busy = born < 2 || since < 1.3 || drag;
    for (const d of dots) {
      // The new arc lights dot by dot from the side it came from; the old one blinks white and dims.
      const wait = d.arc === active ? (born < 2 ? 0.15 + d.along * 0.5 : 0.08 + (came > 0 ? d.along : 1 - d.along) * 0.5) : 0;
      const want = d.arc === active && Math.min(since, born) > wait ? 1 : 0;
      d.lit = calm ? want : d.lit + (want - d.lit) * (1 - Math.exp(-dt * (want ? 13 : 6)));
    }
    if (Math.abs(goal - at) + Math.abs(speed) + Math.abs(openGoal - open) + Math.abs(openSpeed) > 0.002) busy = true;
    if (!busy) { at = goal; open = openGoal; speed = openSpeed = 0; }
    place();
    drawRing();
    if (busy) wake();
  }
  function wake() {
    if (frame) return;
    if (performance.now() - last > 100) last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function setOpen(yes) {
    if (box.side) yes = false;
    openGoal = yes ? 1 : 0;
    home.toggleAttribute('data-open', yes);
    back.inert = !yes;
    panel.inert = !yes && !box.fits;
    if (!yes) { document.activeElement?.blur?.(); panel.scrollTop = 0; }
    wake();
  }
  function go(i) {
    if (openGoal) return;
    goal = Math.round(goal) + wrap(i - index());
    settle();
    wake();
  }
  function replay() {
    if (calm) return;
    born = 0;
    since = 0;
    dots.forEach((d) => { d.lit = 0; });
    wake();
  }

  // ---------- Playing with the hand ----------
  let over = false;
  /** Is this point on the hand? It lifts out of reach when a card opens. */
  const onHand = (e) => document.body.dataset.screen === 'home' && !openGoal && !document.querySelector('dialog[open]')
    && Math.hypot(e.clientX - spot.x, e.clientY - spot.y) < spot.size * 0.6;
  addEventListener('pointermove', (e) => {
    if (grab) {
      const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
      if (!dragged && Math.hypot(dx, dy) < 6) return;
      dragged = true;
      hand('spin', dx * 0.013, dy * 0.013, Math.max((e.timeStamp - grab.t) / 1000, 0.004));
      grab = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      return;
    }
    if (e.pointerType !== 'mouse') return;
    const now = !drag && onHand(e);
    if (now) hand('look', (e.clientX - spot.x) / (spot.size * 0.6), (e.clientY - spot.y) / (spot.size * 0.6));
    if (now === over) return;
    over = now;
    home.style.cursor = over ? 'grab' : '';
    if (over) hand('poke');
    else hand('look', 0, 0);
  });
  const letGo = () => { if (!grab) return; grab = null; hand('hold', false); home.style.cursor = over ? 'grab' : ''; };
  addEventListener('pointerup', letGo);
  addEventListener('pointercancel', letGo);

  // ---------- Touch, mouse and keys ----------
  home.addEventListener('pointerdown', (e) => {
    dragged = false;
    if (e.button || (e.target.closest('.trophy') || ((openGoal || box.fits) && e.target.closest('.panel, .head')))) return;
    if (onHand(e)) {
      grab = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      hand('hold', true);
      home.style.cursor = 'grabbing';
      return;
    }
    drag = { x: e.clientX, y: e.clientY, at, side: false, seen: [[e.timeStamp, e.clientX]] };
  });
  addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 8) return;
    if (!dragged) { dragged = true; drag.side = !openGoal && Math.abs(dx) > Math.abs(dy); }
    if (drag.side) {
      at = drag.at - dx / (box.S * 1.02 + 14);
      goal = Math.round(at);
      drag.seen = [...drag.seen.slice(-4), [e.timeStamp, e.clientX]];
    } else if (Math.abs(dy) > 36) { setOpen(dy < 0); drag = null; }
    wake();
  });
  const release = (e) => {
    if (drag?.side) {
      const [t0, x0] = drag.seen[0], [t1, x1] = drag.seen.at(-1);
      speed = t1 > t0 && e.timeStamp - t1 < 90 ? (-(x1 - x0) / (box.S + 14) / (t1 - t0)) * 1000 : 0;
      const from = Math.round(drag.at);
      goal = clamp(Math.round(at + clamp(speed * 0.16, -0.6, 0.6)), from - 1, from + 1);
    }
    drag = null;
    wake();
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  home.addEventListener('click', (e) => {
    if (dragged) { dragged = false; e.preventDefault(); e.stopPropagation(); return; }
    if (e.target.closest('.trophy')) return;
    if (e.target.closest('.back')) return setOpen(false);
    const card = e.target.closest('.mode');
    if (card) {
      const i = cards.indexOf(card);
      return i === index() ? setOpen(!openGoal) : go(i);
    }
    if (openGoal || e.target.closest('.panel')) return e.target.closest('.panel') && !openGoal && !box.fits ? setOpen(true) : undefined;
    // The ring: an arc brings up its card.
    const dx = e.clientX - box.cx, dy = e.clientY - box.cy, r = Math.hypot(dx, dy) / (box.D / 2);
    if (onHand(e)) hand('poke', true);
    else if (r > 0.55 && r < 1.15) {
      let turn = (((Math.atan2(dy, dx) / (Math.PI * 2) + 0.25 - START) % 1) + 1) % 1, i = 0;
      while (i < N - 1 && turn > ARCS[i].share) turn -= ARCS[i++].share;
      go(i);
    }
  }, true);
  // On a phone the keyboard is about to take half the screen, so move the list to the top.
  panel.addEventListener('focusin', (e) => { if (e.target.matches('#name, #code') && matchMedia('(pointer: coarse)').matches) setOpen(true); });
  let wheeled = 0;
  home.addEventListener('wheel', (e) => {
    const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (openGoal || Math.abs(by) < 12 || e.timeStamp - wheeled < 380) return;
    wheeled = e.timeStamp;
    go((index() + (by > 0 ? 1 : N - 1)) % N);
  }, { passive: true });
  addEventListener('keydown', (e) => {
    if (document.body.dataset.screen !== 'home' || document.querySelector('dialog[open]') || (e.target.matches('input') && e.key !== 'Escape')) return;
    if (e.key === 'Escape') setOpen(false);
    if (openGoal || !/^Arrow(Left|Right)$/.test(e.key)) return;
    go((index() + (e.key === 'ArrowRight' ? 1 : N - 1)) % N);
    cards[index()].focus();
  });
  const resize = () => { measure(); if (document.body.dataset.screen === 'home') { place(); drawRing(); } };
  addEventListener('resize', resize);

  measure();
  setOpen(false);
  settle(true);
  place();
  wake();
  return {
    /** Where the 3D hand should be right now. */
    spot: () => spot,
    close: () => setOpen(false),
    /** The screen has just been shown again. */
    enter(name) {
      setOpen(false);
      open = openSpeed = 0;
      replay();
      if (name) this.show(name);
      wake();
    },
    /** Go straight to one card, opened. */
    show(name) {
      at = goal = cards.findIndex((c) => c.dataset.card === name);
      settle(true);
      setOpen(true);
    },
  };
}
