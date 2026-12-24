# Deploying and Configuring Muaps

Running the app locally is covered in the [README](README.md). This file covers what only a deployment needs: the icon pipeline, the webfonts, the custom domain and publishing.

## Icon Setup

The icon set is generated from the brand mark. `npm run mark` draws `src/lib/brand-mark.svg` from `scripts/gen-mark.mjs`; `npm run icons` renders the icon set from that SVG:

```bash
npm run mark
npm run icons
```

That writes the favicon, the `any` and `maskable` PNGs, the iOS touch icon and `og.png` into `public/`. Edit the generator or the icon script and re-run them rather than touching those files.

## Webfonts

The app serves its own fonts, so nothing is requested from Google. `npm run fonts` downloads the woff2 files into `src/assets/fonts/` (with their SIL OFL licence texts) and regenerates `src/styles/fonts.css`; both are committed, so a normal build needs no network. Re-run it only to update the fonts, and keep the request in `scripts/fetch-fonts.mjs` as it is: it names Fraunces' custom axes, which is what makes Google return the wonky drawing the design uses.

## Custom Domain

The app is served from the root of `muaps.app`: a GitHub Pages project site with a custom domain serves at the domain root, not at `/<repo>/`. That is why `vite.config.js` uses `base: '/'` and every path in `src/main.js`, `public/manifest.json` and `public/sw.js` is root-relative. Deploying to a bare `github.io/<repo>/` path again would mean changing all of them together.

To point a domain at the site:

1. At the DNS provider, create A records for the apex pointing at `185.199.108.153`, `185.199.109.153`, `185.199.110.153` and `185.199.111.153`, and optionally AAAA records pointing at `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153` and `2606:50c0:8003::153`. Add a `www` CNAME to `barbuz.github.io`. On Cloudflare, every one of these must stay **DNS only** - the proxy breaks GitHub's certificate issuance.
2. Settings → Pages → Custom domain: enter the domain and save. With a custom Actions workflow no `CNAME` file is created or needed.
3. Wait for the certificate to be issued, then tick **Enforce HTTPS**.

Because the origin changes, an installed copy on the old URL keeps its own IndexedDB and starts empty on the new one. Before switching, use **export all maps** in the old URL's landing page footer to pack the whole collection into one `.muap`, then add that file on the new origin: every map and its reference points imports in one step.

## Deploying to GitHub Pages

`.github/workflows/deploy.yml` builds and publishes on every push to `main`. It runs `npm ci`, `npm run build` and the Pages actions, so there is nothing to do by hand beyond setting the repository's Pages source:

1. Push your code to GitHub.
2. Settings → Pages → **Source**: "GitHub Actions".
3. Push to `main` (or run the workflow manually) to deploy.

`npm run deploy` is an alternative that builds and pushes to a `gh-pages` branch. It only serves the site if the Pages source is set to that branch instead, so pick one route, not both.

A deployment replaces the service worker's cache, not the user's data: maps and reference points live in IndexedDB and survive every deploy. Tags and release notes are produced by [`tag-release.yml`](.github/workflows/tag-release.yml); see the versioning rules in [AGENTS.md](AGENTS.md#versioning).

## Testing an Offline Build

1. `npm run build && npm run preview`
2. Open the preview URL, then DevTools → Application → Service Workers and tick **Offline**.
3. Reload: the app shell should come from the precached copy, and your maps from IndexedDB.

The precached shell is served without touching the network, so a slow launch on a poor connection means the cache or the worker registration is missing, not that the network is slow. Opening the app once while online repairs both.
