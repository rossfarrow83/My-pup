# Rebranding: one command, then a review

"Trial Run" is a working name. When the real name is chosen, one command changes it everywhere in this repository on a
branch of its own, and a person reviews that branch before it is merged. Nothing is pushed, published or sent.

This guide is for the owner. It says what the command changes, what it never changes and why, how to review the
result, and what still has to be done outside the repository.

## Before you run it

1. **Choose the name, and clear it.** Whether a name is free to use (trade marks, company names, the App Store and
   Google Play) is a legal question, not something this tool checks (`docs/legal-review-list.md`, P154).
2. **Decide the short name** shown under the icon on a phone's home screen. iOS shows about 12 characters and cuts the
   rest; if the name is longer, give a shorter one with `--short`.
3. **Optional, but best done in the same run:**
   - the **domain** (for example `pawpermit.example`), once it is bought;
   - the **app id**, in reverse-DNS form (for example `com.pawpermit.app`). It becomes the iOS bundle id and the Android
     application id, and **cannot be changed after the first store release**. The stores refuse `com.example` ids;
   - the **logo** (an SVG, or a square PNG of at least 1024 px), for every app icon and splash screen.

   Anything you leave out now can be done later by running the command again on the rebrand branch with the extra
   option.
4. Commit or stash any unsaved work, and check out a branch other than `main` (the command refuses `main` and
   `master`, and refuses unsaved edits, so the rebrand is always one clean commit of its own).

## Running it

Look first, changing nothing:

```
npm run rebrand -- --name "Paw Permit" --app-id com.pawpermit.app --domain pawpermit.example --dry-run
```

The dry run lists every file that would change (and how many replacements of each kind), the files that would move,
and the result of the final scan. Then run it for real (the same line without `--dry-run`):

```
npm run rebrand -- --name "Paw Permit" --app-id com.pawpermit.app --domain pawpermit.example --logo ~/Downloads/logo.svg
```

| Option | What it sets | Default |
|---|---|---|
| `--name` | The product name everywhere. At most 30 characters (the App Store and Google Play limit). Letters, digits, single spaces, hyphens, full stops and "!" only: the name goes into code, JSON, XML and HTML as it is. | required |
| `--short` | The name under the home-screen icon (iOS display name, Android launcher name, the web app's short name). A warning if over 12 characters. | the name |
| `--title` | The browser tab title. | the name |
| `--domain` | The site address (`https://<domain>/`): `brand.json` `siteUrl`, `config.js`, the Workers' `SITE_URL` and allowed origins, app link hosts, `support@` and `security@` addresses, the auth email templates, the forwarding page for the old GitHub Pages address. | unchanged |
| `--app-id` | iOS bundle id, Android application id and namespace (the Java package folder moves with it), the widgets' App Group, the app link files. | unchanged |
| `--logo` | Every app icon and splash screen (`scripts/app-icons.mjs --master`). Needs Playwright (`NODE_PATH=$(npm root -g)`). | unchanged |
| `--slug` | The lower-case form used in file names (`paw-permit-my-data.json`) and the notification icon (`ic_stat_paw_permit`). | from the name |
| `--dry-run` | Show everything, change nothing. | |

It makes the branch `rebrand/<slug>` (for example `rebrand/paw-permit`) from the branch you are on, changes the files,
runs the generators, checks, and commits. If a check fails, it commits nothing and says what is wrong; if a generator
fails, it puts everything back as it was. Running it again with the same options changes nothing.

`npm run rebrand -- --scan` lists every remaining old name in the repository, by category, at any time.

## What it changes

- **The app's wording** in English, German and Welsh (`www/content/`), including the emails (which use `{brand}` and
  are rebuilt into the email Worker) and the few sentences written in code (console messages, the admin console's
  reply templates, calendar file titles).
- **`www/brand.json`**: the name, the short name, the title, and with the options the app id and the site address.
  Then `npm run brand` copies them into the page title, the web app manifest, `capacitor.config.json` and the colours.
- **The static pages**: privacy notice, terms, join, verify, support, account deletion, security, Kickstarter and
  supporters pages, the partner portal and the admin console. Where a page allows an inline script by its hash
  (Content-Security-Policy), the hash is updated with the script's wording.
