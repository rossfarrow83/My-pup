# Releases, staging and remote switches

How a version of Pawprentice gets from `main` to people: the version number, the changelog, the staging site, switching
features on or off without a release, and the App Store and Google Play uploads. Everything here works today except
the store uploads, which wait for the owner's accounts and keys (the list is at the end). Connecting each outside
account as it is created, one command each: `docs/switch-on.md`.

## The version number

There is one: `"version"` in `package.json` (now 0.2.0). `scripts/version.mjs` copies it to:

| Where | What | Used for |
|---|---|---|
| `www/js/app/core/version.js` | `APP_VERSION`, `APP_BUILD` | the bottom of the Me screen ("Version 0.2.0"), pilot feedback details |
| `android/app/build.gradle` | `versionName`, `versionCode` | Google Play |
| `ios/App/App.xcodeproj/project.pbxproj` | `MARKETING_VERSION`, `CURRENT_PROJECT_VERSION` | App Store Connect |

The build number (`versionCode`, `CURRENT_PROJECT_VERSION`) is worked out from the version: major × 1,000,000 +
minor × 1,000 + patch, so 0.2.0 is 2000 and 1.4.12 is 1004012. It goes up with every release without a counter. The
stores need a new build number for every upload: to upload the same version twice (a rebuild), release a patch version.

CI fails if a copy differs from `package.json` (`node scripts/version.mjs --check`, also `npm run version:check`).
Never edit the copies by hand.

## Making a release

1. Under `## Unreleased` in `CHANGELOG.md`, write what changed, by feature, for people who use the app (the 0.2.0
   entry shows the style). If you leave it empty, the release lists the commit subjects since the last release instead,
   and you can tidy them afterwards.
2. On an up-to-date, clean `main`:

   ```
   npm run release -- patch      # 0.2.0 -> 0.2.1; or minor (0.3.0), major (1.0.0), or an exact version
   npm run release -- minor --dry-run   # shows the new version and changelog entry, changes nothing
   ```

   It writes the version into `package.json`, `package-lock.json` and the copies above, turns `## Unreleased` into
   `## 0.2.1 - <today>`, commits "Release 0.2.1" and makes the tag `v0.2.1`. It never pushes.
3. Push the commit and the tag: `git push origin main --follow-tags`. The website deploys as on every push to `main`;
   the tag starts the store builds (below).

Version numbers: patch for fixes and wording, minor for new features or content, major for 1.0 (the public launch) and
anything that changes what a pass includes.

## Staging

GitHub Pages gives a repository one site, so staging lives inside it, at **`/staging/`** (for example
`https://rossfarrow83.github.io/My-pup/staging/`). `.github/workflows/pages.yml` builds both on every push to `main` or
`staging`:

- the live site: `main`'s `www/`, as before, at the root;
- staging: the `staging` branch's `www/` if that branch exists, otherwise `main`'s, made by `scripts/stage.mjs` with
  the settings in `deploy/staging.json`.

To try something on staging before `main`, push it to a branch called `staging` (for example
`git push origin my-branch:staging --force`). Delete the branch to make staging follow `main` again.

What staging changes (`deploy/staging.json`):

- A small "Staging · v0.2.0 · staging abc1234" label in the top corner of every page.
- Flags on that need no services: review mode (`?review=1`), the kitten course, the pilot kit, German and Welsh.
- Services only if their addresses are set as **repository variables** (Settings > Secrets and variables > Actions >
  Variables; these are public values, never secret keys): `STAGING_SUPABASE_URL` and `STAGING_SUPABASE_ANON_KEY` (a
  separate Supabase project for staging; never the live one), `STAGING_PAYMENTS_URL`, `STAGING_ASK_URL`,
  `STAGING_EMAIL_URL`, and optionally `STAGING_SITE_URL`. The flags that need a service (`flagsIf`) switch on only
  when it is set: accounts bring server marking, live households, backer rewards, usage statistics and the partner
  portal; a payments Worker brings payments (use Stripe test keys in the staging Worker); and so on.
- Its own remote switches (`/staging/flags.json`) and its own offline caches.

Things to know, because staging shares the live site's address (`rossfarrow83.github.io`):

- **Browser storage is shared.** Progress saved on staging and on the live site in the same browser is the same
  progress. Testers should use a separate browser profile or a private window for staging.
- The live site's service worker can answer for staging pages until staging's own one has installed (the first visit).
  Both always try the network first, so this only matters offline. Each one deletes only its own old caches, but the
  live one, when it updates, also clears staging's, which staging then fetches again.
