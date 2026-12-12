# Sound and haptics (B5, the `soundEngine` flag)

Room sounds, puppy noises (whines, barks, play noises, lapping water), gentle interface sounds and short, gentle phone
vibrations. All of it is optional: the existing "Sound and vibration" setting in Me stays the master switch and is
still **off by default**, and nothing ever plays when the app opens.

**Off by default.** `flags.soundEngine` is `false` in `www/js/app/core/flags.js` and `www/config.js`, and the remote
switch (`flags.json`) may only turn it off (`REMOTE_POLICY` in `core/remote-flags.js`). With the flag off none of the
four modules is fetched (`later(...)` in `main.js`), `strings-sound.json` is not loaded, nothing is stored, and the app
makes exactly the sounds and vibrations it made before: `fx()` in `core/ui.js` beeps and buzzes only with the setting
on, the first-run celebration buzzes, and the simulation's own Vibration switch drives its haptics. `tests/sound.js`
part 1 checks this.

| Piece | Where |
|---|---|
| The rules: what each moment sounds like, rate limits, Fewer sounds, night (pure) | `www/js/app/features/sound/cues.js` |
| The placeholder sounds, made in code | `www/js/app/features/sound/synth.js` |
| The mixer: AudioContext, channels, room-sound loops, the manifest | `www/js/app/features/sound/engine.js` |
| Settings, captions, haptics, wiring | `www/js/app/features/sound/index.js` |
| Recorded sounds (none yet) | `www/sounds/manifest.json` |
| The hook the app calls | `soundCue()` and `soundHtml()` in `www/js/app/core/registry.js` |
| Callers (one line each) | `core/ui.js` `fx()`, `onboarding.js` (the celebration buzz), `simui/feedback.js` `haptic()`, `simui/play.js` (the view after each minute), `simui/settings.js` (the panel), `me.js` (the Settings card) |
| Wording | `www/content/{en,de,cy}/strings-sound.json` |
| Tests | `tests/sound.js` |

## What it does

**The mixer.** One `AudioContext` with a master gain and three channels: ambience (room sounds), puppy, and
interface. It is created only when something is to be played after the person has tapped or pressed a key on the page
(never at load, so a reload straight into a running game stays silent until the first tap), and it is suspended while
the page is hidden. Turning the setting off stops the room sounds and suspends it.

**Sounds and when they play.**

| Sound | Channel | When | Shortest gap | Kept with Fewer sounds | What you can see instead |
|---|---|---|---|---|---|
| Room tone | ambience | On the simulation's play screen while it runs (not paused) | loop | no | the room itself |
| Rain | ambience | Raining (louder in the garden) | loop | no | the rain drawn in the garden, the weather in the status line |
| Whine | puppy | Needs the toilet (the bubble), soft whining signal, or awake while you are out; again every 40 s while it lasts | 25 s | yes | the "needs a wee" bubble, body-language captions, the description |
| Crying | puppy | Crying (behaviour or signal), mostly at night; again every 30 s while it lasts | 30 s | yes | the night-waking line and alert, the body language |
| Bark | puppy | A visitor arrives, the doorbell, fireworks | 20 s | yes | the visitor drawn in the room, the noise line ("Sound: fireworks") |
| Soft growl | puppy | The growl signal | 30 s | yes | the growl drawn (lip, brow, stiff), the warning ladder |
| Happy yip | puppy | Zoomies, play bow, greeting; a right answer on the Puppy tab and in the games | 8 s | no | the animation, the result shown on screen |
| Squeaky toy | puppy | Playing together; again every 12 s while it lasts | 5 s | no | the play activity in the status line |
| Lapping water | puppy | Drinking | 15 s | no | the puppy at the water bowl |
| Good, bad, event, tap | ui | `fx(kind)` anywhere in the app | 0.08 to 0.3 s | good, bad, event (not tap) | the answer marked right or wrong, toasts, cards |

