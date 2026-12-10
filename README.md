# Trial Run

A learner-owner app for people about to get a dog: match a breed to your life, look after a simulated puppy for three fast days, take twelve short lessons, and pass a three-part test to turn the L-plate into a P-plate.

This is a prototype. Lesson and test content is a draft that has not been reviewed by a vet or behaviourist, costs are illustrative, and progress is saved in the browser only.

## What is in this repo

| Path | What it is |
|---|---|
| `www/index.html` | The whole app: one file of HTML, CSS and JavaScript, no build step |
| `www/manifest.webmanifest`, `www/sw.js`, `www/icons/` | Makes the hosted site installable on a phone and usable offline |
| `.github/workflows/pages.yml` | Publishes `www/` to GitHub Pages on every push to `main` |
| `capacitor.config.json`, `ios/` | Wraps the same web app as a native iOS app you open in Xcode |
| `scripts/build-ios.sh`, `.github/workflows/ios.yml` | Builds the iOS app from the command line, on your Mac or on GitHub |
| `tests/smoke.js` | A browser click-through of the whole app |
| `tests/road.js` | The first run, the Road, lesson cards, skills, the growing puppy, the share card and media sections |

## Run it on your computer

```
npm install
npm start
```

Then open http://localhost:5173.

## Put it online with GitHub Pages

1. On GitHub, open the repo's **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Push to `main`, or run the "Deploy to GitHub Pages" workflow from the **Actions** tab.

The site appears at `https://<your-username>.github.io/<repo-name>/`.

GitHub Pages on a free account needs a public repo. To keep the repo private, connect it to Cloudflare Pages, Netlify or Vercel instead and set the publish directory to `www` with no build command.

Once it is online, anyone can install it on a phone without an app store: open the link, then **Share → Add to Home Screen** on iPhone, or **Install app** in Chrome on Android.

## Open it in Xcode (iPhone and iPad)

You need a Mac with Xcode and Node.js 22 or later.

```
npm install
npm run ios
```

Xcode opens `ios/App/App.xcodeproj`. Then:

1. Select the **App** target, open **Signing & Capabilities**, and choose your team.
2. Change the bundle identifier from the placeholder `com.example.trialrun` to one you own. Change `appId` in `capacitor.config.json` to match.
3. Pick a simulator or a connected iPhone and press Run.

After any change to `www/`, run `npm run sync` to copy it into the iOS project.

### One-command simulator build

```
npm run build:ios
```

This checks your tools, installs packages, builds the app for the iOS Simulator without Xcode's interface, then opens it in the Simulator. Everything it prints is also saved to `build-ios.log`. If it stops, it says why, and that log file is what to share when asking for help.

The same build runs on GitHub's macOS machines on every push (`.github/workflows/ios.yml`), so a broken iOS build shows up in the repo's **Actions** tab.

The iOS project was generated on Linux and has not yet been built on a Mac, so the first build is the real test. It uses Swift Package Manager, so there is no CocoaPods step.

### Before submitting to the App Store

- An Apple Developer Program membership is required.
- Apple can reject apps that are only a wrapped website. The live trial's local notifications are the first native feature; check them on a real iPhone before submitting.
- Replace the placeholder icon and splash screen in `ios/App/App/Assets.xcassets`.

## Android

```
npm install @capacitor/android@latest-8
npx cap add android
npm run android
```

## Tests

`tests/smoke.js` needs Playwright (`npm install --save-dev playwright`, then `npx playwright install chromium`). Run it with `npm test`. Screenshots go to `tests/shots/`.

## The road to your P-plate

New visitors (nothing saved in the browser) get a short first run: name the puppy (a name is suggested; it can be skipped), pick one of four looks, and the puppy appears in its room. A few seconds later it needs a wee: drag it to the garden door, or tap the door. That earns the first points and a small paw burst, then "Save your puppy" opens the account card when accounts are switched on, or carries on. People with saved progress never see it; **Replay the intro** is on the Me tab.

The **Road** is the main screen: ten stops from choosing a dog to the P-plate, each made of things that already exist in the app (lessons, games, the trial, the three test parts, the certificate). `STOPS` and `ITEMS` in `www/index.html` hold the mapping. Stops show as done, next, in progress or coming up. Later stops can be opened and used at any time, with a "Do the next step first" nudge; the test and certificate rules are still the real gate. The **Next step** button always goes to the first unfinished thing. When everything is passed, the L-plate on the last stop flips over to a P-plate.

