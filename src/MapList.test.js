import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/svelte';
import { zipSync } from 'fflate';
import { flushPromises, FakeImage } from '../tests/setup.js';
import { buildMapArchive } from './lib/mapArchive.js';
import { buildLibraryArchive, readLibraryArchive } from './lib/libraryArchive.js';
import { clearFeedbackAttachment, getFeedbackAttachment } from './lib/feedback.js';
import MapList from './MapList.svelte';

const OriginalImage = globalThis.Image;

/** Build a store-only ZIP, the way `buildMapArchive` writes one. */
function zipStore(entries) {
  const files = {};
  for (const entry of entries) files[entry.name] = entry.data;
  return zipSync(files, { level: 0 });
}

const dbMocks = vi.hoisted(() => ({
  getAllMaps: vi.fn(),
  getAllReferencePoints: vi.fn(),
  addMap: vi.fn(async () => 1),
  importMap: vi.fn(async () => 1),
  deleteMap: vi.fn(async () => {}),
  renameMap: vi.fn(async (id, name) => ({ id, name })),
}));

vi.mock('./lib/db.js', () => dbMocks);

const pdfMocks = vi.hoisted(() => {
  class PdfReaderUnavailableError extends Error {}
  return {
    isPdfFile: vi.fn(() => false),
    loadPdf: vi.fn(),
    renderPdfPageToBlob: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
    // The real PdfPagePicker is rendered here, so the preview API must exist.
    renderPdfPageToCanvas: vi.fn(async () => ({ promise: Promise.resolve(), cancel: () => {} })),
    PREVIEW_DIMENSION: 1400,
    PdfReaderUnavailableError,
  };
});

vi.mock('./lib/pdf.js', () => pdfMocks);

const shareTargetMocks = vi.hoisted(() => ({
  consumeSharedFiles: vi.fn(async () => ({ status: null, files: [] })),
  clearShareTargetParam: vi.fn(),
}));

vi.mock('./lib/shareTarget.js', () => shareTargetMocks);

// Two reference points on an 800x600 image place the map around (8.005, 46.995).
const POINTS_NEAR = [
  { id: 1, mapId: 1, u: 0, v: 0, lon: 8.0, lat: 47.0, timestamp: 1 },
  { id: 2, mapId: 1, u: 1, v: 0, lon: 8.01, lat: 47.0, timestamp: 1 },
  { id: 3, mapId: 1, u: 0, v: 0.75, lon: 8.0, lat: 46.99, timestamp: 1 },
];

// A georeferenced map on the other side of the world: it stays in "Other maps".
const POINTS_FAR = [
  { id: 11, mapId: 2, u: 0, v: 0, lon: 20.0, lat: 10.0, timestamp: 1 },
  { id: 12, mapId: 2, u: 1, v: 0, lon: 20.01, lat: 10.0, timestamp: 1 },
  { id: 13, mapId: 2, u: 0, v: 0.75, lon: 20.0, lat: 9.99, timestamp: 1 },
];

const maps = [
  { id: 1, name: 'Downtown', thumbnail: 'data:image/jpeg;base64,AAA', timestamp: 1700000000000, imageWidth: 800, imageHeight: 600 },
  { id: 2, name: 'Harbor', thumbnail: 'data:image/jpeg;base64,BBB', timestamp: 1600000000000, imageWidth: 800, imageHeight: 600 },
  { id: 3, name: 'Unfinished', thumbnail: 'data:image/jpeg;base64,CCC', timestamp: 1500000000000, imageWidth: 800, imageHeight: 600 },
];

afterEach(() => {
  window.location.hash = '';
  clearFeedbackAttachment();
  delete window.launchQueue;
  delete navigator.storage;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  // clearAllMocks keeps mock implementations but not a plain `mockReturnValue`;
  // reset the PDF default so image tests are not treated as PDFs.
  pdfMocks.isPdfFile.mockReturnValue(false);
  shareTargetMocks.consumeSharedFiles.mockResolvedValue({ status: null, files: [] });
  globalThis.Image = OriginalImage;
});

function emitPosition(coords) {
  const ids = [...globalThis.__geolocationTestUtil.getWatchers().keys()];
  globalThis.__geolocationTestUtil.emitWatchPosition(ids[ids.length - 1], coords);
}

async function renderList({ withPosition = true } = {}) {
  dbMocks.getAllMaps.mockResolvedValue(maps.map((m) => ({ ...m })));
  dbMocks.getAllReferencePoints.mockResolvedValue([
    ...POINTS_NEAR,
    ...POINTS_FAR,
    { id: 4, mapId: 3, u: 0.1, v: 0.1, lon: 8.0, lat: 47.0, timestamp: 1 },
  ]);
  const result = render(MapList);
  if (withPosition) {
    // The watch starts only once the loaded library proves there is something
    // to classify, so wait for it before emitting the fix.
    await waitFor(() =>
      expect(globalThis.__geolocationTestUtil.getWatchers().size).toBeGreaterThan(0),
    );
    emitPosition({ latitude: 46.995, longitude: 8.005, accuracy: 10 });
  }
  return result;
}

