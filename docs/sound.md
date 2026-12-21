# Sound and haptics (B5, the `soundEngine` flag)

Gentle interface sounds, short musical moments from the brand theme (results, badges, the Road, the certificate),
room sounds, puppy and kitten noises, and short, gentle phone vibrations, all through the app. All of it is optional:
the "Sound and vibration" setting in Me stays the master switch and is still **off by default**, and nothing ever
plays when the app opens or before the person has tapped or pressed a key. The first run ends with a one-time,
friendly choice, "Turn on sounds?".

**The flag is on as shipped.** `flags.soundEngine` is `true` in `www/js/app/core/flags.js` and `www/config.js`; the
remote switch (`flags.json`) may only turn it **off** (`REMOTE_POLICY` in `core/remote-flags.js`). With the flag off
none of the four modules is fetched (`later(...)` in `main.js`), `strings-sound.json` and the sound files are not
loaded, nothing is stored, the first run asks nothing, and the app makes exactly the sounds and vibrations it made
before: `fx()` in `core/ui.js` beeps and buzzes only with the setting on, the first-run celebration buzzes, and the
simulation's own Vibration switch drives its haptics. `tests/sound.js` part 1 checks this.

| Piece | Where |
|---|---|
| The rules: every sound, what each moment sounds like, rate limits, Fewer sounds, night, the app's moments from its progress (pure) | `www/js/app/features/sound/cues.js` |
| The stand-in sounds made in code (until the files load, offline before they were fetched, the single-file build) | `www/js/app/features/sound/synth.js` |
| The mixer: AudioContext, unlock and preload, channels, stingers and ducking, room loops, the manifest | `www/js/app/features/sound/engine.js` |
| Settings, the first run's question, captions, haptics, the moments, wiring | `www/js/app/features/sound/index.js` |
| The sound files and their list | `www/sounds/*.m4a`, `www/sounds/manifest.json` |
| How the files are made | `scripts/sounds/make-sounds.py` |
| The hook the app calls | `soundCue()` and `soundHtml()` in `www/js/app/core/registry.js` |
| Callers (one line each) | `core/ui.js` `fx()`, `onboarding.js` (the celebration buzz; `soundHtml("onboard")` on the "Nice!" card), `simui/feedback.js` `haptic()`, `simui/play.js` (the view after each minute), `simui/settings.js` (the panel), `me.js` (the Settings card), `trial/quick.js` and `cats/trial.js` (`soundCue("act", kind)`) |
| Wording | `www/content/{en,de,cy}/strings-sound.json` |
| Tests | `tests/sound.js` |

## What it does