Four tabs: **Road** (with the matcher, test, record and stop screens), **Puppy** (the room, the trial and the games), **Learn** (lessons, practice, rules, the AI box) and **Me** (puppy name and look, plate progress, household, account, settings, replay and reset). Old links keep working: `#match`, `#trial`, `#learn`, `#test`, `#pass`, `#take=` and `#invite=`; `#home` opens the Road.

**Lessons as cards.** Each of the twelve lessons is a deck of seven cards: the lesson's own idea cards, a **Through your puppy's eyes** card (the puppy explains, in its own words, why it cries at night, chews, has accidents, nips in play or is wary of new things), one thing to try (sort into two groups, tap the hazards in a picture, put a routine in order, or say what the puppy is feeling) and one check question with its explanation. Swipe, use the Back and Next buttons, or the arrow keys. The wording comes from the existing lesson content (`LESSONS`); the new parts are `EYES` and `TRY`. All of it is draft content for vet review.

**Skill board.** Six skills (Toilet, Feeding, Sleep, Play and training, Health and safety, Law) each go bronze, silver and gold from lessons, games, the trial and right answers in that area (`SKILLS`). The full board is in Me, with a summary on the Road. Wrong answers in lessons, practice, the test and the daily question are tagged by skill and come back in **Puppy remembers** and as the daily question after 1, 3 and 7 days, until answered right on two review days.

**The puppy grows up.** It is 8 weeks old at the start and 16 weeks at the end of the road, gets a little bigger and calmer, and learns tricks (sit, down, come, paw, settle on a mat) as skills reach the right level: tap it to see one. Collars, a bandana and a bed unlock with stops. Thirteen badges mark understanding milestones, on a shelf in Me. **Share your progress** (in Me) draws the puppy, the road and the plate into a picture to share or download; it shows the puppy's name only, unless the person chooses to add their first name.

**How rewards work** (also a note in Me): rewards come from understanding, not time; nothing is for sale and nothing skips a step; no loot boxes; streaks pause instead of breaking, with one free pause a week; rewards never count towards passing.

**Analytics events** (sent only when analytics keys are set, and never with names or other personal data): `onboarding_start`, `onboarding_first_action` (seconds since start), `onboarding_done`, `stop_completed` (stop id), `lesson_card_completed`, `lesson_completed`, `skill_level` (skill, level), `share_card` (how it was shared), `review_done`.

## Videos and audio episodes

`www/media/manifest.json` lists short videos for lesson cards and audio episodes (podcasts, panel discussions) for the **Listen** section in Learn. It ships empty, so nothing is shown: no player, no Listen section, no placeholders. Add files to `www/media/` and list them like this:

```jsonc
{
  "version": 1,
  "videos": [
    {
      "id": "night-1",
      "title": "The first night, in 40 seconds",
      "duration": 40,                    // seconds
      "skill": "sleep",                  // toilet, feeding, sleep, play, health or law
      "lesson": 5,
      "card": "l5-eyes",                 // which card it sits on: l<lesson>-c<n>, l<lesson>-eyes, l<lesson>-try or l<lesson>-check
      "src": "media/night-1.mp4",
      "poster": "media/night-1.jpg",
      "captions": "media/night-1.vtt"    // WebVTT; shown by default
    }
  ],
  "episodes": [
    {
      "id": "panel-first-week",
      "title": "Panel: the first week at home",
      "duration": 1260,
      "skill": "toilet",
      "lessons": [5, 6],
      "who": "A vet nurse, a trainer and a new owner",
      "summary": "What the first seven days are really like.",
      "src": "media/panel-first-week.mp3",
      "transcript": "media/panel-first-week.txt"   // plain text or WebVTT; or put the text in "transcriptText"
    }
  ]
}
```

(The real file must be plain JSON, without the comments.) Videos load only when their card is shown, never autoplay and have captions on. The episode player has speed from 0.75× to 2×, 15-second skips, a transcript button, and remembers where you stopped. The service worker never pre-caches media: files load from the network, and a copy is kept for offline use only after someone presses play, in a separate cache of at most six files (30 MB each, 80 MB in all), oldest out first.

## Saved progress

Progress is stored in the browser under the key `trialrun.v1`. New versions must keep loading what earlier versions saved: add fields with defaults in `DEF()` and handle old shapes in `migrate()`.

## Where you live

The home screen asks where the buyer lives, from 20 places: the four UK nations; Ireland, France, the Netherlands, Spain and Austria; Lower Saxony, Bremen, Berlin and North Rhine-Westphalia; the cantons of Zurich, Fribourg, Neuchâtel and Basel-Stadt; the United States; New Zealand; or somewhere else. The rules come from desk research in December 2026 and are in `JURIS` in `www/index.html`. That choice changes two things:

