// Writes world.js: every country outline, drawn in the Equal Earth projection.
// The outlines are Natural Earth 1:50m, from the world-atlas package.
// Recreate world.js with: npm ci && npm run build-map
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { geoEqualEarth, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';

const atlas = createRequire(import.meta.url)('world-atlas/countries-50m.json');
const width = 10000;

// Natural Earth shortens long names. These are the names the page shows and places.js uses.
const names = {
  'Antigua and Barb.': 'Antigua and Barbuda',
  'Ashmore and Cartier Is.': 'Ashmore and Cartier Islands',
  'Bosnia and Herz.': 'Bosnia and Herzegovina',
  'Br. Indian Ocean Ter.': 'British Indian Ocean Territory',
  'British Virgin Is.': 'British Virgin Islands',
  'Cayman Is.': 'Cayman Islands',
  'Central African Rep.': 'Central African Republic',
  'Cook Is.': 'Cook Islands',
  'Dem. Rep. Congo': 'Democratic Republic of the Congo',
  'Dominican Rep.': 'Dominican Republic',
  'Eq. Guinea': 'Equatorial Guinea',
  'eSwatini': 'Eswatini',
  'Faeroe Is.': 'Faroe Islands',
  'Falkland Is.': 'Falkland Islands',
  'Fr. Polynesia': 'French Polynesia',
  'Fr. S. Antarctic Lands': 'French Southern and Antarctic Lands',
  'Heard I. and McDonald Is.': 'Heard Island and McDonald Islands',
  'Indian Ocean Ter.': 'Indian Ocean Territories',
  'Macedonia': 'North Macedonia',
  'Marshall Is.': 'Marshall Islands',
  'N. Cyprus': 'Northern Cyprus',
  'N. Mariana Is.': 'Northern Mariana Islands',
  'Pitcairn Is.': 'Pitcairn Islands',
  'S. Geo. and the Is.': 'South Georgia and the South Sandwich Islands',
  'S. Sudan': 'South Sudan',
  'Solomon Is.': 'Solomon Islands',
  'St-Barthélemy': 'Saint Barthélemy',
  'St-Martin': 'Saint Martin',
  'St. Kitts and Nevis': 'Saint Kitts and Nevis',
  'St. Pierre and Miquelon': 'Saint Pierre and Miquelon',
  'St. Vin. and Gren.': 'Saint Vincent and the Grenadines',
  'Turkey': 'Türkiye',
  'Turks and Caicos Is.': 'Turks and Caicos Islands',
  'U.S. Virgin Is.': 'United States Virgin Islands',
  'United States of America': 'United States',
  'Vatican': 'Vatican City',
  'W. Sahara': 'Western Sahara',
  'Wallis and Futuna Is.': 'Wallis and Futuna',
};

const projection = geoEqualEarth().fitWidth(width, { type: 'Sphere' });
const path = geoPath(projection);
const height = Math.round(path.bounds({ type: 'Sphere' })[1][1]);

// Rewrites a path with whole-number points and relative steps, which is a third of the size.
const compact = (d) => d.split('M').slice(1).map((ring) => {
  const numbers = ring.match(/-?\d+\.?\d*(?:e-?\d+)?/g).map((n) => Math.round(n));
  const points = [];
  for (let i = 0; i < numbers.length; i += 2) {
    const [x, y] = points.at(-1) ?? [];
    if (x !== numbers[i] || y !== numbers[i + 1]) points.push([numbers[i], numbers[i + 1]]);
  }
  if (points.length > 1 && points[0].join() === points.at(-1).join()) points.pop();
  if (points.length < 3) return '';
  const steps = points.slice(1).flatMap(([x, y], i) => [x - points[i][0], y - points[i][1]]);
  return `M${points[0].join(' ')}l${steps.map((n, i) => (i && n >= 0 ? ' ' : '') + n).join('')}z`;
}).join('');

// The box of the largest piece, which is the mainland for a country with far-off islands.
const mainBox = (geometry) => {
  const pieces = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
  const largest = pieces
    .map((coordinates) => ({ type: 'Polygon', coordinates }))
    .reduce((a, b) => (path.area(b) > path.area(a) ? b : a));
  const [[x0, y0], [x1, y1]] = path.bounds(largest);
  return [Math.floor(x0), Math.floor(y0), Math.ceil(x1 - x0), Math.ceil(y1 - y0)];
};

const countries = feature(atlas, atlas.objects.countries).features
  .map(({ properties: { name }, geometry }) => {
    const box = mainBox(geometry);
    // A country smaller than one unit is drawn as its box.
    const d = compact(path(geometry)) || `M${box[0]} ${box[1]}h${box[2]}v${box[3]}h${-box[2]}z`;
    return { name: names[name] ?? name, d, box };
  })
  .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

writeFileSync(new URL('world.js', import.meta.url), [
  '// Written by build-world.mjs. Outlines: Natural Earth 1:50m. Projection: Equal Earth.',
  'export const world = {',
  `  width: ${width},`,
  `  height: ${height},`,
  `  outline: ${JSON.stringify(compact(path({ type: 'Sphere' })))},`,
  '  countries: [',
  ...countries.map((country) => `    ${JSON.stringify(country)},`),
  '  ],',
  '};',
  '',
].join('\n'));
console.log(`${countries.length} countries, ${width} x ${height}`);
