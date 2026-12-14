<script>
  import { onMount } from 'svelte';
  import { initDB, backfillImageDimensions } from './lib/db.js';
  import MapList from './MapList.svelte';
  import MapViewer from './MapViewer.svelte';
  import Guide from './Guide.svelte';

  let currentView = $state('list'); // 'list', 'viewer', 'demo' or 'guide'
  let currentMapId = $state(null);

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

    if (hash === '#demo') {
      currentView = 'demo';
      currentMapId = null;
    } else if (hash === '#guide') {
      currentView = 'guide';
      currentMapId = null;
    } else if (hash.startsWith('#map/')) {
      const mapId = hash.substring(5);
      currentMapId = mapId;
      currentView = 'viewer';
    } else {
      currentView = 'list';
      currentMapId = null;
    }
  }
</script>

{#if currentView === 'list'}
  <MapList />
{:else if currentView === 'demo'}
  <MapViewer demo={true} />
{:else if currentView === 'guide'}
  <Guide />
{:else if currentView === 'viewer' && currentMapId}
  <MapViewer mapId={currentMapId} />
{/if}