describe('MapList sections', () => {
  it('shows empty state when there are no maps', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);
    expect(screen.getByRole('button', { name: /add a map/i })).toBeTruthy();
  });

  it('does not ask for location before there is a map to classify', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);
    // A brand-new visitor gets the empty state, not a permission prompt.
    expect(globalThis.__geolocationTestUtil.getWatchers().size).toBe(0);
  });

  it('offers the introduction demo from the empty state', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    fireEvent.click(screen.getByRole('button', { name: /see how it works/i }));
    expect(window.location.hash).toBe('#demo');
  });

  it('opens the file picker from the empty-state hint', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    const { container } = render(MapList);
    await screen.findByText(/no maps yet/i);

    const input = container.querySelector('input[type="file"]');
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /add a photo of a map/i }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('opens the full guide from the help button with the tutorial link', async () => {
    await renderList();
    await screen.findByText('Downtown');

    fireEvent.click(screen.getByRole('button', { name: /how it works/i }));
    await screen.findByRole('dialog', { name: /getting the best from Muaps/i });
    expect(screen.getByRole('link', { name: /short tutorial/i }).getAttribute('href')).toBe('#demo');
  });

  it('shows an alert when loading maps fails', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    dbMocks.getAllMaps.mockRejectedValue(new Error('boom'));
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Failed to load maps'));
    expect(screen.getByText(/no maps yet/i)).toBeTruthy();
  });

  it('explains when local storage is unavailable', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    dbMocks.getAllMaps.mockRejectedValueOnce(
      Object.assign(new Error('blocked'), { name: 'SecurityError' }),
    );
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
      expect.stringMatching(/Local storage is unavailable/),
    ));
    alertSpy.mockRestore();
  });

  it('renders the three sections with correct membership', async () => {
    await renderList();
    await screen.findByText('Downtown');
    // Map 1 contains the fix; map 2 is georeferenced but far; map 3 has too few
    // points to georeference.
    expect(screen.getByRole('heading', { name: /maps here/i })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /incomplete/i })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /other maps/i })).toBeTruthy();
    expect(screen.getByText('Downtown')).toBeTruthy();
    expect(screen.getByText('Harbor')).toBeTruthy();
    expect(screen.getByText('Unfinished')).toBeTruthy();
  });

  it('shows a spinner beside the waiting message before any fix arrives', async () => {
    dbMocks.getAllMaps.mockResolvedValue([{ ...maps[0] }]);
    dbMocks.getAllReferencePoints.mockResolvedValue([...POINTS_NEAR]);
    render(MapList);
    await screen.findByText('Downtown');
    const message = screen.getByText(/waiting for your location/i).closest('.section-message');
    expect(message.querySelector('svg.icon-spin')).toBeTruthy();
  });

  it('stops waiting when the location permission is denied', async () => {
    dbMocks.getAllMaps.mockResolvedValue([{ ...maps[0] }]);
    dbMocks.getAllReferencePoints.mockResolvedValue([...POINTS_NEAR]);
    render(MapList);
    await screen.findByText('Downtown');

    const ids = [...globalThis.__geolocationTestUtil.getWatchers().keys()];
    globalThis.__geolocationTestUtil.emitWatchError(ids[ids.length - 1], 'denied', 1);
    await flushPromises();

    expect(screen.getByText('Location unavailable.')).toBeTruthy();
    expect(screen.queryByText(/waiting for your location/i)).toBeNull();
    expect(document.querySelector('.section-message svg.icon-spin')).toBeNull();
  });

  it('starts watching the position once there are maps to classify', async () => {
    await renderList({ withPosition: false });
    await screen.findByText('Downtown');
    expect(globalThis.__geolocationTestUtil.getWatchers().size).toBe(1);
  });

  it('shows the distance to the map centre without an "On this map" claim', async () => {
    await renderList();
    await screen.findByText('Downtown');
    // The near map's badge is a plain centre distance, not a containment claim.
    expect(screen.queryByText(/on this map/i)).toBeNull();
    expect(screen.getAllByText(/from map centre$/).length).toBeGreaterThan(0);
  });

  it('renders map cards with name, date and delete button', async () => {
    await renderList();
    await screen.findByText('Downtown');
    const card = screen.getByRole('button', { name: /open map downtown/i });
    expect(card.hasAttribute('tabindex')).toBe(true);
    expect(
      screen.getAllByRole('button').some((b) => b.getAttribute('aria-label') === 'Delete map')
    ).toBe(true);
  });

  it('opens a map when the card is clicked or Enter is pressed', async () => {
    await renderList();
    await screen.findByText('Downtown');
    const card = screen.getByRole('button', { name: /open map downtown/i });

    fireEvent.click(card);
    expect(window.location.hash).toBe('#map/1');

    fireEvent.keyDown(card, { key: 'Enter' });
    expect(window.location.hash).toBe('#map/1');
  });

  it('renders the injected app version', async () => {
    await renderList();
    await screen.findByText('Downtown');
    expect(screen.getByText(`v${__APP_VERSION__}`)).toBeTruthy();
  });

  it('updates the classification when a new position is emitted', async () => {
    dbMocks.getAllMaps.mockResolvedValue([{ ...maps[0] }]);
    dbMocks.getAllReferencePoints.mockResolvedValue([...POINTS_NEAR]);
    render(MapList);
    await screen.findByText('Downtown');
    // No fix yet: the map sits in "Other maps".
    expect(screen.getByRole('heading', { name: /other maps/i })).toBeTruthy();

    emitPosition({ latitude: 46.995, longitude: 8.005, accuracy: 10 });
    await flushPromises();

    expect(screen.getByRole('heading', { name: /maps here/i })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /other maps/i })).toBeNull();
  });

  it('ignores a position move under the 5 m threshold', async () => {
    dbMocks.getAllMaps.mockResolvedValue([{ ...maps[0] }]);
    dbMocks.getAllReferencePoints.mockResolvedValue([...POINTS_NEAR]);
    render(MapList);
    await screen.findByText('Downtown');

    emitPosition({ latitude: 46.995, longitude: 8.005, accuracy: 10 });
    await flushPromises();
    expect(screen.getByRole('heading', { name: /maps here/i })).toBeTruthy();

    // ~1 m away: no recompute, so the section membership is unchanged.
    emitPosition({ latitude: 46.99501, longitude: 8.005, accuracy: 10 });
    await flushPromises();
    expect(screen.getByRole('heading', { name: /maps here/i })).toBeTruthy();
  });
});

