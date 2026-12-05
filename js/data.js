// Data layer: NASA EONET (live events), NASA GIBS (daily satellite imagery), readable names
// for reporting agencies, and the honest field notes shown with each event.
//
// Same sources and the same honesty rules as ECHO: facts come only from the feed, guidance
// is labelled as guidance, and anything PlanET has not measured says so.

export const EONET_URL = 'https://eonet.gsfc.nasa.gov/api/v3/events';
export const GIBS_WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi';
const CACHE_KEY = 'planet-eonet-v1';

/* ---------- dates ---------- */

export const DAY = 86400000;
export const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
export const todayIso = () => isoDay(Date.now());
export const daysAgoIso = (n) => isoDay(Date.now() - n * DAY);

export function relTime(iso) {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  const h = Math.round(ms / 3600000);
  if (h < 1) return 'just now';
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 31) return `${d}d ago`;
  const m = Math.round(d / 30.4);
  if (m < 12) return `${m} mo ago`;
  return `${Math.round(m / 12)} yr ago`;
}

export function longDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function fmtCoord(lat, lng) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns}  ${Math.abs(lng).toFixed(2)}°${ew}`;
}

/* ---------- categories ---------- */

export const CATEGORIES = {
  wildfires: { label: 'Wildfires', short: 'Fire', color: '#FF7A45', watch: 'forests' },
  severeStorms: { label: 'Severe storms', short: 'Storm', color: '#9B8CFF', watch: 'water' },
  volcanoes: { label: 'Volcanoes', short: 'Volcano', color: '#FF4D5E', watch: 'mine' },
  floods: { label: 'Floods', short: 'Flood', color: '#3FB8FF', watch: 'water' },
  landslides: { label: 'Landslides', short: 'Landslide', color: '#C9A36A', watch: 'mine' },
  drought: { label: 'Drought', short: 'Drought', color: '#E8C25A', watch: 'water' },
  dustHaze: { label: 'Dust & haze', short: 'Dust', color: '#D6B88E', watch: 'mine' },
  earthquakes: { label: 'Earthquakes', short: 'Quake', color: '#F38FB4', watch: 'mine' },
  seaLakeIce: { label: 'Sea & lake ice', short: 'Ice', color: '#8FE3FF', watch: 'ice' },
  snow: { label: 'Snow', short: 'Snow', color: '#DCEBFF', watch: 'ice' },
  tempExtremes: { label: 'Temperature extremes', short: 'Heat', color: '#FFB547', watch: 'mine' },
  waterColor: { label: 'Water colour', short: 'Water', color: '#5FE0C8', watch: 'water' },
  manmade: { label: 'Human-made', short: 'Human', color: '#B8C4CC', watch: 'cities' }
};
const FALLBACK_CAT = { label: 'Earth event', short: 'Event', color: '#5CE1E6', watch: 'mine' };
export const cat = (id) => CATEGORIES[id] || FALLBACK_CAT;

/* ---------- EONET ---------- */

function centreOf(g) {
  if (!g || !g.coordinates) return null;
  if (g.type === 'Point') {
    const [lng, lat] = g.coordinates;
    return Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null;
  }
  if (g.type === 'Polygon') {
    const ring = g.coordinates[0] || [];
    if (!ring.length) return null;
    const s = ring.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]);
    return [s[0] / ring.length, s[1] / ring.length];
  }
  return null;
}

const clamp = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
const safeUrl = (u) => {
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch { return ''; }
};

export function normalise(raw) {
  if (!raw || !raw.id) return null;
  const track = (raw.geometry || [])
    .map((g) => ({ date: g.date, c: centreOf(g), mag: Number.isFinite(g.magnitudeValue) ? `${g.magnitudeValue} ${clamp(g.magnitudeUnit, 20)}` : '' }))
    .filter((g) => g.date && g.c)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!track.length) return null;
  const c0 = raw.categories && raw.categories[0];
  const latest = track[track.length - 1];
  return {
    id: clamp(raw.id, 64),
    title: clamp(raw.title, 160) || 'Untitled event',
    description: clamp(raw.description || '', 600),
    link: safeUrl(raw.link),
    catId: (c0 && c0.id) || '',
    track,
    first: track[0].date,
    last: latest.date,
    lng: latest.c[0],
    lat: latest.c[1],
    mag: latest.mag,
    sources: (raw.sources || []).map((s) => ({ id: clamp(s.id, 30), url: safeUrl(s.url) })).filter((s) => s.url)
  };
}

/** Loads open events; falls back to the last good result so the app works offline. */
export async function loadEvents({ limit = 400 } = {}) {
  try {
    const res = await fetch(`${EONET_URL}?status=open&limit=${limit}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`EONET ${res.status}`);
    const json = await res.json();
    const events = (json.events || []).map(normalise).filter(Boolean).sort((a, b) => b.last.localeCompare(a.last));
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), events })); } catch { /* storage full or blocked */ }
    return { events, at: Date.now(), cached: false };
  } catch (err) {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (c && Array.isArray(c.events)) return { events: c.events, at: c.at, cached: true, error: err };
    } catch { /* ignore */ }
    return { events: [], at: null, cached: false, error: err };
  }
}

