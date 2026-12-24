/* v8 ignore start -- app bootstrap and PWA registration are browser-only */
import { mount } from 'svelte';
import './styles/fonts.css';
import './styles/App.css';
import App from './App.svelte';
import { initInstallPrompt } from './lib/install.js';

// Register before mounting so an early `beforeinstallprompt` is not missed.
initInstallPrompt();

const app = mount(App, {
  target: document.getElementById('app'),
});

export default app;

// Register the worker on every load: a first visit has nothing registered yet,
// and the call repairs a registration the browser has dropped. With an
// unchanged script URL and options it resolves from the existing registration
// without a network request — the per-launch update check comes from the
// navigation itself, not from here. `updateViaCache: 'none'` does not affect
// sw.js (the default already revalidates the worker script; only importScripts
// follows the HTTP cache), and is kept so a future import cannot be pinned by
// GitHub Pages' max-age.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then(registration => {
        console.log('ServiceWorker registered:', registration);
      })
      .catch(error => {
        console.log('ServiceWorker registration failed:', error);
      });
  });
}
/* v8 ignore stop */
