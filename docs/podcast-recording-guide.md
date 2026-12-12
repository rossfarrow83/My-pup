# Recording guide: episodes and panel discussions

For whoever records, edits and publishes the podcast (`podcasts` flag; the app side is in `docs/podcasts.md`). There
are **no recordings yet**. Nothing in the repository stands in for one, and nothing should: no placeholder audio, no
made-up guests, no "coming soon" episode in `podcasts.json`. The only example episodes are the test fixtures in
`tests/fixtures/podcasts/`, which are labelled as made up.

The path for every episode is the same as for course content: record, edit, transcribe, review (a vet and a
behaviourist approve it, as for lessons), then publish. An episode is only shown in the app and only goes in the feed
once it is approved **and** has its audio, a transcript and every speaker's role and declared interests.

## 1. Formats

Keep episodes short enough to finish on a walk: 15 to 30 minutes, with chapters every 3 to 8 minutes. Each format
below is a suggestion; change it as you learn what people listen to.

| Format | Who | Shape | Goes with |
|---|---|---|---|
| **Vet panel** | a host, one or two vets | the first vet visit, vaccinations and parasite control in general terms, what "normal" looks like in the first weeks, when to phone the practice | the health lessons, the companion's plan |
| **Behaviourist panel** | a host, one or two behaviourists or qualified trainers | toilet training, the first nights, being left alone, biting and mouthing, socialisation without overdoing it | the toilet, sleep and play lessons |
| **Rescue panel** | a host, someone who works for a rescue, an adopter | what a rescue asks and why, the first weeks with an adult dog (decompression), when to ask for help | the rescue course |
| **New owners' panel** | a host, two or three people who got a puppy, kitten or rescue dog in the last year | what surprised them, what they would do again, what they would not; no advice about anyone else's animal | the Road, Puppy's here |
| **Short episode** | one specialist and the host | one question answered well (for example "Is crying on the first night normal?") | one lesson card |

For every panel:

- **Agree the questions beforehand** and send them to the guests, with the lesson cards they relate to, so the
  episode and the course say the same thing. If a guest disagrees with a card, note it for the reviewers rather than
  airing a contradiction the course does not resolve.
- **General information only.** The host says near the start, in plain words, that the episode is general
  information and not advice about anyone's own animal, and that a listener worried about their animal should
  contact their vet. The exact words are for the lawyer (`docs/legal-review-list.md`, P96).
- **No individual cases that identify anyone**: no client or patient names, no addresses, no identifiable rescue
  animals without the rescue's agreement.
- **No product or brand recommendations** unless the reviewers have agreed them; a guest who mentions one must have
  declared any link to it.
- **Ask every guest to declare their interests** before recording (paid work, sponsorship, products they sell or
  promote, the organisation they work for) and write it down. "None" is an answer; an empty one is not. The app and
  the feed show it next to their name (P95).
- **Mixed panels** (a vet and a behaviourist together) work well for topics that cross over, such as pain showing up
  as a behaviour change.

## 2. Consent and release: a checklist, not a form

**No consent or release form exists, and this guide is not one.** A lawyer needs to draft the release before the
first recording (`docs/legal-review-list.md`, P94 to P97). Until then, use this list to brief the lawyer and to check
nothing is missed:

- [ ] What is recorded (audio only? any video?), where, and by whom.
- [ ] Where it will be published: in the app, in the RSS feed (and so on any podcast app that reads it), the
      transcript, and any short clips.
- [ ] That the episode will be edited, and whether the guest may hear the edit before it is published.
- [ ] How long it stays published, and what happens if the guest withdraws (the app can remove it; copies already
      downloaded by podcast apps cannot be recalled).
