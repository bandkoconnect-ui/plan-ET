// The globe: MapLibre GL in globe projection. Owns every map layer and turns clicks into
// plain callbacks, so the rest of the app never touches MapLibre directly.

import { BASES, OVERLAYS, gibsTiles, cat } from './data.js?v=13';
import { THEMES } from './sites.js?v=13';
import { nightGeoJSON } from './sun.js?v=13';

const ESRI_IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_LABELS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const EMPTY = { type: 'FeatureCollection', features: [] };
const RECENT_MS = 2 * 86400000;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Globe {
  constructor(container, handlers = {}) {
    this.h = handlers;
    this.mode = 'live';
    this.base = 'mosaic';
    this.overlays = new Set(OVERLAYS.filter((o) => o.on).map((o) => o.id));
    this.spinning = false;
    this.selected = null;
    this.failed = new Set();

    const tzLng = Math.max(-150, Math.min(150, -new Date().getTimezoneOffset() / 4));
    this.homeView = { center: [tzLng, 18], zoom: this.fitZoom() };

    this.map = new maplibregl.Map({
      container,
      style: this.style(),
      center: this.homeView.center,
      zoom: this.homeView.zoom,
      minZoom: 0.6,
      maxZoom: 16,
      attributionControl: false,
      renderWorldCopies: false,
      fadeDuration: 150
    });
    this.map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    // Start with the credits folded into the (i) button; tap it to read them.
    this.map.once('load', () => container.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
    this.ready = new Promise((resolve) => this.map.once('load', resolve));
    this.ready.then(() => this.onLoad());
  }

  fitZoom() {
    const w = Math.min(window.innerWidth, window.innerHeight * 1.4);
    return w < 520 ? 1.05 : w < 900 ? 1.3 : 1.75;
  }

  style() {
    return {
      version: 8,
      projection: { type: 'globe' },
      sources: {
        mosaic: { type: 'raster', tiles: [ESRI_IMAGERY], tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' }
      },
      layers: [
        { id: 'space', type: 'background', paint: { 'background-color': '#03050A' } },
        { id: 'base-mosaic', type: 'raster', source: 'mosaic', paint: { 'raster-saturation': -0.08, 'raster-contrast': 0.06, 'raster-fade-duration': 200 } }
      ],
      sky: {
        'sky-color': '#03050A',
        'horizon-color': '#1B6E8F',
        'fog-color': '#0A1A2A',
        'sky-horizon-blend': 0.6,
        'horizon-fog-blend': 0.7,
        'fog-ground-blend': 0.9,
        'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 4, 1, 7, 0]
      }
    };
  }

  onLoad() {
    const m = this.map;
    try { m.setProjection({ type: 'globe' }); } catch { /* older engines stay flat */ }

    // Night side, place names, then data layers above.
    m.addSource('night', { type: 'geojson', data: nightGeoJSON() });
    m.addLayer({ id: 'night-shade', type: 'fill', source: 'night', paint: { 'fill-color': '#000814', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.45, 3, 0.3, 4.5, 0], 'fill-antialias': false } });
    m.addSource('labels', { type: 'raster', tiles: [ESRI_LABELS], tileSize: 256, maxzoom: 19 });
    m.addLayer({ id: 'labels', type: 'raster', source: 'labels', paint: { 'raster-opacity': 0.8 } });

    // Watch sites
    m.addSource('sites', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'site-halo', type: 'circle', source: 'sites', paint: { 'circle-radius': 16, 'circle-color': ['get', 'color'], 'circle-opacity': 0.14, 'circle-blur': 0.6 } });
    m.addLayer({ id: 'site-ring', type: 'circle', source: 'sites', paint: { 'circle-radius': 8, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 1.6 } });
    m.addLayer({ id: 'site-dot', type: 'circle', source: 'sites', paint: { 'circle-radius': 2.6, 'circle-color': ['get', 'color'] } });

    // Selected event track
    m.addSource('track', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'track-line', type: 'line', source: 'track', filter: ['==', '$type', 'LineString'], paint: { 'line-color': ['get', 'color'], 'line-width': 1.6, 'line-opacity': 0.85, 'line-dasharray': [2, 1.5] } });
    m.addLayer({ id: 'track-pts', type: 'circle', source: 'track', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 2.4, 'circle-color': ['get', 'color'], 'circle-opacity': 0.8 } });

    // Live events
    m.addSource('events', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'ev-glow', type: 'circle', source: 'events', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 7, 6, 14], 'circle-color': ['get', 'color'], 'circle-opacity': 0.22, 'circle-blur': 0.8 } });
    m.addLayer({ id: 'ev-pulse', type: 'circle', source: 'events', filter: ['==', ['get', 'recent'], 1], paint: { 'circle-radius': 6, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 1.2, 'circle-stroke-opacity': 0.5 } });
    m.addLayer({ id: 'ev-dot', type: 'circle', source: 'events', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, ['case', ['==', ['get', 'recent'], 1], 3.6, 2.4], 6, ['case', ['==', ['get', 'recent'], 1], 6.5, 4.5]], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#03050A', 'circle-stroke-width': 0.8 } });
    m.addLayer({ id: 'ev-sel', type: 'circle', source: 'events', filter: ['==', ['get', 'id'], ''], paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 1.5 } });

    // Searched / clicked place
    m.addSource('place', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'place-ring', type: 'circle', source: 'place', paint: { 'circle-radius': 11, 'circle-color': 'rgba(92,225,230,0.12)', 'circle-stroke-color': '#5CE1E6', 'circle-stroke-width': 1.5 } });
    m.addLayer({ id: 'place-dot', type: 'circle', source: 'place', paint: { 'circle-radius': 2.5, 'circle-color': '#5CE1E6' } });

    this.applyOverlays();
    this.bind();
    this.animate();
    setInterval(() => m.getSource('night')?.setData(nightGeoJSON()), 60000);
  }

  bind() {
    const m = this.map;
    const stop = () => { if (this.spinning) { this.spinning = false; this.h.onSpinStop?.(); } };
    ['mousedown', 'touchstart', 'wheel', 'dragstart'].forEach((ev) => m.on(ev, stop));

    const hitLayers = () => (this.mode === 'live' ? ['ev-dot', 'ev-glow'] : ['site-ring', 'site-dot', 'site-halo']);
    m.on('mousemove', (e) => {
      const hits = m.queryRenderedFeatures(e.point, { layers: hitLayers() });
      m.getCanvas().style.cursor = hits.length ? 'pointer' : '';
      this.h.onMove?.(e.lngLat);
      this.h.onHover?.(hits.length ? hits[0].properties.id : null, e.point);
    });
    m.getCanvas().addEventListener('mouseleave', () => this.h.onHover?.(null));
    m.on('click', (e) => {
      const pad = 9;
      const box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
      const hits = m.queryRenderedFeatures(box, { layers: hitLayers() });
      const ids = [...new Set(hits.map((f) => f.properties.id))];
      if (this.mode === 'live') {
        if (ids.length === 1) this.h.onEvent?.(ids[0]);
        else if (ids.length > 1) this.h.onMany?.(ids, e.point);
        else this.h.onEmpty?.(e.lngLat);
      } else if (ids.length) this.h.onSite?.(ids[0]);
      else this.h.onEmpty?.(e.lngLat);
    });
    m.on('error', (e) => {
      const id = e?.sourceId;
      if (id && !this.failed.has(id) && id !== 'mosaic') { this.failed.add(id); this.h.onTileError?.(id); }
    });
  }

  animate() {
    const tick = (now) => {
      const m = this.map;
      if (this.spinning && !m.isMoving()) {
        const c = m.getCenter();
        m.jumpTo({ center: [c.lng - 0.035, c.lat] });
      }
      if (this.mode === 'live' && !reducedMotion() && m.getLayer('ev-pulse')) {
        const t = (now % 2400) / 2400;
        m.setPaintProperty('ev-pulse', 'circle-radius', 5 + t * 20);
        m.setPaintProperty('ev-pulse', 'circle-stroke-opacity', 0.6 * (1 - t));
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ---------- data ---------- */

  setEvents(events) {
    const now = Date.now();
    this.ready.then(() => this.map.getSource('events').setData({
      type: 'FeatureCollection',
      features: events.map((e) => ({
        type: 'Feature',
        properties: { id: e.id, color: cat(e.catId).color, recent: now - new Date(e.last).getTime() < RECENT_MS ? 1 : 0 },
        geometry: { type: 'Point', coordinates: [e.lng, e.lat] }
      }))
    }));
  }

  setSites(sites) {
    this.ready.then(() => this.map.getSource('sites').setData({
      type: 'FeatureCollection',
      features: sites.map((s) => ({ type: 'Feature', properties: { id: s.id, color: (THEMES[s.theme] || THEMES.mine).color }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } }))
    }));
  }

  select(e) {
    this.selected = e ? e.id : null;
    this.ready.then(() => {
      this.map.setFilter('ev-sel', ['==', ['get', 'id'], e ? e.id : '']);
      const color = e ? cat(e.catId).color : '#fff';
      const feats = [];
      if (e && e.track.length > 1) {
        feats.push({ type: 'Feature', properties: { color }, geometry: { type: 'LineString', coordinates: e.track.map((p) => p.c) } });
        e.track.forEach((p) => feats.push({ type: 'Feature', properties: { color }, geometry: { type: 'Point', coordinates: p.c } }));
      }
      this.map.getSource('track').setData({ type: 'FeatureCollection', features: feats });
    });
  }

  setPlace(p) {
    this.ready.then(() => this.map.getSource('place').setData(p ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } }] } : EMPTY));
  }

  setMode(mode) {
    this.mode = mode;
    this.ready.then(() => {
      const live = mode === 'live';
      ['ev-glow', 'ev-pulse', 'ev-dot', 'ev-sel', 'track-line', 'track-pts'].forEach((id) => this.map.setLayoutProperty(id, 'visibility', live ? 'visible' : 'none'));
      ['site-halo', 'site-ring', 'site-dot'].forEach((id) => this.map.setLayoutProperty(id, 'visibility', live ? 'none' : 'visible'));
    });
  }

  /* ---------- imagery ---------- */

  ensureGibs(def, beforeId) {
    const m = this.map;
    const layerId = `gibs-${def.id}`;
    if (!m.getSource(layerId)) {
      m.addSource(layerId, { type: 'raster', tiles: [gibsTiles(def.gibs, def.time ? def.time() : null, { png: !!def.opacity || def.id === 'night' })], tileSize: 256, attribution: 'NASA GIBS' });
      m.addLayer({ id: layerId, type: 'raster', source: layerId, paint: { 'raster-opacity': def.opacity ?? 1, 'raster-fade-duration': 250 } }, beforeId);
    }
    return layerId;
  }

  setBase(id) {
    this.base = id;
    this.ready.then(() => {
      const m = this.map;
      for (const b of BASES) {
        if (b.id === 'mosaic') m.setLayoutProperty('base-mosaic', 'visibility', id === 'mosaic' || id === 'night' ? 'visible' : 'none');
        else if (b.id === id) m.setLayoutProperty(this.ensureGibs(b, 'night-shade'), 'visibility', 'visible');
        else if (m.getLayer(`gibs-${b.id}`)) m.setLayoutProperty(`gibs-${b.id}`, 'visibility', 'none');
      }
      // Night lights read best over a dark planet: dim the mosaic under them.
      m.setPaintProperty('base-mosaic', 'raster-brightness-max', id === 'night' ? 0.12 : 1);
      if (m.getLayer('gibs-night')) m.setPaintProperty('gibs-night', 'raster-opacity', 1);
      this.applyOverlays();
    });
  }

  setOverlay(id, on) {
    on ? this.overlays.add(id) : this.overlays.delete(id);
    this.ready.then(() => this.applyOverlays());
  }

  applyOverlays() {
    const m = this.map;
    for (const o of OVERLAYS) {
      const on = this.overlays.has(o.id);
      if (o.id === 'night-shade') m.setLayoutProperty('night-shade', 'visibility', on && this.base !== 'night' ? 'visible' : 'none');
      else if (o.id === 'labels') m.setLayoutProperty('labels', 'visibility', on ? 'visible' : 'none');
      else if (on) m.setLayoutProperty(this.ensureGibs(o, 'labels'), 'visibility', 'visible');
      else if (m.getLayer(`gibs-${o.id}`)) m.setLayoutProperty(`gibs-${o.id}`, 'visibility', 'none');
    }
  }

  /* ---------- camera ---------- */

  setPadding(p) {
    const old = this.padding;
    this.padding = p;
    if (old && JSON.stringify(old) === JSON.stringify(p)) return;
    this.ready.then(() => { if (!this.map.isMoving()) this.map.easeTo({ padding: p, duration: 450 }); });
  }

  flyTo(lng, lat, zoom = 5) {
    this.spinning = false;
    this.map.flyTo({ center: [lng, lat], zoom, padding: this.padding || {}, speed: 0.9, curve: 1.5, essential: true });
  }

  home() {
    this.map.flyTo({ center: this.map.getCenter(), zoom: this.fitZoom(), padding: this.padding || {}, pitch: 0, bearing: 0, speed: 0.8, essential: true });
  }

  zoomBy(d) { this.map.easeTo({ zoom: this.map.getZoom() + d, duration: 300 }); }

  startSpin() { if (!reducedMotion()) this.spinning = true; }
}
