# Micro-video hub

Short clips (20 to 40 seconds) on lesson cards: uploaded and checked in the admin console, captioned, reviewed by a
vet and/or a behaviourist, and shown in lessons only once approved. Built and **off** (the `videoHub` flag). **No clip
exists yet**: the bucket and tables start empty, and nothing in the app pretends otherwise (no placeholder video).

| Part | Where |
| --- | --- |
| Database: bucket, tables, roles, workflow, audit log, storage policies | `supabase/migrations/0037_video.sql`, checked by `supabase/tests/video_check.sql` |
| Admin console: the Videos tab | `www/js/admin/videos.js` (one `createVideos` block in `www/js/admin/console.js`) |
| The checks before upload (pure, no browser needed) | `www/js/admin/videos-lib.js` |
| App: approved clips on lesson cards, the Me setting | `www/js/app/features/video/index.js`, through `videoExt` in `features/learn/media.js` and `cards.js` |
| Wording | `www/content/{en,de,cy}/strings-video.json` (de and cy are drafts) |
| Encoding on your own computer | `scripts/video-encode.sh` (needs ffmpeg; not used in CI) |
| Browser test | `tests/video-hub.js` (stand-in database and storage; also in `tests/a11y.js`) |

## The flag

`videoHub` in `www/config.js` and `www/js/app/core/flags.js`, default **false**. Remotely (`remote-flags.js`) it can
only be switched off.

- **Off:** the app never fetches `features/video/` or `strings-video.json`, makes no video calls, and lesson cards and
  Me are exactly as before (the hooks in `media.js` stay empty). The admin console has no Videos tab, and a video
  editor or reviewer who is not an admin gets "No access". Tested in `tests/video-hub.js`, section 1.
- **On, accounts not switched on** (no Supabase URL in `config.js`) or in the local preview: the module loads and
  does nothing.
- **On, with accounts:** the app asks the database for approved clips for this course and language, and shows each on
  its lesson card. The console shows the Videos tab to admins and to everyone in `video_staff`.

## How a clip gets into a lesson

1. **An editor adds it** (Videos tab, "Add a clip"): title, course, lesson card, language, and which reviewers it
   needs (vet for anything about health or handling; behaviourist for behaviour and training; both is fine). It is a
   **draft**.
2. **The editor checks the files in the browser.** Choose the clip and its captions (`.vtt`) and the second to take
   the poster from, then "Check the files". Nothing is uploaded until every check passes; each problem is explained
   in plain words with how to fix it. The poster is a JPEG drawn from that frame in the browser (at most 1280 pixels on
   its longest side).
3. **Upload and attach.** The three files go to the private bucket (`<clip id>/clip.mp4` or `clip.webm`,
   `captions.vtt`, `poster.jpg`); then `video_attach` checks the limits again, checks the three files are really in
   storage with the right size and type, and stores what the browser measured and the transcript.
4. **Details:** the alt description (what the clip shows, for people who cannot see it; 10 to 500 characters); whether
   people appear (hands and voices count) and, if so, who (roles or initials only) and that **a signed release is on
   file**, with its reference (LEGAL P104, P105); whether animals appear and, if so, the **welfare confirmation**: no
   animal in the clip is distressed, in pain, frightened or put at risk, and none was for the filming (P106). The
   transcript is made from the captions: speaker names from `<v Name>` tags, sound descriptions kept.
5. **Send for review** (`in_review`). It cannot be changed while in review.
6. **Reviewers decide** in the same tab (they watch it with captions and read the transcript): **approve**, **ask for
   changes** (back to draft, with a note), or **reject** (with a note; reopen to start again). A note is required to
   ask for changes or to reject. Reviewers are shown by initials and role, as in content review
   (`docs/content-review.md`). An editor cannot review their own clip. Any change to the files or details is a new
   **version**, and only approvals of the current version count.
7. **Approved** once every reviewer it needs has approved the current version. Only then can the public read its
   files; the app shows it at its next refresh. At most one approved clip per course, card and language: approving a
   new one withdraws the old one.