/* ---------- GIBS imagery ---------- */

/** Raster tile URL template (MapLibre fills {bbox-epsg-3857}) for one GIBS layer and day. */
export function gibsTiles(layer, time, { png = false } = {}) {
  const p = new URLSearchParams({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.1.1', LAYERS: layer, STYLES: '', SRS: 'EPSG:3857',
    WIDTH: '256', HEIGHT: '256', FORMAT: png ? 'image/png' : 'image/jpeg', TRANSPARENT: png ? 'true' : 'false'
  });
  if (time) p.set('TIME', time);
  return `${GIBS_WMS}?${p.toString()}&BBOX={bbox-epsg-3857}`;
}

const R = 6378137;
const mx = (lng) => (R * lng * Math.PI) / 180;
const my = (lat) => R * Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));

/** One still satellite image centred on a point, spanning about spanKm on the ground.
 *  Today's daily composite is still being built, so today falls back to yesterday. */
/** Daily imagery for recent days. NOAA-20 VIIRS has no equatorial gaps (MODIS does), and it is
 *  the VIIRS satellite with complete recent coverage in GIBS (Suomi NPP's recent days were empty). */
export const EVENT_LAYER = 'VIIRS_NOAA20_CorrectedReflectance_TrueColor';
export const eventLayerFor = (date) => (date >= '2018-02-01' ? EVENT_LAYER : 'MODIS_Terra_CorrectedReflectance_TrueColor');

export function snapshot({ lat, lng, date, spanKm = 200, w = 640, h = 400, layer = 'MODIS_Terra_CorrectedReflectance_TrueColor' }) {
  const stretch = 1 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const hw = (spanKm * 1000 * stretch) / 2;
  const hh = hw * (h / w);
  const x = mx(lng), y = my(lat);
  const p = new URLSearchParams({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.1.1', LAYERS: layer, STYLES: '', SRS: 'EPSG:3857',
    BBOX: [x - hw, y - hh, x + hw, y + hh].map((n) => n.toFixed(0)).join(','),
    WIDTH: String(w), HEIGHT: String(h), FORMAT: 'image/jpeg', TIME: date >= todayIso() ? daysAgoIso(1) : date
  });
  return `${GIBS_WMS}?${p.toString().replace(/%2C/g, ',')}`;
}

export function spanFor(catId) {
  return { severeStorms: 900, seaLakeIce: 500, drought: 400, dustHaze: 600, snow: 300, tempExtremes: 600, floods: 160, wildfires: 90, volcanoes: 70, landslides: 60, earthquakes: 120 }[catId] ?? 200;
}

export function worldview(lat, lng, date, span = 2) {
  const v = [lng - span, lat - span, lng + span, lat + span].map((n) => n.toFixed(3)).join(',');
  return `https://worldview.earthdata.nasa.gov/?v=${v}${date ? `&t=${date}-T00:00:00Z` : ''}`;
}

/* ---------- map layers: the planet's state ---------- */

