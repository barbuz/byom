# muaps growth plan

**Status:** working draft — started December 2026, revised to follow the app's
lean-code philosophy. Not definitive. Treat it as a living document: keep what
works, delete what does not, and update it as real users teach us more than this
plan can.

**How to use it:** pick the next unfinished item, do it, and mark it. The plan is
ordered so that the introduction and the basics are done before traffic is
earned. If a later phase starts before an earlier one is done, expect the extra
traffic to leak.

---

## Lean principles

muaps is deliberately lean: no piece of code ships unless it serves the user's
task. Growth follows the same rule.

1. **The app only grows by being better at its job.** Every runtime line must
   serve georeferencing, position, offline use, or sharing a map. No analytics,
   pixels, accounts, email capture, feature flags, or A/B frameworks.
2. **Growth lives outside the app.** Content, community, partnerships, and the
   `.muap` share loop. Zero runtime cost.
3. **Measure with people first, platforms second, code last.** Conversations and
   observation beat a dashboard; external platform signals beat a tracker.
4. **One-question rule.** If a decision truly cannot be made without a number,
   add the smallest measurement that answers that one question, document it, and
   remove it afterwards.
5. **No speculative features.** Build onboarding only where observed friction
   justifies it. The introduction demo is the deliberate exception: it is small,
   user-facing, and needed now.

---

## The short diagnosis

The product is not the bottleneck. muaps is unusually differentiated: it
georeferences **any** map photo/PDF, handles **not-to-scale** maps with an MLS
warp, works **offline**, needs **no account**, and has a built-in **`.muap`**
share format. That is a real wedge against Avenza, OruxMaps and Gaia.

The bottleneck is **distribution and activation**. The repo has no homepage URL,
no topics, no demo, and no landing content. A cold visitor lands on an empty
gallery and has to already have a map photo and two known coordinates before
they see anything work. So the plan is: make the first minute clear, pick two
beachheads, then earn attention where those people already are.

This plan deliberately does **not** add analytics. Growth decisions are made
from conversations, external platform signals, and the product's own sharing
loop.

One naming caution: "muaps" is short and pronounceable, but always pair it with
**"Maps usually are paper sheets"** in titles and metadata, and use a distinctive
domain and icon so it is not confused with an unrelated product.

---

## 1. Sharpen the positioning

**One-liner:** *Turn any map you can photograph into a GPS map — offline, free,
no account.*

**Three pillars to repeat everywhere:**

1. **Any map** — a trailhead sign, a ski piste map, a festival plan, a PDF, a
   1950s survey.
2. **Offline & private** — no server, no account, data stays on the device.
3. **Free & open** — MIT, portable `.muap` files, no lock-in.

**The sharpest honest comparison:** *"Avenza needs a georeferenced PDF. muaps
needs a photo."* That single line explains why the product exists and who it is
for. Verify Avenza's current pricing and terms before publishing any comparison
page, but the structural difference is real.

**The aha moment to optimise for:** seeing your own blue dot on *your own* map
for the first time.

---

## 2. Pick beachheads, not "everyone"

This is a horizontal tool with many verticals. Trying to market to all of them
at once will dilute every message. Ranked by pain × reachability ×
differentiation × timing:

| Beachhead | Why it fits | Where they are | Timing |
| --- | --- | --- | --- |
| **Skiers / snowboarders** | Resort piste maps are stylised and deliberately not to scale — exactly what the MLS warp was built for. Highly visual. | r/skiing, r/ski_touring, TGR forums, Snowheads, ski club groups, YouTube ski channels | **Now (Dec–Mar)** |
| **Hikers / walkers** | The trailhead sign, park PDF or paper map they are carrying is not in AllTrails/Gaia. Largest audience. | r/hiking, r/WildernessBackpacking, r/Ultralight, hiking Facebook groups, local clubs, 14ers.com | Build now, peak **Mar–May** |
| **Historical-map / local-history nerds** | High "wow" shareability: georeference a 1900s map and walk the old streets. Good launch content. | r/oldmaps, r/MapPorn, local historical societies, map-nerd YouTube, genealogy groups | Evergreen |
| **Festivals / events / venues** | Stylised site maps, ephemeral, no app install wanted. Strong B2B/QR play. | Event organisers, r/festivals, convention/venue teams | **May–Sep** |
| **Orienteering / adventure racing** | Custom maps, organised clubs, map-literate users. Rules-sensitive. | Attackpoint, local clubs, r/orienteering, AR forums | Spring–autumn |
| **Field work** (archaeology, ecology, geology, agriculture, surveying) | High value, low volume, scans and site plans. | r/gis, professional societies, university departments | Evergreen |
| **Geocaching, foraging, hunting, overlanding** | Custom and property maps; privacy-sensitive personal use. | r/geocaching, r/foraging, r/Hunting, 4x4 forums | Opportunistic |

