# Instructions for Setting Up muaps

## Icon Setup

The icon set is generated from the brand mark. `npm run mark` draws `src/lib/brand-mark.svg` from `scripts/gen-mark.mjs`; `npm run icons` renders the icon set from that SVG:

```bash
npm run mark
npm run icons
```

That writes the favicon, the `any` and `maskable` PNGs, the iOS touch icon and `og.png` into `public/`. Edit the generator or the icon script and re-run them rather than touching those files.

## GitHub Pages Configuration

Before deploying, update `vite.config.js`:

1. Change the `base` path to match your repository name:
   ```js
   base: '/your-repo-name/',
   ```

2. Update `src/main.js` service worker path to match:
   ```js
   navigator.serviceWorker.register('/your-repo-name/sw.js')
   ```

3. Update `public/manifest.json` paths:
   ```json
   "start_url": "/your-repo-name/",
   "icons": [
     {
       "src": "/your-repo-name/icon-192.png",
       ...
     },
     {
       "src": "/your-repo-name/icon-512.png",
       ...
     }
   ]
   ```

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
