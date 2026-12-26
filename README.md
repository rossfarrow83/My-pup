# Pawprentice

A learner-owner app for people about to get a dog: match a breed to your life, look after a simulated puppy for three fast days, take twelve short lessons, and pass a three-part test to turn the L-plate into a P-plate.

This is a prototype. Lesson and test content is a draft that has not been reviewed by a vet or behaviourist, costs are illustrative, and progress is saved in the browser only. How content gets reviewed before launch, and what blocks launch: `docs/content-review.md`.

## What is in this repo

| Path | What it is |
|---|---|
| `www/index.html`, `www/js/app/`, `www/css/` | The app: a lean page, native ES modules (no framework, no build step at runtime) and one stylesheet per area. See `docs/ARCHITECTURE.md` |
| `www/content/en/` | Everything people read: lessons, questions, breeds, places, badges, road stops, interface wording (`strings.json`). Each item has an id and a review status |
| `www/brand.json`, `www/config.js` | The brand in one place (name, colours, mark), and deployment settings with feature flags |
| `scripts/build-single.mjs` | Builds `dist/single/index.html`, the whole app in one self-contained file (for the Claude artifact) |
| `scripts/sw-list.mjs`, `scripts/brand.mjs` | Keep the offline file list in `sw.js` and the static brand copies up to date (CI checks both) |
| `docs/ARCHITECTURE.md` | Module map, the registration API, how to add things, and who owns which files in parallel work |
| `scripts/content-review.mjs`, `scripts/content-sources.mjs`, `docs/content-review.md` | Content review: packs and sheets for the vet, behaviourist, lawyer and native speaker, importing their decisions, the launch gate in CI, and the sources report. `docs/reviewer-guide.md` is for reviewers |
| `www/manifest.webmanifest`, `www/sw.js`, `www/icons/` | Makes the hosted site installable on a phone and usable offline |
| `.github/workflows/pages.yml` | Publishes `www/` to GitHub Pages on every push to `main` |
| `capacitor.config.json`, `ios/` | Wraps the same web app as a native iOS app you open in Xcode |
| `scripts/build-ios.sh`, `.github/workflows/ios.yml` | Builds the iOS app from the command line, on your Mac or on GitHub |
| `tests/smoke.js` | A browser click-through of the whole app |
| `tests/road.js` | The first run, the Road, lesson cards, skills, the growing puppy, the share card and media sections |
| `www/data/local-links.json`, `www/data/partners.json` | Official local registers and directories per place, and approved partners (ships empty) |
| `tests/local.js` | Local help, partners and puppy prep circles (meet-ups) with a stand-in accounts service |
| `supabase/migrations/0002_community.sql`, `supabase/tests/` | The meet-up tables and rules, and a script that checks them on a local PostgreSQL |
| `www/js/app/features/payments/`, `www/content/en/access.json`, `prices.json`, `worker/payments/`, `supabase/migrations/0003_entitlements.sql` | Payments and the free tier, behind the `payments` flag (off): see `docs/payments.md` |
| `www/partners/`, `www/js/app/features/partners/` | The partner portal for rescues, breeders and breed clubs, and partner invites in the app (behind the `partnerPortal` flag) |
| `supabase/migrations/0004_partners.sql`, `www/data/partner-plans.json` | Partner organisations, invites, groups, consents and the audit log, and the partner plans |
| `tests/partners.js` | The partner portal and partner invites with a stand-in accounts service |
| `docs/partner-guide.md`, `docs/partner-data-sharing-outline.md` | A one-page guide for partners, and the data-sharing agreement outline for the lawyer |
| `www/admin/`, `www/js/admin/`, `supabase/migrations/0005_admin.sql` | The admin and moderation console (moderators and admins only), and its tables, functions and audit log |
| `supabase/word-filter.json`, `scripts/word-filter.mjs` | The word filter's block, review and allow lists, and the script that turns them into `supabase/word-filter.sql` |
| `www/support.html`, `www/delete-account.html` | Support and reporting (with the "Report a concern" form), and deleting an account on the web |
| `tests/admin.js`, `tests/admin-api.test.mjs` | The admin console, support page, deletion page and meetups flag with a stand-in database; the console's data layer and CSV safety |
| `docs/moderation-policy.md` | The draft moderation policy (roles, response times, actions, appeals, records, Online Safety Act), for legal and safeguarding review |
| `worker/email/`, `www/content/en/emails/`, `www/email-preferences.html`, `supabase/migrations/0006_email.sql` | Lifecycle emails (waitlist double opt-in, welcome, reminders, certificate, invites), unsubscribe and preferences, behind the `emails` flag (off): see `docs/emails.md` |
| `www/js/app/features/insurer.js`, `worker/insurer/`, `www/data/insurers.json`, `supabase/migrations/0007_insurer.sql` | "Thinking about pet insurance?": a neutral guide, then a partner offer only with explicit consent, behind the `insurer` flag (off, legal review first): see `docs/insurer-handoff.md` |
| `tests/engage.js` | Emails and the insurer hand-off with stand-in Supabase and Workers (flags off and on) |
| `www/content/de/`, `www/css/i18n.css`, `tests/de.js`, `docs/i18n/glossary-de.md` | German (Germany, Austria, Canton Zurich), all draft and off until `flags.locales` lists `"de"`: terms, tone and what still needs review |
| `www/js/app/features/test/marking.js`, `supabase/migrations/0017_server_marking.sql`, `scripts/answer-key.mjs`, `tests/marking.js` | Server-side marking of the theory questions, behind the `serverMarking` flag (off; needs accounts): the server draws and marks them, so a certificate code needs a pass the server marked. Switching on: `supabase/README.md` section 13 |
| `www/content/cy/`, `tests/cy.js`, `docs/i18n/welsh.md`, `docs/i18n/glossary-cy.md` | Welsh (Cymraeg) for the Wales pilot: every wording key and content file (puppy and kitten courses, insurance guide, emails), all draft and off until `flags.locales` lists `"cy"`: style ("chi"), terms, review packs, Wales partners and what is left |

