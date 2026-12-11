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
| Trial Run (product) | Trial Run | brand name, not translated |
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
| Learner pass / Household pass | Lernpass / Haushaltspass | |
| Restore purchases | Käufe wiederherstellen | |
| Withdraw from contract | Vertrag hier widerrufen | [confirm: legal], see below |
| vet, vet practice | Tierärztin oder Tierarzt, Tierarztpraxis | |
| behaviourist | Fachperson für Tierverhalten; Tierärztin/Tierarzt mit Zusatzbezeichnung Verhaltenstherapie | |
| breeder, seller | Züchter:in, verkaufende Person | |
| wee, toilet training, accident | Pipi, Stubenreinheit, Missgeschick | Pipi-Runde, Pipi-Pause |
| crate, bed, bowl, lead, treat | Box, Körbchen (Korb on the small room labels), Napf, Leine, Leckerli | |
| walk | Gassi, Spaziergang | |
| marker word "Yes!" | „Yes!“ | [confirm] kept in English, as many German trainers do; „Top!“ or „Fein!“ are alternatives |
| dog tax | Hundesteuer (DE); Hundeabgabe (AT, CH) | both named where it comes up |
| organiser code of conduct | Verhaltensregeln für Organisator:innen | [confirm: legal], see below |

## Austria and Switzerland

**What the app does now.** Numbers, money and dates follow where the person lives (Me, „Wo du wohnst“), not just
the language: `setPlace()` in `core/i18n.js` uses de-DE for German places, de-AT for Austria and de-CH (with CHF)
for Swiss cantons, and sets `<html lang>` to `de`, `de-AT` or `de-CH`. So Austrian dates say „Jänner“, Swiss
amounts read „CHF 1’234.50“, and pass prices come from `prices.json` per market (19,99 €, € 19,99, CHF 19.90).

**What it does not do.** `core/content.js` has one fallback, locale to English. There is no chain de-CH → de → en,
so there are no Austrian or Swiss wording overrides. Differences that matter, for when one is added:
- **Swiss spelling: ss for ß** (108 places in 18 files: muss, draußen, heiß, Größe, Straße...). This one is
  mechanical and safe to automate.
- **Money in wording.** Prices written into text (matcher budget bands, trial events, some lesson cards) are in €,
  so Swiss users see € in sentences while the computed figures beside them show CHF. Costs computed in the quick
  trial are the UK figures shown in the local currency, not converted.
- **Words**: Hundeabgabe (handled in the text), L-Tafel (AT), Robidog or Gackerlsackerl for poo bags (the text
  avoids the word), Jänner (only through Intl dates).
- To add overrides: a `de-AT` or `de-CH` folder with only the changed keys and items, and a fallback chain in
  `loadContent()` and `overlay()`. Until then, the Swiss and Austrian reviewers should read the de text with these
  points in mind.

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

## Left in English

- **The kitten course** (`cat-*.json`, `strings-cats.json`, behind the `cats` flag) arrived on main while this
  translation was being done and is not translated. With `cats` on, a German user would get English kitten
  content inside the German app, and the puppy-to-kitten word swap (`features/cats/species.js`) only works on
  English. Keep `cats` off for German until it is translated. `tests/structure.js` lists these files as not
  translated yet.
- **The insurer hand-off** (`insurer.json`, `strings-insurer.json`, behind the `insurer` flag): its partner
  insurers are UK only so far, and introducing insurance in Germany, Austria or Switzerland needs its own legal
  check (insurance mediation rules in each country). Keep `insurer` off for German.
- **The puppy simulation** (`strings-sim.json` and `content/en/sim/`, behind the `sim2` flag): not translated
  yet while its wording settles. With `sim2` on, a German user would get the simulation in English. Keep `sim2`
  off for German until it is translated. `tests/structure.js` lists `strings-sim.json` as not translated yet.
- **Store readiness** (`strings-store.json`: the AI helper consent screen and "Report this answer", behind the
  `aiConsent` flag): not translated yet. The consent wording needs the lawyer's German review first, because it is
  the record of what people agreed to. Keep `aiConsent` off for German until it is translated. `tests/structure.js`
  lists `strings-store.json` as not translated yet.
- **Email templates** (`content/en/emails/`, behind the `emails` flag): not translated. The in-app email settings
  (`strings-emails.json`) are.
- Internal notes: every file's `about`, `prices.json` names and notes, review-tool area titles and role names.
- The load-failure card in `main.js` (fixed English on purpose: the wording file may be what failed).
- Pages outside `content/`: `privacy.html`, `terms.html`, `join.html`, `verify.html`, `support.html`,
  `delete-account.html`, the partner portal (`www/partners/`, which loads English wording only, so `portal.*` in
  `strings-partners.json` is not translated), the admin console and emails.
- `www/data/local-links.json` (official registers and directories): UK and Ireland only; there are no German,
  Austrian or Swiss links yet, so Local shows the How-to-choose cards and meet-ups only.
- `ask.short_answers` names UK and Irish sources (translated, but the sources are not German).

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
  not in the packs) and `content.csv` (content text), for the native speaker.
- `tests/de.js` lists any English left on a German screen; `tests/structure.js` fails if a key or item is missing,
  a placeholder differs or a plural form is missing.
