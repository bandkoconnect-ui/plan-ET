// The satellites taking the pictures. Real orbits from CelesTrak (public NORAD element sets),
// propagated in the browser with satellite.js (SGP4). If CelesTrak cannot be reached, a copy of
// the elements saved on 5 Dec 2026 is used; SGP4 stays accurate to a few km for days.

const SATJS = 'https://cdn.jsdelivr.net/npm/satellite.js@5.0.0/+esm';

export const FLEET = [
  { id: 43013, name: 'NOAA-20', color: '#5CE1E6', role: 'Takes the daily VIIRS images PlanET shows for live events and “Earth yesterday”.', instrument: 'VIIRS' },
  { id: 27424, name: 'Aqua', color: '#8FB8FF', role: 'NASA’s afternoon MODIS satellite. Sees every place on Earth every one to two days.', instrument: 'MODIS' },
  { id: 25994, name: 'Terra', color: '#FFB547', role: 'NASA’s morning MODIS satellite, in orbit since 1999. Its images power PlanET’s 25 years of Watch.', instrument: 'MODIS' },
  { id: 49260, name: 'Landsat 9', color: '#6EE7A0', role: 'Sharper, slower: photographs each place every 16 days at 30 m per pixel.', instrument: 'OLI-2' }
];

const SAVED = {
  43013: ['1 43013U 17073A   26339.28140521  .00000070  00000+0  54008-4 0  9992', '2 43013  98.7375 277.2614 0001729 107.0513 253.0853 14.19553118468740'],
  27424: ['1 27424U 02022A   26339.27528860  .00000767  00000+0  16184-3 0  9998', '2 27424  98.4514 312.2008 0001600  97.2071  11.2968 14.62306477308278'],
  25994: ['1 25994U 99068A   26339.28983978  .00000376  00000+0  83750-4 0  9990', '2 25994  97.9237  21.8537 0002322 145.8524 302.4061 14.62035617434598'],
  49260: ['1 49260U 21088A   26339.18422500  .00000296  00000+0  75855-4 0  9995', '2 49260  98.2108  47.1150 0001070  97.5309 262.6011 14.57105738275902']
};

let lib = null;

async function fetchTle(id) {
  const res = await fetch(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${id}&FORMAT=tle`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`CelesTrak ${res.status}`);
  const lines = (await res.text()).trim().split(/\r?\n/).map((s) => s.trim());
  if (lines.length < 3 || !lines[1].startsWith('1 ') || !lines[2].startsWith('2 ')) throw new Error('bad TLE');
  return [lines[1], lines[2]];
}

/** Loads the orbit library and element sets. Resolves to the fleet with satrecs, or [] if the library is unavailable. */
export async function loadFleet() {
  try { lib = await import(SATJS); } catch { return []; }
  const out = await Promise.all(FLEET.map(async (s) => {
    let tle = SAVED[s.id];
    let live = false;
    try { tle = await fetchTle(s.id); live = true; } catch { /* use the saved copy */ }
    try { return { ...s, live, rec: lib.twoline2satrec(tle[0], tle[1]) }; } catch { return null; }
  }));
  return out.filter(Boolean);
}

/** Position of one satellite at a moment: { lng, lat, altKm, speedKms } or null. */
export function positionAt(sat, when = new Date()) {
  if (!lib || !sat.rec) return null;
  const pv = lib.propagate(sat.rec, when);
  if (!pv || !pv.position || typeof pv.position === 'boolean') return null;
  const geo = lib.eciToGeodetic(pv.position, lib.gstime(when));
  const v = pv.velocity;
  return {
    lng: lib.degreesLong(geo.longitude),
    lat: lib.degreesLat(geo.latitude),
    altKm: geo.height,
    speedKms: v ? Math.hypot(v.x, v.y, v.z) : null
  };
}

/** Ground track around now, split where it crosses the date line. Returns MultiLineString coordinates. */
export function groundTrack(sat, when = new Date(), { backMin = 40, aheadMin = 50, stepSec = 40 } = {}) {
  const lines = [];
  let cur = [];
  let prev = null;
  for (let t = -backMin * 60; t <= aheadMin * 60; t += stepSec) {
    const p = positionAt(sat, new Date(when.getTime() + t * 1000));
    if (!p) continue;
    if (prev && Math.abs(p.lng - prev.lng) > 180) { if (cur.length > 1) lines.push(cur); cur = []; }
    cur.push([p.lng, p.lat]);
    prev = p;
  }
  if (cur.length > 1) lines.push(cur);
  return lines;
}
