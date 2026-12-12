# Podcasts and panels

Episodes and panel discussions in the app's Learn tab, with chapters, a searchable transcript and a full player, and
an RSS feed for podcast apps. Behind the `podcasts` flag, **off**. It ships **empty**: there are no recordings yet,
`podcasts.json` has no episodes, and there is no placeholder audio anywhere. How to record a panel and add an episode:
`docs/podcast-recording-guide.md`.

## What it does

- **Learn, "Listen":** a card in Learn once at least one episode is approved and ready; no card otherwise. It lists
  the newest three, with "Carry on from 12:30" where you stopped, and "All episodes".
- **The Listen screen** (`#listen`, or `#episode=<id>` from the feed or a share): the episodes, newest first, and the
  open one's player beside its transcript (side by side from 900 px, one above the other on a phone).
- **The player:** Play and Pause, Back 15 s, Forward 30 s, a position slider (spoken as "2:30 of 5:00"), speed 0.75×
  to 2×, a sleep timer (15, 30, 45 minutes, 1 hour, or the end of this chapter), chapters (the current one marked; a
  chapter plays from its start), who is speaking with their role and declared interests, and the lessons the episode
  goes with.
- **Keyboard shortcuts**, listed in the player: K play or pause, J back 15 s, L forward 30 s, P and N previous and next
  chapter, < and > slower and faster. They work only while focus is in the player, never in a list, slider or text box
  (WCAG 2.1.4).
- **Media Session API:** the title, the speakers and the show on the lock screen and in the notification shade; play,
  pause, back, forward, seek, and previous and next chapter from there and from headphone buttons.
- **The transcript** beside the player: WebVTT (`.vtt`) shows each line with its speaker and time (tap the time to
  play from there) and follows along as it plays (can be switched off); plain text (`.txt`) by paragraph. Search
  ignores case and accents, marks the words and says how many lines matched. It is marked with the episode's language
  (`lang`), and in German or Welsh the screen says the audio is in English.
- **Resume, on the phone only:** the place in each episode, the open episode, the speed and follow-along are kept in
  `localStorage` under `trialrun.podcasts.v1`, never in the synced progress (`trialrun.v1`) and never sent anywhere.
  No listening event goes to usage statistics.
- **Background play:** the audio element lives outside the screen, so redrawing it does not stop playback. Leaving the
  Listen screen pauses (the place is kept). Nothing pauses it when the app goes to the background or the screen
  locks: on the web and in the PWA it keeps playing wherever the browser allows, with the lock screen controls above.
  In the iOS app, audio in the background needs the "audio" background mode (`UIBackgroundModes` in `Info.plist`),
  which the app does not have and this feature does not add: App Review asks for a reason, so it is an owner decision.
  Whether the Android app's web view keeps playing in the background depends on the device and Android's battery
  rules. Neither app has been tried on a device.
- **Offline:** the service worker never pre-caches `media/`; after you press play it keeps a copy of the audio and
  transcript (`mediaCache`, the same few-files limit as the micro videos).

## The review gate

Episodes follow the course's content review (`docs/content-review.md`): `draft`, `in_review`, `approved`, through
`scripts/content-review.mjs`, with a vet and a behaviourist (keywords add the lawyer). They have their own pack,
"Podcasts and panels" (`review-plan.js`, area `podcasts`).

- **Only approved and ready episodes are shown or published.** Ready (`features/podcasts/model.js` `problems()`):
  an id, title, summary, kind, date, audio file and type, duration, a transcript (`.vtt` or `.txt`), chapters in
  order inside the duration, every guest with a name, role, kind and declared conflicts of interest ("none" counts;
  empty does not), lessons 1 to 12.
- **No transcript, no approval.** `review-plan.js notReady()` makes `review:import` refuse an approval of an episode
  without a transcript or audio, and `review:check` fail an approved one that lost them. The app also skips an
  approved episode that is not ready and names it in the console.
- **Drafts do not hold back launch.** Unlike other content, an unapproved episode is never shown, so it does not
  block `launchMode` (`SHOWN_ONLY_APPROVED`).
- **Review mode** (`reviewMode` flag and `?review=1`) shows ready drafts too, marked "Draft: not published", so the
  team can listen in place.

## The RSS feed

`scripts/podcast-feed.mjs` (`npm run podcast:feed`) writes `www/podcast/feed.xml` and one chapters file per episode
(`www/podcast/chapters/<id>.json`, the Podcasting 2.0 JSON chapters format) from **approved, ready episodes only**.

- RSS 2.0 with the iTunes tags Apple Podcasts reads (`itunes:image`, `itunes:category`, `itunes:explicit`,
  `itunes:duration`, `itunes:episode`, `itunes:owner` when set) and the Podcasting 2.0 tags (`podcast:guid` as the
  UUIDv5 of the feed address, `podcast:transcript` with `rel="captions"` for WebVTT, `podcast:chapters`,
  `podcast:person` for the host and guests). Each episode's description lists who is speaking, their role and declared
  interests, and the transcript's address. No build date: the same content gives the same file.
