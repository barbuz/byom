import { defineConfig, coverageConfigDefaults } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const browserCondition = () => ({
  name: 'muaps:browser-condition',
  config() {
    return {
      resolve: {
        // Vitest web-mode externalizes deps and loads them via Node. Without
        // the "browser" condition, svelte's exports map resolves to the SSR
        // runtime (`.  ./src/runtime/ssr.js`), where onMount is a no-op and
        // stubs @testing-library/svelte's expectations of client lifecycle hooks.
        conditions: ['browser'],
      },
    };
  },
});

// https://vitest.dev/config/
export default defineConfig({
  plugins: [svelte(), browserCondition()],
  // Keep in sync with vite.config.js: components read the release id from
  // package.json via this build-time define.
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.js'],
    include: ['src/**/*.test.js'],
    coverage: {
      provider: 'v8',
      reportOnFailure: true,
      // Browser-only/build-infrastructure files are excluded from coverage:
      // see the Testing section of README.md.
      exclude: [
        ...coverageConfigDefaults.exclude,
        'src/main.js',
        'public/sw.js',
        'svelte.config.js',
      ],
      // Per-file line-coverage thresholds.
      // Recalibrated after the Svelte 5 migration: Svelte 5 / vite-plugin-svelte v4
      // emits roughly 3x more instrumented statements per authored line than the
      // Svelte 4 / plugin v3 setup, so source-level line coverage for Svelte
      // components is structurally lower despite identical test coverage.
      // Values are the post-migration measured baselines (see README.md); raise as
      // coverage improves.
      thresholds: {
        perFile: true,
        'src/lib/transforms.js': { lines: 100 },
        'src/lib/mapMatch.js': { lines: 100 },
        'src/lib/overlayColor.js': { lines: 100 },
        'src/lib/coordinates.js': { lines: 100 },
        'src/lib/mapName.js': { lines: 100 },
        'src/lib/geolocation.js': { lines: 100 },
        'src/lib/viewport.js': { lines: 100 },
        'src/lib/flagMark.js': { lines: 100 },
        'src/lib/grid.js': { lines: 100 },
        'src/lib/demo.js': { lines: 100 },
        'src/lib/draw.js': { lines: 100 },
        'src/lib/feedback.js': { lines: 100 },
        'src/lib/db.js': { lines: 100 },
        'src/lib/grounding.js': { lines: 100 },
        'src/components/UserPositionMarker.svelte': { lines: 100 },
        'src/components/PdfPagePicker.svelte': { lines: 100 },
        'src/components/GroundingPanel.svelte': { lines: 100 },
        'src/components/FeedbackPage.svelte': { lines: 100 },
        'src/components/GroundingMap.svelte': { lines: 90 },
        'src/lib/pdf.js': { lines: 100 },
        'src/lib/mapArchive.js': { lines: 100 },
        // The writer's >256 MB guard would need 256 MB of test data.
        'src/lib/libraryArchive.js': { lines: 98 },
        'src/lib/saveFile.js': { lines: 100 },
        'src/lib/fileLaunch.js': { lines: 100 },
        'src/lib/pageTitle.js': { lines: 100 },
        'src/MapViewer.svelte': { lines:  94 },
        'src/MapList.svelte': { lines:  95 },
      },
    },
  },
});