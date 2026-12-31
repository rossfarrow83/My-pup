# Changelog

What changed in each release of Trial Run, by feature. The version is the one in `package.json` (shown in the app under
Me, and used for the iOS and Android builds). `npm run release` moves everything under "Unreleased" into a new version,
tags it, and fills "Unreleased" from the commit messages when nobody wrote anything there (docs/release.md).

Features behind a flag that is off are listed as "built, off": they ship in the code but nobody sees them until the flag
is switched on in `www/config.js` (or remotely, where docs/release.md allows it).

## Unreleased

### Launching by hand, with no keys for any script (`docs/launch-by-hand.md`)
- `npm run supabase:bundle`: the whole database as one paste for the Supabase SQL Editor (or numbered parts), each
  migration skipped once recorded, so pasting again is safe; proved against PostgreSQL by `supabase/tests/bundle.sh`.
- `npm run connect:supabase -- --url ... --key ...`: the Project URL and public key into `config.js`, refusing any
  secret key, and the dashboard clicks left for the domain.
- `npm run byhand:guide`: the click-by-click guide (domain, DNS for GitHub Pages, .co.uk/.uk redirects, Supabase,
  sign-in emails, Stripe Payment Links, GitHub Pages, then `npm run launch`), written from `www/brand.json`.
- Stripe Payment Links on the website's paywall (`paymentLinks` flag with `payments`; built, off): no Worker and no
  secret key; plans are switched on by hand in the admin console.

### The launch switch: `npm run launch -- --domain pawprentice.com` (built, not run)
- One command for launch day (`docs/launch.md`): points every address at the domain (canonical addresses, `og:url`,
  sitemaps, `robots.txt`, structured data, share links, support@ and security@, the sign-in emails, the Workers'
  allowed origins, keeping the old address too during the move), adds `www/CNAME`, and opens the public pages to search
  engines: the app, the waitlist, privacy and terms become indexable with canonical addresses; the admin console,
  partner portal, staging, demo, certificate checks, email settings and any address with a query stay private
  (`robots.txt` `Disallow` and their own noindex); the Kickstarter, supporters and status pages stay noindex. Guides and
  website pages are indexed only once their content is approved, unless `--index-drafts site|all` says otherwise.
- Edits files only (never commits, pushes or deploys), `--dry-run` shows the changes first, and a second run changes
  nothing. It prints what changed, its checks, what is indexable and the steps left by hand (GitHub Pages custom domain
  and HTTPS, DNS, Supabase sign-in addresses, Workers, mailboxes, Search Console).
