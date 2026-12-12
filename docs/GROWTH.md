# BYOM growth plan

**Status:** working draft — started December 2026. Not definitive. Treat it as a
living document: keep what works, delete what does not, and update it as real
users teach us more than this plan can.

**How to use it:** pick the next unfinished item, do it, and mark it. The plan is
deliberately ordered so that activation is fixed before traffic is bought or
earned. If a later phase starts before an earlier one is done, expect the extra
traffic to leak.

---

## The short diagnosis

The product is not the bottleneck. BYOM is unusually differentiated: it
georeferences **any** map photo/PDF, handles **not-to-scale** maps with an MLS
warp, works **offline**, needs **no account**, and has a built-in **`.byom`**
share format. That is a real wedge against Avenza, OruxMaps and Gaia.

The bottleneck is **distribution and activation**. The repo has no homepage URL,
no topics, no analytics, no demo map, and no landing content. A cold visitor
lands on an empty gallery and has to already have a map photo and two known
coordinates before they see anything work. So the plan is: make the first 60
seconds magical, pick two beachheads, then earn attention where those people
already are.

One naming caution: "BYOM" is crowded (BYOM AI, BYOM music, etc.). Always pair
it with **"Bring Your Own Map"** or **"BYOM Maps"** in titles and metadata, and
use a distinctive domain.

---

## 1. Sharpen the positioning

**One-liner:** *Turn any map you can photograph into a GPS map — offline, free,
no account.*

**Three pillars to repeat everywhere:**

1. **Any map** — a trailhead sign, a ski piste map, a festival plan, a PDF, a
   1950s survey.
2. **Offline & private** — no server, no account, data stays on the device.
3. **Free & open** — MIT, portable `.byom` files, no lock-in.

**The sharpest honest comparison:** *"Avenza needs a georeferenced PDF. BYOM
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
| **Historical-map / local-history nerds** | High "wow" shareability: georeference a 1900s map and walk the old streets. Great launch content. | r/oldmaps, r/MapPorn, local historical societies, map-nerd YouTube, genealogy groups | Evergreen |
| **Festivals / events / venues** | Stylised site maps, ephemeral, no app install wanted. Strong B2B/QR play. | Event organisers, r/festivals, convention/venue teams | **May–Sep** |
| **Orienteering / adventure racing** | Custom maps, organised clubs, map-literate users. Rules-sensitive. | Attackpoint, local clubs, r/orienteering, AR forums | Spring–autumn |
| **Field work** (archaeology, ecology, geology, agriculture, surveying) | High value, low volume, scans and site plans. | r/gis, professional societies, university departments | Evergreen |
| **Geocaching, foraging, hunting, overlanding** | Custom and property maps; privacy-sensitive personal use. | r/geocaching, r/foraging, r/Hunting, 4x4 forums | Opportunistic |

**Recommendation for the next 90 days:** lead with **ski (seasonal now) +
hiking/trailhead (build to spring)**, and use **historical maps as the viral
content hook**. Do not build features for the other verticals yet — just make
sure the messaging does not exclude them.

---

## 3. Fix the funnel before driving traffic

Acquisition without activation wastes the spike. Do these first (1–2 weeks):

1. **Add a "Try a demo map" button.** Bundle one rights-cleared map (USGS topo,
   David Rumsey, Library of Congress, OSM-derived, or a hand-drawn fictional
   park map) with two pre-set reference points. A first-time visitor should see
   a moving GPS dot in under 30 seconds. This is the single biggest activation
   lever.
2. **Add a 3-step onboarding overlay:** *Add a map → Mark 2 places you know →
   Walk.* Dismissible, with "2 points is enough" reassurance.
3. **Add privacy-friendly analytics** (GoatCounter, Cloudflare Web Analytics,
   or self-hosted Umami/Plausible) and instrument the funnel: visit → demo →
   own map added → 2 points → first GPS fix → return. Keep it cookie-less and
   anonymous so it does not undermine the privacy promise.
4. **Make the `.byom` recipient flow graceful.** A shared file is a growth loop
   only if the recipient knows what to do: a landing route that says *"You have
   been sent a BYOM map — install, then open the file"* with a one-tap install
   and a drop zone.
5. **Test iOS for real.** Installed PWAs on iOS have geolocation/storage quirks
   and no background GPS. Document "keep this tab open," recommend Chrome on
   Android, and decide later whether a Capacitor wrapper is worth it.
6. **Build a proper landing/marketing page** (separate from the app) with the
   demo video, 3-step how-it-works, use-case cards, and SEO pages per vertical.
