// PlanET: boots the globe, owns the app state and wires the two modes together.
// Every way of choosing something (pin, list, search, link, ticker) goes through
// selectEvent / openSite, so the globe, panels and address bar always agree.

import { h, clear, icon, $ } from './dom.js?v=21';
import { loadEvents, cat, relTime, fmtCoord, snapshot, spanFor, daysAgoIso, BASES, OVERLAYS } from './data.js?v=21';
import { SITES, THEMES, siteYears } from './sites.js?v=21';
import { Sheet, isPhone } from './sheet.js?v=21';
import { runArrival } from './arrival.js?v=21';
import { Globe } from './globe.js?v=21';
import { renderLivePanel, renderBrief, renderTicker, filterEvents } from './live.js?v=21';
import { renderWatchPanel, Viewer, pickClearDay } from './watch.js?v=21';

const STORE_KEY = 'planet-v1';
const load = () => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); } catch { return {}; } };
const saved = load();
const persist = () => {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ mine: state.mine, intro: true, hinted: !!saved.hinted, base: state.base, overlays: [...state.overlays], seen: OVERLAYS.map((o) => o.id) })); } catch { /* private mode */ }
};

const state = {
  mode: 'live',
  events: [], loading: true, loadError: null, cached: false, loadedAt: null,
  windowId: '30', catId: null, selectedId: null,
  theme: 'all', openId: null,
  mine: Array.isArray(saved.mine) ? saved.mine : [],
  base: saved.base || 'mosaic',
  // Saved layer choices, plus any layer added since this visitor last came (it starts at its default).
  overlays: new Set([...(saved.overlays || []), ...OVERLAYS.filter((o) => o.on && !(saved.seen || (saved.overlays ? ['night-shade', 'fires', 'rain', 'green', 'labels'] : [])).includes(o.id)).map((o) => o.id)]),
  place: null
};
const shared = [];
const allSites = () => [...SITES, ...state.mine, ...shared];
const mobile = isPhone;

/* ---------- elements ---------- */

const el = {
  panel: $('#panel'), panelBody: $('#panel-body'), brief: $('#brief'), viewer: $('#viewer'), ticker: $('#ticker'),
  layers: $('#layers'), search: $('#search'), results: $('#results'), clock: $('#clock'), coords: $('#coords'),
  place: $('#place'), sitecard: $('#sitecard'), tip: $('#tip'), about: $('#about'), hint: $('#hint'), peek: $('#peek'), picker: $('#picker'), toast: $('#toast'), intro: $('#intro'), modeBtns: [...document.querySelectorAll('[data-mode]')]
};

/* ---------- phone sheets ---------- */

const TOP = () => (window.innerHeight < 0 ? 0 : 58);
const panelSheet = new Sheet(el.panel, {
  states: ['min', 'half', 'full'],
  initial: 'half',
  heights: { min: () => 74 + safeBottom(), half: () => window.innerHeight * 0.46, full: () => window.innerHeight - TOP() - 6 },
  handle: '.sheet-handle, .peek, .sheet-grab',
  onChange: () => { sheetVar(); updatePadding(); },
  onTap: (st, target) => {
    if (target.closest('.peek')) return panelSheet.set('half');
    if (target.closest('.sheet-grab')) return panelSheet.set('min');
    panelSheet.set(st === 'min' ? 'half' : st === 'half' ? 'min' : 'half');
  }
});
const briefSheet = new Sheet(el.brief, {
  states: ['half', 'full'],
  initial: 'half',
  heights: { half: () => window.innerHeight * 0.6, full: () => window.innerHeight - TOP() },
  handle: '.sheet-handle, .brief-top',
  onChange: () => updatePadding(),
  onTap: (st) => briefSheet.set(st === 'half' ? 'full' : 'half')
});

let safeProbe = null;
function safeBottom() {
  if (!safeProbe) {
    safeProbe = h('div', { 'aria-hidden': 'true', style: { position: 'fixed', bottom: '0', left: '0', width: '1px', height: 'env(safe-area-inset-bottom, 0px)', visibility: 'hidden', pointerEvents: 'none' } });
    document.body.append(safeProbe);
  }
  return safeProbe.offsetHeight || 0;
}
function sheetVar() {
  document.body.style.setProperty('--sheet-h', `${panelSheet.height()}px`);
}

/* ---------- globe ---------- */

if (!window.maplibregl) {
  document.body.classList.add('no-gl');
  $('#globe').append(h('div', { class: 'gl-fail' }, 'The 3D globe could not load. Check your connection and refresh.'));
}