describe('MapList sorting', () => {
  it('exposes the documented default sort options and direction', async () => {
    await renderList();
    await screen.findByText('Downtown');

    const nearSort = screen.getByLabelText(/sort maps here/i);
    expect(nearSort.value).toBe('size');
    // Every section offers every key, in the same order.
    expect([...nearSort.options].map((o) => o.value)).toEqual([
      'distance', 'size', 'lastModified', 'name',
    ]);
    // The near section is georeferenced, so nothing is disabled.
    expect([...nearSort.options].every((o) => !o.disabled)).toBe(true);

    const incompleteSort = screen.getByLabelText(/sort incomplete maps/i);
    expect(incompleteSort.value).toBe('lastModified');
    expect([...incompleteSort.options].map((o) => o.value)).toEqual([
      'distance', 'size', 'lastModified', 'name',
    ]);
    // Ungeoreferenced maps have no footprint, so size and distance are disabled.
    expect(
      Object.fromEntries([...incompleteSort.options].map((o) => [o.value, o.disabled])),
    ).toEqual({ distance: true, size: true, lastModified: false, name: false });

    const otherSort = screen.getByLabelText(/sort other maps/i);
    expect(otherSort.value).toBe('distance');

    // The controls are labelled "Sort".
    expect(screen.getAllByText('Sort')).toHaveLength(3);

    // Default direction follows the key: last-modified is newest-first (↓).
    const incompleteDirection = screen.getByLabelText(/sort direction for incomplete maps/i);
    expect(incompleteDirection.textContent.trim()).toBe('↓');
    const otherDirection = screen.getByLabelText(/sort direction for other maps/i);
    expect(otherDirection.textContent.trim()).toBe('↑');
  });

  it('reorders a section when the sort control changes', async () => {
    // Two incomplete maps with distinct names, so a name sort is observable.
    dbMocks.getAllMaps.mockResolvedValue([
      { id: 1, name: 'Zulu', thumbnail: 'a', timestamp: 2, imageWidth: 800, imageHeight: 600 },
      { id: 2, name: 'Alpha', thumbnail: 'b', timestamp: 1, imageWidth: 800, imageHeight: 600 },
    ]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText('Zulu');

    const section = screen.getByRole('heading', { name: /incomplete/i })
      .closest('section');
    const names = () => [...section.querySelectorAll('.map-name')].map((n) => n.textContent);
    // Default last-modified desc: Zulu (t=2) before Alpha (t=1).
    expect(names()).toEqual(['Zulu', 'Alpha']);

    const sort = screen.getByLabelText(/sort incomplete maps/i);
    await fireEvent.change(sort, { target: { value: 'name' } });
    expect(names()).toEqual(['Alpha', 'Zulu']);
  });

  it('flips the order when the direction toggle is clicked', async () => {
    dbMocks.getAllMaps.mockResolvedValue([
      { id: 1, name: 'Zulu', thumbnail: 'a', timestamp: 2, imageWidth: 800, imageHeight: 600 },
      { id: 2, name: 'Alpha', thumbnail: 'b', timestamp: 1, imageWidth: 800, imageHeight: 600 },
    ]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText('Zulu');

    const section = screen.getByRole('heading', { name: /incomplete/i })
      .closest('section');
    const names = () => [...section.querySelectorAll('.map-name')].map((n) => n.textContent);
    expect(names()).toEqual(['Zulu', 'Alpha']);

    const direction = screen.getByLabelText(/sort direction for incomplete maps/i);
    await fireEvent.click(direction);
    // Now ascending by last-modified: the older map first.
    expect(names()).toEqual(['Alpha', 'Zulu']);
    expect(direction.textContent.trim()).toBe('↑');
  });

  it('sorts maps here by distance when chosen', async () => {
    // Two maps both containing the fix, with different centres.
    dbMocks.getAllMaps.mockResolvedValue([
      { id: 1, name: 'Wide', thumbnail: 'a', timestamp: 1, imageWidth: 800, imageHeight: 600 },
      { id: 2, name: 'Tight', thumbnail: 'b', timestamp: 2, imageWidth: 800, imageHeight: 600 },
    ]);
    const wide = [
      { mapId: 1, u: 0, v: 0, lon: 7.99, lat: 47.0, timestamp: 1 },
      { mapId: 1, u: 1, v: 0, lon: 8.01, lat: 47.0, timestamp: 1 },
      { mapId: 1, u: 0, v: 0.75, lon: 7.99, lat: 46.98, timestamp: 1 },
    ];
    const tight = [
      { mapId: 2, u: 0, v: 0, lon: 7.999, lat: 46.996, timestamp: 1 },
      { mapId: 2, u: 1, v: 0, lon: 8.001, lat: 46.996, timestamp: 1 },
      { mapId: 2, u: 0, v: 0.75, lon: 7.999, lat: 46.994, timestamp: 1 },
    ];
    dbMocks.getAllReferencePoints.mockResolvedValue([...wide, ...tight]);
    render(MapList);
    // The watch starts after the library loads; emit only once it exists.
    await waitFor(() =>
      expect(globalThis.__geolocationTestUtil.getWatchers().size).toBeGreaterThan(0),
    );
    emitPosition({ latitude: 46.995, longitude: 8.0, accuracy: 10 });
    await screen.findByText('Wide');

    const section = screen.getByRole('heading', { name: /maps here/i }).closest('section');
    const names = () => [...section.querySelectorAll('.map-name')].map((n) => n.textContent);
    // Default "size" puts the smaller (Tight) map first.
    expect(names()).toEqual(['Tight', 'Wide']);

    const sort = screen.getByLabelText(/sort maps here/i);
    await fireEvent.change(sort, { target: { value: 'distance' } });
    // The fix is at the tight map's centre, so Tight stays first by distance too.
    expect(names()).toEqual(['Tight', 'Wide']);
  });
});

describe('MapList uploads', () => {
  it('passes the image dimensions to addMap', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    // Drive a file through the hidden input. FakeImage fires onload on a
    // microtask and reports the dimensions the test sets.
    class SizedImage extends FakeImage {
      constructor() {
        super();
        this.width = 1234;
        this.height = 567;
      }
    }
    const OriginalImage = globalThis.Image;

/** Build a store-only ZIP, the way `buildMapArchive` writes one. */
function zipStore(entries) {
  const files = {};
  for (const entry of entries) files[entry.name] = entry.data;
  return zipSync(files, { level: 0 });
}
    globalThis.Image = SizedImage;

    const file = new File(['data'], 'map.png', { type: 'image/png' });
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });

    fireEvent.change(input);

    // The import prompt is offered with the derived name; accept it.
    await screen.findByRole('dialog');
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    await waitFor(() => expect(dbMocks.addMap).toHaveBeenCalled());
    expect(dbMocks.addMap).toHaveBeenCalledWith(
      expect.objectContaining({ imageWidth: 1234, imageHeight: 567 })
    );

    globalThis.Image = OriginalImage;
  });

  it('opens the new map instead of leaving it to be found in the list', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    globalThis.Image = FakeImage;
    const file = new File(['data'], 'map.png', { type: 'image/png' });
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);

    await screen.findByRole('dialog');
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    // A fresh map has no reference points, so the next step is placing them.
    await waitFor(() => expect(window.location.hash).toBe('#map/1'));
  });

  it('offers a derived name and lets the user replace it', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    globalThis.Image = FakeImage;
    const file = new File(['data'], 'IMG_20231114_123456.jpg', { type: 'image/jpeg' });
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });

    fireEvent.change(input);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Name this map');
    const nameInput = dialog.querySelector('input');
    expect(nameInput.value).toBe('14 Nov 2023');

    await fireEvent.input(nameInput, { target: { value: 'Old town' } });
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    await waitFor(() => expect(dbMocks.addMap).toHaveBeenCalled());
    expect(dbMocks.addMap).toHaveBeenCalledWith(expect.objectContaining({ name: 'Old town' }));
  });

  it('keeps the derived name when Import is confirmed without editing', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    globalThis.Image = FakeImage;
    const file = new File(['data'], 'harbour_walk.png', { type: 'image/png' });
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });

    fireEvent.change(input);

    await screen.findByRole('dialog');
    expect(screen.queryByRole('button', { name: /^Skip$/ })).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    await waitFor(() => expect(dbMocks.addMap).toHaveBeenCalled());
    expect(dbMocks.addMap).toHaveBeenCalledWith(expect.objectContaining({ name: 'Harbour walk' }));
  });

  it('explains when a map does not fit in storage', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    dbMocks.addMap.mockRejectedValueOnce(
      Object.assign(new Error('full'), { name: 'QuotaExceededError' }),
    );
    render(MapList);
    await screen.findByText(/no maps yet/i);

    globalThis.Image = FakeImage;
    const file = new File(['data'], 'map.png', { type: 'image/png' });
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);

    await screen.findByRole('dialog');
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
      expect.stringMatching(/Not enough storage/),
    ));
    alertSpy.mockRestore();
  });

  it('asks for persistent storage after a successful import', async () => {
    const persist = vi.fn(async () => true);
    Object.defineProperty(navigator, 'storage', {
      value: { persist },
      configurable: true,
    });
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    globalThis.Image = FakeImage;
    const file = new File(['data'], 'map.png', { type: 'image/png' });
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);

    await screen.findByRole('dialog');
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
  });
});

