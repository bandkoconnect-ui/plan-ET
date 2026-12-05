// WATCH mode: slow change over years. A list of watch sites by theme, and the Viewer:
// a before/after swipe and a year-by-year time-lapse from NASA's daily imagery.

import { h, clear, icon } from './dom.js?v=4';
import { snapshot, longDate, fmtCoord, worldview } from './data.js?v=4';
import { THEMES, siteYears, shiftMd } from './sites.js?v=4';

const THEME_ACTS = {
  forests: ['Choose wood and paper with credible forest certification', 'Eat less beef: cattle ranching is a leading driver of Amazon clearing', 'Back groups defending Indigenous land rights, which keep forests standing'],
  cities: ['Walk, cycle or take transit when you can', 'Back trees and green space in your own city', 'Push for efficient buildings where you live and work'],
  ice: ['Cut energy waste and switch to clean power if you can', 'Fly less, especially short trips that have a rail option', 'Back climate policy: ice responds to global emissions'],
  water: ['Use water wisely, especially in dry seasons', 'Support river and wetland restoration', 'Learn where your own water comes from'],
  mine: ['Come back to this place over time and look for change', 'Share what you see with people who live there']
};

const TAB_ORDER = ['all', 'forests', 'cities', 'ice', 'water', 'mine'];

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
    const thumb = h('img', { alt: '', loading: 'lazy', src: snapshot({ lat: s.lat, lng: s.lng, date: `${last}-${s.md}`, spanKm: s.spanKm, w: 240, h: 150 }) });
    const media = h('span', { class: 'site-media' }, thumb);
    thumb.addEventListener('error', () => media.classList.add('broken'));
    list.append(h('button', { class: `site${state.openId === s.id ? ' on' : ''}`, onclick: () => actions.openSite(s.id) },
      media,
      h('span', { class: 'site-body' },
        h('span', { class: 'chip sm', style: { '--c': t.color } }, t.label),
        h('span', { class: 'site-name' }, s.name),
        h('span', { class: 'site-region' }, s.region),
        h('span', { class: 'site-years mono' }, `${years[0]} → ${last}`)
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
          h('h2', {}, s.name, h('span', { class: 'vt-region' }, s.region))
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
        h('span', { class: 'mono nudge-d' }, label),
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
        h('span', { class: 'mono dim' }, `${this.b - this.a} years apart`)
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
        if (n >= this.frames.length) kick();
      };
      img.complete ? done() : (img.addEventListener('load', done, { once: true }), img.addEventListener('error', done, { once: true }));
    });
    this.yearTag = h('div', { class: 'year-tag mono' });
    this.tapHint = h('div', { class: 'tap-hint mono' }, 'Tap to play');
    st.append(...this.frames, this.yearTag, this.tapHint, hudCorners());
    st.addEventListener('click', () => (this.timer ? this.stop() : this.play()));
    this.show(this.frame);
  }

  img(year, alt) {
    const img = h('img', { src: this.url(year), alt: `${this.site.name}, ${alt}, ${year}`, draggable: 'false' });
    img.addEventListener('error', () => img.classList.add('broken'));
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
        h('button', { class: 'btn', onclick: this.actions.share }, icon('share'), 'Share'),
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