const globe = window.maplibregl ? new Globe($('#globe'), {
  onEvent: (id) => selectEvent(id),
  onMany: (ids, pt) => showPicker(ids, pt),
  onSite: (id) => (id === state.openId ? openViewer('compare') : focusSite(id)),
  onEmpty: (ll) => showPlace({ lng: ll.lng, lat: ll.lat, name: null }),
  onMove: (ll) => { el.coords.textContent = fmtCoord(ll.lat, ll.lng); },
  onHover: (id, pt) => showTip(id, pt),
  onSatellite: (sat) => showSatellite(sat),
  onArrived: () => { if (!state.selectedId && !state.openId) setTimeout(() => globe.startSpin(), 1500); },
  onTileError: (id) => {
    const def = [...BASES, ...OVERLAYS].find((d) => `gibs-${d.id}` === id);
    if (def) toast(`${def.label}: NASA has no imagery for this layer right now.`);
  }
}) : null;

/* ---------- padding so the camera frames things beside the panels ---------- */

function updatePadding() {
  if (!globe) return;
  if (mobile()) {
    let bottom = panelSheet.height();
    if (!el.brief.hidden) bottom = briefSheet.height();
    const card = !el.sitecard.hidden ? el.sitecard : !el.place.hidden ? el.place : null;
    if (card && el.brief.hidden) bottom += card.offsetHeight + 16;
    globe.setPadding({ top: 70, bottom: Math.min(bottom, window.innerHeight - 160), left: 0, right: 0 });
    return;
  }
  const left = el.panel.classList.contains('collapsed') ? 0 : el.panel.offsetWidth + 24;
  const right = !el.brief.hidden ? el.brief.offsetWidth + 24 : !el.viewer.hidden ? el.viewer.offsetWidth + 24 : 0;
  const card = !el.sitecard.hidden ? el.sitecard : !el.place.hidden ? el.place : null;
  const bottom = card && el.viewer.hidden && el.brief.hidden ? card.offsetHeight + 80 : 60;
  globe.setPadding({ top: 70, bottom, left, right });
}

/* ---------- rendering ---------- */

const liveActions = {
  setWindow: (id) => { state.windowId = id; renderPanel(); syncEvents(); },
  setCat: (id) => { state.catId = id; renderPanel(); syncEvents(); },
  selectEvent: (id) => selectEvent(id),
  about: () => openAbout()
};
const watchActions = {
  setTheme: (t) => { state.theme = t; renderPanel(); },
  openSite: (id) => focusSite(id),
  about: () => openAbout()
};

function renderPanel() {
  el.panel.dataset.mode = state.mode;
  const scroll = el.panelBody.scrollTop;
  if (state.mode === 'live') renderLivePanel(el.panelBody, state, liveActions);
  else renderWatchPanel(el.panelBody, { ...state, sites: allSites() }, watchActions);
  el.panelBody.scrollTop = scroll;
  renderPeek();
}

function renderPeek() {
  clear(el.peek);
  el.peek.setAttribute('aria-expanded', String(panelSheet.state !== 'min'));
  if (state.mode === 'live') {
    const n = filterEvents(state.events, { windowId: state.windowId, catId: state.catId }).length;
    el.peek.append(
      h('span', { class: 'live-dot' }),
      h('span', { class: 'peek-t' }, h('strong', {}, state.loading ? 'Loading events' : `${n} active events`), h('span', { class: 'dim' }, state.catId ? ` · ${cat(state.catId).label}` : ' · tap to see the list')),
      h('span', { class: 'peek-btn' }, 'List', icon('up', 'ic sm'))
    );
  } else {
    const s = allSites().find((x) => x.id === state.openId);
    el.peek.append(
      h('span', { class: 'watch-dot' }),
      h('span', { class: 'peek-t' }, h('strong', {}, s ? s.name : `${allSites().length} places to watch`), h('span', { class: 'dim' }, s ? ' · tap for all places' : ' · forests, cities, ice, water')),
      h('span', { class: 'peek-btn' }, 'Places', icon('up', 'ic sm'))
    );
  }
}

function syncEvents() {
  globe?.setEvents(filterEvents(state.events, { windowId: state.windowId, catId: state.catId }));
}

/* ---------- modes ---------- */

function setMode(mode, { silent = false } = {}) {
  if (state.mode === mode && !silent) return;
  state.mode = mode;
  document.body.dataset.mode = mode;
  el.modeBtns.forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  hidePlace();
  hidePicker();
  if (mode === 'live') closeSite({ keepHash: true });
  if (mobile() && panelSheet.state === 'full') panelSheet.set('half');
  else closeBrief({ keepHash: true });
  globe?.setMode(mode);
  el.panelBody.scrollTop = 0;
  renderPanel();
  if (!silent) writeHash();
}

/* ---------- live: select an event ---------- */

