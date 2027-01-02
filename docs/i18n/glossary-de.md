# German: glossary and style (de, de-AT, de-CH)

The German version (`www/content/de/`) is for people in Lower Saxony, Bremen, the rest of Germany, Austria and
Canton Zurich. Everything in it is a **draft**: every content item has `status: "draft"` and an empty reviewer.
It needs a native speaker for all of it, and the vet, behaviourist and lawyer reviews the English needed
(`docs/content-review.md`, `--locale de`). The decisions below are proposals. **Confirm the ones marked [confirm] with
Ross and the native-speaker reviewer** before launch. Anything that needs legal advice is listed at the end.

German stays off until `flags.locales` in `www/config.js` lists `"de"`. `tests/de.js` switches it on for the test only.

## Tone

- **du**, lowercase (du, dein, dich), as most apps for consumers do. [confirm] The alternative is Sie, which would suit a
  more official product. Switching later is a full rewrite of every sentence.
- Short sentences, everyday words, the imperative for actions: „Tipp auf die Tür.“, „Schließ den Probelauf ab.“
- Plain words before technical ones. Pipi (not Urin), Missgeschick for an accident indoors, Leckerli for a treat.
- German quotation marks „…“ and the typographic apostrophe; numbers, money and dates come from `Intl` (see below),
  never typed into wording.
- The puppy is „der Welpe“ and „er“ when it has no name. Once named, the name is used.

## People: gender-inclusive wording

One approach throughout, in this order:
1. **Neutral wording** where it reads naturally: Tierarztpraxis (not Tierarzt), Fachperson für Tierverhalten,
   die verkaufende Person, alle, die mitmachen.
2. **Both forms** when one person is meant and the sentence needs a person: „eine Tierärztin oder ein Tierarzt“.
3. **Colon** (Doppelpunkt) for group and role nouns where 1 and 2 would be clumsy: Halter:in, Halter:innen,
   Züchter:in, Organisator:innen. The colon is read by screen readers as a short pause, which is why it was
   chosen over the asterisk (Gendersternchen).

[confirm] The colon is not part of official German spelling (Rat für deutsche Rechtschreibung), and some readers dislike
it. If Ross prefers, step 3 can be replaced by step 2 everywhere (longer) or by neutral rewording only. Some Länder
do not allow gender characters in schools and administration. That does not bind a private app, but it is a brand
decision.

## The L-plate and P-plate

German drivers have no L-plate or P-plate. Austrian learner drivers have an „L“ plate (L-Tafel) and Swiss ones a
blue „L“, so the L is familiar in two of the three countries; the P is not familiar anywhere.

- The mark stays as it is (brand). In words: **L-Schild** and **P-Schild**.
- Me explains it once: „L steht für Lernen, P für „Prüfung bestanden“.“ (not „Probezeit“, which sounds like
  „Probelauf“, the trial).
- The status under the logo, „Learner owner“, is **„In Ausbildung“**; passed is **„Bestanden“**.
- [confirm] If the plates do not land in testing, a German-only alternative is a stamp or badge („Geprüft“).

## The test and certificates: words to use and avoid

- **Sachkundenachweis** is the statutory proof of knowledge (for example under the Niedersächsisches Hundegesetz).
  It is used only for that. The app's test is never called a Sachkundeprüfung, and the certificate says it
  „ersetzt keinen gesetzlich vorgeschriebenen Sachkundenachweis“.
- **Hundeführerschein is not used anywhere.** [confirm: legal] it is the name of existing schemes (VDH-Hundeführerschein,
  BHV), the official Wiener Hundeführschein in Vienna is required for some dogs, and the word is used loosely for the
  Sachkundenachweis. Check marks and rights before using it, even in marketing.
- The app's test is „der Test“ with three parts: **Theoriefragen**, **Gefahren erkennen**, **Deinen Hund lesen**.
  It is described as „nach dem Vorbild der Theorieprüfung beim Führerschein“ (modelled on, not equal to).
- **Zertifikat** for the app's certificate; **Vorbereitungsbericht** for the prepared buyer record;
  **Käuferprofil** for the buyer profile.
- **Halter:in** (Hundehalter:in) for the owner. Not Besitzer:in or Eigentümer:in: in German law the Halter is the
  person responsible and liable for the dog (§ 833 BGB), which is what the course is about.

## Terms