7. **GitHub hygiene:** set the homepage URL, add topics (`pwa`,
   `offline-first`, `georeferencing`, `maps`, `gps`, `svelte`), add a hero GIF,
   live link and screenshots to the README, add a social preview,
   `CONTRIBUTING.md`, issue templates, and a Discussions tab.
8. **Add a privacy policy, safety disclaimer, and map-copyright guidance.** The
   safety disclaimer matters for ski/backcountry/marine framing. The copyright
   guidance matters before a public map gallery is ever hosted.
9. **Add a feedback channel** (GitHub Issues plus a simple form/email link in
   the footer).
10. **Fill in manifest `screenshots`** so the install prompt is richer.

---

## 4. 90-day plan

### Phase 0 — Launch readiness (weeks 1–2)

- [ ] Ship items 1–10 above.
- [ ] Record **one 60-second demo** (screen recording, captioned, vertical and
      horizontal cuts).
- [ ] Build the landing page and three use-case pages: `/ski`, `/hiking`,
      `/historical`.
- [ ] Create 3–5 rights-cleared sample `.byom` maps for demos.

### Phase 1 — Seed and proof (weeks 2–6)

- [ ] Publish **3–5 short videos/week** (see content engine below).
- [ ] Publish **1 blog/use-case article/week**.
- [ ] **Join 5 communities and participate without linking** for a week
      (r/hiking, r/skiing, r/orienteering, r/gis, r/PWA). Then answer questions
      where BYOM is genuinely the answer, disclosing you are the maker.
- [ ] **Outreach to 20–50 micro-creators/newsletters** in hiking, skiing,
      orienteering, local history, GIS, and open source. Offer a free custom map
      or a demo, not payment.
- [ ] Submit to **AlternativeTo** (high-intent "Avenza alternative" searches),
      awesome-selfhosted, awesome-pwa, awesome-offline-first, awesome-gis.
- [ ] Personally onboard the first 20 users (screen share, georeference their
      map for them). This is how the real activation blocker is found.

### Phase 2 — Launch spikes (weeks 4–8)

- [ ] **Show HN** (Tue–Thu, 8–10 am ET): lead with the technical novelty —
      similarity/affine/MLS for not-to-scale maps, serverless PWA, no account.
      Be present in comments all day.