const briefActions = {
  closeBrief: () => closeBrief(),
  share: () => share(),
  watchEvent: (e) => {
    const c = cat(e.catId);
    addMine({ open: 'compare', headline: `What this place looked like before the ${c.short.toLowerCase()}`, name: e.title, region: `From a live ${c.short.toLowerCase()} event`, lat: e.lat, lng: e.lng, spanKm: Math.max(80, Math.min(400, spanFor(e.catId) * 2)), md: e.last.slice(5, 10), story: `You started watching this place from a live NASA event: “${e.title}”. Step through the years to see what this area looked like before, and come back to see what happens next.` });
  }
};

function selectEvent(id, { fly = true, write = true } = {}) {
  const e = state.events.find((x) => x.id === id);
  if (!e) return;
  if (state.mode !== 'live') setMode('live', { silent: true });
  state.selectedId = id;
  hidePlace(); hidePicker(); hideHint();
  el.brief.hidden = false;
  document.body.classList.add('has-brief');
  briefSheet.set('half', { silent: true });
  renderBrief(el.brief, e, briefActions);
  el.brief.querySelector('.brief-scroll')?.scrollTo(0, 0);
  if (!mobile()) el.brief.querySelector('.brief-title')?.focus({ preventScroll: true });
  globe?.select(e);
  renderPanel();
  updatePadding();
  if (fly) globe?.flyTo(e.lng, e.lat, zoomFor(e.catId));
  if (write) writeHash();
}

function zoomFor(catId) {
  return { severeStorms: 3.6, seaLakeIce: 4, drought: 4.5, dustHaze: 4, tempExtremes: 4 }[catId] ?? 6.2;
}

function closeBrief({ keepHash = false } = {}) {
  state.selectedId = null;
  el.brief.hidden = true;
  clear(el.brief);
  document.body.classList.remove('has-brief');
  globe?.select(null);
  if (state.mode === 'live') renderPanel();
  updatePadding();
  if (!keepHash) writeHash();
}

/* ---------- watch: open a site ---------- */

const viewer = new Viewer(el.viewer, {
  closeSite: () => closeViewer(),
  share: () => share(),
  toast: (m) => toast(m),
  removeSite: (id) => {
    state.mine = state.mine.filter((s) => s.id !== id);
    persist();
    closeSite();
    globe?.setSites(allSites());
    if (state.theme === 'mine' && !state.mine.length) state.theme = 'all';
    renderPanel();
    toast('Removed from your places.');
  }
});

/** Step 1: fly to the place and show its card. The before/after opens from there. */
function focusSite(id, { write = true } = {}) {
  const s = allSites().find((x) => x.id === id);
  if (!s) return;
  if (state.mode !== 'watch') setMode('watch', { silent: true });
  if (!el.viewer.hidden) closeViewer({ keepHash: true });
  state.openId = id;
  hidePlace(); hidePicker();
  if (mobile()) panelSheet.set('min', { silent: true });
  sheetVar();
  renderSiteCard(s);
  renderPanel();
  updatePadding();
  globe?.flyTo(s.lng, s.lat, Math.max(4, Math.min(8.5, 10.6 - Math.log2(s.spanKm / 10))));
  if (write) writeHash();
}

function renderSiteCard(s) {
  const t = THEMES[s.theme] || THEMES.mine;
  const years = siteYears(s);
  const first = years[0];
  const last = years[years.length - 1];
  const img = h('img', { alt: `${s.name} from orbit, ${last}`, src: snapshot({ lat: s.lat, lng: s.lng, date: `${last}-${s.md}`, spanKm: s.spanKm, w: 480, h: 240 }) });
  const media = h('button', { class: 'pc-media sc-media', 'aria-label': `See ${s.name} before and after`, onclick: () => openViewer('compare') },
    img,
    h('span', { class: 'pc-tag mono' }, `${last} · NASA MODIS`),
    h('span', { class: 'sc-play' }, icon('compare'), 'Tap to compare')
  );
  img.addEventListener('error', () => media.classList.add('broken'));
  clear(el.sitecard).append(
    h('button', { class: 'icon-btn pc-close', 'aria-label': 'Close', onclick: () => closeSite() }, icon('close')),
    media,
    h('div', { class: 'pc-body' },
      h('div', { class: 'sc-row' }, h('span', { class: 'chip sm', style: { '--c': t.color } }, t.label), h('span', { class: 'mono dim sc-years' }, `${first} → ${last} · ${last - first} years`)),
      h('div', { class: 'pc-name' }, s.name),
      h('div', { class: 'sc-region' }, s.region),
      h('p', { class: 'sc-story' }, s.story),
      h('div', { class: 'pc-actions' },
        h('button', { class: 'btn primary', onclick: () => openViewer('compare') }, icon('compare'), 'See before & after'),
        h('button', { class: 'btn', onclick: () => openViewer('timelapse', true) }, icon('play'), 'Time-lapse')
      )
    )
  );
  el.sitecard.hidden = false;
  document.body.classList.add('has-sitecard');
}