export const BASES = [
  { id: 'mosaic', label: 'Satellite mosaic', detail: 'Sharp, cloud-free · Esri' },
  { id: 'today', label: 'Earth yesterday', detail: 'Real daily pass, clouds and all · NOAA-20 VIIRS', gibs: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', time: () => daysAgoIso(1) },
  { id: 'night', label: 'Earth at night', detail: 'City lights composite · NASA VIIRS', gibs: 'VIIRS_CityLights_2012' }
];

export const OVERLAYS = [
  { id: 'night-shade', label: 'Day & night', detail: 'Real darkness and city lights where the Sun has set', on: true },
  { id: 'fires', label: 'Active fires', detail: 'Heat detections, last day · MODIS', gibs: 'MODIS_Terra_Thermal_Anomalies_All', time: () => daysAgoIso(1), opacity: 1 },
  { id: 'rain', label: 'Rainfall', detail: 'Satellite rain estimate · NASA IMERG', gibs: 'IMERG_Precipitation_Rate', time: () => daysAgoIso(1), opacity: 0.75 },
  { id: 'green', label: 'Vegetation', detail: 'How green the land is · MODIS NDVI', gibs: 'MODIS_Terra_NDVI_8Day', time: () => daysAgoIso(12), opacity: 0.7 },
  { id: 'sats', label: 'Satellites', detail: 'Live positions of the imaging satellites', on: true },
  { id: 'labels', label: 'Place names', detail: 'Borders and places · Esri', on: true }
];

/* ---------- sources & live viewers ---------- */

const SOURCE_NAMES = {
  AVO: 'Alaska Volcano Observatory', ABFIRE: 'Alberta Wildfire', AU_BOM: 'Australian Bureau of Meteorology', BCWILDFIRE: 'BC Wildfire Service',
  BYU_ICE: 'BYU Antarctic iceberg database', CALFIRE: 'CAL FIRE', CEMS: 'Copernicus Emergency Management', EO: 'NASA Earth Observatory',
  Earthdata: 'NASA Earthdata', FEMA: 'US FEMA', FloodList: 'FloodList', GDACS: 'GDACS disaster alerts', GLIDE: 'GLIDE disaster number',
  IDC: 'International Disasters Charter', InciWeb: 'InciWeb (US wildfire incidents)', IRWIN: 'IRWIN (US wildland fire)', JTWC: 'Joint Typhoon Warning Center',
  MBFIRE: 'Manitoba Wildfire Service', MRR: 'LANCE Rapid Response', NASA_DISP: 'NASA Disasters Program', NASA_ESRS: 'NASA Earth Science Disasters',
  NASA_HURR: 'NASA Hurricane Portal', NOAA_CPC: 'NOAA Climate Prediction Center', NOAA_NHC: 'NOAA National Hurricane Center', PDC: 'Pacific Disaster Center',
  ReliefWeb: 'ReliefWeb', SIVolcano: 'Smithsonian Global Volcanism Program', UNISYS: 'Unisys Weather', USGS_CMT: 'USGS earthquake data',
  USGS_EHP: 'USGS Earthquake Hazards', HDDS: 'USGS Hazards Data', DFES_WA: 'DFES Western Australia'
};
export const sourceName = (id) => SOURCE_NAMES[id] || id || 'Original report';

function geostationary(lng) {
  if (lng >= -150 && lng < -30) return { name: 'GOES', region: 'the Americas' };
  if (lng >= -30 && lng < 60) return { name: 'Meteosat', region: 'Europe, Africa and the Atlantic' };
  return { name: 'Himawari', region: 'Asia and the western Pacific' };
}

export function liveViewers(e) {
  const g = geostationary(e.lng);
  const list = [
    { title: `${g.name} loop, every few minutes`, detail: `CIRA SLIDER · near-real-time view of ${g.region}`, url: 'https://slider.cira.colostate.edu/' }
  ];
  if (e.catId === 'wildfires' || e.catId === 'volcanoes') list.push({ title: 'NASA FIRMS fire map', detail: 'Heat detections within hours of a pass', url: 'https://firms.modaps.eosdis.nasa.gov/map/' });
  list.push({ title: 'NASA Worldview, this place', detail: 'Every daily NASA layer for this spot', url: worldview(e.lat, e.lng, e.last.slice(0, 10)) });
  return list;
}

/* ---------- field notes per kind of event ---------- */
// "sees": what the satellites can and cannot show. "unknown": what PlanET has not measured.
// "planet": why it matters beyond the headline. "act": small, real things that help.

export const NOTES = {
  wildfires: {
    sees: 'Repeated reports usually mean the fire is still burning or still being watched. Smoke can hide the ground in true-colour images for days, and heat detections are the clearer signal.',
    unknown: ['How much has burned', 'Homes and people affected', 'Containment, which only the fire agency reports'],
    planet: 'Large fires release stored carbon, cloud the air far downwind and can turn forests from carbon sinks into carbon sources for years.',
    act: ['Follow the local fire agency, not social posts', 'Support reforestation groups working in that region', 'Check the air-quality index if you live downwind']
  },
  severeStorms: {
    sees: 'The track is where forecasters placed the storm centre over time. Wind values, where shown, are the agency estimate at each point. Rain and damage reach far beyond the line.',
    unknown: ['Where damage actually happened', 'Rainfall on the ground', 'The official forecast, which the national weather service issues'],
    planet: 'Warmer oceans give storms more energy and more rain. Watching tracks over seasons shows how coasts are being tested.',
    act: ['Use the national weather service for warnings', 'Give to established relief groups after landfall', 'Know your own flood and storm risk at home']
  },
  volcanoes: {
    sees: 'An open event means an observatory has reported eruption, ash or unrest. Plumes and heat show in daily images when the sky is clear.',
    unknown: ['The hazard level, set by the local observatory', 'Where ash will drift', 'Gas output and ground movement'],
    planet: 'Volcanoes are natural, not caused by us, but large eruptions can cool the planet for a year or two and disrupt flights and farming.',
    act: ['Follow the local volcano observatory', 'Check flight notices if travelling nearby']
  },
  floods: {
    sees: 'The pin marks where an organisation reported flooding. Clouds often block optical images during floods; radar sees through cloud but is not shown here.',
    unknown: ['The flooded area', 'People and places affected', 'Whether water is rising or falling'],
    planet: 'Heavier downpours and building on floodplains make floods more frequent and more costly. Wetlands and healthy rivers absorb a lot of that water.',
    act: ['Follow local emergency services', 'Support groups restoring wetlands and rivers', 'Never drive through floodwater']
  },
  landslides: {
    sees: 'A reported slope failure. Fresh scars can show as bare ground, but most slides are smaller than one 250 m pixel.',
    unknown: ['Size of the slide', 'Whether more movement is likely', 'Roads, rivers or homes affected'],
    planet: 'Heavy rain, thawing ground and cleared slopes all raise landslide risk. Forested hillsides hold soil in place.',
    act: ['Follow local authorities', 'Support hillside reforestation where you live']
  },
  drought: {
    sees: 'Drought builds over months. Images can show browning land or shrinking water, but normal seasons look similar.',
    unknown: ['Soil moisture and rain deficit', 'Effects on crops and water supply'],
    planet: 'Longer, hotter droughts stress food, rivers and forests at the same time. Track it in Watch mode to see the slow change.',
    act: ['Use water carefully, especially in summer', 'Support local water and soil projects']
  },
  dustHaze: {
    sees: 'Dust and haze show as tan or grey veils. They move fast, so a daily image is one moment in time.',
    unknown: ['Air quality on the ground', 'Exactly where it came from'],
    planet: 'Dust carries nutrients across oceans, but haze from fires and dry land harms the health of millions.',
    act: ['Check your local air-quality index', 'Limit time outdoors on bad-air days']
  },
  earthquakes: {
    sees: 'The reported epicentre. Satellites rarely show shaking itself; landslides or damage may appear later in sharper imagery.',
    unknown: ['Shaking strength and damage', 'Aftershocks'],
    planet: 'Earthquakes are natural, but how we build decides how much they hurt.',
    act: ['Follow the national seismic agency', 'Give to established relief groups']
  },
  seaLakeIce: {
    sees: 'Usually a large iceberg tracked by an ice database. Its position drifts over weeks and months.',
    unknown: ['Ice thickness', 'Where it will drift next'],
    planet: 'Ice reflects sunlight back to space. Less ice means darker water absorbing more heat, which speeds up warming.',
    act: ['Track an ice site in Watch mode', 'Cut energy waste at home: it is the root lever']
  },
  snow: {
    sees: 'Unusual snow cover. In true colour, snow and cloud can look alike.',
    unknown: ['Snow depth', 'Effects on transport and power'],
    planet: 'Mountain snow is a water tower for billions of people; when it melts earlier, rivers run lower in summer.',
    act: ['Follow local transport and weather services']
  },
  tempExtremes: {
    sees: 'An unusual heat or cold episode reported for an area. Images do not show air temperature directly.',
    unknown: ['Local temperatures', 'Health effects'],
    planet: 'Heatwaves are becoming hotter and longer. Trees and green space cool cities by several degrees.',
    act: ['Check on older neighbours in a heatwave', 'Support tree planting in your city']
  },
  waterColor: {
    sees: 'Unusual colour in water: algae, sediment or something else. The colour alone does not say what it is.',
    unknown: ['What is in the water', 'Whether it is harmful'],
    planet: 'Farm run-off and warmer water feed algal blooms that strip oxygen from lakes and coasts.',
    act: ['Follow local water-quality advice']
  },
  manmade: {
    sees: 'An event caused by people, such as a spill or industrial fire, reported by an agency.',
    unknown: ['Cause and scale', 'Effects on people and nature'],
    planet: 'Most of the change visible from orbit is now human-made. That also means it is ours to fix.',
    act: ['Follow official agency updates']
  }
};
export const notesFor = (id) => NOTES[id] || { sees: 'A natural event reported to NASA EONET.', unknown: ['Effects on the ground'], planet: 'Every event is part of a larger pattern. Watch the place over time to see it.', act: ['Follow the original report'] };
