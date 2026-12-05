// LIVE mode: the planet's newsroom. A status header, category vitals, a time window and a
// feed grouped like news. Plus the Event Brief that opens when an event is chosen.

import { h, clear, icon } from './dom.js?v=16';
import { cat, relTime, longDate, fmtCoord, notesFor, snapshot, spanFor, sourceName, liveViewers, worldview, DAY, todayIso, daysAgoIso, eventLayerFor } from './data.js?v=16';

export const WINDOWS = [
  { id: '2', label: '48 h', days: 2 },
  { id: '7', label: '7 days', days: 7 },
  { id: '30', label: '30 days', days: 30 },
  { id: 'all', label: 'All open', days: null }
];

export function filterEvents(events, { windowId, catId }) {
  const w = WINDOWS.find((x) => x.id === windowId) || WINDOWS[3];
  const since = w.days ? Date.now() - w.days * DAY : 0;
  return events.filter((e) => (!catId || e.catId === catId) && new Date(e.last).getTime() >= since);
}

export function renderLivePanel(root, state, actions) {
  clear(root);
  const inWindow = filterEvents(state.events, { windowId: state.windowId, catId: null });
  const shown = state.catId ? inWindow.filter((e) => e.catId === state.catId) : inWindow;

  // Status header
  const status = state.loading
    ? 'Contacting NASA EONET…'
    : state.loadError && !state.events.length
      ? 'NASA EONET is unreachable right now.'
      : `${state.cached ? 'Offline copy from' : 'Live from NASA EONET ·'} ${state.loadedAt ? new Date(state.loadedAt).toISOString().slice(11, 16) + ' UTC' : ''}`;

  root.append(
    h('div', { class: 'panel-head' },
      h('div', { class: 'eyebrow' }, h('span', { class: `live-dot${state.cached || state.loadError ? ' off' : ''}` }), 'Earth · right now'),
      h('div', { class: 'big-count' },
        countUp(h('span', { class: 'num' }, state.loading ? '—' : String(inWindow.length)), state.loading ? null : inWindow.length),
        h('span', { class: 'num-label' }, inWindow.length === 1 ? 'active event' : 'active events', h('br'), h('span', { class: 'dim' }, windowText(state.windowId)))
      ),
      h('div', { class: 'status mono' }, status)
    )
  );

  // Window chips
  root.append(h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Time window' },
    WINDOWS.map((w) => h('button', { class: `seg-btn${w.id === state.windowId ? ' on' : ''}`, role: 'tab', 'aria-selected': String(w.id === state.windowId), onclick: () => actions.setWindow(w.id) }, w.label))
  ));

  // Top story: the freshest big event, with its satellite picture
  if (state.loading) {
    root.append(h('div', { class: 'story skeleton' }), h('div', { class: 'sk-rows' }, [1, 2, 3, 4].map(() => h('div', { class: 'sk-row' }, h('i'), h('span'), h('b')))));
    return;
  }
  const top = topStory(shown);
  if (top) {
    const c = cat(top.catId);
    const img = h('img', { alt: '', loading: 'lazy', src: snapshot({ lat: top.lat, lng: top.lng, date: top.last.slice(0, 10), spanKm: spanFor(top.catId), w: 640, h: 300, layer: eventLayerFor(top.last.slice(0, 10)) }) });
    const media = h('span', { class: 'story-media shimmer' }, img);
    img.addEventListener('load', () => media.classList.remove('shimmer'));
    img.addEventListener('error', () => { media.classList.remove('shimmer'); media.classList.add('broken'); });
    root.append(h('button', { class: 'story', onclick: () => actions.selectEvent(top.id), style: { '--c': c.color } },
      media,
      h('span', { class: 'story-body' },
        h('span', { class: 'story-k mono' }, h('span', { class: 'live-dot' }), `Top story · ${c.short} · ${relTime(top.last)}`),
        h('span', { class: 'story-t' }, top.title),
        h('span', { class: 'story-cta' }, 'Open the brief', icon('chevron', 'ic sm'))
      )
    ));
  }

  // Vitals by category
  const counts = {};
  inWindow.forEach((e) => { counts[e.catId] = (counts[e.catId] || 0) + 1; });
  const cats = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const max = cats.length ? cats[0][1] : 1;
  if (cats.length) {
    root.append(h('div', { class: 'vitals' },
      cats.map(([id, n]) => {
        const c = cat(id);
        const on = state.catId === id;
        return h('button', { class: `vital${on ? ' on' : ''}${state.catId && !on ? ' dimmed' : ''}`, 'aria-pressed': String(on), onclick: () => actions.setCat(on ? null : id) },
          h('span', { class: 'vital-n mono' }, String(n)),
          h('span', { class: 'vital-l' }, c.label),
          h('span', { class: 'vital-bar' }, h('span', { style: { width: `${Math.max(6, (n / max) * 100)}%`, background: c.color } }))
        );
      })
    ));
  }

  // Feed
  const feed = h('div', { class: 'feed', role: 'list' });
  if (!state.loading && !shown.length) {
    feed.append(h('div', { class: 'empty' }, state.loadError && !state.events.length
      ? 'Could not reach NASA. Check your connection and try again. Watch mode still works.'
      : 'Nothing reported in this window. Try a longer one.'));
  }
  const groups = [['Last 24 hours', 1], ['This week', 7], ['This month', 31], ['Earlier', Infinity]];
  let gi = 0;
  let lastHeader = null;
  for (const e of shown.slice(0, 250)) {
    const age = (Date.now() - new Date(e.last).getTime()) / DAY;
    while (age > groups[gi][1]) gi++;
    if (lastHeader !== gi) { feed.append(h('div', { class: 'feed-group mono' }, groups[gi][0])); lastHeader = gi; }
    const c = cat(e.catId);
    feed.append(h('button', { class: `feed-item${state.selectedId === e.id ? ' on' : ''}`, role: 'listitem', onclick: () => actions.selectEvent(e.id) },
      h('span', { class: 'fi-dot', style: { background: c.color, boxShadow: `0 0 10px ${c.color}` } }),
      h('span', { class: 'fi-body' },
        h('span', { class: 'fi-title' }, e.title),
        h('span', { class: 'fi-meta mono' }, `${c.short.toUpperCase()} · ${relTime(e.last)}`)
      ),
      icon('chevron', 'ic fi-chev')
    ));
  }
  root.append(feed);
  root.append(h('p', { class: 'fine' }, 'Events come from NASA EONET, a curated feed of natural events. It can be delayed or incomplete, and it is not a news service. ', h('button', { class: 'text-link', onclick: actions.about }, 'About PlanET and the data')));
}