/** Step 2: the full before/after and time-lapse viewer. */
function openViewer(tab = 'compare', autoplay = false) {
  const s = allSites().find((x) => x.id === state.openId);
  if (!s) return;
  el.viewer.hidden = false;
  document.body.classList.add('has-viewer');
  viewer.open(s, { tab, autoplay });
  updatePadding();
}

function closeViewer({ keepHash = false } = {}) {
  viewer.close();
  el.viewer.hidden = true;
  document.body.classList.remove('has-viewer');
  updatePadding();
  if (!keepHash) writeHash();
}

function closeSite({ keepHash = false } = {}) {
  state.openId = null;
  viewer.close();
  el.viewer.hidden = true;
  el.sitecard.hidden = true;
  document.body.classList.remove('has-viewer', 'has-sitecard');
  if (state.mode === 'watch') renderPanel();
  updatePadding();
  if (!keepHash) writeHash();
}

const MINE_DEFAULTS = { theme: 'mine', custom: true, firstYear: 2001, look: 'Changes in colour and shape between years: new fields, bare ground, water lines or city edges.', matters: 'The planet changes one place at a time. Watching a place you care about is how you notice.' };
function addMine(p) {
  const { open, ...rest } = p;
  const site = { id: `my-${Date.now().toString(36)}`, ...MINE_DEFAULTS, ...rest };
  state.mine.push(site);
  persist();
  globe?.setSites(allSites());
  state.theme = 'mine';
  setMode('watch', { silent: true });
  focusSite(site.id);
  if (open) openViewer(open);
  autoClear(site);
  toast('Added to your places. It is saved in this browser.');
}

/* ---------- satellite card ---------- */

let satTimer = null;
function showSatellite(sat) {
  hidePicker();
  state.place = null;
  globe?.setPlace(null);
  const stats = h('div', { class: 'stats sat-stats' });
  const fill = () => {
    const p = sat.now;
    clear(stats).append(
      h('div', { class: 'stat' }, h('span', { class: 'stat-l mono' }, 'Altitude'), h('span', { class: 'stat-v mono' }, p ? `${Math.round(p.altKm)} km` : '—')),
      h('div', { class: 'stat' }, h('span', { class: 'stat-l mono' }, 'Speed'), h('span', { class: 'stat-v mono' }, p && p.speedKms ? `${p.speedKms.toFixed(1)} km/s` : '—')),
      h('div', { class: 'stat' }, h('span', { class: 'stat-l mono' }, 'Over'), h('span', { class: 'stat-v mono' }, p ? fmtCoord(p.lat, p.lng) : '—')),
      h('div', { class: 'stat' }, h('span', { class: 'stat-l mono' }, 'One orbit'), h('span', { class: 'stat-v mono' }, sat.rec ? `${Math.round((2 * Math.PI) / sat.rec.no)} min` : '—'))
    );
  };
  fill();
  clearInterval(satTimer);
  satTimer = setInterval(fill, 1000);
  clear(el.place).append(
    h('button', { class: 'icon-btn pc-close', 'aria-label': 'Close', onclick: hidePlace }, icon('close')),
    h('div', { class: 'pc-body sat-body', style: { '--c': sat.color } },
      h('div', { class: 'eyebrow' }, h('span', { class: 'sat-pip' }), `Satellite · ${sat.instrument}`),
      h('div', { class: 'pc-name sat-name' }, sat.name),
      h('p', { class: 'sc-region' }, sat.role),
      stats,
      h('p', { class: 'fine' }, sat.live ? 'Orbit from CelesTrak’s public element sets, computed live in your browser.' : 'Orbit from a saved copy of public element sets (CelesTrak was unreachable).'),
      h('div', { class: 'pc-actions' },
        h('button', { class: 'btn primary', onclick: () => { const p = sat.now; if (p) globe?.flyTo(p.lng, p.lat, 3.2); } }, icon('target'), 'Fly to it')
      )
    )
  );
  el.place.hidden = false;
  updatePadding();
}

/** For places people add, find the clearest day automatically, then refresh what is on screen. */
async function autoClear(site) {
  const md = await pickClearDay(site);
  site.autoClear = true;
  if (md !== site.md) {
    site.md = md;
    if (state.mine.includes(site)) persist();
  }
  if (state.openId === site.id) {
    if (!el.viewer.hidden) viewer.open(site, { tab: viewer.tab || 'compare' });
    renderSiteCard(site);
  }
  if (state.mode === 'watch') renderPanel();
}

/* ---------- place card (search result or empty click) ---------- */

