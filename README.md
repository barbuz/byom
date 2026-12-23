# Muaps - Maps usually are paper sheets

*Muaps* is short for **Maps usually are paper sheets**, and these are maps with **u** in them.

A Progressive Web App for georeferencing map photos and viewing your GPS location on them, even offline.

## ✨ Features

- 📷 **Load map images or PDFs** from camera or files
- 📍 **Set reference points** to georeference maps
- 🧭 **See your GPS location** on the map image in real-time
- 📱 **Mobile-first design** with pinch-zoom, double-tap zoom, pan, and rotate gestures
- 🔄 **Works offline** with IndexedDB storage
- 🗺️ **Uses OpenStreetMap** for coordinate selection
- ⚡ **No server required** - completely serverless PWA
- 🎯 **High accuracy** - similarity, affine or moving-least-squares transform by point count
- 🌐 **Optional coordinate grid** - overlay a real lat/lon graticule that refines as you zoom in
- 🎨 **Per-map overlay color** - recolour the flags, grid and position marker when a map's imagery needs it
- 📤 **Export a map as one file** - save a map and its reference points as a single `.muap` file to send to another Muaps user
- 📦 **Export the whole library** - pack every map into one file, for moving a collection to another device or a new address
- 📲 **Installable and shareable** - add Muaps to your home screen for offline use; on Android, share a map file straight into the installed app
- 🧪 **Try it without a map** - open the introduction demo (`#demo`) to place a point on a sample drawing and see your GPS dot on it; no map photo or saved data needed

## 🚀 Quick Start

```bash
# Install dependencies
npm install

# Run dev server
npm run dev

# Build for production
npm run build

# Deploy to GitHub Pages
npm run deploy
```

For detailed setup instructions, see [QUICKSTART.md](QUICKSTART.md)

### Name and deployment
The app is called **Muaps** and is deployed from `barbuz/muaps` at `muaps.app`. The former `barbuz.github.io/muaps/` address redirects to the custom domain. Maps and preferences live in origin-scoped browser storage, so a device that used the old address starts with an empty library on the new one: use **export all maps** in the old app's footer, add that file on `muaps.app`, then install from there.

### Install the app
Muaps is a PWA, so it can be installed from the browser. On Android and desktop Chromium the landing page offers **Install** once the browser reports the app is installable; on iOS Safari, use Share → **Add to Home Screen**. On Android Firefox, install from the browser menu. Installing keeps the app shell and your maps available offline, and it is required for the Android "share to Muaps" and desktop "open with Muaps" routes. On iOS it matters for a second reason: Safari removes a site's stored data when it has not been used for about a week, and a site added to the home screen is exempt, so installing is what keeps your saved maps. The prompt can be dismissed.

## 📖 How It Works

### Try the demo first
The landing page's **See how it works** button opens a short introduction demo at `#demo` (the **?** button in the bottom-right corner opens the full guide, which links to the same tutorial). It draws a sample map with one known point and starts the location watch as soon as it opens; tap **Next**, and if a fix is already available the waiting step is skipped. The drawing opens fitted to the whole screen and does not zoom in when the fix arrives, so you can pan and zoom as you like. The known flag stays hidden until the "Add a reference point" step. On a computer, the demo notes that Muaps is made for mobile GPS and that the location is often approximate and does not move. Once a fix arrives, tap the ring at the centre and choose **I'm here**: the demo opens the same point sheet as the viewer, adds your location as a second point, fits the map from the two, and puts your dot on the ring. The dot then moves with you. A single panel walks through a short sequence — the reference point, the dot, the two modes, what to do if the position looks off — and only at the end offers **Add a real map**. The modes step explains points mode and view mode, and the flag button unlocks after the fit so you can try it. The last message opens an in-app guide overlay (scrollable, with a close button) that explains what more points do and how to place them well. After the fit, tapping the map or a flag uses the viewer's normal add and edit flow, still in memory. The demo reuses the viewer's canvas, flags, menu and center-on-me button. The menu keeps Color and Grid, which act on the drawing, and leaves out the actions that need a saved map (Rename, Debug, Export). Nothing is written: the drawing and its points stay in memory, and **Add a real map**, **Quit** or **Exit** returns to the landing page.

