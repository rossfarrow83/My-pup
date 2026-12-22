# Draft lesson clips

One short narrated clip per lesson (12 puppy lessons, 12 kitten lessons; 20 to 40 seconds each), shown on the
lesson's **first card** while it is still a **draft**: a visible "Draft – not yet reviewed by a vet" badge sits next
to it (and the clip carries the same label burnt in), until a vet or behaviourist approves it. The owner decided the
drafts should be shown now, clearly marked, rather than wait for review. Built and **on** (the `lessonClips` flag), with the 24 draft clips from the business pack's media/lesson-clips-draft/ (12 puppy, 12 kitten, English).
The app ships with **no clip**: `www/video/lessons/manifest.json` is empty until the owner copies the files in.

| Part | Where |
| --- | --- |
| App: the poster button, badge, player and transcript | `www/js/app/features/lessonclips/index.js` (and `style.js`), through `clipExt` in `features/learn/media.js` and one line in `cards.js` `deck()` |
| The clips (static files) | `www/video/lessons/` with `manifest.json` and a `README.md` |
| Wording | `www/content/{en,de,cy}/strings-lessonclips.json` (de and cy are drafts) |
| Usage statistics | `lesson_clip_play`, `lesson_clip_complete` in `features/analytics/catalogue.js`, `docs/analytics.md` and `supabase/migrations/0041_lesson_clips.sql` (checked by `supabase/tests/lesson_clips_check.sql`) |
| Service worker | `www/sw.js` (video/ is media: never pre-cached, a copy only after a play) and `scripts/sw-list.mjs` (`NEVER_PRECACHE`; `--check` fails if video/ is listed) |
| Browser test | `tests/lesson-clips.js` (stand-in clips from `tests/fixtures/lesson-clips/`, made by its `make.sh`; also in `tests/a11y.js`) |
| Manifest check | `tests/lesson-clips-manifest.test.mjs` (`node --test`): the shipped manifest and every listed clip's files |

## The flag

`lessonClips` in `www/config.js` and `www/js/app/core/flags.js`, default **false**. Remotely (`remote-flags.js`) it
can only be switched off.

- **Off:** the app never fetches `features/lessonclips/`, `strings-lessonclips.json` or anything under `/video/`;
  lesson cards are exactly as before (the `clipExt` hooks in `media.js` stay empty). Tested in section 1 of the suite.
- **On:** the module loads **after the Road** (`later(..., { after: true })`), so nothing new is fetched before the
  Road is on screen; its styles come with it (`style.js`, no stylesheet). Nothing under `/video/` is asked for until a
  lesson is opened: then the manifest (a few hundred bytes) and the poster for that card. The clip and its captions
  load only when the person presses **Watch**.
- In the **demo** (`npm run demo`, every flag on) the clips appear with the files copied into `www/video/lessons/`;
  nothing in the demo build needed changing (same-origin files, `media-src 'self'`).

## What people see

- On the first card of a lesson that has a clip: a poster button **"Watch: about 30 seconds"** (the manifest's
  duration to the nearest 5 seconds) and, above it, the badge: "Draft – not yet reviewed by a vet", "... by a
  behaviourist" or "... by a vet or a behaviourist" (the manifest's `needs`).
- **Watch** puts a native player (`controls`, `playsinline`) in place of the button, moves focus to it and starts it,
  because the person asked. **It never plays by itself**: no `autoplay`, no loop. With **reduced motion** Watch loads the
  player and waits for the person to press play (it says so).
