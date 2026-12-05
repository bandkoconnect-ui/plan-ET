// Real day and night. A custom tile source that, for every pixel, works out how far the Sun
// is below the horizon right now, darkens the night side, lights it with NASA's city-lights
// imagery, and adds a warm band along the sunrise/sunset line.
//
// Tiles are made in the browser from NASA GIBS images; nothing is precomputed or invented.

import { subsolar } from './sun.js?v=17';

const LIGHTS = 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=VIIRS_Black_Marble&STYLES=&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&FORMAT=image/png&TIME=2016-01-01&BBOX=';
const R = 6378137;
const RAD = Math.PI / 180;
const GRID = 32; // sun angle is computed on a 32×32 grid per tile, then smoothly scaled

let registered = false;

function tileBounds(z, x, y) {
  const n = 2 ** z;
  const size = (2 * Math.PI * R) / n;
  const minX = -Math.PI * R + x * size;
  const maxY = Math.PI * R - y * size;
  return [minX, maxY - size, minX + size, maxY];
}

const lngOf = (x, z) => (x / 2 ** z) * 360 - 180;
const latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / RAD;

/** Sun elevation in degrees at a point, for a given sub-solar point. */
function elevation(lat, lng, sun) {
  const a = lat * RAD, b = sun.lat * RAD;
  return Math.asin(Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos((lng - sun.lng) * RAD)) / RAD;
}

const smooth = (e0, e1, v) => { const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

async function makeTile(z, x, y, when, signal) {
  const sun = subsolar(when);
  // Night and twilight masks on a coarse grid.
  const night = new OffscreenCanvas(GRID, GRID);
  const dusk = new OffscreenCanvas(GRID, GRID);
  const ni = night.getContext('2d').createImageData(GRID, GRID);
  const di = dusk.getContext('2d').createImageData(GRID, GRID);
  let anyNight = false;
  for (let j = 0; j < GRID; j++) {
    const lat = latOf(y + (j + 0.5) / GRID, z);
    for (let i = 0; i < GRID; i++) {
      const lng = lngOf(x + (i + 0.5) / GRID, z);
      const e = elevation(lat, lng, sun);
      const n = smooth(2, -10, e);           // 0 in daylight, 1 in full night
      const d = Math.max(0, 1 - Math.abs(e + 1.5) / 5.5); // a band around sunset
      const k = (j * GRID + i) * 4;
      ni.data[k + 3] = Math.round(n * 255);
      di.data[k] = 255; di.data[k + 1] = 138; di.data[k + 2] = 61; di.data[k + 3] = Math.round(d * 70);
      if (n > 0.01 || d > 0.01) anyNight = true;
    }
  }
  const out = new OffscreenCanvas(256, 256);
  const g = out.getContext('2d');
  if (anyNight) {
    night.getContext('2d').putImageData(ni, 0, 0);
    dusk.getContext('2d').putImageData(di, 0, 0);
    // Dark sky colour plus city lights, then cut to the night mask.
    const layer = new OffscreenCanvas(256, 256);
    const lg = layer.getContext('2d');
    lg.fillStyle = 'rgb(2,6,18)';
    lg.fillRect(0, 0, 256, 256);
    try {
      const res = await fetch(LIGHTS + tileBounds(z, x, y).map((v) => v.toFixed(1)).join(','), { signal });
      if (res.ok) {
        const bmp = await createImageBitmap(await res.blob());
        // Keep only the lights: NASA's night image has a blue-grey ground we must not add.
        const lc = new OffscreenCanvas(256, 256);
        const lcx = lc.getContext('2d');
        lcx.drawImage(bmp, 0, 0, 256, 256);
        const px = lcx.getImageData(0, 0, 256, 256);
        const d = px.data;
        for (let i = 0; i < d.length; i += 4) {
          const warm = Math.min(d[i], d[i + 1]) - d[i + 2] * 0.35; // lights are yellow-white, the ground is blue
          const lum = Math.max(d[i], d[i + 1], d[i + 2]);
          const a = Math.max(0, Math.min(1, (Math.max(warm, lum - 150) - 40) / 110));
          d[i] = 255; d[i + 1] = 206; d[i + 2] = 128; d[i + 3] = Math.round(a * 255);
        }
        lcx.putImageData(px, 0, 0);
        lg.drawImage(lc, 0, 0);
      }
    } catch (err) { if (signal?.aborted) throw err; /* lights are a bonus; darkness still draws */ }
    lg.globalCompositeOperation = 'destination-in';
    lg.imageSmoothingEnabled = true;
    lg.drawImage(night, 0, 0, 256, 256);
    g.globalAlpha = 0.86;
    g.drawImage(layer, 0, 0);
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = true;
    g.drawImage(dusk, 0, 0, 256, 256);
  }
  const blob = await out.convertToBlob({ type: 'image/png' });
  return blob.arrayBuffer();
}

/** Registers the night:// protocol once. Tile URLs carry a time so they refresh as Earth turns. */
export function registerNight(maplibregl) {
  if (registered || typeof OffscreenCanvas === 'undefined') return registered;
  maplibregl.addProtocol('night', async (params, abort) => {
    const m = params.url.match(/night:\/\/(\d+)\/(\d+)\/(\d+)\?t=(\d+)/);
    if (!m) throw new Error('bad night tile');
    const data = await makeTile(+m[1], +m[2], +m[3], new Date(+m[4]), abort?.signal);
    return { data };
  });
  registered = true;
  return true;
}

/** The tile template for the current moment, rounded to 10 minutes so tiles can be cached. */
export function nightTiles(now = Date.now()) {
  const t = Math.floor(now / 600000) * 600000;
  return [`night://{z}/{x}/{y}?t=${t}`];
}
