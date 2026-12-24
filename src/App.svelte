<script>
  import { onMount } from 'svelte';
  import { initDB, backfillImageDimensions } from './lib/db.js';
  import {
    FEEDBACK_NOTE_URL,
    FEEDBACK_URL,
    clearFeedbackAttachment,
  } from './lib/feedback.js';
  import MapList from './MapList.svelte';
  import MapViewer from './MapViewer.svelte';
  import FeedbackPage from './components/FeedbackPage.svelte';
  import About from './About.svelte';
  import { pageTitle } from './lib/pageTitle.js';

  let currentView = $state('list'); // 'list', 'viewer', 'demo' or 'add-muap'
  let currentMapId = $state(null);
  let feedbackOpen = $state(false);
  let feedbackKind = $state('bug');
  let previousHash = '#';

  onMount(() => {
    // Initialize the database, then backfill image dimensions on any map that
    // lacks them, before any map is opened. MapList reports an unavailable
    // database to the user; this catch only keeps the failure from becoming an
    // unhandled rejection on browsers that restrict storage (e.g. private mode).
    (async () => {
      try {
        await initDB();
        await backfillImageDimensions();
      } catch (error) {
        console.error('Error initializing storage:', error);
      }
    })();

    // Handle hash-based routing
    handleHashChange();
    window.addEventListener('hashchange', handleHashChange);

    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  });

  function handleHashChange() {
    const hash = window.location.hash;

    if (hash === FEEDBACK_URL || hash === FEEDBACK_NOTE_URL) {
      feedbackKind = hash === FEEDBACK_NOTE_URL ? 'note' : 'bug';
      feedbackOpen = true;
      document.title = pageTitle('feedback');
      return;
    }

    if (feedbackOpen) clearFeedbackAttachment();
    feedbackOpen = false;

    // The last page that was not the form, so closing it returns to the map
    // (or the list) it was opened from rather than always to the list.
    previousHash = hash || '#';

    if (hash === '#demo') {
      currentView = 'demo';
      currentMapId = null;
    } else if (hash === '#add-muap') {
      currentView = 'add-muap';
      currentMapId = null;
    } else if (hash === '#about') {
      currentView = 'about';
      currentMapId = null;
    } else if (hash.startsWith('#map/')) {
      const mapId = hash.substring(5);
      currentMapId = mapId;
      currentView = 'viewer';
    } else {
      currentView = 'list';
      currentMapId = null;
    }

    document.title = pageTitle(currentView);
  }

  function closeFeedback() {
    window.location.hash = previousHash;
  }
</script>

{#if currentView === 'list'}
  <MapList />
{:else if currentView === 'add-muap'}
  <MapList addMapIntent={true} />
{:else if currentView === 'about'}
  <About version={__APP_VERSION__} />
{:else if currentView === 'demo'}
  <MapViewer demo={true} />
{:else if currentView === 'viewer' && currentMapId}
  <MapViewer mapId={currentMapId} />
{/if}

{#if feedbackOpen}
  <FeedbackPage kind={feedbackKind} onclose={closeFeedback} />
{/if}
