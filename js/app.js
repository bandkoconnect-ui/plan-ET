// PlanET: boots the globe, owns the app state and wires the two modes together.
// Every way of choosing something (pin, list, search, link, ticker) goes through
// selectEvent / openSite, so the globe, panels and address bar always agree.

import { h, clear, icon, $ } from './dom.js';
import { loadEvents, cat, relTime, fmtCoord, snapshot, spanFor, daysAgoIso, BASES, OVERLAYS } from './data.js';
import { SITES, THEMES } from './sites.js';
import { Globe } from './globe.js';
import { renderLivePanel, renderBrief, renderTicker, filterEvents } from './live.js';
import { renderWatchPanel, Viewer } from './watch.js';

const STORE_KEY = 'planet-v1';
const load = () => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); } catch { return {}; } };
const saved = load();
const persist = () => {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ mine: state.mine, intro: true, base: state.base, overlays: [...state.overlays] })); } catch { /* private mode */ }
};

const state = {
  mode: 'live',
  events: [], loading: true, loadError: null, cached: false, loadedAt: null,
  windowId: '7', catId: null, selectedId: null,
  theme: 'all', openId: null,
  mine: Array.isArray(saved.mine) ? saved.mine : [],
  base: saved.base || 'mosaic',
  overlays: new Set(saved.overlays || OVERLAYS.filter((o) => o.on).map((o) => o.id)),
  place: null
};
const allSites = () => [...SITES, ...state.mine];
const mobile = () => window.matchMedia('(max-width: 760px)').matches;

/* ---------- elements ---------- */

const el = {
  panel: $('#panel'), panelBody: $('#panel-body'), brief: $('#brief'), viewer: $('#viewer'), ticker: $('#ticker'),
  layers: $('#layers'), search: $('#search'), results: $('#results'), clock: $('#clock'), coords: $('#coords'),
  place: $('#place'), picker: $('#picker'), toast: $('#toast'), intro: $('#intro'), modeBtns: [...document.querySelectorAll('[data-mode]')]
};

/* ---------- globe ---------- */

if (!window.maplibregl) {
  document.body.classList.add('no-gl');
  $('#globe').append(h('div', { class: 'gl-fail' }, 'The 3D globe could not load. Check your connection and refresh.'));
}

const globe = window.maplibregl ? new Globe($('#globe'), {
  onEvent: (id) => selectEvent(id),
  onMany: (ids, pt) => showPicker(ids, pt),
  onSite: (id) => openSite(id),
  onEmpty: (ll) => showPlace({ lng: ll.lng, lat: ll.lat, name: null }),
  onMove: (ll) => { el.coords.textContent = fmtCoord(ll.lat, ll.lng); },
  onTileError: (id) => {
    const def = [...BASES, ...OVERLAYS].find((d) => `gibs-${d.id}` === id);
    if (def) toast(`${def.label}: NASA has no imagery for this layer right now.`);
  }
}) : null;

/* ---------- padding so the camera frames things beside the panels ---------- */

function updatePadding() {
  if (!globe) return;
  if (mobile()) {
    globe.setPadding({ top: 60, bottom: Math.round(window.innerHeight * 0.42), left: 0, right: 0 });
    return;
  }
  const left = el.panel.classList.contains('collapsed') ? 0 : el.panel.offsetWidth + 24;
  const right = !el.brief.hidden ? el.brief.offsetWidth + 24 : !el.viewer.hidden ? el.viewer.offsetWidth + 24 : 0;
  globe.setPadding({ top: 70, bottom: 60, left, right });
}

/* ---------- rendering ---------- */

const liveActions = {
  setWindow: (id) => { state.windowId = id; renderPanel(); syncEvents(); },
  setCat: (id) => { state.catId = id; renderPanel(); syncEvents(); },
  selectEvent: (id) => selectEvent(id)
};
const watchActions = {
  setTheme: (t) => { state.theme = t; renderPanel(); },
  openSite: (id) => openSite(id)
};

function renderPanel() {
  el.panel.dataset.mode = state.mode;
  const scroll = el.panelBody.scrollTop;
  if (state.mode === 'live') renderLivePanel(el.panelBody, state, liveActions);
  else renderWatchPanel(el.panelBody, { ...state, sites: allSites() }, watchActions);
  el.panelBody.scrollTop = scroll;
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
    addMine({ name: e.title, region: `From a live ${c.short.toLowerCase()} event`, lat: e.lat, lng: e.lng, spanKm: Math.max(80, Math.min(400, spanFor(e.catId) * 2)), md: e.last.slice(5, 10), story: `You started watching this place from a live NASA event: “${e.title}”. Step through the years to see what this area looked like before, and come back to see what happens next.` });
  }
};