- The app works at both addresses during the move: every path is relative (manifest scope `./`, service worker
  `sw.js`); GitHub redirects the old address to the domain. Progress kept only on a phone stays with the old address
  (browsers keep each address's storage apart); signed-in people get theirs back by signing in.
- `www/` is unchanged: still hidden from search engines until the command is run on launch day.
- The staging copy now also marks its top-level pages noindex.
- `npm run golive:check` counts the site on GitHub Pages at its own domain as healthy (it used to expect Cloudflare's
  cache rules on any address that is not a github.io one, so it would have failed right after the launch).
- A 10-minute phone test for launch morning, in plain English: `docs/launch-phone-test.md`.

### Invite-only sign-up (built, off: `signupMode: "open"`)
- `signupMode: "invite"` in `www/config.js`, with the database switched by `admin_set_signup_mode` (0054), makes new
  accounts need a pilot invite code; signing in to an existing account, and everything that works without an account
  (the free start, the game, the lessons, the test, the waitlist), need none. The database checks the code when the
  account is made, so it cannot be skipped by calling the sign-up service directly; the account joins the code's pilot
  group. Accounts an admin invites are let through. Wording in English, German and Welsh (drafts).
- Open, as shipped: nothing new is fetched and sign-in is exactly as before. The phone's JavaScript before the Road is
  115 bytes smaller than before (shorter comments paid for the new lines). `docs/invite-signup.md`.

### Every screen size: on as shipped
- `wideLayouts` is on by default (December 2026, the owner's decision, with iPad at launch): tablets, foldables,
  computers and phones on their side get their own layouts. A phone in portrait fetches none of it before the Road; a
  small watcher after the Road brings it in when the phone turns or a foldable opens, without redrawing the screen.
  `wideLayouts: false` in `www/config.js` switches it off; remotely it can only be switched off (docs/devices.md).
- Speed: `core/lazy-files.js` keeps only what the app reads (2.7 KB less before the Road), so the phone's JavaScript
  before the Road is 1.9 KB smaller than before the switch, within the shipped budget.
- The game's room keeps its things clear of its edges on every narrow phone (the bed by the wall was cut off at 320 px),
  and the puppy stays inside the room at its edges (asleep on the kitchen bed it was cut off on a narrow room).
- A phone on its side (844 x 390): the panel beside the room is denser, so the line of text, Phone the vet, the four
  actions and Finish the day fit on the screen without scrolling.
- A phone with large text keeps the game's short bar to one row of four, as before the layouts (two to a row only
  from about 220 % text); the lesson list's numbers stay readable on hover (contrast).
- Store screenshots for tablets: iPad 13-inch and a Google Play 10-inch tablet set (9:16), in the tablet layout
  (`scripts/store-screenshots.mjs`, docs/store-polish.md).
- Website on computer screens: from 1200 px the app screenshots beside "How it works" are larger and the words sit
  beside their middle.

### Release tooling
- One version number: `package.json`, copied by `scripts/version.mjs` into the app (shown at the bottom of Me), the
  Android `versionName`/`versionCode` and the iOS `MARKETING_VERSION`/`CURRENT_PROJECT_VERSION`; CI checks they agree.
- `npm run release`: bumps the version, updates this changelog, commits and tags (never pushes).
- Remote switches: `www/flags.json` can switch some flags on or off without a release, within an allow-list with
  prerequisites (`core/remote-flags.js`); applied from the copy fetched at the previous start.
- Staging site at `/staging/` on the same GitHub Pages site (from the `staging` branch, or `main`), with its own flags,
  a banner and separate offline caches; a preview build of every pull request as a download.
- Store upload steps for TestFlight and Google Play internal testing (fastlane), and a workflow on version tags that
  builds signed apps once the owner has added the secrets, skipping cleanly until then.
- An integration suite that runs the real app against a real local Supabase and the Workers (third parties stubbed),
  in its own CI job.

## 0.2.0 - 2026-12-11

Everything from the first prototype (8 December 2026) up to the accessibility work on 11 December 2026. The version
number was 0.2.0 from the start; this is the first release recorded here.

### The course and the app
- The road to your P-plate: first run, the Road with ten stops, four tabs (Road, Trial, Learn, Me).
- Lessons as swipeable cards, "something to try", Puppy remembers (spaced review), practice, the skill board and badges.
- Breed matcher with costs; where you live (20 places, with their rules and handover steps); local help with official
  links and how to choose a breeder or rescue.
- The test: 20 theory questions, spot the hazards and reading your dog; the prepared buyer record and handover checklist.
- The puppy grows up: age, size, tricks, accessories, the room scene with drag and drop, daily streak, share card.
- Games: sit, walk, safe to eat?, spot the dodgy advert.
- Media framework: video slots on cards and a Listen section (no media yet).
- Speed control (Slow, Normal, Fast, No time limit).

### The puppy trial
- Hour-by-hour quick trial, and the live trial on the real clock for 3 or 7 days with reminders (notifications in the
  apps, calendar files on the web); passing the trial to another phone with a hand-over link.
- The realistic minute-by-minute simulation (sim2): engine, data with sources, debrief, What if?, planner, practice room;
  loaded on demand; now the default trial (switch off with `sim2: false`).
- Live households (built, off): one live trial shared across household members' phones, presence, duty rota and swaps,
  server reminders through the push Worker.

### Accounts and the server
- Supabase accounts with email sign-in (link or six-digit code), progress sync, households with invite links, and
  checkable certificates (`verify.html`, QR code).
- Server-side marking of the theory questions (built, off): the server draws and marks the test, so certificates cannot
  be forged by editing saved progress.
- Admin and moderation console (`www/admin/`): reports, the word filter, suspensions and bans, audit log, subject access
  export, account deletion; support page with "Report a concern"; web account deletion page.
- Security review: database fixes (0012, 0016), hostile hand-over links and live snapshots cleaned, Content-Security-Policy
  on every page, rate limits in the Workers.

### Paid features and partners (built, off)
- Payments: the free tier, the paywall, Stripe Checkout on the web, RevenueCat in the apps, passes shared across devices,
  web price test; the payments Worker with idempotent webhooks, refunds and chargebacks.
- Partner portal (`www/partners/`): partner groups, invites, progress shared only with consent.
- Kickstarter: `back.html` (campaign page and sign-up), backer rewards (single-use codes, founding-backer badge,
  credits on `supporters.html`, the backers' vote), admin Backers tab.
- Pet insurance hand-off: neutral guide first, partner offer only with explicit consent (legal review first).

### Other courses and languages
- The kitten course (built, off): its own road, games, trial, test and certificate.
- German and Welsh: all wording and course content (drafts for native-speaker review), plurals, regional formats;
  the language picker in Me.

### Community, emails and pilots (built, off)
- Puppy prep circles (meet-ups) with moderation, reports and blocks.
- Lifecycle emails through the email Worker: waitlist double opt-in, preferences, household invites by email,
  moderator alerts.
- Usage statistics with consent, first-party store and the admin Insights tab.
- Closed pilot kit: "Send feedback" everywhere, pilot invite codes, the admin Pilot tab.

### Store readiness
- iOS (Capacitor 8, iPhone and iPad: the owner approved iPad at launch on 29 December 2026; every iPad orientation,
  Split View and Slide Over) and Android wrappers (tablets, foldables and Chromebooks not shut out), CI builds for
  both; local notifications.
- AI helper consent naming Anthropic and "Report this answer"; native share sheet; universal links and App Links;
  App Review demo sign-in (each behind its own flag, off).
- Rebrand from one file (`www/brand.json`, `npm run brand`); single-file build for the Claude artifact.

### Every screen size (built, off; on as shipped since, see Unreleased)
- `wideLayouts`: layouts for tablets and computers (a side rail instead of the bottom tabs, the Road beside the next
  stop, the lesson list beside the lesson, Me in two columns, the puppy game's room beside its buttons), kept through
  window resizes; the game's keyboard shortcuts listed and switchable off; a device lab of 14 screen sizes in CI
  (docs/devices.md).

### Quality
- Content review workflow (reviewer packs, review log, launch gate in CI), review mode and launch mode.
- Accessibility to WCAG 2.2 AA: axe on every screen, keyboard-only flow, focus handling, contrast, reflow at 320 px,
  no-time-limit pace (docs/accessibility.md).
- Browser suites for every feature with stand-in services; database RLS checks on PostgreSQL 16; Worker unit tests.