### 1. Add a Map
On the landing page, use the camera or file upload to add a map image or PDF. On an empty library, the **Add a photo of a map, or a PDF, to begin** prompt opens the same picker. A PDF is rasterised to an image when you add it; if it has more than one page, a preview with a page slider lets you pick the right one. Everything is stored locally in IndexedDB.

Each import offers a name prefilled with a readable version of the filename, so `IMG_20231114_123456.jpg` arrives as "14 Nov 2023" rather than the raw camera code. Accept it with **Import**, or edit it first. Rename a map later with the pencil on its card or the **Rename** item in the viewer menu; the `.muap` export uses the current name.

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

GPS is best-effort and comes straight from the browser, so a known browser bug can prevent it from working at all. See [Known GPS issues](#known-gps-issues) below.

The **Grid** button overlays a real latitude/longitude graticule on the map. Lines land on round coordinate values (e.g. 45.63 / 45.64), with the fewest decimals the map's extent allows, and the visible density adapts to zoom: zooming in reveals progressively finer lines and zooming out hides them, while the line values themselves never change. The grid is clipped to the image and drawn under the reference points, and it is regenerated only when the reference points or image change - never while panning, zooming or tracking GPS. On a 4+ point map the lines are smooth curves that follow the moving-least-squares warp.

On the landing page, maps are grouped into three sections: **Maps here** (maps whose footprint contains your current location), **Incomplete** (fewer than two points, so not yet georeferenced), and **Other maps**. Each section is labelled **Sort by** and offers distance, map size, last modified and name, with an ascending/descending toggle. Options that cannot work for a section's maps are disabled: size and distance need a georeferenced footprint, so they are greyed out in **Incomplete**. The distance on a card is always measured to the map's centre ("… from map centre") — the same distance the "Distance" sort uses, so a card's badge and its position always agree — and it is shown on every georeferenced card rather than as a containment claim. The page updates as you move. The location watch starts only once there is at least one map to classify, so a first visit to an empty library shows the empty state without asking for location; opening a map or the demo is what asks.

### 4. Export a Map
The **Export map** action in the viewer menu saves the map as a single `.muap` file: the original image plus every reference point. The file is a plain ZIP holding the image and a `map.json`, and it never stores the fitted transform — that is recomputed from the reference points on import, so a map always reopens with the current georeferencing. The `map.json` is compressed and the image is stored as-is (it is already a compressed format). Archives use the `.muap` extension.

Where the browser accepts a `.muap` file in its native share sheet (iOS Safari), **Export map** offers the sheet, carrying the message that tells the recipient how to open it. Chrome and other Chromium browsers only pass a fixed list of file types through Web Share — images, audio, video, PDF, plain text and a few others — so they reject the archive and the app downloads it instead, then shows a toast with **Copy message**, which puts that same message on the clipboard ready to paste alongside the file. On Android, send the downloaded file from Files or the download notification.

To import one, add it like any other map (camera or files); Muaps recognises the `.muap` file and stores the map and its points in one step. The message points at [barbuz.github.io/muaps/#add-muap](https://barbuz.github.io/muaps/#add-muap), which opens Muaps already asking for the file, so a recipient installs and reads nothing first. An **installed** Muaps also registers as a share target on Android: share a `.muap`, image or PDF from Files, a chat app or Drive, and Muaps opens and imports it. Because a `.muap` is a ZIP, Android may also offer Muaps for ordinary ZIP files; Muaps tells you when a file is not a Muaps map. On desktop ChromeOS/macOS/Windows/Linux, an **installed** Muaps registers as a handler for `.muap` files, so opening one from the file manager launches Muaps and imports it directly (the File Handling API; it is desktop-only). iOS supports neither receiving route, so the file picker is the only import path there. A file written by a newer Muaps still imports on a best-effort basis, with a warning. An archive is read defensively: each entry's CRC-32 and size are checked, entry names cannot escape the archive, and an oversized archive is refused before it is decompressed. Picking a file that is not a Muaps archive at all gives a specific "not a Muaps map file" message rather than a generic failure.

The whole library can travel as one file: **export all maps** in the landing page's footer builds a single `.muap` holding every map, each as a complete archive of its own, so a zip tool shows ordinary `.muap` files inside and each one imports through the same path as a single map. A progress pill reports which map is being packed. Add the file with **Add a map** and every map in it is imported; a map that fails is reported and the rest still land. A library is capped at 200 maps and 256 MB, and **Export map** in the viewer stays the way to send one map to somebody.

## 🔬 Transform Methods

The app uses different mathematical transformations based on the number of reference points. The first two share the same representation - a 3x3 homogeneous matrix mapping image pixels to local east/north metres, plus the metric plane's origin - and are fitted in that metric plane rather than raw degrees, so they stay accurate at any latitude and map rotation. A single `Georeference` object (built by `createGeoreference`) exposes `geoToUV`/`uvToGeo` plus a footprint extent and a fold check, so every consumer holds one shape whether the map is projective or not.

- **2 points**: Similarity transform (translation, rotation, uniform scale).
- **3 points**: Affine transform (adds independent x/y scale and shear).
- **4+ points**: Affine Moving Least Squares (MLS). A local warp for maps that are deliberately *not* to scale - metro maps (straightened lines, equalised station spacing) and ski panoramas (exaggerated relief) - where no single global model fits. It is smooth, locally supported and interpolating: a correction in one valley or line does not ripple across the map, and the warp passes exactly through every hand-placed point. Each point's stored GPS `accuracy` (metres) softens it by `w = 1 / (accuracy + distance)²`; a point with no accuracy is treated as exact. With four points the warp is already well posed and reduces exactly to the affine fit when the map has no warp, so it is safe as the floor of the ladder. The footprint extent is a least-squares affine fit of the same points (the local warp extrapolates badly past its control points), which keeps an anisotropic map's true proportions instead of forcing a square footprint; it degrades to a similarity fit if the control points are near-collinear, and a folded warp - a misplaced point - is flagged as a likely error.

No third-party matrix library is used: the hand-rolled solvers match numpy to ~1e-15 degrees and the app is offline-first, so a dependency such as mathjs (712 KB min) is not worth it. Keep any future least-squares fit on QR/SVD rather than normal equations (`cond(AᵀA)` hits the float64 floor).

Longitudes are wrapped into `[-180, 180)` when projecting, so a map crossing the antimeridian fits correctly instead of being linearised the long way round the globe. Reference points with missing or non-finite coordinates are rejected rather than silently producing a wrong transform.

## 📁 Project Structure

```
muaps/
├── src/
│   ├── App.svelte                    # Main app with routing
│   ├── MapList.svelte                # Landing page: near/incomplete/other sections
│   ├── MapViewer.svelte              # Full-screen viewer with gestures
│   ├── ReferencePointPicker.svelte   # Reference point UI
│   ├── main.js                       # Entry point
│   ├── app.css                       # Global styles
│   └── lib/
│       ├── db.js                     # IndexedDB wrapper
│       ├── transforms.js             # Transform algorithms
│       ├── mapArchive.js             # `.muap` share format (ZIP read/write)
│       ├── libraryArchive.js         # Whole-library archive (many `.muap` in one)
│       ├── saveFile.js               # Share-sheet-or-download for a generated file
│       ├── mapMatch.js               # Landing-page containment/classification
│       ├── mapName.js                # Readable default names for imports
│       └── geolocation.js            # Shared GPS watch
├── public/
│   ├── manifest.json                 # PWA manifest
│   ├── sw.js                         # Service worker (version placeholders)
│   ├── favicon.svg                   # Generated by `npm run icons`
│   └── icon-*.png                    # Generated by `npm run icons`
├── .github/workflows/
│   └── deploy.yml                    # GitHub Actions deployment
├── index.html
├── package.json                      # App version (CalVer) - see Versioning
├── vite.config.js                    # Injects version + build id into sw.js
└── README.md
```

## 🛠️ Tech Stack

- **Svelte** - Reactive UI framework
- **Vite** - Build tool and dev server
- **MapLibre GL** - Map rendering for coordinate selection
- **fflate** - ZIP container for the `.muap` share format
- **IndexedDB** - Client-side storage (maps + reference points)
- **Canvas API** - Image rendering and transformations
- **Geolocation API** - GPS position tracking
- **Service Workers** - Offline support and caching

## 📱 Browser Compatibility

- **Desktop**: Chrome, Edge, Firefox, Safari (latest versions)
- **Mobile**: iOS Safari 15+, Chrome Android 80+, Firefox for Android (GPS has [known browser bugs](#known-gps-issues))
- **Required**: IndexedDB, Geolocation API, Canvas, Touch Events
- **Exporting and receiving maps**: **Export map** saves a `.muap` file. iOS Safari may offer the native share sheet; Chrome and other Chromium browsers only pass a fixed list of file types through Web Share, so they download the file instead. Reading a `.muap` works everywhere. An installed Muaps can receive files natively on Android (share target) and on desktop Chrome/Edge (ChromeOS, macOS, Windows, Linux; File Handling). iOS supports neither, so the file picker is the only import path there.

## 🐛 Known GPS issues

GPS comes directly from the browser's Geolocation API, and some browsers have bugs that can stop your position from appearing on the map, or make it wrong. These are browser bugs, not app bugs — the app cannot work around them, and there is no in-app fix. The current known cases are all in **Firefox for Android**:

- **Frozen position** — the same coordinate is reported over and over while the real position has moved. GeckoView replays Android's cached `getLastKnownLocation()` instead of waiting for a fresh fix, and reports it with a fresh timestamp, so nothing downstream can tell it is stale. See [bug 1765835](https://bugzilla.mozilla.org/show_bug.cgi?id=1765835) (fixed in GeckoView 106, then partially [reverted by bug 1803600](https://bugzilla.mozilla.org/show_bug.cgi?id=1803600) because requiring a fresh fix caused timeouts on some devices).
- **Coarse or wrong position** — the reported accuracy is very poor (hundreds of metres) and the position can be far off, usually because the cached fix above is a network/cell estimate rather than a GPS fix. See [bug 1790485](https://bugzilla.mozilla.org/show_bug.cgi?id=1790485).
- **Slow updates** — position callbacks arrive much less often than in Chrome. See [bug 1790405](https://bugzilla.mozilla.org/show_bug.cgi?id=1790405).

**Workarounds** (all on the device, none in the app):

- **Switch to another GPS app (e.g. Google Maps or Ingress) and back** — this makes Android acquire a fresh fix, which the next geolocation call then returns. This is the workaround most often reported to work.
- **Use a different browser** — Chrome for Android does not have these bugs.
- **Move somewhere with a clearer view of the sky** and wait for a real GPS fix.
- **Check the location permission** — grant precise (not approximate) location to the browser.

If your position is still wrong after these, it is the browser, not the app. Reporting it upstream (or switching browsers) is the only fix.

## 📝 Documentation

- [QUICKSTART.md](QUICKSTART.md) - Comprehensive getting started guide
- [SETUP.md](SETUP.md) - Deployment and configuration instructions
- [docs/GROWTH.md](docs/GROWTH.md) - Working growth plan (positioning, beachheads, launch phases)

## 🔖 Versioning

There are two independent identifiers, and one you should leave alone:

| Identifier | Where | Meaning | Changes |
| --- | --- | --- | --- |
| App version | `package.json` → `version` | Release identity, shown in the UI footer | Once per user-facing PR |
| Build id | Commit SHA, read by `vite.config.js` | Cache-busting key for the app shell | Automatically, every deploy |
| `DB_VERSION` | `src/lib/db.js` | IndexedDB schema version | Only with a schema migration |

**App version — CalVer (`YYYY.M.PATCH`).** The leading number is the release
year and the middle number is the month. The last number is a patch counter,
starting at `0` each month and incrementing for subsequent releases that month:

```
2026.9.0    first release in September 2026
2026.9.1    second release that month
2026.10.0   first release in October 2026
```

CalVer suits a continuously deployed app with no public API: the version tells
you *when* rather than inventing a compatibility guarantee nobody consumes.

**A user-facing PR bumps the version exactly once, in that PR.** A change is
user-facing if it alters what a user can see or do — UI, behaviour, rendering,
georeferencing results, offline/service-worker behaviour. Internal-only changes
(tests, docs, CI, refactors with no behaviour change) do not bump. Keep the bump
to one commit — amend it rather than adding a second. Its position in the PR
does not matter for merge commits and squash merges, because the resulting
commit differs from the previous `main` either way. A rebase merge (or a direct
multi-commit push) is the exception: the workflow compares the new tip with its
parent, so it needs the bump in the last commit. Choose the next free patch
number when the PR is ready to merge: if another PR merged first, increment
again. Keep `package-lock.json` in sync (`npm install --package-lock-only`
updates both `version` fields). Take the number from the release date, not the
size of the change.

One bump per PR is what makes the patch counter count releases. A second bump
inside a branch jumps the number and leaves values that never get a tag, which
is how `2026.12.40` became `2026.12.47` across a single release.

The [`tag-release` workflow](.github/workflows/tag-release.yml) compares the
version against its parent commit, so it tags the merge commit of the PR that
carried the bump and publishes a Release with notes generated from everything
since the previous release. A user-facing PR that merges without a bump ships
untagged and is never counted. You do not run `git tag` by hand.

Because the version is mapped to `__APP_VERSION__` at build time
(see `vite.config.js`), it is rendered in the MapList footer. It names the last
release, not the exact deploy: a deploy whose PR did not bump (an internal-only
change) still shows that release's number. The commit SHA in the service-worker
cache name identifies the deploy.

**Automated tagging.** On every push to `main` that touches `package.json`, the
`tag-release` workflow compares the version against its parent commit's. If it
changed, the workflow validates the format, creates an annotated tag
`v<version>`, and publishes a Release with generated notes. The tag points at
the merge commit on `main` — the same commit the deploy workflow builds from,
and whose SHA becomes the `BUILD_ID` in the service worker cache name.

It is safe to re-run. A tag that already exists is detected and skipped, so a
retry or a manual `workflow_dispatch` cannot produce a duplicate tag or a
duplicate Release, and runs are serialized by a `tag-release` concurrency
group. Because the version is checked against the *previous* commit, tags
appear once per version bump rather than on every merge.

**Build id — the commit SHA, never hand-edited.** `vite.config.js` substitutes
it into `public/sw.js`, producing a cache name of the form
`muaps-shell-<APP_VERSION>-<BUILD_ID>`. A new cache name is what causes the
browser to install the new service worker and retire the previous shell. The
SHA is unique per deploy by construction, so there is no counter to forget;
local builds fall back to a timestamp, and each dev server run gets its own id
so development never serves a stale shell.

The registration in `src/main.js` runs on every load. When the script URL and
options are unchanged it resolves from the existing registration without a
network request, so it is not what makes a deploy visible: the browser checks
for a new worker on every navigation to a page in scope, and a deploy is picked
up on the next launch. The call is still what installs the worker on a first
visit and what repairs a registration the browser has dropped.
`updateViaCache: 'none'` is kept as a guard for a future import. It does not
affect `sw.js` itself — the default already revalidates the worker script, and
only `importScripts` follows the HTTP cache, so GitHub Pages' `max-age=600` can
pin an import but never the worker. The check is background, and if it fails
(for example offline) the current worker keeps serving the app.

The app uses **two** caches, and the distinction matters:

- `muaps-shell-*` — `index.html`, the manifest and the fixed-URL icons.
  Versioned per deployment and purged on activate, otherwise `index.html`
  would be served from the cache forever and new deploys would be invisible.
  A launch is answered from this cache alone, never from the network, so an
  installed app opens instantly even on a poor connection.
- `muaps-assets` — content-hashed bundles, styles and images (e.g.
  `assets/index-CTeZ7-mB.js`). Deliberately **not** versioned: a content-hashed
  URL can never be stale, and retaining it means a tab left open across a
  deployment can still resolve the filenames it was built against. Cleanup is
  scoped to the `muaps-shell-` prefix so this cache survives updates. The
  entry JS/CSS that `index.html` loads is precached here at install time
  (`BUNDLE_ASSETS`, injected by the build), so the first offline launch does
  not need the network for the app itself either.

**`DB_VERSION` is unrelated to releases.** It tracks the shape of the IndexedDB
schema, not the app's version, and it is never purged by a service worker
update — the user's map images and reference points survive every deploy.
Raise it only when the schema changes, and pair the change with a migration in
`onupgradeneeded`.

## 🧪 Testing

Run the unit and integration test suite:

```bash
npm test                 # vitest run
npm run test:watch      # watch mode
npm run test:coverage    # vitest run --coverage, enforces coverage thresholds
```

`npm run test:coverage` measures coverage with the v8 provider and enforces **per-file line thresholds** configured in [`vitest.config.js`](vitest.config.js). The thresholds are the measured post-Svelte-5-migration values: Svelte 5's compiler emits far more instrumented statements per authored line than Svelte 4's, so Svelte-component line coverage is structurally lower despite the same underlying test coverage (MapViewer/MapList were 99%+ under Svelte 4). Values:

| File | Threshold (lines) |
| --- | --- |
| `src/lib/transforms.js` | 100% |
| `src/lib/mapMatch.js` | 100% |
| `src/lib/mapName.js` | 100% |
| `src/lib/geolocation.js` | 100% |
| `src/lib/viewport.js` | 99% |
| `src/lib/draw.js` | 99% |
| `src/lib/db.js` | 100% |
| `src/components/UserPositionMarker.svelte` | 100% |
| `src/MapViewer.svelte` | 93% |
| `src/MapList.svelte` | 95% |

`reportOnFailure` is enabled, so a threshold failure still produces a report to help diagnose regressions. A run that misses a threshold exits non-zero and breaks CI.


### How the mocks work

jsdom alone cannot exercise the browser APIs the app uses, so the suite relies on a small set of test doubles:

- **Canvas 2D context stub** - jsdom has no real 2D context. `tests/setup.js` installs a recorded `HTMLCanvasElement.getContext` stub that captures every draw call as `[method, args]` sequences (exposed via `globalThis.__canvasTestUtil`), so draw code can be asserted without a real canvas.
- **Fake `Image`** - jsdom's `Image` never fires `load`, so `tests/setup.js` provides a `FakeImage` class whose setter fires `onload` on a microtask;tests subclass it to set `width`/`height` (see `MapViewer.test.js`).
- **Geolocation stub** - `navigator.geolocation` is replaced with a stub that records `watchPosition`/`getCurrentPosition` callbacks;tests drive positions via `globalThis.__geolocationTestUtil` (`emitWatchPosition`, `emitCurrentPosition`, `emitWatchError`, and more.). `UserPositionMarker` starts a watch on mount - tests assertthe options, fire positions,,and verify cleanup on destroy.
- **MapLibre mock** - `MapViewer`'s "Select on Map" flow dynamically imports `maplibre-gl`; the component tests mock that module with fake `Map`/`Marker` classes (captured in `maplibreState`) so OSM coordinate selection can be driven headless.
- **fake-indexeddb** - the `db` layer is tested against a real-ish IndexedDB via `fake-indexeddb/auto` (installed in `tests/setup.js`.). `MapViewer` and `MapList` flows mock `src/lib/db.js` directly for speed.
- **`URL.createObjectURL`** - jsdom lacks it;the setup installs a stable fake for blob URLs.
- **Fake service-worker scope** - `src/sw.test.js` reads `public/sw.js` and evaluates it with fake `self`, `caches` and `fetch` objects, so the worker's cache routing (shell-only navigation, precached entry bundle) is tested without a browser.


Covered-but-unreachable,browser-only/build-infrastructure files (`src/main.js` - app bootstrap plus service-worker registration,, `public/sw.js` - service worker,, `svelte.config.js` - build config) are excluded from coverage via `coverage.exclude` in `vitest.config.js`,and each is also marked with inline `/* v8 ignore start/stop */` comments documenting why it carries no coverage. `public/sw.js` is exercised by `src/sw.test.js` through that fake scope.


## 🤝 Contributing

Contributions are welcome! This is an open-source project designed for outdoor navigation, hiking, orienteering, and any scenario where you need to see your position on a custom map.

## 📄 Licence

MIT — see [LICENSE](LICENSE). The licence covers the code, not the app's icons or the barbuz mark; see [NOTICE](NOTICE).