describe('MapList PDF uploads', () => {
  function selectFiles(files) {
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    fireEvent.change(input);
    return input;
  }

  it('imports a single-page PDF without asking for a page', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    pdfMocks.isPdfFile.mockReturnValue(true);
    pdfMocks.loadPdf.mockResolvedValue({ numPages: 1 });
    globalThis.Image = FakeImage;

    selectFiles([new File(['pdf'], 'plans.pdf', { type: 'application/pdf' })]);

    // A single-page PDF skips the page picker but still offers its name.
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Name this map');
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    await waitFor(() => expect(dbMocks.addMap).toHaveBeenCalled());
    expect(dbMocks.addMap).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Plans' })
    );
  });

  it('asks which page of a multi-page PDF and imports the chosen one', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    pdfMocks.isPdfFile.mockReturnValue(true);
    pdfMocks.loadPdf.mockResolvedValue({ numPages: 5 });
    globalThis.Image = FakeImage;

    selectFiles([new File(['pdf'], 'atlas.pdf', { type: 'application/pdf' })]);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('5');

    await fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    await fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    await fireEvent.click(screen.getByRole('button', { name: /import page/i }));

    // The chosen page then gets its own name prompt, prefilled with the page.
    const nameDialog = await screen.findByRole('dialog');
    expect(nameDialog.textContent).toContain('Name this map');
    expect(nameDialog.querySelector('input').value).toBe('Atlas (page 3/5)');
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    await waitFor(() => expect(dbMocks.addMap).toHaveBeenCalled());
    expect(pdfMocks.renderPdfPageToBlob).toHaveBeenCalledWith(expect.anything(), 3);
    expect(dbMocks.addMap).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Atlas (page 3/5)' })
    );
  });

  it('imports nothing when the page choice is cancelled', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    pdfMocks.isPdfFile.mockReturnValue(true);
    pdfMocks.loadPdf.mockResolvedValue({ numPages: 5 });
    globalThis.Image = FakeImage;

    selectFiles([new File(['pdf'], 'atlas.pdf', { type: 'application/pdf' })]);

    await screen.findByRole('dialog');
    await fireEvent.click(screen.getByRole('button', { name: /cancel/i }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(dbMocks.addMap).not.toHaveBeenCalled();
  });

  it('explains how to recover when the PDF reader is not on the device yet', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    pdfMocks.isPdfFile.mockReturnValue(true);
    pdfMocks.loadPdf.mockRejectedValue(new pdfMocks.PdfReaderUnavailableError('offline'));

    selectFiles([new File(['pdf'], 'plans.pdf', { type: 'application/pdf' })]);

    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    expect(alertSpy).toHaveBeenCalledWith(expect.stringMatching(/PDF reader/i));
    expect(alertSpy).toHaveBeenCalledWith(expect.stringMatching(/screenshot/i));
    expect(dbMocks.addMap).not.toHaveBeenCalled();
  });
});

