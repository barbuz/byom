<script>
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import { FEEDBACK_NOTE_URL } from '../lib/feedback.js';

  let { onclose, showTutorial = false } = $props();
  let dialogEl = $state(null);

  onMount(() => {
    dialogEl?.focus();
  });

  function handleKeydown(event) {
    if (event.key === 'Escape') onclose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="guide-backdrop"
  role="presentation"
  onclick={(event) => {
    if (event.target === event.currentTarget) onclose();
  }}
>
  <div
    class="guide-overlay"
    role="dialog"
    aria-modal="true"
    aria-labelledby="guide-title"
    tabindex="-1"
    bind:this={dialogEl}
  >
    <header class="guide-header">
      <h2 id="guide-title">Getting the best from Muaps</h2>
      <button class="guide-close" onclick={onclose} aria-label="Close guide">
        <Icon name="x" size={20} />
      </button>
    </header>

    <div class="guide-body">
      {#if showTutorial}
        <div class="guide-tutorial">
          <p class="guide-tutorial-title">New to Muaps?</p>
          <p>
            For the basics, try the <a href="#demo">short tutorial</a>. It takes less
            than a minute.
          </p>
        </div>
      {/if}

      <p class="guide-lead">
        Muaps ties a picture to the real world with reference points: places you mark on
        the picture and give real coordinates. Two points are enough to start. More
        points let Muaps follow a stretched or bent map more closely. Here is what each
        point adds, and how to place them well.
      </p>

      <section>
        <h3>Points mode and view mode</h3>
        <p>
          The flag button in the top-left switches modes. In points mode a tap adds a
          reference point or edits one you tap. In view mode the map is only panned and
          zoomed, so a tap cannot change it. A calibrated map opens in view mode; switch
          to points mode when you want to adjust it.
        </p>
      </section>

      <section>
        <h3>Two points: place, scale and rotate</h3>
        <p>
          Two reference points fit a similarity. Muaps uses them to position, scale and
          rotate the picture. This is the demo's fit, and it is enough for a flat map.
        </p>
      </section>

      <section>
        <h3>Three points: allow a stretch</h3>
        <p>
          A third point lets Muaps stretch the picture independently in two directions
          (an affine fit). Use it when a scan or a photo is slightly stretched, for
          example a map photographed at an angle or printed at a different aspect ratio.
        </p>
      </section>

      <section>
        <h3>Four or more: follow the paper</h3>
        <p>
          With four or more points Muaps bends the picture locally to follow the paper
          (a moving least-squares warp). Use more points when the map is folded, curved
          or distorted, or when you want the best accuracy near a particular place. Four
          to six well-spread points are usually enough. More points add local accuracy,
          but each one is another coordinate to get right.
        </p>
      </section>

      <section>
        <h3>Place points well</h3>
        <ul>
          <li>Spread them across the map, not in one corner.</li>
          <li>Keep them off a single line. A point that sits off the line makes the fit stable.</li>
          <li>
            Pick features you can identify exactly: a trail junction, a building corner,
            a bridge, a marked summit.
          </li>
          <li>
            Stand on the feature when you take its GPS coordinate, or type a coordinate
            from a reliable source.
          </li>
          <li>
            A point with poor GPS accuracy will pull the map. Wait for a good fix or move
            to open sky.
          </li>
          <li>Put points near where you will walk, so the fit is best there.</li>
        </ul>
      </section>

      <section>
        <h3>Grounding a point on the online map</h3>
        <p>
          When you add or edit a point on a real map, <strong>Use online map</strong> shows
          the photo and OpenStreetMap side by side. Tap the feature on the photo, then the
          same feature on the map, and <strong>Save point</strong> records both. You can
          try the flow on the demo drawing, but it is not a real place, so it is most
          useful on a real map. The online map needs a connection for its tiles; the rest
          of the app works offline.
        </p>
      </section>

      <section>
        <h3>If the position looks off</h3>
        <p>
          Tap a reference point to edit it. Add another point if the map is large or
          distorted. Muaps warns you when the points are nearly in a straight line or when
          the map folds; both usually mean a point is misplaced or the layout needs one
          more point off the line.
        </p>
      </section>

      <section class="guide-note">
        <h3>Your data stays on your device</h3>
        <p>
          Maps and reference points are stored in your browser, so they work
          offline. Nothing is uploaded; the <a href="#about">about page</a> lists
          the few requests the app does make.
        </p>
      </section>

      <section class="guide-note">
        <h3>Something to tell me?</h3>
        <p>
          The map's menu has <strong>Report a bug</strong> when the app misbehaves, and it
          sends the debug numbers with it. For anything else — a missing feature, a step
          that made no sense — <a href={FEEDBACK_NOTE_URL}>send feedback</a>.
        </p>
      </section>

      <div class="guide-actions">
        <button class="guide-done" onclick={onclose}>Close</button>
      </div>
    </div>
  </div>
</div>

<style>
  .guide-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    align-items: stretch;
    justify-content: center;
    padding: 1rem;
    background: rgba(0, 0, 0, 0.62);
  }

  .guide-overlay {
    display: flex;
    flex-direction: column;
    width: min(56rem, 100%);
    max-height: 100%;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow);
  }

  .guide-overlay:focus {
    outline: none;
  }

  .guide-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex: 0 0 auto;
    padding: 0.9rem 1.25rem;
    border-bottom: 1px solid var(--line);
  }

  .guide-header h2 {
    margin: 0;
    font-size: clamp(1.3rem, 4vw, 1.8rem);
    line-height: 1.15;
  }

  .guide-close {
    display: grid;
    place-items: center;
    flex: 0 0 auto;
    width: 2.25rem;
    height: 2.25rem;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
  }

  .guide-close:hover {
    border-color: var(--accent);
    color: var(--accent);
  }

  .guide-body {
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 1.25rem;
  }

  .guide-lead {
    margin: 0;
    font-size: 1.02rem;
    line-height: 1.65;
    color: var(--muted);
  }

  .guide-tutorial {
    margin: 0 0 1.4rem;
    padding: 1rem 1.1rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--bg);
  }

  .guide-tutorial p {
    margin: 0;
  }

  .guide-tutorial-title {
    margin-bottom: 0.3rem;
    font-weight: 600;
    color: var(--text);
  }

  .guide-tutorial a {
    color: var(--accent);
    font-weight: 600;
  }

  section {
    margin-top: 1.6rem;
  }

  h3 {
    margin: 0 0 0.45rem;
    font-size: 1.15rem;
  }

  p,
  li {
    line-height: 1.65;
  }

  ul {
    margin: 0;
    padding-left: 1.2rem;
  }

  li + li {
    margin-top: 0.45rem;
  }

  .guide-note {
    padding: 1rem 1.1rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--bg);
  }

  .guide-note h3 {
    font-size: 1.05rem;
  }

  .guide-note p {
    margin: 0;
  }

  .guide-note a {
    color: var(--accent);
    font-weight: 600;
  }

  .guide-actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 2rem;
    padding-top: 1.25rem;
    border-top: 1px solid var(--line);
  }

  .guide-done {
    padding: 0.6rem 1.1rem;
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  @media (max-width: 480px) {
    .guide-backdrop {
      padding: 0.5rem;
    }

    .guide-header {
      padding: 0.75rem 0.9rem;
    }

    .guide-body {
      padding: 0.9rem;
    }
  }
</style>