- **Captions on by default** (the WebVTT track is `default` and showing). If the person switched captions off for
  lesson videos in Me (the micro-video hub's setting, `trialrun.video.v1`, only shown with `videoHub`), the track is
  there but off.
- **Speed:** there is no separate Me speed setting; the player starts at the speed chosen for Listen (`S.media.rate`,
  0.75 to 2), and the browser's own controls can change it.
- **Transcript** behind a button: the caption text with speakers (`<v Narrator>` becomes "Narrator:") and sound
  descriptions kept, timings and markup taken out. It is fetched only when opened.
- **Keyboard:** the button, player and transcript are native controls in order. Arrow keys on the player stay with the
  player (they do not move to the next card, as they do elsewhere in a lesson).
- A clip that fails to load says so under the player.

Which clip, if any:

- the course (puppy or kitten) and the page's language must match. **German and Welsh show nothing** unless the
  manifest lists a clip in that language (no English fallback for drafts). The rescue course has none.
- only entries with `status: "draft"`; anything else (for example `"withdrawn"`) is ignored, which takes a clip out at
  the next page load.
- **launch mode** (`launchMode: true` in `config.js`): no draft clip, as `review-mode.js` keeps unreviewed content out
  in that mode.
- **review mode** (`reviewMode` flag, `?review=1`): the clip is shown with a line naming it ("Review: clip
  puppy/lesson-1 (en)") for reviewers' notes.
- **An approved clip wins.** If the micro-video hub (`videoHub`, `docs/video.md`) has an approved clip for the first
  card, or `media/manifest.json` lists a video for it, the draft is not drawn at all (`deck()` offers the draft only to
  an empty first card). The hub's approval rules are unchanged. The hub fetches its clips after the lesson opens; if
  its answer arrives while the draft is showing, the next render replaces the draft with the approved clip.

## Offline and caching

`www/video/` is never in the service worker's offline list (`scripts/sw-list.mjs` leaves it out and `--check` fails
if it is ever listed). `www/sw.js` treats `/video/` like `/media/`: network first; after a play the app asks it to
keep a copy of the clip, its captions and poster in the size-limited media cache (6 files, 80 MB, oldest out first),
so a clip someone has watched may play offline. The manifest is an ordinary small file.

## Privacy

- Usage statistics, **only with consent** (the existing consent-gated sender in `core/util.js` `track`):
  `lesson_clip_play` (first play in this visit, and again after it played to the end) and `lesson_clip_complete` (it
  played to its end), each with `course` (`puppy` or `kitten`) and `lesson` (1 to 12). Nothing else about watching is
  kept or sent; no free text.
- The clips are static files from the app's own site: no account, no outside service.

## Owner steps

1. Copy each clip into `www/video/lessons/<course>/<lesson-id>/` as `clip.mp4` (H.264 + AAC, fast start),
   `captions.vtt` and `poster.jpg`; `<course>` is `puppy` or `kitten`, `<lesson-id>` is `lesson-1` to `lesson-12` (the
   `id` in `lessons.json` and `cat-lessons.json`). A German or Welsh clip goes in `<lesson-id>/de/` or `<lesson-id>/cy/`.
2. List each in `www/video/lessons/manifest.json` (see the README there):
   `{ "course": "puppy", "lesson": "lesson-1", "lang": "en", "duration": 31, "needs": "vet", "status": "draft" }`.
   The posters can be made from the clips: `NODE_PATH=$(npm root -g) node scripts/lesson-posters.mjs` (ffmpeg and
   Playwright's Chromium) takes a still frame from each English clip, a different scene for each (not the clip's title
   card, which all look alike), and burns in the lesson's number, its title and the "Draft – not yet reviewed by ..."
   marking, large enough to read on a phone; 1280 x 720 JPEG under 60 KB. `--dry-run` writes them to a temp folder.
   The shipped draft posters were made this way.
3. Run `node --test tests/lesson-clips-manifest.test.mjs` (checks the manifest and that every file is there, is an
   H.264 MP4 with fast start, WebVTT captions and a JPEG poster, 20 to 40 seconds), then `npm run sw` and
   `npm run -s sw:check` (nothing changes in the offline list; it confirms video/ stays out).
4. Switch `lessonClips: true` in `www/config.js`.
5. Run `supabase/migrations/0041_lesson_clips.sql` (adds the two events to the first-party store's catalogue).
6. When a clip is approved, upload it through the micro-video hub (`docs/video.md`) and remove its draft entry.

## Needs review

- **Vet / behaviourist:** every clip (that is the point of the badge). Until then the badge and the burnt-in label say
  so. Whether drafts of health content should be shown at all before review is the owner's decision (made); launch
  mode keeps them out.
- **Translators:** `strings-lessonclips.json` in German and Welsh are drafts (`docs/i18n/`).
- **Accessibility:** the captions' accuracy needs a person; the transcript is made from the captions. The 16:9 crop of
  the poster on the button may cut a portrait poster; check with the real posters.
- **Lawyer:** no new item was added. The questions the micro-video hub raised (P104 to P108: releases for anyone who
  appears or is heard, animal welfare during filming, music and footage rights) apply to these drafts too, because
  they are shown to the public before review; the owner should confirm them for each clip before switching the flag
  on. Showing unreviewed health and handling content is the same situation as the draft lesson text the app already
  shows with its "draft lesson content" note, and launch mode keeps both out.

## Voice credit

The narration is a synthetic voice (Piper en_GB-cori-medium, MIT; trained on NVIDIA's Hi-Fi TTS dataset, CC BY 4.0, reader Cori Samuel). CC BY needs attribution, so every clip shows `lessonclips.credit` under it (en, de, cy).
