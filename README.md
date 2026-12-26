# Muaps - Maps usually are paper sheets

*Muaps* is short for **Maps usually are paper sheets**, and these are maps with **u** in them.

A Progressive Web App for georeferencing map photos and viewing your GPS position on them, even offline.

## Features

- 📷 **Add a photo or a PDF** of a paper map and keep it in the browser
- 📍 **Georeference it** with two, three or more reference points
- 🧭 **See your GPS position** on the image in real time, with an accuracy ring and an off-map arrow
- 📱 **Built for the field** - pinch-zoom, double-tap zoom, pan and rotate
- 🔌 **Works offline** - no server, no account, everything in IndexedDB
- 🗺️ **Ground a point on OpenStreetMap** side by side with the photo
- 🌐 **Optional coordinate grid** - a real lat/lon graticule that refines as you zoom in
- 🎨 **Per-map overlay colour** for maps whose imagery swallows the default blue
- 📤 **Share a map as one file** (`.muap`), or export the whole library at once
- 📲 **Installable and shareable** - home-screen install; on Android, share a map file straight into the app
- 🧪 **Try it without a map** - the introduction demo (`#demo`) needs no photo and no saved data

## Quick Start

```bash
npm install          # Install dependencies
npm run dev          # Start the dev server (HTTPS, reachable over the LAN)
npm run build        # Build to dist/
npm test             # Unit and component tests
```

Deployment, the `muaps.app` custom domain and the icon pipeline are in [SETUP.md](SETUP.md).

### Install the app
Muaps is a PWA, so it can be installed from the browser. On Android and desktop Chromium the landing page offers **Install** once the browser reports the app is installable; on iOS Safari, use Share → **Add to Home Screen**. On Android Firefox, install from the browser menu. Installing keeps the app shell and your maps available offline - the PDF reader is fetched alongside the install too, so you can import a PDF on a later launch with no connection - and it is required for the Android "share to Muaps" and desktop "open with Muaps" routes. On iOS it matters for a second reason: Safari removes a site's stored data when it has not been used for about a week, and a site added to the home screen is exempt, so installing is what keeps your saved maps. The prompt can be dismissed.

## How It Works

### Try the demo first
The landing page's **See how it works** button opens a short introduction demo at `#demo`; the **?** button in the bottom-right corner opens the full guide, which links to the same tutorial. The demo draws a sample map with one known point and starts the location watch as soon as it opens, so the intro's **Next** skips the waiting step when a fix is already available. The drawing opens fitted to the whole screen and never zooms in, so you can pan and zoom as you like.

Once a fix arrives, tap the ring at the centre and choose **I'm here**: the demo opens the same point sheet as the viewer, adds your location as a second point, fits the map from the two, and puts your dot on the ring. The dot then moves with you, and after the fit you can add and edit points on the drawing through the viewer's normal flow - still in memory only. A single panel walks through the sequence (the reference point, the dot, the two modes, what to do if the position looks off) and ends with **Add a real map**. The demo reuses the viewer's canvas, flags and menu, keeps only the menu items that act on the drawing, and its recenter button is the viewer's own; **Add a real map**, **Quit** or **Exit** returns to the landing page. Nothing is written.

### 1. Add a Map
On the landing page, use the camera or file upload to add a map image or PDF. On an empty library, the **Add a photo of a map, or a PDF, to begin** prompt opens the same picker. A PDF is rasterised to an image when you add it; if it has more than one page, a preview with a page slider lets you pick the right one. The reader that does this is kept on the device from install, so adding a PDF works offline. Everything is stored locally in IndexedDB.

Each import offers a name prefilled with a readable version of the filename, so `IMG_20231114_123456.jpg` arrives as "14 Nov 2023" rather than the raw camera code. Accept it with **Import**, or edit it first. The new map then opens in the viewer, ready for reference points. An import that brings several maps at once - a library file, or several files picked together - stays on the landing page, where the new cards are. Rename a map later with the pencil on its card or **Rename** in the viewer menu; the `.muap` export uses the current name.

### 2. Add Reference Points
Open **Reference points** (the flag button, top-left), then tap the map image where a point is. A bottom sheet asks for its real-world position, with the live fix and its accuracy shown above the actions:

