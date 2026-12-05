// The arrival: uplink telemetry, a star warp that hides the loading, an iris reveal of the
// planet, then one typed headline. Cheap to draw: one 2D canvas and CSS opacity/transform only.
// The globe never flies across the planet; it is loaded at its final view behind the warp.

import { h } from './dom.js?v=18';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function runArrival({ globe, telemetry, headline }) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();

  const canvas = h('canvas', { class: 'arr-stars', 'aria-hidden': 'true' });
  const lines = h('div', { class: 'arr-lines mono', 'aria-hidden': 'true' });
  const ring = h('div', { class: 'arr-ring', 'aria-hidden': 'true' });
  const head = h('div', { class: 'arr-head', role: 'status' });
  const skip = h('button', { class: 'arr-skip mono' }, 'Skip');
  const veil = h('div', { class: 'arr-veil' }, canvas, lines);
  const root = h('div', { class: 'arrival' }, veil, ring, head, skip);
  document.body.append(root);
  document.body.classList.add('arrival-on');

  let done = false;
  let resolveAll;
  const finished = new Promise((r) => { resolveAll = r; });
  const finish = () => {
    if (done) return;
    done = true;
    root.classList.add('arr-out');
    document.body.classList.remove('arrival-on');
    document.body.classList.add('ui-in');
    setTimeout(() => { root.remove(); document.body.classList.remove('ui-in'); }, 1300);
    resolveAll();
  };
  skip.addEventListener('click', finish);
  root.addEventListener('pointerdown', (e) => { if (e.target !== skip) finish(); });
  window.addEventListener('keydown', finish, { once: true });

  // ---- star warp on one canvas ----
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = () => { canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; };
  size();
  window.addEventListener('resize', size);
  const N = innerWidth < 760 ? 260 : 520;
  const stars = Array.from({ length: N }, () => ({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: Math.random() }));
  let speed = 0.0015;
  let target = 0.0015;
  let alpha = 1;
  const draw = () => {
    if (!root.isConnected) return;
    speed += (target - speed) * 0.06;
    const w = canvas.width, hgt = canvas.height, cx = w / 2, cy = hgt / 2;
    ctx.fillStyle = `rgba(3,5,10,${speed > 0.01 ? 0.35 : 0.9})`;
    ctx.fillRect(0, 0, w, hgt);
    ctx.globalAlpha = alpha;
    for (const s of stars) {
      const pz = s.z;
      s.z -= speed;
      if (s.z <= 0.02) { s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; s.z = 1; continue; }
      const k = 0.6 * Math.min(w, hgt);
      const x1 = cx + (s.x / pz) * k, y1 = cy + (s.y / pz) * k;
      const x2 = cx + (s.x / s.z) * k, y2 = cy + (s.y / s.z) * k;
      const b = Math.min(1, (1 - s.z) * 1.4);
      ctx.strokeStyle = s.z < 0.3 ? `rgba(255,214,150,${b})` : `rgba(200,230,255,${b})`;
      ctx.lineWidth = Math.max(1, (1 - s.z) * 2.4 * dpr);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);

  // ---- telemetry typed line by line ----
  const type = async (text, cls = '') => {
    const el = h('div', { class: `arr-line ${cls}` });
    lines.append(el);
    for (let i = 1; i <= text.length && !done; i++) { el.textContent = text.slice(0, i); await wait(14); }
    el.textContent = text;
  };

  (async () => {
    const ready = globe ? globe.prepareArrival() : Promise.resolve();
    await type('PLANET // UPLINK', 'amber');
    await wait(160);
    await type('Acquiring signal from orbit…');
    target = 0.006;
    await wait(250);
    const t = telemetry();
    if (t.sat) await type(`${t.sat.name} · ${Math.round(t.sat.altKm)} km · ${t.sat.speedKms.toFixed(2)} km/s`, 'cyan');
    else await type('NOAA-20 · VIIRS · daily pass', 'cyan');
    await wait(160);
    const t2 = telemetry();
    await type(t2.events ? `NASA EONET · ${t2.events} open events` : 'NASA EONET · reading events');
    await wait(160);
    await type('Locking on Earth', 'amber');
    target = 0.045; // warp
    await Promise.race([ready, wait(2600)]);
    await wait(700);
    if (done) return;
    // ---- reveal ----
    target = 0.0008;
    lines.classList.add('fade');
    root.classList.add('reveal');
    ring.classList.add('go');
    globe?.settleArrival();
    let r = 0;
    const t0 = performance.now();
    const iris = (now) => {
      if (done) return;
      const p = Math.min(1, (now - t0) / 1300);
      r = 160 * (1 - Math.pow(1 - p, 3));
      veil.style.setProperty('--iris', `${r}vmax`);
      ring.style.width = ring.style.height = `${Math.max(0, r - 3.5) * 2}vmax`;
      if (p > 0.55) ring.classList.add('fading');
      alpha = 1 - p;
      if (p < 1) requestAnimationFrame(iris);
    };
    requestAnimationFrame(iris);
    await wait(900);
    if (done) return;
    // ---- headline ----
    const text = headline();
    head.classList.add('on');
    for (let i = 1; i <= text.length && !done; i++) { head.textContent = text.slice(0, i); await wait(28); }
    await wait(1300);
    finish();
  })();

  return finished;
}