describe('MapList delete', () => {
  it('stops watching the position when the last map is deleted', async () => {
    dbMocks.getAllMaps.mockResolvedValue([{ ...maps[0] }]);
    dbMocks.getAllReferencePoints.mockResolvedValue([...POINTS_NEAR]);
    render(MapList);
    await screen.findByText('Downtown');
    expect(globalThis.__geolocationTestUtil.getWatchers().size).toBe(1);

    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    window.confirm = vi.fn(() => true);
    fireEvent.click(screen.getByRole('button', { name: /delete map/i }));

    await screen.findByText(/no maps yet/i);
    expect(globalThis.__geolocationTestUtil.getWatchers().size).toBe(0);
  });

  it('deletes a map from the delete button without opening it', async () => {
    await renderList();
    await screen.findByText('Downtown');
    const deleteBtn = screen
      .getAllByRole('button')
      .find((b) => b.getAttribute('aria-label') === 'Delete map');
    window.confirm = vi.fn(() => true);

    fireEvent.click(deleteBtn);
    await waitFor(() => expect(dbMocks.deleteMap).toHaveBeenCalledWith(1));
    expect(window.location.hash).toBe('');
  });

  it('does not delete when confirm is cancelled', async () => {
    await renderList();
    await screen.findByText('Downtown');
    const deleteBtn = screen.getAllByRole('button').find((b) => b.getAttribute('aria-label') === 'Delete map');
    window.confirm = vi.fn(() => false);
    fireEvent.click(deleteBtn);
    await waitFor(() => expect(window.confirm).toHaveBeenCalled());
    expect(dbMocks.deleteMap).not.toHaveBeenCalled();
  });

  it('alerts when deleting fails', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    await renderList();
    await screen.findByText('Downtown');
    const deleteBtn = screen.getAllByRole('button').find((b) => b.getAttribute('aria-label') === 'Delete map');
    window.confirm = vi.fn(() => true);
    dbMocks.deleteMap.mockRejectedValue(new Error('nope'));
    fireEvent.click(deleteBtn);
    await waitFor(() => expect(dbMocks.deleteMap).toHaveBeenCalledWith(1));
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Failed to delete map'));
  });
});