const WEIGHT = { severeStorms: 3, volcanoes: 3, floods: 3, wildfires: 2, earthquakes: 2, landslides: 2 };
function topStory(list) {
  const fresh = list.filter((e) => Date.now() - new Date(e.last).getTime() < 3 * DAY);
  const pool = fresh.length ? fresh : list.slice(0, 5);
  return pool.slice().sort((a, b) => (WEIGHT[b.catId] || 1) - (WEIGHT[a.catId] || 1) || b.track.length - a.track.length || b.last.localeCompare(a.last))[0] || null;
}

const counted = new Set();
/** The big number counts up the first time each value appears. */
function countUp(el, n) {
  if (n === null || counted.has(n) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { if (n !== null) counted.add(n); return el; }
  counted.add(n);
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / 1400);
    el.textContent = String(Math.round(n * (1 - Math.pow(1 - t, 3))));
    if (t < 1 && el.isConnected) requestAnimationFrame(step);
    else el.textContent = String(n);
  };
  el.textContent = '0';
  requestAnimationFrame(step);
  return el;
}

function windowText(id) {
  return { 2: 'in the last 48 hours', 7: 'in the last 7 days', 30: 'in the last 30 days', all: 'open right now' }[id] || '';
}

/* ---------- Event Brief ---------- */

export function renderBrief(root, e, actions) {
  clear(root);
  const c = cat(e.catId);
  const n = notesFor(e.catId);
  const days = Math.max(1, Math.round((new Date(e.last) - new Date(e.first)) / DAY) + 1);
  const span = spanFor(e.catId);
  const firstDay = e.first.slice(0, 10);
  const lastDay = e.last.slice(0, 10);

  const frame = (date, label) => {
    const img = h('img', { alt: `Satellite image of ${e.title} on ${longDate(date)}`, loading: 'lazy', src: snapshot({ lat: e.lat, lng: e.lng, date, spanKm: span, w: 560, h: 360, layer: eventLayerFor(date) }) });
    const fig = h('figure', { class: 'frame shimmer' }, img, h('figcaption', { class: 'mono' }, h('span', {}, label), h('span', {}, longDate(date >= todayIso() ? daysAgoIso(1) : date))));
    img.addEventListener('load', () => fig.classList.remove('shimmer'));
    img.addEventListener('error', () => { fig.classList.remove('shimmer'); fig.classList.add('broken'); });
    return fig;
  };

  root.append(
    h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }, h('i')),
    h('div', { class: 'brief-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Close brief', onclick: actions.closeBrief }, icon('close')),
      h('span', { class: 'chip', style: { '--c': c.color } }, c.label),
      h('span', { class: 'brief-state mono' }, h('span', { class: 'live-dot' }), `ACTIVE · ${relTime(e.last)}`)
    ),
    h('div', { class: 'brief-scroll' },
      h('h2', { class: 'brief-title', tabindex: '-1' }, e.title),
      h('div', { class: 'coord mono' }, fmtCoord(e.lat, e.lng)),
      h('div', { class: 'stats' },
        stat('First reported', longDate(e.first)),
        stat('Last update', longDate(e.last)),
        stat('Days tracked', String(days)),
        e.mag ? stat('Latest reading', e.mag) : stat('Reports', String(e.track.length))
      ),
      e.track.length > 1 ? timeline(e, c.color) : null,
      h('div', { class: 'frames' + (firstDay === lastDay ? ' single' : '') },
        firstDay !== lastDay ? frame(firstDay, 'DAY ONE') : null,
        frame(lastDay, 'LATEST')
      ),
      h('p', { class: 'fine' }, 'NOAA-20 VIIRS daily true colour via NASA GIBS, about 375 m per pixel. Images can be cloudy, and smoke or night can hide the ground.'),

      section('What satellites show', h('p', {}, n.sees)),
      section('Not known yet', h('ul', { class: 'unknowns' }, n.unknown.map((u) => h('li', {}, u)))),
      h('div', { class: 'planet-card' },
        h('div', { class: 'eyebrow amber' }, 'Why it matters for the planet'),
        h('p', {}, n.planet)
      ),
      section('What helps', h('ul', { class: 'acts' }, n.act.map((a) => h('li', {}, a)))),
      e.description ? section('From the report', h('p', {}, e.description)) : null,
      section('Sources', h('div', { class: 'links' },
        e.sources.length ? e.sources.map((s) => link(sourceName(s.id), 'Original report', s.url)) : h('p', { class: 'dim' }, 'No source links in the feed.'),
        e.link ? link('NASA EONET record', 'Raw event data', e.link) : null
      )),
      section('Watch it live', h('div', { class: 'links' }, liveViewers(e).map((v) => link(v.title, v.detail, v.url))))
    ),
    h('div', { class: 'brief-actions' },
      h('button', { class: 'btn primary', onclick: () => actions.watchEvent(e) }, icon('compare'), 'See this place over time'),
      h('button', { class: 'icon-btn', 'aria-label': 'Share link', title: 'Share link', onclick: actions.share }, icon('share')),
      h('a', { class: 'icon-btn', href: worldview(e.lat, e.lng, lastDay), target: '_blank', rel: 'noopener', 'aria-label': 'Open in NASA Worldview', title: 'Open in NASA Worldview' }, icon('external'))
    )
  );
}

