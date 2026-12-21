# Draft lesson clips

Static files for the `lessonClips` flag (docs/lesson-clips.md). Shipped empty: `manifest.json` lists no clip until
the owner copies the real files in. The service worker never pre-caches anything in `www/video/` (scripts/sw-list.mjs);
a clip is fetched only when someone presses "Watch".

## Layout

```
www/video/lessons/
  manifest.json
  puppy/lesson-1/clip.mp4        H.264 + AAC MP4, fast start, 20 to 40 s, with the burnt-in "Draft" label
  puppy/lesson-1/captions.vtt    WebVTT captions (English)
  puppy/lesson-1/poster.jpg      the poster frame (16:9 looks best; it is cropped to 16:9 on the button)
  ...
  puppy/lesson-12/...
  kitten/lesson-1/...
  ...
  kitten/lesson-12/...
```

The lesson ids are the `id` fields of `www/content/en/lessons.json` (puppy) and `cat-lessons.json` (kitten):
`lesson-1` to `lesson-12`. A clip in German or Welsh goes in a language folder below the lesson:
`puppy/lesson-1/de/clip.mp4` and so on (in German or Welsh the app shows only a clip in that language).

## manifest.json

```json
{
  "version": 1,
  "clips": [
    { "course": "puppy", "lesson": "lesson-1", "lang": "en", "duration": 31, "needs": "vet", "status": "draft" }
  ]
}
```

| Field | Values |
| --- | --- |
| `course` | `puppy` or `kitten` |
| `lesson` | `lesson-1` to `lesson-12` |
| `lang` | `en`, `de` or `cy` (default `en`) |
| `duration` | the clip's length in seconds (the button says "about N seconds", to the nearest 5) |
| `needs` | `vet`, `behaviourist` or `both`: who must still review it (the badge says so) |
| `status` | `draft` to show it; anything else (for example `withdrawn`) hides it at once |

`node --test tests/lesson-clips-manifest.test.mjs` checks the manifest and that every listed clip's three files are
here. Once a clip is approved, it goes through the micro-video hub (docs/video.md) and the draft entry should be
removed (an approved hub clip for the same card already wins over the draft).