describe('MapList rename', () => {
  function renameButton(name) {
    return screen.getByRole('button', { name: new RegExp(`^Rename ${name}$`) });
  }

  it('renames a map from the card without opening it', async () => {
    await renderList();
    await screen.findByText('Downtown');

    // Make the next loadMaps reflect the rename, so the card updates.
    dbMocks.renameMap.mockImplementation(async (id, name) => {
      const updated = maps.map((m) => (m.id === id ? { ...m, name } : m));
      dbMocks.getAllMaps.mockResolvedValue(updated);
      return updated.find((m) => m.id === id);
    });

    fireEvent.click(renameButton('Downtown'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Rename map');
    const input = dialog.querySelector('input');
    expect(input.value).toBe('Downtown');

    await fireEvent.input(input, { target: { value: 'City centre' } });
    await fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));

    await waitFor(() => expect(dbMocks.renameMap).toHaveBeenCalledWith(1, 'City centre'));
    expect(await screen.findByText('City centre')).toBeTruthy();
    expect(window.location.hash).toBe('');
  });

  it('does not write when the rename is cancelled', async () => {
    await renderList();
    await screen.findByText('Downtown');

    fireEvent.click(renameButton('Downtown'));
    await screen.findByRole('dialog');
    await fireEvent.click(screen.getByRole('button', { name: /^Cancel$/ }));

    expect(dbMocks.renameMap).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not write when the name is unchanged', async () => {
    await renderList();
    await screen.findByText('Downtown');

    fireEvent.click(renameButton('Downtown'));
    await screen.findByRole('dialog');
    await fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));

    expect(dbMocks.renameMap).not.toHaveBeenCalled();
  });

  it('alerts when renaming fails', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    await renderList();
    await screen.findByText('Downtown');
    dbMocks.renameMap.mockRejectedValue(new Error('nope'));

    fireEvent.click(renameButton('Downtown'));
    const dialog = await screen.findByRole('dialog');
    await fireEvent.input(dialog.querySelector('input'), { target: { value: 'City centre' } });
    await fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));

    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Failed to rename map'));
  });

  it('does not open the map when Enter is pressed on a card action', async () => {
    await renderList();
    await screen.findByText('Downtown');

    fireEvent.keyDown(renameButton('Downtown'), { key: 'Enter' });
    expect(window.location.hash).toBe('');

    const deleteBtn = screen.getAllByRole('button')
      .find((b) => b.getAttribute('aria-label') === 'Delete map');
    fireEvent.keyDown(deleteBtn, { key: 'Enter' });
    expect(window.location.hash).toBe('');
  });
});

describe('MapList add map', () => {
  it('opens the file picker directly without a second chooser', async () => {
    const inputSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    await renderList();
    await screen.findByText('Downtown');

    const addBtn = screen.getByRole('button', { name: /add a map/i });
    fireEvent.click(addBtn);

    // The native chooser already offers camera and files, so the app must not
    // intercept the tap with its own duplicate menu.
    expect(inputSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /take photo/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /choose file/i })).toBeNull();
  });

  it('offers .muap files in the picker but not generic zips', async () => {
    await renderList();
    await screen.findByText('Downtown');
    const input = document.querySelector('input[type="file"]');
    const accept = input.getAttribute('accept');
    expect(accept).toContain('.muap');
    // The dialog must not offer every .zip on the device; a stripped-extension
    // archive still imports via isMuapsFile's zip-magic check.
    expect(accept).not.toContain('application/zip');
  });
});

describe('MapList received-file prompt', () => {
  // A sender's share text links to #add-muap, so a recipient should land one tap
  // from the picker rather than having to find the button themselves.
  function renderIntent() {
    dbMocks.getAllMaps.mockResolvedValue(maps.map((m) => ({ ...m })));
    dbMocks.getAllReferencePoints.mockResolvedValue([...POINTS_NEAR]);
    return render(MapList, { props: { addMapIntent: true } });
  }

  it('asks for the file when the intent is set', async () => {
    renderIntent();
    await screen.findByText('You have been sent a Muaps map');
  });

  it('stays out of the way on an ordinary visit', async () => {
    await renderList();
    await screen.findByText('Downtown');
    expect(screen.queryByText('You have been sent a Muaps map')).toBeNull();
  });

  it('replaces the empty state rather than offering a second way to add a map', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList, { props: { addMapIntent: true } });
    await screen.findByText('You have been sent a Muaps map');
    expect(screen.queryByText('No maps yet')).toBeNull();
    // Suppressing the empty state must not fall through to the section list,
    // which would show an empty "Maps here" with a location placeholder.
    expect(screen.queryByText('Maps here')).toBeNull();
  });

  it('opens an archive-only picker from the prompt', async () => {
    // The library's input also accepts photos and PDFs, which would put the
    // camera in front of a recipient who was sent one `.muap`.
    const clicked = [];
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function () {
      clicked.push(this);
    });
    renderIntent();
    const choose = await screen.findByRole('button', { name: /choose the map file/i });
    fireEvent.click(choose);
    expect(clicked).toHaveLength(1);
    expect(clicked[0].getAttribute('accept')).toBe('.muap');
  });

  it('leaves the library picker able to take photos and PDFs', async () => {
    renderIntent();
    await screen.findByText('You have been sent a Muaps map');
    const accept = document.querySelector('input[type="file"]').getAttribute('accept');
    expect(accept).toContain('image/*');
    expect(accept).toContain('application/pdf');
  });

  it('opens the imported map rather than staying on the prompt', async () => {
    globalThis.Image = FakeImage;
    renderIntent();
    await screen.findByText('You have been sent a Muaps map');

    const blob = await buildMapArchive({
      map: { name: 'Shared map', imageWidth: 800, imageHeight: 600 },
      referencePoints: [],
      imageBlob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
    });
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', {
      value: [new File([blob], 'shared.muap', { type: 'application/x-muap' })],
      configurable: true,
    });
    fireEvent.change(input);

    // Dismissing the prompt clears its route; the imported map must still win.
    await waitFor(() => expect(window.location.hash).toBe('#map/1'));
    expect(screen.queryByText('You have been sent a Muaps map')).toBeNull();
  });

  it('can be dismissed to the ordinary list', async () => {
    window.location.hash = '#add-muap';
    renderIntent();
    await screen.findByText('You have been sent a Muaps map');
    fireEvent.click(screen.getByRole('button', { name: /show my maps/i }));
    await waitFor(() => expect(screen.queryByText('You have been sent a Muaps map')).toBeNull());
    // The map list underneath is untouched, and the route is gone so a reload
    // does not ask for the file again.
    await screen.findByText('Downtown');
    expect(window.location.hash).toBe('');
  });
});