- Search engines are kept out as on the live site (`noindex`).

A separate address (Cloudflare Pages, Netlify, or a custom domain) would remove the first two points; the overlay and
`scripts/stage.mjs` work the same there.

**Previews of pull requests.** `.github/workflows/preview.yml` builds the staging copy (no services) and the single-file
version for every pull request, as a download: open the run under Actions, download `trial-run-preview-<number>`,
unzip it, and run `npx serve trial-run-preview` (or open `single-file.html`).

## Remote switches

`www/flags.json` is read by the app at start-up and can switch some feature flags on or off without a release. Use
it as a kill switch (turn off payments if checkout breaks), to open the pilot kit, or to narrow the languages offered.

```json
{
  "flags": { "payments": false, "pilot": true },
  "expires": "2027-02-01"
}
```

How it works (`www/js/app/core/remote-flags.js`, `core/flags.js`):

- **When it takes effect.** Start-up never waits for the network. The app applies the copy it fetched last time, then
  fetches a fresh copy in the background (past every cache: a fresh query string, `cache: "no-store"`, and the
  service worker never touches `flags.json`). So a change reaches each person at their next start after their app has
  seen it: on the website, usually the second page load; in the apps, the next launch after one with a connection.
- **What it can change: only what the allow-list (`REMOTE_POLICY`) says.** Each flag lists whether it may be switched
  off, whether it may be switched on, and what it needs first:

  | Flag | Off remotely | On remotely |
  |---|---|---|
  | `payments` | yes | only with `paymentsUrl` and accounts set in `config.js` |
  | `priceTest` | yes | only with `paymentsUrl` and `payments` on |
  | `partnerPortal`, `liveHouseholds`, `analytics`, `serverMarking`, `backers` | yes | only with accounts set |
  | `emails` | yes | only with `emailUrl` and accounts set |
  | `cats`, `sim2`, `pilot`, `nativeShare`, `appLinks` | yes | yes |
  | `aiConsent` (consent before AI answers) | **never** | yes |
  | `insurer`, `meetups`, `reviewerDemo`, `reviewMode`, `realtime` | yes | **never**: a release only (legal or moderation review, a review-only sign-in) |
  | `locales` | can narrow to languages `config.js` already offers; English always stays | never adds one |

  Anything else in the file (a flag not in the list, a new flag nobody has added yet, `supabaseUrl`, `launchMode`,
  any other setting) is ignored. Refusals are written to the browser console ("remote switch for X not applied") and
  to `TR.REMOTE_FLAGS`.
- **When something goes wrong.** A file that is missing, slow (over 1.5 s, `remoteFlagsTimeout` in `config.js`),
  broken or too large (16 KB) changes nothing: the last good copy stays, so a kill switch stays on while someone is
  offline. A copy older than 30 days is dropped. A file whose `expires` date has passed clears the switches; with no
  copy, the flags in `config.js` apply.
- **Where it is read from.** `remoteFlagsUrl` in `www/config.js`: `"flags.json"`, the copy deployed with the site.
  The iOS and Android apps carry their own `www/`, so their release builds point it at the live site's copy
  (`scripts/native-config.mjs`, run by the release workflow): a change to `flags.json` on `main` reaches the apps too.
  Empty: nothing is fetched. Staging has its own (`/staging/flags.json`, from `deploy/staging.json`).

