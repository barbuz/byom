<script>
  import AppMark from './lib/AppMark.svelte';
  import AppFooter from './lib/AppFooter.svelte';

  let { version = '' } = $props();
</script>

<main class="about">
  <a class="about__back" href="#/">← Maps</a>

  <header class="about__head">
    <AppMark size={56} />
    <h1>About Muaps</h1>
    <p class="about__lede">
      Muaps turns a photo of a map into a GPS map that works offline. Maps
      usually are paper sheets — so photograph one, mark a couple of places you
      know, and your position appears on it.
    </p>
  </header>

  <section>
    <h2>What it does</h2>
    <ul>
      <li>Add a photo or a PDF of any map — a trailhead sign, a piste map, a park leaflet, an old survey.</li>
      <li>Mark two or more places you know the real coordinates of. Two fit a scale-and-rotate map, three fit a full affine fit, four or more fit a smooth local warp for maps that are deliberately not to scale.</li>
      <li>See your GPS position, with its accuracy ring, on the image — and use it with no connection at all.</li>
    </ul>
    <p>No account, no server, nothing to sign up for.</p>
  </section>

  <section>
    <h2>Where your data goes</h2>
    <p>
      Nowhere. Maps, reference points and settings are stored in this browser's
      storage on this device. There is no backend, no account, no analytics and
      no tracking.
    </p>
    <ul>
      <li>
        The only network requests the app itself makes are OpenStreetMap tiles,
        when you choose <strong>Use online map</strong> while placing a point.
        Those requests go to the OpenStreetMap tile servers, which see your IP
        address like any website does.
      </li>
      <li>
        The page loads its fonts from Google Fonts, which also sees the request.
      </li>
      <li>
        Clearing this site's data, or uninstalling the app, deletes your library.
        Use <strong>Export map</strong> or <strong>Export all maps</strong> to
        keep a copy — a <code>.muap</code> file is yours to store anywhere.
      </li>
    </ul>
  </section>

  <section>
    <h2>Safety</h2>
    <p>
      Muaps is a viewer for a map you georeferenced yourself. It is not a
      substitute for official navigation, marine charts, avalanche forecasts, or
      emergency services.
    </p>
    <ul>
      <li>GPS accuracy is whatever your device reports — often 5–30 m, worse under trees, in valleys or in a pocket.</li>
      <li>Check the fit on a place you know before you rely on it, and look at the warning the app shows when the reference points are thin or folded.</li>
      <li>A map that is not drawn to scale is deliberately warped by the app, so treat positions on it as approximate.</li>
      <li>In an emergency, call the local emergency number and use an official source.</li>
    </ul>
  </section>

  <section>
    <h2>Map copyright</h2>
    <p>
      Photographing a paper map for your own use is usually fine. Sharing is
      different: a <code>.muap</code> file contains the map image itself, so
      sending one redistributes that image. Only share maps you have the right
      to share, and respect the terms printed on the sheet.
    </p>
    <p>
      Rights-cleared sources for a first map: USGS topographic maps (public
      domain), the Library of Congress, Wikimedia Commons, and OpenStreetMap
      (ODbL — attribution required). Collections such as the David Rumsey Map
      Collection are cleared per item, so check each map.
    </p>
  </section>

  <section>
    <h2>Licence and source</h2>
    <p>
      The code is <a href="https://github.com/barbuz/muaps/blob/main/LICENSE">MIT licensed</a>.
      The brand mark, icons and the barbuz mark are not covered by that licence;
      see the <a href="https://github.com/barbuz/muaps/blob/main/NOTICE">NOTICE</a>.
      The source is on
      <a href="https://github.com/barbuz/muaps">GitHub</a>, where issues and
      feedback are welcome.
    </p>
  </section>

  <AppFooter {version} />
</main>

<style>
  .about {
    max-width: 44rem;
    margin: 0 auto;
    padding: var(--space-8) var(--space-5) var(--space-16);
    color: var(--text);
    line-height: 1.6;
  }

  .about__back {
    display: inline-block;
    margin-bottom: var(--space-6);
    font-family: var(--font-mono);
    font-size: 0.78rem;
    color: var(--muted);
    text-decoration: none;
  }

  .about__back:hover {
    color: var(--accent);
  }

  .about__head {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin-bottom: var(--space-8);
  }

  h1 {
    font-family: var(--font-display);
    font-weight: var(--font-display-weight);
    letter-spacing: -0.02em;
    font-size: 2rem;
    margin: 0;
  }

  h2 {
    font-family: var(--font-display);
    font-weight: var(--font-display-weight);
    letter-spacing: -0.01em;
    font-size: 1.15rem;
    margin: var(--space-8) 0 var(--space-3);
  }

  .about__lede {
    font-size: 1.05rem;
    color: var(--text);
    margin: 0;
  }

  section p,
  section li {
    color: var(--muted);
    font-size: 0.95rem;
  }

  ul {
    margin: 0 0 var(--space-3);
    padding-left: 1.2rem;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  a {
    color: var(--accent);
    text-underline-offset: 2px;
  }

  code {
    font-family: var(--font-mono);
    font-size: 0.85em;
    padding: 0.05em 0.3em;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }
</style>