describe('MapList .muap imports', () => {
  function selectFiles(files) {
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    fireEvent.change(input);
    return input;
  }

  async function archiveFile(name = 'shared.muap') {
    const blob = await buildMapArchive({
      map: { name: 'Shared map', imageWidth: 800, imageHeight: 600, overlayColor: '#047857', timestamp: 1700000000000 },
      referencePoints: [
        { u: 0.1, v: 0.2, lon: 8.0, lat: 47.0, accuracy: 5 },
        { u: 0.3, v: 0.4, lon: 8.01, lat: 46.99, accuracy: null },
      ],
      imageBlob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
    });
    return new File([blob], name, { type: 'application/zip' });
  }

  it('imports a shared archive with its reference points', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    globalThis.Image = FakeImage;
    render(MapList);
    await screen.findByText(/no maps yet/i);

    selectFiles([await archiveFile()]);

    await waitFor(() => expect(dbMocks.importMap).toHaveBeenCalled());
    const [mapData, points] = dbMocks.importMap.mock.calls[0];
    expect(mapData.name).toBe('Shared map');
    expect(mapData.imageWidth).toBe(800);
    expect(mapData.overlayColor).toBe('#047857');
    expect(mapData.timestamp).toBe(1700000000000);
    expect(points).toHaveLength(2);
    expect(points[0].lon).toBe(8.0);
    expect(dbMocks.addMap).not.toHaveBeenCalled();
  });

  it('opens the map an archive carried', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    globalThis.Image = FakeImage;
    render(MapList);
    await screen.findByText(/no maps yet/i);

    selectFiles([await archiveFile()]);

    await waitFor(() => expect(window.location.hash).toBe('#map/1'));
  });

  it('warns but still imports an archive from a newer format version', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    globalThis.Image = FakeImage;
    render(MapList);
    await screen.findByText(/no maps yet/i);

    // A newer-version archive still parses; the picker imports it best-effort.
    const doc = {
      format: 'muaps-map',
      formatVersion: 99,
      map: { name: 'From the future', imageFile: 'image.png', imageMime: 'image/png', imageWidth: 800, imageHeight: 600 },
      referencePoints: [{ u: 0.1, v: 0.2, lon: 8.0, lat: 47.0 }],
    };
    const zip = zipStore([
      { name: 'map.json', data: new TextEncoder().encode(JSON.stringify(doc)) },
      { name: 'image.png', data: new Uint8Array([137, 80, 78, 71]) },
    ]);
    const newer = new File([zip], 'newer.muap', { type: 'application/zip' });

    selectFiles([newer]);

    await waitFor(() => expect(dbMocks.importMap).toHaveBeenCalled());
    expect(alertSpy).toHaveBeenCalledWith(expect.stringMatching(/newer version/i));
  });

  it('gives a specific message when a file is not a muaps archive', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    const bogus = new File([new Uint8Array([1, 2, 3, 4])], 'broken.muap');
    selectFiles([bogus]);

    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
      expect.stringMatching(/broken\.muap is not a Muaps map file/),
    ));
    expect(dbMocks.importMap).not.toHaveBeenCalled();
    expect(dbMocks.addMap).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('explains that an ordinary .zip is not a muaps map', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    // A valid ZIP that simply is not a muaps archive (no map.json inside).
    const zip = zipStore([{ name: 'holiday.txt', data: new TextEncoder().encode('hi') }]);
    selectFiles([new File([zip], 'holiday-photos.zip', { type: 'application/zip' })]);

    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
      expect.stringMatching(/holiday-photos\.zip is not a Muaps map file/),
    ));
    expect(dbMocks.importMap).not.toHaveBeenCalled();
    expect(dbMocks.addMap).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('keeps the generic message for a damaged muaps archive', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);

    // map.json is present but corrupt: a broken muaps file, not a wrong file
    // type, so the message stays generic rather than claiming it is not muaps.
    const zip = zipStore([{ name: 'map.json', data: new TextEncoder().encode('{ not json') }]);
    selectFiles([new File([zip], 'damaged.muap', { type: 'application/zip' })]);

    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
      expect.stringMatching(/Failed to process damaged\.muap/),
    ));
    expect(dbMocks.importMap).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('imports a .muap file the app was launched with', async () => {
    let consumer;
    window.launchQueue = { setConsumer: (fn) => { consumer = fn; } };
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    globalThis.Image = FakeImage;
    render(MapList);
    await screen.findByText(/no maps yet/i);

    const file = await archiveFile();
    await consumer({ files: [{ getFile: async () => file }] });

    await waitFor(() => expect(dbMocks.importMap).toHaveBeenCalled());
    expect(dbMocks.importMap.mock.calls[0][0].name).toBe('Shared map');

    delete window.launchQueue;
  });

  it('imports files handed over by an Android share target', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    globalThis.Image = FakeImage;
    const file = await archiveFile();
    shareTargetMocks.consumeSharedFiles.mockResolvedValue({ status: '1', files: [file] });

    render(MapList);
    await screen.findByText(/no maps yet/i);

    await waitFor(() => expect(dbMocks.importMap).toHaveBeenCalled());
    expect(dbMocks.importMap.mock.calls[0][0].name).toBe('Shared map');
    await waitFor(() => expect(shareTargetMocks.clearShareTargetParam).toHaveBeenCalled());
  });

  it('explains when a share carried no file', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    shareTargetMocks.consumeSharedFiles.mockResolvedValue({ status: 'empty', files: [] });

    render(MapList);
    await screen.findByText(/no maps yet/i);

    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
      expect.stringMatching(/No map file was shared/),
    ));
    await waitFor(() => expect(shareTargetMocks.clearShareTargetParam).toHaveBeenCalled());
  });
});