To switch something: edit `www/flags.json` on `main` (or `deploy/staging.json`'s `remoteFlags` for staging) and push.
To undo: set `"flags": {}` and push. To add a new flag to the allow-list, add it to `REMOTE_POLICY` with its rules and
a line in the table above; until then it is never switched remotely. Tests: `tests/remote-flags.test.js`,
`tests/release.js`.

## App Store and Google Play uploads

To put a build on your own phone before any store account exists, see `docs/phone-install.md` (`npm run phone:ios`,
`npm run phone:android`).


Ready for when the store accounts exist. On a version tag, `.github/workflows/release.yml`:

1. checks the tag is `package.json`'s version and the copies agree;
2. **iOS** (macOS runner): `npm ci`, points the remote switches at the live site, `npx cap sync ios`, then
   `bundle exec fastlane ios beta` (`fastlane/Fastfile`): imports the distribution certificate and provisioning
   profile, signs a Release build, exports `TrialRun.ipa` and uploads it to TestFlight;
3. **Android**: the same, then `bundle exec fastlane android internal`: builds a signed release App Bundle (signing
   passed to Gradle as properties, nothing in `build.gradle`) and uploads it to Google Play's internal testing track;
4. keeps the signed `.ipa` and `.aab` as downloads on the run for 30 days.

Each platform runs only when its signing secrets are set, and uploads only when its upload key is set. Until then the
run says which secrets are missing (names only) and finishes successfully with that platform skipped. To build by hand
on a Mac: set the same names as environment variables, then `npm ci && npx cap sync && bundle install &&
bundle exec fastlane ios beta` (or `android internal`).

### Secrets the owner must add

GitHub: Settings > Secrets and variables > Actions > New repository secret. Use exactly these names.

**iOS, to build a signed app** (all three needed):

| Secret | What it is |
|---|---|
| `IOS_DIST_CERT_P12_BASE64` | The Apple Distribution certificate with its private key, exported from Keychain Access as a `.p12`, then base64: `base64 -i dist.p12 \| pbcopy` |
| `IOS_DIST_CERT_PASSWORD` | The password chosen when exporting the `.p12` |
| `IOS_PROVISIONING_PROFILE_BASE64` | An App Store provisioning profile for the app's bundle id (Apple Developer > Profiles), base64 of the `.mobileprovision` file |

**iOS, to upload to TestFlight** (optional; all three):

| Secret | What it is |
|---|---|
| `ASC_KEY_ID` | App Store Connect > Users and Access > Integrations > App Store Connect API: a key with the App Manager role; its Key ID |
| `ASC_ISSUER_ID` | The Issuer ID shown on that page |
| `ASC_KEY_P8_BASE64` | The downloaded `AuthKey_<id>.p8`, base64 |

**Android, to build a signed app bundle** (all four needed):

| Secret | What it is |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | The upload keystore (`keytool -genkeypair -v -keystore upload.keystore -alias upload -keyalg RSA -keysize 2048 -validity 10000`), base64. Keep a backup: Play App Signing holds the app signing key, this is the upload key |
| `ANDROID_KEYSTORE_PASSWORD` | The keystore's password |
| `ANDROID_KEY_ALIAS` | The key's alias (`upload` above) |
| `ANDROID_KEY_PASSWORD` | The key's password |

**Android, to upload to Google Play internal testing** (optional):

| Secret | What it is |
|---|---|
| `GOOGLE_PLAY_JSON_KEY` | The JSON key of a Google Cloud service account invited in Play Console > Users and permissions with release rights for the app (the whole JSON, not base64) |

Repository **variable** (not secret), optional: `PLAY_RELEASE_STATUS`. Google Play accepts only draft releases until
an app's first release is out, so uploads default to `draft` (finish them in Play Console). Once the app is set up, set
it to `completed` so testers get each build straight away.

### Before the first upload

- **The app ids.** The native projects use `com.pawprentice.app` (set by `npm run rebrand`, docs/rebrand.md). The
  upload lanes stop with a message while an id is still a `com.example.` placeholder, which neither store accepts. To
  change the id by hand, set it in `ios/App/App.xcodeproj` (`PRODUCT_BUNDLE_IDENTIFIER`),
  `android/app/build.gradle` (`applicationId`, and `namespace` with the Java package folder) and `www/brand.json`
  (`npm run brand`), see the Rebrand section of `docs/ARCHITECTURE.md`.
- **Create the apps** in App Store Connect and Play Console with that id. Google Play needs the very first bundle
  uploaded by hand in Play Console (download it from the release run); after that the workflow uploads.
- **Store listings and review notes**: `docs/store-review.md`.
- **Stripe, RevenueCat, Supabase and the Workers** are set up separately, one command each (`docs/switch-on.md`:
  `npm run setup:supabase`, `npm run setup:worker -- <name>`, `npm run switch-on -- <preset>`, `npm run golive:check`;
  the details are in `docs/payments.md`, `supabase/README.md` and the `worker/*/README.md` files); none of their keys
  belong in this workflow.

## Tests

| What | Where |
|---|---|
| The allow-list, prerequisites, locales, refresh, caching, expiry | `node --test tests/remote-flags.test.js` |
| `npm run release` and `scripts/version.mjs` on a scratch repository | `node --test tests/release.test.js` |
| `scripts/stage.mjs` (overlay, variables, label, caches) | `node --test tests/stage.test.js` |
| Remote switches in the app, the version in Me, staging under `/staging/` | `node tests/release.js` |
| The whole app against a real local Supabase and the Workers | `tests/integration/` (its README) |
| The go-live tools (`golive:check`, `setup:supabase`, `setup:worker`, `switch-on`; `docs/switch-on.md`) | `node --test tests/golive.test.mjs` |