function selectEvent(id, { fly = true, write = true } = {}) {
  const e = state.events.find((x) => x.id === id);
  if (!e) return;
  if (state.mode !== 'live') setMode('live', { silent: true });
  state.selectedId = id;
  hidePlace(); hidePicker();
  el.brief.hidden = false;
  document.body.classList.add('has-brief');
  renderBrief(el.brief, e, briefActions);
  el.brief.querySelector('.brief-scroll')?.scrollTo(0, 0);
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
  closeSite: () => closeSite(),
  share: () => share(),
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

function openSite(id, { write = true } = {}) {
  const s = allSites().find((x) => x.id === id);
  if (!s) return;
  if (state.mode !== 'watch') setMode('watch', { silent: true });
  state.openId = id;
  hidePlace(); hidePicker();
  el.viewer.hidden = false;
  document.body.classList.add('has-viewer');
  viewer.open(s);
  renderPanel();
  updatePadding();
  globe?.flyTo(s.lng, s.lat, Math.max(4, Math.min(8.5, 10.6 - Math.log2(s.spanKm / 10))));
  if (write) writeHash();
}

function closeSite({ keepHash = false } = {}) {
  state.openId = null;
  viewer.close();
  el.viewer.hidden = true;
  document.body.classList.remove('has-viewer');
  if (state.mode === 'watch') renderPanel();
  updatePadding();
  if (!keepHash) writeHash();
}

function addMine(p) {
  const site = { id: `my-${Date.now().toString(36)}`, theme: 'mine', custom: true, firstYear: 2001, look: 'Changes in colour and shape between years: new fields, bare ground, water lines or city edges.', matters: 'The planet changes one place at a time. Watching a place you care about is how you notice.', ...p };
  state.mine.push(site);
  persist();
  globe?.setSites(allSites());
  state.theme = 'mine';
  setMode('watch', { silent: true });
  openSite(site.id);
  toast('Added to your places. It is saved in this browser.');
}

/* ---------- place card (search result or empty click) ---------- */

function showPlace(p) {
  hidePicker();
  state.place = p;
  globe?.setPlace(p);
  const date = daysAgoIso(1);
  const img = h('img', { alt: 'Yesterday from orbit', src: snapshot({ lat: p.lat, lng: p.lng, date, spanKm: 120, w: 400, h: 220, layer: 'VIIRS_SNPP_CorrectedReflectance_TrueColor' }) });
  const media = h('div', { class: 'pc-media' }, img, h('span', { class: 'pc-tag mono' }, 'YESTERDAY · NASA VIIRS'));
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
}

function hidePlace() {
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
  if (r.kind === 'site') return openSite(r.id);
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
    h('p', { class: 'fine' }, 'All imagery is free and public: NASA GIBS and Esri. Daily NASA layers can have clouds or gaps.')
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
  if (state.mode === 'watch' && state.openId && !state.openId.startsWith('my-')) hash += `/s/${encodeURIComponent(state.openId)}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

function readHash() {
  const [mode, kind, id] = location.hash.replace(/^#/, '').split('/');
  return { mode: mode === 'watch' ? 'watch' : 'live', kind, id: id ? decodeURIComponent(id) : null };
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

function intro() {
  if (saved.intro) { el.intro.remove(); return; }
  document.body.classList.add('intro-on');
  const enter = () => {
    el.intro.classList.add('leaving');
    document.body.classList.remove('intro-on');
    persist();
    setTimeout(() => el.intro.remove(), 900);
  };
  $('#intro-enter').addEventListener('click', enter);
  el.intro.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === 'Escape') enter(); });
  $('#intro-enter').focus();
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
$('#sheet-handle').addEventListener('click', () => el.panel.classList.toggle('expanded'));
$('#zoom-in').addEventListener('click', () => globe?.zoomBy(1));
$('#zoom-out').addEventListener('click', () => globe?.zoomBy(-1));
$('#home').addEventListener('click', () => { closeBrief(); closeSite(); hidePlace(); globe?.home(); });
$('.brand').addEventListener('click', (ev) => { ev.preventDefault(); closeBrief(); closeSite(); hidePlace(); globe?.home(); });
document.addEventListener('keydown', (ev) => {
  if (ev.target.matches('input, select, textarea')) return;
  if (ev.key === 'Escape') { if (!el.layers.hidden) toggleLayers(false); else if (!el.picker.hidden) hidePicker(); else if (!el.place.hidden) hidePlace(); else if (!el.brief.hidden) closeBrief(); else if (!el.viewer.hidden) closeSite(); }
  if (ev.key === '/') { ev.preventDefault(); el.search.focus(); }
  if (ev.key === 'l' || ev.key === 'L') setMode('live');
  if (ev.key === 'w' || ev.key === 'W') setMode('watch');
});
window.addEventListener('resize', updatePadding);

/* ---------- boot ---------- */

async function boot() {
  intro();
  tickClock();
  setInterval(tickClock, 1000);
  const route = readHash();
  document.body.dataset.mode = state.mode;
  setMode(route.mode, { silent: true });
  globe?.setBase(state.base);
  OVERLAYS.forEach((o) => globe?.setOverlay(o.id, state.overlays.has(o.id)));
  globe?.setSites(allSites());
  updatePadding();
  if (globe && !(route.kind && route.id)) globe.ready.then(() => globe.startSpin());

  if (route.mode === 'watch' && route.kind === 's' && route.id) openSite(route.id, { write: false });

  const res = await loadEvents();
  Object.assign(state, { events: res.events, loading: false, loadError: res.error || null, cached: res.cached, loadedAt: res.at });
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