- 📍 **I'm here** uses your current GPS location
- 🗺️ **Use online map** shows the photo and OpenStreetMap side by side to ground a point (map tiles need internet)
- ⌨️ **Enter coordinates** accepts a typed latitude/longitude pair

Tap outside the sheet to cancel. Two points fit a scale-and-rotate map, three fit a full affine fit, and four or more fit a smooth local warp.

Tap an existing flag to edit it. The same sheet opens, with the point's own coordinates at the top and the same three methods, so a point can be fixed however it was first placed. **Move on image** taps a new spot on the photo and **Done** commits it, and **Delete point** removes the point. Editing the ground position keeps the flag where it is; moving the flag keeps its real-world position. Every change, a delete included, offers **Undo** in the toast, so nothing asks for a separate confirmation.

### 3. View Your Location
Once reference points are set, your GPS position appears on the map image automatically:

- **A dot** shows your current position
- **Circle** indicates GPS accuracy
- **Arrow on the map edge** points toward your position when it falls outside the map image
- Updates in real-time as you move

The position dot, its accuracy ring, the reference-point flags and the grid all share one colour per map. The default is blue; when that colour disappears into the imagery, open the viewer menu and choose **Color**. The picker is a compact sheet at the bottom of the screen with one **Color** slider, so the map and its markers stay visible while you slide through the spectrum. Changes preview immediately, **Save** stores them, and **Cancel** restores the old colour. Flag numbers and the other white details stay white, and every colour in the spectrum is dark enough to keep them readable. The setting is stored with the map, so it survives reopening and travels in the `.muap` export.

The **Grid** button overlays a real latitude/longitude graticule on the map. Lines land on round coordinate values (e.g. 45.63 / 45.64), with the fewest decimals the map's extent allows, and the visible density adapts to zoom: zooming in reveals progressively finer lines and zooming out hides them, while the line values themselves never change. The grid is clipped to the image and drawn under the reference points, and it is regenerated only when the reference points or image change - never while panning, zooming or tracking GPS. On a 4+ point map the lines are smooth curves that follow the moving-least-squares warp.

On the landing page, maps are grouped into three sections: **Maps here** (maps whose footprint contains your current location), **Incomplete** (fewer than two points, so not yet georeferenced), and **Other maps**. Each section is labelled **Sort by** and offers distance, map size, last modified and name, with an ascending/descending toggle. Options that cannot work for a section's maps are disabled: size and distance need a georeferenced footprint, so they are greyed out in **Incomplete**. The distance on a card is always measured to the map's centre ("... from map centre") - the same distance the "Distance" sort uses, so a card's badge and its position always agree - and it is shown on every georeferenced card rather than as a containment claim. The page updates as you move. The location watch starts only once there is at least one map to classify, so a first visit to an empty library shows the empty state without asking for location; opening a map or the demo is what asks.

### 4. Export and Import a Map
**Export map** in the viewer menu saves the map as a single `.muap` file: the original image plus every reference point. The file is a plain ZIP holding the image and a `map.json`, and it never stores the fitted transform - that is recomputed from the reference points on import, so a map always reopens with the current georeferencing. The `map.json` is compressed and the image is stored as-is (it is already a compressed format). An archive is read defensively: each entry's CRC-32 and size are checked, entry names cannot escape the archive, and an oversized archive is refused before it is decompressed.

How the file leaves the app depends on the browser. Where the share sheet accepts a `.muap` (iOS Safari), **Export map** offers the sheet, carrying the message that tells the recipient how to open it. Chrome and other Chromium browsers only pass a fixed list of file types through Web Share - images, audio, video, PDF, plain text and a few others - so they download the archive instead and then show a dialog with **Copy message**, which puts that same message on the clipboard ready to paste alongside the file. On Android, send the downloaded file from Files or the download notification.

