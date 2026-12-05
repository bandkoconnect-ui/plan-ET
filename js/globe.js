// The globe: MapLibre GL in globe projection. Owns every map layer and turns clicks into
// plain callbacks, so the rest of the app never touches MapLibre directly.

import { BASES, OVERLAYS, gibsTiles, cat } from './data.js?v=16';
import { THEMES } from './sites.js?v=16';
import { nightGeoJSON, subsolar } from './sun.js?v=16';
import { registerNight, nightTiles } from './night.js?v=16';
import { loadFleet, positionAt, groundTrack } from './satellites.js?v=16';

/** A colour pushed toward white, for the hot core of an event's light. */
function lighten(hex, k = 0.55) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c + (255 - c) * k));
  return `rgb(${ch.join(',')})`;
}

/** A soft three-armed swirl, drawn once, used for storms. */
function swirlImage(size = 96) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  for (let arm = 0; arm < 3; arm++) {
    g.save();
    g.rotate((arm * 2 * Math.PI) / 3);
    g.beginPath();
    for (let t = 0; t <= 1; t += 0.02) {
      const r = 6 + t * (size / 2 - 8);
      const a = t * 2.6;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 3.2;
    g.lineCap = 'round';
    g.shadowColor = 'rgba(255,255,255,0.8)';
    g.shadowBlur = 6;
    g.stroke();
    g.restore();
  }
  return g.getImageData(0, 0, size, size);
}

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
        { id: 'space', type: 'background', paint: { 'background-color': '#0B2235' } },
        { id: 'base-mosaic', type: 'raster', source: 'mosaic', paint: { 'raster-saturation': -0.08, 'raster-contrast': 0.06, 'raster-fade-duration': 200 } }
      ],
      sky: {
        'sky-color': '#03050A',
        'horizon-color': '#3CA6D8',
        'fog-color': '#0C2236',
        'sky-horizon-blend': 0.75,
        'horizon-fog-blend': 0.8,
        'fog-ground-blend': 0.9,
        'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 4, 1, 7, 0]
      }
    };
  }

  onLoad() {
    const m = this.map;
    try { m.setProjection({ type: 'globe' }); } catch { /* older engines stay flat */ }

    // Night side: real darkness and city lights where the Sun has set (night.js),
    // or a simple shaded polygon on browsers without OffscreenCanvas.
    this.realNight = registerNight(maplibregl);
    if (this.realNight) {
      m.addSource('night', { type: 'raster', tiles: nightTiles(), tileSize: 256, maxzoom: 7 });
      m.addLayer({ id: 'night-shade', type: 'raster', source: 'night', paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 0, 1, 4, 1, 6.5, 0.3], 'raster-fade-duration': 0 } });
    } else {
      m.addSource('night', { type: 'geojson', data: nightGeoJSON() });
      m.addLayer({ id: 'night-shade', type: 'fill', source: 'night', paint: { 'fill-color': '#000814', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.45, 3, 0.3, 4.5, 0], 'fill-antialias': false } });
    }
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
    m.addLayer({ id: 'ev-glow', type: 'circle', source: 'events', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, ['*', 9, ['get', 'size']], 6, ['*', 22, ['get', 'size']]], 'circle-color': ['get', 'color'], 'circle-opacity': 0.3, 'circle-blur': 1 } });
    m.addLayer({ id: 'ev-heat', type: 'circle', source: 'events', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, ['*', 4, ['get', 'size']], 6, ['*', 9, ['get', 'size']]], 'circle-color': ['get', 'color'], 'circle-opacity': 0.55, 'circle-blur': 0.7 } });
    m.addLayer({ id: 'ev-pulse', type: 'circle', source: 'events', filter: ['==', ['get', 'recent'], 1], paint: { 'circle-radius': 6, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 1.2, 'circle-stroke-opacity': 0.5 } });
    m.addLayer({ id: 'ev-dot', type: 'circle', source: 'events', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, ['case', ['==', ['get', 'recent'], 1], 2.6, 1.8], 6, ['case', ['==', ['get', 'recent'], 1], 5, 3.6]], 'circle-color': ['get', 'core'], 'circle-blur': 0.15 } });
    m.addImage('swirl', swirlImage(), { pixelRatio: 2 });
    m.addLayer({ id: 'ev-swirl', type: 'symbol', source: 'events', filter: ['==', ['get', 'storm'], 1], layout: { 'icon-image': 'swirl', 'icon-size': ['interpolate', ['linear'], ['zoom'], 0, 0.45, 5, 1.1], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map' }, paint: { 'icon-opacity': 0.75 } });
    m.addLayer({ id: 'ev-sel', type: 'circle', source: 'events', filter: ['==', ['get', 'id'], ''], paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 1.5 } });

    // Searched / clicked place
    m.addSource('place', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'place-ring', type: 'circle', source: 'place', paint: { 'circle-radius': 11, 'circle-color': 'rgba(92,225,230,0.12)', 'circle-stroke-color': '#5CE1E6', 'circle-stroke-width': 1.5 } });
    m.addLayer({ id: 'place-dot', type: 'circle', source: 'place', paint: { 'circle-radius': 2.5, 'circle-color': '#5CE1E6' } });

    // Satellites: ground tracks and live positions
    m.addSource('sat-tracks', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'sat-track-glow', type: 'line', source: 'sat-tracks', paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.12, 'line-blur': 3 } });
    m.addLayer({ id: 'sat-track', type: 'line', source: 'sat-tracks', paint: { 'line-color': ['get', 'color'], 'line-width': 1, 'line-opacity': 0.55, 'line-dasharray': [1, 2] } });
    this.satMarkers = new Map();
    this.fleet = [];
    loadFleet().then((fleet) => { this.fleet = fleet; this.updateSats(true); });

    this.applyOverlays();
    this.bind();
    this.animate();
    setInterval(() => {
      const src = m.getSource('night');
      if (!src) return;
      if (this.realNight) src.setTiles(nightTiles());
      else src.setData(nightGeoJSON());
    }, 120000);
    setInterval(() => this.updateSats(true), 60000);
    setInterval(() => this.updateSats(false), 1000);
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
        // Each light breathes at its own pace; fires flicker fast and unevenly.
        const T = now / 1000;
        const wave = ['+', 0.62, ['*', 0.22, ['sin', ['+', ['*', T, ['get', 'sp']], ['get', 'ph']]]], ['*', 0.16, ['sin', ['+', ['*', T, ['*', 2.7, ['get', 'sp']]], ['*', 1.7, ['get', 'ph']]]]]];
        if (!this.lastFlicker || now - this.lastFlicker > 60) {
          this.lastFlicker = now;
          m.setPaintProperty('ev-glow', 'circle-opacity', ['*', 0.42, wave]);
          m.setPaintProperty('ev-heat', 'circle-opacity', ['*', 0.85, wave]);
          m.setLayoutProperty('ev-swirl', 'icon-rotate', -((T * 24) % 360));
        }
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
        properties: {
          id: e.id,
          color: cat(e.catId).color,
          core: lighten(cat(e.catId).color),
          recent: now - new Date(e.last).getTime() < RECENT_MS ? 1 : 0,
          storm: e.catId === 'severeStorms' ? 1 : 0,
          size: e.catId === 'severeStorms' ? 1.5 : e.catId === 'volcanoes' ? 1.25 : e.catId === 'wildfires' ? 1 : 0.9,
          sp: e.catId === 'wildfires' ? 3.4 : e.catId === 'volcanoes' ? 1.3 : 0.8,
          ph: (parseInt(String(e.id).replace(/\D/g, '').slice(-4) || '0', 10) % 628) / 100
        },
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
      ['ev-glow', 'ev-heat', 'ev-pulse', 'ev-dot', 'ev-swirl', 'ev-sel', 'track-line', 'track-pts'].forEach((id) => this.map.setLayoutProperty(id, 'visibility', live ? 'visible' : 'none'));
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
      else if (o.id === 'sats') { ['sat-track-glow', 'sat-track'].forEach((id) => m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')); this.satMarkers?.forEach((mk) => { mk.getElement().style.display = on ? '' : 'none'; }); }
      else if (o.id === 'labels') m.setLayoutProperty('labels', 'visibility', on ? 'visible' : 'none');
      else if (on) m.setLayoutProperty(this.ensureGibs(o, 'labels'), 'visibility', 'visible');
      else if (m.getLayer(`gibs-${o.id}`)) m.setLayoutProperty(`gibs-${o.id}`, 'visibility', 'none');
    }
  }

  /* ---------- satellites ---------- */

  updateSats(withTracks) {
    if (!this.fleet.length || !this.map.getSource('sat-tracks')) return;
    const now = new Date();
    const on = this.overlays.has('sats');
    if (withTracks) {
      this.map.getSource('sat-tracks').setData({
        type: 'FeatureCollection',
        features: this.fleet.map((s) => ({ type: 'Feature', properties: { color: s.color }, geometry: { type: 'MultiLineString', coordinates: groundTrack(s, now) } }))
      });
    }
    for (const s of this.fleet) {
      const p = positionAt(s, now);
      if (!p) continue;
      s.now = p;
      let mk = this.satMarkers.get(s.id);
      if (!mk) {
        const el = document.createElement('button');
        el.className = 'sat-marker';
        el.style.setProperty('--c', s.color);
        el.setAttribute('aria-label', `${s.name} satellite`);
        const dot = document.createElement('span'); dot.className = 'sat-dot';
        const label = document.createElement('span'); label.className = 'sat-label'; label.textContent = s.name;
        el.append(dot, label);
        el.addEventListener('click', (ev) => { ev.stopPropagation(); this.h.onSatellite?.(s); });
        mk = new maplibregl.Marker({ element: el, anchor: 'left', offset: [-6, 0] }).setLngLat([p.lng, p.lat]).addTo(this.map);
        this.satMarkers.set(s.id, mk);
      }
      mk.setLngLat([p.lng, p.lat]);
      mk.getElement().style.display = on ? '' : 'none';
    }
  }

  /** Cinematic arrival: drift in from deep space and settle on the home view. */
  arrive({ duration = 5200 } = {}) {
    if (reducedMotion()) return;
    const m = this.map;
    const home = this.homeView;
    m.setMinZoom(0);
    // Start over the sunlit side, then swing round to home: the day/night line sweeps past.
    const sunLng = subsolar().lng;
    m.jumpTo({ center: [sunLng, home.center[1] - 10], zoom: 0, bearing: -25, pitch: 0 });
    // Wait for the first pictures of the planet (at most 2.5 s) so the flight starts on a lit Earth.
    let started = false;
    const go = () => { if (started) return; started = true; fly(); };
    m.once('idle', go);
    setTimeout(go, 2500);
    const fly = () => requestAnimationFrame(() => {
      m.flyTo({ center: home.center, zoom: this.fitZoom(), bearing: 0, padding: this.padding || {}, duration, curve: 1.2, easing: (t) => 1 - Math.pow(1 - t, 3), essential: true });
      m.once('moveend', () => { m.setMinZoom(0.6); this.h.onArrived?.(); });
    });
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