- **The search pages** (`npm run seo`), the app link files (`www/.well-known/`), the offline file list (`npm run sw`;
  the cache number goes up so everyone gets the new wording offline too).
- **The native apps**: the iOS display name, bundle id and widget names; the Android app name, application id,
  namespace and Java package folder (`MainActivity` and the widgets move with it, and the command checks that every
  package line, import and manifest entry still matches); the notification icon's file name (`ic_stat_<slug>`).
- **The Workers' messages**: notification titles (from `brand.json`), the insurer hand-off emails, the AI helper's
  instructions, and with `--domain` their site address and allowed origins.
- **Names of files people download** (`<slug>-my-data.json`, `<slug>-progress.png`, the calendar files, the admin
  console's CSV exports).
- **The docs and the tests** that quote the name, so the tests still pass on the new name.
- English articles before the name ("a Trial Run admin" becomes "an Example Pets admin") and possessives ("Example
  Pets' admins" for a name ending in s).
- German compounds keep their hyphens, from a one-word name too ("Pawprentice-Website" becomes
  "Example-Pets-Website").

## What it never changes, and why

These keep the working name on purpose. The command's final scan allows each of them only for the reason given here
(the list, with the exact patterns, is `SCAN_RULES` in `scripts/rebrand.mjs`); anything else that still says the old
name fails the run.

| Kept | Why |
|---|---|
| Storage keys on people's devices: `trialrun.v1` and every `trialrun.*` key (progress, settings, sign-in, the widgets' shared settings) | Renaming a key loses that person's progress, settings or sign-in. Nobody sees these names. |
| Service worker cache names (`trialrun-shell-*`, `trialrun-media`) | The update code finds old caches by this prefix; a new prefix would strand the offline copy people already have. |
| Saved-file and export formats (`trialrun-sim`, `trial-run-my-data-v1`, `trial-run-research-v1` and the like) | Files people already downloaded or saved must still load. |
| Calendar event UIDs (`…@trialrun`) | Calendars that imported the events would get duplicates instead of updates. |
| Notification tags and in-page event names | Internal labels; a changed tag would stop a new reminder replacing the old one on screen. |
| Analytics event names and feature flag names | They do not contain the name, and renaming them would break the statistics and the remote switches. |
| The database (`supabase/`): migrations, cron jobs, test databases, export format names | An applied migration is never edited. The one heading a database function wrote with the product's name (the research data dictionary, migration 0038) is brand-neutral since migration 0053. |
| Cloudflare Worker and Pages project names (`trial-run-ask`, `trial-run-email`, ...), CI artefact names, npm package names | Renaming one makes a new Worker or project at a new address. Rename them in the dashboards later if wanted; nothing in the app shows them. |
| The partner webhook headers (`X-TrialRun-Signature`, `-Delivery`, `-Event`) | Partners' systems check them by name. |
| Native class, plugin and target names (`TrialRunWidgets`, `TrialRunWidget.java`, `trialrun_widget_*.xml`) | Internal; renaming them means renaming the Xcode target and the plugin bridge together, for nothing anyone sees. |
| The app id already chosen with `--app-id` (for example `com.pawpermit.app`), on a later rename that does not give `--app-id` again | Once the app is in the stores its id can never change. The scan allows it, its Java package folder and the App Group, and still fails anything else with the old name. |
| `CHANGELOG.md` | It records what shipped under the old name. |
| The GitHub Pages address as the app's last-resort site address (`www/js/app/core/site.js`, used only when `config.js` has no valid `siteUrl`) | Links already out there use it, and the forwarding page sends them on to the new domain. |
| Made-up test data (`ada@trialrun.example` and the like) | Fixtures, never shown. |
| Consents already recorded | Each consent row keeps the exact wording the person agreed to; new consents use the new name (P155). |

## Reviewing the branch

1. See the size and shape: `git show --stat HEAD` (about 430 files, nearly all one- or two-word changes).
2. Read the parts people read most, in the diff (`git diff <your branch>..rebrand/<slug>`):
   - the privacy notice and terms (`www/privacy.html`, `www/terms.html`): they name the product throughout;
   - the email templates (`worker/email/auth-templates/`, `www/content/en/emails/`) and the consent sentence
     ("Yes, send me occasional emails ... from <Name>");
   - the German and Welsh wording: a name can read oddly inside a German compound ("Paw-Permit-Website") or a Welsh
     sentence. Both translations are drafts awaiting native review anyway (`docs/i18n/`); add the new name to that
     review.
   - sentences where the article or possessive was changed automatically ("an", "Pets'"); names that start with a
     vowel letter but not a vowel sound ("a Unicorn ...") need a hand fix.
3. Push the branch and open a pull request: the full test suite runs on it as on any other branch.
4. Try it on a phone: the home-screen name, the notification icon, the widget's name, a share card, a downloaded
   calendar file.
5. Merge it like any other branch.

## After merging (in this repository)

- **Native projects:** run `npx cap sync`, then open both projects once (Xcode, Android Studio) to check they build.
  The notification icon's *drawing* (`android/app/src/main/res/drawable/ic_stat_<slug>.xml`) is the paw L-plate's paw:
  redraw it from the logo as a one-colour vector.
- **Pictures that show the name** are not text and are not changed: store screenshots
  (`scripts/store-screenshots.mjs`), the demo video and bundle (`npm run demo:video`, `npm run demo:zip`), lesson
  posters, the Kickstarter page's pictures (`scripts/back-media.mjs`, `docs/backers.md`) and any other image under
  `www/media/` with the name drawn in. Remake the ones that show it.
- **Database:** nothing for a later rename. The research data dictionary's heading named the working name
  (`supabase/migrations/0038_research.sql`, `admin_research_export`); `0053_research_heading.sql` made it
  brand-neutral ("Research dataset: data dictionary"), so it no longer changes with the name.
- **App link files:** fill in `deploy/app-links.json` (Apple team id, Play signing fingerprint) and run
  `node scripts/app-links.mjs` (`docs/store-review.md`, item 6).

## Outside this repository

None of these can be done from here. Each is a change in a dashboard or another repository.

- **App Store Connect:** register the bundle id (and the widget extension's, `<app id>.widgets`, the App Group
  `group.<app id>`, Associated Domains for the domain), set the app name (30 characters) and subtitle.
- **Google Play Console:** the app's name (30 characters), short and full description. A new application id is a new
  app listing.
- **Store listing text, privacy label and data safety answers:** in the business repository
  (`trial-run-business/docs/store-listing.md`).
- **Firebase** (push on Android and iOS): a project and app for the new ids; new `google-services.json` and
  `GoogleService-Info.plist` (never committed: `docs/notifications.md`).
- **Domain and DNS:** point the domain at the site (`docs/hosting-cloudflare.md`); publish the forwarding page for the
  old GitHub Pages address (`deploy/cloudflare/github-forward.html`).
- **Supabase:** Authentication, URL Configuration: the Site URL and the Redirect URLs for the new domain
  (`supabase/README.md`); paste the regenerated auth email templates and subjects (`worker/email/auth-templates/`).
- **Email sending:** verify the new sending domain with the provider (SPF, DKIM, DMARC), then set the email Worker's
  `EMAIL_FROM`, `EMAIL_FROM_MARKETING`, `REPLY_TO` and `COMPANY_NAME` (`worker/email/wrangler.toml`), and the insurer
  Worker's `LEADS_FROM`. Create the real support and security inboxes (the placeholders `support@` and `security@` the
  domain are written in by `--domain`; `docs/security-review.md`).
- **Workers:** redeploy each (`npm run deploy` in each `worker/*` folder) so the new site address and allowed origins
  apply; the Turnstile widget's hostnames; the push Worker's `APNS_TOPIC` (the new bundle id).
- **Kickstarter page:** the campaign name, text, images and links.
- **The business pack** (`trial-run-business`): its documents, review packs and media are made by its own scripts
  (for example `media/marketing-2026-12/scripts/`); rerun them there with the new name.
- **Other accounts that show the name:** analytics and error reporting project names (PostHog, Sentry), social
  handles, the GitHub repository's description.
