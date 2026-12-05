# PlanET · Earth, live from orbit

**There is no Planet B. Or C.**

PlanET is a prototype that looks at the whole planet through free NASA satellite data, in two ways:

- **Live** · a newsroom for Earth. Every open natural event NASA is tracking (wildfires, storms, volcanoes, floods, ice and more) on a 3D globe, grouped like news and filterable by time and kind. Each event opens a **brief**: satellite images from day one and the latest day, what satellites can and cannot show, why it matters for the planet, what helps, the original sources and live satellite viewers.
- **Watch** · the slow change that never makes the news. Curated places where forests, cities, ice and water have changed since 2001, with a **before/after swipe** and a **year-by-year time-lapse**. Any place on Earth, or any live event, can be added to your own watch list.

Built as the planet-first successor to ECHO: same data, same honesty rules, new focus.

Live site: https://bandkoconnect-ui.github.io/plan-ET/

## Data (all free, no keys)

| Source | Used for |
| --- | --- |
| NASA EONET | Live natural events |
| NASA GIBS · MODIS Terra true colour | Event images and the 25-year Watch imagery (about 250 m per pixel) |
| NASA GIBS · VIIRS | "Earth yesterday" layer and city lights at night |
| NASA GIBS · MODIS thermal anomalies, IMERG, NDVI | Fires, rainfall and vegetation layers |
| Esri World Imagery | Sharp satellite base map and place names |
| Photon (OpenStreetMap) | Place search |

Honest limits: EONET is a curated feed, not news, and can be delayed. Daily images can be cloudy. Watch compares images by eye; PlanET does not measure area, loss or damage.

## Run it

No build step. Serve the folder with any static server, for example:

```
python3 -m http.server 8080
```

Then open http://localhost:8080. GitHub Pages serves it as-is from `main` / root.

## Structure

```
index.html        page shell, top bar, intro
css/planet.css    the whole visual system (Expanse-inspired HUD, original artwork)
js/app.js         state, modes, search, layers, routing (#live/e/ID, #watch/s/ID)
js/globe.js       MapLibre GL globe: imagery, events, sites, day/night
js/live.js        Live panel, event brief, ticker
js/watch.js       Watch panel and the compare / time-lapse viewer
js/data.js        NASA EONET + GIBS, categories, field notes
js/sites.js       curated watch sites
js/sun.js         day/night line from the Sun's position
```

The globe uses MapLibre GL JS 5 from jsDelivr. Your watch list is saved in the browser only.

Keyboard: `L` Live, `W` Watch, `/` search, `Esc` close.
