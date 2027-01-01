# Translation gaps filled (December 2026)

A note for the German and Welsh native reviewers: what was still missing from `www/content/de/` and
`www/content/cy/`, what was drafted to fill it, and what is the same as English on purpose. Every new text is a
**draft** (`status: "draft"`, empty reviewer), like the rest of both translations, and needs a native speaker. Texts
about health, behaviour, money or the law are translated faithfully from the English and need the same specialist
review as the English as well (`docs/content-review.md`). Style and terms: `glossary-de.md` (du) and
`glossary-cy.md` (chi).

## Counts (`npm run tm:check`)

| | Untranslated | Same as English | Not recorded |
|---|---|---|---|
| German before | 126 | 105 | 504 |
| German after | 1 | 104 | 0 |
| Welsh before | 18 | 60 | 528 |
| Welsh after | 10 | 60 | 0 |

"Not recorded" meant a translation with no entry in the translation memory baseline (`tm-baseline.json`): the
feature translations made since the last `node scripts/tm.mjs record` (Expert Q&A, council, podcasts, research, Me
groups, video, widgets, examiners, store captions). They were already translated; `record` was run, nothing was
retranslated.

## Translated now

German, 140 texts, all in `emails/` (the German emails were English until now; German had only the Kickstarter,
lifecycle and partner bulk-invite emails):