describe('MapList feedback', () => {
  it('reports a bug from the footer with the library log, not a map log', async () => {
    await renderList();
    await screen.findByText('Downtown');

    fireEvent.click(screen.getByRole('button', { name: /report a bug/i }));

    const stored = await waitFor(() => {
      const attachment = getFeedbackAttachment();
      expect(attachment).toBeTruthy();
      return attachment;
    });
    expect(stored.app).toBe('muaps');
    expect(stored.label).toBe('library log');
    expect(stored.text).toContain('Muaps — library log');
    expect(stored.text).toContain('Maps: 3');
    expect(stored.text).toContain('Sections: here 1 · incomplete 1 · other 1');
    expect(stored.text).toContain('Downtown');
    expect(stored.text).not.toContain('Transform:');
    // The form is a route in this app, not a page on another origin.
    expect(window.location.hash).toBe('#feedback');
  });

  it('leaves no log pending until the button is used', async () => {
    await renderList();
    await screen.findByText('Downtown');
    expect(getFeedbackAttachment()).toBe(null);
  });
});

describe('MapList library archive', () => {
  const PNG = new Uint8Array([137, 80, 78, 71]);

  afterEach(() => vi.unstubAllGlobals());

  function selectFiles(files) {
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    fireEvent.change(input);
    return input;
  }

  function exportableMaps() {
    return [
      { id: 1, name: 'Downtown', imageBlob: new Blob([PNG], { type: 'image/png' }), imageWidth: 800, imageHeight: 600, timestamp: 1700000000000 },
      { id: 2, name: 'Harbor', imageBlob: new Blob([PNG], { type: 'image/png' }), imageWidth: 640, imageHeight: 480, timestamp: 1600000000000 },
    ];
  }

  async function libraryFile() {
    const blob = await buildLibraryArchive(
      ['Downtown', 'Harbor'].map((name) => ({
        map: { name, imageWidth: 800, imageHeight: 600, overlayColor: '#047857' },
        referencePoints: [{ u: 0.1, v: 0.2, lon: 8, lat: 47, accuracy: 5 }],
        imageBlob: new Blob([PNG], { type: 'image/png' }),
      })),
    );
    return new File([blob], 'muaps-library.muap', { type: 'application/x-muap' });
  }

  it('imports every map in a library archive', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    globalThis.Image = FakeImage;
    render(MapList);
    await screen.findByText(/no maps yet/i);

    selectFiles([await libraryFile()]);

    await waitFor(() => expect(dbMocks.importMap).toHaveBeenCalledTimes(2));
    const calls = dbMocks.importMap.mock.calls;
    expect(calls.map(([map]) => map.name)).toEqual(['Downtown', 'Harbor']);
    expect(calls[0][1]).toHaveLength(1);
    expect(calls[0][0].overlayColor).toBe('#047857');
    expect(dbMocks.addMap).not.toHaveBeenCalled();
  });

  it('stays on the list when a library brings several maps', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    globalThis.Image = FakeImage;
    render(MapList);
    await screen.findByText(/no maps yet/i);

    selectFiles([await libraryFile()]);

    // There is no single map to open, so the new cards are the thing to see.
    await waitFor(() => expect(dbMocks.importMap).toHaveBeenCalledTimes(2));
    expect(window.location.hash).toBe('');
  });

  it('keeps the maps that did import and says how many failed', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    dbMocks.importMap.mockRejectedValueOnce(new Error('boom'));
    globalThis.Image = FakeImage;
    render(MapList);
    await screen.findByText(/no maps yet/i);

    selectFiles([await libraryFile()]);

    await waitFor(() =>
      expect(alertSpy).toHaveBeenCalledWith(expect.stringMatching(/Imported 1 of 2 maps/)),
    );
    expect(dbMocks.importMap).toHaveBeenCalledTimes(2);
  });

  it('exports the whole library from the footer', async () => {
    const share = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, share, canShare: () => true });
    dbMocks.getAllMaps.mockResolvedValue(exportableMaps());
    dbMocks.getAllReferencePoints.mockResolvedValue([
      { id: 1, mapId: 1, u: 0.1, v: 0.2, lon: 8, lat: 47, timestamp: 1 },
    ]);
    render(MapList);
    await screen.findByText('Downtown');

    fireEvent.click(screen.getByRole('button', { name: /export all maps/i }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const file = share.mock.calls[0][0].files[0];
    expect(file.name).toBe('muaps-library.muap');
    expect(file.type).toBe('application/x-muap');

    const library = await readLibraryArchive(file);
    expect(library.maps.map((entry) => entry.map.name)).toEqual(['Downtown', 'Harbor']);
    expect(library.maps[0].referencePoints).toHaveLength(1);
  });

  it('does not offer the export when there is nothing to export', async () => {
    dbMocks.getAllMaps.mockResolvedValue([]);
    dbMocks.getAllReferencePoints.mockResolvedValue([]);
    render(MapList);
    await screen.findByText(/no maps yet/i);
    expect(screen.queryByRole('button', { name: /export all maps/i })).toBeNull();
  });
});