function showPlace(p) {
  hidePicker();
  if (mobile()) { panelSheet.set('min', { silent: true }); sheetVar(); }
  state.place = p;
  globe?.setPlace(p);
  const date = daysAgoIso(1);
  const img = h('img', { alt: 'Yesterday from orbit', src: snapshot({ lat: p.lat, lng: p.lng, date, spanKm: 120, w: 400, h: 220, layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor' }) });
  const media = h('div', { class: 'pc-media' }, img, h('span', { class: 'pc-tag mono' }, 'YESTERDAY · NOAA-20 VIIRS'));
  img.addEventListener('error', () => media.classList.add('broken'));
  const near = state.events
    .map((e) => ({ e, d: Math.hypot(e.lat - p.lat, (e.lng - p.lng) * Math.cos((p.lat * Math.PI) / 180)) }))
    .filter((x) => x.d < 4).sort((a, b) => a.d - b.d).slice(0, 3);
  clear(el.place).append(
    h('button', { class: 'icon-btn pc-close', 'aria-label': 'Close', onclick: hidePlace }, icon('close')),
    media,
    h('div', { class: 'pc-body' },
      h('div', { class: 'pc-name' }, p.name || 'Selected point'),
      h('div', { class: 'coord mono' }, fmtCoord(p.lat, p.lng)),
      near.length ? h('div', { class: 'pc-near' },
        h('div', { class: 'sec-t mono' }, 'Live events nearby'),
        near.map(({ e }) => h('button', { class: 'pc-ev', onclick: () => selectEvent(e.id) }, h('span', { class: 'fi-dot', style: { background: cat(e.catId).color } }), h('span', {}, e.title), h('span', { class: 'mono dim' }, relTime(e.last))))
      ) : null,
      h('div', { class: 'pc-actions' },
        h('button', { class: 'btn primary', onclick: () => addMine({ name: p.name || `Point ${fmtCoord(p.lat, p.lng)}`, region: p.region || 'A place you chose', lat: p.lat, lng: p.lng, spanKm: 120, md: '07-15', story: 'A place you chose to watch. Step through the years to see how it has changed since 2001. If clouds get in the way, try another day of the year.' }) }, icon('eye'), 'Watch over time'),
        h('button', { class: 'btn', onclick: () => globe?.flyTo(p.lng, p.lat, 9) }, icon('target'), 'Zoom in')
      )
    )
  );
  el.place.hidden = false;
  updatePadding();
}

function hidePlace() {
  clearInterval(satTimer);
  state.place = null;
  el.place.hidden = true;
  globe?.setPlace(null);
}

/* ---------- picker for overlapping pins ---------- */

function showPicker(ids, pt) {
  hidePlace();
  const list = ids.map((id) => state.events.find((e) => e.id === id)).filter(Boolean).slice(0, 8);
  clear(el.picker).append(
    h('div', { class: 'sec-t mono' }, `${list.length} events here`),
    ...list.map((e) => h('button', { class: 'pc-ev', onclick: () => selectEvent(e.id) }, h('span', { class: 'fi-dot', style: { background: cat(e.catId).color } }), h('span', {}, e.title), h('span', { class: 'mono dim' }, relTime(e.last))))
  );
  el.picker.hidden = false;
  const w = 300;
  el.picker.style.left = `${Math.max(12, Math.min(window.innerWidth - w - 12, pt.x - w / 2))}px`;
  el.picker.style.top = `${Math.max(70, Math.min(window.innerHeight - 260, pt.y + 14))}px`;
}
function hidePicker() { el.picker.hidden = true; }

/* ---------- search ---------- */

let searchSeq = 0;
let searchTimer = null;
el.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = el.search.value.trim();
  if (q.length < 2) return hideResults();
  renderResults(q, localMatches(q), null);
  searchTimer = setTimeout(() => geocode(q), 280);
});
el.search.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') { el.search.value = ''; hideResults(); el.search.blur(); }
  if (ev.key === 'Enter') el.results.querySelector('button')?.click();
});
document.addEventListener('pointerdown', (ev) => { if (!ev.target.closest('.search')) hideResults(); });

