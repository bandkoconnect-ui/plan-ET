// The day/night line from the Sun's position (no data feed). Accurate to about a degree.

const RAD = Math.PI / 180;

export function subsolar(date = new Date()) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lng = (((ra / RAD - gmst * 15) % 360) + 540) % 360 - 180;
  return { lat: dec / RAD, lng };
}

/**
 * GeoJSON of the night side. Built as narrow longitude strips (each from the terminator to
 * the dark pole), because one polygon spanning the whole world is clipped wrongly by the
 * map's tiler and shows up as a straight-edged wedge.
 */
export function nightGeoJSON(date = new Date()) {
  const sun = subsolar(date);
  const t = Math.abs(sun.lat) < 1e-4 ? 1e-4 : Math.tan(sun.lat * RAD);
  const pole = sun.lat >= 0 ? -85 : 85;
  const latAt = (lng) => Math.max(-85, Math.min(85, Math.atan(-Math.cos((lng - sun.lng) * RAD) / t) / RAD));
  const features = [];
  const STRIP = 30;
  for (let a = -180; a < 180; a += STRIP) {
    const edge = [];
    for (let lng = a; lng <= a + STRIP + 1e-9; lng += 1) edge.push([lng, latAt(lng)]);
    const ring = [...edge, [a + STRIP, pole], [a, pole], edge[0]];
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } });
  }
  return { type: 'FeatureCollection', features };
}
