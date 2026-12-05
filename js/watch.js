// WATCH mode: slow change over years. A list of watch sites by theme, and the Viewer:
// a before/after swipe and a year-by-year time-lapse from NASA's daily imagery.

import { h, clear, icon } from './dom.js?v=20';
import { snapshot, longDate, fmtCoord, worldview } from './data.js?v=20';
import { THEMES, siteYears, shiftMd } from './sites.js?v=20';

const THEME_ACTS = {
  forests: ['Choose wood and paper with credible forest certification', 'Eat less beef: cattle ranching is a leading driver of Amazon clearing', 'Back groups defending Indigenous land rights, which keep forests standing'],
  cities: ['Walk, cycle or take transit when you can', 'Back trees and green space in your own city', 'Push for efficient buildings where you live and work'],
  ice: ['Cut energy waste and switch to clean power if you can', 'Fly less, especially short trips that have a rail option', 'Back climate policy: ice responds to global emissions'],
  water: ['Use water wisely, especially in dry seasons', 'Support river and wetland restoration', 'Learn where your own water comes from'],
  mine: ['Come back to this place over time and look for change', 'Share what you see with people who live there']
};

const TAB_ORDER = ['all', 'forests', 'cities', 'ice', 'water', 'mine'];

/** Share of a small image that looks like cloud (bright, colourless) or missing data (black). */
async function cloudShare(url) {
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.src = url;
  await new Promise((res, rej) => { im.onload = res; im.onerror = rej; });
  const c = document.createElement('canvas');
  c.width = 64; c.height = 40;
  const g = c.getContext('2d');
  g.drawImage(im, 0, 0, 64, 40);
  const d = g.getImageData(0, 0, 64, 40).data;
  let bad = 0;
  for (let i = 0; i < d.length; i += 4) {
    const mn = Math.min(d[i], d[i + 1], d[i + 2]);
    const mx = Math.max(d[i], d[i + 1], d[i + 2]);
    if ((mn > 175 && mx - mn < 40) || mx < 8) bad++;
  }
  return bad / (d.length / 4);
}

/**
 * Finds the day of the year, within four weeks either side, when both the first and the latest
 * year are clearest. Measures NASA's own images in the browser; no data leaves the page.
 * Resolves to a month-day such as '08-11', or the original if nothing could be measured.
 */
export async function pickClearDay(site) {
  const years = siteYears(site);
  const y0 = years[0];
  const y1 = years[years.length - 1];
  const cands = [-28, -21, -14, -7, 0, 7, 14, 21, 28].map((k) => shiftMd(site.md, k));
  const scored = await Promise.all(cands.map(async (md) => {
    try {
      const [a, b] = await Promise.all([y0, y1].map((y) => cloudShare(snapshot({ lat: site.lat, lng: site.lng, date: `${y}-${md}`, spanKm: site.spanKm, w: 128, h: 80 }))));
      return { md, score: Math.max(a, b) + (a + b) / 4 };
    } catch { return { md, score: 9 }; }
  }));
  scored.sort((x, y) => x.score - y.score);
  return scored[0].score < 9 ? scored[0].md : site.md;
}