function localMatches(q) {
  const s = q.toLowerCase();
  const coord = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  const out = [];
  if (coord) {
    const lat = Number(coord[1]), lng = Number(coord[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) out.push({ kind: 'coord', title: fmtCoord(lat, lng), sub: 'Coordinates', lat, lng });
  }
  allSites().filter((x) => x.name.toLowerCase().includes(s) || x.region.toLowerCase().includes(s)).slice(0, 3)
    .forEach((x) => out.push({ kind: 'site', id: x.id, title: x.name, sub: `Watch · ${(THEMES[x.theme] || THEMES.mine).label}` }));
  state.events.filter((e) => e.title.toLowerCase().includes(s)).slice(0, 4)
    .forEach((e) => out.push({ kind: 'event', id: e.id, title: e.title, sub: `Live · ${cat(e.catId).label} · ${relTime(e.last)}`, color: cat(e.catId).color }));
  return out;
}

async function geocode(q) {
  const seq = ++searchSeq;
  try {
    const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&lang=en`);
    const json = await res.json();
    if (seq !== searchSeq) return;
    const places = (json.features || []).map((f) => {
      const p = f.properties || {};
      const [lng, lat] = f.geometry.coordinates;
      const region = [p.state, p.country].filter(Boolean).join(', ');
      return { kind: 'place', title: p.name || p.city || q, sub: region || p.type || 'Place', region, lat, lng, extent: p.extent };
    });
    renderResults(q, localMatches(q), places);
  } catch {
    if (seq === searchSeq) renderResults(q, localMatches(q), []);
  }
}

function renderResults(q, local, places) {
  const items = [...local, ...(places || [])];
  clear(el.results);
  if (!items.length && places) el.results.append(h('div', { class: 'res-empty' }, 'No matches. Try a city, region or “lat, lng”.'));
  items.forEach((r) => el.results.append(h('button', { class: 'res', onclick: () => pickResult(r) },
    h('span', { class: `res-ic ${r.kind}`, style: r.color ? { background: r.color } : {} }),
    h('span', { class: 'res-body' }, h('span', { class: 'res-t' }, r.title), h('span', { class: 'res-s' }, r.sub))
  )));
  if (!places) el.results.append(h('div', { class: 'res-empty mono' }, 'Searching places…'));
  el.results.hidden = false;
}
function hideResults() { el.results.hidden = true; }

function pickResult(r) {
  hideResults();
  el.search.value = '';
  el.search.blur();
  document.body.classList.remove('search-open');
  if (r.kind === 'event') return selectEvent(r.id);
  if (r.kind === 'site') return focusSite(r.id);
  let zoom = 8;
  if (r.extent) { const span = Math.max(Math.abs(r.extent[2] - r.extent[0]), Math.abs(r.extent[1] - r.extent[3])); zoom = Math.max(3, Math.min(11, 9 - Math.log2(Math.max(0.05, span)))); }
  globe?.flyTo(r.lng, r.lat, zoom);
  showPlace({ lng: r.lng, lat: r.lat, name: r.kind === 'coord' ? null : r.title, region: r.region });
}

/* ---------- layers popover ---------- */

function renderLayers() {
  clear(el.layers).append(
    h('div', { class: 'lp-head' }, h('span', { class: 'sec-t mono' }, 'The planet’s surface'), h('button', { class: 'icon-btn sm', 'aria-label': 'Close layers', onclick: () => toggleLayers(false) }, icon('close'))),
    h('div', { class: 'lp-bases' }, BASES.map((b) => h('button', { class: `lp-base ${b.id}${state.base === b.id ? ' on' : ''}`, 'aria-pressed': String(state.base === b.id), onclick: () => { state.base = b.id; globe?.setBase(b.id); persist(); renderLayers(); } },
      h('span', { class: 'lp-swatch' }), h('span', { class: 'lp-t' }, b.label), h('span', { class: 'lp-d' }, b.detail)))),
    h('div', { class: 'sec-t mono lp-sub' }, 'Signals'),
    ...OVERLAYS.map((o) => {
      const on = state.overlays.has(o.id);
      return h('button', { class: `lp-row${on ? ' on' : ''}`, role: 'switch', 'aria-checked': String(on), onclick: () => { on ? state.overlays.delete(o.id) : state.overlays.add(o.id); globe?.setOverlay(o.id, !on); persist(); renderLayers(); } },
        h('span', {}, h('span', { class: 'lp-t' }, o.label), h('span', { class: 'lp-d' }, o.detail)),
        h('span', { class: 'switch' }, h('i'))
      );
    }),
    h('p', { class: 'fine' }, 'All imagery is free and public: NASA GIBS and Esri. Daily NASA layers can have clouds or gaps. ', h('button', { class: 'text-link', onclick: openAbout }, 'About PlanET'))
  );
}
function toggleLayers(force) {
  const open = force ?? el.layers.hidden;
  el.layers.hidden = !open;
  $('#layers-btn').setAttribute('aria-expanded', String(open));
  if (open) renderLayers();
}

/* ---------- address bar ---------- */

function writeHash() {
  let hash = `#${state.mode}`;
  if (state.mode === 'live' && state.selectedId) hash += `/e/${encodeURIComponent(state.selectedId)}`;
  if (state.mode === 'watch' && state.openId) {
    const s = allSites().find((x) => x.id === state.openId);
    if (s && s.custom) hash += `/p/${s.lat.toFixed(3)},${s.lng.toFixed(3)},${Math.round(s.spanKm)},${s.md}/${encodeURIComponent(s.name.slice(0, 80))}`;
    else if (s) hash += `/s/${encodeURIComponent(state.openId)}`;
  }
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

function readHash() {
  const [mode, kind, id, name] = location.hash.replace(/^#/, '').split('/');
  return { mode: mode === 'watch' ? 'watch' : 'live', kind, id: id ? decodeURIComponent(id) : null, name: name ? decodeURIComponent(name) : '' };
}

function share() {
  writeHash();
  const url = location.href;
  if (navigator.share && mobile()) navigator.share({ title: 'PlanET', url }).catch(() => {});
  else navigator.clipboard?.writeText(url).then(() => toast('Link copied.'), () => toast(url));
}

/* ---------- small things ---------- */

let toastTimer = null;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.classList.remove('show'); }, 3200);
}

function tickClock() {
  const d = new Date();
  el.clock.textContent = `${d.toISOString().slice(11, 19)} UTC`;
}

let arrival = Promise.resolve();
async function intro() {
  if (saved.intro) { el.intro.remove(); arrival.then(() => setTimeout(showHint, 1800)); return; }
  el.intro.hidden = true;
  await arrival;
  el.intro.hidden = false;
  document.body.classList.add('intro-on');
  const enter = () => {
    el.intro.classList.add('leaving');
    document.body.classList.remove('intro-on');
    persist();
    setTimeout(() => el.intro.remove(), 900);
  };
  $('#intro-enter').addEventListener('click', () => { enter(); setTimeout(showHint, 1200); });
  $('#intro-wow').addEventListener('click', () => {
    enter();
    saved.hinted = true;
    focusSite('aral');
    setTimeout(() => openViewer('timelapse', true), 1600);
  });
  el.intro.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === 'Escape') enter(); });
  $('#intro-enter').focus();
}

