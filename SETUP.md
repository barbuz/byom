# Instructions for Setting Up Muaps

## Icon Setup

The icon set is generated from the brand mark. `npm run mark` draws `src/lib/brand-mark.svg` from `scripts/gen-mark.mjs`; `npm run icons` renders the icon set from that SVG:

```bash
npm run mark
npm run icons
```

That writes the favicon, the `any` and `maskable` PNGs, the iOS touch icon and `og.png` into `public/`. Edit the generator or the icon script and re-run them rather than touching those files.

## Custom Domain

The app is served from the root of `muaps.app`: a GitHub Pages project site with
a custom domain serves at the domain root, not at `/<repo>/`. That is why
`vite.config.js` uses `base: '/'` and every path in `src/main.js`,
`public/manifest.json` and `public/sw.js` is root-relative. Deploying to a bare
`github.io/<repo>/` path again would mean changing all of them together.

To point a domain at the site:

1. At the DNS provider, create A records for the apex pointing at
   `185.199.108.153`, `185.199.109.153`, `185.199.110.153` and
   `185.199.111.153`, and optionally AAAA records pointing at
   `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153` and
   `2606:50c0:8003::153`. Add a `www` CNAME to `barbuz.github.io`. On Cloudflare,
   every one of these must stay **DNS only** — the proxy breaks GitHub's
   certificate issuance.
2. Settings → Pages → Custom domain: enter the domain and save. With a custom
   Actions workflow no `CNAME` file is created or needed.
3. Wait for the certificate to be issued, then tick **Enforce HTTPS**.

Because the origin changes, an installed copy on the old URL keeps its own
IndexedDB and starts empty on the new one. Before switching, use **export all
maps** in the old URL's landing page footer to pack the whole collection into one
`.muap`, then add that file on the new origin: every map and its reference points
imports in one step.

## Deploying to GitHub Pages

### Using GitHub Actions (Recommended)

1. Push your code to GitHub
2. Go to Settings → Pages
3. Under "Source", select "GitHub Actions"
4. Push to the `main` branch to trigger deployment

### Manual Deployment

```bash
npm run deploy
```

This will build and push to the `gh-pages` branch.

## Development

```bash
# Install dependencies
npm install

# Start dev server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

## Testing Offline Functionality

1. Build and serve the production version
2. Open browser DevTools
3. Go to Application → Service Workers
4. Check "Offline" mode
5. Reload the page - the app should still work
6. IndexedDB will persist your maps and reference points

## Browser Compatibility

- **Required**: Modern browsers with IndexedDB, Geolocation API, and Canvas support
- **Recommended**: Chrome/Edge/Safari/Firefox (latest versions)
- **Mobile**: iOS Safari 13+, Chrome Android 80+

## Known Limitations

- IndexedDB storage limits vary by browser (typically 50-100MB+)
- GPS accuracy depends on device hardware
- MapLibre map requires internet connection initially
- Service worker caching improves over time with usage