**Recommendation for the next 90 days:** lead with **ski (seasonal now) +
hiking/trailhead (build to spring)**, and use **historical maps as the most
shareable content**. Do not build features for the other verticals yet — just
make sure the messaging does not exclude them.

---

## 3. Do this first: the introduction and the basics

The introduction is the one piece of onboarding worth building now. The rest is
content, configuration and conversations.

1. **Build the introduction demo (do now).** A quick, optional, dismissible
   introduction: a generic drawing georeferenced around the user's real
   position, so their real dot moves on an arbitrary picture. Real location
   only — no simulated mode. One drawing asset, reuse the existing viewer, no
   new dependency. See [The introduction demo](#10-the-introduction-demo).
2. **Keep the first real map short.** A 3-step hint (*add a map → mark 2 places
   you know → walk*) and a "2 points is enough" line. No onboarding framework.
3. **Make the `.muap` recipient path clear, statically first.** Add a short
   "You have been sent a muaps map" page or section explaining install + open.
   Add in-app recipient code only if people report confusion.
4. **Test iOS for real.** Installed PWAs on iOS have geolocation/storage quirks
   and no background GPS. Document "keep this tab open," recommend Chrome on
   Android, and decide later whether a wrapper is worth it.
5. **Build a static landing/use-case site** (or README pages) with the
   how-it-works, use-case cards, and SEO pages per vertical. Content, not app
   code.
6. **GitHub hygiene:** homepage URL, topics (`pwa`, `offline-first`,
   `georeferencing`, `maps`, `gps`, `svelte`), hero GIF, live link, screenshots,
   social preview, `CONTRIBUTING.md`, issue templates.
7. **Privacy policy, safety disclaimer, map-copyright guidance.** Static
   content; necessary for trust and for any future gallery.
8. **Feedback channel:** GitHub Issues plus a `mailto:` link. No form service
   unless it proves necessary.
9. **Fill in manifest `screenshots`** so the install prompt is richer.

---

## 4. 90-day plan

### Phase 0 — Launch readiness (weeks 1–2)

- [ ] Build the introduction demo (real location only).
- [ ] Add the 3-step hint and "2 points is enough".
- [ ] Static landing + `/ski`, `/hiking`, `/historical` pages.
- [ ] GitHub hygiene, privacy/safety/copyright, feedback link, manifest
      screenshots.
- [ ] Create 3–5 rights-cleared `.muap` sample maps for demos.
- [ ] Run 5 usability sessions on the real flow (no code).
- [ ] Optional: one 60-second screen recording for the README/landing page.

### Phase 1 — Seed and proof (weeks 2–6)

- [ ] Join 5 communities and participate without linking for a week
      (r/hiking, r/skiing, r/orienteering, r/gis, r/PWA). Then answer questions
      where muaps is genuinely the answer, disclosing you are the maker.
- [ ] Write a useful article when there is something worth saying (not a weekly
      quota).
- [ ] Outreach to 10–20 micro-creators/newsletters in hiking, skiing,
      orienteering, local history, GIS and open source. Offer a free custom map
      or a demo, not payment.
- [ ] Submit to **AlternativeTo** (high-intent "Avenza alternative" searches)
      and the relevant awesome lists (selfhosted, pwa, offline-first, gis).
- [ ] Personally onboard the first 20 users (screen share, georeference their
      map for them). Send each a `.muap` map.
- [ ] Optional experiment: try 2–3 short videos; keep going only if it feels
      right.

### Phase 2 — Launch spikes (weeks 4–8)

- [ ] **Show HN** (Tue–Thu, 8–10 am ET): lead with the technical novelty —
      similarity/affine/MLS for not-to-scale maps, serverless PWA, no account.
      Be present in comments all day.
- [ ] **Product Hunt** with the demo and a maker story.
- [ ] **2–3 tailored Reddit posts** (one per beachhead, value-first, following
      each sub's self-promo rules).
- [ ] **Lobsters**, r/InternetIsBeautiful, r/SideProject, r/opensource,
      r/selfhosted, dev.to.
- [ ] Pitch **outdoor/GIS/open-source newsletters and podcasts**.

### Phase 3 — Loops and partnerships (months 2–4)

- [ ] Use the `.muap` file as the referral loop: every demo and conversation
      ends with a map file. Count shares manually.
- [ ] **The QR-code play:** offer parks, ski resorts, event organisers, museums,
      campuses and historical societies a **free georeferenced version of their
      own printed map**, in exchange for a QR code or link on the printed map or
      website. *"Scan this map to see where you are."* This is the most scalable
      distribution available: the map itself carries the app to every visitor.
- [ ] Start 1–3 B2B pilots (festival map, park visitor map, small ski resort).
- [ ] Launch a **"map of the month"** community challenge using public-domain
      historical maps.

### Phase 4 — Retention and expansion (months 3–6)

- [ ] Ship only features users ask for (better onboarding, backup/restore,
      collections, optional offline basemap, batch import, E2E sync as a Pro
      feature).
- [ ] Localise (Spanish, French, German, Italian, Japanese) — outdoor audiences
      are global.
- [ ] Decide on **app-store packaging** only if PWA install friction is proven
      through conversations.
- [ ] Add sustainability: GitHub Sponsors, a Pro sync tier, B2B, or
      sponsorships. Avoid ads — they contradict the privacy positioning.

---

## 5. Channel playbook, ranked by lean effort

1. **Niche communities** (Reddit, forums, Discords, clubs). Highest intent,
   free, but rules-sensitive. Participate first; disclose; never drive-by spam.
2. **SEO use-case pages + articles.** Slow but compounding. Target
   "georeference a photo," "add GPS to a paper map," "Avenza alternative," "ski
   resort map app GPS," "offline map from PDF," "historical map GPS," "not to
   scale map app."
3. **Launch spikes** (Show HN, Product Hunt, AlternativeTo). Spike, credibility
   and high-intent search traffic.
4. **Creator/newsletter outreach.** High trust, medium effort. Map-nerd YouTube
   (e.g. Map Men), hiking/ski bloggers, GIS newsletters (MapScaping, GIS
   Lounge), PWA/open-source newsletters (Changelog, Console, Hacker
   Newsletter).
5. **Partnerships / QR codes.** Highest ceiling, slowest. Start with small
   independent resorts, park visitor centres, and local event organisers.
6. **Open source** (CONTRIBUTING, good first issues, Hacktoberfest, Sponsors).
   Contributors become advocates.
7. **Short-form video — optional experiment.** Potentially high reach for a
   visual tool, but not committed. Try a few clips; keep only if it feels
   sustainable.
8. **Paid ads — not now.** Only worth revisiting if activation is proven and
   there is a specific gap to fill.

**Etiquette that protects the brand:** read each community's self-promo rules,
post as a person with a story (not a launch bot), answer questions even when you
do not link, and never claim safety-critical use.

---

## 6. Content ideas

These are ideas, not a quota. Use whichever fits the moment.

- "I photographed a trailhead map and now I'm a blue dot on it."
- "This is what 'not to scale' looks like — and why normal map apps can't help."
- "Georeferencing a 1940s map of my city, then walking it."
- "No signal, no problem: offline GPS on a paper map."
- "Avenza is great if your PDF is georeferenced. Here's what to do when it isn't."
- "2 points is all you need."
- "Put your ski resort map on your phone with GPS."
- "Turn a festival leaflet into a live map — no app install."
- "Your park's PDF map, with your location on it."
- "How to georeference a map without GIS."
- "Paper map + phone = the navigation app nobody built."
- "Why your GPS dot is on the wrong side of a stylised map (and how muaps fixes it)."
- "Georeference a campus map in 2 minutes."
- "The map on the museum wall, in your pocket."
- "What happens when you cross the antimeridian on a hand-drawn map."
- "I made a free, no-account alternative to Avenza."
- "Offline navigation without Big Tech."
- "The 3-point affine transform, explained with a ski map."
- "A QR code on a trailhead sign that opens a live map."
- "Map of the month: georeference your hometown's oldest map."

**Cadence:** start with one article or post when it is genuinely useful. Video
is an experiment to decide together; do not commit to a cadence yet.

**Rights-cleared map sources for demos and gallery content:** USGS (public
domain), Library of Congress, David Rumsey Map Collection (check each item's
licence), Wikimedia Commons, OpenStreetMap (ODbL), and maps created in-house.
This keeps the marketing legally clean and doubles as the answer to the gallery
copyright problem.

---

## 7. Measurement without analytics

**North star (observable proxies):** unsolicited use stories, maps shared,
community mentions, B2B conversations, GitHub stars/forks, and Search Console
clicks for target queries.

**Lean measurement ladder — use the highest rung that answers the question:**

1. **Talk to users.** Ten conversations in 90 days: what did you use it for,
   what broke, would you recommend it? Highest signal, zero code.
2. **Watch five people use it.** Note where they hesitate. Zero code.
3. **Read external signals.** GitHub Insights (views, clones, referrers),
   GitHub Releases downloads, social platform native analytics, newsletter
   replies, AlternativeTo/Product Hunt dashboards, and Search Console. Search
   Console needs a one-time verification file or meta tag — a static token, not
   a tracker. If that is still too much, skip it and rely on GitHub and social
   signals.
4. **Keep a manual log.** `docs/GROWTH-LOG.md`: date, channel, what was posted,
   responses, lessons. Content, not code.
5. **Last resort.** One scoped, privacy-preserving measurement for one decision,
   documented and removable.

**What this costs:** no activation rate, retention curve, or channel
attribution. Some decisions become qualitative. That is the deliberate
trade-off: less code, less maintenance, less privacy surface, more focus. If a
specific decision later demands data — "iOS or Android next?" — add one small
measurement then.

**90-day qualitative goals:** 10 conversations, 5 observed sessions, 3–5 pieces
of useful content, 1–3 B2B conversations, and a clear sense of which beachhead
pulls. No visitor or activation targets without instrumentation.

---

## 8. Guardrails

- **No tracking/analytics by default.** If a measurement is ever added, it must
  be anonymous, cookie-less, documented and removable.
- **Every code change must serve the user.** Growth code is a last resort, not
  a default.
- **Map copyright:** personal use of a photographed map is generally fine;
  redistributing it (`.muap`, public gallery) may not be. Add clear guidance and
  a takedown path. Only host maps with rights.
- **Safety:** never position muaps as a replacement for avalanche, marine, or
  official navigation. Add a visible disclaimer, especially for
  ski/backcountry.
- **iOS/PWA limits:** no background GPS, storage can be evicted, installed-PWA
  geolocation quirks. Test, document, and recommend Chrome/Android where it
  matters.
- **Privacy:** no accounts or cloud sync by default. If a Pro sync ever exists,
  make it end-to-end encrypted and opt-in.
- **Do not overbuild:** resist features for non-target verticals until one
  beachhead shows pull.

---

## 9. First 7 days (concrete)

- [ ] Build the introduction demo (real location only).
- [ ] Add the 3-step hint and "2 points is enough".
- [ ] Set GitHub homepage/topics/social preview; add a hero GIF and live link to
      the README.
- [ ] Build the static landing page + `/ski`, `/hiking`, `/historical` pages.
- [ ] Add privacy policy, safety disclaimer, copyright guidance, `mailto:`
      feedback link.
- [ ] Run 5 usability sessions on the real flow.
- [ ] Join 5 communities and participate for a week without linking.
- [ ] Optional: one screen recording and one article. No analytics.

---

## 10. The introduction demo

**Goal:** a quick, optional introduction that shows the core idea in under a
minute, without adding a parallel product.

**Base:** a generic drawing — ideally a hand-drawn map photographed on paper —
so it is obviously "a picture of any map", not a real place. Include a trail, a
pond, a few trees, a shelter, a compass rose and a scale bar.

**Georeference:** centred on the user's real fix, so they start in the middle.
Seed one labelled known point, then ask the user to tap a ring at the centre to
mark their own location. That second point carries their GPS position, so the
demo performs a real two-point similarity fit and makes "two points are enough"
tangible: the user marks a point and gives it real coordinates, the core
workflow. The tap opens the real Add Reference Point dialog (GPS only), so the
demo shows the same interaction as the app rather than placing the point on tap.
Extent ~150 m; the demo opens fitted to the whole drawing and does not zoom in
when the fix arrives, so the user can pan and zoom as they wish. The known flag
sits up and to the right of the ring so the bottom panel cannot cover it. The dot
moves with each fix and the accuracy ring stays; there is no breadcrumb trail or
distance readout, because neither is in the main viewer. Keep the accuracy ring.

**Location:** real only. No simulation. Start the watch with the intro; the
intro's **Next** skips the waiting step when a fix is already available. One line
of rationale: "Processed on your device; nothing is uploaded." Handle states
explicitly:

- `prompt` — the intro and its **Next** button.
- `waiting` — "Getting your position…" with a timeout and an outdoors hint; shown
  only when **Next** is tapped before a fix.
- `granted` — the place step ("tap the ring to mark where you are"), confirm in
  the Add Reference Point dialog, then dot and accuracy ring. The move step
  advances only on **Next**; walking does not advance it.
- `denied` — browser/OS instructions, **Try again** and **Quit**; do not re-prompt
  in a loop.
- `unavailable` / `timeout` — retry, **Quit** and outdoors hint.
- `unsupported` — plain message and **Quit**.

Use the Permissions API where available and fall back to `PositionError.code`.

**Flow:** drawing + the watch started with the intro → **Next** (skips waiting
when a fix is ready) → real fix → the place step shows the one known flag and the
ring → "the flag is a reference point; tap the ring and choose Use GPS" → Add
Reference Point dialog → **Use GPS** → **Save Point** → real dot → "the dot moves
when you do" → **Next** → "that's all you need; add another point or fix one by
tapping it" → **Next** → "keep playing or add a real map", with **Add a real map**
and a button that opens the guide overlay. The known flag stays hidden until the
place step. On a computer the panel notes that muaps is made for mobile GPS and
that the location is often approximate and does not move.

**One panel:** the old top banner and its Skip button are gone; the bottom panel
is the only demo chrome and advances the sequence. After the fit, tapping the map
or a flag uses the viewer's normal add/edit flow in memory. The error state offers
**Try again** and **Quit**. The viewer's normal center-on-me button is reused, not
a demo recenter.

**Guide overlay:** the last message opens a modal overlay, not a route. It is
scrollable, covers almost the whole screen and closes from its button, Escape or a
backdrop click. It explains what 2, 3 and 4+ points fit, how to place points well,
what the folded and near-collinear warnings mean, and that data stays on the
device. The landing page's fixed **?** button opens the same overlay, with a
"short tutorial" link to `#demo` above the guide.

**Lean implementation:** one drawing asset; reuse the existing viewer,
georeference and position watch; no new dependency, no separate rendering path,
no simulation mode. A `#demo` route, the guide overlay and a small
permission-state model are the only new code. Do not write to IndexedDB unless
the user chooses "Save a copy". Respect `prefers-reduced-motion`.

**Measurement:** qualitative only — watch five people use it. No instrumentation.

---

## Open questions

These change the plan and are worth answering early:

- Content: which of articles/community/video feels right, and at what cadence?
- Demo drawing: hand-drawn generic map, or a public-domain real map?
- Is a custom domain going to be used, or does the app stay on
  `barbuz.github.io/muaps`?
- Is the goal users only, or eventually revenue/sustainability?
- Which beachhead first: ski now, or hiking toward spring?