**The mixer.** One `AudioContext` with a master gain and three channels: ambience (room sounds, through a "duck"
gain), puppy (puppy and kitten noises) and interface. It is created only inside the person's first tap or key press
with sound on (never at load, so a reload straight into a running game stays silent until the first tap). There it is
also **unlocked** the way iOS Safari needs (resumed inside the tap, one silent sample played; `touchend` too, for older
iOS), the audio is marked **"ambient"** where the browser allows it (`navigator.audioSession`, Safari 16.4+: the
sounds follow the ring/silent switch and never stop someone's music or podcast), and the sound files are **preloaded**
(the manifest, then four files at a time, decoded), so the first real sound is ready. It is suspended while the page
is hidden and everything stops when the page is left (`pagehide`). Turning the setting off stops the room sounds,
cuts a stinger short and suspends it.

**No pile-ups.** A *stinger* (a short musical moment) plays one at a time: a less or equally important one asked for
while another plays is left out, a more important one fades the other out (40 ms) and takes over (the order:
certificate, P-plate, Road stop, then the rest). While a stinger plays, the taps, tab and swipe sounds and message
sounds are left out (a right or not-quite answer still sounds), and the room sounds are turned down to 30% and come
back as it ends. At most six interface sounds at once; the puppy channel has its own limits (below). Moments read from
the progress play only the most important one when several come at once (a stop done, a level and a badge in one tap:
the stop).

**Sounds and when they play.** "Key" sounds are kept with Fewer sounds; the last column is what you can see at the same
time (nothing is conveyed by sound alone, WCAG 1.3.3 and 1.4.1).

| Sound | Channel | When | Shortest gap | Kept with Fewer sounds | What you can see instead |
|---|---|---|---|---|---|
| Tap | ui | A primary button (`.btn`, not ghost or option buttons), when the app made no sound of its own for it | 0.08 s | no | the button's own result |
| Tab | ui | A tab in the tab bar | 0.12 s | no | the new screen |
| Card swipe | ui | A lesson card moving on or back (button, swipe or arrow key), instead of the tap; left out with reduced motion | 0.15 s | no | the next card |
| Message | ui | A toast appears, unless something already sounded for it (a badge, a right answer) | 1.5 s | no | the toast |
| Error | ui | Something on screen with `role="alert"` (not a screen reader's own region) appears just after your tap | 2 s | yes | the error message |
| Right | ui | `fx("good")` anywhere: a right answer, a care action that helped (with a happy yip on the Puppy tab and in the games; a meow or purr in the kitten course) | 0.08 s | yes | the answer marked right |
| Not quite | ui | `fx("bad")`: a gentle step down, never a buzzer | 0.08 s | yes | the answer marked, the explanation |
| Attention | ui | `fx("event")`: a trial event to decide, a live-trial moment due in the app | 0.3 s | yes | the event card, the moment in the list |
| Clicker | ui | The sit game: "Yes!" at the right moment (instead of the right-answer notes) | 0.15 s | yes | "Perfect timing", the score |
| Treat | ui | Just after the clicker | 0.3 s | no | the score |
| Result | stinger | A test part passed (theory, hazards, reading), a game finished (sit, walk, Safe to eat?, the advert) | 2 s | yes | the result screen |
| Not yet | stinger | A test part not passed yet: warm and encouraging | 2 s | yes | the result screen |
| Badge | stinger | A new badge | 2 s | yes | the "New badge" toast, the shelf in Me |
| Level up | stinger | A skill goes up a level | 2 s | yes | the toast, the skill board |
| Road stop | stinger | A stop on the Road done | 3 s | yes | the toast, the Road |
| P-plate | stinger | The L-plate flips to a P-plate on the Road | 3 s | yes | the flip itself |
| Certificate | stinger | Opening the certificate when it is ready, once a visit: a 4-second fanfare from the brand theme | 10 s | yes | the certificate |
| Check-in | stinger | Today's puppy minute answered; a check-in sent (checkins flag) | 2 s | yes | "Done for today", the thanks |
| Streak | stinger | The puppy minute's streak goes on (2 days or more), instead of the check-in | 2 s | yes | the streak chip |
| Hand-over | stinger | Handing the puppy to someone in the household, taking it or taking it back | 2 s | yes | the hand-over screen |
| Hello | stinger | "Turn on sounds" in the first run's question (so the volume can be heard at once) | 1 s | yes | "Sounds are on" |
| Room tone | ambience | On the simulation's play screen while it runs (not paused), indoors by day | loop | no | the room itself |
| Garden | ambience | The same, when you are out in the garden by day (soft air and distant birds) | loop | no | the garden drawn |
| Night | ambience | The same, at night (a very quiet room and a slow clock tick) | loop | no | the night scene |
| Rain | ambience | Raining (louder in the garden) | loop | no | the rain drawn, the weather in the status line |
| Whine | puppy | Needs the toilet (the bubble), soft whining signal, or awake while you are out; again every 40 s while it lasts | 25 s | yes | the "needs a wee" bubble, body-language captions |
| Crying | puppy | Crying (behaviour or signal), mostly at night; again every 30 s while it lasts | 30 s | yes | the night-waking line and alert |
| Bark | puppy | A visitor arrives, the doorbell, fireworks | 20 s | yes | the visitor drawn, the noise line |
| Soft growl | puppy | The growl signal | 30 s | yes | the growl drawn, the warning ladder |
| Happy yip | puppy | Zoomies, play bow, greeting; a right answer on the Puppy tab and in the games | 8 s | no | the animation, the result |
| Squeaky toy | puppy | Playing together (again every 12 s); "Play" in the hour-by-hour trial | 5 s | no | the play activity |
| Lapping water | puppy | Drinking; water in the kitten's trial | 15 s | no | the bowl |
| Eating | puppy | The puppy eats in the simulation; "Feed" in the hour-by-hour trials (kibble into the bowl, munching) | 10 s | no | the meal, "Food +" |
| Garden door | puppy | Going out to the garden and back in (simulation); "Toilet" in the hour-by-hour trial | 4 s | no | the room changes |
| Meow | puppy | Kitten course: a right answer with the kitten, the wand toy | 6 s | yes | the kitten's pose and text |
| Purr | puppy | Kitten course: a stroke (not while hiding), a right answer | 8 s | no | the kitten's pose, "Calm +" |

Rate limits on top: at least 2.5 s between any two puppy sounds and at most 6 a minute (with Fewer sounds every gap
is twice as long and at most 3 a minute). A puppy sound fires when its moment starts, not every simulated minute, so
fast-forwarding the night does not make it chatter. **Fewer sounds** keeps only the sounds that tell you something and
drops the room sounds, play noises, taps, tabs, swipes and message sounds. **At night** (the simulation's night, or
21:00 to 07:00 on the phone's clock elsewhere) puppy and room sounds play at half volume and interface sounds at 70%.
**Moments read from the progress** (badges, levels, stops, the P-plate, results, the certificate, the streak) sound
only within 4 seconds of the person's own tap or key press, so a sync from another phone in the household, or the
first screen after opening the app, never makes a sound. Nothing plays during the first run but the question's own
"hello". The kitten course makes no puppy noises (a meow instead of a yip, none instead of a bark or a growl).

**Captions for puppy sounds** ("for kitten sounds" in the kitten course). An option, off by default: "[whining]",
"[barking]", "[lapping water]", "[eating]", "[the door opens]", "[meowing]", "[purring]" and so on, over the room (the
simulation's scene, the Puppy tab's room, the hour-by-hour trial's scene) for 4 seconds. They show
whether sound is on or off, so someone who cannot hear can still have them. They are `aria-hidden`, like the
simulation's other labels over the room, because the bubble, the description and the live regions already say it to
screen readers.

**Haptics.** `@capacitor/haptics` in the apps (it was already a dependency and is in the iOS and Android projects;
nothing native was added), taken from `window.Capacitor.Plugins` or registered by name (`Capacitor.registerPlugin`,
as `features/store/native.js` does, since there is no bundler), only inside the native app; `navigator.vibrate` on the
web where the browser has it (not iOS Safari). Patterns are short and gentle (8 to 24 ms pulses, gaps of at most
60 ms): good, bad, event, marking (Yes!), the celebration (badge, level, Road stop, P-plate, certificate, the first
run), and the simulation's pick-up, drop, lead, urgent and decision. A not-quite result has no buzz. One buzz at a time (a quarter of a second apart). Vibration has three
choices: **Automatic** (the default: on, unless the device asks for reduced motion or the game's Motion setting is on),
**On** (even with reduced motion: the person turned it on) and **Off**. With "Sound and vibration" off there is no
vibration at all.

**"Turn on sounds?"** The first run's "Nice!" card (after the first wee) asks once, on this phone, while sound is off:
"Turn on sounds?" with a line on what they are and that Me can change it, and two equal buttons, "Turn on sounds" and
"No thanks". Choosing either records it (`asked` in `trialrun.sound.v1`) and says what happened in a status line that
takes focus; "Turn on sounds" turns the setting on and answers with a short "hello". The "Save your puppy" and
"Not now" buttons work as before, so skipping the question is fine. It is not asked again; Me keeps the setting.

**Settings.** In Me, the Settings card's "Sound and vibration" row becomes a section: the on/off switch (still
`S.sound`, part of the progress as before), a volume for all sounds, room sounds, puppy sounds and button sounds,
Fewer sounds, Captions for puppy sounds, and Vibration. The same section is in the game's settings panel during play,
where it replaces the panel's own "Sound captions" and "Vibration" switches (someone who had switched the game's
Vibration on starts with Vibration On). The volumes and choices are kept on this phone only
(`localStorage` `trialrun.sound.v1`), never synced or sent; there is no analytics event for them.

## The sound files

All 40 files are made in code by `scripts/sounds/make-sounds.py` (numpy and scipy, then ffmpeg): nothing recorded,
downloaded or licensed, so there is no licensing question. The musical sounds use the brand music's instruments and
its D major theme (`trial-run-business/media/marketing-2026-12/scripts/music.py`, ours; the plucked, ukulele-like
string and the soft electric piano are copied into the script): the certificate's fanfare is the theme's cadence
(G, A, then home on D). The puppy and kitten noises are stylised and cute (a voice through vowel formants, shaped
noise), not recordings. Mono AAC (`.m4a`), 48 kHz, 48 to 64 kbit/s, 482 KB in all.

| Category | Loudness | Files (KB) |
|---|---|---|
| Taps | -31 LUFS | tap 1.5, tab 2.0, swipe 2.3 |
| Interface | -25 LUFS | good 5.2, bad 5.2, toast 6.0, error 3.9, event 7.1, mark 1.5, reward 4.6 |
| Stingers | -21 LUFS | pass 13.9, tryagain 13.8, badge 13.9, level 12.3, stop 16.5, plate 15.5, cert 34.7, checkin 9.2, streak 10.8, handover 10.0, hello 12.4 |
| Puppy and kitten | -21 LUFS | whine-1 7.9, whine-2 6.7, cry 18.0, bark-1 4.6, bark-2 2.4, yip-1 2.6, yip-2 2.4, growl 9.5, squeak 4.4, lap 8.5, eat 10.3, door 7.3, meow-1 5.8, meow-2 4.7, purr 15.5 |
| Room sounds (loops) | -33 LUFS | room 39.3, rain 38.9, garden 51.5, night 39.2 |

The loudness is a BS.1770-style K-weighted measure over the sound; the channel volumes in the settings (and the night)
then set the balance, so the files themselves need no per-file `gain`. Every render is checked by the script and it
stops with an error if one fails: the oversampled peak under -3 dBFS (and under -1 dBFS after encoding, decoded
again), loudness on its category's target, no DC offset, a 3 ms fade in and a 15 ms fade out to exact silence, no
sudden start, little energy above 4 kHz (nothing shrill), loops seamless, and each file and the total within the
budget. The same seed gives the same files, byte for byte, on the same ffmpeg.

**Regenerate.** `python3 scripts/sounds/make-sounds.py` (needs python3 with numpy and scipy, and ffmpeg) writes every
`www/sounds/*.m4a` and `www/sounds/manifest.json` and prints the analysis table. `--wav DIR` keeps the WAV renders to
listen to; `--only bark,meow` renders just those. Then `npm run sw` and `node tests/sound.js`.

**Offline.** The manifest is in the offline list (`scripts/sw-list.mjs`). The sound files are not pre-cached (that
would cost every install about half a megabyte, sound on or not): they are fetched on the first tap with sound on,
and the service worker keeps a copy of each as it is fetched (its usual network-first rule), so from then on they play
offline. Offline before that, and in the single-file build (`npm run build:single`, which inlines no audio), the
stand-in sounds made in code play instead (`synth.js`; the garden and night loops wait for their files).

## Replacing a sound (for a sound designer)

Put the file in `www/sounds/` and list it in `www/sounds/manifest.json`; the generator's own files can be replaced one
by one (keep the name, or change the entry):

```json
{
  "version": 1,
  "about": "...",
  "sounds": {
    "whine":  { "files": [{ "file": "whine-1.m4a", "bytes": 8123 }, { "file": "whine-2.m4a", "bytes": 6841 }], "gain": 1, "category": "animal" },
    "garden": { "files": [{ "file": "garden.m4a", "bytes": 52746 }], "gain": 1, "category": "ambience", "loop": 8 }
  }
}
```

- The names are the sound ids: `tap`, `tab`, `swipe`, `good`, `bad`, `toast`, `error`, `event`, `mark`, `reward`,
  `pass`, `tryagain`, `badge`, `level`, `stop`, `plate`, `cert`, `checkin`, `streak`, `handover`, `hello`, `whine`,
  `cry`, `bark`, `yip`, `growl`, `squeak`, `lap`, `eat`, `door`, `meow`, `purr`, `room`, `rain`, `garden`, `night`
  (`CUES` in `cues.js`). An unknown name is ignored (with a note in the console).
- `files`: one or more variants (one is picked at random each time), each a plain file name in `www/sounds/`
  (lowercase letters, digits and hyphens, then `.m4a`, `.mp3`, `.ogg`, `.opus` or `.wav`) and its size in bytes.
  `gain` (0 to 1) evens out loudness. A file that does not load keeps the made-in-code sound.
- **Room sounds** (`room`, `rain`, `garden`, `night`): `loop` is the loop's length in seconds. The file must hold a
  little more (at least 0.2 s): the app loops the window from 0.1 s to 0.1 s + `loop`, so the encoder's own silence at
  the start and end never makes a gap. The simplest way: a seamless loop, with its first 0.3 s added again at the end.
- **Budget:** at most 150 KB a file and 1 MB in all (`BUDGET` in `engine.js`); anything over is left out. Mono, 48 kHz,
  AAC (`.m4a`, which every browser and both apps play). Interface sounds under 0.5 s, stingers under 2 s (the
  certificate under 5 s), puppy sounds under 2.5 s, room loops 4 to 10 s. Match the loudness table above, peaks under
  -1 dBFS, short fades at both ends, nothing harsh above 4 kHz. Listen on a phone speaker as well as headphones.
- `node tests/sound.js` checks the manifest against the files (names, sizes, budget) and that the app accepts it.
- Only add files the project has the rights to use (commissioned, or a licence that allows use in an app, recorded in
  the commit message). Barks and whines from a real dog need the owner's agreement if the dog is identifiable.

## Owner steps

1. Listen on a phone and a laptop: turn sound on (Me, or the first run's question) and go through the app (a lesson, a
   quiz, the test, the Road, the simulation by day and night, the kitten course). The WAV renders are easier to judge
   side by side: `python3 scripts/sounds/make-sounds.py --wav /tmp/sounds`.
2. Decide whether the made-in-code sounds are good enough for a first release or should go to a sound designer (the
   section above is their brief; the budget and format are fixed).
3. Check the feel of the vibrations on an iPhone build (Capacitor Haptics) and an Android phone, and that the sounds
   follow the iPhone's silent switch.
4. The flag ships on. If anything goes wrong in the field, turn it off remotely (`flags.json`: `"soundEngine": false`).

## What needs review

- **Native review of the German and Welsh wording** (`strings-sound.json`, drafts, including the first run's
  "Turn on sounds?" and the kitten captions; `docs/i18n/`).
- **Behaviourist (light touch):** whether the mapping of moments to sounds is fair to how puppies behave (a whine
  for needing the toilet or being alone, crying at night, barking at visitors and fireworks). The sounds are cues for
  the game, not a model of a real puppy; nothing is scored on them.
- **Accessibility:** a person who uses captions should try them on a phone (size, placement over the room, 4 seconds
  on screen).
- **Sound design (light touch):** the stylised puppy and kitten noises are meant to read clearly as a whine, yip, bark,
  growl, purr, meow, lapping and a squeaky toy; a listener should confirm they do, and that none is unpleasant on a
  phone speaker.
- No legal items: no recorded or licensed audio (every file is made in code; the musical parts are the project's own
  theme), nothing stored beyond the phone, nothing sent.