| English | German | Notes |
|---|---|---|
| Pawprentice (product) | Pawprentice | brand name, not translated |
| Learner owner | In Ausbildung | status chip |
| L-plate / P-plate | L-Schild / P-Schild | see above |
| Road, Puppy, Learn, Me (tabs) | Weg, Welpe, Lernen, Ich | |
| road stop | Station, Stationen | „Station 7: Das Recht, wo du wohnst“ |
| Next step | Nächster Schritt | |
| quick trial / live trial | Schnell-Probelauf / Live-Probelauf | „Probelauf“ alone for either |
| lesson, card | Lektion, Karte | |
| Through your puppy's eyes | Mit den Augen deines Welpen | |
| Spot the hazards / reading your dog | Gefahren erkennen / Deinen Hund lesen | |
| practice questions | Übungsfragen | |
| badge, skill, skill board | Abzeichen, Fähigkeit, Fähigkeiten | Bronze, Silber, Gold |
| streak | Serie | „5-Tage-Serie“ |
| points, pts | Punkte, Pkt. | |
| puppy minute (daily) | Welpen-Minute | |
| Puppy prep circles | Welpen-Treffs | |
| Local help | Hilfe vor Ort | |
| breed matcher | Rassen-Check | |
| certificate / buyer record / buyer profile | Zertifikat / Vorbereitungsbericht / Käuferprofil | |
| Learner pass / Household pass | Lernpass / Haushaltspass | Kickstarter rewards and older text only, since December 2026. |
| Monthly plan / Monthly plan + second person (payments, December 2026) | Monatsabo / Monatsabo + zweite Person | Draft, **needs native review**: „{price} im Monat“, „+{price} im Monat für eine zweite Person“, „Jederzeit kündbar“, the subscription waiver (`waiver_uk`, `waiver_eu`, `cancel_right_*`) and „Abo verwalten“ in `strings-payments.json`; also `strings-referrals.json` gift wording and the pilot survey's E8 and E9, and E10's two plan options (legal item P142). |
| Restore purchases | Käufe wiederherstellen | |
| Withdraw from contract | Vertrag hier widerrufen | [confirm: legal], see below |
| Confirm withdrawal here (the withdrawal function's second step) | Widerruf bestätigen | [confirm: legal] The German wording of Art. 11a's labels (Directive (EU) 2023/2673, as transposed in the BGB) must be checked by a German lawyer against the transposed text; `strings-withdrawal.json`, `docs/withdrawal.md`, P173 |
| vet, vet practice | Tierärztin oder Tierarzt, Tierarztpraxis | |
| behaviourist | Fachperson für Tierverhalten; Tierärztin/Tierarzt mit Zusatzbezeichnung Verhaltenstherapie | |
| breeder, seller | Züchter:in, verkaufende Person | |
| wee, toilet training, accident | Pipi, Stubenreinheit, Missgeschick | Pipi-Runde, Pipi-Pause |
| crate, bed, bowl, lead, treat | Box, Körbchen (Korb on the small room labels), Napf, Leine, Leckerli | |
| walk | Gassi, Spaziergang | |
| marker word "Yes!" | „Yes!“ | [confirm] kept in English, as many German trainers do; „Top!“ or „Fein!“ are alternatives |
| dog tax | Hundesteuer (DE); Hundeabgabe (AT, CH) | both named where it comes up |
| organiser code of conduct | Verhaltensregeln für Organisator:innen | [confirm: legal], see below |
| kitten, cat | Kätzchen (das, es), Katze | [confirm] „Kätzchen“ throughout the kitten course; „Kitten“ is common in German cat circles and shorter |
| litter tray, litter, scoop | Katzenklo (Klo on small labels), Katzenstreu, Streuschaufel | |
| scratching post, wand toy, hiding box, carrier | Kratzbaum, Katzenangel, Versteckbox, Transportbox | |
| slow blink, tail up, ears flat, puffed tail, tail lashing | langsames Blinzeln, Schwanz hoch, Ohren angelegt, aufgeplusterter Schwanz, Schwanz schlägt | |
| zoomies (at night) | nächtliches Toben, „eine Nacht mit wildem Toben“ | [confirm] „Zoomies“ is understood by some owners |
| kitten farm / dealer | Katzenvermehrung, Vermehrer und Händler | as Welpenfabrik / Welpenhandel for puppies |
| home profile (kitten record) | Wohnprofil | the puppy record's Käuferprofil is about the buyer; this one is about the home |
| safe room | ruhiger Rückzugsraum | |
| key day (simulation) | Schlüsseltag | the days of the simulation played in full |
| careful carer (simulation benchmark) | umsichtige Betreuungsperson | gender-neutral; result lines say „so gut wie eine umsichtige Betreuungsperson“ |
| What if? (simulation replay) | „Was wäre, wenn?“ | |
| pet insurance, excess, co-payment, pre-existing condition | Tierversicherung, Selbstbeteiligung, Eigenanteil, Vorerkrankung | insurer guide; [confirm: legal] |
| Financial Conduct Authority | Financial Conduct Authority (britische Finanzaufsicht) | UK register, named as UK |

## Austria and Switzerland

**What the app does now.** Numbers, money and dates follow where the person lives (Me, „Wo du wohnst“), not just
the language: `setPlace()` in `core/i18n.js` uses de-DE for German places, de-AT for Austria and de-CH (with CHF)
for Swiss cantons, and sets `<html lang>` to `de`, `de-AT` or `de-CH`. So Austrian dates say „Jänner“, Swiss
amounts read „CHF 1’234.50“, and the monthly plan price comes from `prices.json` (one US-dollar price since December 2026: 6,99 $, $ 6,99, $ 6.99).

**What it does not do.** `core/content.js` has one fallback, locale to English. There is no chain de-CH → de → en,
so there are no Austrian or Swiss wording overrides. Differences that matter, for when one is added:
- **Swiss spelling: ss for ß** (108 places in 18 files: muss, draußen, heiß, Größe, Straße...). This one is
  mechanical and safe to automate.
- **Money in wording.** Prices written into text (matcher budget bands, trial events, some lesson cards) are in €,
  so Swiss users see € in sentences while the computed figures beside them show CHF. Costs computed in the quick
  trial are the UK figures shown in the local currency, not converted.
- **Words**: Hundeabgabe (handled in the text), L-Tafel (AT), Robidog or Gackerlsackerl for poo bags (the text
  avoids the word), Jänner (only through Intl dates).
- Overrides now exist behind the `regionalGerman` flag (off): `regional-german.json` applies the Swiss ss and
  quotes and the Austrian Jänner to the de wording and content for Swiss and Austrian places, and can replace whole
  wording keys per variant. The conventions and how to review them: `docs/i18n/regional-german.md`. Until the flag
  is on, the Swiss and Austrian reviewers should read the de text with these points in mind.
- New drafts for the native speaker: `strings-langs.json` (the variant note, the reload offer) and the German
  translation of the US edition's extra rules (`us-edition.json` items, `docs/i18n/us-edition.md`). Missing and stale
  translations: `node scripts/tm.mjs report --locale de` (`docs/langs.md`).

## Localisation choices in the content (for the reviewers)

The English is written for the UK. The German keeps facts that are only true in the UK, and says so, rather than
silently changing them:
- UK law, organisations and figures are framed as UK („in Großbritannien“; the law block of the question bank is
  titled „Das Recht (Großbritannien)“). The rules for Lower Saxony, Bremen, Berlin, North Rhine-Westphalia, Austria
  and the Swiss cantons are in `places.json` (translated from the English, which already covers them).
- Replaced or generalised where a UK body would mean nothing: RCVS and ABTC become Tierärztekammer, the § 11 TierSchG
  permit and the Zusatzbezeichnung Verhaltenstherapie; NHS becomes „keine gesetzliche Krankenversicherung für
  Tiere“; Action Fraud becomes „Das rät auch die Polizei“; The Puppy Contract becomes a written contract and
  checklist; lesson 1's English tenancy rules are general; lesson 1's money card adds Hundesteuer or Hundeabgabe and
  liability insurance; lesson 4 adds the duty of care in the Tierschutzgesetz.
- Kept in £ with their UK source: lifetime and yearly cost figures (PDSA, Battersea, BVA) and UK fines. [confirm] Replace
  with German, Austrian and Swiss sources before launch.
- Names of sample puppies and people are German (Keks, Krümel, Mila, Balu, Lotte, Pfeffer, Fips, Nala, Emil, Toffee).
- Staffordshire Bull Terrier (breeds): a warning was added that it is on import bans or breed lists in Germany,
  several Länder and Canton Zurich. [confirm: legal and vet] verify per place.

## Translated later (draft, like the rest)

These were English at first and are now German, all `draft` for the native speaker:
- **The kitten course** (`cat-*.json`, 17 files, and `strings-cats.json`, behind the `cats` flag). UK law, bodies
  and figures stay labelled as UK, as in the puppy course („Zahlen aus Großbritannien“, „Das Recht
  (Großbritannien)“, organisations named with „britische …“). Sample kitten names are German (Miso, Pünktchen,
  Luna, Toffee, Olive, Pfeffer, Keks, Mango, Flecki, Wilma).
- **Kitten mode, outside the kitten course:** screens shared with the puppy course (the tab name, Me, share card,
  daily minute, „Kätzchen-Gedächtnis“, certificate steps, household, live households, Ask, insurer) have German
  `cats.over.<key>` entries in `strings-cats.json` (draft, neuter: „das Kätzchen“, „dein Kätzchen“, „es“), so they say
  „Kätzchen“ in kitten mode; `tests/de.js` fails if a shared screen says „Welpe“. Still dog-only in kitten mode:
  the local links (`local.json` is content, with no kitten version) and the dog breeds in Match.
- **The insurer hand-off** (`insurer.json`, `strings-insurer.json`, behind the `insurer` flag). Translated, but
  **keep `insurer` off for German**: its partner insurers are UK only, the offer refers to the FCA register and UK
  postcode districts, and introducing insurance in Germany, Austria or Switzerland needs its own legal check
  (insurance mediation rules in each country). The cover types are UK product types, translated descriptively.
- **The puppy simulation** (`strings-sim.json`, and `content/de/sim/` for the wording in the sim's data: cards,
  options, hazards, rooms, body language, debriefs, result lines). The sim data files themselves stay English;
  `content/de/sim/<file>.json` holds only their text fields, laid over the English when the simulation loads
  (`features/sim/data.js`, `localiseSimData`), so a translation cannot change how the puppy behaves.
- **Store readiness** (`strings-store.json`: the AI helper consent screen and "Report this answer"), **live
  households** (`strings-live.json`), **usage statistics consent** (`strings-analytics.json`) and the **kitten live
  trial** (`strings-kitten-live.json`). The two consent texts need the lawyer's German review before `aiConsent` or
  analytics are switched on for German, because they are the record of what people agreed to.
- **Kickstarter backer rewards** (`strings-backers.json`, behind the `backers` flag): redeeming a backer code, the
  founding-backer badge („Gründungsunterstützer“), the credits („Abspann“) and the founding backers' vote. The
  campaign's reward names stay recognisable from Kickstarter (English there), so the German tier names are
  descriptive; „Founding household“ is quoted in English once, as backers saw it.
- **The pilot kit** (`strings-pilot.json`, behind the `pilot` flag): „Feedback senden“, Pilot-Codes and the pilot
  card in „Ich“. „Pilotgruppe“ for a cohort, „Feedback“ (also plural „Feedbacks“, colloquial: check) for feedback.
- **The "Puppy's here" companion** (`strings-companion.json`, `companion.json`, behind the `companion` flag):
  „Begleiter“ for the companion, „Protokolle“ for the logs, „Sozialisierungs-Checkliste“, „Geschäft“ and
  „Missgeschick“ for toilet trips and accidents, „Pipi“ and „Häufchen“ on the toilet buttons, „Übersicht für die
  Tierarztpraxis“ for the vet summary, „Kratzpfosten“, „Katzenklo“. Counts in the patterns are labels
  („Missgeschicke: 2“). The English is itself a draft waiting for the vet (`docs/companion.md`). [confirm]
- **Seasons and weekly challenges** (`strings-seasons.json`, `seasons.json`, behind the `seasons` flag): „Diese Woche“,
  „Wöchentliche Aufgaben“, „Aufgaben-Serie“ (paused, never lost: „pausiert, nicht verloren“), „Schnellcheck“,
  „Sticker“, „Feuerwerkszeit“, „Gefahren an Weihnachten“, „Sommerhitze“. German-speaking learners see only the
  universal events (Christmas, Silvester fireworks, summer heat), never Bonfire Night (`docs/seasons.md`), so the
  German fireworks text is about Silvester. The health tips are drafts waiting for the vet. [confirm]

- **Accessibility wording** (`strings-a11y.json`): „Ohne Zeitlimit“ (the No time limit speed), „Nächster Moment“,
  „Noch {count} Sekunden“ (read out in the hazard room), „Hilfe und Meldungen“ for Support and reporting [confirm:
  the link goes to the English support page], the simulation's „Buchstabentasten“ setting (An, Mit Alt+Umschalt, Aus;
  „Umschalt“ as printed on German keyboards, as „Strg“ is used elsewhere) and „Abschrift: {title}“ for a video's
  transcript link, as „Abschrift“ is for episodes.
