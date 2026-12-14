<script>
  import AppMark from './lib/AppMark.svelte';
  import AppFooter from './lib/AppFooter.svelte';

  const APP_VERSION = __APP_VERSION__;
</script>

<svelte:head>
  <title>Getting the best from BYOM</title>
</svelte:head>

<div class="guide-page">
  <header class="guide-header">
    <a class="guide-brand" href="#maps">
      <AppMark size={28} />
      <span>BYOM</span>
    </a>
    <a class="guide-open" href="#maps">Open BYOM</a>
  </header>

  <main class="guide-content">
    <h1>Getting the best from BYOM</h1>
    <p class="guide-lead">
      BYOM ties a picture to the real world with reference points: places you mark on
      the picture and give real coordinates. Two points are enough to start. More
      points let BYOM follow a stretched or bent map more closely. Here is what each
      point adds, and how to place them well.
    </p>

    <section>
      <h2>Two points: place, scale and rotate</h2>
      <p>
        Two reference points fit a similarity. BYOM uses them to position, scale and
        rotate the picture. This is the demo's fit, and it is enough for a flat map.
      </p>
    </section>

    <section>
      <h2>Three points: allow a stretch</h2>
      <p>
        A third point lets BYOM stretch the picture independently in two directions
        (an affine fit). Use it when a scan or a photo is slightly stretched, for
        example a map photographed at an angle or printed at a different aspect ratio.
      </p>
    </section>

    <section>
      <h2>Four or more: follow the paper</h2>
      <p>
        With four or more points BYOM bends the picture locally to follow the paper
        (a moving least-squares warp). Use more points when the map is folded, curved
        or distorted, or when you want the best accuracy near a particular place. Four
        to six well-spread points are usually enough. More points add local accuracy,
        but each one is another coordinate to get right.
      </p>
    </section>

    <section>
      <h2>Place points well</h2>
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
      <h2>If the position looks off</h2>
      <p>
        Tap a reference point to edit it. Add another point if the map is large or
        distorted. BYOM warns you when the points are nearly in a straight line or when
        the map folds; both usually mean a point is misplaced or the layout needs one
        more point off the line.
      </p>
    </section>

    <section class="guide-note">
      <h2>Your data stays on your device</h2>
      <p>
        Maps and reference points are stored in your browser. Nothing is uploaded.
      </p>
    </section>

    <p class="guide-footer">
      <a href="#demo">Try the demo</a> · <a href="#maps">Open BYOM</a>
    </p>

    <AppFooter version={APP_VERSION} />
  </main>
</div>

<style>
  .guide-page {
    min-height: 100dvh;
    background: var(--bg);
    color: var(--text);
  }

  .guide-header {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.9rem 1.25rem;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }

  .guide-brand {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    color: var(--text);
    font-family: var(--font-display);
    font-size: 1.3rem;
    text-decoration: none;
  }

  .guide-open,
  .guide-footer a {
    color: var(--accent);
    font-weight: 600;
    text-decoration: none;
  }

  .guide-open:hover,
  .guide-footer a:hover {
    text-decoration: underline;
  }

  .guide-content {
    max-width: 44rem;
    margin: 0 auto;
    padding: 2rem 1.25rem 4rem;
  }

  h1 {
    margin: 0 0 0.6rem;
    font-size: clamp(2rem, 6vw, 3rem);
    line-height: 1.1;
  }

  .guide-lead {
    margin: 0 0 2rem;
    font-size: 1.05rem;
    line-height: 1.65;
    color: var(--muted);
  }

  section {
    margin-top: 2rem;
  }

  h2 {
    margin: 0 0 0.5rem;
    font-size: 1.3rem;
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
    padding: 1.1rem 1.2rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .guide-note h2 {
    font-size: 1.1rem;
  }

  .guide-note p {
    margin: 0;
  }

  .guide-footer {
    margin-top: 2.5rem;
    padding-top: 1.5rem;
    border-top: 1px solid var(--line);
    font-size: 0.9rem;
  }
</style>