/* ---------- hover tooltip (desktop) ---------- */

function showTip(id, pt) {
  if (!id || mobile() || state.mode !== 'live') { el.tip.hidden = true; return; }
  const e = state.events.find((x) => x.id === id);
  if (!e) { el.tip.hidden = true; return; }
  const c = cat(e.catId);
  clear(el.tip).append(h('span', { class: 'fi-dot', style: { background: c.color } }), h('span', { class: 'tip-t' }, e.title), h('span', { class: 'mono dim' }, relTime(e.last)));
  el.tip.hidden = false;
  el.tip.style.left = `${pt.x + 16}px`;
  el.tip.style.top = `${pt.y - 12}px`;
}

/* ---------- about ---------- */

function openAbout() {
  toggleLayers(false);
  el.about.hidden = false;
  el.about.querySelector('.about-close')?.focus();
}
function closeAbout() { el.about.hidden = true; }

/* ---------- first-visit hint ---------- */

function showHint() {
  if (saved.hinted) return;
  const text = mobile() ? 'Tap a glowing dot to open its story, or pull the bar up for the list' : 'Tap a glowing dot to open its story. Try Watch for 25 years of change.';
  clear(el.hint).append(h('span', { class: 'live-dot' }), h('span', {}, text), h('button', { class: 'hint-x', 'aria-label': 'Dismiss hint', onclick: hideHint }, icon('close', 'ic sm')));
  el.hint.hidden = false;
  setTimeout(hideHint, 9000);
}
function hideHint() {
  if (el.hint.hidden) return;
  el.hint.hidden = true;
  saved.hinted = true;
  try { const d = load(); d.hinted = true; localStorage.setItem(STORE_KEY, JSON.stringify({ ...d, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}'), hinted: true })); } catch { /* ignore */ }
}

/* ---------- wiring ---------- */

el.modeBtns.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('#layers-btn').addEventListener('click', () => toggleLayers());
$('#search-toggle').addEventListener('click', () => { document.body.classList.toggle('search-open'); if (document.body.classList.contains('search-open')) el.search.focus(); });
$('#collapse').addEventListener('click', () => {
  el.panel.classList.toggle('collapsed');
  $('#collapse').setAttribute('aria-expanded', String(!el.panel.classList.contains('collapsed')));
  updatePadding();
});
el.peek.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); panelSheet.set('half'); } });
$('#sheet-grab').addEventListener('click', () => panelSheet.set('min'));
$('#zoom-in').addEventListener('click', () => globe?.zoomBy(1));
$('#zoom-out').addEventListener('click', () => globe?.zoomBy(-1));
$('#home').addEventListener('click', () => { closeBrief(); closeSite(); hidePlace(); globe?.home(); });
window.addEventListener('resize', sheetVar);
$('#about-btn')?.addEventListener('click', openAbout);
el.about.addEventListener('click', (ev) => { if (ev.target === el.about || ev.target.closest('.about-close')) closeAbout(); });
el.about.querySelector('[data-go=aral]')?.addEventListener('click', () => { closeAbout(); focusSite('aral'); });
$('.brand').addEventListener('click', (ev) => { ev.preventDefault(); closeBrief(); closeSite(); hidePlace(); globe?.home(); });
document.addEventListener('keydown', (ev) => {
  if (ev.target.matches('input, select, textarea')) return;
  if (ev.key === 'Escape') { if (!el.about.hidden) closeAbout(); else if (!el.layers.hidden) toggleLayers(false); else if (!el.picker.hidden) hidePicker(); else if (!el.place.hidden) hidePlace(); else if (!el.brief.hidden) closeBrief(); else if (!el.viewer.hidden) closeViewer(); else if (!el.sitecard.hidden) closeSite(); }
  if (ev.key === '/') { ev.preventDefault(); el.search.focus(); }
  if (ev.key === 'l' || ev.key === 'L') setMode('live');
  if (ev.key === 'w' || ev.key === 'W') setMode('watch');
});
window.addEventListener('resize', updatePadding);
// Back/forward and pasted links: follow the address bar.
window.addEventListener('hashchange', () => {
  const r = readHash();
  if (r.mode === 'live') {
    if (r.kind === 'e' && r.id && r.id !== state.selectedId) selectEvent(r.id, { write: false });
    else if (!r.id) { setMode('live', { silent: true }); if (state.selectedId) closeBrief({ keepHash: true }); }
  } else if (r.kind === 's' && r.id && r.id !== state.openId) focusSite(r.id, { write: false });
  else if (!r.id && state.mode !== 'watch') setMode('watch', { silent: true });
});