- **Adaptive learning** (`strings-adaptive.json`, behind the `adaptive` flag): „Dein Lernstand“ (Your learning), the
  bands „Noch zu wenige Antworten“, „Am Anfang“, „Auf gutem Weg“, „Sicher“, „Sehr sicher“, „Warum? Lektion {n}: {title}“
  for the link from a mistake to its card, and the simulation's own difficulty names (Sanft, Realistisch,
  Schlüsseltage) in the suggestion. Draft like everything else.
- **The realistic kitten trial** (`strings-kitsim.json` and `content/de/kitsim/`, behind the `kitSim` flag, off;
  `docs/kitten-sim.md`): the puppy simulation's engine with the kitten's data. „Realistischer Kätzchen-Probelauf“
  (Probelauf as in the kitten course), „Schlüsseltag“ as for the puppy, „umsichtige Betreuungsperson“ for the careful
  carer, „Rückzugsraum“ for the safe room (as in `cat-*.json`) and „Kätzchenzimmer“ for its room in the scenes,
  „Katzenklo“/„Klo“, „Kratzbaum“, „Katzenangel“, „Versteckbox“, „Transportbox“, „Zoomies“ kept (common among German
  cat owners; [confirm] or „wilde fünf Minuten“), „Malheur“ for an accident, „Kätzchensicher machen“ for
  kitten-proofing, „Grundimmunisierung“ for the first vaccination course, „Kastration“ for neutering. Rooms are
  labels („Raum: Küche“), as in the puppy simulation, so no article has to agree. The microchip card keeps the
  English law (England, 10 June 2024) and asks the reader to check where they live; German, Austrian and Swiss cat
  rules are in the kitten course's law content, not here. Neuter „es“ for the kitten throughout. Draft like the
  English, which itself waits for the vet and behaviourist. [confirm]