- [ ] Their name and role as they want them shown, and their declared interests (section 1).
- [ ] Payment, expenses, or none.
- [ ] The lawful basis for using their voice and name (consent or another basis: the lawyer's decision).
- [ ] For new owners: that they talk only about their own animals and experience, and nothing that identifies other
      people.
- [ ] For recordings at a venue (a clinic, a rescue centre): the venue's permission, and no clients, patients or
      staff recorded who have not agreed.
- [ ] Music, sound effects or clips: none unless there is a written licence (P97).

Keep signed releases in the private business folder, never in this repository (it is public). The repository holds
only the guest's name and role as published.

## 3. Recording kit

Suggestions by type, not by brand: check current reviews and prices yourself when you buy. No prices are given here
because they change.

- **Microphones:** one per speaker. A dynamic microphone close to the mouth (a hand's width away) picks up less of
  the room than a condenser. USB microphones are simplest for one or two people at one computer; for three or more in
  one room, XLR microphones into a small audio interface or a portable multi-track recorder keep each voice on its own
  track, which makes editing much easier.
- **Remote guests:** a recording service or app that records each person locally on their own device and uploads the
  tracks afterwards ("double-ender"), so a bad connection does not spoil the audio. Ask remote guests to use wired
  headphones and the best microphone they have (a phone's earbuds are better than a laptop's built-in microphone).
- **Headphones:** closed-back, for everyone in the room, so no one's microphone picks up another's speaker.
- **The room:** small, soft furnishings, curtains closed, away from traffic, fridges and air conditioning; no hard,
  empty rooms. Turn phone notifications off. Record 10 seconds of silence at the start ("room tone") for editing.
- **Settings:** 48 kHz, 24-bit WAV for the recording (keep it as the master). Peaks around -12 dBFS while talking,
  never touching 0.
- **Editing:** any multi-track audio editor that can measure loudness in LUFS.

## 4. Loudness and the published file

- **Loudness:** a common convention for spoken-word podcasts is **-16 LUFS integrated for stereo files and -19 LUFS
  for mono**, with true peaks at or below about **-1 dBTP**. It is a convention many podcast hosts and apps
  recommend, not a standard the app checks. Measure the finished episode with the editor's loudness meter and
  adjust.
- **The file:** speech needs no stereo: a mono MP3 at 64 to 96 kbps (or AAC in an .m4a) is plenty and keeps
  downloads small. Note its size in bytes for `podcasts.json` (`audio.bytes`) if it is hosted elsewhere.
- **No music bed** unless it is licensed in writing (section 2).

## 5. File naming

One episode id, used everywhere. Lowercase letters, digits and dashes, starting with the number:
`ep-001-first-nights`, `ep-002-rescue-first-weeks`. It never changes once published (it is the feed's guid and the
key the app keeps each listener's place under).

| File | Where |
|---|---|
| Recording masters, one per track | private folder: `podcast/ep-001-first-nights/raw/ep-001-first-nights-host.wav`, `...-vet.wav` |
| Edit project | private folder |
| Published audio | `www/media/podcasts/ep-001-first-nights.mp3` (or hosted elsewhere over https) |
| Transcript | `www/media/podcasts/ep-001-first-nights.vtt` (WebVTT, preferred) or `.txt` |
| Signed releases, invoices | private folder only |

The service worker never pre-caches `media/`; a listener's phone keeps a copy only after they press play.

## 6. Transcript

Every episode needs one; it cannot be approved without it (WCAG 1.2.1, and `review-plan.js notReady`).

- **WebVTT (`.vtt`)** is best: the app shows each line with its time (tap to play from there), follows along as it
  plays, and podcast apps can show it as captions. Mark who is speaking with voice tags:
  `<v Example Vet>Text of what they said.</v>`. Lines of a sentence or two, each with its start and end time.
- **Plain text (`.txt`)**, paragraphs separated by a blank line, is acceptable when no timed version exists; it can be
  searched but not followed along.
- Automatic transcription is a start, never the end: a person checks it against the audio, fixes names and terms
  (breed names, medicines), and marks the speakers. The reviewers read the transcript with the audio.

## 7. Editing and approval workflow

1. **Before recording:** questions agreed, guests briefed, interests declared, releases signed (section 2).
2. **Record** (sections 3 and 4). Keep the masters.
3. **Edit:** take out false starts, long pauses, anything that identifies a third party, and anything a guest asked to
   remove. Do not change the meaning of what anyone said. Set chapters while editing (start times in seconds).
4. **Master** to the loudness target and export the published file.
5. **Transcribe and check** the transcript (section 6).
6. **Offer guests the edit** if their release says so, and note their sign-off.
7. **Add the episode to `podcasts.json`** as a draft (section 8) with the audio and transcript in place.
8. **Review:** `npm run review:export`, then send the vet and the behaviourist the "Podcasts and panels" pack with
   the audio and transcript files (the pack shows the episode's text; they listen to the audio and read the
   transcript with it). `npm run review:sent -- --pack podcasts`. Changes requested: re-edit, update the files and
   the entry; its status goes back to draft automatically and it is sent again. Import their sheets with
   `npm run review:import` (`docs/content-review.md`). An episode without a transcript or audio cannot be approved:
   the import refuses it.
9. **Publish:** once approved, the episode shows in the app (with the `podcasts` flag on). If the feed is published
   (`podcastFeed`), run `npm run podcast:feed` and commit `www/podcast/` with the content. CI fails if the feed is out
   of date (`npm run podcast:check`).
10. **Taking one down:** remove the entry (or set it back to draft through the review tools), run
    `npm run podcast:feed`, commit. Apps that already downloaded it keep their copy.

## 8. Adding an episode to `podcasts.json`

In `www/content/en/podcasts.json`, add an item to `items` (the German and Welsh files get the same id with translated
`title` and `summary`; the audio stays in English unless a translated recording exists, in which case give its own
`audio`, `transcript` and `lang`):

```json
{
  "id": "ep-001-first-nights",
  "status": "draft",
  "reviewer": "",
  "reviewedAt": "",
  "title": "The first nights",
  "summary": "One or two sentences on what the episode covers.",
  "kind": "panel",
  "number": 1,
  "published": "2027-02-01",
  "lang": "en",
  "audio": { "src": "media/podcasts/ep-001-first-nights.mp3", "type": "audio/mpeg" },
  "duration": 1520,
  "transcript": "media/podcasts/ep-001-first-nights.vtt",
  "chapters": [
    { "t": 0, "title": "Introductions" },
    { "t": 185, "title": "The first night" }
  ],
  "guests": [
    { "name": "Name as they asked", "role": "Host", "kind": "host", "conflicts": "none" },
    { "name": "Name as they asked", "role": "Vet", "kind": "vet", "conflicts": "What they declared, or none" }
  ],
  "courses": ["puppy"],
  "topics": [{ "course": "puppy", "lesson": 5 }]
}
```

- Leave `status`, `reviewer` and `reviewedAt` to the review tools; never set `approved` by hand (CI checks it against
  the review log).
- `kind`: `panel` or `episode`. Guest `kind`: `host`, `vet`, `behaviourist`, `rescue`, `owner` or `other`.
- `audio.bytes` is needed only when the audio is hosted elsewhere (`https://...`); for a file in `www/` the feed
  script measures it. `type`: `audio/mpeg` for .mp3, `audio/mp4` or `audio/x-m4a` for .m4a.
- `courses`: where Listen shows it (`puppy`, `kitten`, `rescue`). `topics`: the lessons it goes with, per course.
- Check it: `npm run podcast:check` lists anything missing (the same rules the app uses), and `node tests/structure.js`
  checks the German and Welsh files have the same ids.