## Run it on your computer

```
npm install
npm start
```

Then open http://localhost:5173.

## Put it online with GitHub Pages

1. On GitHub, open the repo's **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Push to `main`, or run the "Deploy to GitHub Pages" workflow from the **Actions** tab.

The site appears at `https://<your-username>.github.io/<repo-name>/`.

GitHub Pages on a free account needs a public repo. To keep the repo private, connect it to Cloudflare Pages, Netlify or Vercel instead and set the publish directory to `www` with no build command.

Once it is online, anyone can install it on a phone without an app store: open the link, then **Share → Add to Home Screen** on iPhone, or **Install app** in Chrome on Android.

## Switch on accounts and services

When you create an outside account (Supabase, Cloudflare, Anthropic, Stripe...), one command connects it and says in
plain English whether it works: `docs/switch-on.md`. `npm run golive:check` shows what is set up and healthy at any time.
Each command saves its change on its own `switch-on/...` branch; nothing goes live until you merge it.

## Open it in Xcode (iPhone and iPad)

You need a Mac with Xcode and Node.js 22 or later.

```
npm install
npm run ios
```

Xcode opens `ios/App/App.xcodeproj`. Then:

1. Select the **App** target, open **Signing & Capabilities**, and choose your team.
2. The bundle identifier is the store app's id, `com.pawprentice.app`. Without the store account's team, change it to one you own, and change `appId` in `capacitor.config.json` to match.
3. Pick a simulator or a connected iPhone and press Run.

After any change to `www/`, run `npm run sync` to copy it into the iOS project.

### One-command install on your iPhone

```
npm run phone:ios
```

Builds Pawprentice, signs it with your own Apple ID (a free one works) and installs it on the iPhone plugged into the Mac, as a real app. With a free Apple ID it lasts 7 days; run it again to renew. Android: `npm run phone:android`. The one-time setup and every option are in `docs/phone-install.md`.

### One-command simulator build

```
npm run build:ios
```

This checks your tools, installs packages, builds the app for the iOS Simulator without Xcode's interface, then opens it in the Simulator. Everything it prints is also saved to `build-ios.log`. If it stops, it says why, and that log file is what to share when asking for help.

The same build runs on GitHub's macOS machines on every push (`.github/workflows/ios.yml`), so a broken iOS build shows up in the repo's **Actions** tab.

The iOS project was generated on Linux and has not yet been built on a Mac, so the first build is the real test. It uses Swift Package Manager, so there is no CocoaPods step.

### Before submitting to the App Store

- An Apple Developer Program membership is required.
- Apple can reject apps that are only a wrapped website. The live trial's local notifications are the first native feature; check them on a real iPhone before submitting.
- Replace the placeholder icon and splash screen in `ios/App/App/Assets.xcassets`.

## Android

```
npm install @capacitor/android@latest-8
npx cap add android
npm run android
```

## Tests

`tests/smoke.js` needs Playwright (`npm install --save-dev playwright`, then `npx playwright install chromium`). Run it with `npm test`. Screenshots go to `tests/shots/`.

