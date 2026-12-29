# Luke Wang

Source for <https://lukewang2.github.io/>.

## Pages

| Address | What it is | Files |
|---|---|---|
| [`/`](https://lukewang2.github.io/) | Homepage | `index.html` |
| [`/tax/`](https://lukewang2.github.io/tax/) | Ontario RRSP and FHSA deduction optimizer | `tax/` |

## Working on it

The site is plain HTML, CSS and JavaScript with no build step. GitHub Pages publishes `main`.

Preview it locally from the repo root, then open <http://localhost:8000/>:

```bash
python3 -m http.server
```

Run the tax calculator's tests (needs Node):

```bash
cd tax && npm test
```

## Adding a page

1. Make a folder with an `index.html`, for example `page/index.html`.
2. Add a row to the `<nav>` in the root `index.html`:

```html
<a href="/page/"><b>Title</b><span>A few words about it</span></a>
```

## Updating the tax figures

`tax/rates.js` holds the official figures for each tax year. Add a year by adding a key to `RATES`. Years without a key are estimated from the latest one using the inflation input.