export function renderWatchPanel(root, state, actions) {
  clear(root);
  const all = state.sites;
  const shown = state.theme === 'all' ? all : all.filter((s) => s.theme === state.theme);

  root.append(
    h('div', { class: 'panel-head' },
      h('div', { class: 'eyebrow' }, h('span', { class: 'watch-dot' }), 'Planet · over time'),
      h('h2', { class: 'panel-title' }, 'Watch the slow change'),
      h('p', { class: 'panel-sub' }, `Every year since 2001, from the same NASA satellite. Forests, cities, ice and water, the changes that never make the news.`)
    ),
    h('div', { class: 'tabs', role: 'tablist' },
      TAB_ORDER.map((t) => {
        const n = t === 'all' ? all.length : all.filter((s) => s.theme === t).length;
        if (t === 'mine' && !n) return null;
        const label = t === 'all' ? 'All' : THEMES[t].label;
        return h('button', { class: `tab${state.theme === t ? ' on' : ''}`, role: 'tab', 'aria-selected': String(state.theme === t), style: t !== 'all' ? { '--c': THEMES[t].color } : {}, onclick: () => actions.setTheme(t) }, label, h('span', { class: 'tab-n mono' }, String(n)));
      })
    )
  );

  const list = h('div', { class: 'sites' });
  for (const s of shown) {
    const years = siteYears(s);
    const t = THEMES[s.theme] || THEMES.mine;
    const last = years[years.length - 1];
    const first = years[0];
    const half = (y) => {
      const im = h('img', { alt: '', loading: 'lazy', src: snapshot({ lat: s.lat, lng: s.lng, date: `${y}-${s.md}`, spanKm: s.spanKm, w: 240, h: 150 }) });
      im.addEventListener('load', () => media.classList.remove('shimmer'));
      return im;
    };
    const media = h('span', { class: 'site-media split shimmer' },
      h('span', { class: 'sm-a' }, half(first)), h('span', { class: 'sm-b' }, half(last)),
      h('span', { class: 'sm-y l mono' }, String(first)), h('span', { class: 'sm-y r mono' }, String(last)));
    list.append(h('button', { class: `site${state.openId === s.id ? ' on' : ''}`, onclick: () => actions.openSite(s.id) },
      media,
      h('span', { class: 'site-body' },
        h('span', { class: 'chip sm', style: { '--c': t.color } }, t.label),
        h('span', { class: 'site-name' }, s.name),
        h('span', { class: 'site-region' }, s.headline || s.region)
      )
    ));
  }
  root.append(list);
  root.append(h('div', { class: 'hint' }, icon('target'), h('span', {}, h('strong', {}, 'Watch your own place. '), 'Search for it, or tap anywhere on the globe, then choose “Watch over time”.')));
  root.append(h('p', { class: 'fine' }, 'Imagery: NASA MODIS Terra true colour via NASA GIBS, about 250 m per pixel. A visual comparison, not a measurement.'));
}

/* ---------- Viewer ---------- */

export class Viewer {
  constructor(root, actions) {
    this.root = root;
    this.actions = actions;
    this.timer = null;
  }

  open(site, { tab = 'compare', autoplay = false } = {}) {
    this.stop();
    this.swept = false;
    this.autoplay = autoplay;
    this.site = site;
    this.md = site.md;
    this.tab = tab;
    this.years = siteYears(site);
    this.a = this.years[0];
    this.b = this.years[this.years.length - 1];
    this.frame = this.years.length - 1;
    this.split = 50;
    this.render();
    this.pickClearLatest(site);
  }

  /** If last year is clearer than this year at this place, use it as the default "after". */
  async pickClearLatest(site) {
    if (this.years.length < 3) return;
    const y1 = this.years[this.years.length - 1];
    const y0 = this.years[this.years.length - 2];
    const shot = (y) => snapshot({ lat: site.lat, lng: site.lng, date: `${y}-${this.md}`, spanKm: site.spanKm, w: 128, h: 80 });
    try {
      const [a, b] = await Promise.all([cloudShare(shot(y1)), cloudShare(shot(y0))]);
      if (this.site !== site || this.b !== y1) return; // the person moved on or chose a year
      if (b + 0.04 < a) {
        this.b = y0;
        if (this.tab === 'compare') { this.render(); }
      }
    } catch { /* keep this year */ }
  }

  close() { this.stop(); this.site = null; clear(this.root); }

  url(year, w = 1000, hgt = 625) {
    const s = this.site;
    return snapshot({ lat: s.lat, lng: s.lng, date: `${year}-${this.md}`, spanKm: s.spanKm, w, h: hgt });
  }