- **Server-side marking** (`strings-marking.json`, behind the `serverMarking` flag): the notes on the Test screen,
  „Muss noch online bestätigt werden“ on the certificate, and the server's error messages (`cloud.error.*`).
  „auswerten“ for marking, „Prüfcode“ for the check code, as elsewhere.
- **Replay and coaching** (`strings-replay.json`, behind the `replay` flag; `docs/replay.md`): „Den Tag noch einmal
  ansehen“, „Wiederholung“ for the replay, „umsichtige Betreuungsperson“ for the careful carer (feminine: „sie“), as in
  `strings-sim.json`, „Moment“ for a moment of the day, the tips as „… beim nächsten Mal …“, and Pos1 and Ende for the
  Home and End keys, as printed on German keyboards. [confirm] Draft like everything else.

- **The adult rescue dog course** (`rescue-*.json`, 13 files, and `strings-rescue.json`, behind the `rescue`
  flag; `docs/rescue-track.md`). All draft:
  - The course name is „Einen erwachsenen Hund aus dem Tierschutz adoptieren“ (certificate, under „Kurs“), and the
    course choice is „Ein erwachsener Hund aus dem Tierschutz“.
  - „Tierschutzorganisation“ is used for a rescue, and „Tierheim“ only for a shelter building. „Pflegestelle“ is a
    foster home.
  - „Schutzgebühr“ is the adoption fee, „Schutzvertrag“ the adoption contract, and „Vorkontrolle“ the home check.
  - „Dekompression“ is used for the settling-in period, with „3-3-3-Faustregel“ for the rule of thumb, as German
    rescues say it.
  - „Verhaltensfachkraft“ is a qualified behaviourist, with „Verhaltensberatung“ for the help. UK bodies (ADCH,
    ABTC, APBC) keep their English names, labelled as British.
  - The trial's event costs use €, copied from the German `trial-events.json`.
  - Shared screens are reworded in code. „Welpe“ becomes „Hund“ in every case („des Hundes“, „dem Hund“,
    „Hundefutter“). Where that reads badly, `rescue.over.<key>` holds German of its own: the age line says „ein
    erwachsener Hund“.
  - [confirm] whether German rescues' practice (Schutzvertrag terms, Vorkontrolle and Nachkontrolle) needs a
    German-law note. The law content stays UK.
