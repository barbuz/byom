/* v8 ignore start -- app bootstrap and PWA registration are browser-only */
import { mount } from 'svelte';
import './styles/App.css';
import App from './App.svelte';
import { initInstallPrompt } from './lib/install.js';

// Register before mounting so an early `beforeinstallprompt` is not missed.
initInstallPrompt();

const app = mount(App, {
  target: document.getElementById('app'),
});

export default app;

// Register service worker for PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/byom/sw.js')
      .then(registration => {
        console.log('ServiceWorker registered:', registration);
      })
      .catch(error => {
        console.log('ServiceWorker registration failed:', error);
      });
  });
}
/* v8 ignore stop */