const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  kids.forEach((k) => el.append(k));
  return el;
}

/** Every report on a time axis; height shows the reading (wind, area…) where the feed gives one. */
function timeline(e, color) {
  const W = 360, H = 64, P = 6;
  const t0 = new Date(e.first).getTime();
  const t1 = Math.max(t0 + 1, new Date(e.last).getTime());
  const vals = e.track.map((p) => parseFloat(p.mag) || null);
  const hasMag = vals.some((v) => v !== null);
  const max = Math.max(1, ...vals.filter(Boolean));
  const pts = e.track.map((p, i) => [P + ((new Date(p.date).getTime() - t0) / (t1 - t0)) * (W - 2 * P), hasMag && vals[i] ? H - P - (vals[i] / max) * (H - 2 * P - 8) : H / 2]);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'tl-svg', role: 'img', 'aria-label': `${e.track.length} reports between ${longDate(e.first)} and ${longDate(e.last)}` },
    svg('line', { x1: P, x2: W - P, y1: H - P, y2: H - P, class: 'tl-axis' }),
    svg('path', { d: path, fill: 'none', stroke: color, 'stroke-width': 1.6, 'stroke-linejoin': 'round', opacity: 0.9 }),
    ...pts.map((p, i) => svg('circle', { cx: p[0], cy: p[1], r: i === pts.length - 1 ? 3.6 : 2.2, fill: color }))
  );
  const lastMag = e.track[e.track.length - 1].mag;
  return h('div', { class: 'tl' },
    h('div', { class: 'tl-head mono' }, h('span', {}, `${e.track.length} reports`), h('span', {}, hasMag ? `peak ${max} ${lastMag.split(' ').slice(1).join(' ')}` : 'position over time')),
    chart,
    h('div', { class: 'tl-ends mono' }, h('span', {}, longDate(e.first)), h('span', {}, longDate(e.last)))
  );
}

function stat(label, value) {
  return h('div', { class: 'stat' }, h('span', { class: 'stat-l mono' }, label), h('span', { class: 'stat-v' }, value));
}

function section(title, ...body) {
  return h('section', { class: 'sec' }, h('h3', { class: 'sec-t mono' }, title), ...body);
}

function link(title, detail, url) {
  return h('a', { class: 'link-row', href: url, target: '_blank', rel: 'noopener noreferrer' },
    h('span', {}, h('span', { class: 'lr-t' }, title), h('span', { class: 'lr-d' }, detail)),
    icon('external', 'ic sm')
  );
}

export function renderTicker(root, events, onPick) {
  clear(root);
  const latest = events.slice(0, 14);
  if (!latest.length) return;
  const run = () => latest.map((e) => {
    const c = cat(e.catId);
    return h('button', { class: 'tick', onclick: () => onPick(e.id), tabindex: '-1' },
      h('span', { class: 'tick-dot', style: { background: c.color } }),
      h('span', { class: 'tick-cat mono' }, c.short.toUpperCase()),
      h('span', { class: 'tick-t' }, e.title),
      h('span', { class: 'tick-age mono' }, relTime(e.last))
    );
  });
  root.append(h('div', { class: 'ticker-track' }, run(), run()));
}
