// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  DISMISS_KEY,
  createInstallState,
  isDismissed,
  isIosSafari,
  isStandalone,
} from './install.js';

function fakeStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    store,
  };
}

function fakeWindow({ matches = false } = {}) {
  const target = new EventTarget();
  target.matchMedia = () => ({ matches });
  return target;
}

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/120.0 Mobile/15E148 Safari/604.1';

describe('isStandalone', () => {
  it('detects display-mode standalone', () => {
    expect(
      isStandalone({ window: { matchMedia: () => ({ matches: true }) }, navigator: {} }),
    ).toBe(true);
  });

  it('detects the iOS navigator.standalone flag', () => {
    expect(
      isStandalone({ window: { matchMedia: () => ({ matches: false }) }, navigator: { standalone: true } }),
    ).toBe(true);
  });

  it('is false in a normal browser tab', () => {
    expect(
      isStandalone({ window: { matchMedia: () => ({ matches: false }) }, navigator: {} }),
    ).toBe(false);
    expect(isStandalone({ window: {}, navigator: {} })).toBe(false);
  });
});

describe('isIosSafari', () => {
  it('accepts iOS Safari', () => {
    expect(isIosSafari({ navigator: { userAgent: IPHONE_SAFARI } })).toBe(true);
  });

  it('rejects other iOS browsers, which cannot install a PWA', () => {
    expect(isIosSafari({ navigator: { userAgent: IPHONE_CHROME } })).toBe(false);
  });

  it('detects iPadOS desktop user agents by their touch points', () => {
    expect(
      isIosSafari({ navigator: { userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 } }),
    ).toBe(true);
    expect(
      isIosSafari({ navigator: { userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 } }),
    ).toBe(false);
  });

  it('rejects Android', () => {
    expect(
      isIosSafari({ navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120' } }),
    ).toBe(false);
  });
});

describe('isDismissed', () => {
  it('reads the dismissal flag', () => {
    expect(isDismissed(fakeStorage({ [DISMISS_KEY]: '1' }))).toBe(true);
    expect(isDismissed(fakeStorage())).toBe(false);
  });

  it('treats unavailable storage as not dismissed', () => {
    expect(isDismissed({ getItem: () => { throw new Error('blocked'); } })).toBe(false);
  });
});

describe('createInstallState', () => {
  function makeState({ matches = false, userAgent = IPHONE_SAFARI } = {}) {
    const win = fakeWindow({ matches });
    const storage = fakeStorage();
    const state = createInstallState({
      window: win,
      navigator: { userAgent },
      localStorage: storage,
    });
    state.init();
    return { state, win, storage };
  }

  it('captures the deferred beforeinstallprompt event', async () => {
    const { state, win } = makeState();
    expect(state.getState().canPrompt).toBe(false);

    const event = new Event('beforeinstallprompt');
    event.prompt = vi.fn();
    event.userChoice = Promise.resolve({ outcome: 'accepted' });
    win.dispatchEvent(event);

    expect(state.getState().canPrompt).toBe(true);
    await expect(state.prompt()).resolves.toBe('accepted');
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(state.getState().canPrompt).toBe(false);
  });

  it('reports unavailable when no prompt was captured', async () => {
    const { state } = makeState();
    await expect(state.prompt()).resolves.toBe('unavailable');
  });

  it('clears the prompt when the app is installed', () => {
    const { state, win } = makeState();
    const event = new Event('beforeinstallprompt');
    event.prompt = vi.fn();
    event.userChoice = Promise.resolve({ outcome: 'dismissed' });
    win.dispatchEvent(event);

    win.dispatchEvent(new Event('appinstalled'));
    expect(state.getState().canPrompt).toBe(false);
  });

  it('notifies subscribers on prompt and dismissal changes', () => {
    const { state, win } = makeState();
    const listener = vi.fn();
    const unsubscribe = state.subscribe(listener);

    win.dispatchEvent(new Event('beforeinstallprompt'));
    expect(listener).toHaveBeenCalledTimes(1);

    state.dismiss();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    win.dispatchEvent(new Event('appinstalled'));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('persists dismissal', () => {
    const { state, storage } = makeState();
    expect(state.getState().dismissed).toBe(false);
    state.dismiss();
    expect(state.getState().dismissed).toBe(true);
    expect(storage.store.get(DISMISS_KEY)).toBe('1');
  });

  it('reports iOS and standalone state', () => {
    const { state } = makeState({ matches: true, userAgent: IPHONE_SAFARI });
    expect(state.getState().isIos).toBe(true);
    expect(state.getState().standalone).toBe(true);

    const android = makeState({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' });
    expect(android.state.getState().isIos).toBe(false);
  });
});