The other browser tests run the same way (`node tests/pages.js`, `account.js`, `live.js`, `road.js`, `local.js`, `payments.js`, `partners.js`, `review.js`, `admin.js`, `engage.js`, `de.js`, `cy.js`, `structure.js`); `node --test tests/cloud.test.js` tests the accounts module, `node --test tests/admin-api.test.mjs` the admin console's data layer and `node --test tests/content-review.test.js` the content review scripts. `tests/structure.js` checks the module and content structure and builds and tests the single-file version offline (run `npm install` first for esbuild). The tests reach into the app through `window.TR` (and the older global names, kept as aliases): see `docs/ARCHITECTURE.md`.

## Builds

- **Hosted site and the native apps** use `www/` as it is: the browser (or Capacitor's web view) loads the modules and content files directly.
- **Single file**: `npm run build:single` writes `dist/single/index.html`, with every style, font, script and the English content inlined. This is the version to publish where other files cannot be loaded.
- After adding, moving or removing a file in `www/`, run `npm run sw` to update the offline list in `www/sw.js`. After editing `www/brand.json`, run `npm run brand`. To change the product's name everywhere (the app, pages, emails, native apps, docs) once it is chosen: `npm run rebrand -- --name "<Name>" --dry-run`, then without `--dry-run` (`docs/rebrand.md`).

## The road to your P-plate

New visitors (nothing saved in the browser) get a short first run: name the puppy (a name is suggested; it can be skipped), pick one of four looks, and the puppy appears in its room. A few seconds later it needs a wee: drag it to the garden door, or tap the door. That earns the first points and a small paw burst, then "Save your puppy" opens the account card when accounts are switched on, or carries on. People with saved progress never see it; **Replay the intro** is on the Me tab.

The **Road** is the main screen: ten stops from choosing a dog to the P-plate, each made of things that already exist in the app (lessons, games, the trial, the three test parts, the certificate). The stops are in `www/content/en/road.json`; each item is registered by its own feature with `registerRoadItem` (see `docs/ARCHITECTURE.md`). Stops show as done, next, in progress or coming up. Later stops can be opened and used at any time, with a "Do the next step first" nudge; the test and certificate rules are still the real gate. The **Next step** button always goes to the first unfinished thing. When everything is passed, the L-plate on the last stop flips over to a P-plate.

Four tabs: **Road** (with the matcher, test, record and stop screens), **Puppy** (the room, the trial and the games), **Learn** (lessons, practice, rules, the AI box) and **Me** (puppy name and look, plate progress, household, account, settings, replay and reset). Old links keep working: `#match`, `#trial`, `#learn`, `#test`, `#pass`, `#take=` and `#invite=`; `#home` opens the Road.

**Lessons as cards.** Each of the twelve lessons is a deck of seven cards: the lesson's own idea cards, a **Through your puppy's eyes** card (the puppy explains, in its own words, why it cries at night, chews, has accidents, nips in play or is wary of new things), one thing to try (sort into two groups, tap the hazards in a picture, put a routine in order, or say what the puppy is feeling) and one check question with its explanation. Swipe, use the Back and Next buttons, or the arrow keys. The wording comes from the existing lesson content (`LESSONS`); the new parts are `EYES` and `TRY`. All of it is draft content for vet review.

**Skill board.** Six skills (Toilet, Feeding, Sleep, Play and training, Health and safety, Law) each go bronze, silver and gold from lessons, games, the trial and right answers in that area (`SKILLS`). The full board is in Me, with a summary on the Road. Wrong answers in lessons, practice, the test and the daily question are tagged by skill and come back in **Puppy remembers** and as the daily question after 1, 3 and 7 days, until answered right on two review days.

**The puppy grows up.** It is 8 weeks old at the start and 16 weeks at the end of the road, gets a little bigger and calmer, and learns tricks (sit, down, come, paw, settle on a mat) as skills reach the right level: tap it to see one. Collars, a bandana and a bed unlock with stops. Fourteen badges mark understanding milestones, on a shelf in Me (a fifteenth, "Joined a prep circle", appears only while meet-ups are switched on). **Share your progress** (in Me) draws the puppy, the road and the plate into a picture to share or download; it shows the puppy's name only, unless the person chooses to add their first name.

**How rewards work** (also a note in Me): rewards come from understanding, not time; nothing is for sale and nothing skips a step; no loot boxes; streaks pause instead of breaking, with one free pause a week; rewards never count towards passing.

**Analytics events** (sent only when analytics keys are set, and never with names or other personal data): `onboarding_start`, `onboarding_first_action` (seconds since start), `onboarding_done`, `stop_completed` (stop id), `lesson_card_completed`, `lesson_completed`, `skill_level` (skill, level), `share_card` (how it was shared), `review_done`, `local_area_set` (no area), `local_link_opened` (link type only), `meetup_created` (format only), `meetup_joined`, `report_sent` (meet-up or person only).

## Videos and audio episodes

`www/media/manifest.json` lists short videos for lesson cards and audio episodes (podcasts, panel discussions) for the **Listen** section in Learn. It ships empty, so nothing is shown: no player, no Listen section, no placeholders. Add files to `www/media/` and list them like this:

```jsonc
{
  "version": 1,
  "videos": [
    {
      "id": "night-1",
      "title": "The first night, in 40 seconds",
      "duration": 40,                    // seconds
      "skill": "sleep",                  // toilet, feeding, sleep, play, health or law
      "lesson": 5,
      "card": "l5-eyes",                 // which card it sits on: l<lesson>-c<n>, l<lesson>-eyes, l<lesson>-try or l<lesson>-check
      "src": "media/night-1.mp4",
      "poster": "media/night-1.jpg",
      "captions": "media/night-1.vtt",   // required: WebVTT (.vtt); shown by default
      "transcript": "media/night-1.txt"  // required: linked under the player
    }
  ],
  "episodes": [
    {
      "id": "panel-first-week",
      "title": "Panel: the first week at home",
      "duration": 1260,
      "skill": "toilet",
      "lessons": [5, 6],
      "who": "A vet nurse, a trainer and a new owner",
      "summary": "What the first seven days are really like.",
      "src": "media/panel-first-week.mp3",
      "transcript": "media/panel-first-week.txt"   // required: plain text or WebVTT; or put the text in "transcriptText"
    }
  ]
}
```

(The real file must be plain JSON, without the comments.) A video without a WebVTT captions file and a transcript, or an episode without a transcript, is left out (the console says which), so nothing is published without them (WCAG 1.2, `docs/accessibility.md`). Videos load only when their card is shown, never autoplay and have captions on. The episode player has speed from 0.75× to 2×, 15-second skips, a transcript button, and remembers where you stopped. The service worker never pre-caches media: files load from the network, and a copy is kept for offline use only after someone presses play, in a separate cache of at most six files (30 MB each, 80 MB in all), oldest out first.

## Local help and puppy prep circles

A **Local help** screen (`#local`) opens from a card on the Road, straight after stop 2, and from a card in Me. It has five parts.

**Your area.** A postcode district (like EH6) or a town. A full UK postcode is cut to its district before it is saved. It is kept in the browser with the rest of the progress (`S.local.area`) and is never sent anywhere by the app. It only leaves the phone as a search term in a link the person taps, and only for links that name a confirmed search parameter (none do yet; see below).

**Find help near you.** Links to official registers and recognised directories for the place chosen in Settings, grouped by type: vets, trainers and behaviourists, classes and clubs, dog-owner tests, rescue and rehoming, council and licences, insurance guidance, and finding a puppy responsibly. Opening one of the vet links unlocks **I've found a vet I'd use**, which earns the **Found my local vet** badge. Nobody pays to be on this list.

The links live in `www/data/local-links.json`, loaded like the media manifest: not in the Claude artifact preview or when the app is opened as a file. If the file cannot load, the card says so and everything else on the screen still works. Format:

```jsonc
{
  "version": 1,
  "checked": "2026-12-10",              // when the links were last checked; shown in the app
  "how_checked": "...",                 // one sentence on how; shown in the app
  "sets": {                             // groups of links shared by several places
    "uk": [
      {
        "type": "vet",                  // vet, trainer, class, test, rescue, council, insurance or breeder
        "name": "Find a Vet",
        "by": "Royal College of Veterinary Surgeons (RCVS)",
        "url": "https://findavet.rcvs.org.uk/find-a-vet-practice/",   // https only
        "note": "The vets' regulator. Search for practices by town or postcode.",
        "search": true,                 // the site has a location search: the app says "Search there for EH6"
        "query": { "param": "location" } // OPTIONAL, and only once the parameter is confirmed: opens with the area filled in
      }
    ]
  },
  "places": {                           // one entry per place id in www/content/en/places.json
    "sco": { "sets": ["uk"], "links": [ /* links only for this place */ ] }
  }
}
```

Rules for adding a link: official bodies, regulators, public registers, government pages and recognised professional or welfare bodies only. No businesses, no breeders, no adverts. Open the page yourself before adding it. Add `query` only after checking the site's search really takes that parameter. Update `checked`. Links with an unknown type or a non-https address are dropped by the app.

The links were checked on 10 December 2026 by web search on each organisation's own website. The pages themselves were not opened, because the network used for the work blocked them, and no search parameter could be confirmed, so no link has `query`. Check each page before launch. There are no checked links yet for France, the Netherlands, Spain, North Rhine-Westphalia or "Somewhere else"; those places see a short note instead.

**How to choose.** Short cards for a vet, a trainer or behaviourist, a puppy class, a rescue and breeder checks. The advice comes from the lessons (reward-based training, see the puppy with its mother, never pay first, and so on). No new statistics.

**Puppy prep circles.** Two kinds of small meet-up, with written guidance that always shows: **Before your puppy** (no dogs; a cafe, library or community hall) and **Puppy walks and play** (only puppies whose vet says they are ready; public open spaces; short; small groups; lead on unless the area is secure; read the dogs; give space; pick up). The whole card has its own flag, `meetups` in `www/config.js` (off by default, and off in the first store builds even with accounts on): with it off, there is no prep circles card and no prep circle badge. With it on, finding, setting up and joining meet-ups also needs accounts, so that part is hidden until `www/config.js` has the Supabase keys, like the account card. With both on:

- People must be signed in and confirm "I am 18 or over" and a first name (saved on their profile). Only the first word of the first name is ever shown.
- Meet-ups are listed by area (district or town), never by exact location.
- Organisers give a title, the kind, date and time (at least an hour ahead, within 60 days), length, **the name of a public place** and the area, and the most people (2 to 12, including them). They must accept the organiser code of conduct (the `conduct` list in `www/content/en/local.json`; its version is `CONDUCT_VERSION` in `www/js/app/features/circles.js`, which must match `conduct_version()` in the database).
- Phone numbers, emails, links, house-number addresses, full postcodes and phrases like "my house" are refused in every text field, first in the app and again in the database. The database also runs a word filter (`supabase/word-filter.json`): blocked words are refused, and borderline ones (for example "pups for sale") put the meet-up in the moderators' review queue.
- Attendee first names are shown only to people who have joined the same meet-up. Before joining you see a count.
- Anyone can report a meet-up or a person (a reason and an optional note), and block a person: you then stop seeing each other's meet-ups. Organisers can cancel. A moderator can hide a meet-up, and warn, suspend (for some days) or ban someone from meet-ups, in the admin console. A suspended or banned person cannot list, set up, join or edit meet-ups. The card links to `support.html` to report a concern.
- Limits: 3 new meet-ups a week, 10 upcoming meet-ups joined, 10 reports a day.
- Joining a meet-up earns the **Joined a prep circle** badge.

The database side is `supabase/migrations/0002_community.sql`; see `supabase/README.md`.

**Before switching meet-ups on**, you need a moderation process and a **named moderator**: someone who reads reports every day, hides meet-ups, removes people and knows when to involve the police or a welfare body. `docs/moderation-policy.md` is the draft process, and the admin console below is the tool. Also have the code of conduct, the privacy notice and the terms reviewed (see the list in `supabase/README.md`). Until then, leave the `meetups` flag off.

**Partners and perks.** A **Partners** card lists approved partners from `www/data/partners.json`. The file ships empty (`"partners": []`) and the card is hidden while it is empty. There are no example partners. Format:

```jsonc
{
  "version": 1,
  "partners": [
    {
      "name": "Example Training",          // up to 80 characters
      "type": "trainer",                   // vet, trainer, class, insurance, rescue, walker, daycare, groomer, shop or other
      "area": "Edinburgh",                 // or "National"
      "offer": "10% off a six-week puppy course.",
      "url": "https://example.org/offer",  // https only
      "paid": true,                        // they pay us to be listed: shows "Paid partnership"
      "referral": false,                   // we may earn a fee from the link: shows "Referral link — we may earn a fee"
      "why": ["ABTC-registered trainer."], // shown first under "Why they're here", above the standard criteria
      "places": ["sco"],                   // optional: only show for these place ids
      "until": "2027-06-30"                // optional: hide after this date
    }
  ]
}
```

Paid and referral links are marked `rel="sponsored"`. Every listing shows **Why they're here** with our vetting criteria (`PARTNER_CRITERIA`):

- reward-based methods only: no shock, spray or prong collars and no punishment-based training;
- registered professionals where a register exists (for example the RCVS for vets, the ABTC for trainers and behaviourists);
- good welfare standards, checked before listing and again every year;
- never breeders or puppy sellers.

**No breeders or puppy sellers as partners**, ever, and the app drops any entry that looks like one. Two reasons. Welfare: the app teaches people to check sellers for themselves (see the mother, never pay first, walk away from warning signs), and a listing from us would look like a shortcut past those checks. Conflict of interest: if we were paid when someone bought a puppy, we would gain from more puppies being sold, faster, which works against a course whose job is to help people decide carefully, including deciding not to get a dog yet.

## Payments and the free tier

Off by default (`flags.payments` in `www/config.js`); with it off nothing changes. When on, the breed matcher (stop 1), the quick trial and the first three lessons are free, and the monthly plan unlocks the rest: **$6.99 a month** for one person, **+$3 a month** to add a second person, a monthly subscription that renews until cancelled (changed from one-off passes in December 2026; `docs/payments.md`). Safety content is never locked: when to phone the vet, poisons, the rules where you live and the dodgy-advert check stay free. The certificate needs a pass.

The website sells through Stripe Checkout via a Cloudflare Worker (`worker/payments/`); the iOS and Android apps sell through the App Store and Google Play with RevenueCat, and never show web prices, Stripe or a code box. Passes are shared between web and apps through the account. Set-up, prices per market, the store product steps and what needs a lawyer or accountant: `docs/payments.md`. Tests: `node tests/payments.js` and, in `worker/payments`, `npx vitest run`.

## Emails and the insurer hand-off

Both are built and off. **Emails** (`emails` flag, and `SENDING` in the email Worker): a Cloudflare Worker sends lifecycle emails from an outbox in Supabase through Resend or Postmark, checks preferences and the suppression list at the moment of sending, and gives every reminder, marketing and invite email a one-click unsubscribe. The waitlist gets a double opt-in, and `www/email-preferences.html` works from the link in any email without signing in. Set-up, the PECR and GDPR notes and the GetResponse note: `docs/emails.md`. **Insurer hand-off** (`insurer` flag): an optional "Thinking about pet insurance?" card at stop 10 and after passing, with neutral guidance first; a partner offer appears only if `www/data/insurers.json` lists one (it ships empty), clearly labelled as a paid partnership, and shares named fields only after an explicit tick. Introducing people to insurers may be FCA-regulated: read `docs/insurer-handoff.md` before anything else. Tests: `node tests/engage.js`, and `npx vitest run` in `worker/email` and `worker/insurer`.

## Partner portal (rescues, breeders, breed clubs)

Behind the `partnerPortal` flag in `www/config.js` (off by default), and it needs accounts (Supabase) to be on. With the flag off nothing changes: the portal page says it is not open, and `#partner=` links are ignored. Plain-English guide for partners: `docs/partner-guide.md`.

**The portal** is a separate page, `www/partners/` (desktop first, works on a phone), using the app's styles and wording files. Staff sign in with the same magic link, set up an organisation (name; rescue, breeder, breed club or council; area; website and charity or registration number, both optional) and add colleagues as owner or staff with single-use links. Every organisation starts **pending**: a banner says so and its invite links do not open until a Pawprentice admin sets it to verified (or rejected) in the Supabase dashboard. Renaming it, or changing its type, sends it back to pending.

**Invites.** Staff type a first name or their own reference. The default is a share link and QR code that stores no email; an email is saved only if the partner ticks that the person agreed. Each link is `<site>/#partner=CODE`, works once and lasts 90 days. Owners set the branding: a colour (refused unless white text on it has 4.5:1 contrast), a logo address and a welcome message of up to 280 characters (no contact details).

**In the app.** The link opens a welcome screen: "Invited by Happy Paws Rescue" in the partner's colour, their message, and what this means. The first run shows the same band. Once signed in, the person joins the partner's group with sharing **off**, then sees exactly what sharing means: road stops done, test parts passed and the certificate code; never answers, the diary, household names or location. The exact wording is stored with the choice. Me lists their groups, with **Stop sharing** (which deletes what was shared) and **Leave group**. Logos are shown only when Pawprentice hosts them (this site or the project's Supabase storage), because loading one from the partner's own site would tell them when someone opened the link; other logos show as initials. For breeders and breed clubs the welcome screen says that Pawprentice does not check or recommend breeders. Partners from the portal never appear in the app's "Partners and perks" list.

**The dashboard** lists everyone invited. Without sharing, a person shows only as Invited (the same whether or not they opened the link), Link expired or Cancelled. With sharing: Started, Stop X of 10, Test passed or Certificate issued. Totals (invited, started, finished) include everyone, but a small number that includes people not sharing shows as "fewer than 5". Filters, search, a CSV of the sharing people's shared fields only (each download recorded in the audit log), and a certificate check (`verify_certificate`).

**Plans.** `www/data/partner-plans.json` (pilot free; rescue £480, breeder £120, breed club £120 and council £2,500 a year, with staff seats and invites a year) must match `partner_plans` in the migration; `tests/partners.js` checks. These prices are assumptions to test. Plans are sold on the web only, never in the store apps (see the store launch plan, sections 2.3, 3.6 and 3.7): `www/partners/billing.js` is the interface a payments branch implements (Stripe invoices or Checkout, partner pilot codes) by setting `window.TRPartnerBilling`; until then it says billing is not set up, and inside a store build it refuses everything. Codes a partner issues for the people it invites are the payments Worker's partner codes (`PartnerCodes` in `worker/payments/src/codes.ts`), redeemed on the website only. The app's `#partner=` link only joins a group: it never sells, unlocks or takes a code. Whether a partner-paid pass redeemed on the web may be used in the iOS app is a question for the lawyer before submission.

**Data.** `supabase/migrations/0004_partners.sql` (see `supabase/README.md`); its rules are checked by `supabase/tests/partners_check.sql`. TRCloud has the partner functions (`www/js/cloud.js`). The data-sharing agreement outline for the lawyer is `docs/partner-data-sharing-outline.md`: the proposed position is that Pawprentice and each partner are separate controllers for their own purposes, which needs legal review.

## Admin and moderation console

`www/admin/` is a separate, desktop-first page for Pawprentice's own moderators and admins: never linked from the app, never cached offline, `noindex`. People sign in with the same magic link; only accounts listed in `admin_users` (added with SQL in the Supabase dashboard, see `supabase/README.md` section 10) get in, and the database checks the role on every call. Every action needs a reason and is recorded in an append-only audit log (who, what, when, why); destructive actions also need a typed confirmation (BAN, REVOKE, the certificate code, or the person's email).

- **Moderators:** a dashboard of counts (from views with no personal data), the report queue (oldest first, with a 24-hour target shown on each report, priority reasons marked, the meet-up, the reason and note, and the reported person's first name and recent meet-ups; hide, warn, suspend for N days, ban, dismiss, notes and escalation records, and escalation guidance), concerns from the support page, the word filter (try text, review borderline meet-ups, see the list) and the escalation guide.
- **Admins** also get partner verification (verify, reject with a note, back to pending, plan, paid-until date and seats), people and data requests (find an account by email; passes, certificates, partner memberships and meet-up counts; revoke a certificate, grant or revoke a pass, export their data as JSON for a subject access request, delete the account through the same path as the app), the waitlist (filter by marketing consent; a CSV of consented people only, one row per email, safe to open in a spreadsheet) and the audit log.

**Published contact.** `www/support.html` explains how to report in the app, what to do in an emergency, response times, and has a "Report a concern" form (anyone, signed in or not; rate limited in the database; Cloudflare Turnstile ready but off until `concernUrl` and `turnstileSiteKey` are set). The support address is `supportEmail` in `www/config.js` (a placeholder until the inbox is live). `www/delete-account.html` explains how to delete an account in the app and lets people delete it on the web after signing in with the magic link or code (Google Play's account deletion requirement).

Wording in the console is English only and kept in `www/js/admin/` (an internal tool). Data calls: `www/js/admin/api.js` (`{ ok, ... }` results like TRCloud). Escalation contacts: `www/js/admin/guidance.js` (check every number before launch).

## Saved progress

Progress is stored in the browser under the key `trialrun.v1`. New versions must keep loading what earlier versions saved: add fields with defaults in `DEF()` and handle old shapes in `migrate()` (both in `www/js/app/core/state.js`).

## Where you live

The home screen asks where the buyer lives, from 20 places: the four UK nations; Ireland, France, the Netherlands, Spain and Austria; Lower Saxony, Bremen, Berlin and North Rhine-Westphalia; the cantons of Zurich, Fribourg, Neuchâtel and Basel-Stadt; the United States; New Zealand; or somewhere else. The rules come from desk research in December 2026 and are in `www/content/en/places.json`. That choice changes two things:

- **Rules where you live**, a card on the Learn screen. Each rule is marked *Checked* or *To check*; none has been reviewed by a lawyer.
- **Before the puppy comes home**, a checklist on the Pass screen. Everyone gets the general steps; some places add their own, such as Scotland's certificate signed by buyer and seller or Lower Saxony's dog-owner test and insurance.

The theory test's law questions still use UK law everywhere; places outside the UK see a note saying so.

## Fonts

Bricolage Grotesque and Atkinson Hyperlegible are bundled in `www/fonts/`, so the app looks right offline and inside the iPhone app. Both are under the SIL Open Font License 1.1 (see `www/fonts/OFL.txt`), which allows bundling them in an app, including a paid one.

## The puppy trial

The trial is the **realistic puppy simulation**: key days played minute by minute with a debrief, a planner and skips in between (quick), or the same puppy on the real clock for 3 or 7 days (live). It is the `sim2` flag, on by default; set `sim2: false` under `flags` in `www/config.js` to go back to the hour-by-hour trial. An hour-by-hour trial already under way in someone's saved progress finishes as it started. How it works, how it is tested and how the old trial will be retired: `docs/SIMULATION-ENGINE.md`. The next two sections describe the hour-by-hour trial.

## Speed and play

- **Speed:** Slow, Normal or Fast, on the Trial and Test screens. It stretches every timed part: the trial clock (about 4 seconds per puppy hour on Normal, 6.5 on Slow, 2 on Fast), the hazard room (90, 60 or 40 seconds) and the reading-your-dog scenes. Pausing the trial shows a **Next hour** button to step through by hand. Settings live in `PACE` in `www/js/app/core/pace.js`.
- **The room:** the trial shows a whole puppy in a small room. It walks to the bowl when hungry, waits by the garden door when it needs the toilet, sleeps in its bed, and leaves puddles and chewed things behind. Tap it to stroke it.
- **Drag and drop:** drag the food bowl, garden door, ball, lead, treat or blanket onto the room. Tapping an item does the same, for keyboards and screen readers.
- **Training game:** the treat opens "Catch the sit": say "Yes!" the moment the puppy sits.
- **Walk game:** the lead opens six moments on a walk. Stop when it pulls, let it sniff, turn away from another dog or a chicken bone.
- **Safe to eat?** A Learn game, by tapping or swiping.
- **Daily check-in:** one question a day on Home, with a streak, and a calendar file for a daily 7pm reminder.
- **Hand-over between phones:** in a shared household, pass the puppy to someone else's phone with a link. They take over from that hour and hand it back the same way. The trial state travels inside the link, compressed, so no server is involved; live sync needs the backend planned for Phase 1.
- **Sound and vibration:** off by default; switch on from Home.

## Live trial

On the Trial screen, choose **Quick trial** (three puppy days in a few minutes, as before) or **Live trial**: the same puppy on the real clock for 3 or 7 days and nights.

- **Moments:** each day (with quiet hours ending at 07:00) runs 07:00 toilet, 07:30 breakfast, 08:00 toilet, 10:30 training, 12:00 lunch, 12:30 toilet, 15:00 short walk, 17:00 dinner, 17:30 toilet, 19:00 training, a last toilet trip half an hour before quiet hours, and one night toilet trip at a random time between 02:00 and 03:00. The three morning moments move with the end of quiet hours. Each moment has a 20 or 30 minute window. Answering in time (from the Today panel, or by using the matching item in the room) counts as done; missing it has the quick trial's consequence: an accident, a hungry or bored puppy, or a puppy crying in the night. The routine is a draft for vet review and lives in `MOMENTS` in `www/js/app/features/trial/live.js` (timing) and `www/content/en/live-schedule.json` (wording).
- **While the app is closed:** nothing runs. When it opens, `liveAdvance()` replays every hour (with the quick trial's `tick()`) and every window that closed, in time order, and stops at the planned end, so a phone left for weeks catches up in a few milliseconds. The diary records what happened with real times, for example "02:10 Woke and cried. Nobody came."
- **Quiet hours:** nothing is scheduled in them except the night toilet trip, and the app says why.
- **Today panel:** what is happening now with a countdown, what is next, what was missed, and a summary each morning of the day before (moments on time, sleep, accidents, money spent, and who did what).
- **Households:** "Who covers what" gives the morning, daytime, evening and night moments to named people. Names appear on reminders, in the diary and in the summaries. Hand-over links are switched off in a live trial, with an explanation.
- **Reminders:** in the iOS and Android apps, `@capacitor/local-notifications` schedules a notification for each upcoming moment (60 at a time, refreshed whenever the app comes to the front) after the app explains why and the phone asks permission. They are cancelled when the trial ends or is reset. On the web, browser notifications work only while a tab is open, and **Add the schedule to my calendar** downloads an `.ics` file. Inside the Claude preview, notifications are not offered.
- **Android:** the status bar icon is `android/app/src/main/res/drawable/ic_stat_pawprentice.xml`. Without the "Alarms and reminders" permission, Android may deliver reminders a few minutes late; the app offers a button to fix that.
- **Test:** `tests/live.js` uses Playwright's fake clock and a stand-in notifications plugin.