- **Notifications** (`strings-notify.json`, behind the `nativePush` flag; `docs/notifications.md`): „Mitteilungen“
  for notifications (Apple's German word; Android says „Benachrichtigungen“, so the card says „auf diesem Handy“ and
  avoids the system's own setting names), „Erinnerungen“ for reminders, „Ruhezeiten“ for quiet hours, „Nicht jetzt“
  for "Not now", and the categories „Trainingsmomente“, „Nächtliches Aufwachen“, „Übergaben im Haushalt“,
  „Check-ins“ (as in `strings-checkins.json`), „Tipps zur Jahreszeit“, „Pflegetermine“, „Treffen“ (meet-ups, as in
  `strings-meetups.json`; added with `docs/followups.md`, draft for review). Me is „Ich“, as in the tab.
  du throughout, like the rest. [confirm „Mitteilungen“ vs „Benachrichtigungen“ with the native speaker] Draft.
- **Lifecycle messages** (`lifecycle.json`, `strings-lifecycle.json`, behind the `lifecycle` flag; `docs/lifecycle.md`):
  „Nachrichten von {brand}“ for the Messages screen, „Station“ for a stop (as on the Road), „einziehen“ / „Einzugstag“
  for the day the puppy comes home, „dein Welpe“ when the companion has no name. The five lifecycle emails
  (`emails/lifecycle_*.json`) and the two lifecycle lines of `emails/layout.json` are drafted in German too, like
  `backer_code` and `campaign_live`; since December 2026 every other email is drafted in German too
  (`docs/i18n/translation-gaps.md`). du throughout. They must not read as veterinary
  advice. Draft: every item needs the native reviewer.
- **Store screenshot captions** (`store-captions.json`; `docs/store-polish.md`): one line per screenshot, drawn by
  `scripts/store-screenshots.mjs --captions`, never shown in the app. „Station für Station“ for the Road, „Theorietest“,
  „Welpentag“; du throughout. The trial caption describes the realistic game (Minute für Minute), and the Road caption was
  shortened to fit the band (January 2027): at most 65 characters each (`captionMax`). Advertising wording: no rankings, ratings, prices or „kostenlos“. Draft: the native
  reviewer and the legal (advertising) review.

- **Referrals and gifting** (`strings-referrals.json`, behind the `referrals` flag; `docs/referrals.md`): „Pass
  verschenken“ for "Gift a pass", „Freund einladen“ for "Invite a friend", „Code einlösen“ for "Redeem a code", the
  passes „Lernpass“ and „Haushaltspass“ (as in `strings-backers.json`), „Dankeschön“ for the referral thank-you, the
  badge „Gute Nachbarschaft“, „Noch nicht endgültig“ for the placeholder label. du throughout. The gift consent
  sentence (`referrals.gift_consent`) is legal wording (LEGAL P81) and needs the lawyer as well as the native
  speaker. [confirm „Dankeschön“ and „Gute Nachbarschaft“ with the native speaker] Draft.

- **Sound and haptics** (`strings-sound.json`, behind the `soundEngine` flag; `docs/sound.md`): „Ton und Vibration“
  as in Me, „Raumklang“ for room sounds, „Welpengeräusche“, „Tastentöne“, „Weniger Töne“ for "Fewer sounds",
  „Untertitel“ for captions, and the captions in square brackets as nouns („[Winseln]“, „[Bellen]“, „[Miauen]“,
  „[Schnurren]“, „[Fressen]“). The first run's one-time question: „Töne einschalten?“ with „Töne einschalten“ and
  „Nein, danke“; the kitten course says „Kätzchengeräusche“. „{n} %“ with the
  German space before the percent sign. du throughout. [confirm „Untertitel“ vs „Beschriftung“ with the native
  speaker] Draft, needs native review.

- **Expert Q&A board** (`strings-qa.json`, behind the `expertQA` flag; `docs/expert-qa.md`): „Frag eine Expertin oder
  einen Experten“ for "Ask an expert", „Fachleute“ / „Fachperson“ for experts (gender-neutral), „Tierärztin/Tierarzt“,
  „Hundetrainer/in“, „Verhaltensberater/in“ for the professions, „Tierarztpraxis“ for "your vet" in "phone your vet",
  „Moderation“ for the moderators, „Angabe von Interessen“ for the declaration of interests, „Geprüft am {date}“ for
  "Verified on", „Hilfreich“ for the helpful vote, „kein Ersatz für deine Tierärztin oder deinen Tierarzt“ for "not a
  substitute for your vet". du throughout. The emergency and "not a diagnosis" wording is safety wording (LEGAL P99) and
  needs a vet and the lawyer as well as the native speaker; the out-of-hours line names no number, as in English.
  [confirm „Verhaltensberater/in“ and the gender forms with the native speaker] Draft.

- **Micro-video hub** (`strings-video.json`, behind the `videoHub` flag; `docs/video.md`): „Untertitel“ for captions,
  „Abschrift“ for transcript, „Datensparen“ for Save data (as Android's „Datensparmodus“, which the hint names),
  „Videos in den Lektionen“ for the Me card, „Lektionskarten“ for lesson cards, „Verhaltensfachkraft“ for
  behaviourist (gender-neutral; the content review may prefer „Verhaltenstherapeutin oder -therapeut“). du throughout.
  [confirm „Abschrift“ vs „Transkript“ with the native speaker] Draft.

- **Draft lesson clips** (`strings-lessonclips.json`, behind the `lessonClips` flag; `docs/lesson-clips.md`):
  „Ansehen: etwa {n} Sekunden“ for the button, „Entwurf – noch nicht … geprüft“ for the badge, „Lektionsvideo“ for the
  player, „Abschrift“ as in the micro-video hub; „Tierärztin oder Tierarzt“ and „Verhaltensberaterin oder
  Verhaltensberater“ in full, as the badge must say who has not checked it yet. du throughout. German pages show no
  draft clip until a German clip is listed. [confirm the gender forms and the badge length at 320 px with the native
  speaker] Draft.

- **Service status** (`strings-status.json`, the `statusBanner` flag and `www/status.html`; `docs/status.md`):
  „Hinweis zum Dienst" for the banner's title, „Statusseite", „Schließen" for Dismiss, „Status des Dienstes" for the
  page; and `ask.helper_resting` in `strings.json` („Der Helfer macht gerade eine Pause …", „Tierarztpraxis" as
  elsewhere). du throughout. [confirm „Hinweis zum Dienst" vs „Störungsmeldung" with the native speaker] Draft.

- **Invite-only sign-up** (`strings-signup.json`, `config.js` `signupMode: "invite"`; `docs/invite-signup.md`;
  December 2026): „Einladungscode" for the invite code (not „Pilot-Code", which is the code typed in „Ich" after
  signing in, though it is the same code), „Mein Konto anlegen", „Warteliste" as elsewhere; „Handy" as in the rest of
  the app. du throughout. [confirm „Einladungscode" and „anlegen" vs „erstellen" with the native speaker] Draft.

- **The EU withdrawal function** (`strings-withdrawal.json`, `emails/withdrawal_ack.json`, the `withdrawalButton`
  flag; `docs/withdrawal.md`; December 2026): „Vertrag widerrufen“ for the screen, „Widerruf bestätigen“ for the
  confirmation button, „Widerruf eingegangen“, „Referenz“, „Abo“ as in `strings-payments.json`; du throughout.
  **Needs a German lawyer as well as the native speaker**: the labels and the acknowledgement are legal wording
  (P173). [confirm: legal] Draft.
- **Payment Links** (`strings-paylinks.json`, `paymentLinks` flag; `docs/launch-by-hand.md`; December 2026): „Abo" as
  in `strings-payments.json`, „von Hand freigeschaltet" for switched on by hand, „Käufe wiederherstellen" and „Ich"
  quoted as the buttons and tab are named, „Abrechnungsseite von Stripe" for Stripe's billing page. du throughout.
  [confirm „freigeschaltet" with the native speaker] Draft.

## Left in English

- **Email templates**: none now. Every email in `content/de/emails/` is a German draft (December 2026,
  `docs/i18n/translation-gaps.md`), but the Supabase sign-in emails are sent from one English template
  (`worker/email/auth-templates/`), so `auth_*.json` in German is ready for when Supabase sends per language.
- Internal notes: every file's `about`, `prices.json` names and notes, review-tool area titles and role names.
- The load-failure card in `main.js` (fixed English on purpose: the wording file may be what failed).
- Pages outside `content/`: `privacy.html`, `terms.html`, `join.html`, `verify.html`, `support.html`,
  `delete-account.html`, the partner portal (`www/partners/`, which loads English wording only, so `portal.*` in
  `strings-partners.json` is not translated) and the admin console.
- `www/data/local-links.json` (official registers and directories): UK and Ireland only; there are no German,
  Austrian or Swiss links yet, so Local shows the How-to-choose cards and meet-ups only.
- `ask.short_answers` names UK and Irish sources (translated, but the sources are not German).
- Official titles of UK laws in source lists (for example „The Microchipping of Cats (England) Regulations 2023“).

## For a German, Austrian and Swiss lawyer

- **Hundeführerschein**: not used; check before anyone uses it (see above).
- **Certificate disclaimer**: „kein Nachweis der Eignung, kein amtliches Dokument, ersetzt keinen gesetzlich
  vorgeschriebenen Sachkundenachweis“: check it is enough in each place, and that the app's wording never
  suggests it counts for the NHundG, the Bremen, Berlin, NRW, Austrian or Zurich requirements.
- **Places (`places.json`)**: the rules for Lower Saxony, Bremen, Berlin, NRW, Austria and the four cantons,
  including the steps lists. Translated from the English; the English itself is still draft.
- **Payments (`strings-payments.json`)**: the withdrawal waiver for digital content (`waiver_eu`), the „Vertrag
  hier widerrufen“ button (the EU withdrawal-button rule, Directive (EU) 2023/2673, applies from 19 June 2026:
  check the German and Austrian wording it requires),
  VAT wording, „Pay once. No subscription.“ Swiss buyers get the `uk` withdrawal wording (prices.json), and
  Switzerland has no statutory right of withdrawal: check what the Swiss text should say.
- **Meet-up code of conduct** (`local.json`, `conduct`): the version is `CONDUCT_VERSION` in `features/circles.js`
  and must match the database; a German text may need its own version and consent record.
- **Breed rules**: the Staffordshire Bull Terrier note, and any list dog mentioned.
- **Insurer hand-off** (`insurer.json`, `strings-insurer.json`): the consent to share details with an insurer
  (`insurer.consent_wording`), „Bezahlte Partnerschaft – wir erhalten eventuell eine Provision“, the line that
  some home insurance includes liability cover (not usually true of German Hausrat or private liability policies
  for dogs), and the statement that liability insurance is required in places such as Lower Saxony and Berlin.
- **AI helper and usage statistics consent** (`strings-store.json`, `strings-analytics.json`): consent records.
- **Kitten course law** (`cat-places.json`, `cat-lessons.json`, `cat-question-bank.json`): the rules for cats in
  Lower Saxony, Bremen, Berlin, NRW, Austria and Switzerland (outdoor cats neutered, chipped, registered), translated
  from the English draft.
- **Partner sharing consent** (`strings-partners.json`): what a partner sees and never sees, and the wording
  recorded when someone stops sharing or leaves a group (`partners.stop_wording`, `partners.leave_wording`). A
  German record of consent may need checking under the GDPR and the Swiss FADP.
- **Marketing email consent** (`emails.marketing_wording`): German, Austrian and Swiss rules on consent and
  double opt-in for advertising emails.
- **Support and account deletion** (`support.html`, `delete-account.html`): English only; German users are linked
  there from the meet-ups card.
- Legal pages: `privacy.html`, `terms.html` (and the waitlist and certificate check pages) need German versions
  under German, Austrian and Swiss law; they are not translated.

## Review

- Review packs (German text, with the reviewer each item needs): `trial-run-business/review-packs/de/`, made with
  `node scripts/content-review.mjs export --locale de --out <dir>`.
- `review-packs/de/side-by-side/` has English and German next to each other: `ui-wording.csv` (interface wording,
  not in the packs; plural keys have a row per form) and `content.csv` (content text, including the insurer guide and
  the simulation's text in `sim/`), for the native speaker. The packs now have 36 areas, including the simulation
  and four kitten-course packs: 1,121 items for the native speaker (about 19 hours by the script's estimate).
- `tests/de.js` lists any English left on a German screen; `tests/structure.js` fails if a key or item is missing,
  a placeholder differs or a plural form is missing.

- **Offline-first households** (`strings-offline.json`, behind the `offlineHouseholds` flag, off;
  `docs/offline-households.md`): the offline banner, „{count} Aktionen warten auf die Synchronisierung“,
  „Synchronisiert“, and the notes when something done offline did not count („gilt nicht“, „rückgängig gemacht“,
  „steht auch im Verlauf des Haushalts“). „Dienstplan“ for the rota and „Dienst haben“ for on duty, as in
  `strings-live.json`. Machine-assisted draft: **needs a native speaker's review** before the flag is switched on for
  German. [confirm]

- **Search pages** (`seo.json`, `www/guides/de/`, `docs/seo.md`; not published, `config.js` `seo.publish` off): page
  titles ("{breed}: Checkliste vor dem Kauf", "Einen Welpen {in} holen: Checkliste"), notices ("Entwurf. Noch nicht
  geprüft von: …", with roles as "Tierärzt*in", "Jurist*in") and the "in <Ort>" phrases ("im Kanton Zürich", "in den
  Niederlanden", "in den USA"). Draft translation without a native speaker: needs review, especially the titles, which
  are what people see in search results.
- **Topic guides** (`seo.json` `topics` and the `topic-`, `clip-`, `match-`, `eyes-` items; `www/guides/de/how-to-…html`,
  docs/seo.md "Topic guides"): "Ratgeber" for guide, "Lektion" for lesson, "Rasse-Finder" for the breed matcher,
  "Kätzchen-Kurs", "Kurs für Hunde aus dem Tierschutz", "Welpen stubenrein bekommen". The titles are search
  questions: a native speaker should check they are what people in Germany, Austria and Switzerland type. Draft
  without a native speaker.

## Partner portal, second version (`partners2` flag)

`strings-partners2.json` (the app's `partners2.*` keys only; the portal is English only) and
`emails/partner_bulk_invite.json` are German **drafts** for the native speaker (`docs/partners2.md`). Terms used:
"Übergabepaket" for the hand-over pack, "Ausgestellt mit {org}" for "Issued with {org}". To check: the two consent
sentences recorded word for word (`partners2.name.wording`, `partners2.cert.wording` and their "stop" versions; legal
review P85, including whether they need checking under the GDPR and the Swiss FADP, as for partner sharing), and the
bulk invitation's footer, which gives the reason for the email (P86; for Germany and Austria also UWG § 7).

- **Podcasts and panels** (`strings-podcasts.json`, `podcasts.json`, behind the `podcasts` flag; `docs/podcasts.md`):
  „Hören“ for Listen (as the existing card), „Folge“ for an episode, „Gesprächsrunde“ for a panel, „Abschrift“ for the
  transcript (as the existing card), „Kapitel“, „Schlaf-Timer“, „Angegebene Interessen“ for declared conflicts of
  interest [confirm: „Interessenkonflikte“ is the formal term], „Tastenkürzel“. Speeds are written by `Intl` (0,75×).
  The audio stays English; the screen says „Gesprochen auf Englisch“. Draft: **needs a native speaker**.

- **Research data** (`strings-research.json`, behind the `research` flag, off; `docs/research-data.md`): „Nutzung deiner
  Antworten für die Forschung“ for the card, „Forschungsnutzung beenden“ for withdrawing, „Ich stimme der
  Forschungsnutzung zu“ for agreeing, „Datenweitergabevereinbarung“ is not used in the app (the admin console is English
  only). du throughout. The consent, withdrawal and "cannot be called back" sentences are legal wording (LEGAL P113) and
  must match the approved English. Machine-assisted draft: **needs a native speaker's review** before the flag is
  switched on for German. [confirm „Forschungsnutzung“ reads naturally]

- **Home-screen widgets** (`widgets.json`, `strings-widgets.json`, behind the `widgets` flag; `docs/widgets.md`), and
  the Android widget strings in `android/app/src/main/res/values-de/trialrun_widget.xml`: „Widget“ and
  „Home-Bildschirm“ (as Apple and Google say), „Sperrbildschirm“, „Live-Aktivitäten“ (Apple's term), „Nachtschicht“
  (as the badge), „Als Nächstes“ for the next task. Mood words are the game's („Zufrieden“, „Braucht dich“, „Schläft“,
  „Wach“), never health states. The note ends „Ruf deine Tierarztpraxis an“, as elsewhere. Draft: **needs a native
  speaker**.

## Council and examiner portal (`councilPortal` flag)

`strings-council.json` (the app's `council.*` keys only; the portal is English only) and `examiners.json` are German
**drafts** for the native speaker (`docs/council-portal.md`). Terms used: „Kommune“ for a UK council (the app's word
for the public body that links; [confirm] for German-speaking councils, „Gemeinde“ or „Stadt“ may read better),
„verknüpfen“ for linking, „Prüfstelle“ for an examiner organisation, „Übergabe“ for the hand-off, „widerrufen“ for
withdrawing, „weniger als 5“. Following the rules above, „Sachkundenachweis“ is used only for the statutory proof of
knowledge („ersetzt keinen gesetzlich vorgeschriebenen Sachkundenachweis“); the app's test stays „Übungstest“ and the
official one „die amtliche Prüfung“. To check: the consent sentences recorded word for word (`council.wording`,
`council.ho.wording` and their stop and withdraw versions; P123, P125) and the "not the official test" text (P127).

**Me in sections** (`strings-megroups.json`, behind the `meGroups` flag; `docs/me-groups.md`), a draft for the native
speaker: „Dein Welpe und dein Fortschritt“ (with a kitten „Dein Kätzchen und dein Fortschritt“), „Erinnerungen und Mitteilungen“ (Mitteilungen as on the Notifications
card), „Einstellungen und Barrierefreiheit“, „Gemeinschaft und Partner“, „Konto, Datenschutz und Daten“, „Zu einem
Abschnitt springen“ for the contents list, „Weitere …-Einstellungen“ for the "More …" disclosures, „Alle {count}
Abzeichen ansehen“. To check: „Art von Erinnerung“ / „Arten von Erinnerungen“ for the reminders count, and whether
„Gemeinschaft“ reads well for a section that holds sharing, local help, the household and partners.

**The demo's banner and presenter panel** (`scripts/demo/strings.json`, `docs/demo.md`; December 2026): a draft for
the native-speaker reviewer, not in `www/content` because the app never loads it. „Demo mit Beispieldaten.
Entwurfsinhalte, noch nicht von einer Tierärztin oder einem Tierarzt geprüft. Nichts, was du eingibst, wird irgendwohin
gesendet.“ Also „Demo-Rundgang“, „Demo zurücksetzen“, „Partnerportal“, „Verwaltungskonsole“, „Fragen an Fachleute“.
[confirm]

- **Public website** (`site.json`, `www/site/`, `docs/site.md`; December 2026): a machine-assisted German **draft** of
  all 218 texts, for the native-speaker reviewer and, as advertising copy, a German lawyer (the English is checked
  against the UK CAP Code; German advertising law is not the same). The pages are still written in English only
  (`scripts/site-pages.mjs` writes no `site/de/` yet), so nobody sees the German until that is built. du, as the app;
  „Kurs für angehende Hundehalter:innen“ for "learner-owner course", „Tierschutz und Zucht“ in the menu and
  „Tierschutzvereine und Züchter:innen“ in text for "rescues and breeders", „Vorkontrolle“ for a home-check visit,
  „Adoptionsmappe“ for an adoption pack, „unseriöse Anzeige“ for a dodgy advert, „Monatsabo“ for the plan, „Tarif“
  for a partner plan, „Startseite“, „Über uns“, „Hilfe und Kontakt“ in the footer. Never „Hundeführerschein“ (see
  above). [confirm] „foot-languages“ (German and Welsh versions will follow) stays for the English pages while
  `siteLangs` is off; the German pages show „foot-languages-on“ („Diese Website gibt es auf Englisch, Deutsch und
  Walisisch.“) and the notice „Übersetzungsentwurf, noch nicht geprüft.“ (`docs/sitelangs.md`). Since January 2027
  the pages are built (`site/de/`, hidden while `siteLangs` is off). [confirm] the tagline „Erst mit dem Hund leben,
  dann den Hund holen.“ and the partner plans: „Pilotphase“, „Tierschutzverein“, „Züchter:in“, „Zuchtverein“,
  „Kommune“. Full list: `docs/i18n/translation-gaps.md`.