  render() {
    const s = this.site;
    const t = THEMES[s.theme] || THEMES.mine;
    clear(this.root);
    this.stage = h('div', { class: 'stage' });
    this.root.append(
      h('div', { class: 'viewer-top' },
        h('button', { class: 'icon-btn', 'aria-label': 'Back to the globe', onclick: this.actions.closeSite }, icon('back')),
        h('div', { class: 'vt-title' },
          h('div', { class: 'vt-row' }, h('span', { class: 'chip', style: { '--c': t.color } }, t.label), h('span', { class: 'coord mono' }, fmtCoord(s.lat, s.lng))),
          h('h2', {}, s.name, h('span', { class: 'vt-region' }, s.region)),
          s.headline ? h('p', { class: 'vt-headline' }, s.headline) : null
        ),
        h('div', { class: 'seg compact', role: 'tablist' },
          ['compare', 'timelapse'].map((k) => h('button', { class: `seg-btn${this.tab === k ? ' on' : ''}`, role: 'tab', 'aria-selected': String(this.tab === k), onclick: () => { this.tab = k; this.stop(); this.render(); } }, k === 'compare' ? 'Compare' : 'Time-lapse'))
        )
      ),
      h('div', { class: 'viewer-body' },
        h('div', { class: 'viewer-main' },
          this.stage,
          this.controls(),
          this.dayNudge()
        ),
        this.info(t)
      )
    );
    this.tab === 'compare' ? this.buildCompare() : this.buildTimelapse();
  }