To import one, add it like any other map; Muaps recognises the `.muap` file and stores the map and its points in one step. The message points at [muaps.app/#add-muap](https://muaps.app/#add-muap), which opens Muaps already asking for the file. An **installed** Muaps also registers as a share target on Android - share a `.muap`, image or PDF from Files, a chat app or Drive, and Muaps opens and imports it - and as a handler for `.muap` files on desktop ChromeOS, macOS, Windows and Linux, so opening one from the file manager launches Muaps and imports it. iOS supports neither receiving route, so the file picker is the only import path there. Because a `.muap` is a ZIP, Android may also offer Muaps for ordinary ZIP files; Muaps tells you when a file is not a Muaps map. A file written by a newer Muaps still imports on a best-effort basis, with a warning.

The whole library can travel as one file: **export all maps** in the landing page's footer builds a single `.muap` holding every map, each as a complete archive of its own, so a zip tool shows ordinary `.muap` files inside and each one imports through the same path as a single map. A progress pill reports which map is being packed. Add the file with **Add a map** and every map in it is imported; a map that fails is reported and the rest still land. A library is capped at 200 maps and 256 MB, and **Export map** in the viewer stays the way to send one map to somebody.

## Transform Methods

The app uses different mathematical transformations based on the number of reference points:

- **2 points**: Similarity transform (translation, rotation, uniform scale).
- **3 points**: Affine transform (adds independent x/y scale and shear).
- **4+ points**: Affine Moving Least Squares. A local warp for maps that are deliberately *not* to scale - metro maps (straightened lines, equalised station spacing) and ski panoramas (exaggerated relief) - where no single global model fits. It is smooth, locally supported and interpolating: a correction in one valley or line does not ripple across the map, and the warp passes exactly through every hand-placed point. Each point's stored GPS `accuracy` (metres) softens it; a point with no accuracy is treated as exact. With four points the warp is already well-posed and reduces exactly to the affine fit when the map has no warp, so it is safe as the floor of the ladder.

The models are fitted in a local metric plane rather than in raw degrees (degree space is anisotropic by `cos(lat)`), so they stay accurate at any latitude. The first two share one representation - a 3x3 homogeneous matrix plus the plane's origin - and a single `Georeference` object exposes `geoToUV`/`uvToGeo`, a footprint extent and a fold check, so every consumer holds one shape whether the map is a matrix model or a warp. The footprint of a warp is a least-squares affine fit of the same points, because the local warp extrapolates badly past its control points; it keeps an anisotropic map's true proportions instead of forcing a square footprint. A folded warp - a misplaced point - is flagged as a likely error, and so is a near-collinear layout, where a few metres of GPS error can flip the determinant.

No third-party matrix library is used: the hand-rolled solvers match numpy to ~1e-15 degrees and the app is offline-first, so a dependency such as mathjs (712 KB min) is not worth it. Longitudes are wrapped into `[-180, 180)` when projecting, so a map crossing the antimeridian fits correctly instead of being linearised the long way round the globe. Reference points with missing or non-finite coordinates are rejected rather than silently producing a wrong transform.

## Browser Compatibility

- **Desktop**: Chrome, Edge, Firefox, Safari (latest versions)
- **Mobile**: iOS Safari 15+, Chrome Android 80+, Firefox for Android (GPS has [known browser bugs](#known-gps-issues))
- **Required**: IndexedDB, Geolocation API, Canvas, Touch Events
- **Sending and receiving maps**: exporting and importing a `.muap` works everywhere through the file picker; the native share sheet, the Android share target and the desktop file handler are each available only where the browser provides the API. The details are in [Export and Import a Map](#4-export-and-import-a-map).

## Known GPS issues

GPS comes directly from the browser's Geolocation API, and some browsers have bugs that can stop your position from appearing on the map, or make it wrong. These are browser bugs, not app bugs - the app cannot work around them, and there is no in-app fix. The current known cases are all in **Firefox for Android**:

- **Frozen position** - the same coordinate is reported over and over while the real position has moved. GeckoView replays Android's cached `getLastKnownLocation()` instead of waiting for a fresh fix, and reports it with a fresh timestamp, so nothing downstream can tell it is stale. See [bug 1765835](https://bugzilla.mozilla.org/show_bug.cgi?id=1765835) (fixed in GeckoView 106, then partially [reverted by bug 1803600](https://bugzilla.mozilla.org/show_bug.cgi?id=1803600) because requiring a fresh fix caused timeouts on some devices).
- **Coarse or wrong position** - the reported accuracy is very poor (hundreds of metres) and the position can be far off, usually because the cached fix above is a network/cell estimate rather than a GPS fix. See [bug 1790485](https://bugzilla.mozilla.org/show_bug.cgi?id=1790485).
- **Slow updates** - position callbacks arrive much less often than in Chrome. See [bug 1790405](https://bugzilla.mozilla.org/show_bug.cgi?id=1790405).

**Workarounds** (all on the device, none in the app):

- **Switch to another GPS app (e.g. Google Maps or Ingress) and back** - this makes Android acquire a fresh fix, which the next geolocation call then returns. This is the workaround most often reported to work.
- **Use a different browser** - Chrome for Android does not have these bugs.
- **Move somewhere with a clearer view of the sky** and wait for a real GPS fix.
- **Check the location permission** - grant precise (not approximate) location to the browser.

If your position is still wrong after these, it is the browser, not the app. Reporting it upstream (or switching browsers) is the only fix.

## If Something Goes Wrong

- **"Muaps couldn't load the PDF reader"** - the reader is downloaded in the background right after the app is installed, so importing a PDF offline normally works from the first launch. This message means that download has not finished yet - a very new install, or a connection that dropped while it ran. Reconnect and open the app once and it retries (a failed download is not remembered), or add a screenshot or an exported PNG of the page instead.
- **The installed app opens slowly, or fails with a connectivity error** - a launch is answered from the precached shell without touching the network, so this means the cache is missing or the worker is not controlling the launch. Open the app once while online: a new deployment installs a new worker and precaches its shell.
- **An old version is still showing after a deploy** - reload once; the browser checks for a new worker on every navigation. Clearing site data does **not** delete your maps, which live in IndexedDB, not in the service worker's caches.
- **"QuotaExceededError" when adding a map** - browser storage is full. Delete maps you no longer need; Safari is the most restrictive, especially on iOS, and installing to the home screen keeps the data from being evicted.
- **The position is frozen, coarse or slow** - see [Known GPS issues](#known-gps-issues).
- **Anything else** - **report a bug** in the viewer menu or the landing page footer. It opens the in-app form with a diagnostic log attached (build, mode, permission, the fix, the model, every reference point), so the report carries what a report needs. Coordinates are included, so read the log before sending if that matters.

## Contributing

Contributions are welcome! This is an open-source project designed for outdoor navigation, hiking, orienteering, and any scenario where you need to see your position on a custom map.

```bash
npm ci                   # Install exactly what CI installs
npm run dev              # Dev server
npm test                 # Unit and component tests (vitest, jsdom)
npm run test:coverage    # Enforce the per-file line thresholds
```

Architecture, conventions, the test doubles, the service worker and the georeferencing internals live in [AGENTS.md](AGENTS.md), which is also the file to read before changing code. Coverage thresholds are configured in [`vitest.config.js`](vitest.config.js) and enforced by `npm run test:coverage`; they are never lowered.

**Releases** use CalVer (`YYYY.M.PATCH`) in `package.json`. A user-facing PR bumps it exactly once, in that PR - a change that alters what a user can see or do. Docs, tests and CI do not bump. The [`tag-release` workflow](.github/workflows/tag-release.yml) tags the merge commit and publishes the release notes, so never tag by hand. The build id is the commit SHA, injected at build time; `DB_VERSION` in `src/lib/db.js` tracks the IndexedDB schema only. The full rules are in [AGENTS.md](AGENTS.md#versioning).

## Documentation

- [SETUP.md](SETUP.md) - deploying to GitHub Pages, the custom domain, the icon pipeline
- [AGENTS.md](AGENTS.md) - architecture, conventions, versioning and testing internals
- [docs/GROWTH.md](docs/GROWTH.md) - working growth plan (positioning, beachheads, launch phases)

## Licence

MIT - see [LICENSE](LICENSE). The licence covers the code, not the app's icons or the barbuz mark; see [NOTICE](NOTICE).