8. **Withdraw** takes it out of lessons at once: its files can no longer be signed. Links already given out keep
   working until they expire: the app asks for an hour, but whoever asks for a link chooses its lifetime (security
   review #27), so when a clip must stop being reachable (a consent withdrawn, a welfare concern) **delete it**, which
   removes the files. Reopen it to change it, or delete it.

Every step is in the clip's History (`video_audit`, append-only) and in the admin Audit log.

**Delete** (draft, rejected or withdrawn clips only; type DELETE): the console deletes the files from storage first,
then `video_delete` removes the clip and its reviews. The database refuses while any file is left
(`video_storage_not_empty`), so a deleted clip never leaves files behind. Its audit lines stay.

## The rules (our conventions)

These are this project's conventions, not a standard; change them in `videos-lib.js` `RULES` **and** in 0037's
checks together (the test compares them).

| Rule | Value | Why |
| --- | --- | --- |
| Length | 20 to 40 s; up to 60 s with a warning; under 20 or over 60 refused | the brief: micro-videos |
| File size | at most **25 MB** (26,214,400 bytes; also the bucket's limit) | a 40 s clip at our settings is 2 to 6 MB; 25 MB leaves room without costing people their data |
| Bitrate | a warning above 4 Mbit/s on average | mobile data |
| Format | **MP4** with H.264 video and AAC sound, "fast start"; or **WebM** with VP9 video and Opus sound | plays everywhere without server transcoding |
| Picture | at least 360 pixels on the shortest side, at most 1920 on the longest | sharp enough on a phone, not wasteful |
| Captions | a **WebVTT** file is required | captions are mandatory (`docs/accessibility.md`, WCAG 1.2.2) |

The file's container and codecs are read from its first bytes (not from its name), and the browser must be able to
play it to measure its length and size. A file that does not meet these is refused; convert it with the commands below.

**Captions** (`checkCaptions`), also conventions:

| Check | Limit |
| --- | --- |
| It parses | starts with `WEBVTT`; every cue has a readable timing line and text; cues in order, no overlaps |
| Line length | at most **42 characters** a line, at most **2 lines** a caption (common broadcast practice) |
| Reading speed | at most **17 characters a second** (all characters of the caption, spaces included, over its time on screen); about the speed many subtitling guides give for adults |
| Time on screen | a warning under 1 s |
| Covers the clip | the first caption within 3 s of the start, the last ending within 3 s of the end, never more than 8 s without a caption, nothing more than 0.5 s after the end |

Describe sounds that matter in square brackets (`[puppy whines]`, `[quiet]`) and name speakers with `<v Trainer>`.
A gap with nothing to say is still captioned (`[quiet]`), so people know nothing is missing. Someone must still check
the captions are **accurate** (the checks cannot): the reviewers do, as they watch.

## Encoding (no server transcoding)

There is no transcoding server: what the editor uploads is what people get. Encode before uploading:

```sh
# MP4 (H.264 + AAC), longest side at most 1280, at most 30 frames a second, fast start, no metadata
ffmpeg -i input.mov -map 0:v:0 -map "0:a:0?" -map_metadata -1 \
  -vf "scale='if(gte(iw,ih),min(1280,iw),-2)':'if(gte(iw,ih),-2,min(1280,ih))'" -fpsmax 30 \
  -c:v libx264 -profile:v high -level:v 4.0 -preset slow -crf 26 -pix_fmt yuv420p \
  -c:a aac -b:a 96k -ac 2 -ar 48000 -movflags +faststart lesson.mp4

# Trim to 20 to 40 s first if needed: put -ss 12 -t 30 before -i (start at 12 s, keep 30 s)

# WebM (VP9 + Opus) instead
ffmpeg -i input.mov -map 0:v:0 -map "0:a:0?" -map_metadata -1 \
  -vf "scale='if(gte(iw,ih),min(1280,iw),-2)':'if(gte(iw,ih),-2,min(1280,ih))'" -fpsmax 30 \
  -c:v libvpx-vp9 -crf 34 -b:v 0 -row-mt 1 -deadline good -cpu-used 4 -pix_fmt yuv420p \
  -c:a libopus -b:a 96k -ac 2 -ar 48000 lesson.webm
```

Or `scripts/video-encode.sh input.mov [output.mp4] [--webm] [--start S] [--length S] [--crf N]`, which runs the same
commands and says whether the result is within the limits. `-map_metadata -1` removes the phone's GPS position and
other metadata. If a clip comes out over 25 MB, raise the CRF by 3 (smaller, slightly softer). Portrait (9:16) and
landscape both work; the card fits the player to its width. Needs ffmpeg 4.4 or later (`-fpsmax`).

## Why signed URLs (and not a public bucket)

The bucket `lesson-videos` is **private**. The app gets approved clips' files through **signed URLs** valid for one
hour (`SIGN_SECONDS` in `features/video/index.js`), made with the public key. The storage service signs a path only
if the read policy lets the caller read it, and for the public that is only the three files of an **approved** clip
(`video_object_public`). So:

- a draft, rejected or withdrawn clip can never be read or signed by the public, even with a guessed path;
- withdrawing works at once for new requests; a link already handed out works until it expires. The app asks for an
  hour, but the storage service lets the caller choose the lifetime, so anyone could ask for a much longer link to an
  approved clip's file while it was approved (security review #27). Only deleting the files ends every link;
- signed links carry no account: which clips someone watches is not tied to them (the app calls with the public key,
  never the person's session, and sends nothing about playback).

A public bucket would serve every object to anyone with its path (drafts included) and withdrawing could not stop it.
The cost: the app refreshes the links (one call) about every 50 minutes while open.

The admin page allows `media-src 'self' blob: https:` for the preview (`www/admin/index.html`; `docs/security-review.md`).
The app's pages already allow `media-src https:`. Supabase Storage serves files from the project's own domain.

## In the app

- The clip sits on its lesson card in place of a `media/manifest.json` video (none exist). In German or Welsh it uses
  a clip in that language if there is one, else the English clip with English captions (labelled "English").
- **Never plays by itself**, with or without reduced motion: no autoplay, no loop.
- **Captions on by default**; "Turn captions on when a video starts" in Me (only shown once there is a clip for
  the course) switches the default off on this device.
- **Transcript** behind a button (with what the clip shows, the alt description); the alt description is also linked to
  the player for screen readers.
- **Save data:** with the browser's data saver, on mobile data (where the browser says so), or with the Me setting,
  nothing loads until the person presses play (`preload="none"`); otherwise only the first bytes
  (`preload="metadata"`). The caption under the player says so, with the clip's size.
- **Offline:** clips are **not** kept for offline use. The service worker never caches other sites, Supabase Storage
  included (`www/sw.js`), and the app does not ask it to. Me says "Videos need a connection". A later decision could
  change this; it would need a size budget.
- Settings live in `localStorage` `trialrun.video.v1` on this device only, never in the synced progress.
- A clip that fails to load says so under the player.

## Privacy and retention

- Clips are course content. The personal data here is: **staff** account ids (who made, changed and reviewed a clip;
  kept in the clip, its reviews and the audit log, like the admin audit log), staff **initials and roles**, and for a
  clip where people appear, the **"who appears" note** (roles or initials only; the database refuses emails, links and
  long numbers) and the **release reference** (where the signed release is filed; the release itself is never stored
  here). And, of course, the people who appear in an approved clip: that is what the release covers (LEGAL P104,
  P105).
- **Download my data** adds, for staff only, their video role, initials and the review decisions they made
  (`staff.video` in `user_data_export`). Nothing about learners: watching is not recorded. Learners' exports are
  unchanged. Export of clips themselves is not relevant.
- **Deleting an account** removes its `video_staff` row. Clip, review and audit rows keep the account id without a
  link (as `admin_audit` does), so the record outlives the account.
- **Retention:** no period is set for the audit log, reviews or withdrawn clips (LEGAL P107). Deleting a clip deletes
  its files and reviews; its audit lines stay.

## Owner steps

1. Run `supabase/migrations/0037_video.sql` (after 0001 to 0033). It creates the bucket; check in the dashboard
   (Storage) that `lesson-videos` is **not** public.
2. Add editors and reviewers in the SQL editor (initials, never names):
   ```sql
   insert into public.video_staff (user_id, role, initials)
   values ('<account id from Authentication, Users>', 'editor', 'AB');      -- or 'vet', 'behaviourist'
   ```
   Admins can do everything an editor can. One video role per person; reviewers cannot be editors.
3. Encode clips as above, write their captions, and get releases signed by everyone who appears **before** uploading.
4. Switch `videoHub` on in `www/config.js` when the first clips are approved (and the lawyer's items are answered).
5. Ask the reviewers to check captions for accuracy as well as the content.

## Needs review

- **Lawyer:** P104 to P108 in `docs/legal-review-list.md` (releases and lawful basis for people in clips; the release
  wording and how long references are kept; animal welfare and filming standards; retention of staff data and the
  audit log; hosting with Supabase, signed links, music and footage rights, and the accessibility statement).
- **Translators:** `strings-video.json` in German and Welsh are drafts (`docs/i18n/`).
- **Accessibility:** captions are checked mechanically; accuracy needs a person (reviewers). `docs/accessibility.md`
  1.2.x still reads N/A until the first clip is published; 1.2.5 (audio description) will need deciding then: the
  transcript with the alt description is our media alternative, and clips should be shot so the speech explains what
  is shown.
- **Thresholds** above are conventions picked for this project; the owner and an accessibility reviewer may change them.