  dayNudge() {
    const label = new Date(`2001-${this.md}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
    const move = (n) => { this.md = shiftMd(this.md, n); this.render(); };
    return h('div', { class: 'nudge' },
      h('span', { class: 'dim' }, 'Too cloudy? Try another day of the year'),
      h('div', { class: 'nudge-ctl' },
        h('button', { class: 'mini-btn', onclick: () => move(-7) }, '− 1 week'),
        h('span', { class: 'mono nudge-d' }, label, this.site.autoClear ? h('span', { class: 'auto-tag' }, 'clearest') : null),
        h('button', { class: 'mini-btn', onclick: () => move(7) }, '+ 1 week')
      )
    );
  }

  controls() {
    if (this.tab === 'compare') {
      const sel = (val, on) => h('select', { class: 'year-sel mono', onchange: (ev) => on(Number(ev.target.value)) }, this.years.map((y) => h('option', { value: y, selected: y === val }, String(y))));
      return h('div', { class: 'ctrls' },
        h('label', { class: 'ctl' }, h('span', { class: 'ctl-l mono' }, 'Before'), sel(this.a, (y) => { this.a = y; this.buildCompare(); })),
        h('span', { class: 'ctl-arrow' }, '→'),
        h('label', { class: 'ctl' }, h('span', { class: 'ctl-l mono' }, 'After'), sel(this.b, (y) => { this.b = y; this.buildCompare(); })),
        h('span', { class: 'ctl-gap' }),
        h('button', { class: 'btn postcard-btn', onclick: () => this.postcard() }, icon('share'), 'Postcard')
      );
    }
    this.playBtn = h('button', { class: 'play', 'aria-label': 'Play', onclick: () => (this.timer ? this.stop() : this.play()) }, icon('play'));
    this.scrub = h('input', { type: 'range', class: 'scrub', min: 0, max: this.years.length - 1, value: this.frame, 'aria-label': 'Year', oninput: (ev) => { this.stop(); this.show(Number(ev.target.value)); } });
    this.loaded = h('span', { class: 'mono dim' }, '');
    return h('div', { class: 'ctrls' },
      this.playBtn,
      h('div', { class: 'scrub-wrap' }, this.scrub, h('div', { class: 'scrub-ends mono' }, h('span', {}, String(this.years[0])), h('span', {}, String(this.years[this.years.length - 1])))),
      this.loaded
    );
  }

  buildCompare() {
    const st = clear(this.stage);
    st.className = 'stage compare';
    const imgA = this.img(this.a, 'before');
    const imgB = this.img(this.b, 'after');
    const top = h('div', { class: 'cmp-top' }, imgB);
    const handle = h('div', { class: 'cmp-handle' }, h('span', { class: 'cmp-knob' }, '‹ ›'));
    const range = h('input', { type: 'range', class: 'cmp-range', min: 0, max: 100, value: this.split, 'aria-label': 'Compare position' });
    const set = (p) => { this.split = Math.max(0, Math.min(100, p)); top.style.clipPath = `inset(0 0 0 ${this.split}%)`; handle.style.left = `${this.split}%`; range.value = this.split; };
    range.addEventListener('input', () => set(Number(range.value)));
    st.append(imgA, top, handle,
      h('span', { class: 'cmp-label l mono' }, String(this.a)),
      h('span', { class: 'cmp-label r mono' }, String(this.b)),
      hudCorners(), range);
    let drag = false;
    const pos = (ev) => { const r = st.getBoundingClientRect(); set(((ev.clientX - r.left) / r.width) * 100); };
    st.addEventListener('pointerdown', (ev) => { drag = true; st.setPointerCapture(ev.pointerId); pos(ev); });
    st.addEventListener('pointermove', (ev) => drag && pos(ev));
    st.addEventListener('pointerup', () => { drag = false; });
    set(this.split);
    st.classList.add('shimmer');
    // A short reveal sweep the first time, so people see that it moves.
    if (this.swept || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.swept = true;
    const t0 = performance.now();
    const sweep = (now) => {
      if (drag || !st.isConnected) return;
      const t = Math.min(1, (now - t0) / 2200);
      set(50 + Math.sin(t * Math.PI * 2) * 32 * (1 - t * 0.3) * (t < 1 ? 1 : 0));
      if (t < 1) requestAnimationFrame(sweep); else set(50);
    };
    setTimeout(() => requestAnimationFrame(sweep), 700);
  }

  buildTimelapse() {
    const st = clear(this.stage);
    st.className = 'stage lapse';
    this.frames = this.years.map((y) => {
      const img = this.img(y, `frame ${y}`);
      img.classList.add('lf');
      return img;
    });
    let n = 0;
    const auto = this.autoplay;
    this.autoplay = false;
    let started = false;
    const kick = () => { if (auto && !started && this.site) { started = true; this.show(0); this.play(); } };
    if (auto) setTimeout(kick, 4000);
    this.frames.forEach((img) => {
      const done = () => {
        n++;
        if (this.loaded) this.loaded.textContent = n < this.frames.length ? `Loading ${n}/${this.frames.length}` : `${this.frames.length} years`;
        if (this.loadBar) { this.loadBar.firstChild.style.width = `${(n / this.frames.length) * 100}%`; if (n >= this.frames.length) this.loadBar.classList.add('done'); }
        if (n >= this.frames.length) kick();
      };
      img.complete ? done() : (img.addEventListener('load', done, { once: true }), img.addEventListener('error', done, { once: true }));
    });
    this.yearTag = h('div', { class: 'year-tag mono' });
    this.loadBar = h('div', { class: 'load-bar' }, h('i'));
    st.classList.add('shimmer');
    this.tapHint = h('div', { class: 'tap-hint mono' }, 'Tap to play');
    st.append(...this.frames, this.yearTag, this.tapHint, this.loadBar, hudCorners());
    st.addEventListener('click', () => (this.timer ? this.stop() : this.play()));
    this.show(this.frame);
  }

  img(year, alt) {
    const img = h('img', { crossorigin: 'anonymous', src: this.url(year), alt: `${this.site.name}, ${alt}, ${year}`, draggable: 'false' });
    img.addEventListener('error', () => img.classList.add('broken'));
    img.addEventListener('load', () => this.stage?.classList.remove('shimmer'));
    return img;
  }

  show(i) {
    this.frame = i;
    this.frames?.forEach((f, k) => f.classList.toggle('on', k === i));
    if (this.yearTag) this.yearTag.textContent = String(this.years[i]);
    if (this.scrub) this.scrub.value = i;
  }

  play() {
    if (this.tapHint) this.tapHint.classList.add('gone');
    if (this.frame >= this.years.length - 1) this.show(0);
    this.playBtn.replaceChildren(icon('pause'));
    this.playBtn.setAttribute('aria-label', 'Pause');
    this.timer = setInterval(() => {
      if (this.frame >= this.years.length - 1) return this.stop();
      this.show(this.frame + 1);
    }, 650);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.playBtn) { this.playBtn.replaceChildren(icon('play')); this.playBtn.setAttribute('aria-label', 'Play'); }
  }

  /** A shareable image: before and after side by side, with the place and the years. */
  async postcard() {
    const s = this.site;
    const W = 1600, H = 1000, IW = 760, IH = 560, top = 250;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const load = (y) => new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = rej; im.src = this.url(y, IW, IH); });
    this.actions.toast?.('Making your postcard…');
    try {
      await document.fonts?.ready;
      const [a, b] = await Promise.all([load(this.a), load(this.b)]);
      const bg = g.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#060A12'); bg.addColorStop(1, '#03050A');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.fillStyle = '#FFB547'; g.font = '500 22px "IBM Plex Mono", monospace';
      g.fillText('PLANET · POSTCARD FROM ORBIT', 40, 64);
      g.fillStyle = '#E8EEF4'; g.font = '500 68px Fraunces, Georgia, serif';
      g.fillText(s.name, 40, 140);
      g.fillStyle = '#A7B3C0'; g.font = 'italic 400 30px Fraunces, Georgia, serif';
      g.fillText(s.headline || s.region, 40, 188);
      [[a, this.a, 40], [b, this.b, 800]].forEach(([im, y, x]) => {
        g.drawImage(im, x, top, IW, IH);
        g.strokeStyle = 'rgba(160,200,230,.25)'; g.lineWidth = 2; g.strokeRect(x, top, IW, IH);
        g.fillStyle = 'rgba(3,5,10,.75)'; g.fillRect(x + 20, top + 20, 120, 52);
        g.fillStyle = y === this.b ? '#FFB547' : '#FFFFFF'; g.font = '500 30px "IBM Plex Mono", monospace';
        g.fillText(String(y), x + 38, top + 57);
      });
      g.fillStyle = '#6B7888'; g.font = '500 22px "Plus Jakarta Sans", sans-serif';
      g.fillText(`${s.region} · NASA MODIS Terra via NASA GIBS · ${this.b - this.a} years apart`, 40, 870);
      g.fillStyle = '#FFB547'; g.font = '600 26px "IBM Plex Mono", monospace';
      g.fillText('THERE IS NO PLANET B', 40, 940);
      g.fillStyle = '#5CE1E6'; g.font = '400 22px "IBM Plex Mono", monospace';
      const url = 'bandkoconnect-ui.github.io/plan-ET';
      g.fillText(url, W - 40 - g.measureText(url).width, 940);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const name = `PlanET ${s.name} ${this.a}-${this.b}.png`.replace(/[^\p{L}\p{N} .-]/gu, '');
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && window.matchMedia('(max-width: 760px)').matches) {
        await navigator.share({ files: [file], title: `${s.name} · PlanET` }).catch(() => {});
      } else {
        const a2 = document.createElement('a');
        a2.href = URL.createObjectURL(blob); a2.download = name; a2.click();
        setTimeout(() => URL.revokeObjectURL(a2.href), 4000);
      }
    } catch {
      this.actions.toast?.('NASA did not send the images in time. Try again in a moment.');
    }
  }

  info(t) {
    const s = this.site;
    const acts = THEME_ACTS[s.theme] || THEME_ACTS.mine;
    return h('aside', { class: 'viewer-info' },
      sec('The story', h('p', {}, s.story)),
      s.look ? sec('What to look for', h('p', {}, s.look)) : null,
      h('div', { class: 'planet-card' }, h('div', { class: 'eyebrow amber' }, 'Why it matters for the planet'), h('p', {}, s.matters)),
      sec('What helps', h('ul', { class: 'acts' }, acts.map((a) => h('li', {}, a)))),
      sec('Honest limits', h('p', { class: 'dim' }, 'Daily images at about 250 m per pixel, one day per year. Clouds, snow, smoke and season change how a place looks. PlanET does not measure area or loss; it lets you see it.')),
      h('div', { class: 'viewer-actions' },
        h('button', { class: 'btn', onclick: () => this.postcard() }, icon('compare'), 'Save postcard'),
        h('button', { class: 'btn', onclick: this.actions.share }, icon('share'), 'Share link'),
        h('a', { class: 'btn', href: worldview(s.lat, s.lng, `${this.b}-${this.md}`, s.spanKm / 200), target: '_blank', rel: 'noopener' }, icon('external'), 'Worldview'),
        s.custom ? h('button', { class: 'btn ghost', onclick: () => this.actions.removeSite(s.id) }, icon('trash'), 'Remove') : null
      )
    );
  }
}

function sec(title, ...body) {
  return h('section', { class: 'sec' }, h('h3', { class: 'sec-t mono' }, title), ...body);
}

function hudCorners() {
  return h('div', { class: 'hud-corners', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
}

export { longDate };