Rate limits on top: at least 2.5 s between any two puppy sounds and at most 6 a minute (with Fewer sounds every gap
is twice as long and at most 3 a minute). A sound fires when its moment starts, not every simulated minute, so fast-forwarding the night does not
make it chatter. **Fewer sounds** keeps only the sounds that tell you something (whine, crying, bark, growl, and the
right/wrong/event sounds) and drops the room sounds, play noises and taps. **At night** (the simulation's night, or
21:00 to 07:00 on the phone's clock elsewhere) puppy and room sounds play at half volume and interface sounds at 70%.

Nothing is conveyed by sound alone: each sound goes with something already on screen (the last column), which was the
case before this feature (the simulation captions every noise and draws every need). A kitten page makes no puppy
sounds.

**Captions for puppy sounds.** An option, off by default: "[whining]", "[barking]", "[lapping water]" and so on,
over the room (the simulation's scene, the Puppy tab's room, the hour-by-hour trial's scene) for 4 seconds. They show
whether sound is on or off, so someone who cannot hear can still have them. They are `aria-hidden`, like the
simulation's other labels over the room, because the bubble, the description and the live regions already say it to
screen readers.

**Haptics.** `@capacitor/haptics` in the apps (it was already a dependency; nothing native was added) and
`navigator.vibrate` on the web where the browser has it (not iOS Safari). Patterns are short and gentle (8 to 24 ms
pulses, gaps of at most 60 ms): good, bad, event, marking (Yes!), the first-run celebration, and the simulation's
pick-up, drop, lead, urgent and decision. One buzz at a time (a quarter of a second apart). Vibration has three
choices: **Automatic** (the default: on, unless the device asks for reduced motion or the game's Motion setting is on),
**On** (even with reduced motion: the person turned it on) and **Off**. With "Sound and vibration" off there is no
vibration at all.

**Settings.** In Me, the Settings card's "Sound and vibration" row becomes a section: the on/off switch (still
`S.sound`, part of the progress as before), a volume for all sounds, room sounds, puppy sounds and button sounds,
Fewer sounds, Captions for puppy sounds, and Vibration. The same section is in the game's settings panel during play,
where it replaces the panel's own "Sound captions" and "Vibration" switches (someone who had switched the game's
Vibration on starts with Vibration On). The volumes and choices are kept on this phone only
(`localStorage` `trialrun.sound.v1`), never synced or sent; there is no analytics event for them.

## Replacing the placeholder sounds (for a sound designer)

Every sound is made in code (`synth.js`) from oscillators and generated noise: no recorded, downloaded or licensed
audio ships. To use recorded sounds, put the files in `www/sounds/` and list them in `www/sounds/manifest.json`:

```json
{
  "version": 1,
  "about": "...",
  "sounds": {
    "whine": { "files": [{ "file": "whine-1.m4a", "bytes": 38211 }, { "file": "whine-2.m4a", "bytes": 41020 }], "gain": 0.8 },
    "room":  { "files": [{ "file": "room-tone.m4a", "bytes": 120400 }], "gain": 1 }
  }
}
```

- The names are the sound ids in the table: `room`, `rain`, `whine`, `cry`, `bark`, `growl`, `yip`, `squeak`, `lap`,
  `good`, `bad`, `event`, `tap`. An unknown name is ignored (with a note in the console).
- `files`: one or more variants (one is picked at random each time), each a plain file name in `www/sounds/`
  (lowercase letters, digits and hyphens, then `.m4a`, `.mp3`, `.ogg`, `.opus` or `.wav`) and its size in bytes.
  `gain` (0 to 1) evens out loudness. A file that does not load keeps the made-in-code sound.
- **Budget:** at most 150 KB a file and 1 MB in all (`BUDGET` in `engine.js`); anything over is left out. Aim for mono,
  44.1 or 48 kHz, AAC (`.m4a`) for iOS with an `.ogg`/`.opus` alternative only if needed. Puppy sounds under 2.5 s,
  interface sounds under 0.3 s; room loops 4 to 10 s, seamless, peaking well below the puppy sounds. No sudden loud
  starts. A suggestion, not a measured standard: normalise puppy sounds and room loops to about the same loudness
  as each other, with interface sounds quieter, then set `gain` by ear against the made-in-code sounds.
- The manifest and the files are fetched only with the flag on, the setting on and after the first tap. The manifest
  is in the offline list (`scripts/sw-list.mjs`); the sound files are not (like `media/`), so offline the made-in-code
  sounds play.
- Only add files the project has the rights to use (commissioned, or a licence that allows use in an app, recorded in
  the commit message). Barks and whines from a real dog need the owner's agreement if the dog is identifiable.

## Owner steps

1. Listen to the placeholder sounds with the flag on (`soundEngine: true` in `config.js`) on a phone and a laptop,
   and decide whether they are good enough for a first release or need a sound designer (budget above).
2. Check the feel of the vibrations on an iPhone build (Capacitor Haptics) and an Android phone.
3. Switch the flag on in a release (it cannot be switched on remotely).

## What needs review

- **Native review of the German and Welsh wording** (`strings-sound.json`, drafts; `docs/i18n/`).
- **Behaviourist (light touch):** whether the mapping of moments to sounds is fair to how puppies behave (a whine
  for needing the toilet or being alone, crying at night, barking at visitors and fireworks). The sounds are cues for
  the game, not a model of a real puppy; nothing is scored on them.
- **Accessibility:** a person who uses captions should try them on a phone (size, placement over the room, 4 seconds
  on screen).
- No legal items: no recorded audio, nothing stored beyond the phone, nothing sent.
