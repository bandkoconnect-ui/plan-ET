// Watch sites: places where slow, long-term change is visible from orbit. Imagery is NASA's
// MODIS Terra daily true colour (about 250 m per pixel), available every year since 2000.
// Each site's day of the year was picked by measuring cloud cover in NASA's images for its
// first and latest years (see pickClearDay in watch.js, which does the same for your own places).
//
// These are visual comparisons, not measurements. Stories are kept short and general.

export const THEMES = {
  forests: { label: 'Forests', color: '#6EE7A0' },
  cities: { label: 'Cities', color: '#FFB547' },
  ice: { label: 'Ice', color: '#8FE3FF' },
  water: { label: 'Water', color: '#3FB8FF' },
  mine: { label: 'My places', color: '#5CE1E6' }
};

export const FIRST_YEAR = 2001;

export const SITES = [
  {
    id: 'rondonia', headline: 'Forest cut back along roads in a fishbone pattern', theme: 'forests', name: 'Rondônia', region: 'Brazil · Amazon',
    lat: -10.2, lng: -62.8, spanKm: 320, md: '08-11',
    story: 'One of the most heavily cleared parts of the Amazon. Roads cut into the forest, and side roads branch off them, leaving a pattern often called a fishbone.',
    look: 'Light-green and tan patches spreading out from straight lines through dark forest.',
    matters: 'The Amazon stores a vast amount of carbon and makes much of its own rain. Clearing past a tipping point could turn parts of it into dry savanna.'
  },
  {
    id: 'mato-grosso', headline: 'Huge fields have pushed north into the forest', theme: 'forests', name: 'Mato Grosso', region: 'Brazil · forest edge',
    lat: -12.4, lng: -55.6, spanKm: 360, md: '07-20',
    story: 'Where the Amazon meets the farm belt. Large rectangular fields for soy and cattle have replaced forest and savanna over two decades.',
    look: 'Big, even rectangles growing into the darker green to the north.',
    matters: 'Global demand for soy and beef drives much of this. What we eat is connected to what this image looks like.'
  },
  {
    id: 'santa-cruz', headline: 'Dry forest turned into planned farm blocks', theme: 'forests', name: 'Santa Cruz lowlands', region: 'Bolivia',
    lat: -17.1, lng: -62.3, spanKm: 300, md: '07-08',
    story: 'East of the city of Santa Cruz, dry forest has been turned into farmland in large planned blocks, including radial settlements shaped like wheels.',
    look: 'Geometric fields and round pinwheel shapes pushing into the forest.',
    matters: 'Tropical dry forests are among the most threatened forests on Earth, and they rarely make headlines.'
  },
  {
    id: 'dubai', headline: 'New islands and suburbs built on sea and sand', theme: 'cities', name: 'Dubai', region: 'United Arab Emirates',
    lat: 25.12, lng: 55.2, spanKm: 90, md: '02-01',
    story: 'A city that grew into the desert and out into the sea. Artificial islands, including the palm-shaped one, were built from dredged sand from the early 2000s.',
    look: 'New islands appearing on the coast and grey city spreading inland over the sand.',
    matters: 'Fast growth in hot places means more energy for cooling and more pressure on water, much of it from desalination.'
  },
  {
    id: 'las-vegas', headline: 'The city keeps spreading across the desert', theme: 'cities', name: 'Las Vegas', region: 'United States',
    lat: 36.15, lng: -115.15, spanKm: 80, md: '05-20',
    story: 'One of the fastest-growing cities in the United States, spreading across the desert valley, mostly as low-density suburbs.',
    look: 'The grey-green city edge creeping outward into tan desert.',
    matters: 'It depends on Lake Mead for most of its water. Pair this site with Lake Mead to see both sides of the story.'
  },
  {
    id: 'pearl-river', headline: 'Separate cities have grown into one', theme: 'cities', name: 'Pearl River Delta', region: 'China · Shenzhen & Guangzhou',
    lat: 22.65, lng: 113.75, spanKm: 160, md: '11-22',
    story: 'One of the largest urban regions on Earth. Shenzhen grew from a small town into a megacity within a lifetime, and the cities around the delta have grown together.',
    look: 'Grey urban area merging between cities and land reclaimed along the coast.',
    matters: 'Most people now live in cities. How they grow decides a large share of the world’s future emissions.'
  },
  {
    id: 'aral', headline: 'Most of the eastern basin is now desert', theme: 'water', name: 'Aral Sea', region: 'Kazakhstan & Uzbekistan',
    lat: 45.0, lng: 59.9, spanKm: 420, md: '08-13',
    story: 'Once one of the largest lakes in the world. The rivers feeding it were diverted for irrigation from the 1960s, and much of the lake has dried into desert.',
    look: 'Blue water giving way to pale salty ground, especially in the eastern basin.',
    matters: 'A clear example of how quickly people can drain a sea, and of the dust, salt and health problems left behind.'
  },
  {
    id: 'urmia', headline: 'A salt lake that shrank, then swung back and forth', theme: 'water', name: 'Lake Urmia', region: 'Iran',
    lat: 37.7, lng: 45.4, spanKm: 200, md: '08-24',
    story: 'A large salt lake that shrank sharply from the late 1990s, linked to dams, irrigation and drought. Its level has gone up and down since.',
    look: 'The lake narrowing, with white salt flats and red algae colours at the edges.',
    matters: 'When salt lakes dry, wind lifts salt and dust onto farms and towns nearby.'
  },
  {
    id: 'lake-mead', headline: 'Record low water in 2022, with a pale shoreline ring', theme: 'water', name: 'Lake Mead', region: 'United States · Colorado River',
    lat: 36.18, lng: -114.42, spanKm: 70, md: '06-07',
    story: 'The largest reservoir in the United States. Years of drought and heavy use drained it to record lows in 2022.',
    look: 'Arms of the lake thinning, with a pale ring of exposed shoreline.',
    matters: 'Tens of millions of people and huge areas of farmland depend on the Colorado River.'
  },
  {
    id: 'jakobshavn', headline: 'The ice front has pulled back inland', theme: 'ice', name: 'Sermeq Kujalleq', region: 'Greenland · Jakobshavn Glacier',
    lat: 69.18, lng: -49.9, spanKm: 140, md: '07-25',
    story: 'One of the fastest-flowing glaciers in the world. Its front has pulled back many kilometres, and it sheds icebergs into the fjord.',
    look: 'The bright ice front moving inland, and the fjord filled with broken ice.',
    matters: 'Greenland’s melting ice raises sea level for every coast on Earth.'
  }
];

export function siteYears(site, now = new Date()) {
  const y = now.getUTCFullYear();
  const thisYearDate = `${y}-${site.md}`;
  const last = thisYearDate <= now.toISOString().slice(0, 10) ? y : y - 1;
  const years = [];
  for (let i = Math.max(FIRST_YEAR, site.firstYear || FIRST_YEAR); i <= last; i++) years.push(i);
  return years;
}

/** Shift a month-day by n days, keeping it a valid date in a non-leap year. */
export function shiftMd(md, n) {
  const d = new Date(Date.UTC(2001, Number(md.slice(0, 2)) - 1, Number(md.slice(3, 5))) + n * 86400000);
  return d.toISOString().slice(5, 10);
}