- **Not published while either switch is off:** it is written only when `www/config.js` has `flags.podcasts` and
  `podcastFeed` both `true`. Otherwise the script removes any feed file, and the app shows no Subscribe link.
- **CI** (`npm run podcast:check`, in the tests workflow's generated-files step and as a gate in the Pages deploy):
  fails if an approved episode is not ready or its files are missing from `www/`, if the feed is not valid (a strict
  XML reader, then the RSS, iTunes and Podcasting 2.0 rules it relies on), if `www/podcast/` is not exactly what the
  script would write, or if a feed file is there while unpublished. While unpublished it still builds and validates
  the feed in memory. Drafts that are not ready are listed as warnings.
- The show's title and description are the wording `podcasts.show_title` and `podcasts.show_description` in
  `strings-podcasts.json` (English); the address is `brand.json` `siteUrl`. Category: Kids & Family, Pets & Animals,
  an assumption to check against Apple's current list (`CATEGORY` in the script).

## Flag behaviour

| | Off (shipped) | On |
|---|---|---|
| Modules | `features/podcasts/` not fetched | `index.js`, `model.js`, `style.js` (styles added from JS, no stylesheet) |
| Content | `podcasts.json`, `strings-podcasts.json` not fetched | loaded with the rest |
| Learn | as before: the old Listen card from `media/manifest.json` (`learn/media.js`), empty, so nothing | the Listen card when an approved episode exists; otherwise the old card as before |
| `#listen`, `#episode=` | unknown screen and link, as before | the Listen screen |
| Phone storage | nothing | `trialrun.podcasts.v1` once something is played |
| Feed | none | only with `podcastFeed: true` too |

Remote switches (`core/remote-flags.js`): `podcasts` can be switched **off** remotely (Listen disappears at the next
start), never on. Switching it off remotely does not take down a published feed file: set `podcastFeed: false`, run
`npm run podcast:feed` and deploy.

The one shared change: `learn/media.js` has a `listenExt` hook (`html` is `null` unless this module sets it), so the
Listen card can be taken over without editing the Learn view.

## Files

| File | What |
|---|---|
| `www/js/app/features/podcasts/index.js` | the Learn card, the Listen screen, the player, sleep timer, keys, Media Session, transcript, storage |
| `www/js/app/features/podcasts/model.js` | the episode rules, transcript parsing and search, the stored data; pure, shared with the feed script and the tests |
| `www/js/app/features/podcasts/style.js` | the styles, added only with the flag on |
| `www/content/{en,de,cy}/podcasts.json` | the episodes (empty) |
| `www/content/{en,de,cy}/strings-podcasts.json` | the wording (German and Welsh are drafts) |
| `scripts/podcast-feed.mjs` | the feed: build, validate, write, check |
| `tests/podcasts.js`, `tests/podcasts.test.mjs` | the browser suite and the Node tests |
| `tests/fixtures/podcasts/` | made-up example episodes and transcripts for the tests only (the tests make the audio, silence, in memory) |
| `docs/podcast-recording-guide.md` | formats, consent checklist, kit, loudness, naming, workflow, adding an episode |

## Owner steps

1. Have the lawyer draft the guest release and answer P94 to P97 (`docs/legal-review-list.md`) before the first
   recording.
2. Record, edit and transcribe an episode, and add it as a draft (`docs/podcast-recording-guide.md`).
3. Send the "Podcasts and panels" pack to a vet and a behaviourist with the audio and transcript; import their sheets.
4. Switch `podcasts: true` in `www/config.js` (`flags`) for a release.
5. For the feed: add square artwork of 1400 to 3000 px as `www/icons/podcast-cover.png` (the feed uses
   `icons/icon-1024.png` until then, which Apple Podcasts will not accept), set `podcastOwnerEmail`, set
   `podcastFeed: true`, run `npm run podcast:feed`, commit `www/podcast/`, deploy, then submit
   `https://<site>/podcast/feed.xml` to the podcast directories you want.
6. If you want playback to continue in the background in the iOS app, add the audio background mode and be ready to
   explain it to App Review; try background play on real iOS and Android devices either way.

## What needs review

- **Vet and behaviourist:** every episode, through the review pack (audio, transcript, chapters, guests' interests).
- **Lawyer:** P94 to P97 (releases, declared interests, advice in audio, third-party content and venues).
- **Native speakers:** the German and Welsh wording in `strings-podcasts.json` (drafts; Welsh number mutations in
  `podcasts.minutes`, `podcasts.matches` and `podcasts.learn_text` especially), and translated episode titles and
  summaries when there are episodes.
- **Accessibility on devices:** VoiceOver and TalkBack with the player and the transcript (`docs/accessibility.md`).
