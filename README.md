# Luke Wang

Source for <https://lukewang2.github.io/>.

## Pages

| Address | What it is | Files |
|---|---|---|
| [`/`](https://lukewang2.github.io/) | Homepage | `index.html` |
| [`/tax/`](https://lukewang2.github.io/tax/) | Ontario RRSP and FHSA deduction optimizer | `tax/` |
| [`/travel/`](https://lukewang2.github.io/travel/) | Interactive map of places visited | `travel/` |

## Working on it

The site is plain HTML, CSS and JavaScript. GitHub Pages publishes `main` directly, with no build step required to preview or deploy it.

Preview it locally from the repo root, then open <http://localhost:8000/>:

```bash
python3 -m http.server
```

Run the page tests (needs Node):

```bash
(cd tax && npm test)
(cd travel && npm test)
```

## Adding a page

1. Make a folder with an `index.html`, for example `page/index.html`.
2. Add a row to the `<nav>` in the root `index.html`:

```html
<a href="/page/"><b>Title</b><span>A few words about it</span></a>
```

## Updating the tax figures

`tax/rates.js` holds the official figures for each tax year. Add a year by adding a key to `RATES`. Years without a key are estimated from the latest one using the inflation input.

## Updating the travel map

`travel/places.js` is the list of visited countries. Add or remove a country there, using the exact name shown when hovering over it on the map or listed in `travel/world.js`, then run the travel tests. The tests catch names the map does not contain and duplicate entries.

`travel/world.js` is generated map data. Do not edit it by hand. It uses Natural Earth 1:50m country boundaries from `world-atlas`, projected with Equal Earth. If the source, projection or displayed country names change, regenerate it and run the tests:

```bash
cd travel
npm ci
npm run build-map
npm test
```

The generator is `travel/build-world.mjs`; its name map controls how abbreviated Natural Earth names are displayed.