- [ ] **Product Hunt** with the 60-second demo and a maker story.
- [ ] **2–3 tailored Reddit posts** (one per beachhead, value-first, following
      each sub's self-promo rules).
- [ ] **Lobsters**, r/InternetIsBeautiful, r/SideProject, r/opensource,
      r/selfhosted, dev.to.
- [ ] Pitch **outdoor/GIS/open-source newsletters and podcasts**.

### Phase 3 — Loops and partnerships (months 2–4)

- [ ] Turn `.byom` sharing into a measured loop (share → import conversion).
- [ ] **The QR-code play:** offer parks, ski resorts, event organisers, museums,
      campuses and historical societies a **free georeferenced version of their
      own printed map**, in exchange for a QR code or link on the printed map or
      website. *"Scan this map to see where you are."* This is the most scalable
      distribution available: the map itself carries the app to every visitor.
- [ ] Start 1–3 B2B pilots (festival map, park visitor map, small ski resort).
- [ ] Launch a **"map of the month"** community challenge using public-domain
      historical maps.

### Phase 4 — Retention and expansion (months 3–6)

- [ ] Ship the top 3 requested features that drive repeat use (better
      onboarding, backup/restore, collections, optional offline basemap, batch
      import, E2E sync as a Pro feature).
- [ ] Localise (Spanish, French, German, Italian, Japanese) — outdoor audiences
      are global.
- [ ] Decide on **app-store packaging** only if PWA install friction is proven
      to be the bottleneck.
- [ ] Add sustainability: GitHub Sponsors, a Pro sync tier, B2B, or
      sponsorships. Avoid ads — they contradict the privacy positioning.

---

## 5. Channel playbook, ranked by ROI for a solo dev

1. **Short-form video** (TikTok, Reels, Shorts, YouTube). Highest reach for a
   visual tool. 20–40 second screen recordings. Post 3–5/week; one recording
   yields several clips.
2. **Niche communities** (Reddit, forums, Discords, clubs). Highest intent,
   free, but rules-sensitive. Participate first; disclose; never drive-by spam.
3. **Show HN + Product Hunt + AlternativeTo.** Spike, credibility and
   high-intent search traffic.
4. **SEO use-case pages.** Slow but compounding. Target "georeference a photo,"
   "add GPS to a paper map," "Avenza alternative," "ski resort map app GPS,"
   "offline map from PDF," "historical map GPS," "not to scale map app."
5. **Creator/newsletter outreach.** High trust, medium effort. Map-nerd YouTube
   (e.g. Map Men), hiking/ski bloggers, GIS newsletters (MapScaping, GIS
   Lounge), PWA/open-source newsletters (Changelog, Console, Hacker
   Newsletter).
6. **Partnerships / QR codes.** Highest ceiling, slowest. Start with small
   independent resorts, park visitor centres, and local event organisers.
7. **Open source** (CONTRIBUTING, good first issues, Hacktoberfest, Sponsors).
   Contributors become advocates.
8. **Paid ads.** Only after activation and retention are measured. Likely low
   ROI early.

**Etiquette that protects the brand:** read each community's self-promo rules,
post as a person with a story (not a launch bot), answer questions even when you
do not link, and never claim safety-critical use.

---

## 6. Content engine

**20 hooks that travel:**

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
- "Why your GPS dot is on the wrong side of a stylised map (and how BYOM fixes it)."
- "Georeference a campus map in 2 minutes."
- "The map on the museum wall, in your pocket."
- "What happens when you cross the antimeridian on a hand-drawn map."
- "I made a free, no-account alternative to Avenza."
- "Offline navigation without Big Tech."
- "The 3-point affine transform, explained with a ski map."
- "A QR code on a trailhead sign that opens a live map."
- "Map of the month: georeference your hometown's oldest map."

**Cadence for one person:** 2 short videos/week, 1 article/week, 15 minutes/day
of genuine community participation. Repurpose one demo into 5–8 clips.

**Rights-cleared map sources for demos and gallery content:** USGS (public
domain), Library of Congress, David Rumsey Map Collection (check each item's
licence), Wikimedia Commons, OpenStreetMap (ODbL), and maps created in-house.
This keeps the marketing legally clean and doubles as the answer to the gallery
copyright problem.

---

## 7. Metrics

**North star:** *weekly active navigators* — people who open a georeferenced map
and get a GPS fix in a week. Better than DAU for an episodic, trip-based tool.

**Funnel to instrument:**

- Reach: visits, video views, post impressions
- Activation: visit → demo → own map → 2 points → first GPS fix; **target median
  time-to-first-dot < 3 min**
- Retention: 7/30-day return, maps per user, GPS sessions per trip
- Referral: `.byom` shares per user; share → import conversion
- Sustainability: donations/Pro/B2B (optional)

**Illustrative 90-day goals** (ranges, not promises): 1k–5k visitors, 30–40%
demo activation, 100–500 maps georeferenced, 20–100 weekly active navigators,
100–500 GitHub stars, 1–3 B2B pilots. Also do **10 user interviews** and watch
**5 people try it cold** in the first 90 days.

---

## 8. Guardrails

- **Map copyright:** personal use of a photographed map is generally fine;
  redistributing it (`.byom`, public gallery) may not be. Add clear guidance and
  a takedown path. Only host maps with rights.
- **Safety:** never position BYOM as a replacement for avalanche, marine, or
  official navigation. Add a visible disclaimer, especially for
  ski/backcountry.
- **iOS/PWA limits:** no background GPS, storage can be evicted, installed-PWA
  geolocation quirks. Test, document, and recommend Chrome/Android where it
  matters.
- **Privacy promise vs analytics:** use anonymous, cookie-less analytics and say
  so. Do not add accounts or cloud sync by default.
- **Do not overbuild:** resist features for non-target verticals until one
  beachhead shows pull.

---

## 9. First 7 days (concrete)

- [ ] Add the demo map + 3-step onboarding.
- [ ] Add analytics and the six funnel events.
- [ ] Set GitHub homepage/topics/social preview; add a hero GIF and live link to
      the README.
- [ ] Record the 60-second demo and cut 3 vertical clips.
- [ ] Build the landing page + `/ski`, `/hiking`, `/historical` pages.
- [ ] Add privacy policy, safety disclaimer, copyright guidance, feedback link.
- [ ] Join 5 communities and participate for a week without linking.
- [ ] Email 10 micro-creators/newsletters with a personalised demo.

---

## Open questions

These change the plan and are worth answering early:

- How much time and budget can go into growth per week?
- Is the goal users only, or eventually revenue/sustainability?
- Which region/language is the first market?
- Is a custom domain going to be used, or does the app stay on
  `barbuz.github.io/byom`?