/* ---------- boot ---------- */

async function boot() {
  tickClock();
  setInterval(tickClock, 1000);
  const route = readHash();
  document.body.dataset.mode = state.mode;
  setMode(route.mode, { silent: true });
  globe?.setBase(state.base);
  OVERLAYS.forEach((o) => globe?.setOverlay(o.id, state.overlays.has(o.id)));
  globe?.setSites(allSites());
  updatePadding();
  if (globe && !(route.kind && route.id)) {
    arrival = runArrival({
      globe,
      telemetry: () => ({ events: state.loading ? 0 : filterEvents(state.events, { windowId: state.windowId, catId: null }).length, sat: globe.fleet?.find((f) => f.now)?.now ? { name: globe.fleet.find((f) => f.now).name, ...globe.fleet.find((f) => f.now).now } : null }),
      headline: () => {
        const n = state.loading ? 0 : filterEvents(state.events, { windowId: state.windowId, catId: null }).length;
        const when = { 2: 'in the last 48 hours', 7: 'in the last 7 days', 30: 'in the last 30 days', all: 'right now' }[state.windowId] || 'right now';
        return n ? `${n} events ${state.windowId === 'all' ? 'are unfolding on Earth' : 'have unfolded on Earth'} ${when}.` : 'Earth, live from orbit.';
      }
    });
  }

  sheetVar();
  intro();
  if (route.mode === 'watch' && route.kind === 'p' && route.id) {
    const [lat, lng, span, md] = route.id.split(',');
    if (Number.isFinite(+lat) && Number.isFinite(+lng) && /^\d\d-\d\d$/.test(md || '')) {
      const site = { ...MINE_DEFAULTS, custom: false, id: `shared-${lat},${lng}`, name: route.name || `Point ${fmtCoord(+lat, +lng)}`, region: 'A place someone shared with you', lat: +lat, lng: +lng, spanKm: Math.max(20, Math.min(600, +span || 120)), md, story: 'Someone shared this place with you. Step through the years to see how it has changed since 2001.' };
      shared.push(site);
      autoClear(site);
      globe?.setSites(allSites());
      route.kind = 's'; route.id = site.id;
    }
  }
  if (route.mode === 'watch' && route.kind === 's' && route.id) globe ? globe.ready.then(() => focusSite(route.id, { write: false })) : focusSite(route.id, { write: false });

  const res = await loadEvents();
  Object.assign(state, { events: res.events, loading: false, loadError: res.error || null, cached: res.cached, loadedAt: res.at });
  // A quiet month should not look like an empty planet: widen to every open event.
  if (filterEvents(res.events, { windowId: state.windowId, catId: null }).length < 8) state.windowId = 'all';
  syncEvents();
  renderPanel();
  renderTicker(el.ticker, res.events, (id) => selectEvent(id));
  if (res.cached) toast('Offline: showing the last events PlanET saw.');
  else if (res.error) toast('NASA EONET did not answer. Watch mode still works.');
  if (route.mode === 'live' && route.kind === 'e' && route.id) selectEvent(route.id, { write: false });

  // Refresh the newsroom every 10 minutes.
  setInterval(async () => {
    const r = await loadEvents();
    if (!r.error) {
      Object.assign(state, { events: r.events, cached: false, loadError: null, loadedAt: r.at });
      syncEvents();
      if (state.mode === 'live') renderPanel();
      renderTicker(el.ticker, r.events, (id) => selectEvent(id));
    }
  }, 600000);
}

boot();
