// Install affordance: Chromium fires `beforeinstallprompt` once the PWA is
// installable, and the event must be captured before it fires because it is
// never replayed. iOS Safari has no install API at all, so the same UI shows
// manual Add to Home Screen instructions there instead.
//
// The app is offline-first, so installing is a real benefit (standalone shell,
// more durable storage) and it is also the prerequisite for the Android
// `share_target` and desktop File Handling routes.

import { legacyStorageKey } from './legacy.js';

const DISMISS_KEY = 'muaps:install-dismissed';

function standaloneFor(win, nav) {
  const media =
    typeof win?.matchMedia === 'function'
      ? win.matchMedia('(display-mode: standalone)').matches
      : false;
  return media || nav?.standalone === true;
}

function iosSafariFor(nav) {
  if (!nav) return false;
  const ua = nav.userAgent ?? '';
  const ios =
    /iPad|iPhone|iPod/.test(ua) ||
    (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);
  if (!ios) return false;
  // Chrome/Firefox/Edge/Opera on iOS are WebKit but cannot install a PWA.
  return !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
}

/** Whether the app is already running as an installed/standalone app. */
export function isStandalone(target = globalThis) {
  const win = target.window ?? target;
  return standaloneFor(win, target.navigator ?? win?.navigator);
}

/**
 * Whether this is iOS Safari, the only iOS browser that can install a PWA.
 * iPadOS 13+ reports a desktop `MacIntel` user agent, so it is detected by its
 * touch points rather than the UA string.
 */
export function isIosSafari(target = globalThis) {
  return iosSafariFor(target.navigator ?? target.window?.navigator);
}

/** Whether the user has dismissed the install prompt on this device. */
export function isDismissed(storage) {
  try {
    const store = storage ?? globalThis.localStorage;
    // LEGACY(byom): keep a dismissal made before the rename.
    return (
      store?.getItem(DISMISS_KEY) === '1' ||
      store?.getItem(legacyStorageKey('install-dismissed')) === '1'
    );
  } catch {
    return false;
  }
}

// Reading `localStorage` itself can throw when storage is blocked, so resolve
// it defensively rather than in a default parameter.
function resolveStorage(target, win) {
  try {
    return target.localStorage ?? win?.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Build an install-state instance. Exported as a factory so tests can use a
 * fresh event target instead of the page's `window`.
 */
export function createInstallState(target = globalThis) {
  const win = target.window ?? target;
  const nav = target.navigator ?? win?.navigator;
  const storage = resolveStorage(target, win);

  let deferredPrompt = null;
  let initialized = false;
  const listeners = new Set();

  function notify() {
    for (const listener of listeners) listener();
  }

  function getState() {
    return {
      canPrompt: deferredPrompt !== null,
      isIos: iosSafariFor(nav),
      standalone: standaloneFor(win, nav),
      dismissed: isDismissed(storage),
    };
  }

  function init() {
    if (initialized || typeof win?.addEventListener !== 'function') return;
    initialized = true;
    win.addEventListener('beforeinstallprompt', (event) => {
      // Without preventDefault the browser may show its own mini-infobar, and
      // the event cannot be replayed after that.
      event.preventDefault();
      deferredPrompt = event;
      notify();
    });
    win.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      notify();
    });
  }

  async function prompt() {
    if (!deferredPrompt) return 'unavailable';
    const event = deferredPrompt;
    // The event is one-shot: clear it before awaiting the user's choice.
    deferredPrompt = null;
    notify();
    try {
      event.prompt();
      const choice = await event.userChoice;
      return choice?.outcome ?? 'unknown';
    } catch {
      return 'error';
    }
  }

  function dismiss() {
    try {
      storage?.setItem(DISMISS_KEY, '1');
    } catch {
      // Storage can be unavailable in private mode; dismissal is best-effort.
    }
    notify();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { init, getState, prompt, dismiss, subscribe };
}

const singleton = createInstallState();

export function initInstallPrompt() {
  singleton.init();
}

export function getInstallState() {
  return singleton.getState();
}

export function promptInstall() {
  return singleton.prompt();
}

export function dismissInstall() {
  singleton.dismiss();
}

export function subscribeInstall(listener) {
  return singleton.subscribe(listener);
}

export { DISMISS_KEY };