| File | Texts |
|---|---|
| `emails/auth_confirm_signup.json` | 7 |
| `emails/auth_magic_link.json` | 7 |
| `emails/certificate.json` | 8 |
| `emails/checkin_due.json` | 8 |
| `emails/household_invite.json` | 8 |
| `emails/layout.json` (the 18 items it lacked) | 18 |
| `emails/moderator_alert.json` | 7 |
| `emails/partner_invite.json` | 8 |
| `emails/pass_receipt.json` | 8 |
| `emails/reengage.json` | 7 |
| `emails/stalled_1.json` | 7 |
| `emails/stalled_2.json` | 7 |
| `emails/stalled_3.json` | 8 |
| `emails/waitlist_confirm.json` | 8 |
| `emails/welcome.json` | 9 |
| `kitsim/events.json` (`emergent[zoomies].text`, "Zoomies!" → „Wildes Toben!“, as the glossary's „nächtliches Toben“) | 1 |

Welsh, 8 texts: `emails/moderator_alert.json` (7, the one email Welsh did not have) and `emails/layout.json`
`footer_staff` (1, the moderators' footer).

The emails keep the English's ids, kinds, `{placeholders}` and button links exactly; there is no markup in email
text (the Worker escapes it). `worker/email` rebuilds `src/templates.gen.json`, and its tests now render every email
in German and Welsh and compare each file with the English (`test/render.test.ts`). The sign-in emails
(`auth_*`) are drafted too, but Supabase sends one template for everyone, which stays English
(`worker/email/auth-templates/`).

### For the German reviewer: please confirm

- „{wave}-Monats-Check-in“ in `checkin_due` (works for 1, 6 and 12; the app says „Check-in nach 6 Monaten“).
- `reengage` button „{puppy}: jetzt besuchen“: „{puppy} besuchen“ would read „Dein Welpe besuchen“ when the
  Worker uses the fallback name („dein Welpe“), which is the wrong case. The English is "Visit {puppy}".
- `household_invite` subject „{inviter} hat dich in einen {brand}-Haushalt eingeladen“ ("their household",
  without a gendered pronoun).
- `footer_staff` „weil du für {brand} moderierst“ (neutral wording, glossary step 1).
- `layout` `sender` „{brand} wird betrieben von {company}, {address}.“ keeps the address last, so the Worker's
  rule for an empty address (it removes ", ." at the end) still works.
- `pass_receipt` keeps „Quittung“ (as the payments wording) and „Referenz“. Consumer and receipt wording also
  needs the lawyer (the email is off: `PASS_RECEIPTS`).
- `certificate` note: „kein amtlicher Nachweis und keine offizielle Qualifikation“ for "not an official licence or
  qualification" (the glossary's rule that the app never claims to be a Sachkundenachweis still holds).

### For the Welsh reviewer: please confirm

- "consol gweinyddu" for the admin console, "rhybudd" for the alert, "Pryderon o’r dudalen gymorth" for concerns
  from the support page, "Worker e-bost" (Worker is the Cloudflare product's name) in `footer_staff`.

## The same as English on purpose

`tm.mjs` counts a text as "same" whenever it equals the English, and has no list of intended ones; the content lint
shows them to each reviewer as "translate it, or confirm it stays". These were checked one by one and stay, and are
recorded in `tm-baseline.json` with `node scripts/tm.mjs record`:

In German 104 texts: 16 names, 12 places, 5 medicines, 6 badge levels, 37 words, 23 placeholder lines and 5 notes. In
Welsh 60: 15 names, 12 places, 5 medicines, 5 words and 23 placeholder lines.

- **Badge levels (German):** Bronze and Gold in the three skills files.
- **Names:** breeds (Labrador Retriever, Cockapoo, Border Collie, Cavalier King Charles Spaniel, and in German
  Greyhound), XL Bully, Rottweiler, the sample people and pets (Tom, Ewa, Asha, Leila, Dev, Sam, Miso, Luna, Toffee,
  Olive, Mango), the brand (`{brand}`, "Pawprentice").
- **Places that are spelt the same:** Bremen and Berlin (both), England and Wales and "in England", "in Wales",
  "in Bremen", "in Berlin" (German); "Canton Fribourg", "Canton Neuchâtel", "Canton Basel-Stadt" (Welsh, as its
  "Canton Zürich") and "Oceania" (Welsh).
- **Medicines:** Paracetamol, Ibuprofen, Aspirin (the question about human painkillers; German spells them the same.
  Welsh: please confirm "Aspirin" or "Asbrin").
- **Words that are the same in German:** Bronze, Gold, Tricks, Pause, Plan, Name, Stress, Live, Offline, Café,
  Check-ins (glossary), Feedback, System, Browser, Position, Details, Training, Ball, Vibration, Normal, Video, Code,
  „Text: {text}“, „Version {version}“, „Person {v1}“, and the marker word „Yes!“ (kept in English, glossary
  [confirm]).
- **Words that are the same in Welsh:** Rota, System, Person {v1}, Pat (as in "Rhoi pat") and Log (as in "Log y ci
  bach").
- **Only placeholders and punctuation:** "{type}: {label}", "{date}, {time}", "{what} {when}", "{rate}×",
  "{pct}%", "{all} / {some} / {none}", `{brand}` alone and the like (23 in each language).
- **Internal notes:** the five `prices.json` notes in German (developer notes about pricing, never shown;
  `glossary-de.md`, "Left in English").

## Still untranslated on purpose

- `lifecycle.json` `countdown.device.days` ("7 1 0", both languages): the days a device reminder fires, data that the
  translation memory reads as text because it has spaces. A translation that copied it would override the English
  if the days change, so the app takes it from the English.
- `prices.json` `country` and `note` (Welsh, 9): ISO country codes and developer notes. The Welsh file holds only the
  market names, so prices, codes and notes always come from the English (`welsh.md`).

## Added since (certificate fixes, December 2026)

Three new texts in `strings.json`, drafted in German and Welsh, need a native speaker's review like the rest:

| Key | English | German draft | Welsh draft |
|---|---|---|---|
| `certificate.not_answered` | Not answered | Nicht beantwortet | Heb ei ateb |
| `certificate.trial_summary_unavailable` | Finished; the trial summary is not available{v1} | Abgeschlossen; die Zusammenfassung des Probelaufs ist nicht verfügbar{v1} | Wedi’i orffen; nid yw crynodeb y treial ar gael{v1} |
| `trial.view.summary_unavailable` | The trial summary is not available. | Die Zusammenfassung des Probelaufs ist nicht verfügbar. | Nid yw crynodeb y treial ar gael. |

They are shown when saved progress lacks the breed (or cat-type) answers or a finished trial's figures: an old or
partial save, or the App Review demo account's seed. `{v1}` is the kind of trial that was run, when known.

## UX fixes (branch `feat/ux2`, docs/ux-review.md)

New wording, drafts like the rest, for the native reviewers:

| Key | English | German | Welsh |
|---|---|---|---|
| `learn.road_item_lesson` (`strings.json`) | Lesson: {t} | Lektion: {t} | Gwers: {t} |
| `sim.ui.menu.main` (`strings-sim.json`) | Main actions | Hauptaktionen | Prif weithredoedd |
| `road.coming_up_tap_to_look` (`strings.json`), changed | Coming up · tap to look | Kommt noch · antippen (was "Kommt noch · zum Ansehen tippen", which took three lines at 320 px) | unchanged |

"Lesson: {t}" was written into the code in English ("Lesson: " on the Road's Next step in German and Welsh); it is a
wording key now. Two typographic rules are applied by the content loader to every language as it loads, so nothing
needs changing in the files: a word joiner (U+2060) after the hyphen of "P-plate", "P-Schild", "E-Mail" and the like,
and a no-break space before "%" ("30 %"). A reviewer can write either; the page keeps them together.

## The redrawn puppy and kitten (branch `feat/art2`, `art2` flag, docs/art2.md)

Two new labels for the redrawn kitten's drawings, read out by screen readers, in `strings-art2.json`:
`art2.kit_pose.litter` ("using the litter tray": „benutzt die Katzentoilette“, "yn defnyddio'r hambwrdd baw") and
`art2.kit_pose.curl` ("curled up asleep": „liegt zusammengerollt und schläft“, "wedi cyrlio i fyny'n cysgu"). Drafts,
in the terms of `strings-cats.json` (Katzentoilette as „Katzenklo“'s neutral form; "hambwrdd" as in the kitten course);
they need a native speaker. **Confirm** "hambwrdd baw" or plain "hambwrdd". Every other label the new drawings use is
the old drawings' (`puppy.drawing.*`, `cats.draw.*`).

## First-time user polish (branch `feat/firstrun`, no flag; docs/ux-ideas.md)

Three new keys in `strings.json`, drafts that need a native speaker (German in "du", Welsh in "chi", as the glossaries):

| Key | English | German | Welsh |
|---|---|---|---|
| `trial.view.not_now` | Not now | Nicht jetzt | Nid nawr |
| `learn.try.answer_every_one` | Answer every one, then Check. Answered: {done} of {total}. | Beantworte alle, dann tippe auf „Prüfen“. Beantwortet: {done} von {total}. | Atebwch bob un, yna Gwirio. Wedi ateb: {done} o {total}. |
| `match.pick_one_to_try` | Choose one to try in the trial. That finishes this step on the road. | Wähl eine aus, um sie im Probelauf auszuprobieren. Damit ist dieser Schritt auf deinem Weg geschafft. | Dewiswch un i roi cynnig arno yn y treial. Mae hynny’n cwblhau’r cam hwn ar y ffordd. |

"Nicht jetzt" and "Nid nawr" are the first run's existing `onboarding.not_now`. "Prüfen" and "Gwirio" are the
button's own label (`learn.try.check`). The language menu in Me now names the app's languages itself (English,
Deutsch, Cymraeg) instead of asking the browser, which said "Welsh" where it had no Welsh data.

| `lessonclips.credit` | Synthetic voice (not a real person): Piper en_GB-cori-medium (MIT), trained on NVIDIA's Hi-Fi TTS dataset (CC BY 4.0), reader Cori Samuel. Original music made for Pawprentice. | (draft, needs native review) | (draft, needs native review) |

## Launch kit (branch `feat/launchkit`, `launchKit` flag, docs/launch-kit.md)

`content/{en,de,cy}/strings-launch.json` (50 keys): the status line, countdown, "Start now", the public count, the
queue card, the invite link and Share my place. The German and Welsh files are **drafts that need native review**
(German in "du", Welsh in "chi", as the glossaries). Terms chosen, to confirm:

| English | German | Welsh |
|---|---|---|
| Your place in the queue | Dein Platz in der Warteschlange | Eich lle yn y ciw |
| Share my place | Meinen Platz teilen | Rhannu fy lle |
| Start now | Jetzt starten | Dechrau nawr |
| Not final: this rule may still change before launch. | Nicht endgültig: Diese Regel kann sich vor dem Start noch ändern. | Nid yn derfynol: gall y rheol hon newid cyn y lansiad. |
| Service status | Dienststatus | Statws y gwasanaeth |

Plurals: `launch.days`, `launch.hours`, `launch.minutes` and `launch.queue_friends` have `one`/`other` in English and
German and all six Welsh forms (`zero`, `one`, `two`, `few`, `many`, `other`); check the Welsh mutations after the
numbers. `join.html` itself is English only (as before), so today the German and Welsh files are read only when the
page's `lang` is `de` or `cy`; the app's share-card note (`launch.share_note`) follows the app's language. The admin
Launch tab is English only, like the rest of the console.
## First-time user ideas, built (branch `feat/ux2`, no flag; docs/ux-ideas.md 1-9 and 11)

New and changed keys, drafts that need a native speaker (German in "du", Welsh in "chi"):

| Key | English | German | Welsh |
|---|---|---|---|
| `onboarding.saved_next_step` (was `saved_on_this_phone_next`, and its kitten version) | Saved on this phone. Next step: {label}. | Gespeichert. Nächster Schritt: {label}. | Wedi’i gadw ar y ffôn. Y cam nesaf: {label}. |
| `test.view.leave`, `leave_yes` | Leave the test | Test verlassen | Gadael y prawf |
| `test.view.leave_title` | Leave the test? | Test verlassen? | Gadael y prawf? |
| `test.view.leave_body` | This attempt is not marked and its answers are not kept. Your earlier results, your lessons and your practice stay as they are. You can start again whenever you like. | Dieser Durchgang wird nicht bewertet, … | Fydd yr ymgais hon ddim yn cael ei marcio, … |
| `test.view.leave_no` | Keep going | Weitermachen | Dal ati |
| `test.view.left` | You left the test. Nothing was marked, and your earlier results are as they were. | Du hast den Test verlassen. … | Rydych chi wedi gadael y prawf. … |
| `puppy.room.tricks_unlock_as_you_learn`, `cats.room.tricks_unlock` | Tricks unlock as you learn. | Tricks werden frei, während du lernst. | Mae triciau’n datgloi wrth i chi ddysgu. |
| `puppy.room.what_unlocks_tricks` | What unlocks each trick | Was welchen Trick freischaltet | Beth sy’n datgloi pob tric |
| `skills.tricks_to_unlock` | Tricks still to unlock: {list}. | Noch nicht freigeschaltete Tricks: {list}. | Triciau sydd heb eu datgloi eto: {list}. |
| `learn.lessons.of_lessons_done` (was `of_12_lessons_done`) | {done} of {total} lessons done | {done} von {total} Lektionen erledigt | {done} o {total} gwers wedi’u gorffen |
| `learn.cards.is_done_of_lessons` (was `is_done_of_12_lessons`) | {v1} is done. {v2} of {total} lessons finished. | (as before, with {total}) | (as before, with {total}) |
| `sound.set.volumes_off` | Turn sound on to set the volumes. | Schalte den Ton ein, um die Lautstärke einzustellen. | Trowch sain ymlaen i osod lefel y synau. |
| `pace.untimed` | Untimed (was No time limit) | Ohne Uhr (was Ohne Zeitlimit) | Heb gloc (was Dim terfyn amser) |
| `sim.ui.no_limit` | Untimed (was No limit) | Ohne Uhr (was Kein Limit) | Heb gloc (was Dim terfyn) |
| `games2.spot.pace_note` | Choose Untimed to … | Wähle „Ohne Uhr“, um … | Dewiswch Heb gloc i … |

**Confirm**: "Ohne Uhr" and "Heb gloc" (literally "without a clock") were chosen to fit a four-button row at 390 px;
"Ohne Zeitlimit" and "Dim terfyn amser" broke onto two lines. A one-word alternative is welcome. The German first
toast leaves out "auf diesem Handy" so it fits one line at 390 px; the rescue course's own "start with bronze in Trust
and training" line (`rescue.over.puppy.room.tricks_unlock_as_your_skills`) is gone, as that detail is now on the Skill
board for every course.

## Consistency pass (December 2026)

`docs/content-consistency.md` changed 8 English texts, none in meaning. German and Welsh followed only where the
English change shows: the rescue Road's first stop now ends with a question mark (German „Passt ein Tierschutzhund zu
dir?“, Welsh "Ai ci achub yw’r dewis iawn i chi?"), and the Welsh room buttons in the puppy trial start with a capital
(Cegin, Lolfa, Cyntedd, Gardd, Ystafell wely; the code lowers them inside a sentence, German keeps its capitals). The
eight keys were recorded in `tm-baseline.json` against the new English, so none is stale and none needs
re-translating. Native reviewers: please confirm the capitals and the question marks.
## Pilot surveys (branch `feat/pilot-surveys`, `pilotSurveys` flag, docs/pilot-surveys.md)

`content/{en,de,cy}/strings-pilotsurveys.json` (122 keys): the research plan's entry (S1 to S6) and exit (E1 to E14)
survey questions and answers, the offer on the Road, the form's buttons and progress, the Me card and the thank-you
page. The English is the research plan's wording. The German and Welsh files are **drafts that need native review**
(German in "du", Welsh in "chi", as the glossaries), and the **questions themselves** need care: answers in different
languages are compared side by side, so the scales (Definitely to Definitely not; 1 Not at all to 5 Very) must keep
the same meaning and order. Prices stay in pounds in every language. Terms chosen, to confirm:

| Key | English | German | Welsh |
|---|---|---|---|
| `pilotsurveys.title.entry` | Entry survey | Eingangsbefragung | Arolwg dechrau |
| `pilotsurveys.title.exit` | Exit survey | Abschlussbefragung | Arolwg gorffen |
| `pilotsurveys.progress` | Question {n} of {total} | Frage {n} von {total} | Cwestiwn {n} o {total} |
| `pilotsurveys.skip` | Skip this question | Frage überspringen | Hepgor y cwestiwn hwn |
| `pilotsurveys.export` | Export my answers | Meine Antworten exportieren | Allforio fy atebion |
| `pilotsurveys.opt.pick.learner` | Monthly plan, $6.99 a month | Monatsabo, 6,99 $ im Monat | Cynllun misol, $6.99 y mis |
| `pilotsurveys.opt.pick.household` | Monthly plan + second person, $9.99 a month | Monatsabo + zweite Person, 9,99 $ im Monat | Cynllun misol + ail berson, $9.99 y mis |
| `pilotsurveys.opt.likely.only_one` | Only one of us would use it | Nur eine Person von uns würde es nutzen | Dim ond un ohonon ni fyddai’n ei ddefnyddio |
| `pilotsurveys.price_note` | This is a question, not an offer: nothing is for sale during the pilot. | Das ist eine Frage, kein Angebot: … | Cwestiwn yw hwn, nid cynnig: … |

The admin console's Surveys section is English only, like the rest of the console (it reads the English labels).

## Added with the pilot dry run's fixes (drafts)

Four short texts, drafted in German and Welsh at the same time as the English (`docs/pilot-dryrun.md`). Drafts for the
native reviewers like the rest:

| Key | English | German | Welsh |
|---|---|---|---|
| `account.sending` | Sending... | Wird gesendet … | Wrthi’n anfon... |
| `account.checking` | Checking... | Wird geprüft … | Wrthi’n gwirio... |
| `account.deleting` | Deleting... | Wird gelöscht … | Wrthi’n dileu... |
| `pilot.joined_start_course` | You are in the pilot group {name}. Now start the course. | Du bist in der Pilotgruppe {name}. Jetzt geht es mit dem Kurs los. | Rydych chi yn y grŵp peilot {name}. Nawr dechreuwch y cwrs. |

The first three were shown in English to everyone while signing in, checking the emailed code and deleting an
account (`features/account.js`). The meet-up card's status words, which were still in English then, are wording keys
now (next section).

## Hard-coded English moved into the wording (branch `feat/i18n-meetups`, December 2026)

The last English written into the app's code that people see, found by a search of `www/js/app` and now by the
content lint's new check (`scripts/js-english.mjs`, `docs/content-lint.md` "Hard-coded English in the code"), which
fails CI if new English is written into the code. The English is unchanged; German and Welsh are **drafts that need
native review**, like the rest (German in "du", Welsh in "chi", as the glossaries). None has a number in it, so none
needs plural forms.

The meet-up card's status line, shown (and read out, `role="status"`) while a meet-up action waits for the server
(`features/circles.js`, `meetups` flag), in `strings-circles.json`:

| Key | English | German | Welsh |
|---|---|---|---|
| `circles.saving` | Saving... | Wird gespeichert … | Wrthi’n cadw... |
| `circles.creating` | Creating... | Wird angelegt … | Wrthi’n creu... |
| `circles.joining` | Joining... | Anmeldung läuft … | Wrthi’n ymuno... |
| `circles.leaving` | Leaving... | Abmeldung läuft … | Wrthi’n gadael... |
| `circles.cancelling` | Cancelling... | Wird abgesagt … | Wrthi’n canslo... |
| `circles.blocking` | Blocking... | Wird blockiert … | Wrthi’n rhwystro... |
| `circles.sending` | Sending... | Wird gesendet … | Wrthi’n anfon... |

The terms follow the card's buttons („Treffen anlegen“ / "Creu cyfarfod", „Mitmachen“ and „Austreten“ / "Ymuno" and
"Gadael", „Treffen absagen“ / "Canslo’r cyfarfod", „Blockieren“ / "Rhwystro") and the account's „Wird gesendet …“ /
"Wrthi’n anfon...". **Confirm** „Anmeldung läuft …“ and „Abmeldung läuft …“ for joining and leaving a meet-up („Wird
beigetreten …“ is not idiomatic).

The live trial's day summary when the puppy cried in the night and nobody got up (`features/trial/live-view.js`), in
`strings.json`. The kitten course turns "puppy" into "kitten" in wording itself (`cats/species.js`), which it could not
do while the English was in the code:

| Key | English | German | Welsh |
|---|---|---|---|
| `trial.live-view.sleep_unbroken_but_cried` | Sleep: unbroken, but the puppy cried and nobody came. | Schlaf: ohne Unterbrechung, aber der Welpe hat geweint und niemand kam. | Cwsg: heb dorri, ond roedd y ci bach yn crio a ddaeth neb. |

Worded like the summary's other sleep lines („Schlaf: …“, "Cwsg: …") and the night's log („Aufgewacht und geweint.
Niemand kam.“, "Deffrodd a chrio. Ddaeth neb.").

Still English on purpose, each with its reason in the check's allowlist: the screen shown when the content files
cannot load at all (`main.js`: "Could not load the course", "Check your connection and try again.", "Try again"; the
wording file may be what failed to load, so there is nothing to take a translation from), the admin console's
experiment builder, the content review plan's role and area names (review mode, the team's tool), the brand name as a
fallback, and text that is never shown (file comments, a browser's name in pilot feedback details, a code format
placeholder). The admin console (`www/js/admin`) and the partner portal stay English only, as before.


## Robustness fixes (branch `feat/robust`, docs/robustness.md; drafts)

New keys in `strings.json` for the storage notice, a screen that could not load and the second-tab toast
(`features/robust.js`, `core/router.js`). Drafts that need a native speaker (German in "du", Welsh in "chi"), like the
rest:

| Key | English | German draft | Welsh draft |
|---|---|---|---|
| `robust.title` | Saving on this device | Speichern auf diesem Gerät | Cadw ar y ddyfais hon |
| `robust.save_failed` | Your progress can't be saved on this device right now. This happens in private browsing, when storage is switched off or when the phone is full. You can carry on, but what you do now may be lost when you close the app. | Dein Fortschritt kann auf diesem Gerät gerade nicht gespeichert werden. Das passiert im privaten Modus, wenn der Speicher ausgeschaltet ist oder wenn das Handy voll ist. Du kannst weitermachen, aber was du jetzt tust, kann verloren gehen, wenn du die App schließt. | Does dim modd cadw eich cynnydd ar y ddyfais hon ar hyn o bryd. Mae hyn yn digwydd wrth bori’n breifat, pan fydd y storfa wedi’i diffodd neu pan fydd y ffôn yn llawn. Gallwch chi barhau, ond gall yr hyn rydych chi’n ei wneud nawr gael ei golli pan fyddwch chi’n cau’r ap. |
| `robust.save_failed_short` | Your progress can't be saved on this device right now. | Dein Fortschritt kann auf diesem Gerät gerade nicht gespeichert werden. | Does dim modd cadw eich cynnydd ar y ddyfais hon ar hyn o bryd. |
| `robust.unreadable` | The progress saved on this device couldn't be read, so the course has started again from the beginning. A copy of the old save has been kept on this device in case it can be recovered. | Der auf diesem Gerät gespeicherte Fortschritt konnte nicht gelesen werden, deshalb beginnt der Kurs wieder von vorn. Eine Kopie des alten Speicherstands wurde auf diesem Gerät aufbewahrt, falls er sich wiederherstellen lässt. | Doedd dim modd darllen y cynnydd a gadwyd ar y ddyfais hon, felly mae’r cwrs wedi dechrau eto o’r dechrau. Mae copi o’r hen gadw wedi’i gadw ar y ddyfais hon rhag ofn y gellir ei adfer. |
| `robust.ok` | OK | OK | Iawn |
| `robust.other_tab` | Progress from another tab or window is shown here too. | Der Fortschritt aus einem anderen Tab oder Fenster wird auch hier angezeigt. | Mae cynnydd o dab neu ffenestr arall i’w weld yma hefyd. |
| `robust.screen_failed` | This part of the app couldn't load. Check your connection and try again. | Dieser Teil der App konnte nicht geladen werden. Prüfe deine Verbindung und versuche es noch einmal. | Doedd dim modd llwytho’r rhan hon o’r ap. Gwiriwch eich cysylltiad a rhowch gynnig arall arni. |
| `robust.try_again` | Try again | Noch einmal versuchen | Rhoi cynnig arall arni |

Still English on purpose, like main.js's "Could not load the course": the start-up watchdog in `js/telemetry.js`
("Could not load the course", "This is taking a long time", "Check your connection and try again.", "Try again"),
shown only when the app's own files (the wording files among them) did not arrive.


## Robustness, second round (branch `feat/robust2`, docs/robustness.md; drafts)

The simulation open in another tab (`features/simui/tablock.js`, now `features/tablock.js`), a server that had a problem (`js/cloud.js`,
`cloud.error.server`), and the AI helper's errors and labels in the app's own words (`js/ask.js`). Drafts that need a
native speaker (German in "du", Welsh in "chi"), like the rest. The AI helper's error wording follows the Worker's
English (`worker/ask/src`), which stays English and is not shown in German or Welsh any more.

| Key | English | German draft | Welsh draft |
|---|---|---|---|
| `robust.sim_elsewhere_title` | The game is open in another tab | Das Spiel ist in einem anderen Tab geöffnet | Mae’r gêm ar agor mewn tab arall |
| `robust.sim_elsewhere` | Your puppy's trial is being played in another tab or window of this browser. It is paused here, so the two don't save over each other. | Der Probelauf mit deinem Welpen läuft gerade in einem anderen Tab oder Fenster dieses Browsers. Hier ist er pausiert, damit sich die beiden nicht gegenseitig überschreiben. | Mae treial eich ci bach yn cael ei chwarae mewn tab neu ffenestr arall yn y porwr hwn. Mae wedi’i oedi yma, fel nad yw’r ddau’n cadw dros ei gilydd. |
| `robust.sim_play_here` | Play here instead | Stattdessen hier spielen | Chwarae yma yn lle hynny |
| `robust.sim_play_here_note` | The other tab then stops and shows this message instead. You carry on from where it got to. | Der andere Tab hält dann an und zeigt stattdessen diese Nachricht. Du machst dort weiter, wo er war. | Bydd y tab arall wedyn yn stopio ac yn dangos y neges hon yn lle hynny. Byddwch chi’n parhau o’r man lle’r oedd e wedi cyrraedd. |
| `cloud.error.server` | The server had a problem. Please try again in a few minutes. Your progress is still saved on this device. | Der Server hatte ein Problem. Bitte versuch es in ein paar Minuten noch einmal. Dein Fortschritt ist weiter auf diesem Gerät gespeichert. | Cafodd y gweinydd broblem. Rhowch gynnig arall arni ymhen ychydig funudau. Mae eich cynnydd yn dal wedi’i gadw ar y ddyfais hon. |
| `ask.err_question_too_long` | Please keep your question under {n} characters. | Bitte halte deine Frage unter {n} Zeichen. | Cadwch eich cwestiwn o dan {n} nod, os gwelwch yn dda. |
| `ask.err_no_question` | Please type a question. | Bitte gib eine Frage ein. | Teipiwch gwestiwn, os gwelwch yn dda. |
| `ask.err_bad_request` | That question could not be sent. Please try again. | Diese Frage konnte nicht gesendet werden. Bitte versuch es nochmal. | Doedd dim modd anfon y cwestiwn hwnnw. Rhowch gynnig arall arni. |
| `ask.err_not_allowed` | This site is not allowed to use this service. | Diese Website darf diesen Dienst nicht nutzen. | Does dim caniatâd i’r wefan hon ddefnyddio’r gwasanaeth hwn. |
| `ask.err_too_large` | That request is too large. | Diese Anfrage ist zu groß. | Mae’r cais hwnnw’n rhy fawr. |
| `ask.err_rate_limited` | You've asked {n} questions this hour. Please try again later. If you're worried about your puppy's health, call your vet. | Du hast in dieser Stunde {n} Fragen gestellt. Bitte versuch es später nochmal. Wenn du dir Sorgen um die Gesundheit deines Welpen machst, ruf deine Tierarztpraxis an. | Rydych chi wedi gofyn {n} cwestiwn yr awr hon. Rhowch gynnig arall arni yn nes ymlaen. Os ydych chi’n poeni am iechyd eich ci bach, ffoniwch eich milfeddyg. |
| `ask.err_busy` | Lots of people are asking right now. Please try again in a minute. | Gerade fragen sehr viele Leute. Bitte versuch es in einer Minute nochmal. | Mae llawer o bobl yn gofyn ar hyn o bryd. Rhowch gynnig arall arni ymhen munud. |
| `ask.err_set_up_wrong` | The question service is not set up correctly. | Der Fragedienst ist nicht richtig eingerichtet. | Dydy’r gwasanaeth cwestiynau ddim wedi’i osod yn gywir. |
| `ask.err_not_set_up` | The question service is not set up yet. | Der Fragedienst ist noch nicht eingerichtet. | Dydy’r gwasanaeth cwestiynau ddim wedi’i osod eto. |
| `ask.ask` | Ask | Fragen | Gofyn |
| `ask.asking` | Asking… | Wird gefragt… | Yn gofyn… |
| `ask.clear` | Clear | Leeren | Clirio |
| `ask.sources` | Sources | Quellen | Ffynonellau |
| `ask.source_n` | Source {n} | Quelle {n} | Ffynhonnell {n} |


## Robustness, third round (branch `feat/robust3`, docs/robustness.md; drafts)

The message in a second tab for the kitten's trials and the rescue dog's (`features/tablock.js`, beside
`robust.sim_elsewhere` for the puppy). Drafts that need a native speaker (German in "du", Welsh in "chi"), like the
rest. The AI helper's error codes (`worker/ask`) added no wording: the app's `ask.err_*` are chosen by them.

| Key | English | German draft | Welsh draft |
|---|---|---|---|
| `robust.sim_elsewhere_kitten` | Your kitten's trial is being played in another tab or window of this browser. It is paused here, so the two don't save over each other. | Der Probelauf mit deinem Kätzchen läuft gerade in einem anderen Tab oder Fenster dieses Browsers. Hier ist er pausiert, damit sich die beiden nicht gegenseitig überschreiben. | Mae treial eich cath fach yn cael ei chwarae mewn tab neu ffenestr arall yn y porwr hwn. Mae wedi’i oedi yma, fel nad yw’r ddau’n cadw dros ei gilydd. |
| `robust.sim_elsewhere_dog` | Your dog's trial is being played in another tab or window of this browser. It is paused here, so the two don't save over each other. | Der Probelauf mit deinem Hund läuft gerade in einem anderen Tab oder Fenster dieses Browsers. Hier ist er pausiert, damit sich die beiden nicht gegenseitig überschreiben. | Mae treial eich ci yn cael ei chwarae mewn tab neu ffenestr arall yn y porwr hwn. Mae wedi’i oedi yma, fel nad yw’r ddau’n cadw dros ei gilydd. |

## The adult dog (branch `feat/adultdog`, docs/adult-dog-art.md; drafts)

New labels for the adult dog's drawings in the rescue course, read out by screen readers, in `strings-art2.json`
(`art2.adult.*`): who ("an adult dog", "an older dog", "{name}, an adult dog"), 21 poses and 12 body-language states,
built as "who, pose, state" ("Rex, lying down, relaxed"), and the grey muzzle choice in Me. Drafts in the terms of the
puppy's own labels (`puppy.drawing.*`), which the faces reuse; they need a native speaker.

| Key | English | German | Welsh |
|---|---|---|---|
| `art2.adult.a_dog` | an adult dog | ein erwachsener Hund | ci llawn dwf |
| `art2.adult.an_older_dog` | an older dog | ein älterer Hund | ci hŷn |
| `art2.adult.grey_muzzle` | Grey muzzle (an older dog) | Graue Schnauze (ein älterer Hund) | Trwyn llwyd (ci hŷn) |
| `art2.adult.grey_group` | Your dog’s age | Alter deines Hundes | Oed eich ci |
| `art2.adult.pose.squat` | squatting to wee | hockt sich zum Pinkeln hin | yn cwrcwd i wneud dŵr |
| `art2.adult.pose.mouthy` | mouthing | nimmt alles ins Maul | yn cegio |
| `art2.adult.state.worried` | worried | unsicher | yn bryderus |
| `art2.adult.state.whaleEye` | whites of the eyes showing | das Weiße in den Augen ist zu sehen | gwyn y llygaid yn y golwg |

The rest follow the puppy's labels word for word where they overlap ("steht", "yn sefyll"; "entspannt", "yn ymlacio").
**Confirm** "ci llawn dwf" (fully grown dog) for "adult dog" in Welsh, rather than "ci oedolyn"; "Trwyn llwyd" for
the grey muzzle ("trwyn" is nose, the usual word for a dog's muzzle); and „unsicher“ (rather than „besorgt“) for a
worried dog in German.

### The puppy trial's set-up title (December 2026)

The set-up screen of the puppy trial (`strings-sim.json`) is now called "Practice week" instead of "Trial run", the
product's old working name. Drafts, **need native review**:

| Key | English | German | Welsh |
|---|---|---|---|
| `sim.ui.setup_title` | Practice week | Übungswoche | Wythnos ymarfer |
| `sim.ui.setup_title_breed` | Practice week with a {name} puppy | Übungswoche mit einem Welpen: {name} | Wythnos ymarfer gyda chi bach: {name} |

**Confirm** „Übungswoche“ (rather than „Probewoche“, which can read as a job's trial week) and "Wythnos ymarfer"
(practice week). The trial itself is still „Probelauf“ and "treial" everywhere else.

### The first run, second version (`onboarding2` flag, December 2026)

New wording for the first run and first session behind the `onboarding2` flag (on as shipped since December 2026;
`docs/onboarding2.md`), in `strings-onboarding2.json`. All German and Welsh texts are **drafts that need native
review**; German uses du, Welsh uses chi, as the rest of the app. The kitten course's English overrides
(`cats.over.onboarding2.*`) say "kitten" where the puppy course says "puppy"; the rescue course's words come from the
existing automatic rewording. None of these texts gives health, behaviour, money or legal advice; the puppy's
reactions describe a cartoon. Plural forms: `onboarding2.next.left` (German one/other, Welsh zero/one/two/few/many/other).

**Confirm** in particular: „Übungswelpe“ / "ci bach ymarfer" for the practice puppy; the worry labels (short enough
for a two-column grid at 320 px); „Für dich ausgesucht“ / "Wedi’i ddewis i chi" for "Picked for you"; the welcome
back line; and the reminder's wording (one reminder, nothing else).

| Key | English | German | Welsh |
|---|---|---|---|
| `onboarding2.prog.label` | Getting started: 3 quick steps | Los geht’s: 3 kurze Schritte | Dechrau arni: 3 cham cyflym |
| `onboarding2.prog.meet` | Meet | Kennenlernen | Cwrdd |
| `onboarding2.prog.you` | About you | Über dich | Amdanoch chi |
| `onboarding2.prog.first` | First job | Erste Aufgabe | Y dasg gyntaf |
| `onboarding2.prog.step` | Step {n} of 3 · under a minute | Schritt {n} von 3 · unter einer Minute | Cam {n} o 3 · llai na munud |
| `onboarding2.prog.done_step` | {label}, done | {label}, erledigt | {label}, wedi’i wneud |
| `onboarding2.prog.this_step` | {label}, this step | {label}, dieser Schritt | {label}, y cam hwn |
| `onboarding2.course_then` | Then 3 quick steps, under a minute. You can skip any of them. | Danach 3 kurze Schritte, unter einer Minute. Du kannst jeden überspringen. | Yna 3 cham cyflym, llai na munud. Gallwch hepgor unrhyw un ohonyn nhw. |
| `onboarding2.hello.title` | Meet your practice puppy | Lern deinen Übungswelpen kennen | Dewch i gwrdd â’ch ci bach ymarfer |
| `onboarding2.hello.lede` | Tap or stroke your puppy to say hello. | Tippe oder streichle deinen Welpen, um Hallo zu sagen. | Tapiwch neu fwythwch eich ci bach i ddweud helo. |
| `onboarding2.hello.pet` | Say hello to {name} | Sag Hallo zu {name} | Dweud helo wrth {name} |
| `onboarding2.hello.pet_unnamed` | Say hello to your puppy | Sag Hallo zu deinem Welpen | Dweud helo wrth eich ci bach |
| `onboarding2.react.dog1` | {name} wags and leans in for more. | {name} wedelt und will mehr. | Mae {name} yn ysgwyd ei gynffon ac eisiau rhagor. |
| `onboarding2.react.dog2` | {name} sniffs your hand, tail going. | {name} schnuppert an deiner Hand und wedelt. | Mae {name} yn sniffian eich llaw, a’i gynffon yn mynd. |
| `onboarding2.react.dog3` | {name} flops over for a tummy rub. | {name} rollt sich auf den Rücken und will gekrault werden. | Mae {name} yn rholio drosodd am gosi bol. |
| `onboarding2.react.cat1` | {name} purrs and leans into your hand. | {name} schnurrt und schmiegt sich an deine Hand. | Mae {name} yn canu grwndi ac yn pwyso yn erbyn eich llaw. |
| `onboarding2.react.cat2` | {name} gives your fingers a sniff, tail up. | {name} schnuppert an deinen Fingern, den Schwanz hoch. | Mae {name} yn sniffian eich bysedd, a’i gynffon i fyny. |
| `onboarding2.react.cat3` | {name} rubs a cheek against your hand. | {name} reibt die Wange an deiner Hand. | Mae {name} yn rhwbio’i foch yn erbyn eich llaw. |
| `onboarding2.hello.your_puppy` | Your puppy | Dein Welpe | Eich ci bach |
| `onboarding2.hello.name` | Name | Name | Enw |
| `onboarding2.hello.another` | Another name | Anderer Name | Enw arall |
| `onboarding2.hello.name_hint` | Any name you like, or leave it empty. | Jeder Name, der dir gefällt, oder lass das Feld leer. | Unrhyw enw rydych chi’n ei hoffi, neu gadewch e’n wag. |
| `onboarding2.hello.look` | Look | Aussehen | Golwg |
| `onboarding2.hello.next` | Next | Weiter | Nesaf |
| `onboarding2.skip` | Skip the intro | Einführung überspringen | Hepgor y cyflwyniad |
| `onboarding2.you.title` | A bit about you | Ein bisschen über dich | Ychydig amdanoch chi |
| `onboarding2.you.lede` | Two quick taps so we can show you what matters to you first. Both are optional. | Zwei kurze Antworten, damit wir dir zuerst zeigen, was dir wichtig ist. Beide sind freiwillig. | Dau dap cyflym er mwyn i ni ddangos yr hyn sy’n bwysig i chi yn gyntaf. Mae’r ddau yn ddewisol. |
| `onboarding2.you.who` | Who is getting ready? | Wer bereitet sich vor? | Pwy sy’n paratoi? |
| `onboarding2.you.who_me` | Just me | Nur ich | Dim ond fi |
| `onboarding2.you.who_house` | Me and my household | Ich und mein Haushalt | Fi a’m cartref |
| `onboarding2.you.worry` | What are you most unsure about? | Wobei bist du am unsichersten? | Am beth ydych chi fwyaf ansicr? |
| `onboarding2.you.privacy` | This stays with your progress and only changes what we suggest first. You can change it in Me. | Das bleibt bei deinem Fortschritt und ändert nur, was wir dir zuerst vorschlagen. Du kannst es unter „Ich“ ändern. | Mae hyn yn aros gyda’ch cynnydd a dim ond yn newid yr hyn rydyn ni’n ei awgrymu gyntaf. Gallwch ei newid yn Fi. |
| `onboarding2.you.next` | Next | Weiter | Nesaf |
| `onboarding2.you.skip` | Skip this step | Diesen Schritt überspringen | Hepgor y cam hwn |
| `onboarding2.you.save` | Save | Speichern | Cadw |
| `onboarding2.you.cancel` | Cancel | Abbrechen | Canslo |
| `onboarding2.you.saved` | Saved. Your suggestions are updated. | Gespeichert. Deine Vorschläge sind aktualisiert. | Wedi’i gadw. Mae’ch awgrymiadau wedi’u diweddaru. |
| `onboarding2.worry.puppy_toilet` | Toilet training | Stubenreinheit | Hyfforddi i fynd i’r toiled |
| `onboarding2.worry.puppy_nights` | The first nights | Die ersten Nächte | Y nosweithiau cyntaf |
| `onboarding2.worry.puppy_choosing` | Finding a good breeder | Eine gute Zucht finden | Dod o hyd i fridiwr da |
| `onboarding2.worry.puppy_time` | Time and cost | Zeit und Kosten | Amser a chost |
| `onboarding2.worry.puppy_health` | Keeping them safe and well | Sicherheit und Gesundheit | Eu cadw’n ddiogel ac yn iach |
| `onboarding2.worry.puppy_training` | Training and behaviour | Training und Verhalten | Hyfforddi ac ymddygiad |
| `onboarding2.worry.cat_toilet` | Litter training | Katzenklo | Hyfforddi i ddefnyddio’r hambwrdd |
| `onboarding2.worry.cat_nights` | The first days and nights | Die ersten Tage und Nächte | Y dyddiau a’r nosweithiau cyntaf |
| `onboarding2.worry.cat_choosing` | Finding a good breeder or rescue | Eine gute Zucht oder ein gutes Tierheim finden | Dod o hyd i fridiwr neu ganolfan achub dda |
| `onboarding2.worry.cat_time` | Time and cost | Zeit und Kosten | Amser a chost |
| `onboarding2.worry.cat_health` | Keeping them safe and well | Sicherheit und Gesundheit | Eu cadw’n ddiogel ac yn iach |
| `onboarding2.worry.cat_training` | Play, scratching and behaviour | Spielen, Kratzen und Verhalten | Chwarae, crafu ac ymddygiad |
| `onboarding2.worry.rescue_toilet` | Alone time and toilet habits | Alleinbleiben und Stubenreinheit | Bod ar eu pen eu hunain ac arferion toiled |
| `onboarding2.worry.rescue_nights` | Settling in | Das Ankommen | Setlo i mewn |
| `onboarding2.worry.rescue_choosing` | Finding a good rescue | Ein gutes Tierheim finden | Dod o hyd i ganolfan achub dda |
| `onboarding2.worry.rescue_time` | Time and cost | Zeit und Kosten | Amser a chost |
| `onboarding2.worry.rescue_health` | Health and the vet | Gesundheit und Tierarzt | Iechyd a’r milfeddyg |
| `onboarding2.worry.rescue_training` | Trust and behaviour | Vertrauen und Verhalten | Ymddiriedaeth ac ymddygiad |
| `onboarding2.worry.none` | Not sure yet | Weiß ich noch nicht | Ddim yn siŵr eto |
| `onboarding2.next.kicker` | Your next step | Dein nächster Schritt | Eich cam nesaf |
| `onboarding2.next.kicker_back` | Welcome back. Pick up where you left off | Willkommen zurück. Mach da weiter, wo du warst | Croeso nôl. Ewch ymlaen o’r lle roeddech chi |
| `onboarding2.next.stop` | Stop {id} of 10: {title} | Station {id} von 10: {title} | Arhosfan {id} o 10: {title} |
| `onboarding2.next.minutes` | About {n} min | Etwa {n} Min. | Tua {n} munud |
| `onboarding2.next.left` | one: {count} thing left on this stop / other: {count} things left on this stop | one: Noch {count} Sache auf dieser Station / other: Noch {count} Sachen auf dieser Station | zero: {count} peth ar ôl ar yr arhosfan hon / one: {count} peth ar ôl ar yr arhosfan hon / two: {count} beth ar ôl ar yr arhosfan hon / few: {count} pheth ar ôl ar yr arhosfan hon / many: {count} pheth ar ôl ar yr arhosfan hon / other: {count} peth ar ôl ar yr arhosfan hon |
| `onboarding2.next.stops` | {done} of 10 stops done | {done} von 10 Stationen geschafft | {done} o 10 arhosfan wedi’u gwneud |
| `onboarding2.next.start` | Start | Starten | Dechrau |
| `onboarding2.next.carry_on` | Carry on | Weitermachen | Parhau |
| `onboarding2.next.picked` | Picked for you | Für dich ausgesucht | Wedi’i ddewis i chi |
| `onboarding2.next.picked_why` | Because you said: {worry} | Weil du gesagt hast: {worry} | Am i chi ddweud: {worry} |
| `onboarding2.next.house` | Getting ready together? Add the people in your household in Me, so you can share the practice week. | Bereitet ihr euch gemeinsam vor? Füge die Personen in deinem Haushalt unter „Ich“ hinzu, damit ihr die Übungswoche teilen könnt. | Paratoi gyda’ch gilydd? Ychwanegwch y bobl yn eich cartref yn Fi, er mwyn i chi rannu’r wythnos ymarfer. |
| `onboarding2.next.house_go` | Add your household | Haushalt hinzufügen | Ychwanegu’ch cartref |
| `onboarding2.next.tour` | Tip: the tabs at the bottom hold your puppy, the lessons and your progress. Have a look round whenever you like. | Tipp: Unten findest du deinen Welpen, die Lektionen und deinen Fortschritt. Schau dich um, wann immer du magst. | Awgrym: mae’r tabiau ar y gwaelod yn dal eich ci bach, y gwersi a’ch cynnydd. Edrychwch o gwmpas pryd bynnag y mynnwch. |
| `onboarding2.next.got_it` | Got it | Verstanden | Iawn |
| `onboarding2.cel.title` | Stop {id} done! | Station {id} geschafft! | Arhosfan {id} wedi’i gwneud! |
| `onboarding2.cel.next` | Next up: {label} | Als Nächstes: {label} | Nesaf: {label} |
| `onboarding2.cel.ok` | Nice | Super | Gwych |
| `onboarding2.remind.title` | A nudge tomorrow? | Morgen eine kurze Erinnerung? | Hwb bach yfory? |
| `onboarding2.remind.body` | One reminder tomorrow at about this time to carry on with your next step. Nothing else, and you can turn it off in Me. | Eine Erinnerung morgen ungefähr um diese Zeit, mit deinem nächsten Schritt weiterzumachen. Sonst nichts, und du kannst sie unter „Ich“ ausschalten. | Un nodyn atgoffa yfory tua’r amser hwn i fwrw ymlaen â’ch cam nesaf. Dim byd arall, a gallwch ei ddiffodd yn Fi. |
| `onboarding2.remind.yes` | Remind me tomorrow | Morgen erinnern | Atgoffa fi yfory |
| `onboarding2.remind.no` | No thanks | Nein danke | Dim diolch |
| `onboarding2.remind.set` | Done. One reminder tomorrow. | Erledigt. Eine Erinnerung morgen. | Wedi’i wneud. Un nodyn atgoffa yfory. |
| `onboarding2.remind.not_set` | No reminder set. You can switch reminders on in Me any time. | Keine Erinnerung eingestellt. Du kannst Erinnerungen jederzeit unter „Ich“ einschalten. | Dim nodyn atgoffa. Gallwch droi nodiadau atgoffa ymlaen yn Fi unrhyw bryd. |
| `onboarding2.remind.note_title` | Ready for your next step? | Bereit für deinen nächsten Schritt? | Yn barod am eich cam nesaf? |
| `onboarding2.remind.note_body` | {label}. About {n} min. | {label}. Etwa {n} Min. | {label}. Tua {n} munud. |
| `onboarding2.remind.note_body_plain` | {label}. | {label}. | {label}. |
| `onboarding2.tip.learn_title` | Start here | Fang hier an | Dechreuwch yma |
| `onboarding2.tip.learn_body` | Each lesson is a few short cards, something to try and one question. About 2 minutes each. | Jede Lektion hat ein paar kurze Karten, etwas zum Ausprobieren und eine Frage. Jeweils etwa 2 Minuten. | Mae pob gwers yn ychydig o gardiau byr, rhywbeth i’w roi ar waith ac un cwestiwn. Tua 2 funud yr un. |
| `onboarding2.tip.learn_go` | Start lesson 1 | Lektion 1 starten | Dechrau gwers 1 |
| `onboarding2.tip.trial_title` | Your practice puppy lives here | Hier wohnt dein Übungswelpe | Dyma lle mae’ch ci bach ymarfer yn byw |
| `onboarding2.tip.trial_body` | Choose a breed, then look after your puppy for a practice week: meals, toilet trips, play and sleep. Pause whenever you like. | Wähl eine Rasse und kümmere dich dann eine Übungswoche lang um deinen Welpen: Futter, Gassi zum Lösen, Spielen und Schlafen. Pausieren kannst du jederzeit. | Dewiswch frîd, yna gofalwch am eich ci bach am wythnos ymarfer: prydau bwyd, mynd i’r toiled, chwarae a chysgu. Gallwch oedi pryd bynnag y mynnwch. |
| `onboarding2.tip.trial_go_breed` | Choose a breed | Rasse wählen | Dewis brîd |
| `onboarding2.tip.trial_go_start` | Start the practice week | Übungswoche starten | Dechrau’r wythnos ymarfer |
| `onboarding2.tip.me_title` | Your progress lives here | Hier ist dein Fortschritt | Dyma lle mae’ch cynnydd |
| `onboarding2.tip.me_body` | Your stops, badges, plate and settings. Nothing to set up now. | Deine Stationen, Abzeichen, dein Schild und die Einstellungen. Jetzt musst du nichts einrichten. | Eich arosfannau, eich bathodynnau, eich plât a’ch gosodiadau. Does dim byd i’w osod nawr. |
| `onboarding2.tip.me_go` | Back to your next step | Zurück zu deinem nächsten Schritt | Nôl i’ch cam nesaf |
| `onboarding2.tip.dismiss` | Got it | Verstanden | Iawn |
| `onboarding2.me.title` | Getting started | Erste Schritte | Dechrau arni |
| `onboarding2.me.who` | Who is getting ready: {v} | Wer bereitet sich vor: {v} | Pwy sy’n paratoi: {v} |
| `onboarding2.me.worry` | Most unsure about: {v} | Am unsichersten bei: {v} | Fwyaf ansicr am: {v} |
| `onboarding2.me.none` | not answered | nicht beantwortet | heb ateb |
| `onboarding2.me.change` | Change your answers | Antworten ändern | Newid eich atebion |
| `onboarding2.me.tips` | Show the welcome tips again | Willkommenstipps wieder zeigen | Dangos yr awgrymiadau croeso eto |
| `onboarding2.me.tips_done` | The welcome tips will show again on each tab. | Die Willkommenstipps werden auf jedem Tab wieder angezeigt. | Bydd yr awgrymiadau croeso’n dangos eto ar bob tab. |
| `cats.over.onboarding2.hello.title` | Meet your practice kitten | Lern dein Übungskätzchen kennen | Dewch i gwrdd â’ch cath fach ymarfer |
| `cats.over.onboarding2.hello.lede` | Tap or stroke your kitten to say hello. | Tippe oder streichle dein Kätzchen, um Hallo zu sagen. | Tapiwch neu fwythwch eich cath fach i ddweud helo. |
| `cats.over.onboarding2.hello.pet_unnamed` | Say hello to your kitten | Sag Hallo zu deinem Kätzchen | Dweud helo wrth eich cath fach |
| `cats.over.onboarding2.hello.your_puppy` | Your kitten | Dein Kätzchen | Eich cath fach |
| `cats.over.onboarding2.tip.trial_title` | Your practice kitten lives here | Hier wohnt dein Übungskätzchen | Dyma lle mae’ch cath fach ymarfer yn byw |
| `cats.over.onboarding2.tip.trial_body` | Find out which cat suits you, then look after your kitten for a practice week: meals, the litter tray, play and sleep. Pause whenever you like. | Finde heraus, welche Katze zu dir passt, und kümmere dich dann eine Übungswoche lang um dein Kätzchen: Futter, Katzenklo, Spielen und Schlafen. Pausieren kannst du jederzeit. | Darganfyddwch pa gath sy’n addas i chi, yna gofalwch am eich cath fach am wythnos ymarfer: prydau bwyd, yr hambwrdd, chwarae a chysgu. Gallwch oedi pryd bynnag y mynnwch. |
| `cats.over.onboarding2.tip.trial_go_breed` | Which cat suits you? | Welche Katze passt zu dir? | Pa gath sy’n addas i chi? |
| `cats.over.onboarding2.next.tour` (added December 2026: the kitten course's automatic rewording covers English only, so German and Welsh said „Welpen“ / "ci bach" here) | Tip: the tabs at the bottom hold your kitten, the lessons and your progress. Have a look round whenever you like. | Tipp: Unten findest du dein Kätzchen, die Lektionen und deinen Fortschritt. Schau dich um, wann immer du magst. | Awgrym: mae’r tabiau ar y gwaelod yn dal eich cath fach, y gwersi a’ch cynnydd. Edrychwch o gwmpas pryd bynnag y mynnwch. |

## Life events in the puppy simulation (branch `feat/life-events`, `lifeEvents` flag, on as shipped since December 2026, docs/life-events.md; drafts)

New, all **drafts that need native review** (and the vet and behaviourist review of the English first, since the
options, grades and "why" lines may still change):

- `strings-lifeevents.json` (7 keys): the set-up screen's "Life events" list, "Practise", the draft note, and the
  debrief's "Life events today" and "What we learned:".
- `lifeevents/scenarios.json` (106 texts): the five life events' titles, cards, options, "why" lines and "What we
  learned" lines. Text only, laid over the English like `sim/scenarios.json`; two texts are inside effects (the
  `label` of what it may have eaten, shown in the simulation's "It ate something" card as `{hazard}`).
- `strings-sim.json`: `sim.ui.noise.thunder` (Donner, taranau), the scene's caption for the storm.

**Confirm:** "von 9 bis 1 Uhr mittags" (kept as "9 to 1" so the numbers match the English, as the content lint
asks); „Hundepension“ for boarding; „Verhaltensberatung“ for a qualified behaviourist; Welsh "ymddygiadwr" for
behaviourist (as in `glossary-cy.md`) and "papur lapio" for a wrapper; "Digwyddiadau bywyd" for "Life events".

### Three more life events (`lifeEvents2` flag, off; HOLD-FOR-REVIEW)

New, all **drafts that need native review** (after the vet and behaviourist review of the English):
`lifeevents/scenarios2.json` (64 texts each in `de` and `cy`): moving house, a toddler visiting and a first trip in the
car: titles, cards, options, "why" lines and "What we learned". Text only, laid over the English like
`lifeevents/scenarios.json`. **Confirm:** „Umzug“ / "Symud tŷ"; „Kleinkind“ / "plentyn bach" for toddler; „Kinderschutzgitter“ for a baby gate
/ "giât babi"; the restraint wording („gut gesichert in einer befestigten Box“ and its Welsh) and "Sick in the car" signs (drooling, yawning, lip licking) in both languages.

### Two more life events (`lifeEvents3` flag, off; HOLD-FOR-REVIEW)

New, all **drafts that need native review** (after the vet and behaviourist review of the English):
`lifeevents/scenarios3.json` (62 texts each in `de` and `cy`): a holiday and a new baby arriving: titles, cards,
options, "why" lines and "What we learned". Text only, laid over the English like `scenarios2.json`. **Confirm:**
„Hundepension“ / "cytiau cŵn preswyl" for boarding kennels; „Hundesitter“ / "gwarchodwr cŵn"; „Impfungen“ /
"brechiadau"; „Gitter“ (a baby gate) / "giât"; „Babyschale“ / "cadair gario" for a baby carrier; that the questions to
the provider and the vet still read as questions, not rules, and that "never leave a dog and a baby alone together,
even for a moment" („niemals allein zusammen, nicht einmal für einen Moment“ / "peidiwch byth â gadael ... hyd yn oed
am eiliad") is as firm as the English.

### The weekend challenge (`weekendChallenge` flag, off; docs/weekend-challenge.md)

New, **drafts that need native review**: `strings-challenge.json` (43 keys): the challenge screen, the code box, days
(Samstag, Sonntag / Dydd Sadwrn, Dydd Sul), the result, Share and its messages, and the share text
(`challenge.share_text`, with `{brand}`, `{code}` and `{verdict}`; the verdict comes from the simulation's own
translated grade bands). **Confirm:** „Challenge“ (kept as the common loan word) or „Herausforderung“; Welsh "her" for
challenge; that the share text reads naturally with each verdict in place, since the verdict is inserted as is.

### Every screen size (`wideLayouts` flag, December 2026)

New wording for the tablet and computer layouts behind the `wideLayouts` flag (on as shipped; `docs/devices.md`), in
`strings-devices.json`: the side panel's headings, the list of the game's keyboard shortcuts, and onboarding2's tip
when the tabs are a rail on the left. All German and Welsh texts are **drafts that need native review**; German uses
du, Welsh uses chi, as the rest of the app. Key names follow each language's keyboards: German „Leertaste“, „Strg+Z“;
Welsh "Bylchwr". None of these texts gives health, behaviour, money or legal advice.

**Confirm** in particular: the key names (German keyboards print „Strg“, not "Ctrl"; Welsh users mostly have English
keyboards, so "Ctrl" is kept there); „Dein nächster Halt“ / "Eich arhosfan nesaf" (it matches the Road's "stop"); and
the tip that the tabs are on the left, which must say the same as `onboarding2.next.tour` but for the left.

| Key | English | German | Welsh |
|---|---|---|---|
| `devices.side.label` | Your next stop | Dein nächster Halt | Eich arhosfan nesaf |
| `devices.side.open` | Open this stop | Diesen Halt öffnen | Agor yr arhosfan hon |
| `devices.lessons.label` | Lessons | Lektionen | Gwersi |
| `devices.keys.title` | Keyboard shortcuts | Tastenkürzel | Llwybrau byr bysellfwrdd |
| `devices.keys.intro` | These keys work while the game is on screen, as long as you are not typing in a box. Each one is also a button. | Diese Tasten funktionieren, solange das Spiel zu sehen ist und du nicht in ein Feld tippst. Jede gibt es auch als Schaltfläche. | Mae'r bysellau hyn yn gweithio tra bo'r gêm ar y sgrin, cyn belled nad ydych chi'n teipio mewn blwch. Mae botwm ar gyfer pob un hefyd. |
| `devices.keys.off` | Letter keys are off. Escape, Ctrl+Z and the arrow keys still work. | Die Buchstabentasten sind aus. Esc, Strg+Z und die Pfeiltasten funktionieren weiter. | Mae'r bysellau llythrennau wedi'u diffodd. Mae Esc, Ctrl+Z a'r bysellau saeth yn dal i weithio. |
| `devices.keys.setting` | Letter keys can get in the way of speech input or a screen reader. Switch them off here, or make them need Alt+Shift: | Buchstabentasten können bei Spracheingabe oder einem Screenreader stören. Schalte sie hier aus oder lass sie nur mit Alt+Umschalt wirken: | Gall bysellau llythrennau amharu ar fewnbwn llais neu ddarllenydd sgrin. Diffoddwch nhw yma, neu gwnewch iddyn nhw fod angen Alt+Shift: |
| `devices.keys.space` | Space | Leertaste | Bylchwr |
| `devices.keys.escape` | Esc | Esc | Esc |
| `devices.keys.undo_key` | Ctrl+Z (⌘Z on a Mac) | Strg+Z (⌘Z auf dem Mac) | Ctrl+Z (⌘Z ar Mac) |
| `devices.keys.arrows` | Up and down arrows | Pfeiltasten nach oben und unten | Saethau i fyny ac i lawr |
| `devices.keys.pup` | Go to the puppy and hear how it is | Zum Welpen gehen und hören, wie es ihm geht | Mynd at y ci bach a chlywed sut mae e |
| `devices.keys.undo` | Undo the last thing you did | Das Letzte rückgängig machen | Dadwneud y peth olaf a wnaethoch |
| `devices.keys.training` | While training | Beim Training | Wrth hyfforddi |
| `devices.keys.walk` | On a walk | Beim Spaziergang | Ar dro |
| `devices.keys.night` | at night: {what} | nachts: {what} | yn y nos: {what} |
| `devices.ob2.tour_rail` | Tip: the tabs on the left hold your puppy, the lessons and your progress. Have a look round whenever you like. | Tipp: Links findest du deinen Welpen, die Lektionen und deinen Fortschritt. Schau dich um, wann immer du magst. | Awgrym: mae’r tabiau ar y chwith yn dal eich ci bach, y gwersi a’ch cynnydd. Edrychwch o gwmpas pryd bynnag y mynnwch. |

### The game's bigger room (`bigRoom` flag, December 2026)

New wording for the game's bigger room on tablets and computers behind the `bigRoom` flag (off as shipped;
`docs/bigroom.md`), in `strings-bigroom.json`: the name of the room shown beside yours and the line that shows a
control's key as you point at it or move to it. All German and Welsh texts are **drafts that need native review**;
German uses du, Welsh uses chi, as the rest of the app. The key names repeat those of `strings-devices.json` (German
„Leertaste“, „Strg+Z“; Welsh "Bylchwr"). The room's "Go to the..." button reuses `sim.ui.room_button`. None of these
texts gives health, behaviour, money or legal advice.

**Confirm** in particular: „Taste {key}: {what}“ / "Bysell {key}: {what}" (a control's name follows the colon, for
example „Taste O: Nach draußen bringen“); „{room}, nebenan“ / "{room}, drws nesaf" (the room's name comes first, with
its capital: „Wohnzimmer, nebenan“).

| Key | English | German | Welsh |
|---|---|---|---|
| `bigroom.next_door` | {room}, next door | {room}, nebenan | {room}, drws nesaf |
| `bigroom.keytip` | Key {key}: {what} | Taste {key}: {what} | Bysell {key}: {what} |
| `bigroom.keytip_idle` | Point at a button, or move to it with Tab, to see its key. | Zeig auf eine Schaltfläche oder geh mit der Tabulatortaste hin, um ihre Taste zu sehen. | Pwyntiwch at fotwm, neu symudwch ato gyda Tab, i weld ei fysell. |
| `bigroom.key.space` | Space | Leertaste | Bylchwr |
| `bigroom.key.escape` | Esc | Esc | Esc |
| `bigroom.key.undo` | Ctrl+Z (⌘Z on a Mac) | Strg+Z (⌘Z auf dem Mac) | Ctrl+Z (⌘Z ar Mac) |
| `bigroom.key.arrows` | Up and down arrows | Pfeiltasten nach oben und unten | Saethau i fyny ac i lawr |
| `bigroom.pup` | Go to the puppy and hear how it is | Zum Welpen gehen und hören, wie es ihm geht | Mynd at y ci bach a chlywed sut mae e |

### Progress between devices (`deviceSync` flag, January 2027)

Two toasts for progress that follows a person between phone, tablet and computer while each is open, behind the
`deviceSync` flag (off as shipped; `docs/device-sync.md`), in `strings-devicesync.json`. All German and Welsh texts
are **drafts that need native review**; German uses du, Welsh uses chi, as the rest of the app. "Progress"
(„Fortschritt“, "cynnydd") and "device" („Gerät“, "dyfais") as on the account screen. None of these texts gives
health, behaviour, money or legal advice.

**Confirm** in particular that "so nothing is lost" („damit nichts verloren geht“ / "felly does dim yn cael ei golli")
reads as reassurance, not as a warning.

| Key | English | German | Welsh |
|---|---|---|---|
| `devicesync.took_in` | Progress from your other device is shown here too. | Der Fortschritt von deinem anderen Gerät wird jetzt auch hier angezeigt. | Mae’r cynnydd o’ch dyfais arall i’w weld yma hefyd. |
| `devicesync.merged` | Progress from your other device was added here, so nothing is lost. | Der Fortschritt von deinem anderen Gerät wurde hier hinzugefügt, damit nichts verloren geht. | Mae’r cynnydd o’ch dyfais arall wedi’i ychwanegu yma, felly does dim yn cael ei golli. |

## Every gap checked, and a checker so they cannot grow (branch `feat/i18n-gaps`, December 2026)

A plain key-by-key comparison of `content/en/` with `content/de/` and `content/cy/` lists thousands of "missing"
keys. Checked one by one, almost all of them are not text at all, and the rest are either on purpose or were the public
website's wording, now drafted.

**How to run the check.** `npm run i18n:gaps` (`scripts/i18n-gaps.mjs`) lists, per language and file, every English
text that German or Welsh does not have (no value, or an empty one), less the ones in `docs/i18n/gaps-allowlist.json`,
which gives the reason for each. It fails on any other missing text, and on an allow-list entry that no longer matches
one (take it out). `--all` also lists the allowed ones with their reasons; `--json` gives the result as JSON. What
counts as a text is the translation memory's rule (`scripts/tm.mjs`, `docs/langs.md`). It runs in CI (the content review
step of `tests.yml`) with `tests/i18n-gaps.test.mjs`, which also checks the checker on a throwaway content folder.

When it fails: translate the new text in `content/de/` and `content/cy/` as a draft (glossaries:
`glossary-de.md`, `glossary-cy.md`), or, only if it is data, a developer note or UK-only on purpose, add an entry to the
allow-list with the reason. Then `node scripts/tm.mjs record` (or record just the new keys) so the translation memory
knows what the translation was made from.

**Result.** Before: 230 missing texts in each language (218 `site.json`, 11 `prices.json`, 1 `lifecycle.json`). After:
0 missing; 12 in each language missing on purpose (below).

### Filled now: the public website's wording (`site.json`, 218 texts in each language)

Every item of `content/de/site.json` and `content/cy/site.json` is new: **all 218 are machine-assisted drafts** for the
native-speaker reviewer (`status: "draft"`, empty reviewer; the file's `about` says so too). They are in the review
packs' `site` area (`npm run review:export -- --locale de` or `--locale cy`), which also asks the lawyer, as for the
English: the site is advertising copy, checked against the UK CAP Code, and German advertising law is not the same
(`glossary-de.md`, "Public website"). Health and behaviour claims in it ("No vet endorses", the health note) follow the
English word for word and get the vet and behaviourist through the review plan's keywords, as the English does.

Since January 2027 `scripts/site-pages.mjs` writes the German and Welsh pages (`www/site/de/`, `www/site/cy/`;
`docs/sitelangs.md`), hidden while the `siteLangs` flag is off (not linked, noindex, out of the sitemap) and with a
"Draft translation, not yet reviewed" notice until `site-settings.json` marks the language reviewed. 16 more items were
added to all three files then (234 in each): the notice (`lang-draft`, `lang-draft-more`), the languages line and label
(`foot-languages-on`, `lang-nav-label`), the tagline in German and Welsh (`tagline`: „Erst mit dem Hund leben, dann den
Hund holen.“, "Byw gyda’r ci cyn i chi gael y ci."; **confirm**, it is advertising copy) and the partner plans' names
and note (`plan-name-*`, `plan-about-*`, `plans-note`: the Welsh copied from `strings-partners.json`, the German new,
as the portal's German is left out on purpose). All drafts. Placeholders (`{brand}`, `{price}`,
`{lessons}`...) and links (`[text](page)`, the page names unchanged) are the English's; there are no figures of
their own (the site test's rule). `tests/structure.js` (`NOT_YET`), `tests/cy.js` (`EN_ONLY`) and the content lint
no longer treat `site.json` as English-only. The 218 translations are recorded in `tm-baseline.json`.

**Confirm**, German: „Kurs für angehende Hundehalter:innen“ (learner-owner course); „Tierschutz und Zucht“ (menu) and
„Tierschutzvereine und Züchter:innen“ (rescues and breeders); „Vorkontrolle“ (home-check visit); „Adoptionsmappe“
(adoption pack); „Tarif“ for a partner plan beside „Monatsabo“ for the learner's plan; „Hilfe und Kontakt“ for the
Support link; „Unsere Unterstützer:innen“; `foot-languages` (says German and Welsh versions will follow).
Welsh: "Cwrs i berchnogion sy’n dysgu"; "ci bach rhithwir"; "Cymorth" (Help) and "Tudalen gymorth" (Support);
"Misol" as the plan's name; the singular noun after a number placeholder ("{lessons} gwers fer", "{days} diwrnod
allweddol", "{breeds} brîd"); `foot-languages`.

### Missing on purpose (`docs/i18n/gaps-allowlist.json`)

| Texts | Both languages | Why |
|---|---|---|
| `prices.json` `billing.note`, `gifts.note`, `items[*].note` | 7 | Developer notes about pricing, VAT and the owner's decisions, never shown. `prices.json` is data: prices, currencies and notes always come from the English; the translations hold only the market names. |
| `prices.json` `items[*].country` | 4 | ISO country codes (GB, DE, AT, CH), not words. |
| `lifecycle.json` `countdown.device.days` | 1 | "7 1 0", the days a device reminder fires: data that looks like text. A copy would override the English if the days change. |

### Never text, so never a gap (the allow-list's `excluded`)

- **Data fields in translated items** (ids, `kind`, `pose`, `mood`, `card`, `skill`, `answer`, `points`, numbers,
  true/false: `features/langs/text.js` `NOT_TEXT`). `core/content.js` `overlay` lays a translation over the English
  item by item, so a field the translation leaves out comes from the English. These are all of the "missing" keys a
  plain comparison finds in `lessons.json`, `cat-lessons.json`, `games2.json`, `game-*.json`, `cat-game-*.json`,
  `check-questions.json`, `cat-check-questions.json`, `question-bank.json`, `cat-question-bank.json`, `hazards.json`,
  `cat-hazards.json`, `reading-clips.json`, `cat-reading-clips.json`, `cat-games.json`, `lifecycle.json` (apart from the
  one above) and `prices.json` (the amounts).
- **The partner, council and examiner portal** (`portal.*` in `strings-partners.json`, `strings-partners2.json`,
  `strings-council.json`: 215, 245 and 82 keys): the portal loads English only. German leaves them out; Welsh has the
  English copied, on purpose (`welsh.md`).
- **The simulations' numbers and rules** (`sim/` and `kitsim/` files with no text: ages, breeds-traits, learning, needs,
  scenarios, sources, species, tuning, world) and **developer notes** (`note`, `about`, `sources` in `sim/`, `kitsim/`,
  `lifeevents/`): the same in every language; `tests/structure.js` fails if a translation copies a number or a rule.
- **UK-only content stays translated, not removed**: where the existing translations already carry UK content (the UK
  places' rules, the UK directory and councils in the app, UK sources) it is translated and named as UK, as before
  (`glossary-de.md`, "Left in English"). `www/data/local-links.json` (UK and Irish registers) is not in `content/` and
  stays UK only.

## The privacy notice's data items (January 2027)

`tests/lib/privacy-items.json` names each kind of personal data the app collects, with when it applies, in English,
German (du) and Welsh (chi). The English is the "At a glance" table in `www/privacy.html`. The German and Welsh
labels are **drafts** for a native speaker and a lawyer: they are the terms a German or Welsh privacy notice would
use. There is no German or Welsh privacy notice yet (the German and Welsh app and website link to the English one;
legal review list P180 (d)). When one is written, set `notices.de` or `notices.cy` in that file and
`tests/pages.js` checks that every label and "when" appears in it.