- **Rules where you live**, a card on the Learn screen. Each rule is marked *Checked* or *To check*; none has been reviewed by a lawyer.
- **Before the puppy comes home**, a checklist on the Pass screen. Everyone gets the general steps; some places add their own, such as Scotland's certificate signed by buyer and seller or Lower Saxony's dog-owner test and insurance.

The theory test's law questions still use UK law everywhere; places outside the UK see a note saying so.

## Fonts

Bricolage Grotesque and Atkinson Hyperlegible are bundled in `www/fonts/`, so the app looks right offline and inside the iPhone app. Both are under the SIL Open Font License 1.1 (see `www/fonts/OFL.txt`), which allows bundling them in an app, including a paid one.

## Speed and play

- **Speed:** Slow, Normal or Fast, on the Trial and Test screens. It stretches every timed part: the trial clock (about 4 seconds per puppy hour on Normal, 6.5 on Slow, 2 on Fast), the hazard room (90, 60 or 40 seconds) and the reading-your-dog scenes. Pausing the trial shows a **Next hour** button to step through by hand. Settings live in `PACE` in `www/index.html`.
- **The room:** the trial shows a whole puppy in a small room. It walks to the bowl when hungry, waits by the garden door when it needs the toilet, sleeps in its bed, and leaves puddles and chewed things behind. Tap it to stroke it.
- **Drag and drop:** drag the food bowl, garden door, ball, lead, treat or blanket onto the room. Tapping an item does the same, for keyboards and screen readers.
- **Training game:** the treat opens "Catch the sit": say "Yes!" the moment the puppy sits.
- **Walk game:** the lead opens six moments on a walk. Stop when it pulls, let it sniff, turn away from another dog or a chicken bone.
- **Safe to eat?** A Learn game, by tapping or swiping.
- **Daily check-in:** one question a day on Home, with a streak, and a calendar file for a daily 7pm reminder.
- **Hand-over between phones:** in a shared household, pass the puppy to someone else's phone with a link. They take over from that hour and hand it back the same way. The trial state travels inside the link, compressed, so no server is involved; live sync needs the backend planned for Phase 1.
- **Sound and vibration:** off by default; switch on from Home.

## Live trial

On the Trial screen, choose **Quick trial** (three puppy days in a few minutes, as before) or **Live trial**: the same puppy on the real clock for 3 or 7 days and nights.

- **Moments:** each day (with quiet hours ending at 07:00) runs 07:00 toilet, 07:30 breakfast, 08:00 toilet, 10:30 training, 12:00 lunch, 12:30 toilet, 15:00 short walk, 17:00 dinner, 17:30 toilet, 19:00 training, a last toilet trip half an hour before quiet hours, and one night toilet trip at a random time between 02:00 and 03:00. The three morning moments move with the end of quiet hours. Each moment has a 20 or 30 minute window. Answering in time (from the Today panel, or by using the matching item in the room) counts as done; missing it has the quick trial's consequence: an accident, a hungry or bored puppy, or a puppy crying in the night. The routine is a draft for vet review and lives in `MOMENTS` in `www/index.html`.
- **While the app is closed:** nothing runs. When it opens, `liveAdvance()` replays every hour (with the quick trial's `tick()`) and every window that closed, in time order, and stops at the planned end, so a phone left for weeks catches up in a few milliseconds. The diary records what happened with real times, for example "02:10 Woke and cried. Nobody came."
- **Quiet hours:** nothing is scheduled in them except the night toilet trip, and the app says why.
- **Today panel:** what is happening now with a countdown, what is next, what was missed, and a summary each morning of the day before (moments on time, sleep, accidents, money spent, and who did what).
- **Households:** "Who covers what" gives the morning, daytime, evening and night moments to named people. Names appear on reminders, in the diary and in the summaries. Hand-over links are switched off in a live trial, with an explanation.
- **Reminders:** in the iOS and Android apps, `@capacitor/local-notifications` schedules a notification for each upcoming moment (60 at a time, refreshed whenever the app comes to the front) after the app explains why and the phone asks permission. They are cancelled when the trial ends or is reset. On the web, browser notifications work only while a tab is open, and **Add the schedule to my calendar** downloads an `.ics` file. Inside the Claude preview, notifications are not offered.
- **Android:** the status bar icon is `android/app/src/main/res/drawable/ic_stat_trialrun.xml`. Without the "Alarms and reminders" permission, Android may deliver reminders a few minutes late; the app offers a button to fix that.
- **Test:** `tests/live.js` uses Playwright's fake clock and a stand-in notifications plugin.

